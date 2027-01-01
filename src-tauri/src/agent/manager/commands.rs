use super::*;

pub(crate) fn local_agent_project_list(manager: &AgentManager) -> Vec<AgentProject> {
    let state = manager;

    state.lock().projects.clone()
}

pub fn agent_project_list(state: State<'_, AgentManager>) -> Vec<AgentProject> {
    local_agent_project_list(&state)
}

#[tauri::command]
pub fn agent_notification_prefs_set(state: State<'_, AgentManager>, enabled: bool) {
    state.lock().notify_enabled = enabled;
}

#[tauri::command]
pub fn agent_html_render_prefs_set(state: State<'_, AgentManager>, enabled: bool) {
    state.lock().html_render_data = enabled;
}

#[tauri::command]
pub fn agent_active_thread_set(state: State<'_, AgentManager>, thread_id: Option<String>) {
    state.lock().active_thread = thread_id;
}

#[tauri::command]
pub fn agent_notification_test(app: AppHandle) -> Result<(), String> {
    notify::show_test(&app)
}

#[tauri::command(async)]
pub async fn agent_project_pick(app: AppHandle) -> Result<Option<String>, String> {
    let dialog = app.dialog().file().set_title("Add project to Agents");
    let folder = if let Some(window) = app.get_webview_window("main") {
        dialog.set_parent(&window).blocking_pick_folder()
    } else {
        dialog.blocking_pick_folder()
    };
    folder
        .map(|folder| {
            folder
                .into_path()
                .map(|path| path.to_string_lossy().into_owned())
                .map_err(|error| error.to_string())
        })
        .transpose()
}

pub(crate) async fn local_agent_project_add(
    app: &AppHandle,
    manager: &AgentManager,
    path: String,
) -> Result<AgentProject, String> {
    let app = app.clone();
    let state = manager;

    let trimmed = path.trim();
    if trimmed.is_empty() {
        return Err("A project path is required.".to_string());
    }
    let canonical = dunce::canonicalize(trimmed)
        .map_err(|error| format!("Could not resolve project path: {error}"))?;
    if !canonical.is_dir() {
        return Err("The selected path is not a directory.".to_string());
    }
    let canonical_path = canonical.to_string_lossy().into_owned();
    let mut state = state.lock();
    if let Some(existing) = state
        .projects
        .iter()
        .find(|project| project.path == canonical_path)
    {
        return Ok(existing.clone());
    }
    let name = canonical
        .file_name()
        .map(|value| value.to_string_lossy().into_owned())
        .filter(|value| !value.is_empty())
        .unwrap_or_else(|| canonical_path.clone());
    let now = iso_now();
    let project = AgentProject {
        id: new_id("project"),
        path: canonical_path,
        name,
        trusted: false,
        created_at: now.clone(),
        updated_at: now,
    };
    state.projects.push(project.clone());
    save_projects(&state)?;
    if let (Some(api), Some(stop), Some(sender)) = (
        state
            .runtime
            .as_ref()
            .and_then(|runtime| runtime.opencode_api()),
        state.event_stop.clone(),
        state.event_sender.clone(),
    ) {
        spawn_project_stream(&mut state, &api, &stop, &sender, project.path.clone());
    }
    events::emit(&app, events::NOTICE, json!({ "kind": "projects" }));
    Ok(project)
}

pub async fn agent_project_add(
    app: AppHandle,
    state: State<'_, AgentManager>,
    path: String,
) -> Result<AgentProject, String> {
    local_agent_project_add(&app, &state, path).await
}

pub(crate) async fn local_agent_project_remove(
    app: &AppHandle,
    manager: &AgentManager,
    project_id: String,
) -> Result<(), String> {
    let app = app.clone();
    let state = manager;

    let mut state = state.lock();
    let project_path_value = project_path(&state, &project_id);
    let thread_ids: Vec<String> = state
        .threads
        .iter()
        .filter(|thread| thread.project_id == project_id)
        .map(|thread| thread.id.clone())
        .collect();
    let worktrees: Vec<String> = state
        .threads
        .iter()
        .filter(|thread| thread.project_id == project_id)
        .filter_map(|thread| thread.worktree_path.clone())
        .collect();
    let has_active = state
        .runs
        .values()
        .any(|run| thread_ids.contains(&run.thread_id) && active_run(run.status));
    if has_active {
        return Err("Stop the running agent before removing this project.".to_string());
    }
    state.projects.retain(|project| project.id != project_id);
    state
        .folders
        .retain(|folder| folder.project_id != project_id);
    for thread_id in &thread_ids {
        purge_thread(&mut state, thread_id);
    }
    if let Some(project) = project_path_value.as_deref() {
        stop_project_stream(&mut state, project);
        for worktree in &worktrees {
            stop_project_stream(&mut state, worktree);
        }
    }
    save_projects(&state)?;
    save_folders(&state)?;
    save_threads(&state)?;
    for thread_id in &thread_ids {
        let _ = state.store.delete_thread_file(thread_id);
    }
    drop(state);
    if let Some(project) = project_path_value {
        for worktree in worktrees {
            remove_worktree(&project, &worktree);
        }
    }
    for thread_id in &thread_ids {
        events::emit(
            &app,
            events::THREAD_DELETED,
            json!({ "threadId": thread_id, "projectId": project_id }),
        );
    }
    events::emit(&app, events::NOTICE, json!({ "kind": "projects" }));
    Ok(())
}

pub async fn agent_project_remove(
    app: AppHandle,
    state: State<'_, AgentManager>,
    project_id: String,
) -> Result<(), String> {
    local_agent_project_remove(&app, &state, project_id).await
}

pub(crate) async fn local_agent_project_set_trust(
    app: &AppHandle,
    manager: &AgentManager,
    project_id: String,
    trusted: bool,
) -> Result<AgentProject, String> {
    let app = app.clone();
    let state = manager;

    let mut state = state.lock();
    let project = state
        .projects
        .iter_mut()
        .find(|project| project.id == project_id)
        .ok_or_else(|| "Project not found.".to_string())?;
    project.trusted = trusted;
    project.updated_at = iso_now();
    let result = project.clone();
    save_projects(&state)?;
    events::emit(&app, events::NOTICE, json!({ "kind": "projects" }));
    Ok(result)
}

pub async fn agent_project_set_trust(
    app: AppHandle,
    state: State<'_, AgentManager>,
    project_id: String,
    trusted: bool,
) -> Result<AgentProject, String> {
    local_agent_project_set_trust(&app, &state, project_id, trusted).await
}

