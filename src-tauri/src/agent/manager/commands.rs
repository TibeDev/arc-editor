use super::*;

#[tauri::command]
pub fn agent_project_list(state: State<'_, AgentManager>) -> Vec<AgentProject> {
    state.lock().projects.clone()
}

#[tauri::command]
pub fn agent_notification_prefs_set(state: State<'_, AgentManager>, enabled: bool) {
    state.lock().notify_enabled = enabled;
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

#[tauri::command(async)]
pub async fn agent_project_add(
    app: AppHandle,
    state: State<'_, AgentManager>,
    path: String,
) -> Result<AgentProject, String> {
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
            .server
            .as_ref()
            .map(|server| opencode::Api::new(server.port, &server.password, &server.version)),
        state.event_stop.clone(),
        state.event_sender.clone(),
    ) {
        spawn_project_stream(&mut state, &api, &stop, &sender, project.path.clone());
    }
    events::emit(&app, events::NOTICE, json!({ "kind": "projects" }));
    Ok(project)
}

#[tauri::command(async)]
pub async fn agent_project_remove(
    app: AppHandle,
    state: State<'_, AgentManager>,
    project_id: String,
) -> Result<(), String> {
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
        .any(|run| thread_ids.contains(&run.thread_id) && active_run(run.status.as_str()));
    if has_active {
        return Err("Stop the running agent before removing this project.".to_string());
    }
    state.projects.retain(|project| project.id != project_id);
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
    events::emit(&app, events::NOTICE, json!({ "kind": "projects" }));
    Ok(())
}

#[tauri::command(async)]
pub async fn agent_project_set_trust(
    app: AppHandle,
    state: State<'_, AgentManager>,
    project_id: String,
    trusted: bool,
) -> Result<AgentProject, String> {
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

#[tauri::command]
pub fn agent_thread_list(
    state: State<'_, AgentManager>,
    project_id: Option<String>,
) -> Vec<AgentThreadSummary> {
    let mut state = state.lock();
    let thread_ids: Vec<String> = state
        .threads
        .iter()
        .map(|thread| thread.id.clone())
        .collect();
    for thread_id in &thread_ids {
        ensure_thread_loaded(&mut state, thread_id);
    }
    let mut threads: Vec<AgentThreadSummary> = state
        .threads
        .iter()
        .filter(|thread| {
            project_id
                .as_ref()
                .map(|id| thread.project_id == *id)
                .unwrap_or(true)
        })
        .map(|thread| {
            let mut summary = AgentThreadSummary::from(thread);
            summary.has_messages = thread_has_messages(&state, &thread.id);
            summary.subagents = subagent_summaries(&state, &thread.id);
            summary
        })
        .collect();
    threads.sort_by(|a, b| b.updated_at.cmp(&a.updated_at));
    threads
}

#[tauri::command(async)]
pub async fn agent_thread_create(
    app: AppHandle,
    state: State<'_, AgentManager>,
    project_id: String,
    provider_instance_id: String,
    model: Option<AgentModelRef>,
) -> Result<AgentThread, String> {
    let manager = state;
    let mut state = manager.lock();
    if !project_trusted(&state, &project_id) {
        return Err("Grant trust to this project before creating a chat.".to_string());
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
        .filter(|thread| thread.project_id == project_id)
        .any(|thread| !thread_has_messages(&state, &thread.id));
    if has_empty_chat {
        return Err("Send a message in your empty chat before creating a new one.".to_string());
    }
    let now = iso_now();
    let thread_id = new_id("thread");
    let existing_chats = state
        .threads
        .iter()
        .filter(|thread| thread.project_id == project_id && thread.archived_at.is_none())
        .count();
    let project = project_path(&state, &project_id);
    let worktree_root = state.store.root().join("worktrees");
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
        ui_status: "idle".to_string(),
        created_at: now.clone(),
        updated_at: now,
        last_visited_at: None,
        archived_at: None,
        pinned_at: None,
        context_usage: None,
    };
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
        events::emit(&app, events::THREAD_UPDATED, &thread);
        return Ok(thread);
    };
    if existing_chats == 0 {
        events::emit(&app, events::THREAD_UPDATED, &thread);
        return Ok(thread);
    }
    let Some(worktree) = create_worktree(&project, &worktree_root, &thread.id) else {
        events::emit(&app, events::THREAD_UPDATED, &thread);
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
            .server
            .as_ref()
            .map(|server| opencode::Api::new(server.port, &server.password, &server.version)),
        state.event_stop.clone(),
        state.event_sender.clone(),
    ) {
        spawn_project_stream(&mut state, &api, &stop, &sender, worktree);
    }
    drop(state);
    events::emit(&app, events::THREAD_UPDATED, &result);
    Ok(result)
}

