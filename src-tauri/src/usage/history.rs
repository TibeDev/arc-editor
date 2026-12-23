use std::collections::BTreeMap;
use std::fs::{self, File};
use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};

use chrono::{DateTime, Duration as ChronoDuration, Utc};
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::fsutil::write_private_file;

use super::{iso_time, ProviderUsage, UsageHistoryPoint, UsageWindow};

const HISTORY_VERSION: u32 = 1;
const HISTORY_FILE: &str = "history.json";
const MAX_AGE_DAYS: i64 = 180;
const MIN_FORECAST_SPAN_HOURS: i64 = 6;

#[derive(Serialize, Deserialize, Clone, Debug)]
pub(super) struct HistoryFile {
    version: u32,
    snapshots: Vec<Snapshot>,
}

impl Default for HistoryFile {
    fn default() -> Self {
        Self {
            version: HISTORY_VERSION,
            snapshots: Vec::new(),
        }
    }
}

#[derive(Serialize, Deserialize, Clone, Debug)]
struct Snapshot {
    provider: String,
    window: String,
    at: String,
    used_percent: f64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    reset_at: Option<String>,
}

#[derive(Default)]
struct DayTotals {
    tokens: u64,
    cost: f64,
    has_cost: bool,
}

pub(super) fn load(dir: &Path) -> HistoryFile {
    let now = Utc::now();
    let mut history = fs::read_to_string(dir.join(HISTORY_FILE))
        .ok()
        .and_then(|text| serde_json::from_str::<HistoryFile>(&text).ok())
        .filter(|history| history.version <= HISTORY_VERSION)
        .unwrap_or_default();
    history.version = HISTORY_VERSION;
    prune(&mut history, now);
    history
}

pub(super) fn save(dir: &Path, history: &HistoryFile) -> std::io::Result<()> {
    let body = serde_json::to_vec(history).map_err(std::io::Error::other)?;
    write_private_file(&dir.join(HISTORY_FILE), &body)
}

pub(super) fn record_snapshot(
    history: &mut HistoryFile,
    provider: &str,
    window: &UsageWindow,
    now: DateTime<Utc>,
) -> bool {
    prune(history, now);
    let at = iso_time(now);
    let hour = hour_key(&at);
    if let Some(existing) = history.snapshots.iter_mut().find(|snapshot| {
        snapshot.provider == provider
            && snapshot.window == window.id
            && hour_key(&snapshot.at) == hour
    }) {
        let changed = existing.used_percent != window.used_percent
            || existing.at != at
            || existing.reset_at != window.reset_at;
        existing.used_percent = window.used_percent;
        existing.at = at;
        existing.reset_at = window.reset_at.clone();
        return changed;
    }
    history.snapshots.push(Snapshot {
        provider: provider.to_string(),
        window: window.id.clone(),
        at,
        used_percent: window.used_percent,
        reset_at: window.reset_at.clone(),
    });
    true
}

pub(super) fn merge(usage: &mut ProviderUsage, history: &HistoryFile, now: DateTime<Utc>) {
    let Some(primary) = usage.windows.first().cloned() else {
        usage.history.clear();
        return;
    };
    let period_start = primary.period_start.as_deref().and_then(parse_at);
    let period_end = primary.period_end.as_deref().and_then(parse_at);
    let mut points: Vec<UsageHistoryPoint> = history
        .snapshots
        .iter()
        .filter(|snapshot| snapshot.provider == usage.driver && snapshot.window == primary.id)
        .map(|snapshot| UsageHistoryPoint {
            at: snapshot.at.clone(),
            percent: Some(snapshot.used_percent),
            estimated: false,
            tokens: None,
            cost_usd: None,
        })
        .collect();
    let mut local = local_history(&usage.driver, now);
    estimate_local_percent(&mut local, primary.used_percent, period_start, period_end);
    points.extend(local);
    if let (Some(start), Some(end)) = (period_start, period_end) {
        points.retain(|point| parse_at(&point.at).is_some_and(|at| at >= start && at <= end));
    } else {
        let cutoff = now - ChronoDuration::days(30);
        points.retain(|point| parse_at(&point.at).is_some_and(|at| at >= cutoff));
    }
    points.sort_by(|left, right| left.at.cmp(&right.at));
    usage.history = points;
    let samples: Vec<(DateTime<Utc>, f64)> = usage
        .history
        .iter()
        .filter_map(|point| {
            let at = parse_at(&point.at)?;
            let percent = point.percent?;
            percent.is_finite().then_some((at, percent))
        })
        .collect();
    apply_forecast(usage, &samples, primary.used_percent, period_end, now);
}

