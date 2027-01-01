use super::*;

fn append(state: &AgentState, thread_id: &str, record: &AgentRecord) {
    if let Err(error) = state.store.append_record(thread_id, record) {
        eprintln!("[agent] event=transcript_append_failed error={error}");
    }
}

fn save(state: &AgentState) {
    if let Err(error) = save_threads(state) {
        eprintln!("[agent] event=threads_write_failed error={error}");
    }
}

fn save_and_emit_thread(
    sink: &dyn events::EventSink,
    state: &AgentState,
    thread_id: &str,
) -> Option<AgentThread> {
    let thread = state
        .threads
        .iter()
        .find(|thread| thread.id == thread_id)
        .cloned()?;
    save(state);
    events::emit(sink, events::THREAD_UPDATED, &thread);
    Some(thread)
}

pub(super) fn update_thread(
    sink: &dyn events::EventSink,
    state: &mut AgentState,
    thread_id: &str,
    ui_status: UiStatus,
) -> Option<AgentThread> {
    let index = thread_index(state, thread_id)?;
    state.threads[index].ui_status = ui_status;
    state.threads[index].updated_at = iso_now();
    save_and_emit_thread(sink, state, thread_id)
}

pub(super) struct OpenedRun {
    pub(super) run: AgentRun,
    pub(super) thread: AgentThread,
}

pub(super) fn open_run(
    sink: &dyn events::EventSink,
    state: &mut AgentState,
    thread_id: &str,
    text: &str,
    item_prefix: &str,
    attachments: &[AgentAttachment],
    context_attachments: &[AgentContextAttachment],
) -> Result<OpenedRun, String> {
    let index = thread_index(state, thread_id).ok_or_else(|| "Chat not found.".to_string())?;
    let now = iso_now();
    let hidden = preflight_active(state, thread_id);
    let run = AgentRun {
        id: new_id("run"),
        thread_id: thread_id.to_string(),
        status: RunStatus::Starting,
        started_at: now.clone(),
        ended_at: None,
        error: None,
        hidden,
    };
    state.runs.insert(run.id.clone(), run.clone());
    state.threads[index].ui_status = UiStatus::Working;
    state.threads[index].updated_at = now;
    ensure_thread_loaded(state, thread_id);
    if let Err(error) = state
        .store
        .append_record(thread_id, &AgentRecord::Run { run: run.clone() })
    {
        state.runs.remove(&run.id);
        state.threads[index].ui_status = UiStatus::Error;
        state.threads[index].updated_at = iso_now();
        return Err(error);
    }
    let item = AgentItem {
        id: new_id(item_prefix),
        run_id: run.id.clone(),
        kind: "user".to_string(),
        text: Some(text.to_string()),
        reasoning: None,
        name: None,
        input: None,
        output: None,
        status: None,
        message: None,
        subagent_id: None,
        attachments: if attachments.is_empty() {
            None
        } else {
            Some(attachments.to_vec())
        },
        context: if context_attachments.is_empty() {
            None
        } else {
            Some(context_attachments.to_vec())
        },
        hidden,
        created_at: iso_now(),
    };
    state
        .items
        .entry(thread_id.to_string())
        .or_default()
        .push(item.clone());
    state
        .store
        .append_record(thread_id, &AgentRecord::Item { item: item.clone() })?;
    let thread = state.threads[index].clone();
    save_threads(state)?;
    if !hidden {
        events::emit(sink, events::THREAD_UPDATED, &thread);
        events::emit(sink, events::RUN_UPDATED, &run);
        events::emit_item(sink, thread_id, &item);
    }
    Ok(OpenedRun { run, thread })
}

pub(super) fn update_run(
    sink: &dyn events::EventSink,
    state: &mut AgentState,
    thread_id: &str,
    run_id: &str,
    status: RunStatus,
    error: Option<&str>,
    ended: bool,
) -> Option<AgentRun> {
    let run = state.runs.get_mut(run_id)?;
    run.status = status;
    if ended {
        run.ended_at = Some(iso_now());
    }
    run.error = error.map(str::to_string);
    let run = run.clone();
    if ended || !active_run(run.status) {
        revoke_tool_tokens_for_run(state, &run.id);
    }
    append(state, thread_id, &AgentRecord::Run { run: run.clone() });
    if !run.hidden {
        events::emit(sink, events::RUN_UPDATED, &run);
    }
    Some(run)
}

