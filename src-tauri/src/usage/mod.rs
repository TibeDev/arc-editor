mod adapters;
mod history;

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use chrono::{DateTime, SecondsFormat, Utc};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use tauri::State;

use crate::agent::codex::CodexClient;
use crate::agent::manager::AgentManager;
use crate::agent::types::AgentProviderInstance;
use crate::sync::MutexExt;

const CACHE_TTL: Duration = Duration::from_secs(60);
const CLAUDE_MIN_INTERVAL: Duration = Duration::from_secs(300);

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub(crate) enum UsageStatus {
    Ok,
    NotReported,
    SignedOut,
    Unavailable,
    Error,
}

impl UsageStatus {
    fn is_ok(self) -> bool {
        self == Self::Ok
    }
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub(crate) struct UsageWindow {
    pub id: String,
    pub label: String,
    pub used_percent: f64,
    pub remaining_percent: f64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reset_at: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub period_start: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub period_end: Option<String>,
}

impl UsageWindow {
    fn new(
        id: impl Into<String>,
        label: impl Into<String>,
        used_percent: f64,
        reset_at: Option<DateTime<Utc>>,
        period_start: Option<DateTime<Utc>>,
        period_end: Option<DateTime<Utc>>,
    ) -> Self {
        let used_percent = used_percent.max(0.0);
        let end = period_end.or(reset_at);
        Self {
            id: id.into(),
            label: label.into(),
            used_percent,
            remaining_percent: (100.0 - used_percent).max(0.0),
            reset_at: reset_at.map(iso_time),
            period_start: period_start.map(iso_time),
            period_end: end.map(iso_time),
        }
    }
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub(crate) struct UsageHistoryPoint {
    pub at: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub percent: Option<f64>,
    #[serde(default)]
    pub estimated: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tokens: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cost_usd: Option<f64>,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ProviderUsage {
    pub provider_id: String,
    pub driver: String,
    pub label: String,
    pub status: UsageStatus,
    #[serde(default)]
    pub windows: Vec<UsageWindow>,
    #[serde(default)]
    pub history: Vec<UsageHistoryPoint>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub updated_at: Option<String>,
    #[serde(default)]
    pub stale: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub message: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub average_per_day: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub projected_percent: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub projected_exhaustion_at: Option<String>,
    #[serde(default)]
    pub forecast_insufficient: bool,
}

impl ProviderUsage {
    pub(super) fn base(provider: &AgentProviderInstance) -> Self {
        Self {
            provider_id: provider.id.clone(),
            driver: provider.driver.as_str().to_string(),
            label: provider.label.clone(),
            status: UsageStatus::NotReported,
            windows: Vec::new(),
            history: Vec::new(),
            updated_at: None,
            stale: false,
            message: None,
            average_per_day: None,
            projected_percent: None,
            projected_exhaustion_at: None,
            forecast_insufficient: false,
        }
    }

    pub(super) fn with_status(mut self, status: UsageStatus, message: impl Into<String>) -> Self {
        self.status = status;
        self.message = Some(message.into());
        self
    }

    pub(super) fn with_windows(mut self, windows: Vec<UsageWindow>) -> Self {
        self.status = UsageStatus::Ok;
        self.windows = windows;
        self.updated_at = Some(iso_time(Utc::now()));
        self
    }
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub(crate) struct UsageOverview {
    pub providers: Vec<ProviderUsage>,
    pub updated_at: String,
}

#[derive(Clone)]
pub(crate) struct UsageState {
    inner: Arc<UsageInner>,
}

struct UsageInner {
    dir: PathBuf,
    cache: Mutex<HashMap<String, CachedProvider>>,
}

#[derive(Clone)]
struct CachedProvider {
    usage: ProviderUsage,
    fetched_at: Instant,
}

impl UsageState {
    pub(crate) fn new(dir: PathBuf) -> Self {
        Self {
            inner: Arc::new(UsageInner {
                dir,
                cache: Mutex::new(HashMap::new()),
            }),
        }
    }

    fn overview(
        &self,
        providers: Vec<AgentProviderInstance>,
        codex: Option<CodexClient>,
        refresh: bool,
    ) -> UsageOverview {
        let now = Utc::now();
        let mut history = history::load(&self.inner.dir);
        let mut history_changed = false;
        let mut result = Vec::with_capacity(providers.len());
        for provider in providers {
            let cached = self
                .inner
                .cache
                .lock_or_recover()
                .get(&provider.id)
                .cloned();
            let age = cached.as_ref().map(|entry| entry.fetched_at.elapsed());
            let use_cached = cached.as_ref().is_some_and(|_| {
                let age = age.unwrap_or_default();
                if refresh {
                    provider.driver.as_str() == "claude" && age < CLAUDE_MIN_INTERVAL
                } else {
                    age < CACHE_TTL
                }
            });
            let mut fetched_now = false;
            let mut usage = if use_cached {
                let mut usage = cached.as_ref().expect("cached provider").usage.clone();
                if refresh {
                    usage.stale = true;
                    usage.message = Some("Claude usage updates every five minutes.".to_string());
                }
                usage
            } else {
                let fetched = adapters::fetch(&provider, codex.as_ref());
                fetched_now = fetched.status.is_ok();
                match (&cached, fetched.status.is_ok()) {
                    (Some(entry), false) if entry.usage.status.is_ok() => {
                        let mut stale = entry.usage.clone();
                        stale.stale = true;
                        stale.message = fetched.message.or(stale.message);
                        stale
                    }
                    _ => fetched,
                }
            };
            if fetched_now && usage.status.is_ok() {
                if let Some(window) = usage.windows.first() {
                    if history::record_snapshot(&mut history, &usage.driver, window, now) {
                        history_changed = true;
                    }
                }
            }
            let cache_value = usage.clone();
            history::merge(&mut usage, &history, now);
            self.inner.cache.lock_or_recover().insert(
                provider.id.clone(),
                CachedProvider {
                    usage: cache_value,
                    fetched_at: Instant::now(),
                },
            );
            result.push(usage);
        }
        if history_changed {
            let _ = history::save(&self.inner.dir, &history);
        }
        UsageOverview {
            providers: result,
            updated_at: iso_time(now),
        }
    }
}

#[tauri::command(async)]
pub(crate) async fn usage_overview(
    refresh: bool,
    provider_ids: Option<Vec<String>>,
    state: State<'_, UsageState>,
    agents: State<'_, AgentManager>,
) -> Result<UsageOverview, String> {
    let mut providers = agents.providers_snapshot();
    if let Some(ids) = provider_ids {
        providers.retain(|provider| ids.iter().any(|id| id == &provider.id));
    }
    let codex = agents.codex_client();
    let usage = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || usage.overview(providers, codex, refresh))
        .await
        .map_err(|error| format!("Could not read provider usage: {error}"))
}

pub(super) fn iso_time(value: DateTime<Utc>) -> String {
    value.to_rfc3339_opts(SecondsFormat::Secs, true)
}

pub(super) fn parse_time_value(value: &Value) -> Option<DateTime<Utc>> {
    match value {
        Value::String(text) => DateTime::parse_from_rfc3339(text)
            .ok()
            .map(|value| value.with_timezone(&Utc)),
        Value::Number(number) => {
            let raw = number.as_i64()?;
            let millis = if raw > 10_000_000_000 {
                raw
            } else {
                raw * 1000
            };
            DateTime::from_timestamp_millis(millis)
        }
        _ => None,
    }
}

pub(super) fn parse_time_field(value: &Value, keys: &[&str]) -> Option<DateTime<Utc>> {
    keys.iter()
        .find_map(|key| value.get(*key).and_then(parse_time_value))
}

#[cfg(test)]
mod type_tests {
    use super::*;

    #[test]
    fn status_wire_names_are_stable() {
        for (status, wire) in [
            (UsageStatus::Ok, "ok"),
            (UsageStatus::NotReported, "not_reported"),
            (UsageStatus::SignedOut, "signed_out"),
            (UsageStatus::Unavailable, "unavailable"),
            (UsageStatus::Error, "error"),
        ] {
            assert_eq!(
                serde_json::to_value(status).unwrap(),
                serde_json::json!(wire)
            );
        }
    }
}
