use serde::Serialize;
use serde_json::Value;
use std::collections::HashMap;
use std::sync::{Mutex, OnceLock};

use super::ids::iso_now;
use crate::sync::MutexExt;

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct BenchUsageSample {
    pub provider: String,
    pub key: String,
    pub session: String,
    pub timestamp: String,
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

#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct BenchEvent {
    pub kind: String,
    pub provider: String,
    pub session: String,
    pub timestamp: String,
}

#[derive(Default)]
struct BenchState {
    samples: Vec<BenchUsageSample>,
    sample_keys: HashMap<String, usize>,
    events: Vec<BenchEvent>,
    codex_totals: HashMap<String, CodexTotals>,
    acp_totals: HashMap<String, AcpTotals>,
}

#[derive(Default, Clone, Copy)]
struct CodexTotals {
    input: u64,
    cached_input: u64,
    output: u64,
    reasoning: u64,
    total: Option<u64>,
}

#[derive(Default, Clone, Copy)]
struct AcpTotals {
    input: u64,
    output: u64,
    cached_input: u64,
    cost: f64,
}

fn state() -> &'static Mutex<BenchState> {
    static STATE: OnceLock<Mutex<BenchState>> = OnceLock::new();
    STATE.get_or_init(|| Mutex::new(BenchState::default()))
}

fn text_field(value: &Value, key: &str) -> Option<String> {
    value
        .get(key)
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|text| !text.is_empty())
        .map(str::to_string)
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

fn opencode_fields(tokens: &Value, extra: &Value) -> (BenchUsageSample, u64) {
    let input = num(tokens, "input");
    let output = num(tokens, "output");
    let reasoning = num(tokens, "reasoning");
    let cache_read = tokens.get("cache").and_then(|cache| num(cache, "read"));
    let cache_write = tokens.get("cache").and_then(|cache| num(cache, "write"));
    let empty = BenchUsageSample {
        provider: "opencode".to_string(),
        key: String::new(),
        session: String::new(),
        timestamp: iso_now(),
        input_tokens: input,
        output_tokens: output,
        reasoning_tokens: reasoning,
        cache_read_tokens: cache_read,
        cache_write_tokens: cache_write,
        total_tokens: None,
        context_used: None,
        context_size: None,
        reported_cost_usd: cost(tokens).or_else(|| cost(extra)),
    };
    let computed = input
        .unwrap_or(0)
        .saturating_add(output.unwrap_or(0))
        .saturating_add(reasoning.unwrap_or(0))
        .saturating_add(cache_read.unwrap_or(0))
        .saturating_add(cache_write.unwrap_or(0));
    let total = num(tokens, "total").unwrap_or(computed);
    let mut sample = empty;
    sample.total_tokens = (total > 0).then_some(total);
    sample.context_used = sample.total_tokens;
    (sample, computed)
}

fn upsert_sample(state: &mut BenchState, sample: BenchUsageSample) {
    if let Some(index) = state.sample_keys.get(&sample.key).copied() {
        state.samples[index] = sample;
    } else {
        state
            .sample_keys
            .insert(sample.key.clone(), state.samples.len());
        state.samples.push(sample);
    }
}

pub fn record_opencode_v2_step(data: &Value, session: &str) {
    let Some(tokens) = data.get("tokens") else {
        return;
    };
    let (mut sample, computed) = opencode_fields(tokens, data);
    if computed == 0 && sample.reported_cost_usd.is_none() {
        return;
    }
    let message = text_field(data, "assistantMessageID")
        .or_else(|| text_field(data, "messageID"))
        .unwrap_or_else(|| "message".to_string());
    let ordinal = num(data, "ordinal").unwrap_or_default();
    let session = if session.is_empty() {
        text_field(data, "sessionID").unwrap_or_default()
    } else {
        session.to_string()
    };
    sample.session = session.clone();
    sample.key = format!("opencode:v2:{session}:{message}:{ordinal}");
    sample.context_size = data
        .get("modelContextWindow")
        .and_then(Value::as_u64)
        .or_else(|| data.get("contextWindow").and_then(Value::as_u64))
        .filter(|size| *size > 0);
    let mut state = state().lock_or_recover();
    upsert_sample(&mut state, sample);
}

