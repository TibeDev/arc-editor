use std::time::Duration;

use super::*;

pub(super) const CHECKLIST_PROMPT: &str = "Arc internal fresh-session checklist. Do not run tools or edit files. Reply with only a short plain-text checklist using these headings: Goal, Decisions, Changed files, Known failures, Next step, Open questions. Keep every line short and omit unknown items.";

pub(super) struct ChecklistPreflight {
    pub(super) thread_id: String,
}

pub(super) struct FreshRollback {
    pub(super) native_session_id: Option<String>,
    pub(super) handoff_pending: bool,
    pub(super) handoff_note: Option<String>,
    pub(super) context_usage: Option<AgentContextUsage>,
    pub(super) fresh_count: u32,
    pub(super) archive_segments: Vec<AgentArchiveSegment>,
    pub(super) acp_session: Option<String>,
    pub(super) codex_loaded: bool,
}

pub(super) fn preflight_active(state: &AgentState, thread_id: &str) -> bool {
    state
        .checklist_preflight
        .as_ref()
        .is_some_and(|preflight| preflight.thread_id == thread_id)
}

fn sanitize_note(note: &str) -> Option<String> {
    let cleaned = note
        .replace("</arc_handoff", "[arc_handoff]")
        .replace("<arc_handoff", "[arc_handoff]")
        .replace("</arc_context", "[arc_context]")
        .replace("<arc_context", "[arc_context]");
    let trimmed = cleaned.trim();
    if trimmed.is_empty() {
        return None;
    }
    Some(trimmed.chars().take(handoff::CHECKLIST_MAX_CHARS).collect())
}

pub(super) fn auto_fresh_eligible(state: &AgentState, thread_id: &str) -> bool {
    if state.checklist_preflight.is_some() {
        return false;
    }
    let Some(thread) = state.threads.iter().find(|thread| thread.id == thread_id) else {
        return false;
    };
    if thread.owner.is_some() || thread.fresh_session_pending {
        return false;
    }
    let (mode, threshold, cap) = fresh_policy(state, thread);
    if mode != "auto" || thread.fresh_count >= cap {
        return false;
    }
    if !context_ratio_reached(thread.context_usage.as_ref(), threshold) {
        return false;
    }
    if active_run_id(state, thread_id).is_some() {
        return false;
    }
    if state
        .approvals
        .values()
        .any(|approval| approval.thread_id == thread_id && approval.decision.is_none())
    {
        return false;
    }
    if state
        .questions
        .values()
        .any(|question| question.thread_id == thread_id && question.status == "pending")
    {
        return false;
    }
    if state.subagents.values().any(|subagent| {
        subagent.thread_id == thread_id
            && matches!(subagent.status.as_str(), "starting" | "running" | "waiting")
    }) {
        return false;
    }
    true
}

pub(super) fn start_fresh_transition(
    app: &AppHandle,
    state: &mut AgentState,
    thread_id: &str,
    reason: &str,
    note: Option<&str>,
) -> Result<AgentThread, String> {
    start_fresh_transition_with_sink(app, state, thread_id, reason, note)
}

pub(super) fn start_fresh_transition_with_sink(
    sink: &dyn events::EventSink,
    state: &mut AgentState,
    thread_id: &str,
    reason: &str,
    note: Option<&str>,
) -> Result<AgentThread, String> {
    let index = thread_index(state, thread_id).ok_or_else(|| "Chat not found.".to_string())?;
    let provider = state
        .providers
        .iter()
        .find(|provider| provider.id == state.threads[index].provider_instance_id)
        .cloned()
        .ok_or_else(|| "Provider instance not found.".to_string())?;
    if provider.driver.is_terminal() {
        return Err("Fresh sessions are available for protocol providers only.".to_string());
    }
    if active_run_id(state, thread_id).is_some() {
        return Err("Stop the running agent before starting a fresh session.".to_string());
    }
    if state.threads[index].fresh_session_pending {
        return Err("A fresh session is already pending for this chat.".to_string());
    }
    ensure_thread_loaded(state, thread_id);
    let visible_items = state
        .items
        .get(thread_id)
        .map(|items| items.iter().filter(|item| !item.hidden).count())
        .unwrap_or(0);
    let thread = state.threads[index].clone();
    let rollback = FreshRollback {
        native_session_id: thread.native_session_id.clone(),
        handoff_pending: thread.handoff_pending,
        handoff_note: thread.handoff_note.clone(),
        context_usage: thread.context_usage.clone(),
        fresh_count: thread.fresh_count,
        archive_segments: thread.archive_segments.clone(),
        acp_session: state.acp_sessions.get(thread_id).cloned(),
        codex_loaded: thread
            .native_session_id
            .as_deref()
            .is_some_and(|native| state.codex_loaded_threads.contains(native)),
    };
    let now = iso_now();
    if thread.native_session_id.is_some() || visible_items > 0 {
        let started_at = thread
            .archive_segments
            .last()
            .map(|segment| segment.ended_at.clone())
            .unwrap_or_else(|| thread.created_at.clone());
        state.threads[index]
            .archive_segments
            .push(AgentArchiveSegment {
                id: new_id("archive"),
                reason: reason.to_string(),
                native_session_id: thread.native_session_id.clone(),
                started_at,
                ended_at: now.clone(),
                item_count: visible_items,
            });
    }
    record_usage_event(sink, state, thread_id, "fresh-session", Some(reason));
    if let Some(native) = thread.native_session_id.as_deref() {
        state.codex_loaded_threads.remove(native);
    }
    state.acp_sessions.remove(thread_id);
    state.threads[index].native_session_id = None;
    state.threads[index].handoff_pending = true;
    state.threads[index].handoff_note = note.and_then(sanitize_note);
    state.threads[index].context_usage = None;
    state.threads[index].fresh_session_pending = true;
    state.threads[index].updated_at = now;
    state.fresh_rollback.insert(thread_id.to_string(), rollback);
    save_threads(state)?;
    let updated = state.threads[index].clone();
    events::emit(sink, events::THREAD_UPDATED, &updated);
    if note.is_none() {
        append_item(
            sink,
            state,
            thread_id,
            info_item_for(
                "Checklist was unavailable; continuing with recent history and the full log.",
            ),
        );
    }
    Ok(updated)
}

