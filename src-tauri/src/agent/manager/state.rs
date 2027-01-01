use super::*;

pub(super) fn active_run(status: RunStatus) -> bool {
    status.is_active()
}

pub(super) fn trim_items(items: &mut Vec<AgentItem>) {
    if items.len() > 2000 {
        let excess = items.len() - 2000;
        items.drain(0..excess);
    }
}

pub(super) fn fold_records(state: &mut AgentState, thread_id: &str, records: Vec<AgentRecord>) {
    let mut items = state.items.remove(thread_id).unwrap_or_default();
    let mut item_index: HashMap<String, usize> = items
        .iter()
        .enumerate()
        .map(|(index, item)| (item.id.clone(), index))
        .collect();
    for record in records {
        match record {
            AgentRecord::Run { run } => {
                state.runs.insert(run.id.clone(), run);
            }
            AgentRecord::Item { item } => {
                if let Some(&index) = item_index.get(&item.id) {
                    items[index] = item;
                } else {
                    item_index.insert(item.id.clone(), items.len());
                    items.push(item);
                }
            }
            AgentRecord::ItemPatch { id, patch } => {
                if let Some(&index) = item_index.get(&id) {
                    apply_item_patch(&mut items[index], &patch);
                }
            }
            AgentRecord::Approval { approval } => {
                state.approvals.insert(approval.id.clone(), approval);
            }
            AgentRecord::ApprovalResolved {
                approval_id,
                decision,
            } => {
                if let Some(approval) = state.approvals.get_mut(&approval_id) {
                    approval.decision = Some(decision);
                    approval.resolved_at = Some(iso_now());
                }
            }
            AgentRecord::Question { question } => {
                state.questions.insert(question.id.clone(), question);
            }
            AgentRecord::QuestionResolved {
                question_id,
                status,
            } => {
                if let Some(question) = state.questions.get_mut(&question_id) {
                    question.status = status;
                }
            }
            AgentRecord::Subagent { subagent } => {
                state
                    .subagent_parent
                    .insert(subagent.id.clone(), subagent.thread_id.clone());
                state.subagents.insert(subagent.id.clone(), subagent);
            }
        }
    }
    trim_items(&mut items);
    state.items.insert(thread_id.to_string(), items);
    state.loaded_threads.insert(thread_id.to_string());
}

pub(super) fn thread_has_messages(state: &AgentState, thread_id: &str) -> bool {
    if state.loaded_threads.contains(thread_id) {
        return state
            .items
            .get(thread_id)
            .map(|items| !items.is_empty())
            .unwrap_or(false);
    }
    let terminal = state
        .threads
        .iter()
        .find(|thread| thread.id == thread_id)
        .and_then(|thread| provider_for_thread(state, thread))
        .map(|provider| provider.driver.is_terminal())
        .unwrap_or(false);
    let meta = state.store.thread_meta(thread_id);
    if terminal {
        meta.has_items
    } else {
        meta.has_user
    }
}

pub(super) fn ensure_thread_loaded(state: &mut AgentState, thread_id: &str) -> bool {
    if state.loaded_threads.contains(thread_id) {
        return false;
    }
    match state.store.read_records(thread_id) {
        Ok(records) => {
            if let Err(error) = state.store.compact_thread(thread_id, &records) {
                eprintln!("[agent] event=transcript_compaction_failed error={error}");
            }
            fold_records(state, thread_id, records);
        }
        Err(error) => {
            state.warnings.push(error);
            state.loaded_threads.insert(thread_id.to_string());
            state.items.entry(thread_id.to_string()).or_default();
        }
    }
    true
}

pub(super) struct Purged {
    pub(super) worktree: Option<String>,
    pub(super) native_session: Option<String>,
}

pub(super) fn purge_thread(state: &mut AgentState, thread_id: &str) -> Purged {
    let thread = thread_index(state, thread_id).map(|index| state.threads.remove(index));
    state.runs.retain(|_, run| run.thread_id != thread_id);
    state.items.remove(thread_id);
    state.loaded_threads.remove(thread_id);
    state.acp_sessions.remove(thread_id);
    state.acp_segments.remove(thread_id);
    revoke_tool_tokens_for_thread(state, thread_id);
    let approvals: Vec<_> = state
        .approvals
        .extract_if(|_, approval| approval.thread_id == thread_id)
        .collect();
    for (id, _) in approvals {
        state.acp_requests.remove(&id);
        state.codex_requests.remove(&id);
    }
    let questions: Vec<_> = state
        .questions
        .extract_if(|_, question| question.thread_id == thread_id)
        .collect();
    for (id, _) in questions {
        state.acp_questions.remove(&id);
        state.codex_questions.remove(&id);
    }
    state
        .subagents
        .retain(|_, subagent| subagent.thread_id != thread_id);
    state
        .subagent_parent
        .retain(|_, parent| parent != thread_id);
    let native_session = thread
        .as_ref()
        .and_then(|thread| thread.native_session_id.clone());
    if let Some(native) = native_session.as_deref() {
        state.codex_loaded_threads.remove(native);
    }
    Purged {
        worktree: thread
            .as_ref()
            .and_then(|thread| thread.worktree_path.clone()),
        native_session,
    }
}