pub(crate) fn local_agent_thread_list(
    manager: &AgentManager,
    project_id: Option<String>,
) -> Vec<AgentThreadSummary> {
    let state = manager;

    let state = state.lock();
    let mut threads: Vec<AgentThreadSummary> = state
        .threads
        .iter()
        .filter(|thread| thread.owner.is_none())
        .filter(|thread| {
            project_id
                .as_ref()
                .map(|id| thread.project_id == *id)
                .unwrap_or(true)
        })
        .map(|thread| {
            let mut summary = AgentThreadSummary::from(thread);
            summary.has_messages = thread_has_messages(&state, &thread.id);
            summary.subagents = if state.loaded_threads.contains(&thread.id) {
                subagent_summaries(&state, &thread.id)
            } else {
                let mut subagents: Vec<AgentSubagentSummary> = state
                    .store
                    .thread_meta(&thread.id)
                    .subagents
                    .iter()
                    .map(AgentSubagentSummary::from)
                    .collect();
                subagents.sort_by(|a, b| a.updated_at.cmp(&b.updated_at));
                subagents
            };
            let mut pending_approvals: Vec<AgentApproval> = state
                .approvals
                .values()
                .filter(|approval| approval.thread_id == thread.id && approval.decision.is_none())
                .cloned()
                .collect();
            pending_approvals.sort_by(|a, b| {
                a.created_at
                    .cmp(&b.created_at)
                    .then_with(|| a.id.cmp(&b.id))
            });
            summary.pending_approvals = pending_approvals;
            let mut pending_questions: Vec<AgentQuestion> = state
                .questions
                .values()
                .filter(|question| question.thread_id == thread.id && question.status == "pending")
                .cloned()
                .collect();
            pending_questions.sort_by(|a, b| {
                a.created_at
                    .cmp(&b.created_at)
                    .then_with(|| a.id.cmp(&b.id))
            });
            summary.pending_questions = pending_questions;
            summary
        })
        .collect();
    threads.sort_by(|a, b| {
        a.sort_order
            .total_cmp(&b.sort_order)
            .then_with(|| b.updated_at.cmp(&a.updated_at))
    });
    threads
}

pub fn agent_thread_list(
    state: State<'_, AgentManager>,
    project_id: Option<String>,
) -> Vec<AgentThreadSummary> {
    local_agent_thread_list(&state, project_id)
}

pub(crate) async fn local_agent_thread_create(
    app: &AppHandle,
    manager: &AgentManager,
    project_id: String,
    provider_instance_id: String,
    model: Option<AgentModelRef>,
    folder_id: Option<String>,
) -> Result<AgentThread, String> {
    let app = app.clone();
    let state = manager;

    create_thread(
        &app,
        state,
        project_id,
        provider_instance_id,
        model,
        folder_id,
        None,
    )
}

pub async fn agent_thread_create(
    app: AppHandle,
    state: State<'_, AgentManager>,
    project_id: String,
    provider_instance_id: String,
    model: Option<AgentModelRef>,
    folder_id: Option<String>,
) -> Result<AgentThread, String> {
    local_agent_thread_create(
        &app,
        &state,
        project_id,
        provider_instance_id,
        model,
        folder_id,
    )
    .await
}

pub(super) struct ThreadOwner {
    pub(super) plugin_id: String,
    pub(super) instructions: Option<String>,
}

pub(super) fn create_thread(
    app: &AppHandle,
    manager: &AgentManager,
    project_id: String,
    provider_instance_id: String,
    model: Option<AgentModelRef>,
    folder_id: Option<String>,
    owner: Option<ThreadOwner>,
) -> Result<AgentThread, String> {
    let mut state = manager.lock();
    if !project_trusted(&state, &project_id) {
        return Err("Grant trust to this project before creating a chat.".to_string());
    }
    if let Some(folder_id) = folder_id.as_deref() {
        if !state
            .folders
            .iter()
            .any(|folder| folder.id == folder_id && folder.project_id == project_id)
        {
            return Err("Folder not found.".to_string());
        }
    }
    if !state
        .providers
        .iter()
        .any(|provider| provider.id == provider_instance_id)
    {
        return Err("Provider instance not found.".to_string());
    }
    let has_empty_chat = state
        .threads
        .iter()
        .filter(|thread| {
            thread.project_id == project_id
                && thread.owner.is_none()
                && thread.archived_at.is_none()
                && thread.closed_at.is_none()
        })
        .any(|thread| !thread_has_messages(&state, &thread.id));
    if has_empty_chat && owner.is_none() {
        return Err("Send a message in your empty chat before creating a new one.".to_string());
    }
    let terminal = state
        .providers
        .iter()
        .find(|provider| provider.id == provider_instance_id && provider.driver.is_terminal());
    if let (Some(_), Some(provider)) = (&owner, terminal) {
        return Err(format!(
            "{} runs in a terminal and cannot be used here.",
            provider.label
        ));
    }
    let now = iso_now();
    let thread_id = new_id("thread");
    let existing_chats = state
        .threads
        .iter()
        .filter(|thread| {
            thread.project_id == project_id
                && thread.archived_at.is_none()
                && thread.closed_at.is_none()
                && thread.owner.is_none()
        })
        .count();
    let project = project_path(&state, &project_id);
    let worktree_root = state.store.root().join("worktrees");
    let sort_order = next_sort_order(&state, &project_id, folder_id.as_deref());
    let thread = AgentThread {
        id: thread_id,
        project_id,
        provider_instance_id,
        title: "New chat".to_string(),
        model,
        permission_mode: PERMISSION_MODE_SUPERVISED.to_string(),
        native_session_id: None,
        worktree_path: None,
        handoff_pending: false,
        ui_status: UiStatus::Idle,
        created_at: now.clone(),
        updated_at: now,
        last_visited_at: None,
        archived_at: None,
        closed_at: None,
        pinned_at: None,
        folder_id,
        sort_order,
        context_usage: None,
        fresh_mode_override: None,
        fresh_threshold_override: None,
        fresh_count: 0,
        fresh_session_pending: false,
        handoff_note: None,
        archive_segments: Vec::new(),
        owner: owner.as_ref().map(|owner| owner.plugin_id.clone()),
        instructions: owner.and_then(|owner| owner.instructions),
    };
    if thread.owner.is_some() {
        state.store.set_ephemeral(&thread.id, true);
    }
    state.threads.push(thread.clone());
    state.items.insert(thread.id.clone(), Vec::new());
    state.loaded_threads.insert(thread.id.clone());
    if let Err(error) = save_threads(&state) {
        state.threads.retain(|entry| entry.id != thread.id);
        state.items.remove(&thread.id);
        state.loaded_threads.remove(&thread.id);
        return Err(error);
    }
    drop(state);
    let Some(project) = project else {
        events::emit(app, events::THREAD_UPDATED, &thread);
        return Ok(thread);
    };
    if existing_chats == 0 || thread.owner.is_some() {
        events::emit(app, events::THREAD_UPDATED, &thread);
        return Ok(thread);
    }
    let Some(worktree) = create_worktree(&project, &worktree_root, &thread.id) else {
        events::emit(app, events::THREAD_UPDATED, &thread);
        return Ok(thread);
    };
    let mut state = manager.lock();
    let Some(index) = state.threads.iter().position(|entry| entry.id == thread.id) else {
        drop(state);
        remove_worktree(&project, &worktree);
        return Err("Chat was removed while creating its worktree.".to_string());
    };
    state.threads[index].worktree_path = Some(worktree.clone());
    let result = state.threads[index].clone();
    if let Err(error) = save_threads(&state) {
        state.threads[index].worktree_path = None;
        drop(state);
        remove_worktree(&project, &worktree);
        return Err(error);
    }
    if let (Some(api), Some(stop), Some(sender)) = (
        state
            .runtime
            .as_ref()
            .and_then(|runtime| runtime.opencode_api()),
        state.event_stop.clone(),
        state.event_sender.clone(),
    ) {
        spawn_project_stream(&mut state, &api, &stop, &sender, worktree);
    }
    drop(state);
    events::emit(app, events::THREAD_UPDATED, &result);
    Ok(result)
}

