use serde_json::{Map, Value};
use std::collections::HashSet;

pub const PEER_PREFIX: &str = "peer:";

pub fn qualify(owner: &str, id: &str) -> String {
    if id.starts_with(PEER_PREFIX) {
        id.to_string()
    } else {
        format!("{PEER_PREFIX}{owner}:{id}")
    }
}

pub fn parse(id: &str) -> Option<(&str, &str)> {
    let rest = id.strip_prefix(PEER_PREFIX)?;
    let (owner, local) = rest.split_once(':')?;
    (!owner.is_empty() && !local.is_empty()).then_some((owner, local))
}

pub fn strip_own(owner: &str, id: &str) -> Result<String, String> {
    match parse(id) {
        Some((id_owner, local)) if id_owner == owner => Ok(local.to_string()),
        Some((id_owner, _)) if id_owner != owner => Err(format!(
            "This item belongs to another computer ({id_owner})."
        )),
        _ => Ok(id.to_string()),
    }
}

fn qualify_string(value: &mut Value, owner: &str) {
    if let Some(id) = value.as_str() {
        *value = Value::String(qualify(owner, id));
    }
}

fn qualify_field(object: &mut Map<String, Value>, key: &str, owner: &str) {
    if let Some(value) = object.get_mut(key) {
        qualify_string(value, owner);
    }
}

fn add_source(object: &mut Map<String, Value>, owner: &str) {
    object.insert("sourceId".to_string(), Value::String(owner.to_string()));
}

pub fn qualify_project(mut value: Value, owner: &str) -> Value {
    if let Value::Object(object) = &mut value {
        qualify_field(object, "id", owner);
        add_source(object, owner);
    }
    value
}

pub fn qualify_provider(mut value: Value, owner: &str) -> Value {
    if let Value::Object(object) = &mut value {
        qualify_field(object, "id", owner);
        add_source(object, owner);
    }
    value
}

pub fn qualify_provider_status(mut value: Value, owner: &str) -> Value {
    if let Value::Object(object) = &mut value {
        qualify_field(object, "instanceId", owner);
        add_source(object, owner);
    }
    value
}

pub fn qualify_subagent(mut value: Value, owner: &str) -> Value {
    if let Value::Object(object) = &mut value {
        qualify_field(object, "id", owner);
        qualify_field(object, "threadId", owner);
        qualify_field(object, "parentSubagentId", owner);
        add_source(object, owner);
    }
    value
}

pub fn qualify_run(mut value: Value, owner: &str) -> Value {
    if let Value::Object(object) = &mut value {
        qualify_field(object, "id", owner);
        qualify_field(object, "threadId", owner);
        add_source(object, owner);
    }
    value
}

pub fn qualify_item(mut value: Value, owner: &str) -> Value {
    if let Value::Object(object) = &mut value {
        qualify_field(object, "id", owner);
        qualify_field(object, "runId", owner);
        qualify_field(object, "subagentId", owner);
        qualify_field(object, "threadId", owner);
        add_source(object, owner);
    }
    value
}

pub fn qualify_approval(mut value: Value, owner: &str) -> Value {
    if let Value::Object(object) = &mut value {
        qualify_field(object, "id", owner);
        qualify_field(object, "threadId", owner);
        qualify_field(object, "runId", owner);
        qualify_field(object, "subagentId", owner);
        add_source(object, owner);
    }
    value
}

pub fn qualify_question(mut value: Value, owner: &str) -> Value {
    if let Value::Object(object) = &mut value {
        qualify_field(object, "id", owner);
        qualify_field(object, "threadId", owner);
        qualify_field(object, "runId", owner);
        qualify_field(object, "sourceSubagentId", owner);
        add_source(object, owner);
    }
    value
}

pub fn qualify_folder(mut value: Value, owner: &str) -> Value {
    if let Value::Object(object) = &mut value {
        qualify_field(object, "id", owner);
        qualify_field(object, "projectId", owner);
        add_source(object, owner);
    }
    value
}

