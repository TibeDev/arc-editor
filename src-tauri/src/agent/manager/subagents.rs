use super::*;

pub(super) fn append_subagent_output(
    sink: &dyn events::EventSink,
    state: &mut AgentState,
    subagent: &AgentSubagent,
    item_id: &str,
    delta: &str,
) {
    let item_id = format!("{}:{item_id}", subagent.id);
    let items = state.items.entry(subagent.thread_id.clone()).or_default();
    let Some(item) = items.iter_mut().find(|item| item.id == item_id) else {
        return;
    };
    let mut output = item
        .output
        .as_ref()
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_string();
    output.push_str(delta);
    item.output = Some(Value::String(output));
    let stored = item.clone();
    trim_items(items);
    if state.store.stream_item(&subagent.thread_id, &stored) {
        events::emit_item(sink, &subagent.thread_id, &stored);
    }
}

pub(super) fn append_subagent_text(
    sink: &dyn events::EventSink,
    state: &mut AgentState,
    subagent: &AgentSubagent,
    run_id: &str,
    item_id: &str,
    delta: &str,
    reasoning: bool,
) {
    let item_id = format!("{}:{}", subagent.id, item_id);
    let items = state.items.entry(subagent.thread_id.clone()).or_default();
    let index = match items.iter().position(|item| item.id == item_id) {
        Some(index) => index,
        None => {
            items.push(AgentItem {
                id: item_id,
                run_id: run_id.to_string(),
                kind: "assistant".to_string(),
                text: Some(String::new()),
                reasoning: None,
                name: None,
                input: None,
                output: None,
                status: None,
                message: None,
                subagent_id: Some(subagent.id.clone()),
                attachments: None,
                context: None,
                hidden: false,
                created_at: iso_now(),
            });
            items.len() - 1
        }
    };
    if reasoning {
        items[index]
            .reasoning
            .get_or_insert_with(String::new)
            .push_str(delta);
    } else {
        items[index]
            .text
            .get_or_insert_with(String::new)
            .push_str(delta);
    }
    let stored = items[index].clone();
    trim_items(items);
    if state.store.stream_item(&subagent.thread_id, &stored) {
        events::emit_item(sink, &subagent.thread_id, &stored);
    }
}

pub(super) fn subagent_for_provider_session(
    state: &AgentState,
    session_id: &str,
) -> Option<AgentSubagent> {
    state.subagents.get(session_id).cloned()
}

pub(super) fn subagent_summaries(state: &AgentState, thread_id: &str) -> Vec<AgentSubagentSummary> {
    let mut subagents: Vec<AgentSubagentSummary> = state
        .subagents
        .values()
        .filter(|subagent| subagent.thread_id == thread_id)
        .map(AgentSubagentSummary::from)
        .collect();
    subagents.sort_by(|a, b| a.updated_at.cmp(&b.updated_at));
    subagents
}

pub(super) fn upsert_subagent(
    sink: &dyn events::EventSink,
    state: &mut AgentState,
    subagent: AgentSubagent,
) {
    let now = iso_now();
    let existing = state.subagents.get(&subagent.id).cloned();
    let next = AgentSubagent {
        started_at: existing
            .as_ref()
            .map(|entry| entry.started_at.clone())
            .filter(|value| !value.is_empty())
            .unwrap_or_else(|| {
                if subagent.started_at.is_empty() {
                    now.clone()
                } else {
                    subagent.started_at.clone()
                }
            }),
        status: if subagent.status.is_empty() {
            existing
                .as_ref()
                .map(|entry| entry.status.clone())
                .unwrap_or_else(|| "starting".to_string())
        } else {
            subagent.status.clone()
        },
        last_activity: subagent.last_activity.clone().or_else(|| {
            existing
                .as_ref()
                .and_then(|entry| entry.last_activity.clone())
        }),
        title: if subagent.title.is_empty() {
            existing
                .as_ref()
                .map(|entry| entry.title.clone())
                .unwrap_or_default()
        } else {
            subagent.title.clone()
        },
        agent: subagent
            .agent
            .clone()
            .or_else(|| existing.as_ref().and_then(|entry| entry.agent.clone())),
        updated_at: now,
        id: subagent.id,
        thread_id: subagent.thread_id,
        parent_subagent_id: subagent.parent_subagent_id.or_else(|| {
            existing
                .as_ref()
                .and_then(|entry| entry.parent_subagent_id.clone())
        }),
    };
    ensure_thread_loaded(state, &next.thread_id);
    state
        .subagent_parent
        .insert(next.id.clone(), next.thread_id.clone());
    state.subagents.insert(next.id.clone(), next.clone());
    let _ = state.store.append_record(
        &next.thread_id,
        &AgentRecord::Subagent {
            subagent: next.clone(),
        },
    );
    events::emit(sink, events::SUBAGENT_UPDATED, &next);
}

pub(super) fn set_subagent_status(
    sink: &dyn events::EventSink,
    state: &mut AgentState,
    id: &str,
    status: &str,
    activity: Option<String>,
) {
    let Some(existing) = state.subagents.get(id).cloned() else {
        return;
    };
    if existing.status == status && existing.last_activity == activity {
        return;
    }
    let next = AgentSubagent {
        status: status.to_string(),
        last_activity: activity,
        updated_at: iso_now(),
        ..existing
    };
    upsert_subagent(sink, state, next);
}

pub(super) fn mark_children_unknown(
    sink: &dyn events::EventSink,
    state: &mut AgentState,
    thread_id: Option<&str>,
) {
    let ids: Vec<String> = state
        .subagents
        .values()
        .filter(|subagent| thread_id.is_none_or(|id| subagent.thread_id == id))
        .filter(|subagent| matches!(subagent.status.as_str(), "starting" | "running" | "waiting"))
        .map(|subagent| subagent.id.clone())
        .collect();
    for id in ids {
        set_subagent_status(
            sink,
            state,
            &id,
            "unknown",
            Some("Disconnected".to_string()),
        );
    }
}

pub(super) fn append_subagent_item(
    sink: &dyn events::EventSink,
    state: &mut AgentState,
    subagent: &AgentSubagent,
    mut item: AgentItem,
) {
    if is_builtin_tool_item(&item) {
        return;
    }
    item.subagent_id = Some(subagent.id.clone());
    item.id = format!("{}:{}", subagent.id, item.id);
    upsert_item(sink, state, &subagent.thread_id, item);
}
