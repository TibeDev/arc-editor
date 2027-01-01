use serde::{Deserialize, Serialize};
use serde_json::Value;

use super::types::{AgentContextUsage, AgentUsageEvent, AgentUsageRecord, AgentUsageSummary};

#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct UsageMetrics {
    pub input_tokens: Option<u64>,
    pub output_tokens: Option<u64>,
    pub reasoning_tokens: Option<u64>,
    pub cache_read_tokens: Option<u64>,
    pub cache_write_tokens: Option<u64>,
    pub total_tokens: Option<u64>,
    pub context_used: Option<u64>,
    pub context_size: Option<u64>,
    pub reported_cost_usd: Option<f64>,
}

impl UsageMetrics {
    pub fn context_usage(&self) -> Option<AgentContextUsage> {
        let used = self.context_used.filter(|used| *used > 0)?;
        Some(AgentContextUsage {
            used,
            size: self.context_size.filter(|size| *size > 0),
        })
    }

    pub fn has_usage(&self) -> bool {
        self.input_tokens.is_some()
            || self.output_tokens.is_some()
            || self.reasoning_tokens.is_some()
            || self.cache_read_tokens.is_some()
            || self.cache_write_tokens.is_some()
            || self.total_tokens.is_some()
            || self.reported_cost_usd.is_some()
            || self.context_used.is_some()
    }
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum UsageLogEntry {
    Record { record: AgentUsageRecord },
    Event { event: AgentUsageEvent },
}

fn num(value: &Value, key: &str) -> Option<u64> {
    value.get(key).and_then(Value::as_u64)
}

fn cost(value: &Value) -> Option<f64> {
    for key in ["cost", "costUsd", "cost_usd"] {
        if let Some(amount) = value.get(key).and_then(Value::as_f64) {
            if amount >= 0.0 {
                return Some(amount);
            }
        }
    }
    value
        .get("cost")
        .and_then(|cost| num(cost, "amount"))
        .map(|amount| amount as f64)
}

fn text_field(value: &Value, key: &str) -> Option<String> {
    value
        .get(key)
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|text| !text.is_empty())
        .map(str::to_string)
}

fn opencode_metrics(tokens: &Value, extra: &Value) -> UsageMetrics {
    let input_tokens = num(tokens, "input");
    let output_tokens = num(tokens, "output");
    let reasoning_tokens = num(tokens, "reasoning");
    let cache_read_tokens = tokens.get("cache").and_then(|cache| num(cache, "read"));
    let cache_write_tokens = tokens.get("cache").and_then(|cache| num(cache, "write"));
    let computed = input_tokens
        .unwrap_or(0)
        .saturating_add(output_tokens.unwrap_or(0))
        .saturating_add(reasoning_tokens.unwrap_or(0))
        .saturating_add(cache_read_tokens.unwrap_or(0))
        .saturating_add(cache_write_tokens.unwrap_or(0));
    let total = num(tokens, "total").unwrap_or(computed);
    let total_tokens = (total > 0).then_some(total);
    UsageMetrics {
        input_tokens,
        output_tokens,
        reasoning_tokens,
        cache_read_tokens,
        cache_write_tokens,
        total_tokens,
        context_used: total_tokens,
        context_size: extra
            .get("modelContextWindow")
            .and_then(Value::as_u64)
            .or_else(|| extra.get("contextWindow").and_then(Value::as_u64))
            .or_else(|| {
                extra
                    .get("model")
                    .and_then(|model| model.get("contextWindow"))
                    .and_then(Value::as_u64)
            })
            .filter(|size| *size > 0),
        reported_cost_usd: cost(tokens).or_else(|| cost(extra)),
    }
}

pub fn opencode_v2_usage(data: &Value, session: &str) -> Option<(String, UsageMetrics)> {
    let tokens = data.get("tokens")?;
    let metrics = opencode_metrics(tokens, data);
    if !metrics.has_usage() {
        return None;
    }
    let message = text_field(data, "assistantMessageID")
        .or_else(|| text_field(data, "messageID"))
        .unwrap_or_else(|| "message".to_string());
    let ordinal = num(data, "ordinal").unwrap_or_default();
    Some((
        format!("opencode:v2:{session}:{message}:{ordinal}"),
        metrics,
    ))
}

pub fn opencode_v1_usage(info: &Value, session: &str) -> Option<(String, UsageMetrics)> {
    if info.get("role").and_then(Value::as_str) != Some("assistant") {
        return None;
    }
    let tokens = info.get("tokens")?;
    let metrics = opencode_metrics(tokens, info);
    if !metrics.has_usage() {
        return None;
    }
    let message = text_field(info, "id").unwrap_or_else(|| "message".to_string());
    Some((format!("opencode:v1:{session}:{message}"), metrics))
}

