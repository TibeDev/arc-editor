use crate::agent::events as agent_events;
use crate::remote::Ctx;
use serde_json::{json, Value};
use std::sync::Arc;
use tauri::Listener;

const FORWARDED_EVENTS: &[&str] = &[
    agent_events::THREAD_UPDATED,
    agent_events::RUN_UPDATED,
    agent_events::ITEM_UPDATED,
    agent_events::APPROVAL_REQUESTED,
    agent_events::APPROVAL_RESOLVED,
    agent_events::QUESTION_REQUESTED,
    agent_events::QUESTION_RESOLVED,
    agent_events::SUBAGENT_UPDATED,
    agent_events::PROVIDER_STATUS,
    agent_events::NOTICE,
    agent_events::MODELS_UPDATED,
    "fs-changed",
    "workspace://changed",
];

pub fn start(ctx: &Arc<Ctx>) {
    for name in FORWARDED_EVENTS {
        let sender = ctx.events.clone();
        let event_name = (*name).to_string();
        ctx.app.listen(event_name.clone(), move |event| {
            let payload: Value = serde_json::from_str(event.payload()).unwrap_or(Value::Null);
            let envelope = json!({ "event": event_name, "payload": payload }).to_string();
            let _ = sender.send(envelope);
        });
    }
}
