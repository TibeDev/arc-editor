use super::*;
use crate::agent::opencode;

pub(in crate::agent::manager) fn start_opencode_provider(
    app: &AppHandle,
    manager: &AgentManager,
    processes: &ProcessManager,
    provider: &AgentProviderInstance,
) -> Result<ProviderStatus, String> {
    let instance_id = provider.id.clone();
    let binary_path = provider.binary_path.clone();
    let binary = provider_process::resolve_binary("opencode", binary_path.as_deref())?;
    let password = random_hex(32);
    let server = provider_process::spawn(&instance_id, &binary, &password, processes)?;
    let api = opencode::Api::new(server.port, &password, &server.version);
    if let Err(error) = opencode::health(&api) {
        let mut server = server;
        server.stop(processes);
        return Err(format!("OpenCode health check failed: {error}"));
    }
    let port = server.port;
    let stop = Arc::new(AtomicBool::new(false));
    let (sender, receiver) = channel();
    let consumer_stop = stop.clone();
    let inner = manager.inner.clone();
    let consumer_app = app.clone();
    let consumer_thread = thread::spawn(move || {
        consume_events(consumer_app, inner, receiver, consumer_stop, port);
    });
    let mut state = manager.lock();
    if let Some(old_stop) = state.event_stop.replace(stop.clone()) {
        old_stop.store(true, Ordering::Relaxed);
    }
    state.event_sender = Some(sender.clone());
    state.event_streams.clear();
    state.event_project_stops.clear();
    let mut directories: Vec<String> = state
        .projects
        .iter()
        .map(|project| project.path.clone())
        .collect();
    directories.sort();
    directories.dedup();
    let api_for_stream = api.clone();
    for directory in directories {
        spawn_project_stream(&mut state, &api_for_stream, &stop, &sender, directory);
    }
    drop_stale_model_cache(&mut state, &instance_id, &server.version);
    state.server = Some(server);
    state.consumer_thread = Some(consumer_thread);
    let status = provider_status(&state);
    if let Some(server) = state.server.as_ref() {
        eprintln!(
            "[agent] event=provider_started port={} pid={} version={}",
            server.port, server.pid, server.version
        );
    }
    events::emit(app, events::PROVIDER_STATUS, &status);
    Ok(status)
}

pub(in crate::agent::manager) fn stop_event_threads(state: &mut AgentState) {
    if let Some(stop) = state.event_stop.take() {
        stop.store(true, Ordering::Relaxed);
    }
    state.event_sender = None;
    state.event_streams.clear();
    state.event_project_stops.clear();
    state.consumer_thread.take();
}

pub(in crate::agent::manager) fn stop_project_stream(state: &mut AgentState, directory: &str) {
    if let Some(stop) = state.event_project_stops.remove(directory) {
        stop.store(true, Ordering::Relaxed);
    }
}

pub(in crate::agent::manager) fn spawn_project_stream(
    state: &mut AgentState,
    api: &opencode::Api,
    stop: &Arc<AtomicBool>,
    sender: &Sender<StreamMessage>,
    directory: String,
) {
    let api = api.clone();
    let stop = stop.clone();
    let project_stop = Arc::new(AtomicBool::new(false));
    state
        .event_project_stops
        .insert(directory.clone(), project_stop.clone());
    let sender = sender.clone();
    let handle = thread::spawn(move || {
        opencode::event_stream_loop(&api, &stop, &project_stop, sender, Some(&directory));
    });
    state.event_streams.push(handle);
}