pub fn qualify_thread(mut value: Value, owner: &str) -> Value {
    if let Value::Object(object) = &mut value {
        qualify_field(object, "id", owner);
        qualify_field(object, "projectId", owner);
        qualify_field(object, "providerInstanceId", owner);
        qualify_field(object, "folderId", owner);
        add_source(object, owner);
    }
    value
}

pub fn qualify_thread_summary(mut value: Value, owner: &str) -> Value {
    if let Value::Object(object) = &mut value {
        qualify_field(object, "id", owner);
        qualify_field(object, "projectId", owner);
        qualify_field(object, "providerInstanceId", owner);
        qualify_field(object, "folderId", owner);
        add_source(object, owner);
        if let Some(Value::Array(subagents)) = object.get_mut("subagents") {
            for subagent in subagents.iter_mut() {
                let next = qualify_subagent(subagent.take(), owner);
                *subagent = next;
            }
        }
    }
    value
}

pub fn qualify_thread_detail(mut value: Value, owner: &str) -> Value {
    if let Value::Object(object) = &mut value {
        add_source(object, owner);
        if let Some(thread) = object.remove("thread") {
            object.insert("thread".to_string(), qualify_thread(thread, owner));
        }
        for key in ["runs", "items", "approvals", "questions", "subagents"] {
            if let Some(Value::Array(list)) = object.get_mut(key) {
                for entry in list.iter_mut() {
                    let next = match key {
                        "runs" => qualify_run(entry.take(), owner),
                        "items" => qualify_item(entry.take(), owner),
                        "approvals" => qualify_approval(entry.take(), owner),
                        "questions" => qualify_question(entry.take(), owner),
                        _ => qualify_subagent(entry.take(), owner),
                    };
                    *entry = next;
                }
            }
        }
    }
    value
}

pub fn qualify_subagent_detail(mut value: Value, owner: &str) -> Value {
    if let Value::Object(object) = &mut value {
        add_source(object, owner);
        if let Some(subagent) = object.remove("subagent") {
            object.insert("subagent".to_string(), qualify_subagent(subagent, owner));
        }
        if let Some(Value::Array(items)) = object.get_mut("items") {
            for item in items.iter_mut() {
                *item = qualify_item(item.take(), owner);
            }
        }
    }
    value
}

fn qualify_provider_map(mut value: Value, owner: &str) -> Value {
    if let Value::Object(object) = &mut value {
        let entries: Vec<(String, Value)> = object
            .iter()
            .map(|(key, value)| (qualify(owner, key), value.clone()))
            .collect();
        object.clear();
        for (key, entry) in entries {
            object.insert(key, entry);
        }
    }
    value
}

pub fn qualify_rpc_response(method: &str, value: Value, owner: &str) -> Value {
    match method {
        "agent_project_list" => match value {
            Value::Array(list) => Value::Array(
                list.into_iter()
                    .map(|entry| qualify_project(entry, owner))
                    .collect(),
            ),
            other => other,
        },
        "agent_project_add" | "agent_project_set_trust" => qualify_project(value, owner),
        "agent_folder_list" => match value {
            Value::Array(list) => Value::Array(
                list.into_iter()
                    .map(|entry| qualify_folder(entry, owner))
                    .collect(),
            ),
            other => other,
        },
        "agent_folder_create" | "agent_folder_rename" => qualify_folder(value, owner),
        "agent_provider_list" => match value {
            Value::Array(list) => Value::Array(
                list.into_iter()
                    .map(|entry| qualify_provider(entry, owner))
                    .collect(),
            ),
            other => other,
        },
        "agent_provider_status"
        | "agent_provider_start"
        | "agent_provider_stop"
        | "agent_provider_restart" => qualify_provider_status(value, owner),
        "agent_provider_detect" => match value {
            Value::Array(list) => Value::Array(
                list.into_iter()
                    .map(|mut entry| {
                        if let Value::Object(object) = &mut entry {
                            qualify_field(object, "providerId", owner);
                            add_source(object, owner);
                        }
                        entry
                    })
                    .collect(),
            ),
            other => other,
        },
        "agent_thread_list" => match value {
            Value::Array(list) => Value::Array(
                list.into_iter()
                    .map(|entry| qualify_thread_summary(entry, owner))
                    .collect(),
            ),
            other => other,
        },
        "agent_thread_create"
        | "agent_thread_rename"
        | "agent_thread_set_model"
        | "agent_thread_set_provider"
        | "agent_thread_set_permission_mode"
        | "agent_thread_policy_set"
        | "agent_thread_fresh_session" => qualify_thread(value, owner),
        "agent_thread_open" => qualify_thread_detail(value, owner),
        "agent_subagent_open" => qualify_subagent_detail(value, owner),
        "agent_thread_send" => match value {
            Value::String(id) => Value::String(qualify(owner, &id)),
            other => other,
        },
        "agent_model_cache" => qualify_provider_map(value, owner),
        _ => value,
    }
}