pub fn record_opencode_message(info: &Value, session: &str) {
    if info.get("role").and_then(Value::as_str) != Some("assistant") {
        return;
    }
    let Some(tokens) = info.get("tokens") else {
        return;
    };
    let (mut sample, computed) = opencode_fields(tokens, info);
    if computed == 0 && sample.reported_cost_usd.is_none() {
        return;
    }
    let message = text_field(info, "id").unwrap_or_else(|| "message".to_string());
    sample.session = session.to_string();
    sample.key = format!("opencode:v1:{session}:{message}");
    sample.context_size = info
        .get("modelContextWindow")
        .and_then(Value::as_u64)
        .filter(|size| *size > 0);
    let mut state = state().lock_or_recover();
    upsert_sample(&mut state, sample);
}

fn codex_totals(value: &Value) -> CodexTotals {
    CodexTotals {
        input: num(value, "inputTokens").unwrap_or_default(),
        cached_input: num(value, "cachedInputTokens").unwrap_or_default(),
        output: num(value, "outputTokens").unwrap_or_default(),
        reasoning: num(value, "reasoningOutputTokens").unwrap_or_default(),
        total: num(value, "totalTokens"),
    }
}

pub fn record_codex_token_usage(thread: &str, turn_id: &str, token_usage: &Value) {
    let context_size = num(token_usage, "modelContextWindow").filter(|size| *size > 0);
    let last = token_usage.get("last").unwrap_or(&Value::Null);
    let mut state = state().lock_or_recover();
    let session = thread.to_string();
    if let Some(total_value) = token_usage.get("total") {
        let next = codex_totals(total_value);
        let previous = state
            .codex_totals
            .get(&session)
            .copied()
            .unwrap_or_default();
        let first = !state.codex_totals.contains_key(&session);
        let reset = previous.input > next.input
            || previous.output > next.output
            || previous.cached_input > next.cached_input;
        let baseline = if first || reset {
            CodexTotals::default()
        } else {
            previous
        };
        let input = next.input.saturating_sub(baseline.input);
        let cached_input = next.cached_input.saturating_sub(baseline.cached_input);
        let output = next.output.saturating_sub(baseline.output);
        let reasoning = next.reasoning.saturating_sub(baseline.reasoning);
        let total = match (next.total, baseline.total) {
            (Some(current), Some(old)) => Some(current.saturating_sub(old)),
            (Some(current), None) if !first && !reset => Some(current),
            _ => None,
        };
        state.codex_totals.insert(session.clone(), next);
        if input == 0 && output == 0 && cached_input == 0 && reasoning == 0 {
            return;
        }
        let total = total.unwrap_or_else(|| input.saturating_add(output));
        let sample = BenchUsageSample {
            provider: "codex".to_string(),
            key: format!("codex:total:{session}:{}", state.sample_keys.len()),
            session,
            timestamp: iso_now(),
            input_tokens: (input > 0).then_some(input),
            output_tokens: (output > 0).then_some(output),
            reasoning_tokens: (reasoning > 0).then_some(reasoning),
            cache_read_tokens: (cached_input > 0).then_some(cached_input),
            cache_write_tokens: None,
            total_tokens: (total > 0).then_some(total),
            context_used: last
                .get("totalTokens")
                .and_then(Value::as_u64)
                .filter(|used| *used > 0)
                .or_else(|| (total > 0).then_some(total)),
            context_size,
            reported_cost_usd: None,
        };
        upsert_sample(&mut state, sample);
        return;
    }
    let last = codex_totals(last);
    let total = last
        .total
        .unwrap_or_else(|| last.input.saturating_add(last.output));
    if total == 0 {
        return;
    }
    let turn = if turn_id.is_empty() { "turn" } else { turn_id };
    let sample = BenchUsageSample {
        provider: "codex".to_string(),
        key: format!("codex:last:{session}:{turn}"),
        session: session.clone(),
        timestamp: iso_now(),
        input_tokens: (last.input > 0).then_some(last.input),
        output_tokens: (last.output > 0).then_some(last.output),
        reasoning_tokens: (last.reasoning > 0).then_some(last.reasoning),
        cache_read_tokens: (last.cached_input > 0).then_some(last.cached_input),
        cache_write_tokens: None,
        total_tokens: Some(total),
        context_used: Some(total),
        context_size,
        reported_cost_usd: None,
    };
    upsert_sample(&mut state, sample);
}