pub fn codex_usage(
    token_usage: &Value,
    session: &str,
    turn_id: &str,
) -> Option<(String, UsageMetrics)> {
    let context_size = num(token_usage, "modelContextWindow").filter(|size| *size > 0);
    let last = token_usage.get("last").unwrap_or(&Value::Null);
    let total = token_usage.get("total").unwrap_or(&Value::Null);
    let source = if last.get("totalTokens").and_then(Value::as_u64).unwrap_or(0) > 0 {
        last
    } else {
        total
    };
    let input_tokens = num(source, "inputTokens");
    let output_tokens = num(source, "outputTokens");
    let reasoning_tokens = num(source, "reasoningOutputTokens");
    let cache_read_tokens = num(source, "cachedInputTokens");
    let total_tokens = num(source, "totalTokens")
        .filter(|value| *value > 0)
        .or_else(|| input_tokens.map(|input| input.saturating_add(output_tokens.unwrap_or(0))));
    let metrics = UsageMetrics {
        input_tokens,
        output_tokens,
        reasoning_tokens,
        cache_read_tokens,
        cache_write_tokens: None,
        total_tokens,
        context_used: total_tokens,
        context_size,
        reported_cost_usd: None,
    };
    if !metrics.has_usage() {
        return None;
    }
    let turn = if turn_id.is_empty() { "turn" } else { turn_id };
    Some((format!("codex:{session}:{turn}"), metrics))
}

pub fn acp_usage(session: &str, update: &Value, seq: u64) -> Option<(String, UsageMetrics)> {
    let input = ["inputTokens", "input_tokens", "input"]
        .iter()
        .find_map(|key| num(update, key));
    let output = ["outputTokens", "output_tokens", "output"]
        .iter()
        .find_map(|key| num(update, key));
    let cache_read = ["cachedInputTokens", "cacheReadTokens", "cache_read_tokens"]
        .iter()
        .find_map(|key| num(update, key));
    let context_used = num(update, "used").filter(|used| *used > 0);
    let context_size = num(update, "size").filter(|size| *size > 0);
    let reported_cost_usd = cost(update);
    let total_tokens = match (input, output) {
        (Some(input), Some(output)) => Some(input.saturating_add(output)),
        (Some(input), None) => Some(input),
        (None, Some(output)) => Some(output),
        (None, None) => None,
    };
    let metrics = UsageMetrics {
        input_tokens: input,
        output_tokens: output,
        reasoning_tokens: None,
        cache_read_tokens: cache_read,
        cache_write_tokens: None,
        total_tokens,
        context_used,
        context_size,
        reported_cost_usd,
    };
    if !metrics.has_usage() {
        return None;
    }
    Some((format!("acp:{session}:{seq}"), metrics))
}

fn sum_optional(values: impl Iterator<Item = Option<u64>>) -> Option<u64> {
    let present: Vec<u64> = values.flatten().collect();
    if present.is_empty() {
        None
    } else {
        Some(present.iter().copied().fold(0, u64::saturating_add))
    }
}