pub(super) fn save_projects(state: &AgentState) -> Result<(), String> {
    state.store.write_index(
        "projects.json",
        &ProjectsIndex {
            version: INDEX_VERSION,
            projects: state.projects.clone(),
        },
    )
}

pub(super) fn save_providers(state: &AgentState, changed: bool) -> Result<(), String> {
    if !changed {
        return Ok(());
    }
    state.store.write_index(
        "providers.json",
        &ProvidersIndex {
            version: INDEX_VERSION,
            providers: state.providers.clone(),
        },
    )
}

pub(super) fn save_threads(state: &AgentState) -> Result<(), String> {
    state.store.write_index(
        "threads.json",
        &ThreadsIndex {
            version: INDEX_VERSION,
            threads: state
                .threads
                .iter()
                .filter(|thread| thread.owner.is_none())
                .cloned()
                .collect(),
        },
    )
}

pub(super) fn save_folders(state: &AgentState) -> Result<(), String> {
    state.store.write_index(
        "folders.json",
        &FoldersIndex {
            version: INDEX_VERSION,
            folders: state.folders.clone(),
        },
    )
}

pub(super) fn next_sort_order(
    state: &AgentState,
    project_id: &str,
    folder_id: Option<&str>,
) -> f64 {
    let thread_orders = state
        .threads
        .iter()
        .filter(|thread| {
            thread.owner.is_none()
                && thread.project_id == project_id
                && thread.folder_id.as_deref() == folder_id
        })
        .map(|thread| thread.sort_order);
    let folder_orders = if folder_id.is_none() {
        state
            .folders
            .iter()
            .filter(|folder| folder.project_id == project_id)
            .map(|folder| folder.sort_order)
            .collect()
    } else {
        Vec::new()
    };
    thread_orders
        .chain(folder_orders)
        .reduce(f64::min)
        .unwrap_or(0.0)
        - 1024.0
}

pub(super) fn save_model_cache(state: &AgentState) {
    let index = ModelCacheIndex {
        version: INDEX_VERSION,
        providers: state.model_cache.clone(),
    };
    if let Err(error) = state.store.write_index(MODEL_CACHE_FILE, &index) {
        eprintln!("[agent] event=model_cache_write_failed error={error}");
    }
}

pub(super) fn seed_providers(providers: &mut Vec<AgentProviderInstance>) -> bool {
    let mut changed = false;
    for (driver, id, label) in [
        (Driver::OpenCode, "opencode-default", "OpenCode"),
        (Driver::Codex, "codex-default", "Codex"),
        (Driver::Claude, "claude-default", "Claude"),
        (Driver::Cursor, "cursor-default", "Cursor"),
        (Driver::Grok, "grok-default", "Grok"),
        (Driver::Antigravity, "antigravity-default", "Antigravity"),
        (Driver::MuseCode, "muse-code-default", "Muse Code"),
        (Driver::Pi, "pi-default", "Pi"),
        (Driver::FreePi, "freepi-default", "FreePi"),
        (Driver::FreeBuff, "freebuff-default", "Freebuff"),
    ] {
        if !providers.iter().any(|provider| provider.driver == driver) {
            providers.push(AgentProviderInstance {
                id: id.to_string(),
                driver,
                label: label.to_string(),
                kind: String::new(),
                binary_path: None,
                config_dir: None,
                created_at: iso_now(),
            });
            changed = true;
        }
    }
    for provider in providers.iter_mut() {
        let kind = provider.driver.kind();
        if provider.kind != kind {
            provider.kind = kind.to_string();
            changed = true;
        }
    }
    changed
}

pub(super) fn provider_for_thread<'a>(
    state: &'a AgentState,
    thread: &AgentThread,
) -> Option<&'a AgentProviderInstance> {
    state
        .providers
        .iter()
        .find(|provider| provider.id == thread.provider_instance_id)
}

pub(super) fn project_path(state: &AgentState, project_id: &str) -> Option<String> {
    state
        .projects
        .iter()
        .find(|project| project.id == project_id)
        .map(|project| project.path.clone())
}