pub(crate) async fn local_agent_thread_open(
    app: &AppHandle,
    manager: &AgentManager,
    thread_id: String,
) -> Result<AgentThreadDetail, String> {
    let app = app.clone();
    let state = manager;

    let (thread, index) = {
        let mut state = state.lock();
        let index =
            thread_index(&state, &thread_id).ok_or_else(|| "Chat not found.".to_string())?;
        if ensure_thread_loaded(&mut state, &thread_id) {
            repair_loaded_thread(&mut state, &thread_id);
        }
        state.threads[index].last_visited_at = Some(iso_now());
        save_threads(&state)?;
        (state.threads[index].clone(), index)
    };
    backfill_opencode_subagents(&app, &state.inner.clone(), &thread);
    let mut state = state.lock();
    ensure_thread_loaded(&mut state, &thread_id);
    if index < state.threads.len() && state.threads[index].id == thread_id {
        state.threads[index].last_visited_at = thread.last_visited_at.clone();
    }
    let thread = state
        .threads
        .iter()
        .find(|entry| entry.id == thread_id)
        .cloned()
        .unwrap_or(thread);
    let mut runs: Vec<AgentRun> = state
        .runs
        .values()
        .filter(|run| run.thread_id == thread_id && !run.hidden)
        .cloned()
        .collect();
    runs.sort_by(|a, b| a.started_at.cmp(&b.started_at));
    let items: Vec<AgentItem> = state
        .items
        .get(&thread_id)
        .map(|items| items.iter().filter(|item| !item.hidden).cloned().collect())
        .unwrap_or_default();
    let mut approvals: Vec<AgentApproval> = state
        .approvals
        .values()
        .filter(|approval| approval.thread_id == thread_id)
        .cloned()
        .collect();
    approvals.sort_by(|a, b| {
        a.created_at
            .cmp(&b.created_at)
            .then_with(|| a.id.cmp(&b.id))
    });
    let mut questions: Vec<AgentQuestion> = state
        .questions
        .values()
        .filter(|question| question.thread_id == thread_id)
        .cloned()
        .collect();
    questions.sort_by(|a, b| {
        a.created_at
            .cmp(&b.created_at)
            .then_with(|| a.id.cmp(&b.id))
    });
    let mut subagents: Vec<AgentSubagent> = state
        .subagents
        .values()
        .filter(|subagent| subagent.thread_id == thread_id)
        .cloned()
        .collect();
    subagents.sort_by(|a, b| a.updated_at.cmp(&b.updated_at));
    events::emit(&app, events::THREAD_UPDATED, &thread);
    let (usage, usage_events, usage_summary) = load_thread_usage(&state, &thread_id);
    Ok(AgentThreadDetail {
        thread,
        runs,
        items,
        approvals,
        questions,
        subagents,
        usage,
        usage_summary,
        usage_events,
    })
}

pub async fn agent_thread_open(
    app: AppHandle,
    state: State<'_, AgentManager>,
    thread_id: String,
) -> Result<AgentThreadDetail, String> {
    local_agent_thread_open(&app, &state, thread_id).await
}

pub(crate) fn local_agent_subagent_open(
    manager: &AgentManager,
    subagent_id: String,
) -> Result<AgentSubagentDetail, String> {
    let state = manager;

    let mut state = state.lock();
    let subagent = state
        .subagents
        .get(&subagent_id)
        .cloned()
        .ok_or_else(|| "Subagent not found.".to_string())?;
    if ensure_thread_loaded(&mut state, &subagent.thread_id) {
        repair_loaded_thread(&mut state, &subagent.thread_id);
    }
    let items = state
        .items
        .get(&subagent.thread_id)
        .map(|items| {
            items
                .iter()
                .filter(|item| item.subagent_id.as_deref() == Some(subagent.id.as_str()))
                .cloned()
                .collect()
        })
        .unwrap_or_default();
    Ok(AgentSubagentDetail { subagent, items })
}

pub fn agent_subagent_open(
    state: State<'_, AgentManager>,
    subagent_id: String,
) -> Result<AgentSubagentDetail, String> {
    local_agent_subagent_open(&state, subagent_id)
}

pub(crate) async fn local_agent_thread_rename(
    app: &AppHandle,
    manager: &AgentManager,
    thread_id: String,
    title: String,
) -> Result<(), String> {
    let app = app.clone();
    let state = manager;

    let title = title.trim();
    if title.is_empty() {
        return Err("A chat title is required.".to_string());
    }
    let mut state = state.lock();
    let index = thread_index(&state, &thread_id).ok_or_else(|| "Chat not found.".to_string())?;
    state.threads[index].title = title.chars().take(120).collect();
    state.threads[index].updated_at = iso_now();
    let thread = state.threads[index].clone();
    save_threads(&state)?;
    events::emit(&app, events::THREAD_UPDATED, &thread);
    Ok(())
}

pub async fn agent_thread_rename(
    app: AppHandle,
    state: State<'_, AgentManager>,
    thread_id: String,
    title: String,
) -> Result<(), String> {
    local_agent_thread_rename(&app, &state, thread_id, title).await
}

fn switch_thread_provider(
    state: &mut AgentState,
    thread_id: &str,
    provider_instance_id: &str,
) -> Result<AgentThread, String> {
    let target = state
        .providers
        .iter()
        .find(|provider| provider.id == provider_instance_id)
        .cloned()
        .ok_or_else(|| "Provider instance not found.".to_string())?;
    let index = thread_index(state, thread_id).ok_or_else(|| "Chat not found.".to_string())?;
    if state.threads[index].provider_instance_id == provider_instance_id {
        return Ok(state.threads[index].clone());
    }
    if active_run_id(state, thread_id).is_some() {
        return Err("Stop the running agent before switching providers.".to_string());
    }
    ensure_thread_loaded(state, thread_id);
    let has_items = thread_has_messages(state, thread_id);
    let current = provider_for_thread(state, &state.threads[index]).cloned();
    if let Some(error) = terminal_switch_error(has_items, current.as_ref(), &target) {
        return Err(error);
    }
    let native = state.threads[index].native_session_id.take();
    let visible_items = state
        .items
        .get(thread_id)
        .map(|items| items.iter().filter(|item| !item.hidden).count())
        .unwrap_or(0);
    if native.is_some() || visible_items > 0 {
        let now = iso_now();
        let started_at = state.threads[index]
            .archive_segments
            .last()
            .map(|segment| segment.ended_at.clone())
            .unwrap_or_else(|| state.threads[index].created_at.clone());
        state.threads[index]
            .archive_segments
            .push(AgentArchiveSegment {
                id: new_id("archive"),
                reason: "provider-switch".to_string(),
                native_session_id: native.clone(),
                started_at,
                ended_at: now,
                item_count: visible_items,
            });
    }
    state.threads[index].provider_instance_id = provider_instance_id.to_string();
    state.threads[index].model = None;
    state.threads[index].handoff_pending = true;
    state.threads[index].ui_status = UiStatus::Idle;
    state.threads[index].context_usage = None;
    state.threads[index].updated_at = iso_now();
    if let Some(native) = native {
        state.codex_loaded_threads.remove(&native);
    }
    state.acp_sessions.remove(thread_id);
    let thread = state.threads[index].clone();
    save_threads(state)?;
    Ok(thread)
}

