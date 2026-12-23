use std::env;
use std::fs;
use std::path::PathBuf;
use std::time::Duration;

use chrono::{DateTime, Duration as ChronoDuration, Utc};
use serde_json::{json, Value};

use crate::agent::codex::CodexClient;
use crate::agent::types::AgentProviderInstance;
use crate::process::{external_command, run_with_timeout};

use super::{parse_time_field, ProviderUsage, UsageStatus, UsageWindow};

const TIMEOUT: Duration = Duration::from_secs(8);

pub(super) fn fetch(
    provider: &AgentProviderInstance,
    codex: Option<&CodexClient>,
) -> ProviderUsage {
    match provider.driver.as_str() {
        "opencode" => fetch_opencode(provider),
        "codex" => fetch_codex(provider, codex),
        "claude" => fetch_claude(provider),
        "grok" => fetch_cli(provider, "grok", &["usage", "--json"]),
        "antigravity" => fetch_cli(provider, "agy", &["usage", "--json"]),
        _ => ProviderUsage::base(provider)
            .with_status(UsageStatus::NotReported, "Usage not reported."),
    }
}

fn fetch_opencode(provider: &AgentProviderInstance) -> ProviderUsage {
    let Some(key) = opencode_key() else {
        return ProviderUsage::base(provider).with_status(
            UsageStatus::NotReported,
            "Sign in to OpenCode Go to see usage.",
        );
    };
    let agent = ureq::AgentBuilder::new()
        .timeout_connect(TIMEOUT)
        .timeout_read(TIMEOUT)
        .timeout_write(TIMEOUT)
        .user_agent(concat!("Arc/", env!("CARGO_PKG_VERSION")))
        .build();
    match agent
        .get("https://opencode.ai/zen/go/v1/usage")
        .set("Authorization", &format!("Bearer {key}"))
        .call()
    {
        Ok(response) => match response.into_string() {
            Ok(text) => match serde_json::from_str::<Value>(&text) {
                Ok(value) => match parse_opencode(&value) {
                    Ok(windows) => ProviderUsage::base(provider).with_windows(windows),
                    Err(message) => {
                        ProviderUsage::base(provider).with_status(UsageStatus::Error, message)
                    }
                },
                Err(_) => ProviderUsage::base(provider).with_status(
                    UsageStatus::Error,
                    "OpenCode Go returned an unreadable usage response.",
                ),
            },
            Err(_) => ProviderUsage::base(provider).with_status(
                UsageStatus::Error,
                "OpenCode Go returned an unreadable usage response.",
            ),
        },
        Err(ureq::Error::Status(401, _)) => ProviderUsage::base(provider).with_status(
            UsageStatus::SignedOut,
            "Sign in to OpenCode Go to see usage.",
        ),
        Err(ureq::Error::Status(429, _)) => ProviderUsage::base(provider).with_status(
            UsageStatus::Error,
            "OpenCode Go is rate limiting usage checks.",
        ),
        Err(ureq::Error::Status(code, _)) => ProviderUsage::base(provider).with_status(
            UsageStatus::Error,
            format!("OpenCode Go usage returned HTTP {code}."),
        ),
        Err(ureq::Error::Transport(_)) => ProviderUsage::base(provider)
            .with_status(UsageStatus::Error, "Could not reach OpenCode Go usage."),
    }
}

fn fetch_codex(provider: &AgentProviderInstance, running: Option<&CodexClient>) -> ProviderUsage {
    if let Some(client) = running {
        if let Ok(windows) = request_codex(client) {
            return ProviderUsage::base(provider).with_windows(windows);
        }
    }
    match ephemeral_codex(provider) {
        Ok(windows) => ProviderUsage::base(provider).with_windows(windows),
        Err(CodexFailure::NotInstalled) => ProviderUsage::base(provider)
            .with_status(UsageStatus::NotReported, "Codex usage needs the Codex CLI."),
        Err(CodexFailure::Error(message)) => {
            ProviderUsage::base(provider).with_status(UsageStatus::Error, message)
        }
    }
}

enum CodexFailure {
    NotInstalled,
    Error(String),
}