pub fn qualify_event(event: &str, mut payload: Value, owner: &str) -> Value {
    let Value::Object(object) = &mut payload else {
        return payload;
    };
    match event {
        "agent://thread-updated" => {
            qualify_field(object, "id", owner);
            qualify_field(object, "projectId", owner);
            qualify_field(object, "providerInstanceId", owner);
        }
        "agent://thread-deleted" => {
            qualify_field(object, "threadId", owner);
            qualify_field(object, "projectId", owner);
        }
        "agent://run-updated" => {
            qualify_field(object, "id", owner);
            qualify_field(object, "threadId", owner);
        }
        "agent://item-updated" => {
            qualify_field(object, "id", owner);
            qualify_field(object, "runId", owner);
            qualify_field(object, "subagentId", owner);
            qualify_field(object, "threadId", owner);
        }
        "agent://approval-requested" | "agent://approval-resolved" => {
            qualify_field(object, "id", owner);
            qualify_field(object, "threadId", owner);
            qualify_field(object, "runId", owner);
            qualify_field(object, "subagentId", owner);
        }
        "agent://question-requested" | "agent://question-resolved" => {
            qualify_field(object, "id", owner);
            qualify_field(object, "threadId", owner);
            qualify_field(object, "runId", owner);
            qualify_field(object, "sourceSubagentId", owner);
        }
        "agent://subagent-updated" => {
            qualify_field(object, "id", owner);
            qualify_field(object, "threadId", owner);
            qualify_field(object, "parentSubagentId", owner);
        }
        "agent://provider-status" => {
            qualify_field(object, "instanceId", owner);
        }
        "agent://models-updated" => {
            qualify_field(object, "providerInstanceId", owner);
        }
        "agent://sidebar-changed" => {
            qualify_field(object, "projectId", owner);
        }
        "agent://thread-usage" => {
            qualify_field(object, "threadId", owner);
            for list_key in ["usage", "usageEvents"] {
                if let Some(Value::Array(items)) = object.get_mut(list_key) {
                    for item in items {
                        if let Value::Object(record) = item {
                            qualify_field(record, "threadId", owner);
                            qualify_field(record, "runId", owner);
                        }
                    }
                }
            }
        }
        _ => {}
    }
    add_source(object, owner);
    payload
}

const ID_FIELDS: &[&str] = &[
    "projectId",
    "threadId",
    "subagentId",
    "parentSubagentId",
    "runId",
    "providerInstanceId",
    "approvalId",
    "questionId",
    "folderId",
];

fn strip_known_ids(value: &mut Value, owner: &str) -> Result<(), String> {
    match value {
        Value::Object(object) => {
            for (key, field) in object.iter_mut() {
                if ID_FIELDS.contains(&key.as_str()) {
                    if let Some(id) = field.as_str() {
                        *field = Value::String(strip_own(owner, id)?);
                        continue;
                    }
                }
                if key == "model" {
                    continue;
                }
                strip_known_ids(field, owner)?;
            }
            Ok(())
        }
        Value::Array(list) => {
            for entry in list {
                strip_known_ids(entry, owner)?;
            }
            Ok(())
        }
        _ => Ok(()),
    }
}