pub(in crate::agent::manager) fn backfill_opencode_subagents(
    app: &AppHandle,
    inner: &Arc<Mutex<AgentState>>,
    thread: &AgentThread,
) {
    let Some(root_session) = thread.native_session_id.clone() else {
        return;
    };
    let (api, project) = {
        let state = inner
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        let is_opencode = state
            .providers
            .iter()
            .find(|provider| provider.id == thread.provider_instance_id)
            .map(|provider| provider.driver == "opencode")
            .unwrap_or(false);
        if !is_opencode {
            return;
        }
        let Some(server) = state.server.as_ref() else {
            return;
        };
        let api = opencode::Api::new(server.port, &server.password, &server.version);
        let Some(project) = thread_working_path(&state, thread) else {
            return;
        };
        (api, project)
    };
    let mut visited = HashSet::new();
    let mut queue = vec![(root_session, None::<String>)];
    while let Some((parent_id, parent_subagent_id)) = queue.pop() {
        if !visited.insert(parent_id.clone()) || visited.len() > 200 {
            continue;
        }
        let Ok(children) = opencode::session_children(&api, &project, &parent_id) else {
            continue;
        };
        for child in children {
            let title = child
                .title
                .clone()
                .or_else(|| child.agent.clone())
                .unwrap_or_else(|| "Subagent".to_string());
            let mut state = inner
                .lock()
                .unwrap_or_else(|poisoned| poisoned.into_inner());
            let status = state
                .subagents
                .get(&child.id)
                .map(|entry| entry.status.clone())
                .unwrap_or_else(|| "idle".to_string());
            let subagent = AgentSubagent {
                id: child.id.clone(),
                thread_id: thread.id.clone(),
                parent_subagent_id: parent_subagent_id.clone(),
                title,
                agent: child.agent.clone(),
                status,
                last_activity: None,
                started_at: String::new(),
                updated_at: String::new(),
            };
            upsert_subagent(app, &mut state, subagent);
            queue.push((child.id.clone(), Some(child.id)));
        }
    }
}

pub(in crate::agent::manager) fn consume_events(
    app: AppHandle,
    inner: Arc<Mutex<AgentState>>,
    receiver: std::sync::mpsc::Receiver<StreamMessage>,
    stop: Arc<AtomicBool>,
    port: u16,
) {
    let mut pending: HashMap<String, PendingDelta> = HashMap::new();
    loop {
        match receiver.recv_timeout(Duration::from_millis(32)) {
            Ok(StreamMessage::Event(event)) => {
                let kind = event.get("type").and_then(Value::as_str).unwrap_or("");
                if kind == "message.part.delta" {
                    if let Some((key, (thread_id, subagent_id, item_id, delta))) =
                        delta_parts(&inner, &event)
                    {
                        let entry = pending
                            .entry(key)
                            .or_insert_with(|| (thread_id, subagent_id, item_id, String::new()));
                        entry.3.push_str(&delta);
                        if entry.3.len() >= 8 * 1024 {
                            flush_pending(&app, &inner, &mut pending);
                        }
                    }
                } else {
                    flush_pending(&app, &inner, &mut pending);
                    apply_event(&app, &inner, &event);
                }
            }
            Ok(StreamMessage::Disconnected) => {
                flush_pending(&app, &inner, &mut pending);
                if !stop.load(Ordering::Relaxed) {
                    mark_provider_down(&app, &inner, port);
                }
            }
            Err(RecvTimeoutError::Timeout) => flush_pending(&app, &inner, &mut pending),
            Err(RecvTimeoutError::Disconnected) => {
                flush_pending(&app, &inner, &mut pending);
                return;
            }
        }
    }
}

pub(in crate::agent::manager) fn thread_for_session(
    state: &AgentState,
    session_id: &str,
) -> Option<String> {
    state
        .threads
        .iter()
        .find(|thread| thread.native_session_id.as_deref() == Some(session_id))
        .map(|thread| thread.id.clone())
}

pub(in crate::agent::manager) fn root_thread_for_provider_session(
    state: &AgentState,
    session_id: &str,
) -> Option<String> {
    thread_for_session(state, session_id).or_else(|| {
        state
            .subagents
            .get(session_id)
            .map(|child| child.thread_id.clone())
    })
}

pub(in crate::agent::manager) fn event_session(value: &Value) -> Option<&str> {
    let props = value.get("properties")?;
    props
        .get("sessionID")
        .and_then(Value::as_str)
        .or_else(|| props.get("sessionId").and_then(Value::as_str))
        .or_else(|| props.get("session_id").and_then(Value::as_str))
        .or_else(|| {
            props
                .get("info")
                .and_then(|info| info.get("sessionID"))
                .and_then(Value::as_str)
        })
        .or_else(|| {
            props
                .get("part")
                .and_then(|part| part.get("sessionID"))
                .and_then(Value::as_str)
        })
        .or_else(|| props.get("session").and_then(Value::as_str))
}

pub(in crate::agent::manager) type PendingDelta = (String, Option<String>, String, String);