pub(crate) async fn local_agent_thread_set_provider(
    app: &AppHandle,
    manager: &AgentManager,
    thread_id: String,
    provider_instance_id: String,
) -> Result<AgentThread, String> {
    let app = app.clone();
    let state = manager;

    let mut state = state.lock();
    let thread = switch_thread_provider(&mut state, &thread_id, &provider_instance_id)?;
    events::emit(&app, events::THREAD_UPDATED, &thread);
    Ok(thread)
}

pub async fn agent_thread_set_provider(
    app: AppHandle,
    state: State<'_, AgentManager>,
    thread_id: String,
    provider_instance_id: String,
) -> Result<AgentThread, String> {
    local_agent_thread_set_provider(&app, &state, thread_id, provider_instance_id).await
}

pub(crate) async fn local_agent_thread_set_model(
    app: &AppHandle,
    manager: &AgentManager,
    thread_id: String,
    model: Option<AgentModelRef>,
) -> Result<AgentThread, String> {
    let app = app.clone();
    let state = manager;

    let mut state = state.lock();
    let index = thread_index(&state, &thread_id).ok_or_else(|| "Chat not found.".to_string())?;
    state.threads[index].model = model;
    state.threads[index].updated_at = iso_now();
    let thread = state.threads[index].clone();
    save_threads(&state)?;
    events::emit(&app, events::THREAD_UPDATED, &thread);
    Ok(thread)
}

pub async fn agent_thread_set_model(
    app: AppHandle,
    state: State<'_, AgentManager>,
    thread_id: String,
    model: Option<AgentModelRef>,
) -> Result<AgentThread, String> {
    local_agent_thread_set_model(&app, &state, thread_id, model).await
}

pub(crate) async fn local_agent_thread_set_permission_mode(
    app: &AppHandle,
    manager: &AgentManager,
    thread_id: String,
    mode: String,
) -> Result<AgentThread, String> {
    let app = app.clone();
    let state = manager;

    let mode = permissions::validate_mode(&mode)?.to_string();
    let mut state = state.lock();
    let index = thread_index(&state, &thread_id).ok_or_else(|| "Chat not found.".to_string())?;
    state.threads[index].permission_mode = mode;
    state.threads[index].updated_at = iso_now();
    let thread = state.threads[index].clone();
    save_threads(&state)?;
    events::emit(&app, events::THREAD_UPDATED, &thread);
    Ok(thread)
}

pub async fn agent_thread_set_permission_mode(
    app: AppHandle,
    state: State<'_, AgentManager>,
    thread_id: String,
    mode: String,
) -> Result<AgentThread, String> {
    local_agent_thread_set_permission_mode(&app, &state, thread_id, mode).await
}

pub(crate) async fn local_agent_thread_archive(
    app: &AppHandle,
    manager: &AgentManager,
    thread_id: String,
    archived: bool,
) -> Result<(), String> {
    let app = app.clone();
    let state = manager;

    let mut state = state.lock();
    let index = thread_index(&state, &thread_id).ok_or_else(|| "Chat not found.".to_string())?;
    state.threads[index].archived_at = archived.then(iso_now);
    if archived {
        state.threads[index].closed_at = None;
    }
    state.threads[index].updated_at = iso_now();
    let thread = state.threads[index].clone();
    save_threads(&state)?;
    events::emit(&app, events::THREAD_UPDATED, &thread);
    Ok(())
}

pub async fn agent_thread_archive(
    app: AppHandle,
    state: State<'_, AgentManager>,
    thread_id: String,
    archived: bool,
) -> Result<(), String> {
    local_agent_thread_archive(&app, &state, thread_id, archived).await
}

pub(crate) async fn local_agent_thread_close(
    app: &AppHandle,
    manager: &AgentManager,
    thread_id: String,
    closed: bool,
) -> Result<(), String> {
    let app = app.clone();
    let state = manager;

    let mut state = state.lock();
    let index = thread_index(&state, &thread_id).ok_or_else(|| "Chat not found.".to_string())?;
    state.threads[index].closed_at = closed.then(iso_now);
    if closed {
        state.threads[index].archived_at = None;
    }
    state.threads[index].updated_at = iso_now();
    let thread = state.threads[index].clone();
    save_threads(&state)?;
    events::emit(&app, events::THREAD_UPDATED, &thread);
    Ok(())
}

pub async fn agent_thread_close(
    app: AppHandle,
    state: State<'_, AgentManager>,
    thread_id: String,
    closed: bool,
) -> Result<(), String> {
    local_agent_thread_close(&app, &state, thread_id, closed).await
}

pub(crate) async fn local_agent_thread_move(
    app: &AppHandle,
    manager: &AgentManager,
    thread_id: String,
    project_id: String,
    folder_id: Option<String>,
) -> Result<(), String> {
    let app = app.clone();
    let state = manager;

    let mut state = state.lock();
    if !state
        .projects
        .iter()
        .any(|project| project.id == project_id)
    {
        return Err("Project not found.".to_string());
    }
    if let Some(folder_id) = folder_id.as_deref() {
        let folder = state
            .folders
            .iter()
            .find(|folder| folder.id == folder_id)
            .ok_or_else(|| "Folder not found.".to_string())?;
        if folder.project_id != project_id {
            return Err("Folder does not belong to this project.".to_string());
        }
    }
    let index = thread_index(&state, &thread_id).ok_or_else(|| "Chat not found.".to_string())?;
    let old_project_id = state.threads[index].project_id.clone();
    state.threads[index].project_id = project_id.clone();
    state.threads[index].folder_id = folder_id.clone();
    state.threads[index].archived_at = None;
    state.threads[index].closed_at = None;
    state.threads[index].sort_order = next_sort_order(&state, &project_id, folder_id.as_deref());
    state.threads[index].updated_at = iso_now();
    let thread = state.threads[index].clone();
    save_threads(&state)?;
    events::emit(&app, events::THREAD_UPDATED, &thread);
    if old_project_id != project_id {
        events::emit(
            &app,
            events::SIDEBAR_CHANGED,
            json!({ "projectId": old_project_id }),
        );
    }
    events::emit(
        &app,
        events::SIDEBAR_CHANGED,
        json!({ "projectId": project_id }),
    );
    Ok(())
}

