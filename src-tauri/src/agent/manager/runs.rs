use super::*;

pub(super) fn build_pending_handoff(
    state: &AgentState,
    thread_id: &str,
    project: &str,
    provider_label: &str,
) -> Option<handoff::Handoff> {
    if !state
        .threads
        .iter()
        .any(|thread| thread.id == thread_id && thread.handoff_pending)
    {
        return None;
    }
    let items = state.items.get(thread_id)?;
    let log_path = state
        .store
        .thread_path(thread_id)
        .ok()
        .map(|path| path.to_string_lossy().into_owned());
    handoff::build(items, project, provider_label, log_path.as_deref())
}

pub(super) fn clear_handoff_pending(
    sink: &dyn events::EventSink,
    state: &mut AgentState,
    thread_id: &str,
) {
    let Some(index) = thread_index(state, thread_id) else {
        return;
    };
    if !state.threads[index].handoff_pending {
        return;
    }
    state.threads[index].handoff_pending = false;
    let _ = save_threads(state);
    let thread = state.threads[index].clone();
    events::emit(sink, events::THREAD_UPDATED, &thread);
}

pub(super) fn fail_run(
    sink: &dyn events::EventSink,
    inner: &Arc<Mutex<AgentState>>,
    thread_id: &str,
    run_id: &str,
    error: &str,
) {
    let mut state = inner.lock_or_recover();
    if let Some(run) = state.runs.get_mut(run_id) {
        run.status = "failed".to_string();
        run.ended_at = Some(iso_now());
        run.error = Some(error.to_string());
        let run = run.clone();
        let _ = state
            .store
            .append_record(thread_id, &AgentRecord::Run { run: run.clone() });
        events::emit(sink, events::RUN_UPDATED, &run);
    }
    if let Some(index) = thread_index(&state, thread_id) {
        state.threads[index].ui_status = "error".to_string();
        state.threads[index].updated_at = iso_now();
        let thread = state.threads[index].clone();
        let _ = save_threads(&state);
        events::emit(sink, events::THREAD_UPDATED, &thread);
    }
    let item = AgentItem {
        id: new_id("error"),
        run_id: run_id.to_string(),
        kind: "error".to_string(),
        text: None,
        reasoning: None,
        name: None,
        input: None,
        output: None,
        status: None,
        message: Some(error.to_string()),
        subagent_id: None,
        created_at: iso_now(),
    };
    state
        .items
        .entry(thread_id.to_string())
        .or_default()
        .push(item.clone());
    let _ = state
        .store
        .append_record(thread_id, &AgentRecord::Item { item: item.clone() });
    events::emit(sink, events::ITEM_UPDATED, &item);
}

pub(super) fn set_thread_context_usage(
    sink: &dyn events::EventSink,
    state: &mut AgentState,
    thread_id: &str,
    usage: AgentContextUsage,
) {
    if usage.used == 0 {
        return;
    }
    let usage = AgentContextUsage {
        used: usage.used,
        size: usage.size.filter(|size| *size > 0),
    };
    let Some(index) = thread_index(state, thread_id) else {
        return;
    };
    if state.threads[index].context_usage.as_ref() == Some(&usage) {
        return;
    }
    state.threads[index].context_usage = Some(usage);
    let thread = state.threads[index].clone();
    let _ = save_threads(state);
    events::emit(sink, events::THREAD_UPDATED, &thread);
}

pub(super) fn opencode_context_usage(tokens: &Value) -> Option<AgentContextUsage> {
    let mut used = tokens
        .get("total")
        .and_then(Value::as_u64)
        .unwrap_or_default();
    if used == 0 {
        for key in ["input", "output", "reasoning"] {
            used = used.saturating_add(tokens.get(key).and_then(Value::as_u64).unwrap_or_default());
        }
        if let Some(cache) = tokens.get("cache") {
            for key in ["read", "write"] {
                used =
                    used.saturating_add(cache.get(key).and_then(Value::as_u64).unwrap_or_default());
            }
        }
    }
    (used > 0).then_some(AgentContextUsage { used, size: None })
}

pub(super) fn codex_context_usage(token_usage: &Value) -> Option<AgentContextUsage> {
    let used = token_usage
        .get("last")
        .and_then(|last| last.get("totalTokens"))
        .and_then(Value::as_u64)
        .unwrap_or_default();
    if used == 0 {
        return None;
    }
    Some(AgentContextUsage {
        used,
        size: token_usage
            .get("modelContextWindow")
            .and_then(Value::as_u64)
            .filter(|size| *size > 0),
    })
}

pub(super) fn acp_context_usage(update: &Value) -> Option<AgentContextUsage> {
    let used = update
        .get("used")
        .and_then(Value::as_u64)
        .unwrap_or_default();
    if used == 0 {
        return None;
    }
    Some(AgentContextUsage {
        used,
        size: update
            .get("size")
            .and_then(Value::as_u64)
            .filter(|size| *size > 0),
    })
}

pub(super) fn set_thread_ui(state: &mut AgentState, thread_id: &str, status: &str) {
    if let Some(index) = thread_index(state, thread_id) {
        state.threads[index].ui_status = status.to_string();
        state.threads[index].updated_at = iso_now();
    }
}

pub(super) fn finish_run(
    sink: &dyn events::EventSink,
    state: &mut AgentState,
    thread_id: &str,
    status: &str,
    error: Option<String>,
) {
    let ui_status = if status == "completed" || status == "stopped" {
        "idle"
    } else {
        "error"
    };
    end_active_runs(
        sink,
        state,
        Some(thread_id),
        status,
        error.as_deref(),
        ui_status,
        true,
    );
}