pub(in crate::agent::manager) fn delta_parts(
    inner: &Arc<Mutex<AgentState>>,
    event: &Value,
) -> Option<(String, PendingDelta)> {
    let props = event.get("properties")?;
    let session = event_session(event)?;
    let delta = props
        .get("delta")
        .and_then(Value::as_str)
        .or_else(|| props.get("text").and_then(Value::as_str))?;
    let item_id = props
        .get("partID")
        .and_then(Value::as_str)
        .or_else(|| props.get("partId").and_then(Value::as_str))?
        .to_string();
    let state = inner
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    let subagent = subagent_for_provider_session(&state, session);
    let thread_id = root_thread_for_provider_session(&state, session)?;
    let subagent_id = subagent.as_ref().map(|entry| entry.id.clone());
    let stored_id = match &subagent_id {
        Some(id) => format!("{id}:{item_id}"),
        None => item_id,
    };
    let key = format!("{session}:{stored_id}");
    Some((key, (thread_id, subagent_id, stored_id, delta.to_string())))
}

pub(in crate::agent::manager) fn flush_pending(
    app: &AppHandle,
    inner: &Arc<Mutex<AgentState>>,
    pending: &mut HashMap<String, PendingDelta>,
) {
    if pending.is_empty() {
        return;
    }
    let entries: Vec<PendingDelta> = pending.drain().map(|(_, entry)| entry).collect();
    let mut state = inner
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    for (thread_id, subagent_id, item_id, delta) in entries {
        ensure_thread_loaded(&mut state, &thread_id);
        let run_id = active_run_id(&state, &thread_id).unwrap_or_default();
        let items = state.items.entry(thread_id.clone()).or_default();
        let index = items
            .iter()
            .position(|item| item.id == item_id)
            .unwrap_or_else(|| {
                items.push(AgentItem {
                    id: item_id.clone(),
                    run_id,
                    kind: "assistant".to_string(),
                    text: Some(String::new()),
                    reasoning: None,
                    name: None,
                    input: None,
                    output: None,
                    status: None,
                    message: None,
                    subagent_id,
                    created_at: iso_now(),
                });
                items.len() - 1
            });
        let text = items[index].text.get_or_insert_with(String::new);
        text.push_str(&delta);
        let item = items[index].clone();
        trim_items(items);
        if state.store.stream_item(&thread_id, &item) {
            events::emit(app, events::ITEM_UPDATED, &item);
        }
    }
}

pub(in crate::agent::manager) fn event_session_info_id(event: &Value) -> Option<&str> {
    let props = event.get("properties")?;
    props
        .get("info")
        .and_then(|info| info.get("id"))
        .and_then(Value::as_str)
}

pub(in crate::agent::manager) fn create_subagent_from_session_event(
    app: &AppHandle,
    state: &mut AgentState,
    event: &Value,
) {
    let Some(props) = event.get("properties") else {
        return;
    };
    let info = props.get("info").unwrap_or(props);
    let Some(id) = info.get("id").and_then(Value::as_str) else {
        return;
    };
    let Some(parent_id) = info
        .get("parentID")
        .or_else(|| info.get("parentId"))
        .and_then(Value::as_str)
    else {
        return;
    };
    let parent = state.subagents.get(parent_id).cloned();
    let Some(thread_id) = parent
        .as_ref()
        .map(|entry| entry.thread_id.clone())
        .or_else(|| thread_for_session(state, parent_id))
    else {
        return;
    };
    let existing = state.subagents.get(id).cloned();
    let agent = info.get("agent").and_then(|agent| {
        agent.as_str().map(str::to_string).or_else(|| {
            agent
                .get("name")
                .and_then(Value::as_str)
                .map(str::to_string)
        })
    });
    let title = info
        .get("title")
        .and_then(Value::as_str)
        .filter(|title| !title.trim().is_empty())
        .map(str::to_string)
        .or_else(|| agent.clone())
        .unwrap_or_else(|| "Subagent".to_string());
    let subagent = AgentSubagent {
        id: id.to_string(),
        thread_id,
        parent_subagent_id: parent.map(|entry| entry.id),
        title,
        agent,
        status: existing
            .as_ref()
            .map(|entry| entry.status.clone())
            .unwrap_or_else(|| "starting".to_string()),
        last_activity: existing
            .as_ref()
            .and_then(|entry| entry.last_activity.clone()),
        started_at: String::new(),
        updated_at: String::new(),
    };
    upsert_subagent(app, state, subagent);
}