fn request_codex(client: &CodexClient) -> Result<Vec<UsageWindow>, String> {
    let value = client.request(
        "account/rateLimits/read",
        json!({ "excludeResetCreditDetails": true }),
    )?;
    parse_codex(&value).ok_or_else(|| "Codex did not report usage.".to_string())
}

fn ephemeral_codex(provider: &AgentProviderInstance) -> Result<Vec<UsageWindow>, CodexFailure> {
    let binary =
        crate::agent::provider_process::resolve_binary("codex", provider.binary_path.as_deref())
            .map_err(|_| CodexFailure::NotInstalled)?;
    let processes = crate::process::ProcessManager::default();
    let spawned = crate::agent::codex::spawn(&binary, &processes).map_err(CodexFailure::Error)?;
    let crate::agent::codex::SpawnedCodex {
        client,
        mut child,
        stdout,
        ..
    } = spawned;
    let reader = client.clone();
    std::thread::spawn(move || {
        crate::agent::jsonrpc::read_loop(reader.rpc(), stdout, |_| {}, |_| {});
    });
    let result = (|| {
        client.request(
            "initialize",
            json!({
                "clientInfo": {
                    "name": "arc",
                    "title": "Arc",
                    "version": env!("CARGO_PKG_VERSION")
                },
                "capabilities": { "experimentalApi": true }
            }),
        )?;
        client.notify("initialized", json!({}))?;
        request_codex(&client)
    })();
    let _ = child.kill();
    let _ = child.wait();
    processes.shutdown();
    result.map_err(CodexFailure::Error)
}

fn fetch_claude(provider: &AgentProviderInstance) -> ProviderUsage {
    let Some(token) = claude_token() else {
        return ProviderUsage::base(provider).with_status(
            UsageStatus::SignedOut,
            "Sign in to Claude Code to see usage.",
        );
    };
    let agent = ureq::AgentBuilder::new()
        .timeout_connect(TIMEOUT)
        .timeout_read(TIMEOUT)
        .timeout_write(TIMEOUT)
        .user_agent(concat!("Arc/", env!("CARGO_PKG_VERSION")))
        .build();
    match agent
        .get("https://api.anthropic.com/api/oauth/usage")
        .set("Authorization", &format!("Bearer {token}"))
        .set("anthropic-beta", "oauth-2025-04-20")
        .set("anthropic-version", "2023-06-01")
        .call()
    {
        Ok(response) => match response.into_string() {
            Ok(text) => match serde_json::from_str::<Value>(&text) {
                Ok(value) => match parse_claude(&value) {
                    Some(windows) => ProviderUsage::base(provider).with_windows(windows),
                    None => ProviderUsage::base(provider).with_status(
                        UsageStatus::Error,
                        "Claude returned an unreadable usage response.",
                    ),
                },
                Err(_) => ProviderUsage::base(provider).with_status(
                    UsageStatus::Error,
                    "Claude returned an unreadable usage response.",
                ),
            },
            Err(_) => ProviderUsage::base(provider).with_status(
                UsageStatus::Error,
                "Claude returned an unreadable usage response.",
            ),
        },
        Err(ureq::Error::Status(code, _)) => {
            let status = claude_error_status(code);
            let message = match status {
                UsageStatus::SignedOut => "Sign in to Claude Code to see usage.".to_string(),
                _ => format!("Claude usage returned HTTP {code}."),
            };
            ProviderUsage::base(provider).with_status(status, message)
        }
        Err(ureq::Error::Transport(_)) => ProviderUsage::base(provider)
            .with_status(UsageStatus::Error, "Could not reach Claude usage."),
    }
}