pub(super) struct EndedRuns {
    pub(super) runs: Vec<AgentRun>,
    pub(super) threads: Vec<AgentThread>,
}

/// Ends the active runs of one thread (or of every thread) and sets the UI
/// status of each thread that had one. A single-thread call always updates
/// that thread's UI status.
pub(super) fn end_runs(
    state: &mut AgentState,
    thread_id: Option<&str>,
    status: &str,
    error: Option<&str>,
    ui_status: &str,
) -> EndedRuns {
    let now = iso_now();
    let mut runs = Vec::new();
    for run in state.runs.values_mut() {
        if active_run(run.status.as_str()) && thread_id.is_none_or(|id| run.thread_id == id) {
            run.status = status.to_string();
            run.ended_at = Some(now.clone());
            run.error = error.map(str::to_string);
            runs.push(run.clone());
        }
    }
    for run in &runs {
        let _ = state
            .store
            .append_record(&run.thread_id, &AgentRecord::Run { run: run.clone() });
    }
    let mut thread_ids: HashSet<&str> = runs.iter().map(|run| run.thread_id.as_str()).collect();
    thread_ids.extend(thread_id);
    let mut threads = Vec::new();
    for thread in state.threads.iter_mut() {
        if thread_ids.contains(thread.id.as_str()) {
            thread.ui_status = ui_status.to_string();
            thread.updated_at = now.clone();
            threads.push(thread.clone());
        }
    }
    if !threads.is_empty() {
        let _ = save_threads(state);
    }
    EndedRuns { runs, threads }
}

pub(super) fn end_active_runs(
    sink: &dyn events::EventSink,
    state: &mut AgentState,
    thread_id: Option<&str>,
    status: &str,
    error: Option<&str>,
    ui_status: &str,
    notify: bool,
) {
    let ended = end_runs(state, thread_id, status, error, ui_status);
    for run in &ended.runs {
        events::emit(sink, events::RUN_UPDATED, run);
    }
    for thread in &ended.threads {
        events::emit(sink, events::THREAD_UPDATED, thread);
    }
    if !notify || !(status == "completed" || status == "failed") {
        return;
    }
    let Some(app) = sink.app() else {
        return;
    };
    for thread in &ended.threads {
        if !ended.runs.iter().any(|run| run.thread_id == thread.id) {
            continue;
        }
        let title = if thread.title.trim().is_empty() {
            "Agent chat"
        } else {
            thread.title.as_str()
        };
        notify::run_finished(
            app,
            state.notify_enabled,
            state.active_thread.as_deref(),
            notify::CompletionNotification {
                thread_id: &thread.id,
                thread_title: title,
                status,
                error,
            },
        );
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::agent::manager::test_support::*;

    #[test]
    fn provider_disconnect_fails_runs_and_marks_threads_error() {
        let (mut state, root) = terminal_test_state("disconnect");
        state.threads[0].ui_status = "working".into();
        state.runs.insert(
            "run-1".into(),
            AgentRun {
                id: "run-1".into(),
                thread_id: "thread-1".into(),
                status: "running".into(),
                started_at: "now".into(),
                ended_at: None,
                error: None,
            },
        );
        let ended = end_runs(
            &mut state,
            None,
            "failed",
            Some("The Codex provider disconnected."),
            "error",
        );
        assert_eq!(ended.runs.len(), 1);
        assert_eq!(state.runs["run-1"].status, "failed");
        assert_eq!(
            state.runs["run-1"].error.as_deref(),
            Some("The Codex provider disconnected.")
        );
        assert_eq!(state.threads[0].ui_status, "error");
        let _ = std::fs::remove_dir_all(root);
    }

    #[test]
    fn parses_opencode_context_usage_total() {
        let tokens = json!({ "total": 12436, "input": 1, "output": 2 });
        assert_eq!(
            opencode_context_usage(&tokens),
            Some(AgentContextUsage {
                used: 12436,
                size: None
            })
        );
    }

    #[test]
    fn parses_opencode_context_usage_fields() {
        let tokens = json!({
            "input": 1000,
            "output": 200,
            "reasoning": 30,
            "cache": { "read": 40, "write": 6 }
        });
        assert_eq!(
            opencode_context_usage(&tokens),
            Some(AgentContextUsage {
                used: 1276,
                size: None
            })
        );
    }

    #[test]
    fn ignores_empty_opencode_context_usage() {
        assert_eq!(opencode_context_usage(&json!({})), None);
        assert_eq!(opencode_context_usage(&json!({ "total": 0 })), None);
    }

    #[test]
    fn parses_codex_context_usage() {
        let usage = json!({
            "total": 999999,
            "last": { "totalTokens": 12436 },
            "modelContextWindow": 258000
        });
        assert_eq!(
            codex_context_usage(&usage),
            Some(AgentContextUsage {
                used: 12436,
                size: Some(258000)
            })
        );
    }

    #[test]
    fn parses_acp_context_usage() {
        let update = json!({ "used": 12436, "size": 258000 });
        assert_eq!(
            acp_context_usage(&update),
            Some(AgentContextUsage {
                used: 12436,
                size: Some(258000)
            })
        );
        assert_eq!(acp_context_usage(&json!({ "used": 0, "size": 1 })), None);
    }
}