pub(in crate::agent::manager) fn apply_subagent_event(
    app: &AppHandle,
    state: &mut AgentState,
    event: &Value,
    subagent: &AgentSubagent,
) {
    let kind = event.get("type").and_then(Value::as_str).unwrap_or("");
    let props = event.get("properties").cloned().unwrap_or(Value::Null);
    let run_id = active_run_id(state, &subagent.thread_id).unwrap_or_default();
    match kind {
        "session.idle" => {
            set_subagent_status(
                app,
                state,
                &subagent.id,
                "completed",
                Some("Done".to_string()),
            );
        }
        "session.execution.succeeded" | "session.execution.interrupted" => {
            set_subagent_status(
                app,
                state,
                &subagent.id,
                "completed",
                Some("Done".to_string()),
            );
        }
        "session.execution.failed" | "session.error" => {
            set_subagent_status(
                app,
                state,
                &subagent.id,
                "failed",
                Some("Failed".to_string()),
            );
        }
        "session.execution.started" => {
            set_subagent_status(
                app,
                state,
                &subagent.id,
                "running",
                Some("Running".to_string()),
            );
        }
        "session.status" => {
            let status = props
                .get("status")
                .and_then(|status| status.get("type"))
                .and_then(Value::as_str)
                .or_else(|| props.get("status").and_then(Value::as_str));
            match status {
                Some("busy" | "running" | "working") => set_subagent_status(
                    app,
                    state,
                    &subagent.id,
                    "running",
                    Some("Running".to_string()),
                ),
                Some("idle") => set_subagent_status(
                    app,
                    state,
                    &subagent.id,
                    "completed",
                    Some("Done".to_string()),
                ),
                _ => {}
            }
        }
        "message.part.updated" => {
            let Some(part) = props.get("part") else {
                return;
            };
            if let Some(item) = part_item(part, &run_id) {
                append_subagent_item(app, state, subagent, item);
            }
        }
        "session.compacted" => {
            append_subagent_item(
                app,
                state,
                subagent,
                AgentItem {
                    id: new_id("info"),
                    run_id,
                    kind: "info".to_string(),
                    text: Some("Session compacted.".to_string()),
                    reasoning: None,
                    name: None,
                    input: None,
                    output: None,
                    status: None,
                    message: None,
                    subagent_id: None,
                    created_at: iso_now(),
                },
            );
        }
        "file.edited" => {
            let path = props
                .get("file")
                .and_then(Value::as_str)
                .or_else(|| props.get("path").and_then(Value::as_str))
                .unwrap_or("file");
            append_subagent_item(
                app,
                state,
                subagent,
                AgentItem {
                    id: new_id("info"),
                    run_id,
                    kind: "info".to_string(),
                    text: Some(format!("Edited {path}")),
                    reasoning: None,
                    name: None,
                    input: None,
                    output: None,
                    status: None,
                    message: None,
                    subagent_id: None,
                    created_at: iso_now(),
                },
            );
        }
        _ => {}
    }
}