fn fetch_cli(provider: &AgentProviderInstance, binary: &str, args: &[&str]) -> ProviderUsage {
    let Some(path) = crate::find_executable(binary) else {
        return ProviderUsage::base(provider).with_status(
            UsageStatus::NotReported,
            format!("Usage not reported. Install {binary} to see it."),
        );
    };
    let mut command = external_command(&path.to_string_lossy());
    command.args(args);
    match run_with_timeout(command, TIMEOUT) {
        Ok(output) if output.status.success() => {
            let text = String::from_utf8_lossy(&output.stdout);
            match serde_json::from_str::<Value>(&text) {
                Ok(value) => match parse_cli_windows(&value) {
                    Some(windows) => ProviderUsage::base(provider).with_windows(windows),
                    None => ProviderUsage::base(provider).with_status(
                        UsageStatus::Error,
                        format!("Could not read usage from {binary}."),
                    ),
                },
                Err(_) => ProviderUsage::base(provider).with_status(
                    UsageStatus::Error,
                    format!("{binary} did not return JSON usage."),
                ),
            }
        }
        Ok(_) => ProviderUsage::base(provider)
            .with_status(UsageStatus::Error, format!("{binary} usage failed.")),
        Err(_) => ProviderUsage::base(provider).with_status(
            UsageStatus::Unavailable,
            format!("{binary} usage is unavailable."),
        ),
    }
}

pub(super) fn claude_error_status(code: u16) -> UsageStatus {
    match code {
        401 => UsageStatus::SignedOut,
        429 => UsageStatus::Error,
        _ => UsageStatus::Error,
    }
}

fn opencode_key() -> Option<String> {
    let data = env::var_os("XDG_DATA_HOME")
        .map(PathBuf::from)
        .or_else(|| home_dir().map(|home| home.join(".local").join("share")))?;
    let text = fs::read_to_string(data.join("opencode").join("auth.json")).ok()?;
    let value: Value = serde_json::from_str(&text).ok()?;
    let entry = value.get("opencode-go")?;
    entry
        .as_str()
        .or_else(|| entry.get("key").and_then(Value::as_str))
        .or_else(|| entry.get("apiKey").and_then(Value::as_str))
        .or_else(|| entry.get("token").and_then(Value::as_str))
        .or_else(|| entry.get("access").and_then(Value::as_str))
        .map(str::to_string)
        .filter(|value| !value.trim().is_empty())
}

fn claude_token() -> Option<String> {
    if let Some(path) = claude_credentials_path() {
        if let Some(token) = token_from_credentials(&path) {
            return Some(token);
        }
    }
    keychain_token()
}

fn claude_credentials_path() -> Option<PathBuf> {
    if let Some(dir) = env::var_os("CLAUDE_CONFIG_DIR") {
        return Some(PathBuf::from(dir).join(".credentials.json"));
    }
    home_dir().map(|home| home.join(".claude").join(".credentials.json"))
}

fn token_from_credentials(path: &PathBuf) -> Option<String> {
    let text = fs::read_to_string(path).ok()?;
    let value: Value = serde_json::from_str(&text).ok()?;
    value
        .pointer("/claudeAiOauth/accessToken")
        .and_then(Value::as_str)
        .map(str::to_string)
        .filter(|value| !value.trim().is_empty())
}

#[cfg(target_os = "macos")]
fn keychain_token() -> Option<String> {
    let mut command = external_command("security");
    command
        .arg("find-generic-password")
        .arg("-s")
        .arg("Claude Code-credentials")
        .arg("-w");
    let output = run_with_timeout(command, Duration::from_secs(5)).ok()?;
    if !output.status.success() {
        return None;
    }
    let text = String::from_utf8_lossy(&output.stdout);
    let trimmed = text.trim();
    if let Ok(value) = serde_json::from_str::<Value>(trimmed) {
        return value
            .pointer("/claudeAiOauth/accessToken")
            .and_then(Value::as_str)
            .map(str::to_string);
    }
    (!trimmed.is_empty()).then(|| trimmed.to_string())
}

#[cfg(not(target_os = "macos"))]
fn keychain_token() -> Option<String> {
    None
}

fn home_dir() -> Option<PathBuf> {
    env::var_os("HOME")
        .or_else(|| env::var_os("USERPROFILE"))
        .map(PathBuf::from)
}