fn acp_number(update: &Value, keys: &[&str]) -> Option<u64> {
    keys.iter().find_map(|key| num(update, key))
}

pub fn record_acp_usage(session: &str, update: &Value) {
    let context_used = num(update, "used").filter(|used| *used > 0);
    let context_size = num(update, "size").filter(|size| *size > 0);
    let input = acp_number(update, &["inputTokens", "input_tokens", "input"]);
    let output = acp_number(update, &["outputTokens", "output_tokens", "output"]);
    let cached = acp_number(
        update,
        &["cachedInputTokens", "cacheReadTokens", "cache_read_tokens"],
    );
    let reported_cost = cost(update);
    let mut state = state().lock_or_recover();
    let session = session.to_string();
    let previous = state.acp_totals.get(&session).copied().unwrap_or_default();
    let delta = |next: Option<u64>, old: u64| match next {
        Some(value) if value >= old => value - old,
        Some(value) => value,
        None => 0,
    };
    let input_delta = delta(input, previous.input);
    let output_delta = delta(output, previous.output);
    let cached_delta = delta(cached, previous.cached_input);
    let cost_delta = reported_cost
        .map(|amount| {
            if amount >= previous.cost {
                amount - previous.cost
            } else {
                amount
            }
        })
        .filter(|amount| *amount > 0.0);
    let next = AcpTotals {
        input: input.unwrap_or(previous.input),
        output: output.unwrap_or(previous.output),
        cached_input: cached.unwrap_or(previous.cached_input),
        cost: reported_cost.unwrap_or(previous.cost),
    };
    state.acp_totals.insert(session.clone(), next);
    let total = match (input.is_some(), output.is_some()) {
        (true, true) => Some(input_delta.saturating_add(output_delta)),
        (true, false) => Some(input_delta),
        (false, true) => Some(output_delta),
        (false, false) => None,
    }
    .filter(|value| *value > 0);
    if context_used.is_none() && context_size.is_none() && total.is_none() && cost_delta.is_none() {
        return;
    }
    let sample = BenchUsageSample {
        provider: "acp".to_string(),
        key: format!("acp:{session}:{}", state.sample_keys.len()),
        session,
        timestamp: iso_now(),
        input_tokens: (input_delta > 0).then_some(input_delta),
        output_tokens: (output_delta > 0).then_some(output_delta),
        reasoning_tokens: None,
        cache_read_tokens: (cached_delta > 0).then_some(cached_delta),
        cache_write_tokens: None,
        total_tokens: total,
        context_used,
        context_size,
        reported_cost_usd: cost_delta,
    };
    upsert_sample(&mut state, sample);
}

pub fn record_event(kind: &str, provider: &str, session: &str) {
    let mut state = state().lock_or_recover();
    state.events.push(BenchEvent {
        kind: kind.to_string(),
        provider: provider.to_string(),
        session: session.to_string(),
        timestamp: iso_now(),
    });
}

