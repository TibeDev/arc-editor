use super::*;

pub(super) fn push_text_delta(
    state: &mut AgentState,
    thread_id: &str,
    run_id: &str,
    item_id: &str,
    delta: &str,
    reasoning: bool,
) -> Option<AgentItem> {
    let items = state.items.entry(thread_id.to_string()).or_default();
    let index = match items.iter().position(|item| item.id == item_id) {
        Some(index) => index,
        None => {
            items.push(AgentItem {
                id: item_id.to_string(),
                run_id: run_id.to_string(),
                kind: "assistant".to_string(),
                text: Some(String::new()),
                reasoning: None,
                name: None,
                input: None,
                output: None,
                status: None,
                message: None,
                subagent_id: None,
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
    state
        .store
        .stream_item(thread_id, &stored)
        .then_some(stored)
}

pub(super) fn upsert_part_item(
    sink: &dyn events::EventSink,
    state: &mut AgentState,
    thread_id: &str,
    item: AgentItem,
) {
    let items = state.items.entry(thread_id.to_string()).or_default();
    let index = match items.iter().position(|existing| existing.id == item.id) {
        Some(index) => {
            let text = items[index].text.clone();
            let created = items[index].created_at.clone();
            items[index] = item;
            if items[index].text.is_none() {
                items[index].text = text;
            }
            items[index].created_at = created;
            index
        }
        None => {
            items.push(item);
            items.len() - 1
        }
    };
    let stored = items[index].clone();
    trim_items(items);
    let _ = state.store.append_record(
        thread_id,
        &AgentRecord::Item {
            item: stored.clone(),
        },
    );
    events::emit(sink, events::ITEM_UPDATED, &stored);
}

pub(super) fn part_item(part: &Value, run_id: &str) -> Option<AgentItem> {
    let id = part.get("id").and_then(Value::as_str)?.to_string();
    let part_type = part.get("type").and_then(Value::as_str).unwrap_or("text");
    match part_type {
        "text" => Some(AgentItem {
            id,
            run_id: run_id.to_string(),
            kind: "assistant".to_string(),
            text: part.get("text").and_then(Value::as_str).map(str::to_string),
            reasoning: None,
            name: None,
            input: None,
            output: None,
            status: None,
            message: None,
            subagent_id: None,
            created_at: iso_now(),
        }),
        "reasoning" => Some(AgentItem {
            id,
            run_id: run_id.to_string(),
            kind: "assistant".to_string(),
            text: None,
            reasoning: part.get("text").and_then(Value::as_str).map(str::to_string),
            name: None,
            input: None,
            output: None,
            status: None,
            message: None,
            subagent_id: None,
            created_at: iso_now(),
        }),
        "tool" => {
            let state_value = part.get("state").cloned().unwrap_or(Value::Null);
            let status = match state_value.get("status").and_then(Value::as_str) {
                Some("completed") => "success",
                Some("error") => "failed",
                _ => "running",
            };
            Some(AgentItem {
                id: part
                    .get("callID")
                    .and_then(Value::as_str)
                    .unwrap_or(id.as_str())
                    .to_string(),
                run_id: run_id.to_string(),
                kind: "tool".to_string(),
                text: None,
                reasoning: None,
                name: part.get("tool").and_then(Value::as_str).map(str::to_string),
                input: state_value.get("input").cloned(),
                output: state_value
                    .get("output")
                    .cloned()
                    .filter(|value| !value.is_null()),
                status: Some(status.to_string()),
                message: None,
                subagent_id: None,
                created_at: iso_now(),
            })
        }
        _ => None,
    }
}