pub(super) fn thread_working_path(state: &AgentState, thread: &AgentThread) -> Option<String> {
    if let Some(path) = thread.worktree_path.as_deref() {
        return Path::new(path).is_dir().then(|| path.to_string());
    }
    project_path(state, &thread.project_id)
}

pub(super) fn project_trusted(state: &AgentState, project_id: &str) -> bool {
    state
        .projects
        .iter()
        .find(|project| project.id == project_id)
        .map(|project| project.trusted)
        .unwrap_or(false)
}

pub(super) fn thread_index(state: &AgentState, thread_id: &str) -> Option<usize> {
    state
        .threads
        .iter()
        .position(|thread| thread.id == thread_id)
}

pub(super) fn active_run_id(state: &AgentState, thread_id: &str) -> Option<String> {
    state
        .runs
        .values()
        .filter(|run| run.thread_id == thread_id && active_run(run.status))
        .max_by_key(|run| run.started_at.clone())
        .map(|run| run.id.clone())
}

pub(super) fn driver_for_thread(state: &AgentState, thread_id: &str) -> Option<Driver> {
    let provider_id = state
        .threads
        .iter()
        .find(|thread| thread.id == thread_id)
        .map(|thread| thread.provider_instance_id.as_str())?;
    state
        .providers
        .iter()
        .find(|provider| provider.id == provider_id)
        .map(|provider| provider.driver)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::agent::manager::test_support::*;

    fn test_approval(id: &str, thread_id: &str) -> AgentApproval {
        AgentApproval {
            id: id.into(),
            thread_id: thread_id.into(),
            run_id: "run-1".into(),
            provider_request_id: "request-1".into(),
            title: "Run command".into(),
            detail: String::new(),
            action: None,
            resources: None,
            decision: None,
            subagent_id: None,
            provider_session_id: None,
            source_title: None,
            created_at: "now".into(),
            resolved_at: None,
        }
    }

    #[test]
    fn purge_thread_drops_pending_provider_requests() {
        let (mut state, root) = terminal_test_state("purge-thread");
        state.threads[0].worktree_path = Some("/tmp/worktree".into());
        state.threads[0].native_session_id = Some("native-1".into());
        for (approval, thread) in [("approval-1", "thread-1"), ("approval-2", "thread-2")] {
            state
                .approvals
                .insert(approval.into(), test_approval(approval, thread));
            state.acp_requests.insert(
                approval.into(),
                AcpApprovalRequest {
                    raw_id: json!(1),
                    options: Vec::new(),
                },
            );
        }
        state
            .codex_requests
            .insert("approval-1".into(), json!("codex-1"));
        state.codex_loaded_threads.insert("native-1".into());
        state.codex_loaded_threads.insert("native-2".into());
        state
            .subagent_parent
            .insert("child-1".into(), "thread-1".into());
        let purged = purge_thread(&mut state, "thread-1");
        assert_eq!(purged.worktree.as_deref(), Some("/tmp/worktree"));
        assert_eq!(purged.native_session.as_deref(), Some("native-1"));
        assert!(state.threads.is_empty());
        assert_eq!(
            state.acp_requests.keys().collect::<Vec<_>>(),
            vec!["approval-2"]
        );
        assert!(state.codex_requests.is_empty());
        assert!(!state.codex_loaded_threads.contains("native-1"));
        assert!(state.codex_loaded_threads.contains("native-2"));
        assert!(state.subagent_parent.is_empty());
        let _ = std::fs::remove_dir_all(root);
    }

    #[test]
    fn derives_thread_summaries() {
        let thread = AgentThread {
            id: "thread-1".into(),
            project_id: "project-1".into(),
            provider_instance_id: "opencode-default".into(),
            title: "Chat".into(),
            model: None,
            permission_mode: "supervised".into(),
            native_session_id: None,
            worktree_path: None,
            handoff_pending: false,
            ui_status: UiStatus::Idle,
            created_at: "now".into(),
            updated_at: "now".into(),
            last_visited_at: None,
            archived_at: None,
            closed_at: None,
            pinned_at: None,
            folder_id: None,
            sort_order: 0.0,
            context_usage: None,
            owner: None,
            instructions: None,
            fresh_mode_override: None,
            fresh_threshold_override: None,
            fresh_count: 0,
            fresh_session_pending: false,
            handoff_note: None,
            archive_segments: Vec::new(),
        };
        let summary = AgentThreadSummary::from(&thread);
        assert_eq!(summary.id, "thread-1");
        assert_eq!(summary.provider_instance_id, "opencode-default");
    }

    #[test]
    fn recognizes_active_run_states() {
        assert!(active_run(RunStatus::Running));
        assert!(active_run(RunStatus::Waiting));
        assert!(!active_run(RunStatus::Completed));
        assert!(!active_run(RunStatus::Stopped));
    }
}