pub(super) fn parse_opencode(value: &Value) -> Result<Vec<UsageWindow>, String> {
    let usage = value.get("usage").unwrap_or(value);
    let mut windows = Vec::new();
    for (key, label) in [
        ("monthly", "Monthly"),
        ("weekly", "Weekly"),
        ("rolling", "Rolling"),
    ] {
        let Some(entry) = usage.get(key) else {
            continue;
        };
        let Some(used) = percent_from(entry) else {
            continue;
        };
        let reset = reset_from(entry);
        windows.push(window_for(key, label, used, reset, None, None));
    }
    if windows.is_empty() {
        Err("OpenCode Go did not report usage.".to_string())
    } else {
        Ok(windows)
    }
}

pub(super) fn parse_codex(value: &Value) -> Option<Vec<UsageWindow>> {
    let limits = value.get("rateLimits").unwrap_or(value);
    let mut ranked: Vec<(i64, UsageWindow)> = Vec::new();
    for (key, label) in [("primary", "Primary"), ("secondary", "Secondary")] {
        let Some(entry) = limits.get(key) else {
            continue;
        };
        let Some(used) = percent_from(entry) else {
            continue;
        };
        let reset = reset_from(entry);
        let start = window_start(entry, reset);
        let minutes = entry
            .get("windowDurationMins")
            .and_then(number_value)
            .unwrap_or(0.0) as i64;
        let label = duration_label(minutes, label);
        ranked.push((minutes, window_for(key, &label, used, reset, start, reset)));
    }
    ranked.sort_by_key(|(minutes, _)| std::cmp::Reverse(*minutes));
    let mut windows: Vec<UsageWindow> = ranked.into_iter().map(|(_, window)| window).collect();
    if let Some(entry) = limits
        .get("individualLimit")
        .filter(|value| value.is_object())
    {
        if let Some(used) = percent_from(entry) {
            let reset = reset_from(entry);
            windows.push(window_for(
                "individual",
                "Monthly spend",
                used,
                reset,
                None,
                None,
            ));
        }
    }
    (!windows.is_empty()).then_some(windows)
}

fn duration_label(minutes: i64, fallback: &str) -> String {
    match minutes {
        300 => "Five-hour".to_string(),
        10_080 => "Weekly".to_string(),
        43_200 => "Monthly".to_string(),
        _ => fallback.to_string(),
    }
}

pub(super) fn parse_claude(value: &Value) -> Option<Vec<UsageWindow>> {
    let mut windows = Vec::new();
    for (key, label, hours) in [
        ("seven_day", "Seven-day", 24 * 7),
        ("five_hour", "Five-hour", 5),
    ] {
        let Some(entry) = value.get(key) else {
            continue;
        };
        let Some(used) = percent_from(entry) else {
            continue;
        };
        let reset = reset_from(entry);
        let start = reset.map(|end| end - ChronoDuration::hours(hours));
        windows.push(window_for(key, label, used, reset, start, reset));
    }
    if let Some(limits) = value.get("limits").and_then(Value::as_array) {
        for entry in limits {
            let Some(used) = percent_from(entry) else {
                continue;
            };
            let kind = entry.get("kind").and_then(Value::as_str).unwrap_or("limit");
            let id = format!("limit-{kind}");
            if windows.iter().any(|window| window.id == id) {
                continue;
            }
            let reset = reset_from(entry);
            windows.push(window_for(
                &id,
                &human_label(kind),
                used,
                reset,
                window_start(entry, reset),
                reset,
            ));
        }
    }
    (!windows.is_empty()).then_some(windows)
}

pub(super) fn parse_cli_windows(value: &Value) -> Option<Vec<UsageWindow>> {
    let mut windows = Vec::new();
    collect_cli_windows(value, "", 0, &mut windows);
    windows.sort_by_key(|window| std::cmp::Reverse(window_rank(&window.label)));
    (!windows.is_empty()).then_some(windows)
}