pub async fn agent_thread_move(
    app: AppHandle,
    state: State<'_, AgentManager>,
    thread_id: String,
    project_id: String,
    folder_id: Option<String>,
) -> Result<(), String> {
    local_agent_thread_move(&app, &state, thread_id, project_id, folder_id).await
}

pub(crate) async fn local_agent_thread_delete(
    app: &AppHandle,
    manager: &AgentManager,
    thread_id: String,
) -> Result<(), String> {
    let app = app.clone();
    let state = manager;

    let mut state = state.lock();
    let index = thread_index(&state, &thread_id).ok_or_else(|| "Chat not found.".to_string())?;
    if state
        .runs
        .values()
        .any(|run| run.thread_id == thread_id && active_run(run.status))
    {
        return Err("Stop the running agent before deleting this chat.".to_string());
    }
    let working = thread_working_path(&state, &state.threads[index]);
    let project_id = state.threads[index].project_id.clone();
    let project = project_path(&state, &project_id);
    let purged = purge_thread(&mut state, &thread_id);
    let remote_session = match (
        state
            .runtime
            .as_ref()
            .and_then(|runtime| runtime.opencode_api()),
        purged.native_session,
        working,
    ) {
        (Some(api), Some(native), Some(working)) => Some((api, working, native)),
        _ => None,
    };
    if let Some(worktree) = purged.worktree.as_deref() {
        stop_project_stream(&mut state, worktree);
    }
    save_threads(&state)?;
    let _ = state.store.delete_thread_file(&thread_id);
    drop(state);
    if let Some((api, working, native)) = remote_session {
        let _ = opencode::delete_session(&api, &working, &native);
    }
    if let (Some(project), Some(worktree)) = (project, purged.worktree) {
        remove_worktree(&project, &worktree);
    }
    events::emit(
        &app,
        events::THREAD_DELETED,
        json!({ "threadId": thread_id, "projectId": project_id }),
    );
    events::emit(&app, events::NOTICE, json!({ "kind": "threads" }));
    Ok(())
}

pub async fn agent_thread_delete(
    app: AppHandle,
    state: State<'_, AgentManager>,
    thread_id: String,
) -> Result<(), String> {
    local_agent_thread_delete(&app, &state, thread_id).await
}

fn finish_fresh_dispatch(
    app: &AppHandle,
    manager: &AgentManager,
    thread_id: &str,
    result: Result<String, String>,
) -> Result<String, String> {
    let had_pending = manager.lock().fresh_rollback.contains_key(thread_id);
    match result {
        Ok(run_id) => {
            if had_pending {
                let mut state = manager.lock();
                finish_fresh_success(app, &mut state, thread_id);
            }
            Ok(run_id)
        }
        Err(error) => {
            if had_pending {
                let mut state = manager.lock();
                restore_fresh_rollback(app, &mut state, thread_id);
                Err(format!(
                    "Could not start the fresh session; restored the previous session. {error}"
                ))
            } else {
                Err(error)
            }
        }
    }
}

pub(crate) async fn local_agent_thread_send(
    app: &AppHandle,
    manager: &AgentManager,
    thread_id: String,
    text: String,
    model: Option<AgentModelRef>,
    attachments: Option<Vec<AgentAttachment>>,
    context: Option<Vec<AgentContextAttachment>>,
) -> Result<String, String> {
    let app = app.clone();
    let state = manager;

    let attachments = normalize_attachments(attachments.unwrap_or_default())?;
    let context_attachments =
        crate::agent::context::normalize_context_attachments(context.unwrap_or_default())?;
    if text.trim().is_empty() && attachments.is_empty() && context_attachments.is_empty() {
        return Err("A message is required.".to_string());
    }
    if !context_attachments.is_empty() && !state.lock().efficiency.context_attachments {
        return Err("Context attachments are disabled in Settings.".to_string());
    }
    {
        let mut state = state.lock();
        if let Some(index) = thread_index(&state, &thread_id) {
            if let Some(provider) = provider_for_thread(&state, &state.threads[index]) {
                if provider.driver.is_terminal() {
                    return Err(format!(
                        "{} runs in the chat terminal. Type in the terminal instead.",
                        provider.label
                    ));
                }
            }
            ensure_thread_loaded(&mut state, &thread_id);
            if !thread_has_messages(&state, &thread_id) {
                let title: String = if text.trim().is_empty() {
                    "Image".to_string()
                } else {
                    text.trim().chars().take(120).collect()
                };
                state.threads[index].title = title;
                save_threads(&state)?;
                let thread = state.threads[index].clone();
                events::emit(&app, events::THREAD_UPDATED, &thread);
            }
        }
    }
    let driver = {
        let state = state.lock();
        state
            .threads
            .iter()
            .find(|thread| thread.id == thread_id)
            .and_then(|thread| {
                state
                    .providers
                    .iter()
                    .find(|provider| provider.id == thread.provider_instance_id)
            })
            .map(|provider| provider.driver)
            .ok_or_else(|| "Chat not found.".to_string())?
    };
    {
        let locked = state.lock();
        let thread = locked
            .threads
            .iter()
            .find(|thread| thread.id == thread_id)
            .ok_or_else(|| "Chat not found.".to_string())?;
        if !project_trusted(&locked, &thread.project_id) {
            return Err("Grant trust to this project before sending a message.".to_string());
        }
        if active_run_id(&locked, &thread_id).is_some() {
            return Err("This chat already has a running request. Stop it first.".to_string());
        }
        if !locked
            .runtime
            .as_ref()
            .is_some_and(|runtime| runtime.provider_id() == thread.provider_instance_id)
        {
            return Err("Start the provider before sending a message.".to_string());
        }
    }
    if auto_fresh_eligible(&state.lock(), &thread_id) {
        perform_fresh_session(&app, state, &thread_id, "auto").await?;
    }
    if driver == Driver::Codex {
        let result = codex_send(
            &app,
            state,
            thread_id.clone(),
            text,
            model,
            attachments,
            context_attachments,
        );
        return finish_fresh_dispatch(&app, state, &thread_id, result);
    }
    if driver.is_acp() {
        let result = acp_send(
            &app,
            state,
            thread_id.clone(),
            text,
            model,
            attachments,
            context_attachments,
        );
        return finish_fresh_dispatch(&app, state, &thread_id, result);
    }
    let result: Result<String, String> = (|| {
        let (run_id, thread, project, api, seed, html_render_data, efficiency) = {
            let mut state = state.lock();
            let index =
                thread_index(&state, &thread_id).ok_or_else(|| "Chat not found.".to_string())?;
            let thread = state.threads[index].clone();
            let project = thread_working_path(&state, &thread)
                .ok_or_else(|| "Project not found.".to_string())?;
            let api = state
                .runtime
                .as_ref()
                .and_then(|runtime| runtime.opencode_api())
                .ok_or_else(|| "OpenCode is not running. Start it first.".to_string())?;
            if model.is_some() && model != thread.model {
                state.threads[index].model = model.clone();
            }
            let opened = open_run(
                &app,
                &mut state,
                &thread_id,
                &text,
                "local",
                &attachments,
                &context_attachments,
            )?;
            mint_tool_token(&mut state, &thread_id, &opened.run.id);
            let seed = {
                let label = state
                    .providers
                    .iter()
                    .find(|provider| provider.id == thread.provider_instance_id)
                    .map(|provider| provider.label.clone())
                    .unwrap_or_default();
                build_pending_handoff(&state, &thread_id, &project, &label)
            };
            (
                opened.run.id,
                opened.thread,
                project,
                api,
                seed,
                state.html_render_data,
                state.efficiency.clone(),
            )
        };
        if let Err(error) = opencode::health(&api) {
            fail_run(
                &app,
                &state.inner,
                &thread_id,
                &run_id,
                &format!("OpenCode is unavailable: {error}"),
            );
            return Err(error);
        }
        let mut native = thread.native_session_id.clone();
        if native.is_none() {
            match opencode::create_session(&api, &project, &thread.title, thread.model.as_ref()) {
                Ok(session) => {
                    native = Some(session.clone());
                    let mut state = state.lock();
                    if let Some(index) = thread_index(&state, &thread_id) {
                        state.threads[index].native_session_id = Some(session);
                        save_threads(&state)?;
                        let thread = state.threads[index].clone();
                        events::emit(&app, events::THREAD_UPDATED, &thread);
                    }
                }
                Err(error) => {
                    fail_run(&app, &state.inner, &thread_id, &run_id, &error);
                    return Err(error);
                }
            }
        }
        let native = native.unwrap_or_default();
        if sync_opencode_mcp(state, &api, &project, &thread_id).is_err() {
            let mut locked = state.lock();
            append_item(
                &app,
                &mut locked,
                &thread_id,
                mcp_unavailable_item(&run_id, "OpenCode"),
            );
        }
        if let Err(error) = opencode::switch_model(&api, &project, &native, thread.model.as_ref()) {
            fail_run(&app, &state.inner, &thread_id, &run_id, &error);
            return Err(error);
        }
        let contextual_text = crate::agent::context::compose_user_text(&text, &context_attachments);
        let outgoing = with_preferences(
            thread.instructions.as_deref(),
            html_render_data,
            &efficiency,
            handoff::compose(seed.as_ref(), &contextual_text),
        );
        let message_id = match opencode::send_prompt(
            &api,
            &project,
            &native,
            &outgoing,
            thread.model.as_ref(),
            &attachments,
        ) {
            Ok(id) => id,
            Err(error) => {
                fail_run(&app, &state.inner, &thread_id, &run_id, &error);
                return Err(error);
            }
        };
        let mut state = state.lock();
        clear_handoff_pending(&app, &mut state, &thread_id);
        let _ = message_id;
        update_run(
            &app,
            &mut state,
            &thread_id,
            &run_id,
            RunStatus::Running,
            None,
            false,
        );
        save_threads(&state)?;
        Ok(run_id)
    })();
    finish_fresh_dispatch(&app, state, &thread_id, result)
}