fn info_item_for(text: &str) -> AgentItem {
    AgentItem {
        id: new_id("info"),
        run_id: String::new(),
        kind: "info".to_string(),
        text: Some(text.to_string()),
        reasoning: None,
        name: None,
        input: None,
        output: None,
        status: None,
        message: None,
        subagent_id: None,
        attachments: None,
        context: None,
        hidden: false,
        created_at: iso_now(),
    }
}

pub(super) fn finish_fresh_success(
    sink: &dyn events::EventSink,
    state: &mut AgentState,
    thread_id: &str,
) {
    if state.fresh_rollback.remove(thread_id).is_none() {
        return;
    }
    if let Some(index) = thread_index(state, thread_id) {
        state.threads[index].fresh_count = state.threads[index].fresh_count.saturating_add(1);
        state.threads[index].fresh_session_pending = false;
        state.threads[index].updated_at = iso_now();
        let thread = state.threads[index].clone();
        let _ = save_threads(state);
        events::emit(sink, events::THREAD_UPDATED, &thread);
        append_item(
            sink,
            state,
            thread_id,
            info_item_for("Started a fresh session."),
        );
    }
}

pub(super) fn restore_fresh_rollback(
    sink: &dyn events::EventSink,
    state: &mut AgentState,
    thread_id: &str,
) {
    let Some(rollback) = state.fresh_rollback.remove(thread_id) else {
        return;
    };
    let Some(index) = thread_index(state, thread_id) else {
        return;
    };
    state.threads[index].native_session_id = rollback.native_session_id;
    state.threads[index].handoff_pending = rollback.handoff_pending;
    state.threads[index].handoff_note = rollback.handoff_note;
    state.threads[index].context_usage = rollback.context_usage;
    state.threads[index].fresh_count = rollback.fresh_count;
    state.threads[index].archive_segments = rollback.archive_segments;
    state.threads[index].fresh_session_pending = false;
    state.threads[index].updated_at = iso_now();
    if let Some(acp) = rollback.acp_session {
        state.acp_sessions.insert(thread_id.to_string(), acp);
    }
    if rollback.codex_loaded {
        if let Some(native) = state.threads[index].native_session_id.clone() {
            state.codex_loaded_threads.insert(native);
        }
    }
    let _ = save_threads(state);
    let thread = state.threads[index].clone();
    events::emit(sink, events::THREAD_UPDATED, &thread);
}

async fn preflight_checklist(
    app: &AppHandle,
    manager: &AgentManager,
    thread_id: &str,
) -> Option<String> {
    {
        let mut state = manager.lock();
        if state.checklist_preflight.is_some() {
            return None;
        }
        state.checklist_preflight = Some(ChecklistPreflight {
            thread_id: thread_id.to_string(),
        });
    }
    let sent = Box::pin(local_agent_thread_send(
        app,
        manager,
        thread_id.to_string(),
        CHECKLIST_PROMPT.to_string(),
        None,
        None,
        None,
    ))
    .await;
    let run_id = match sent {
        Ok(run_id) => run_id,
        Err(_) => {
            manager.lock().checklist_preflight = None;
            return None;
        }
    };
    let deadline = Instant::now() + Duration::from_secs(90);
    loop {
        let done = {
            let state = manager.lock();
            state
                .runs
                .get(&run_id)
                .is_none_or(|run| !run.status.is_active())
        };
        if done || Instant::now() >= deadline {
            break;
        }
        tokio::time::sleep(Duration::from_millis(120)).await;
    }
    let mut state = manager.lock();
    state.checklist_preflight = None;
    let run_ok = state
        .runs
        .get(&run_id)
        .is_some_and(|run| matches!(run.status, RunStatus::Completed));
    if !run_ok {
        return None;
    }
    let mut parts: Vec<String> = state
        .items
        .get(thread_id)
        .map(|items| {
            items
                .iter()
                .filter(|item| {
                    item.run_id == run_id
                        && item.hidden
                        && item.kind == "assistant"
                        && item
                            .text
                            .as_deref()
                            .is_some_and(|text| !text.trim().is_empty())
                })
                .filter_map(|item| item.text.clone())
                .collect()
        })
        .unwrap_or_default();
    parts.sort();
    let note = parts.join("\n");
    sanitize_note(&note)
}

