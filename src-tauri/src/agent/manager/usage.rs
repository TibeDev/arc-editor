use super::*;
use crate::agent::usage::UsageMetrics;

pub(super) fn load_thread_usage(
    state: &AgentState,
    thread_id: &str,
) -> (
    Vec<AgentUsageRecord>,
    Vec<AgentUsageEvent>,
    AgentUsageSummary,
) {
    let (records, events) = state.store.read_usage(thread_id).unwrap_or_default();
    let context_usage = state
        .threads
        .iter()
        .find(|thread| thread.id == thread_id)
        .and_then(|thread| thread.context_usage.as_ref());
    let summary = crate::agent::usage::summarize(&records, &events, context_usage);
    (records, events, summary)
}

fn emit_usage_snapshot(sink: &dyn events::EventSink, state: &AgentState, thread_id: &str) {
    let (usage, usage_events, usage_summary) = load_thread_usage(state, thread_id);
    events::emit(
        sink,
        events::THREAD_USAGE,
        json!({
            "threadId": thread_id,
            "usage": usage,
            "usageEvents": usage_events,
            "usageSummary": usage_summary,
        }),
    );
}

fn model_label(state: &AgentState, thread_id: &str) -> (String, Option<String>) {
    let thread = state.threads.iter().find(|thread| thread.id == thread_id);
    let provider = driver_for_thread(state, thread_id)
        .map(|driver| driver.as_str().to_string())
        .unwrap_or_default();
    let model = thread
        .and_then(|thread| thread.model.as_ref())
        .map(|model| {
            let mut value = format!("{}/{}", model.provider_id, model.model_id);
            if let Some(variant) = model
                .variant
                .as_deref()
                .filter(|variant| !variant.is_empty())
            {
                value.push('#');
                value.push_str(variant);
            }
            value
        });
    (provider, model)
}

pub(super) fn record_usage(
    sink: &dyn events::EventSink,
    state: &mut AgentState,
    thread_id: &str,
    step_id: String,
    metrics: UsageMetrics,
) {
    if thread_index(state, thread_id).is_none() {
        return;
    }
    let run_id = active_run_id(state, thread_id).unwrap_or_default();
    let (provider, model) = model_label(state, thread_id);
    let record = AgentUsageRecord {
        id: step_id.clone(),
        thread_id: thread_id.to_string(),
        run_id,
        step_id,
        timestamp: iso_now(),
        provider,
        model,
        input_tokens: metrics.input_tokens,
        output_tokens: metrics.output_tokens,
        reasoning_tokens: metrics.reasoning_tokens,
        cache_read_tokens: metrics.cache_read_tokens,
        cache_write_tokens: metrics.cache_write_tokens,
        total_tokens: metrics.total_tokens,
        context_used: metrics.context_used,
        context_size: metrics.context_size,
        reported_cost_usd: metrics.reported_cost_usd,
        cost_source: if metrics.reported_cost_usd.is_some() {
            "reported".to_string()
        } else {
            "not_reported".to_string()
        },
    };
    if let Err(error) = state.store.append_usage(thread_id, &record) {
        eprintln!("[agent] event=usage_append_failed error={error}");
    }
    emit_usage_snapshot(sink, state, thread_id);
}

pub(super) fn record_usage_event(
    sink: &dyn events::EventSink,
    state: &mut AgentState,
    thread_id: &str,
    kind: &str,
    reason: Option<&str>,
) {
    if thread_index(state, thread_id).is_none() {
        return;
    }
    let provider = model_label(state, thread_id).0;
    let event = AgentUsageEvent {
        id: new_id("usage-event"),
        thread_id: thread_id.to_string(),
        run_id: active_run_id(state, thread_id).unwrap_or_default(),
        timestamp: iso_now(),
        kind: kind.to_string(),
        provider,
        reason: reason.map(str::to_string),
        before_used: state
            .threads
            .iter()
            .find(|thread| thread.id == thread_id)
            .and_then(|thread| thread.context_usage.as_ref())
            .map(|usage| usage.used),
        after_used: None,
    };
    if let Err(error) = state.store.append_usage_event(thread_id, &event) {
        eprintln!("[agent] event=usage_event_append_failed error={error}");
    }
    emit_usage_snapshot(sink, state, thread_id);
}