#[tauri::command(async)]
pub async fn agent_thread_open(
    app: AppHandle,
    state: State<'_, AgentManager>,
    thread_id: String,
) -> Result<AgentThreadDetail, String> {
    let (thread, index) = {
        let mut state = state.lock();
        let index =
            thread_index(&state, &thread_id).ok_or_else(|| "Chat not found.".to_string())?;
        ensure_thread_loaded(&mut state, &thread_id);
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
        .filter(|run| run.thread_id == thread_id)
        .cloned()
        .collect();
    runs.sort_by(|a, b| a.started_at.cmp(&b.started_at));
    let items = state.items.get(&thread_id).cloned().unwrap_or_default();
    let mut approvals: Vec<AgentApproval> = state
        .approvals
        .values()
        .filter(|approval| approval.thread_id == thread_id)
        .cloned()
        .collect();
    approvals.sort_by(|a, b| a.created_at.cmp(&b.created_at));
    let mut questions: Vec<AgentQuestion> = state
        .questions
        .values()
        .filter(|question| question.thread_id == thread_id)
        .cloned()
        .collect();
    questions.sort_by(|a, b| a.created_at.cmp(&b.created_at));
    let mut subagents: Vec<AgentSubagent> = state
        .subagents
        .values()
        .filter(|subagent| subagent.thread_id == thread_id)
        .cloned()
        .collect();
    subagents.sort_by(|a, b| a.updated_at.cmp(&b.updated_at));
    events::emit(&app, events::THREAD_UPDATED, &thread);
    Ok(AgentThreadDetail {
        thread,
        runs,
        items,
        approvals,
        questions,
        subagents,
    })
}

#[tauri::command]
pub fn agent_subagent_open(
    state: State<'_, AgentManager>,
    subagent_id: String,
) -> Result<AgentSubagentDetail, String> {
    let mut state = state.lock();
    let subagent = state
        .subagents
        .get(&subagent_id)
        .cloned()
        .ok_or_else(|| "Subagent not found.".to_string())?;
    ensure_thread_loaded(&mut state, &subagent.thread_id);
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

#[tauri::command(async)]
pub async fn agent_thread_rename(
    app: AppHandle,
    state: State<'_, AgentManager>,
    thread_id: String,
    title: String,
) -> Result<(), String> {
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

#[tauri::command(async)]
pub async fn agent_thread_set_provider(
    app: AppHandle,
    state: State<'_, AgentManager>,
    thread_id: String,
    provider_instance_id: String,
) -> Result<AgentThread, String> {
    let mut state = state.lock();
    let target = state
        .providers
        .iter()
        .find(|provider| provider.id == provider_instance_id)
        .cloned()
        .ok_or_else(|| "Provider instance not found.".to_string())?;
    let index = thread_index(&state, &thread_id).ok_or_else(|| "Chat not found.".to_string())?;
    if state.threads[index].provider_instance_id == provider_instance_id {
        return Ok(state.threads[index].clone());
    }
    if active_run_id(&state, &thread_id).is_some() {
        return Err("Stop the running agent before switching providers.".to_string());
    }
    ensure_thread_loaded(&mut state, &thread_id);
    let has_items = thread_has_messages(&state, &thread_id);
    let current = provider_for_thread(&state, &state.threads[index]).cloned();
    if let Some(error) = terminal_switch_error(has_items, current.as_ref(), &target) {
        return Err(error);
    }
    state.threads[index].provider_instance_id = provider_instance_id.clone();
    state.threads[index].native_session_id = None;
    state.threads[index].model = None;
    state.threads[index].handoff_pending = true;
    state.threads[index].ui_status = "idle".to_string();
    state.threads[index].context_usage = None;
    state.threads[index].updated_at = iso_now();
    state.codex_loaded_threads.remove(&thread_id);
    state.acp_sessions.remove(&thread_id);
    let thread = state.threads[index].clone();
    save_threads(&state)?;
    events::emit(&app, events::THREAD_UPDATED, &thread);
    Ok(thread)
}

#[tauri::command(async)]
pub async fn agent_thread_set_model(
    app: AppHandle,
    state: State<'_, AgentManager>,
    thread_id: String,
    model: Option<AgentModelRef>,
) -> Result<AgentThread, String> {
    let mut state = state.lock();
    let index = thread_index(&state, &thread_id).ok_or_else(|| "Chat not found.".to_string())?;
    state.threads[index].model = model;
    state.threads[index].updated_at = iso_now();
    let thread = state.threads[index].clone();
    save_threads(&state)?;
    events::emit(&app, events::THREAD_UPDATED, &thread);
    Ok(thread)
}

#[tauri::command(async)]
pub async fn agent_thread_set_permission_mode(
    app: AppHandle,
    state: State<'_, AgentManager>,
    thread_id: String,
    mode: String,
) -> Result<AgentThread, String> {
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

#[tauri::command(async)]
pub async fn agent_thread_archive(
    app: AppHandle,
    state: State<'_, AgentManager>,
    thread_id: String,
    archived: bool,
) -> Result<(), String> {
    let mut state = state.lock();
    let index = thread_index(&state, &thread_id).ok_or_else(|| "Chat not found.".to_string())?;
    state.threads[index].archived_at = archived.then(iso_now);
    state.threads[index].updated_at = iso_now();
    let thread = state.threads[index].clone();
    save_threads(&state)?;
    events::emit(&app, events::THREAD_UPDATED, &thread);
    Ok(())
}

#[tauri::command(async)]
pub async fn agent_thread_delete(
    app: AppHandle,
    state: State<'_, AgentManager>,
    thread_id: String,
) -> Result<(), String> {
    let mut state = state.lock();
    let index = thread_index(&state, &thread_id).ok_or_else(|| "Chat not found.".to_string())?;
    if state
        .runs
        .values()
        .any(|run| run.thread_id == thread_id && active_run(run.status.as_str()))
    {
        return Err("Stop the running agent before deleting this chat.".to_string());
    }
    let working = thread_working_path(&state, &state.threads[index]);
    let project = project_path(&state, &state.threads[index].project_id);
    let purged = purge_thread(&mut state, &thread_id);
    let remote_session = match (state.server.as_ref(), purged.native_session, working) {
        (Some(server), Some(native), Some(working)) => Some((
            opencode::Api::new(server.port, &server.password, &server.version),
            working,
            native,
        )),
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
    events::emit(&app, events::NOTICE, json!({ "kind": "threads" }));
    Ok(())
}

#[tauri::command(async)]
pub async fn agent_thread_send(
    app: AppHandle,
    state: State<'_, AgentManager>,
    thread_id: String,
    text: String,
    model: Option<AgentModelRef>,
) -> Result<String, String> {
    if text.trim().is_empty() {
        return Err("A message is required.".to_string());
    }
    {
        let mut state = state.lock();
        if let Some(index) = thread_index(&state, &thread_id) {
            if let Some(provider) = provider_for_thread(&state, &state.threads[index]) {
                if is_terminal_driver(&provider.driver) {
                    return Err(format!(
                        "{} runs in the chat terminal. Type in the terminal instead.",
                        provider.label
                    ));
                }
            }
            ensure_thread_loaded(&mut state, &thread_id);
            if !thread_has_messages(&state, &thread_id) {
                let title: String = text.trim().chars().take(120).collect();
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
            .map(|provider| provider.driver.clone())
            .ok_or_else(|| "Chat not found.".to_string())?
    };
    if driver == "codex" {
        return codex_send(&app, &state, thread_id, text, model);
    }
    if is_acp_driver(&driver) {
        return acp_send(&app, &state, thread_id, text, model);
    }
    let (run_id, thread, project, api, seed) = {
        let mut state = state.lock();
        let index =
            thread_index(&state, &thread_id).ok_or_else(|| "Chat not found.".to_string())?;
        let thread = state.threads[index].clone();
        if !project_trusted(&state, &thread.project_id) {
            return Err("Grant trust to this project before sending a message.".to_string());
        }
        if active_run_id(&state, &thread_id).is_some() {
            return Err("This chat already has a running request. Stop it first.".to_string());
        }
        let project =
            thread_working_path(&state, &thread).ok_or_else(|| "Project not found.".to_string())?;
        let api = {
            let server = state
                .server
                .as_ref()
                .ok_or_else(|| "OpenCode is not running. Start it first.".to_string())?;
            opencode::Api::new(server.port, &server.password, &server.version)
        };
        if model.is_some() && model != thread.model {
            state.threads[index].model = model.clone();
        }
        let now = iso_now();
        let run = AgentRun {
            id: new_id("run"),
            thread_id: thread_id.clone(),
            status: "starting".to_string(),
            started_at: now.clone(),
            ended_at: None,
            error: None,
        };
        let run_id = run.id.clone();
        state.runs.insert(run.id.clone(), run.clone());
        state.threads[index].ui_status = "working".to_string();
        state.threads[index].updated_at = now;
        ensure_thread_loaded(&mut state, &thread_id);
        if let Err(error) = state
            .store
            .append_record(&thread_id, &AgentRecord::Run { run: run.clone() })
        {
            state.runs.remove(&run_id);
            state.threads[index].ui_status = "error".to_string();
            return Err(error);
        }
        let seed = {
            let label = state
                .providers
                .iter()
                .find(|provider| provider.id == thread.provider_instance_id)
                .map(|provider| provider.label.clone())
                .unwrap_or_default();
            build_pending_handoff(&state, &thread_id, &project, &label)
        };
        save_threads(&state)?;
        let thread = state.threads[index].clone();
        let local_user = AgentItem {
            id: new_id("local"),
            run_id: run_id.clone(),
            kind: "user".to_string(),
            text: Some(text.clone()),
            reasoning: None,
            name: None,
            input: None,
            output: None,
            status: None,
            message: None,
            subagent_id: None,
            created_at: iso_now(),
        };
        state
            .items
            .entry(thread_id.clone())
            .or_default()
            .push(local_user.clone());
        state.store.append_record(
            &thread_id,
            &AgentRecord::Item {
                item: local_user.clone(),
            },
        )?;
        events::emit(&app, events::THREAD_UPDATED, &thread);
        events::emit(&app, events::RUN_UPDATED, &run);
        events::emit(&app, events::ITEM_UPDATED, &local_user);
        (run_id, thread, project, api, seed)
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
    if let Err(error) = opencode::switch_model(&api, &project, &native, thread.model.as_ref()) {
        fail_run(&app, &state.inner, &thread_id, &run_id, &error);
        return Err(error);
    }
    let outgoing = handoff::compose(seed.as_ref(), &text);
    let message_id =
        match opencode::send_prompt(&api, &project, &native, &outgoing, thread.model.as_ref()) {
            Ok(id) => id,
            Err(error) => {
                fail_run(&app, &state.inner, &thread_id, &run_id, &error);
                return Err(error);
            }
        };
    let mut state = state.lock();
    clear_handoff_pending(&app, &mut state, &thread_id);
    if let Some(run) = state.runs.get_mut(&run_id) {
        run.status = "running".to_string();
    }
    let _ = message_id;
    if let Some(run) = state.runs.get(&run_id).cloned() {
        state
            .store
            .append_record(&thread_id, &AgentRecord::Run { run: run.clone() })?;
        events::emit(&app, events::RUN_UPDATED, &run);
    }
    save_threads(&state)?;
    Ok(run_id)
}

#[tauri::command(async)]
pub async fn agent_thread_interrupt(
    app: AppHandle,
    state: State<'_, AgentManager>,
    thread_id: String,
) -> Result<(), String> {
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
            .map(|provider| provider.driver.clone());
        drop(manager);
        if driver.as_deref() == Some("codex") {
            return codex_interrupt(&app, &state, &thread_id);
        }
        if driver.as_deref().is_some_and(is_acp_driver) {
            return acp_interrupt(&state, &thread_id);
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
            .server
            .as_ref()
            .map(|server| opencode::Api::new(server.port, &server.password, &server.version))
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
            "stopped",
            None,
            "idle",
            false,
        );
    }
    Ok(())
}

#[tauri::command(async)]
pub async fn agent_approval_respond(
    app: AppHandle,
    state: State<'_, AgentManager>,
    approval_id: String,
    decision: String,
    feedback: Option<String>,
) -> Result<(), String> {
    let decision_value = permissions::validate_decision(&decision)?;
    let codex_reply = {
        let state = state.lock();
        state.codex.as_ref().and_then(|runtime| {
            state
                .codex_requests
                .get(&approval_id)
                .map(|raw| (runtime.client.clone(), raw.clone()))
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
        if let Some(approval) = state.approvals.get_mut(&approval_id) {
            approval.decision = Some(decision_value.to_string());
            approval.resolved_at = Some(iso_now());
            let approval = approval.clone();
            state.store.append_record(
                &approval.thread_id,
                &AgentRecord::ApprovalResolved {
                    approval_id: approval.id.clone(),
                    decision: decision_value.to_string(),
                },
            )?;
            events::emit(&app, events::APPROVAL_RESOLVED, &approval);
        }
        return Ok(());
    }
    let acp_reply = {
        let state = state.lock();
        state.acp.as_ref().and_then(|runtime| {
            state.acp_requests.get(&approval_id).map(|request| {
                (
                    runtime.client.clone(),
                    request.raw_id.clone(),
                    request.options.clone(),
                )
            })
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
        mark_approval_resolved(&app, &state, &approval_id, decision_value)?;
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
            .server
            .as_ref()
            .map(|server| opencode::Api::new(server.port, &server.password, &server.version))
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
    if let Some(approval) = state.approvals.get_mut(&approval_id) {
        approval.decision = Some(decision_value.to_string());
        approval.resolved_at = Some(iso_now());
        let approval = approval.clone();
        state.store.append_record(
            &approval.thread_id,
            &AgentRecord::ApprovalResolved {
                approval_id: approval.id.clone(),
                decision: decision_value.to_string(),
            },
        )?;
        events::emit(&app, events::APPROVAL_RESOLVED, &approval);
    }
    Ok(())
}

#[tauri::command(async)]
pub async fn agent_question_respond(
    app: AppHandle,
    state: State<'_, AgentManager>,
    question_id: String,
    answers: Value,
) -> Result<(), String> {
    let (question, codex, acp, api, session, directory) = {
        let state = state.lock();
        let question = state
            .questions
            .get(&question_id)
            .cloned()
            .ok_or_else(|| "Question not found.".to_string())?;
        let normalized = validate_question_answers(&question, &answers)?;
        let codex = state
            .codex
            .as_ref()
            .zip(state.codex_questions.get(&question_id))
            .map(|(runtime, raw)| (runtime.client.clone(), raw.clone()));
        let acp = state
            .acp
            .as_ref()
            .zip(state.acp_questions.get(&question_id))
            .map(|(runtime, raw)| (runtime.client.clone(), raw.clone()));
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
            .server
            .as_ref()
            .map(|server| opencode::Api::new(server.port, &server.password, &server.version));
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
            None => {
                let server = state
                    .server
                    .as_ref()
                    .ok_or_else(|| "OpenCode is not running.".to_string())?;
                opencode::Api::new(server.port, &server.password, &server.version)
            }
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

#[tauri::command(async)]
pub async fn agent_question_reject(
    app: AppHandle,
    state: State<'_, AgentManager>,
    question_id: String,
) -> Result<(), String> {
    let (codex, acp, api, session, request_id, directory) = {
        let state = state.lock();
        let question = state
            .questions
            .get(&question_id)
            .cloned()
            .ok_or_else(|| "Question not found.".to_string())?;
        let codex = state
            .codex
            .as_ref()
            .zip(state.codex_questions.get(&question_id))
            .map(|(runtime, raw)| (runtime.client.clone(), raw.clone()));
        let acp = state
            .acp
            .as_ref()
            .zip(state.acp_questions.get(&question_id))
            .map(|(runtime, raw)| (runtime.client.clone(), raw.clone()));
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
            .server
            .as_ref()
            .map(|server| opencode::Api::new(server.port, &server.password, &server.version));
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
            None => {
                let server = state
                    .server
                    .as_ref()
                    .ok_or_else(|| "OpenCode is not running.".to_string())?;
                opencode::Api::new(server.port, &server.password, &server.version)
            }
        };
        let session = session.ok_or_else(|| "Provider session not found.".to_string())?;
        opencode::reject_question(&api, directory.as_deref(), &session, &request_id)?;
        resolve_question(&app, &mut state, &question_id, "rejected", None)?;
    }
    Ok(())
}

/// Re-emits the current thread list after a remote client reconnects or the
/// window regains focus. Never repairs runs: repair is only valid at process
/// start, and doing it here would mark live runs as stopped.
#[tauri::command(async)]
pub async fn agent_reconcile(app: AppHandle, state: State<'_, AgentManager>) -> Result<(), String> {
    let threads = state.lock().threads.clone();
    for thread in threads {
        events::emit(&app, events::THREAD_UPDATED, &thread);
    }
    Ok(())
}