pub(super) fn append_item(
    sink: &dyn events::EventSink,
    state: &mut AgentState,
    thread_id: &str,
    mut item: AgentItem,
) {
    if preflight_active(state, thread_id) {
        item.hidden = true;
    }
    let items = state.items.entry(thread_id.to_string()).or_default();
    items.push(item.clone());
    trim_items(items);
    append(state, thread_id, &AgentRecord::Item { item: item.clone() });
    if !item.hidden {
        events::emit_item(sink, thread_id, &item);
    }
}

pub(super) fn upsert_item(
    sink: &dyn events::EventSink,
    state: &mut AgentState,
    thread_id: &str,
    mut item: AgentItem,
) {
    if preflight_active(state, thread_id) {
        item.hidden = true;
    }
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
    append(
        state,
        thread_id,
        &AgentRecord::Item {
            item: stored.clone(),
        },
    );
    if !stored.hidden {
        events::emit_item(sink, thread_id, &stored);
    }
}

pub(super) fn stream_item(
    sink: &dyn events::EventSink,
    state: &mut AgentState,
    thread_id: &str,
    run_id: &str,
    item_id: &str,
    delta: &str,
    reasoning: bool,
) {
    if let Some(item) = push_text_delta(state, thread_id, run_id, item_id, delta, reasoning) {
        if !item.hidden {
            events::emit_item(sink, thread_id, &item);
        }
    }
}

pub(super) fn request_approval(
    sink: &dyn events::EventSink,
    state: &mut AgentState,
    approval: AgentApproval,
    emit_thread: bool,
) -> bool {
    if !approval.provider_request_id.is_empty()
        && state.approvals.values().any(|existing| {
            existing.thread_id == approval.thread_id
                && existing.run_id == approval.run_id
                && existing.provider_request_id == approval.provider_request_id
        })
    {
        return false;
    }
    state
        .approvals
        .insert(approval.id.clone(), approval.clone());
    append(
        state,
        &approval.thread_id,
        &AgentRecord::Approval {
            approval: approval.clone(),
        },
    );
    let index = thread_index(state, &approval.thread_id);
    if let Some(index) = index {
        state.threads[index].ui_status = UiStatus::NeedsInput;
        state.threads[index].updated_at = iso_now();
        save(state);
        if emit_thread {
            let thread = state.threads[index].clone();
            events::emit(sink, events::THREAD_UPDATED, &thread);
        }
    }
    events::emit(sink, events::APPROVAL_REQUESTED, &approval);
    true
}

pub(super) fn request_question(
    sink: &dyn events::EventSink,
    state: &mut AgentState,
    question: AgentQuestion,
    emit_thread: bool,
) -> bool {
    if !question.provider_request_id.is_empty()
        && state.questions.values().any(|existing| {
            existing.thread_id == question.thread_id
                && existing.run_id == question.run_id
                && existing.provider_request_id == question.provider_request_id
        })
    {
        return false;
    }
    state
        .questions
        .insert(question.id.clone(), question.clone());
    append(
        state,
        &question.thread_id,
        &AgentRecord::Question {
            question: question.clone(),
        },
    );
    let index = thread_index(state, &question.thread_id);
    if let Some(index) = index {
        state.threads[index].ui_status = UiStatus::NeedsInput;
        state.threads[index].updated_at = iso_now();
        save(state);
        if emit_thread {
            let thread = state.threads[index].clone();
            events::emit(sink, events::THREAD_UPDATED, &thread);
        }
    }
    events::emit(sink, events::QUESTION_REQUESTED, &question);
    true
}

fn has_pending_input(state: &AgentState, thread_id: &str) -> bool {
    state
        .approvals
        .values()
        .any(|approval| approval.thread_id == thread_id && approval.decision.is_none())
        || state
            .questions
            .values()
            .any(|question| question.thread_id == thread_id && question.status == "pending")
}