fn apply_forecast(
    usage: &mut ProviderUsage,
    samples: &[(DateTime<Utc>, f64)],
    current: f64,
    period_end: Option<DateTime<Utc>>,
    now: DateTime<Utc>,
) {
    let forecast = forecast_points(samples, current, period_end, now);
    usage.average_per_day = forecast.average_per_day;
    usage.projected_percent = forecast.projected_percent;
    usage.projected_exhaustion_at = forecast.projected_exhaustion_at;
    usage.forecast_insufficient = forecast.insufficient;
}

struct Forecast {
    average_per_day: Option<f64>,
    projected_percent: Option<f64>,
    projected_exhaustion_at: Option<String>,
    insufficient: bool,
}

fn forecast_points(
    samples: &[(DateTime<Utc>, f64)],
    current: f64,
    period_end: Option<DateTime<Utc>>,
    now: DateTime<Utc>,
) -> Forecast {
    let mut sorted = samples.to_vec();
    sorted.sort_by_key(|(at, _)| *at);
    let Some((first_at, _)) = sorted.first() else {
        return Forecast {
            average_per_day: None,
            projected_percent: None,
            projected_exhaustion_at: None,
            insufficient: true,
        };
    };
    let Some((last_at, _)) = sorted.last() else {
        return Forecast {
            average_per_day: None,
            projected_percent: None,
            projected_exhaustion_at: None,
            insufficient: true,
        };
    };
    if sorted.len() < 2 || *last_at - *first_at < ChronoDuration::hours(MIN_FORECAST_SPAN_HOURS) {
        return Forecast {
            average_per_day: None,
            projected_percent: None,
            projected_exhaustion_at: None,
            insufficient: true,
        };
    }
    let origin = *first_at;
    let mut sum_x = 0.0;
    let mut sum_y = 0.0;
    let mut sum_xx = 0.0;
    let mut sum_xy = 0.0;
    for (at, percent) in &sorted {
        let x = (*at - origin).num_minutes() as f64 / 1440.0;
        let y = *percent;
        sum_x += x;
        sum_y += y;
        sum_xx += x * x;
        sum_xy += x * y;
    }
    let count = sorted.len() as f64;
    let denominator = count * sum_xx - sum_x * sum_x;
    if denominator.abs() < f64::EPSILON {
        return Forecast {
            average_per_day: None,
            projected_percent: None,
            projected_exhaustion_at: None,
            insufficient: true,
        };
    }
    let slope = (count * sum_xy - sum_x * sum_y) / denominator;
    if !slope.is_finite() {
        return Forecast {
            average_per_day: None,
            projected_percent: None,
            projected_exhaustion_at: None,
            insufficient: true,
        };
    }
    let average_per_day = slope.max(0.0);
    if slope <= 0.0 {
        return Forecast {
            average_per_day: Some(average_per_day),
            projected_percent: Some(current),
            projected_exhaustion_at: None,
            insufficient: false,
        };
    }
    let days_remaining = period_end
        .map(|end| (end - now).num_minutes() as f64 / 1440.0)
        .unwrap_or(7.0)
        .max(0.0);
    let projected_percent = current + slope * days_remaining;
    let exhaustion = if current < 100.0 {
        let days = (100.0 - current) / slope;
        DateTime::from_timestamp_millis(now.timestamp_millis() + (days * 86_400_000.0) as i64)
    } else {
        None
    };
    Forecast {
        average_per_day: Some(average_per_day),
        projected_percent: Some(projected_percent.max(0.0)),
        projected_exhaustion_at: exhaustion.map(iso_time),
        insufficient: false,
    }
}