pub async fn agent_thread_send(
    app: AppHandle,
    state: State<'_, AgentManager>,
    thread_id: String,
    text: String,
    model: Option<AgentModelRef>,
    attachments: Option<Vec<AgentAttachment>>,
    context: Option<Vec<AgentContextAttachment>>,
) -> Result<String, String> {
    local_agent_thread_send(&app, &state, thread_id, text, model, attachments, context).await
}

pub(crate) async fn local_agent_thread_interrupt(
    app: &AppHandle,
    manager: &AgentManager,
    thread_id: String,
) -> Result<(), String> {
    let app = app.clone();
    let state = manager;

    {
        let manager = state.lock();
        let driver = manager
            .threads
            .iter()
            .find(|thread| thread.id == thread_id)
            .and_then(|thread| {
                manager
                    .providers
                    .iter()
                    .find(|provider| provider.id == thread.provider_instance_id)
            })
            .map(|provider| provider.driver);
        drop(manager);
        if driver == Some(Driver::Codex) {
            return codex_interrupt(&app, state, &thread_id);
        }
        if driver.is_some_and(Driver::is_acp) {
            return acp_interrupt(state, &thread_id);
        }
    }
    let (thread, project, has_run, api) = {
        let state = state.lock();
        let index =
            thread_index(&state, &thread_id).ok_or_else(|| "Chat not found.".to_string())?;
        let thread = state.threads[index].clone();
        let project =
            thread_working_path(&state, &thread).ok_or_else(|| "Project not found.".to_string())?;
        let has_run = active_run_id(&state, &thread_id).is_some();
        let api = state
            .runtime
            .as_ref()
            .and_then(|runtime| runtime.opencode_api())
            .ok_or_else(|| "OpenCode is not running.".to_string())?;
        (thread, project, has_run, api)
    };
    if let Some(native) = thread.native_session_id.as_deref() {
        let _ = opencode::abort(&api, &project, native);
    }
    if has_run {
        end_active_runs(
            &app,
            &mut state.lock(),
            Some(&thread_id),
            RunStatus::Stopped,
            None,
            UiStatus::Idle,
            false,
        );
    }
    Ok(())
}

pub async fn agent_thread_interrupt(
    app: AppHandle,
    state: State<'_, AgentManager>,
    thread_id: String,
) -> Result<(), String> {
    local_agent_thread_interrupt(&app, &state, thread_id).await
}

pub(crate) async fn local_agent_approval_respond(
    app: &AppHandle,
    manager: &AgentManager,
    approval_id: String,
    decision: String,
    feedback: Option<String>,
) -> Result<(), String> {
    let app = app.clone();
    let state = manager;

    let decision_value = permissions::validate_decision(&decision)?;
    let codex_reply = {
        let state = state.lock();
        state
            .runtime
            .as_ref()
            .and_then(|runtime| runtime.codex_client())
            .and_then(|client| {
                state
                    .codex_requests
                    .get(&approval_id)
                    .map(|raw| (client, raw.clone()))
            })
    };
    if let Some((client, raw_id)) = codex_reply {
        let mapped = match decision_value {
            "once" => "accept",
            "always" => "acceptForSession",
            _ => "decline",
        };
        client.reply(&raw_id, json!({ "decision": mapped }))?;
        let mut state = state.lock();
        state.codex_requests.remove(&approval_id);
        resolve_approval(&app, &mut state, &approval_id, decision_value)?;
        return Ok(());
    }
    let acp_reply = {
        let state = state.lock();
        state
            .runtime
            .as_ref()
            .and_then(|runtime| runtime.acp_client())
            .and_then(|client| {
                state
                    .acp_requests
                    .get(&approval_id)
                    .map(|request| (client, request.raw_id.clone(), request.options.clone()))
            })
    };
    if let Some((client, raw_id, options)) = acp_reply {
        let wanted = match decision_value {
            "once" => "allow_once",
            "always" => "allow_always",
            _ => "reject_once",
        };
        let chosen = options
            .iter()
            .find(|option| option.get("kind").and_then(Value::as_str) == Some(wanted))
            .or_else(|| {
                if decision_value == "reject" {
                    options.iter().find(|option| {
                        option
                            .get("kind")
                            .and_then(Value::as_str)
                            .is_some_and(|kind| kind.starts_with("reject"))
                    })
                } else {
                    None
                }
            })
            .and_then(|option| option.get("optionId").and_then(Value::as_str));
        let outcome = match chosen {
            Some(option_id) => json!({
                "outcome": { "outcome": "selected", "optionId": option_id }
            }),
            None => json!({ "outcome": { "outcome": "cancelled" } }),
        };
        client.reply(&raw_id, outcome)?;
        mark_approval_resolved(&app, state, &approval_id, decision_value)?;
        return Ok(());
    }
    let (approval, project, session, api) = {
        let state = state.lock();
        let approval = state
            .approvals
            .get(&approval_id)
            .cloned()
            .ok_or_else(|| "Approval not found.".to_string())?;
        let thread = state
            .threads
            .iter()
            .find(|thread| thread.id == approval.thread_id)
            .ok_or_else(|| "Chat not found.".to_string())?;
        let project =
            thread_working_path(&state, thread).ok_or_else(|| "Project not found.".to_string())?;
        let session = approval
            .provider_session_id
            .clone()
            .or_else(|| thread.native_session_id.clone())
            .ok_or_else(|| "Provider session not found.".to_string())?;
        let api = state
            .runtime
            .as_ref()
            .and_then(|runtime| runtime.opencode_api())
            .ok_or_else(|| "OpenCode is not running.".to_string())?;
        (approval, project, session, api)
    };
    opencode::reply_permission(
        &api,
        &project,
        &session,
        &approval.provider_request_id,
        decision_value,
        feedback.as_deref(),
    )?;
    let mut state = state.lock();
    resolve_approval(&app, &mut state, &approval_id, decision_value)?;
    Ok(())
}