fn collect_cli_windows(value: &Value, path: &str, depth: usize, out: &mut Vec<UsageWindow>) {
    if depth > 4 {
        return;
    }
    match value {
        Value::Object(map) => {
            if let Some(used) = percent_from(value) {
                let label = explicit_label(value)
                    .or_else(|| path.rsplit('/').next().map(human_label))
                    .unwrap_or_else(|| "Usage".to_string());
                let id = path
                    .trim_matches('/')
                    .replace('/', "-")
                    .to_ascii_lowercase();
                let id = if id.is_empty() {
                    "usage".to_string()
                } else {
                    id
                };
                if !out.iter().any(|window| window.id == id) {
                    let reset = reset_from(value);
                    out.push(window_for(&id, &label, used, reset, None, None));
                }
            } else {
                for (key, child) in map {
                    if child.is_object() || child.is_array() {
                        let next = format!("{path}/{key}");
                        collect_cli_windows(child, &next, depth + 1, out);
                    }
                }
            }
        }
        Value::Array(items) => {
            for (index, child) in items.iter().enumerate() {
                if child.is_object() || child.is_array() {
                    let next = format!("{path}/{index}");
                    collect_cli_windows(child, &next, depth + 1, out);
                }
            }
        }
        _ => {}
    }
}

fn percent_from(value: &Value) -> Option<f64> {
    for key in [
        "usedPercent",
        "used_percent",
        "utilization",
        "percent",
        "percentage",
    ] {
        if let Some(percent) = value.get(key).and_then(Value::as_f64) {
            return Some(percent);
        }
    }
    if let Some(remaining) = value
        .get("remainingPercent")
        .or_else(|| value.get("remaining_percent"))
        .and_then(Value::as_f64)
    {
        return Some(100.0 - remaining);
    }
    let used = value.get("used").and_then(number_value)?;
    let limit = value
        .get("limit")
        .or_else(|| value.get("total"))
        .and_then(number_value)?;
    (limit > 0.0).then_some(used / limit * 100.0)
}

fn number_value(value: &Value) -> Option<f64> {
    value
        .as_f64()
        .or_else(|| value.as_str().and_then(|text| text.parse::<f64>().ok()))
}

fn reset_from(value: &Value) -> Option<DateTime<Utc>> {
    parse_time_field(
        value,
        &["resetsAt", "resets_at", "resetAt", "reset_at", "resets"],
    )
}

fn window_start(value: &Value, reset: Option<DateTime<Utc>>) -> Option<DateTime<Utc>> {
    let minutes = value
        .get("windowDurationMins")
        .or_else(|| value.get("window_duration_mins"))
        .and_then(number_value)?;
    reset.map(|end| end - ChronoDuration::minutes(minutes as i64))
}

fn window_for(
    id: &str,
    label: &str,
    used: f64,
    reset: Option<DateTime<Utc>>,
    start: Option<DateTime<Utc>>,
    end: Option<DateTime<Utc>>,
) -> UsageWindow {
    let (derived_start, derived_end) = duration_bounds(label, reset);
    UsageWindow::new(
        id,
        label,
        used,
        reset,
        start.or(derived_start),
        end.or(derived_end),
    )
}

fn duration_bounds(
    label: &str,
    reset: Option<DateTime<Utc>>,
) -> (Option<DateTime<Utc>>, Option<DateTime<Utc>>) {
    let lower = label.to_ascii_lowercase();
    let duration = if lower.contains("month") {
        ChronoDuration::days(30)
    } else if lower.contains("week") || lower.contains("seven") {
        ChronoDuration::days(7)
    } else if lower.contains("five") || lower.contains("session") {
        ChronoDuration::hours(5)
    } else if lower.contains("rolling") || lower.contains("day") {
        ChronoDuration::days(1)
    } else {
        ChronoDuration::days(7)
    };
    reset.map_or((None, None), |end| (Some(end - duration), Some(end)))
}

fn window_rank(label: &str) -> u8 {
    let lower = label.to_ascii_lowercase();
    if lower.contains("month") {
        4
    } else if lower.contains("week") || lower.contains("seven") {
        3
    } else if lower.contains("five") || lower.contains("session") {
        2
    } else {
        1
    }
}

fn explicit_label(value: &Value) -> Option<String> {
    ["name", "label", "title"]
        .iter()
        .find_map(|key| value.get(*key).and_then(Value::as_str))
        .map(human_label)
}