fn estimate_local_percent(
    points: &mut [UsageHistoryPoint],
    current: f64,
    period_start: Option<DateTime<Utc>>,
    period_end: Option<DateTime<Utc>>,
) {
    let (Some(start), Some(end)) = (period_start, period_end) else {
        return;
    };
    if current <= 0.0 {
        return;
    }
    let total_cost: f64 = points
        .iter()
        .filter(|point| {
            point.cost_usd.is_some()
                && parse_at(&point.at).is_some_and(|at| at >= start && at <= end)
        })
        .filter_map(|point| point.cost_usd)
        .sum();
    if total_cost <= 0.0 {
        return;
    }
    points.sort_by(|left, right| left.at.cmp(&right.at));
    let mut cumulative = 0.0;
    for point in points {
        let in_period = parse_at(&point.at).is_some_and(|at| at >= start && at <= end);
        if !in_period {
            continue;
        }
        if let Some(cost) = point.cost_usd {
            cumulative += cost;
            point.percent = Some((current * cumulative / total_cost).max(0.0));
            point.estimated = true;
        }
    }
}

fn local_history(driver: &str, now: DateTime<Utc>) -> Vec<UsageHistoryPoint> {
    match driver {
        "opencode" => opencode_history(now),
        "claude" => claude_history(now),
        _ => Vec::new(),
    }
}

fn opencode_history(now: DateTime<Utc>) -> Vec<UsageHistoryPoint> {
    let Some(path) = opencode_db_path() else {
        return Vec::new();
    };
    let Ok(connection) = rusqlite::Connection::open_with_flags(
        path,
        rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY | rusqlite::OpenFlags::SQLITE_OPEN_NO_MUTEX,
    ) else {
        return Vec::new();
    };
    let cutoff = (now - ChronoDuration::days(MAX_AGE_DAYS)).timestamp_millis();
    let Ok(mut statement) = connection.prepare(
        "SELECT time_created, cost, COALESCE(tokens_input, 0) + COALESCE(tokens_output, 0) + COALESCE(tokens_reasoning, 0) + COALESCE(tokens_cache_read, 0) + COALESCE(tokens_cache_write, 0) FROM session WHERE json_extract(model, '$.providerID') = 'opencode-go' AND time_created >= ?1",
    ) else {
        return Vec::new();
    };
    let Ok(rows) = statement.query_map([cutoff], |row| {
        Ok((
            row.get::<_, i64>(0)?,
            row.get::<_, f64>(1).unwrap_or(0.0),
            row.get::<_, i64>(2).unwrap_or(0),
        ))
    }) else {
        return Vec::new();
    };
    let mut days: BTreeMap<String, DayTotals> = BTreeMap::new();
    for row in rows.flatten() {
        let (created, cost, tokens) = row;
        let Some(at) = DateTime::from_timestamp_millis(created) else {
            continue;
        };
        let totals = days.entry(day_key(at)).or_default();
        totals.tokens = totals.tokens.saturating_add(tokens.max(0) as u64);
        totals.cost += cost.max(0.0);
        totals.has_cost = true;
    }
    day_points(days)
}