pub async fn agent_approval_respond(
    app: AppHandle,
    state: State<'_, AgentManager>,
    approval_id: String,
    decision: String,
    feedback: Option<String>,
) -> Result<(), String> {
    local_agent_approval_respond(&app, &state, approval_id, decision, feedback).await
}

pub(crate) async fn local_agent_question_respond(
    app: &AppHandle,
    manager: &AgentManager,
    question_id: String,
    answers: Value,
) -> Result<(), String> {
    let app = app.clone();
    let state = manager;

    let (question, codex, acp, api, session, directory) = {
        let state = state.lock();
        let question = state
            .questions
            .get(&question_id)
            .cloned()
            .ok_or_else(|| "Question not found.".to_string())?;
        let normalized = validate_question_answers(&question, &answers)?;
        let codex = state
            .runtime
            .as_ref()
            .and_then(|runtime| runtime.codex_client())
            .zip(state.codex_questions.get(&question_id))
            .map(|(client, raw)| (client, raw.clone()));
        let acp = state
            .runtime
            .as_ref()
            .and_then(|runtime| runtime.acp_client())
            .zip(state.acp_questions.get(&question_id))
            .map(|(client, raw)| (client, raw.clone()));
        let thread = state
            .threads
            .iter()
            .find(|thread| thread.id == question.thread_id)
            .cloned();
        let session = question.source_subagent_id.clone().or_else(|| {
            thread
                .as_ref()
                .and_then(|thread| thread.native_session_id.clone())
        });
        let directory = thread
            .as_ref()
            .and_then(|thread| thread_working_path(&state, thread));
        let api = state
            .runtime
            .as_ref()
            .and_then(|runtime| runtime.opencode_api());
        (normalized, codex, acp, api, session, directory)
    };
    if let Some((client, raw_id)) = codex {
        let mut mapped = serde_json::Map::new();
        let answer_text = |value: &Value| {
            value
                .as_str()
                .map(str::to_string)
                .unwrap_or_else(|| value.to_string())
        };
        if let Value::Object(values) = &question {
            for (key, value) in values {
                let list = match value {
                    Value::Array(values) => values.iter().map(answer_text).collect::<Vec<_>>(),
                    other => vec![answer_text(other)],
                };
                mapped.insert(key.clone(), json!({ "answers": list }));
            }
        }
        client.reply(&raw_id, json!({ "answers": mapped }))?;
        let mut state = state.lock();
        state.codex_questions.remove(&question_id);
        resolve_question(&app, &mut state, &question_id, "answered", Some(question))?;
        return Ok(());
    }
    if let Some((client, stored)) = acp {
        if let Some(raw_id) = acp_custom_question(&stored) {
            client.reply(
                raw_id,
                json!({ "outcome": "accepted", "answers": question }),
            )?;
        } else {
            client.reply(&stored, json!({ "action": "accept", "content": question }))?;
        }
        let mut state = state.lock();
        state.acp_questions.remove(&question_id);
        resolve_question(&app, &mut state, &question_id, "answered", Some(question))?;
        return Ok(());
    }
    {
        let mut state = state.lock();
        let stored = state
            .questions
            .get(&question_id)
            .cloned()
            .ok_or_else(|| "Question not found.".to_string())?;
        let api = match api {
            Some(api) => api,
            None => state
                .runtime
                .as_ref()
                .and_then(|runtime| runtime.opencode_api())
                .ok_or_else(|| "OpenCode is not running.".to_string())?,
        };
        let session = session.ok_or_else(|| "Provider session not found.".to_string())?;
        let answers = if api.v2() {
            opencode_question_answers_v2(&stored, &question)
        } else {
            json!(opencode_question_answers(&stored, &question))
        };
        opencode::reply_question(
            &api,
            directory.as_deref(),
            &session,
            &stored.provider_request_id,
            answers,
        )?;
        resolve_question(&app, &mut state, &question_id, "answered", Some(question))?;
    }
    Ok(())
}

pub async fn agent_question_respond(
    app: AppHandle,
    state: State<'_, AgentManager>,
    question_id: String,
    answers: Value,
) -> Result<(), String> {
    local_agent_question_respond(&app, &state, question_id, answers).await
}