pub(in crate::agent::manager) fn apply_event(
    app: &AppHandle,
    inner: &Arc<Mutex<AgentState>>,
    event: &Value,
) {
    let kind = event.get("type").and_then(Value::as_str).unwrap_or("");
    let session = event_session(event).or_else(|| event_session_info_id(event));
    let Some(session) = session else {
        return;
    };
    let mut state = inner
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    if let Some(subagent) = subagent_for_provider_session(&state, session) {
        if matches!(
            kind,
            "session.idle"
                | "session.status"
                | "session.error"
                | "session.execution.started"
                | "session.execution.succeeded"
                | "session.execution.failed"
                | "session.execution.interrupted"
                | "message.updated"
                | "message.part.updated"
                | "session.compacted"
                | "file.edited"
        ) {
            apply_subagent_event(app, &mut state, event, &subagent);
            return;
        }
    }
    if matches!(
        kind,
        "session.created" | "session.updated" | "session.forked"
    ) {
        create_subagent_from_session_event(app, &mut state, event);
        return;
    }
    let Some(thread_id) = root_thread_for_provider_session(&state, session) else {
        return;
    };
    let child = subagent_for_provider_session(&state, session);
    ensure_thread_loaded(&mut state, &thread_id);
    let run_id = active_run_id(&state, &thread_id).unwrap_or_default();
    let props = event.get("properties").cloned().unwrap_or(Value::Null);
    match kind {
        "session.idle" => finish_run(app, &mut state, &thread_id, "completed", None),
        "session.error" => {
            let message = props
                .get("error")
                .map(|error| {
                    error
                        .get("message")
                        .and_then(Value::as_str)
                        .map(str::to_string)
                        .unwrap_or_else(|| error.to_string())
                })
                .unwrap_or_else(|| "The provider reported an error.".to_string());
            finish_run(app, &mut state, &thread_id, "failed", Some(message));
        }
        "session.status" => {
            let status = props
                .get("status")
                .and_then(|status| status.get("type"))
                .and_then(Value::as_str)
                .or_else(|| props.get("status").and_then(Value::as_str));
            match status {
                Some("busy" | "running" | "working") => {
                    set_thread_ui(&mut state, &thread_id, "working");
                }
                Some("idle") if active_run_id(&state, &thread_id).is_none() => {
                    set_thread_ui(&mut state, &thread_id, "idle");
                }
                _ => {}
            }
        }
        "message.updated" => {
            let info = props.get("info").unwrap_or(&props);
            let role = info.get("role").and_then(Value::as_str).unwrap_or("");
            let Some(message_id) = info.get("id").and_then(Value::as_str) else {
                return;
            };
            if role == "user" {
                state.user_message_ids.insert(message_id.to_string());
            }
            if role == "assistant" {
                if let Some(tokens) = info.get("tokens") {
                    if let Some(usage) = opencode_context_usage(tokens) {
                        set_thread_context_usage(app, &mut state, &thread_id, usage);
                    }
                }
            }
        }
        "message.part.updated" => {
            let Some(part) = props.get("part") else {
                return;
            };
            if part
                .get("messageID")
                .and_then(Value::as_str)
                .map(|message_id| {
                    state.user_message_ids.contains(message_id)
                        || state
                            .items
                            .get(&thread_id)
                            .map(|items| {
                                items
                                    .iter()
                                    .any(|item| item.id == message_id && item.kind == "user")
                            })
                            .unwrap_or(false)
                })
                .unwrap_or(false)
            {
                return;
            }
            if let Some(item) = part_item(part, &run_id) {
                upsert_part_item(app, &mut state, &thread_id, item);
            }
        }
        "permission.asked" => {
            let request_id = props
                .get("id")
                .and_then(Value::as_str)
                .unwrap_or_default()
                .to_string();
            let action = props
                .get("permission")
                .and_then(Value::as_str)
                .unwrap_or("permission")
                .to_string();
            let resources: Vec<String> = props
                .get("patterns")
                .and_then(Value::as_array)
                .map(|values| {
                    values
                        .iter()
                        .filter_map(Value::as_str)
                        .map(str::to_string)
                        .collect()
                })
                .unwrap_or_default();
            let detail = if resources.is_empty() {
                props
                    .get("title")
                    .and_then(Value::as_str)
                    .unwrap_or("OpenCode requested approval.")
                    .to_string()
            } else {
                resources.join("\n")
            };
            let mode = state
                .threads
                .iter()
                .find(|thread| thread.id == thread_id)
                .map(|thread| thread.permission_mode.clone())
                .unwrap_or_else(|| PERMISSION_MODE_SUPERVISED.to_string());
            if permissions::should_auto_approve(&mode, &action, &detail) {
                let thread = state
                    .threads
                    .iter()
                    .find(|thread| thread.id == thread_id)
                    .cloned();
                if let Some(thread) = thread {
                    let session = Some(session.to_string());
                    let project = thread_working_path(&state, &thread);
                    let api = state.server.as_ref().map(|server| {
                        opencode::Api::new(server.port, &server.password, &server.version)
                    });
                    if let (Some(session), Some(project), Some(api)) = (session, project, api) {
                        if opencode::reply_permission(
                            &api,
                            &project,
                            &session,
                            &request_id,
                            "once",
                            None,
                        )
                        .is_ok()
                        {
                            set_thread_ui(&mut state, &thread_id, "working");
                            return;
                        }
                    }
                }
            }
            let approval = AgentApproval {
                id: new_id("approval"),
                thread_id: thread_id.clone(),
                run_id: run_id.clone(),
                provider_request_id: request_id,
                title: format!("Approve {action}"),
                detail,
                action: Some(action),
                resources: (!resources.is_empty()).then_some(resources),
                decision: None,
                subagent_id: child.as_ref().map(|entry| entry.id.clone()),
                provider_session_id: Some(session.to_string()),
                source_title: child.as_ref().map(|entry| entry.title.clone()),
                created_at: iso_now(),
                resolved_at: None,
            };
            state
                .approvals
                .insert(approval.id.clone(), approval.clone());
            let _ = state.store.append_record(
                &thread_id,
                &AgentRecord::Approval {
                    approval: approval.clone(),
                },
            );
            set_thread_ui(&mut state, &thread_id, "needs-input");
            let _ = save_threads(&state);
            events::emit(app, events::APPROVAL_REQUESTED, &approval);
        }
        "permission.replied" => {
            let request_id = props
                .get("id")
                .and_then(Value::as_str)
                .or_else(|| props.get("requestID").and_then(Value::as_str))
                .unwrap_or_default();
            let decision = props
                .get("response")
                .and_then(Value::as_str)
                .unwrap_or("once")
                .to_string();
            let approval = state
                .approvals
                .values_mut()
                .find(|approval| approval.provider_request_id == request_id);
            if let Some(approval) = approval {
                approval.decision = Some(decision.clone());
                approval.resolved_at = Some(iso_now());
                let approval = approval.clone();
                let _ = state.store.append_record(
                    &thread_id,
                    &AgentRecord::ApprovalResolved {
                        approval_id: approval.id.clone(),
                        decision,
                    },
                );
                events::emit(app, events::APPROVAL_RESOLVED, &approval);
            }
        }
        "question.asked" => {
            let request_id = props
                .get("id")
                .and_then(Value::as_str)
                .unwrap_or_default()
                .to_string();
            let questions = parse_questions(&props);
            if questions.is_empty() {
                return;
            }
            let question = AgentQuestion {
                id: new_id("question"),
                thread_id: thread_id.clone(),
                run_id: run_id.clone(),
                provider_request_id: request_id,
                questions,
                answers: None,
                status: "pending".to_string(),
                source_subagent_id: child.as_ref().map(|entry| entry.id.clone()),
                source_title: child.as_ref().map(|entry| entry.title.clone()),
                driver: Some("opencode".to_string()),
                created_at: iso_now(),
            };
            state
                .questions
                .insert(question.id.clone(), question.clone());
            let _ = state.store.append_record(
                &thread_id,
                &AgentRecord::Question {
                    question: question.clone(),
                },
            );
            set_thread_ui(&mut state, &thread_id, "needs-input");
            let _ = save_threads(&state);
            events::emit(app, events::QUESTION_REQUESTED, &question);
        }
        "question.replied" | "question.rejected" => {
            let request_id = props
                .get("id")
                .and_then(Value::as_str)
                .or_else(|| props.get("requestID").and_then(Value::as_str))
                .unwrap_or_default();
            let status = if kind == "question.replied" {
                "answered"
            } else {
                "rejected"
            };
            let question = state
                .questions
                .values_mut()
                .find(|question| question.provider_request_id == request_id);
            if let Some(question) = question {
                question.status = status.to_string();
                let question = question.clone();
                let _ = state.store.append_record(
                    &thread_id,
                    &AgentRecord::QuestionResolved {
                        question_id: question.id.clone(),
                        status: status.to_string(),
                    },
                );
                events::emit(app, events::QUESTION_RESOLVED, &question);
            }
        }
        "session.compacted" => {
            let item = AgentItem {
                id: new_id("info"),
                run_id,
                kind: "info".to_string(),
                text: Some("Session compacted.".to_string()),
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
                .push(item.clone());
            let _ = state
                .store
                .append_record(&thread_id, &AgentRecord::Item { item: item.clone() });
            events::emit(app, events::ITEM_UPDATED, &item);
        }
        "file.edited" => {
            let path = props
                .get("file")
                .and_then(Value::as_str)
                .or_else(|| props.get("path").and_then(Value::as_str))
                .unwrap_or("file");
            let item = AgentItem {
                id: new_id("info"),
                run_id,
                kind: "info".to_string(),
                text: Some(format!("Edited {path}")),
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
                .push(item.clone());
            let _ = state
                .store
                .append_record(&thread_id, &AgentRecord::Item { item: item.clone() });
            events::emit(app, events::ITEM_UPDATED, &item);
        }
        _ => {}
    }
}