fn claude_history(now: DateTime<Utc>) -> Vec<UsageHistoryPoint> {
    let Some(root) = claude_root().map(|root| root.join("projects")) else {
        return Vec::new();
    };
    if !root.is_dir() {
        return Vec::new();
    }
    let cutoff = now - ChronoDuration::days(MAX_AGE_DAYS);
    let mut files = Vec::new();
    collect_jsonl(&root, &mut files);
    let mut days: BTreeMap<String, DayTotals> = BTreeMap::new();
    for file in files {
        let Ok(handle) = File::open(&file) else {
            continue;
        };
        for line in BufReader::new(handle).lines().map_while(Result::ok) {
            let Ok(value) = serde_json::from_str::<Value>(&line) else {
                continue;
            };
            let Some(at) = value
                .get("timestamp")
                .and_then(Value::as_str)
                .and_then(parse_at)
            else {
                continue;
            };
            if at < cutoff {
                continue;
            }
            let Some(usage) = value
                .get("message")
                .and_then(|message| message.get("usage"))
            else {
                continue;
            };
            let tokens = token_total(usage);
            let cost = value
                .get("totalCostUSD")
                .or_else(|| value.get("costUSD"))
                .or_else(|| value.pointer("/message/costUSD"))
                .and_then(Value::as_f64);
            if tokens == 0 && cost.is_none() {
                continue;
            }
            let totals = days.entry(day_key(at)).or_default();
            totals.tokens = totals.tokens.saturating_add(tokens);
            if let Some(cost) = cost {
                totals.cost += cost.max(0.0);
                totals.has_cost = true;
            }
        }
    }
    day_points(days)
}

fn token_total(usage: &Value) -> u64 {
    [
        "input_tokens",
        "output_tokens",
        "cache_creation_input_tokens",
        "cache_read_input_tokens",
    ]
    .iter()
    .filter_map(|key| usage.get(*key).and_then(Value::as_u64))
    .fold(0u64, |total, value| total.saturating_add(value))
}

fn day_points(days: BTreeMap<String, DayTotals>) -> Vec<UsageHistoryPoint> {
    days.into_iter()
        .map(|(day, totals)| UsageHistoryPoint {
            at: format!("{day}T00:00:00Z"),
            percent: None,
            estimated: false,
            tokens: Some(totals.tokens),
            cost_usd: totals.has_cost.then_some(totals.cost),
        })
        .collect()
}

fn collect_jsonl(dir: &Path, files: &mut Vec<PathBuf>) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        let Ok(kind) = entry.file_type() else {
            continue;
        };
        if kind.is_dir() {
            collect_jsonl(&path, files);
        } else if path
            .extension()
            .is_some_and(|extension| extension == "jsonl")
        {
            files.push(path);
        }
    }
}

fn opencode_db_path() -> Option<PathBuf> {
    let data = std::env::var_os("XDG_DATA_HOME")
        .map(PathBuf::from)
        .or_else(|| home_dir().map(|home| home.join(".local").join("share")))?;
    Some(data.join("opencode").join("opencode.db"))
}

fn claude_root() -> Option<PathBuf> {
    std::env::var_os("CLAUDE_CONFIG_DIR")
        .map(PathBuf::from)
        .or_else(|| home_dir().map(|home| home.join(".claude")))
}

fn home_dir() -> Option<PathBuf> {
    std::env::var_os("HOME")
        .or_else(|| std::env::var_os("USERPROFILE"))
        .map(PathBuf::from)
}

fn day_key(value: DateTime<Utc>) -> String {
    value.format("%Y-%m-%d").to_string()
}

fn hour_key(value: &str) -> Option<String> {
    parse_at(value).map(|at| at.format("%Y-%m-%dT%H").to_string())
}

fn parse_at(value: &str) -> Option<DateTime<Utc>> {
    DateTime::parse_from_rfc3339(value)
        .ok()
        .map(|value| value.with_timezone(&Utc))
}

fn prune(history: &mut HistoryFile, now: DateTime<Utc>) {
    let cutoff = now - ChronoDuration::days(MAX_AGE_DAYS);
    history
        .snapshots
        .retain(|snapshot| parse_at(&snapshot.at).is_some_and(|at| at >= cutoff));
}

#[cfg(test)]
mod tests {
    use super::*;

    fn at(text: &str) -> DateTime<Utc> {
        parse_at(text).unwrap()
    }

    #[test]
    fn forecast_needs_two_points_spanning_six_hours() {
        let now = at("2026-12-10T12:00:00Z");
        let empty = forecast_points(&[], 40.0, None, now);
        assert!(empty.insufficient);
        let one = forecast_points(&[(now, 40.0)], 40.0, None, now);
        assert!(one.insufficient);
        let short = forecast_points(
            &[(now - ChronoDuration::hours(2), 30.0), (now, 40.0)],
            40.0,
            None,
            now,
        );
        assert!(short.insufficient);
    }