pub(crate) async fn local_agent_question_reject(
    app: &AppHandle,
    manager: &AgentManager,
    question_id: String,
) -> Result<(), String> {
    let app = app.clone();
    let state = manager;

    let (codex, acp, api, session, request_id, directory) = {
        let state = state.lock();
        let question = state
            .questions
            .get(&question_id)
            .cloned()
            .ok_or_else(|| "Question not found.".to_string())?;
        let codex = state
            .runtime
            .as_ref()
            .and_then(|runtime| runtime.codex_client())
            .zip(state.codex_questions.get(&question_id))
            .map(|(client, raw)| (client, raw.clone()));
        let acp = state
            .runtime
            .as_ref()
            .and_then(|runtime| runtime.acp_client())
            .zip(state.acp_questions.get(&question_id))
            .map(|(client, raw)| (client, raw.clone()));
        let thread = state
            .threads
            .iter()
            .find(|thread| thread.id == question.thread_id)
            .cloned();
        let session = question.source_subagent_id.clone().or_else(|| {
            thread
                .as_ref()
                .and_then(|thread| thread.native_session_id.clone())
        });
        let directory = thread
            .as_ref()
            .and_then(|thread| thread_working_path(&state, thread));
        let api = state
            .runtime
            .as_ref()
            .and_then(|runtime| runtime.opencode_api());
        (
            codex,
            acp,
            api,
            session,
            question.provider_request_id,
            directory,
        )
    };
    if let Some((client, raw_id)) = codex {
        client.reply(&raw_id, json!({ "answers": {} }))?;
        let mut state = state.lock();
        state.codex_questions.remove(&question_id);
        resolve_question(&app, &mut state, &question_id, "rejected", None)?;
        return Ok(());
    }
    if let Some((client, stored)) = acp {
        if let Some(raw_id) = acp_custom_question(&stored) {
            client.reply(raw_id, json!({ "outcome": "skip_interview" }))?;
        } else {
            client.reply(&stored, json!({ "action": "decline" }))?;
        }
        let mut state = state.lock();
        state.acp_questions.remove(&question_id);
        resolve_question(&app, &mut state, &question_id, "rejected", None)?;
        return Ok(());
    }
    {
        let mut state = state.lock();
        let api = match api {
            Some(api) => api,
            None => state
                .runtime
                .as_ref()
                .and_then(|runtime| runtime.opencode_api())
                .ok_or_else(|| "OpenCode is not running.".to_string())?,
        };
        let session = session.ok_or_else(|| "Provider session not found.".to_string())?;
        opencode::reject_question(&api, directory.as_deref(), &session, &request_id)?;
        resolve_question(&app, &mut state, &question_id, "rejected", None)?;
    }
    Ok(())
}

pub async fn agent_question_reject(
    app: AppHandle,
    state: State<'_, AgentManager>,
    question_id: String,
) -> Result<(), String> {
    local_agent_question_reject(&app, &state, question_id).await
}

pub(crate) async fn local_agent_reconcile(
    app: &AppHandle,
    manager: &AgentManager,
) -> Result<(), String> {
    let app = app.clone();
    let state = manager;

    let threads = state.lock().threads.clone();
    for thread in threads {
        events::emit(&app, events::THREAD_UPDATED, &thread);
    }
    Ok(())
}

pub async fn agent_reconcile(app: AppHandle, state: State<'_, AgentManager>) -> Result<(), String> {
    local_agent_reconcile(&app, &state).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::agent::manager::test_support::terminal_test_state;

    fn approval(
        id: &str,
        thread_id: &str,
        created_at: &str,
        decision: Option<&str>,
    ) -> AgentApproval {
        AgentApproval {
            id: id.into(),
            thread_id: thread_id.into(),
            run_id: "run-1".into(),
            provider_request_id: format!("request-{id}"),
            title: "Approve".into(),
            detail: String::new(),
            action: None,
            resources: None,
            decision: decision.map(str::to_string),
            subagent_id: None,
            provider_session_id: None,
            source_title: None,
            created_at: created_at.into(),
            resolved_at: decision.map(|_| "later".into()),
        }
    }

    fn question(id: &str, thread_id: &str, created_at: &str, status: &str) -> AgentQuestion {
        AgentQuestion {
            id: id.into(),
            thread_id: thread_id.into(),
            run_id: "run-1".into(),
            provider_request_id: format!("request-{id}"),
            questions: Vec::new(),
            answers: None,
            status: status.into(),
            source_subagent_id: None,
            source_title: None,
            driver: None,
            created_at: created_at.into(),
        }
    }

    fn manager_with_state(state: AgentState) -> AgentManager {
        AgentManager {
            inner: std::sync::Arc::new(std::sync::Mutex::new(state)),
            provider_lock: std::sync::Mutex::new(()),
            model_probes: std::sync::Mutex::new(HashMap::new()),
        }
    }

    #[test]
    fn thread_list_includes_only_pending_prompts_for_each_chat() {
        let (mut state, root) = terminal_test_state("thread-list-prompts");
        let mut other = state.threads[0].clone();
        other.id = "thread-2".into();
        state.threads.push(other);
        state.approvals.insert(
            "approval-late".into(),
            approval("approval-late", "thread-1", "2", None),
        );
        state.approvals.insert(
            "approval-early".into(),
            approval("approval-early", "thread-1", "1", None),
        );
        state.approvals.insert(
            "approval-resolved".into(),
            approval("approval-resolved", "thread-1", "3", Some("once")),
        );
        state.approvals.insert(
            "approval-other".into(),
            approval("approval-other", "thread-2", "1", None),
        );
        state.questions.insert(
            "question-late".into(),
            question("question-late", "thread-1", "2", "pending"),
        );
        state.questions.insert(
            "question-early".into(),
            question("question-early", "thread-1", "1", "pending"),
        );
        state.questions.insert(
            "question-answered".into(),
            question("question-answered", "thread-1", "3", "answered"),
        );
        state.questions.insert(
            "question-rejected".into(),
            question("question-rejected", "thread-1", "4", "rejected"),
        );
        state.questions.insert(
            "question-expired".into(),
            question("question-expired", "thread-1", "5", "expired"),
        );
        state.questions.insert(
            "question-other".into(),
            question("question-other", "thread-2", "1", "pending"),
        );
        let manager = manager_with_state(state);

        let threads = local_agent_thread_list(&manager, None);
        let first = threads
            .iter()
            .find(|thread| thread.id == "thread-1")
            .unwrap();
        assert_eq!(
            first
                .pending_approvals
                .iter()
                .map(|approval| approval.id.as_str())
                .collect::<Vec<_>>(),
            vec!["approval-early", "approval-late"]
        );
        assert_eq!(
            first
                .pending_questions
                .iter()
                .map(|question| question.id.as_str())
                .collect::<Vec<_>>(),
            vec!["question-early", "question-late"]
        );
        let second = threads
            .iter()
            .find(|thread| thread.id == "thread-2")
            .unwrap();
        assert_eq!(
            second
                .pending_approvals
                .iter()
                .map(|approval| approval.id.as_str())
                .collect::<Vec<_>>(),
            vec!["approval-other"]
        );
        assert_eq!(
            second
                .pending_questions
                .iter()
                .map(|question| question.id.as_str())
                .collect::<Vec<_>>(),
            vec!["question-other"]
        );
        assert!(local_agent_thread_list(&manager, Some("missing".into())).is_empty());

        drop(manager);
        let _ = std::fs::remove_dir_all(root);
    }

    #[test]
    fn switching_provider_drops_old_codex_native_session() {
        let (mut state, root) = terminal_test_state("switch-provider");
        state.threads[0].provider_instance_id = "opencode-default".into();
        state.threads[0].native_session_id = Some("native-1".into());
        state.codex_loaded_threads.insert("native-1".into());
        state.codex_loaded_threads.insert("thread-1".into());
        let thread = switch_thread_provider(&mut state, "thread-1", "codex-default").unwrap();
        assert_eq!(thread.provider_instance_id, "codex-default");
        assert!(thread.native_session_id.is_none());
        assert!(!state.codex_loaded_threads.contains("native-1"));
        assert!(state.codex_loaded_threads.contains("thread-1"));
        let _ = std::fs::remove_dir_all(root);
    }
}