pub(super) fn resolve_approval(
    sink: &dyn events::EventSink,
    state: &mut AgentState,
    approval_id: &str,
    decision: &str,
) -> Result<(), String> {
    let Some(primary) = state.approvals.get(approval_id).cloned() else {
        return Ok(());
    };
    let mut ids = vec![primary.id.clone()];
    if !primary.provider_request_id.is_empty() {
        ids.extend(
            state
                .approvals
                .values()
                .filter(|approval| {
                    approval.id != primary.id
                        && approval.decision.is_none()
                        && approval.thread_id == primary.thread_id
                        && approval.run_id == primary.run_id
                        && approval.provider_request_id == primary.provider_request_id
                })
                .map(|approval| approval.id.clone()),
        );
    }
    let mut resolved = Vec::new();
    for id in ids {
        state.acp_requests.remove(&id);
        state.codex_requests.remove(&id);
        let Some(approval) = state.approvals.get_mut(&id) else {
            continue;
        };
        if approval.decision.is_some() {
            continue;
        }
        approval.decision = Some(decision.to_string());
        approval.resolved_at = Some(iso_now());
        let approval = approval.clone();
        state.store.append_record(
            &approval.thread_id,
            &AgentRecord::ApprovalResolved {
                approval_id: approval.id.clone(),
                decision: decision.to_string(),
            },
        )?;
        resolved.push(approval);
    }
    if resolved.is_empty() {
        return Ok(());
    }
    if !has_pending_input(state, &primary.thread_id) {
        update_thread(sink, state, &primary.thread_id, UiStatus::Working);
    }
    for approval in &resolved {
        events::emit(sink, events::APPROVAL_RESOLVED, approval);
    }
    Ok(())
}

pub(super) fn resolve_approval_by_request(
    sink: &dyn events::EventSink,
    state: &mut AgentState,
    provider_request_id: &str,
    decision: &str,
) {
    let approval_id = state
        .approvals
        .values()
        .find(|approval| approval.provider_request_id == provider_request_id)
        .map(|approval| approval.id.clone());
    if let Some(approval_id) = approval_id {
        let _ = resolve_approval(sink, state, &approval_id, decision);
    }
}

pub(super) fn mark_approval_resolved(
    sink: &dyn events::EventSink,
    manager: &AgentManager,
    approval_id: &str,
    decision: &str,
) -> Result<(), String> {
    let mut state = manager.lock();
    resolve_approval(sink, &mut state, approval_id, decision)
}

pub(super) fn resolve_question(
    sink: &dyn events::EventSink,
    state: &mut AgentState,
    question_id: &str,
    status: &str,
    answers: Option<Value>,
) -> Result<(), String> {
    let Some(primary) = state.questions.get(question_id).cloned() else {
        return Err("Question not found.".to_string());
    };
    let answers = if question_has_secret(&primary) {
        None
    } else {
        answers
    };
    let mut ids = vec![primary.id.clone()];
    if !primary.provider_request_id.is_empty() {
        ids.extend(
            state
                .questions
                .values()
                .filter(|question| {
                    question.id != primary.id
                        && question.status == "pending"
                        && question.thread_id == primary.thread_id
                        && question.run_id == primary.run_id
                        && question.provider_request_id == primary.provider_request_id
                })
                .map(|question| question.id.clone()),
        );
    }
    let mut resolved = Vec::new();
    for id in ids {
        let Some(stored) = state.questions.get_mut(&id) else {
            continue;
        };
        if id != primary.id && stored.status != "pending" {
            continue;
        }
        stored.status = status.to_string();
        stored.answers = answers.clone();
        let stored = stored.clone();
        if answers.is_some() {
            state.store.append_record(
                &stored.thread_id,
                &AgentRecord::Question {
                    question: stored.clone(),
                },
            )?;
        }
        state.store.append_record(
            &stored.thread_id,
            &AgentRecord::QuestionResolved {
                question_id: stored.id.clone(),
                status: status.to_string(),
            },
        )?;
        resolved.push(stored);
    }
    if !has_pending_input(state, &primary.thread_id) {
        update_thread(sink, state, &primary.thread_id, UiStatus::Working);
    }
    for question in &resolved {
        events::emit(sink, events::QUESTION_RESOLVED, question);
    }
    Ok(())
}

pub(super) fn resolve_question_by_request(
    sink: &dyn events::EventSink,
    state: &mut AgentState,
    provider_request_id: &str,
    status: &str,
) {
    let question_id = state
        .questions
        .values()
        .find(|question| question.provider_request_id == provider_request_id)
        .map(|question| question.id.clone());
    if let Some(question_id) = question_id {
        let _ = resolve_question(sink, state, &question_id, status, None);
    }
}