    #[test]
    fn forecast_projects_percent_and_exhaustion() {
        let now = at("2026-12-10T12:00:00Z");
        let end = now + ChronoDuration::days(4);
        let samples = [
            (now - ChronoDuration::days(2), 20.0),
            (now - ChronoDuration::days(1), 30.0),
            (now, 40.0),
        ];
        let forecast = forecast_points(&samples, 40.0, Some(end), now);
        assert!(!forecast.insufficient);
        assert!((forecast.average_per_day.unwrap() - 10.0).abs() < 0.01);
        assert!(forecast.projected_percent.unwrap() > 40.0);
        assert!(forecast.projected_exhaustion_at.is_some());
    }

    #[test]
    fn flat_forecast_has_no_exhaustion_date() {
        let now = at("2026-12-10T12:00:00Z");
        let samples = [(now - ChronoDuration::days(1), 40.0), (now, 40.0)];
        let forecast = forecast_points(&samples, 40.0, None, now);
        assert!(!forecast.insufficient);
        assert_eq!(forecast.average_per_day, Some(0.0));
        assert_eq!(forecast.projected_percent, Some(40.0));
        assert!(forecast.projected_exhaustion_at.is_none());
    }

    #[test]
    fn local_percent_points_are_cumulative() {
        let mut points = vec![
            local_point("2026-12-02T00:00:00Z", 10.0),
            local_point("2026-12-03T00:00:00Z", 30.0),
        ];
        estimate_local_percent(
            &mut points,
            40.0,
            Some(at("2026-12-01T00:00:00Z")),
            Some(at("2027-01-01T00:00:00Z")),
        );
        assert!((points[0].percent.unwrap() - 10.0).abs() < 0.01);
        assert!((points[1].percent.unwrap() - 40.0).abs() < 0.01);
        assert!(points[0].estimated);
        assert!(points[1].estimated);
    }

    #[test]
    fn records_one_snapshot_per_hour_and_prunes_old_points() {
        let mut history = HistoryFile::default();
        let now = at("2026-12-10T12:10:00Z");
        history.snapshots.push(Snapshot {
            provider: "opencode".to_string(),
            window: "monthly".to_string(),
            at: iso_time(now - ChronoDuration::days(200)),
            used_percent: 1.0,
            reset_at: None,
        });
        let window = window(20.0);
        assert!(record_snapshot(&mut history, "opencode", &window, now));
        assert_eq!(history.snapshots.len(), 1);
        assert!(record_snapshot(
            &mut history,
            "opencode",
            &window,
            now + ChronoDuration::minutes(20)
        ));
        assert_eq!(history.snapshots.len(), 1);
    }

    #[test]
    fn private_history_file_is_written() {
        let dir = crate::test_support::test_dir("usage-history");
        let mut history = HistoryFile::default();
        record_snapshot(
            &mut history,
            "claude",
            &window(15.0),
            at("2026-12-10T12:00:00Z"),
        );
        save(&dir, &history).unwrap();
        let path = dir.join(HISTORY_FILE);
        assert!(path.is_file());
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mode = fs::metadata(&path).unwrap().permissions().mode();
            assert_eq!(mode & 0o777, 0o600);
        }
        let loaded = load(&dir);
        assert_eq!(loaded.snapshots.len(), 1);
    }

    fn local_point(at: &str, cost: f64) -> UsageHistoryPoint {
        UsageHistoryPoint {
            at: at.to_string(),
            percent: None,
            estimated: false,
            tokens: None,
            cost_usd: Some(cost),
        }
    }

    fn window(used: f64) -> UsageWindow {
        UsageWindow {
            id: "monthly".to_string(),
            label: "Monthly".to_string(),
            used_percent: used,
            remaining_percent: 100.0 - used,
            reset_at: Some("2027-01-01T00:00:00Z".to_string()),
            period_start: Some("2026-12-01T00:00:00Z".to_string()),
            period_end: Some("2027-01-01T00:00:00Z".to_string()),
        }
    }
}