pub fn snapshot() -> Value {
    let state = state().lock_or_recover();
    serde_json::json!({
        "samples": state.samples,
        "events": state.events,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn reset() -> std::sync::MutexGuard<'static, ()> {
        static LOCK: Mutex<()> = Mutex::new(());
        let guard = LOCK.lock_or_recover();
        *state().lock_or_recover() = BenchState::default();
        guard
    }

    #[test]
    fn opencode_v1_message_replaces_cumulative_update() {
        let _serial = reset();
        let first = json!({
            "id": "msg-1",
            "role": "assistant",
            "tokens": { "input": 100, "output": 10, "cache": { "read": 5, "write": 2 } },
            "cost": 0.01
        });
        let second = json!({
            "id": "msg-1",
            "role": "assistant",
            "tokens": { "input": 100, "output": 40, "cache": { "read": 5, "write": 2 } },
            "cost": 0.02
        });
        record_opencode_message(&first, "sess");
        record_opencode_message(&second, "sess");
        let value = snapshot();
        let samples = value["samples"].as_array().unwrap();
        assert_eq!(samples.len(), 1);
        assert_eq!(samples[0]["outputTokens"], 40);
        assert_eq!(samples[0]["totalTokens"], 147);
        assert_eq!(samples[0]["reportedCostUsd"], 0.02);
    }

    #[test]
    fn opencode_ignores_non_assistant_messages() {
        let _serial = reset();
        record_opencode_message(
            &json!({ "id": "u1", "role": "user", "tokens": { "input": 10 } }),
            "sess",
        );
        assert!(snapshot()["samples"].as_array().unwrap().is_empty());
    }

    #[test]
    fn opencode_v2_step_records_cost_and_dedupes() {
        let _serial = reset();
        let event = json!({
            "sessionID": "sess",
            "assistantMessageID": "msg-1",
            "ordinal": 2,
            "tokens": { "input": 50, "output": 7, "reasoning": 3, "cache": { "read": 9, "write": 1 } },
            "cost": 0.004
        });
        record_opencode_v2_step(&event, "sess");
        record_opencode_v2_step(&event, "sess");
        let value = snapshot();
        let samples = value["samples"].as_array().unwrap();
        assert_eq!(samples.len(), 1);
        assert_eq!(samples[0]["totalTokens"], 70);
        assert_eq!(samples[0]["reasoningTokens"], 3);
        assert_eq!(samples[0]["reportedCostUsd"], 0.004);
    }

    #[test]
    fn codex_uses_cumulative_total_deltas() {
        let _serial = reset();
        let first = json!({
            "total": { "inputTokens": 100, "cachedInputTokens": 20, "outputTokens": 10, "reasoningOutputTokens": 4, "totalTokens": 110 },
            "last": { "totalTokens": 110 },
            "modelContextWindow": 1000
        });
        let second = json!({
            "total": { "inputTokens": 250, "cachedInputTokens": 70, "outputTokens": 30, "reasoningOutputTokens": 9, "totalTokens": 280 },
            "last": { "totalTokens": 170 },
            "modelContextWindow": 1000
        });
        record_codex_token_usage("thread", "turn-1", &first);
        record_codex_token_usage("thread", "turn-2", &second);
        let value = snapshot();
        let samples = value["samples"].as_array().unwrap();
        assert_eq!(samples.len(), 2);
        assert_eq!(samples[0]["totalTokens"], 110);
        assert_eq!(samples[1]["inputTokens"], 150);
        assert_eq!(samples[1]["cacheReadTokens"], 50);
        assert_eq!(samples[1]["outputTokens"], 20);
        assert_eq!(samples[1]["reasoningTokens"], 5);
        assert_eq!(samples[1]["totalTokens"], 170);
        assert_eq!(samples[1]["contextUsed"], 170);
        assert_eq!(samples[1]["contextSize"], 1000);
    }

    #[test]
    fn codex_falls_back_to_last_without_total() {
        let _serial = reset();
        let usage = json!({
            "last": { "inputTokens": 10, "cachedInputTokens": 2, "outputTokens": 5, "totalTokens": 15 },
            "modelContextWindow": 500
        });
        record_codex_token_usage("thread", "turn-1", &usage);
        record_codex_token_usage("thread", "turn-1", &usage);
        let value = snapshot();
        let samples = value["samples"].as_array().unwrap();
        assert_eq!(samples.len(), 1);
        assert_eq!(samples[0]["totalTokens"], 15);
        assert!(samples[0]["reportedCostUsd"].is_null());
    }

    #[test]
    fn acp_records_context_and_cost_deltas() {
        let _serial = reset();
        record_acp_usage(
            "sess",
            &json!({ "used": 50, "size": 1000, "inputTokens": 40, "outputTokens": 10 }),
        );
        record_acp_usage(
            "sess",
            &json!({ "used": 80, "size": 1000, "inputTokens": 90, "outputTokens": 15, "cost": 0.02 }),
        );
        let value = snapshot();
        let samples = value["samples"].as_array().unwrap();
        assert_eq!(samples.len(), 2);
        assert_eq!(samples[0]["totalTokens"], 50);
        assert_eq!(samples[1]["inputTokens"], 50);
        assert_eq!(samples[1]["outputTokens"], 5);
        assert_eq!(samples[1]["totalTokens"], 55);
        assert_eq!(samples[1]["contextUsed"], 80);
        assert_eq!(samples[1]["reportedCostUsd"], 0.02);
    }
}