pub(super) fn expire_question(
    sink: &dyn events::EventSink,
    state: &mut AgentState,
    question_id: &str,
) {
    let Some(question) = state.questions.get_mut(question_id) else {
        return;
    };
    if question.status != "pending" {
        return;
    }
    question.status = "expired".to_string();
    let question = question.clone();
    append(
        state,
        &question.thread_id,
        &AgentRecord::QuestionResolved {
            question_id: question.id.clone(),
            status: "expired".to_string(),
        },
    );
    events::emit(sink, events::QUESTION_RESOLVED, &question);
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
    save_and_emit_thread(sink, state, thread_id);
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
        run.status = RunStatus::Failed;
        run.ended_at = Some(iso_now());
        run.error = Some(error.to_string());
        let run = run.clone();
        revoke_tool_tokens_for_run(&mut state, &run.id);
        append(&state, thread_id, &AgentRecord::Run { run: run.clone() });
        events::emit(sink, events::RUN_UPDATED, &run);
    }
    update_thread(sink, &mut state, thread_id, UiStatus::Error);
    append_item(
        sink,
        &mut state,
        thread_id,
        AgentItem {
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
            attachments: None,
            context: None,
            hidden: false,
            created_at: iso_now(),
        },
    );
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
    let Some(index) = thread_index(state, thread_id) else {
        return;
    };
    let mut size = usage.size.filter(|size| *size > 0);
    if size.is_none() {
        if let Some(model) = state.threads[index].model.as_ref() {
            size = state
                .model_cache
                .values()
                .flat_map(|entry| entry.models.iter())
                .find(|entry| {
                    entry.provider_id == model.provider_id && entry.model_id == model.model_id
                })
                .and_then(|entry| entry.context_window)
                .filter(|size| *size > 0);
        }
    }
    let usage = AgentContextUsage {
        used: usage.used,
        size,
    };
    if state.threads[index].context_usage.as_ref() == Some(&usage) {
        return;
    }
    state.threads[index].context_usage = Some(usage);
    save_and_emit_thread(sink, state, thread_id);
}

pub(super) struct EndedRuns {
    pub(super) runs: Vec<AgentRun>,
    pub(super) threads: Vec<AgentThread>,
}

pub(super) fn end_runs(
    state: &mut AgentState,
    thread_id: Option<&str>,
    status: RunStatus,
    error: Option<&str>,
    ui_status: UiStatus,
) -> EndedRuns {
    let now = iso_now();
    let mut runs = Vec::new();
    for run in state.runs.values_mut() {
        if active_run(run.status) && thread_id.is_none_or(|id| run.thread_id == id) {
            run.status = status;
            run.ended_at = Some(now.clone());
            run.error = error.map(str::to_string);
            runs.push(run.clone());
        }
    }
    for run in &runs {
        revoke_tool_tokens_for_run(state, &run.id);
        append(
            state,
            &run.thread_id,
            &AgentRecord::Run { run: run.clone() },
        );
    }
    let mut thread_ids: HashSet<&str> = runs.iter().map(|run| run.thread_id.as_str()).collect();
    thread_ids.extend(thread_id);
    let mut threads = Vec::new();
    for thread in state.threads.iter_mut() {
        if thread_ids.contains(thread.id.as_str()) {
            thread.ui_status = ui_status;
            thread.updated_at = now.clone();
            threads.push(thread.clone());
        }
    }
    if !threads.is_empty() {
        save(state);
    }
    EndedRuns { runs, threads }
}

