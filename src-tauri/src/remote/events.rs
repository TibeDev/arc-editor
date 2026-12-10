use crate::agent::events as agent_events;
use crate::remote::Ctx;
use serde_json::{json, Value};
use std::sync::Arc;
use tauri::Listener;

const FORWARDED_NON_AGENT_EVENTS: &[&str] = &["fs-changed", "workspace://changed"];

fn forwarded_events() -> impl Iterator<Item = &'static str> {
    agent_events::ALL
        .iter()
        .copied()
        .chain(FORWARDED_NON_AGENT_EVENTS.iter().copied())
}

pub fn start(ctx: &Arc<Ctx>) {
    for name in forwarded_events() {
        let sender = ctx.events.clone();
        let event_name = name.to_string();
        ctx.app.listen(event_name.clone(), move |event| {
            let payload: Value = serde_json::from_str(event.payload()).unwrap_or(Value::Null);
            let envelope = json!({ "event": event_name, "payload": payload }).to_string();
            let _ = sender.send(envelope);
        });
    }
}
