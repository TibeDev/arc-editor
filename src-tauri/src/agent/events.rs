use serde::Serialize;
use serde_json::Value;
use tauri::{AppHandle, Emitter};

pub const THREAD_UPDATED: &str = "agent://thread-updated";
pub const THREAD_DELETED: &str = "agent://thread-deleted";
pub const RUN_UPDATED: &str = "agent://run-updated";
pub const ITEM_UPDATED: &str = "agent://item-updated";
pub const APPROVAL_REQUESTED: &str = "agent://approval-requested";
pub const APPROVAL_RESOLVED: &str = "agent://approval-resolved";
pub const QUESTION_REQUESTED: &str = "agent://question-requested";
pub const QUESTION_RESOLVED: &str = "agent://question-resolved";
pub const SUBAGENT_UPDATED: &str = "agent://subagent-updated";
pub const PROVIDER_STATUS: &str = "agent://provider-status";
pub const NOTICE: &str = "agent://notice";
pub const MODELS_UPDATED: &str = "agent://models-updated";
pub const COMPUTERS_CHANGED: &str = "agent://computers-changed";
pub const SIDEBAR_CHANGED: &str = "agent://sidebar-changed";
pub const THREAD_USAGE: &str = "agent://thread-usage";

pub const ALL: &[&str] = &[
    THREAD_UPDATED,
    THREAD_DELETED,
    RUN_UPDATED,
    ITEM_UPDATED,
    APPROVAL_REQUESTED,
    APPROVAL_RESOLVED,
    QUESTION_REQUESTED,
    QUESTION_RESOLVED,
    SUBAGENT_UPDATED,
    PROVIDER_STATUS,
    NOTICE,
    MODELS_UPDATED,
    COMPUTERS_CHANGED,
    SIDEBAR_CHANGED,
    THREAD_USAGE,
];

pub(crate) trait EventSink: Send + Sync {
    fn emit(&self, event: &str, payload: Value);

    fn app(&self) -> Option<&AppHandle> {
        None
    }
}

impl EventSink for AppHandle {
    fn emit(&self, event: &str, payload: Value) {
        if let Err(error) = Emitter::emit(self, event, payload) {
            eprintln!("[agent] event=emit_failed name={event} error={error}");
        }
    }

    fn app(&self) -> Option<&AppHandle> {
        Some(self)
    }
}

pub fn emit_item<T: Serialize>(sink: &dyn EventSink, thread_id: &str, item: &T) {
    match serde_json::to_value(item) {
        Ok(Value::Object(mut fields)) => {
            fields.insert("threadId".to_string(), Value::String(thread_id.to_string()));
            sink.emit(ITEM_UPDATED, Value::Object(fields));
        }
        Ok(_) => eprintln!("[agent] event=serialize_failed name={ITEM_UPDATED}"),
        Err(error) => eprintln!("[agent] event=serialize_failed name={ITEM_UPDATED} error={error}"),
    }
}

fn hidden(event: &str, payload: &Value) -> bool {
    event == THREAD_UPDATED && payload.get("owner").is_some_and(|owner| !owner.is_null())
}

pub fn emit<T: Serialize>(sink: &dyn EventSink, event: &str, payload: T) {
    match serde_json::to_value(payload) {
        Ok(payload) if hidden(event, &payload) => {}
        Ok(payload) => sink.emit(event, payload),
        Err(error) => eprintln!("[agent] event=serialize_failed name={event} error={error}"),
    }
}