pub fn summarize(
    records: &[AgentUsageRecord],
    events: &[AgentUsageEvent],
    context_usage: Option<&AgentContextUsage>,
) -> AgentUsageSummary {
    let input_tokens = sum_optional(records.iter().map(|record| record.input_tokens));
    let output_tokens = sum_optional(records.iter().map(|record| record.output_tokens));
    let reasoning_tokens = sum_optional(records.iter().map(|record| record.reasoning_tokens));
    let cache_read_tokens = sum_optional(records.iter().map(|record| record.cache_read_tokens));
    let cache_write_tokens = sum_optional(records.iter().map(|record| record.cache_write_tokens));
    let total_tokens = sum_optional(records.iter().map(|record| record.total_tokens));
    let costs: Vec<f64> = records
        .iter()
        .filter_map(|record| record.reported_cost_usd)
        .collect();
    let reported_cost_usd = if costs.is_empty() {
        None
    } else {
        Some(costs.iter().copied().sum())
    };
    let mut peak_context_used = records
        .iter()
        .filter_map(|record| record.context_used)
        .max();
    let mut context_size = records.iter().rev().find_map(|record| record.context_size);
    if let Some(usage) = context_usage {
        if usage.used > 0 {
            peak_context_used = Some(peak_context_used.unwrap_or(0).max(usage.used));
        }
        if let Some(size) = usage.size.filter(|size| *size > 0) {
            context_size = Some(size);
        }
    }
    AgentUsageSummary {
        input_tokens,
        output_tokens,
        reasoning_tokens,
        cache_read_tokens,
        cache_write_tokens,
        total_tokens,
        reported_cost_usd,
        cost_reported: reported_cost_usd.is_some(),
        peak_context_used,
        context_size,
        provider_steps: records.len() as u32,
        compactions: events
            .iter()
            .filter(|event| event.kind == "compaction")
            .count() as u32,
        fresh_sessions: events
            .iter()
            .filter(|event| event.kind == "fresh-session")
            .count() as u32,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn parses_opencode_v2_and_dedupes_step_key() {
        let data = json!({
            "assistantMessageID": "msg-1",
            "ordinal": 2,
            "tokens": { "input": 50, "output": 7, "reasoning": 3, "cache": { "read": 9, "write": 1 } },
            "cost": 0.004
        });
        let (step, metrics) = opencode_v2_usage(&data, "sess").unwrap();
        assert_eq!(step, "opencode:v2:sess:msg-1:2");
        assert_eq!(metrics.total_tokens, Some(70));
        assert_eq!(metrics.context_used, Some(70));
        assert_eq!(metrics.reported_cost_usd, Some(0.004));
    }

    #[test]
    fn ignores_non_assistant_opencode_messages() {
        assert!(opencode_v1_usage(
            &json!({ "id": "u1", "role": "user", "tokens": { "input": 10 } }),
            "sess"
        )
        .is_none());
    }

    #[test]
    fn parses_codex_last_usage() {
        let usage = json!({
            "last": { "inputTokens": 10, "cachedInputTokens": 2, "outputTokens": 5, "reasoningOutputTokens": 1, "totalTokens": 15 },
            "modelContextWindow": 500
        });
        let (step, metrics) = codex_usage(&usage, "thread", "turn-1").unwrap();
        assert_eq!(step, "codex:thread:turn-1");
        assert_eq!(metrics.input_tokens, Some(10));
        assert_eq!(metrics.cache_read_tokens, Some(2));
        assert_eq!(metrics.reasoning_tokens, Some(1));
        assert_eq!(metrics.context_size, Some(500));
    }

    #[test]
    fn parses_acp_usage_update_cost_and_context() {
        let (_, metrics) = acp_usage(
            "sess",
            &json!({ "used": 80, "size": 1000, "inputTokens": 90, "outputTokens": 15, "cost": 0.02 }),
            1,
        )
        .unwrap();
        assert_eq!(metrics.total_tokens, Some(105));
        assert_eq!(metrics.context_used, Some(80));
        assert_eq!(metrics.context_size, Some(1000));
        assert_eq!(metrics.reported_cost_usd, Some(0.02));
    }

    #[test]
    fn summarizes_records_and_events() {
        let records = vec![AgentUsageRecord {
            id: "a".into(),
            thread_id: "t".into(),
            run_id: "r".into(),
            step_id: "a".into(),
            timestamp: "now".into(),
            provider: "opencode".into(),
            model: Some("p/m".into()),
            input_tokens: Some(100),
            output_tokens: Some(20),
            reasoning_tokens: None,
            cache_read_tokens: Some(5),
            cache_write_tokens: None,
            total_tokens: Some(125),
            context_used: Some(125),
            context_size: None,
            reported_cost_usd: Some(0.01),
            cost_source: "reported".into(),
        }];
        let events = vec![
            AgentUsageEvent {
                id: "e1".into(),
                thread_id: "t".into(),
                run_id: "r".into(),
                timestamp: "now".into(),
                kind: "compaction".into(),
                provider: "opencode".into(),
                reason: None,
                before_used: None,
                after_used: None,
            },
            AgentUsageEvent {
                id: "e2".into(),
                thread_id: "t".into(),
                run_id: "r".into(),
                timestamp: "now".into(),
                kind: "fresh-session".into(),
                provider: "opencode".into(),
                reason: Some("manual".into()),
                before_used: None,
                after_used: None,
            },
        ];
        let summary = summarize(
            &records,
            &events,
            Some(&AgentContextUsage {
                used: 200,
                size: Some(1000),
            }),
        );
        assert_eq!(summary.total_tokens, Some(125));
        assert_eq!(summary.reported_cost_usd, Some(0.01));
        assert_eq!(summary.peak_context_used, Some(200));
        assert_eq!(summary.context_size, Some(1000));
        assert_eq!(summary.compactions, 1);
        assert_eq!(summary.fresh_sessions, 1);
    }
}