fn human_label(value: &str) -> String {
    let normalized = value
        .rsplit('/')
        .next()
        .unwrap_or(value)
        .trim()
        .replace(['_', '-'], " ");
    let normalized = match normalized.to_ascii_lowercase().as_str() {
        "weekly" | "weekly limit" => "Weekly".to_string(),
        "monthly" => "Monthly".to_string(),
        "five hour" | "fivehour" | "session" => "Five-hour".to_string(),
        "weekly all" => "Weekly all".to_string(),
        "weekly scoped" => "Weekly scoped".to_string(),
        _ => normalized,
    };
    let mut chars = normalized.chars();
    match chars.next() {
        Some(first) => first.to_uppercase().collect::<String>() + chars.as_str(),
        None => "Usage".to_string(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn maps_opencode_windows() {
        let value = json!({
            "usage": {
                "rolling": { "status": "ok", "percent": 12, "resetsAt": "2026-12-10T18:00:00Z" },
                "weekly": { "status": "ok", "percent": 43.5, "resetsAt": "2026-12-14T00:00:00Z" },
                "monthly": { "status": "ok", "percent": 81, "resetsAt": "2027-01-01T00:00:00Z" }
            }
        });
        let windows = parse_opencode(&value).unwrap();
        assert_eq!(windows.len(), 3);
        assert_eq!(windows[0].label, "Monthly");
        assert_eq!(windows[0].used_percent, 81.0);
        assert_eq!(windows[0].remaining_percent, 19.0);
        assert_eq!(
            windows[1].period_end.as_deref(),
            Some("2026-12-14T00:00:00Z")
        );
    }

    #[test]
    fn maps_codex_rate_limits() {
        let value = json!({
            "rateLimits": {
                "primary": { "usedPercent": 20, "windowDurationMins": 300, "resetsAt": 1765400000 },
                "secondary": { "usedPercent": 55, "windowDurationMins": 10080, "resetsAt": 1765900000 },
                "individualLimit": { "used": "4.5", "limit": "10", "remainingPercent": 55 }
            }
        });
        let windows = parse_codex(&value).unwrap();
        assert_eq!(windows.len(), 3);
        assert_eq!(windows[0].label, "Weekly");
        assert_eq!(windows[1].label, "Five-hour");
        assert_eq!(windows[2].label, "Monthly spend");
        assert_eq!(windows[2].used_percent, 45.0);
    }

    #[test]
    fn maps_claude_windows_and_limits() {
        let value = json!({
            "five_hour": { "utilization": 30, "resets_at": "2026-12-10T18:00:00Z" },
            "seven_day": { "utilization": 62, "resets_at": "2026-12-14T00:00:00Z" },
            "limits": [
                { "kind": "weekly_all", "percent": 64, "resets_at": "2026-12-14T00:00:00Z" }
            ]
        });
        let windows = parse_claude(&value).unwrap();
        assert_eq!(windows[0].label, "Seven-day");
        assert_eq!(windows[0].used_percent, 62.0);
        assert_eq!(windows[1].label, "Five-hour");
        assert_eq!(windows[2].label, "Weekly all");
    }

    #[test]
    fn maps_unknown_cli_windows_defensively() {
        let value = json!({
            "groups": [
                { "name": "Weekly pool", "percent": 40, "resets_at": "2026-12-14T00:00:00Z" },
                { "name": "Five hour", "used": 2, "limit": 10 }
            ]
        });
        let windows = parse_cli_windows(&value).unwrap();
        assert_eq!(windows.len(), 2);
        assert_eq!(windows[0].label, "Weekly pool");
        assert_eq!(windows[1].used_percent, 20.0);
    }

    #[test]
    fn rejects_unreadable_cli_output() {
        assert!(parse_cli_windows(&json!({ "hello": "world" })).is_none());
    }

    #[test]
    fn maps_claude_http_errors() {
        assert_eq!(claude_error_status(401), UsageStatus::SignedOut);
        assert_eq!(claude_error_status(429), UsageStatus::Error);
        assert_eq!(claude_error_status(500), UsageStatus::Error);
    }
}