fn strip_sidebar_entries(value: &mut Value, owner: &str) -> Result<(), String> {
    if let Value::Object(object) = value {
        if let Some(Value::Array(entries)) = object.get_mut("entries") {
            for entry in entries {
                if let Value::Object(entry) = entry {
                    if let Some(id) = entry.get("id").and_then(Value::as_str) {
                        entry.insert("id".to_string(), Value::String(strip_own(owner, id)?));
                    }
                }
            }
        }
    }
    Ok(())
}

pub fn strip_params(owner: &str, mut params: Value) -> Result<Value, String> {
    strip_known_ids(&mut params, owner)?;
    strip_sidebar_entries(&mut params, owner)?;
    if let Value::Object(object) = &mut params {
        object.remove("source");
        object.remove("sourceId");
    }
    Ok(params)
}

pub fn sources_in_params(local_owner: &str, params: &Value) -> HashSet<String> {
    let mut sources = HashSet::new();
    let Value::Object(object) = params else {
        return sources;
    };
    if let Some(source) = object.get("source").and_then(Value::as_str) {
        if !source.is_empty() {
            sources.insert(source.to_string());
        }
    }
    for key in ID_FIELDS {
        if let Some(id) = object.get(*key).and_then(Value::as_str) {
            if let Some((owner, _)) = parse(id) {
                if owner != local_owner {
                    sources.insert(owner.to_string());
                }
            }
        }
    }
    if let Some(Value::Object(model)) = object.get("model") {
        for key in ["providerInstanceId", "projectId"] {
            if let Some(id) = model.get(key).and_then(Value::as_str) {
                if let Some((owner, _)) = parse(id) {
                    if owner != local_owner {
                        sources.insert(owner.to_string());
                    }
                }
            }
        }
    }
    sources
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn round_trips_qualified_ids_and_keeps_local_ids_bare() {
        assert_eq!(qualify("env-a", "thread-1"), "peer:env-a:thread-1");
        assert_eq!(
            qualify("env-a", "peer:env-b:thread-1"),
            "peer:env-b:thread-1"
        );
        assert_eq!(parse("peer:env-a:thread-1"), Some(("env-a", "thread-1")));
        assert_eq!(parse("thread-1"), None);
        assert_eq!(
            strip_own("env-a", "peer:env-a:thread-1").unwrap(),
            "thread-1"
        );
        assert_eq!(strip_own("env-a", "thread-1").unwrap(), "thread-1");
        assert!(strip_own("env-a", "peer:env-b:thread-1").is_err());
    }

    #[test]
    fn qualifies_events_with_explicit_fields_only() {
        let payload = json!({
            "id": "item-1",
            "runId": "run-1",
            "threadId": "thread-1",
            "text": "id: keep-me",
            "subagentId": "sub-1"
        });
        let qualified = qualify_event("agent://item-updated", payload, "env-a");
        assert_eq!(qualified["id"], "peer:env-a:item-1");
        assert_eq!(qualified["runId"], "peer:env-a:run-1");
        assert_eq!(qualified["threadId"], "peer:env-a:thread-1");
        assert_eq!(qualified["subagentId"], "peer:env-a:sub-1");
        assert_eq!(qualified["text"], "id: keep-me");
        assert_eq!(qualified["sourceId"], "env-a");
    }

    #[test]
    fn strips_only_known_id_fields_on_owner() {
        let params = json!({
            "threadId": "peer:env-a:thread-1",
            "projectId": "peer:env-a:project-1",
            "text": "peer:env-a:unchanged",
            "source": "env-a"
        });
        let stripped = strip_params("env-a", params).unwrap();
        assert_eq!(stripped["threadId"], "thread-1");
        assert_eq!(stripped["projectId"], "project-1");
        assert_eq!(stripped["text"], "peer:env-a:unchanged");
        assert!(stripped.get("source").is_none());
        assert!(strip_params("env-a", json!({"threadId": "peer:env-b:thread-1"})).is_err());
    }
}