pub(super) async fn perform_fresh_session(
    app: &AppHandle,
    manager: &AgentManager,
    thread_id: &str,
    reason: &str,
) -> Result<AgentThread, String> {
    {
        let state = manager.lock();
        let thread = state
            .threads
            .iter()
            .find(|thread| thread.id == thread_id)
            .ok_or_else(|| "Chat not found.".to_string())?;
        if active_run_id(&state, thread_id).is_some() {
            return Err("Stop the running agent before starting a fresh session.".to_string());
        }
        if state
            .approvals
            .values()
            .any(|approval| approval.thread_id == thread_id && approval.decision.is_none())
            || state
                .questions
                .values()
                .any(|question| question.thread_id == thread_id && question.status == "pending")
        {
            return Err("Answer pending approvals or questions first.".to_string());
        }
        let _ = thread;
    }
    let note = preflight_checklist(app, manager, thread_id).await;
    let mut state = manager.lock();
    start_fresh_transition(app, &mut state, thread_id, reason, note.as_deref())
}

#[tauri::command]
pub async fn agent_thread_fresh_session(
    app: AppHandle,
    state: State<'_, AgentManager>,
    thread_id: String,
) -> Result<AgentThread, String> {
    perform_fresh_session(&app, &state, &thread_id, "manual").await
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::agent::manager::test_support::{terminal_test_state, RecordingSink};

    #[test]
    fn transition_archives_sets_handoff_note_and_restores_on_failure() {
        let (mut state, root) = terminal_test_state("fresh-transition");
        let sink = RecordingSink::new();
        state.threads[0].native_session_id = Some("old-session".into());
        state.threads[0].provider_instance_id = "claude-default".into();
        state.threads[0].context_usage = Some(AgentContextUsage {
            used: 900,
            size: Some(1000),
        });
        state.items.insert(
            "thread-1".into(),
            vec![AgentItem {
                id: "i1".into(),
                run_id: "r1".into(),
                kind: "user".into(),
                text: Some("goal".into()),
                reasoning: None,
                name: None,
                input: None,
                output: None,
                status: None,
                message: None,
                subagent_id: None,
                attachments: None,
                context: None,
                hidden: false,
                created_at: "now".into(),
            }],
        );
        let thread = start_fresh_transition_with_sink(
            &sink,
            &mut state,
            "thread-1",
            "manual",
            Some("Goal: ship\nNext step: verify"),
        )
        .unwrap();
        assert_eq!(thread.native_session_id, None);
        assert!(thread.handoff_pending);
        assert!(thread.fresh_session_pending);
        assert_eq!(
            thread.handoff_note.as_deref(),
            Some("Goal: ship\nNext step: verify")
        );
        assert_eq!(thread.archive_segments.len(), 1);
        assert_eq!(thread.archive_segments[0].reason, "manual");
        assert_eq!(thread.context_usage, None);

        restore_fresh_rollback(&sink, &mut state, "thread-1");
        let restored = &state.threads[0];
        assert_eq!(restored.native_session_id.as_deref(), Some("old-session"));
        assert!(!restored.handoff_pending);
        assert!(!restored.fresh_session_pending);
        assert!(restored.archive_segments.is_empty());
        assert_eq!(restored.fresh_count, 0);
        assert_eq!(restored.context_usage.as_ref().unwrap().used, 900);
        let _ = sink;
        let _ = std::fs::remove_dir_all(root);
    }

    #[test]
    fn auto_fresh_guards_defer_when_pending_work_or_cap_reached() {
        let (mut state, root) = terminal_test_state("fresh-guards");
        state.efficiency.fresh_mode = "auto".into();
        state.efficiency.fresh_threshold = 80;
        state.efficiency.fresh_cap = 1;
        state.threads[0].provider_instance_id = "claude-default".into();
        state.threads[0].context_usage = Some(AgentContextUsage {
            used: 900,
            size: Some(1000),
        });
        assert!(auto_fresh_eligible(&state, "thread-1"));
        state.threads[0].fresh_count = 1;
        assert!(!auto_fresh_eligible(&state, "thread-1"));
        state.threads[0].fresh_count = 0;
        state.threads[0].fresh_mode_override = Some("off".into());
        assert!(!auto_fresh_eligible(&state, "thread-1"));
        state.threads[0].fresh_mode_override = None;
        state.threads[0].fresh_mode_override = Some("auto".into());
        state.threads[0].context_usage = Some(AgentContextUsage {
            used: 500,
            size: Some(1000),
        });
        assert!(!auto_fresh_eligible(&state, "thread-1"));
        let _ = std::fs::remove_dir_all(root);
    }
}