pub(super) fn finish_run(
    sink: &dyn events::EventSink,
    state: &mut AgentState,
    thread_id: &str,
    status: RunStatus,
    error: Option<String>,
) {
    let ui_status = if matches!(status, RunStatus::Completed | RunStatus::Stopped) {
        UiStatus::Idle
    } else {
        UiStatus::Error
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

pub(super) fn end_active_runs(
    sink: &dyn events::EventSink,
    state: &mut AgentState,
    thread_id: Option<&str>,
    status: RunStatus,
    error: Option<&str>,
    ui_status: UiStatus,
    notify: bool,
) {
    let ended = end_runs(state, thread_id, status, error, ui_status);
    let visible_runs: Vec<&AgentRun> = ended.runs.iter().filter(|run| !run.hidden).collect();
    for run in &visible_runs {
        events::emit(sink, events::RUN_UPDATED, run);
    }
    for thread in &ended.threads {
        if visible_runs.iter().any(|run| run.thread_id == thread.id) {
            events::emit(sink, events::THREAD_UPDATED, thread);
        }
    }
    if !notify || !matches!(status, RunStatus::Completed | RunStatus::Failed) {
        return;
    }
    let Some(app) = sink.app() else {
        return;
    };
    for thread in &ended.threads {
        if thread.owner.is_some() || !visible_runs.iter().any(|run| run.thread_id == thread.id) {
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
                status: status.as_str(),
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
        state.threads[0].ui_status = UiStatus::Working;
        state.runs.insert(
            "run-1".into(),
            AgentRun {
                id: "run-1".into(),
                thread_id: "thread-1".into(),
                status: RunStatus::Running,
                started_at: "now".into(),
                ended_at: None,
                error: None,
                hidden: false,
            },
        );
        let ended = end_runs(
            &mut state,
            None,
            RunStatus::Failed,
            Some("The Codex provider disconnected."),
            UiStatus::Error,
        );
        assert_eq!(ended.runs.len(), 1);
        assert_eq!(state.runs["run-1"].status, RunStatus::Failed);
        assert_eq!(
            state.runs["run-1"].error.as_deref(),
            Some("The Codex provider disconnected.")
        );
        assert_eq!(state.threads[0].ui_status, UiStatus::Error);
        let _ = std::fs::remove_dir_all(root);
    }

    #[test]
    fn item_events_name_their_thread() {
        let (mut state, root) = terminal_test_state("item-thread");
        let sink = RecordingSink::new();
        let item = AgentItem {
            id: "item-1".into(),
            run_id: "run-1".into(),
            kind: "assistant".into(),
            text: Some("hello".into()),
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
        };
        append_item(&sink, &mut state, "thread-1", item.clone());
        upsert_item(&sink, &mut state, "thread-1", item);
        let payloads = sink.payloads(events::ITEM_UPDATED);
        assert_eq!(payloads.len(), 2);
        for payload in payloads {
            assert_eq!(payload["threadId"], "thread-1");
            assert_eq!(payload["id"], "item-1");
        }
        let _ = std::fs::remove_dir_all(root);
    }

    #[test]
    fn resolving_an_approval_marks_the_thread_working() {
        let (mut state, root) = terminal_test_state("approval");
        let sink = RecordingSink::new();
        let approval = AgentApproval {
            id: "approval-1".into(),
            thread_id: "thread-1".into(),
            run_id: "run-1".into(),
            provider_request_id: "request-1".into(),
            title: "Approve".into(),
            detail: String::new(),
            action: None,
            resources: None,
            decision: None,
            subagent_id: None,
            provider_session_id: None,
            source_title: None,
            created_at: "now".into(),
            resolved_at: None,
        };
        request_approval(&sink, &mut state, approval, false);
        resolve_approval(&sink, &mut state, "approval-1", "once").unwrap();
        assert_eq!(state.threads[0].ui_status, UiStatus::Working);
        assert_eq!(
            state.approvals["approval-1"].decision.as_deref(),
            Some("once")
        );
        assert!(sink
            .names()
            .iter()
            .any(|name| name == events::APPROVAL_RESOLVED));
        let _ = std::fs::remove_dir_all(root);
    }

    #[test]
    fn resolving_one_of_two_approvals_keeps_the_thread_needs_input() {
        let (mut state, root) = terminal_test_state("approval-pair");
        let sink = RecordingSink::new();
        let approval = |id: &str| AgentApproval {
            id: id.into(),
            thread_id: "thread-1".into(),
            run_id: "run-1".into(),
            provider_request_id: format!("request-{id}"),
            title: "Approve".into(),
            detail: String::new(),
            action: None,
            resources: None,
            decision: None,
            subagent_id: None,
            provider_session_id: None,
            source_title: None,
            created_at: "now".into(),
            resolved_at: None,
        };
        request_approval(&sink, &mut state, approval("approval-1"), false);
        request_approval(&sink, &mut state, approval("approval-2"), false);
        resolve_approval(&sink, &mut state, "approval-1", "once").unwrap();
        assert_eq!(state.threads[0].ui_status, UiStatus::NeedsInput);
        resolve_approval(&sink, &mut state, "approval-2", "once").unwrap();
        assert_eq!(state.threads[0].ui_status, UiStatus::Working);
        let _ = std::fs::remove_dir_all(root);
    }

    #[test]
    fn resolving_a_question_marks_the_thread_working() {
        let (mut state, root) = terminal_test_state("question");
        let sink = RecordingSink::new();
        let question = AgentQuestion {
            id: "question-1".into(),
            thread_id: "thread-1".into(),
            run_id: "run-1".into(),
            provider_request_id: "request-1".into(),
            questions: Vec::new(),
            answers: None,
            status: "pending".into(),
            source_subagent_id: None,
            source_title: None,
            driver: None,
            created_at: "now".into(),
        };
        request_question(&sink, &mut state, question, false);
        resolve_question(&sink, &mut state, "question-1", "answered", None).unwrap();
        assert_eq!(state.threads[0].ui_status, UiStatus::Working);
        assert_eq!(state.questions["question-1"].status, "answered");
        assert!(sink
            .names()
            .iter()
            .any(|name| name == events::QUESTION_RESOLVED));
        let _ = std::fs::remove_dir_all(root);
    }

    #[test]
    fn ending_runs_revokes_builtin_tool_tokens() {
        let (mut state, root) = terminal_test_state("run-token-revoke");
        state.tool_server = Some(ToolServerInfo {
            port: 45123,
            secret: "secret".to_string(),
        });
        state.runs.insert(
            "run-1".into(),
            AgentRun {
                id: "run-1".into(),
                thread_id: "thread-1".into(),
                status: RunStatus::Running,
                started_at: "now".into(),
                ended_at: None,
                error: None,
                hidden: false,
            },
        );
        let token = mint_tool_token(&mut state, "thread-1", "run-1").unwrap();
        assert!(state.tool_tokens.contains_key(&token));
        end_runs(
            &mut state,
            Some("thread-1"),
            RunStatus::Completed,
            None,
            UiStatus::Idle,
        );
        assert!(state.tool_tokens.is_empty());
        assert!(builtin_mcp_server(&state, "thread-1").is_none());
        let _ = std::fs::remove_dir_all(root);
    }

    #[test]
    fn duplicate_approval_requests_are_ignored() {
        let (mut state, root) = terminal_test_state("approval-duplicate");
        let sink = RecordingSink::new();
        let approval = |id: &str| AgentApproval {
            id: id.into(),
            thread_id: "thread-1".into(),
            run_id: "run-1".into(),
            provider_request_id: "request-1".into(),
            title: "Approve".into(),
            detail: String::new(),
            action: None,
            resources: None,
            decision: None,
            subagent_id: None,
            provider_session_id: None,
            source_title: None,
            created_at: "now".into(),
            resolved_at: None,
        };
        assert!(request_approval(
            &sink,
            &mut state,
            approval("approval-1"),
            false
        ));
        assert!(!request_approval(
            &sink,
            &mut state,
            approval("approval-2"),
            false
        ));
        assert_eq!(state.approvals.len(), 1);
        assert_eq!(sink.payloads(events::APPROVAL_REQUESTED).len(), 1);
        let _ = std::fs::remove_dir_all(root);
    }

    #[test]
    fn resolving_an_approval_also_clears_duplicate_records() {
        let (mut state, root) = terminal_test_state("approval-siblings");
        let sink = RecordingSink::new();
        let approval = AgentApproval {
            id: "approval-1".into(),
            thread_id: "thread-1".into(),
            run_id: "run-1".into(),
            provider_request_id: "request-1".into(),
            title: "Approve".into(),
            detail: String::new(),
            action: None,
            resources: None,
            decision: None,
            subagent_id: None,
            provider_session_id: None,
            source_title: None,
            created_at: "now".into(),
            resolved_at: None,
        };
        request_approval(&sink, &mut state, approval.clone(), false);
        let mut duplicate = approval;
        duplicate.id = "approval-2".into();
        state.approvals.insert(duplicate.id.clone(), duplicate);
        resolve_approval(&sink, &mut state, "approval-1", "once").unwrap();
        assert_eq!(
            state.approvals["approval-1"].decision.as_deref(),
            Some("once")
        );
        assert_eq!(
            state.approvals["approval-2"].decision.as_deref(),
            Some("once")
        );
        assert_eq!(sink.payloads(events::APPROVAL_RESOLVED).len(), 2);
        assert_eq!(state.threads[0].ui_status, UiStatus::Working);
        let _ = std::fs::remove_dir_all(root);
    }

    #[test]
    fn duplicate_question_requests_are_ignored() {
        let (mut state, root) = terminal_test_state("question-duplicate");
        let sink = RecordingSink::new();
        let question = |id: &str| AgentQuestion {
            id: id.into(),
            thread_id: "thread-1".into(),
            run_id: "run-1".into(),
            provider_request_id: "request-1".into(),
            questions: Vec::new(),
            answers: None,
            status: "pending".into(),
            source_subagent_id: None,
            source_title: None,
            driver: None,
            created_at: "now".into(),
        };
        assert!(request_question(
            &sink,
            &mut state,
            question("question-1"),
            false
        ));
        assert!(!request_question(
            &sink,
            &mut state,
            question("question-2"),
            false
        ));
        assert_eq!(state.questions.len(), 1);
        assert_eq!(sink.payloads(events::QUESTION_REQUESTED).len(), 1);
        let _ = std::fs::remove_dir_all(root);
    }
}
