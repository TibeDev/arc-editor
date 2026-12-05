use super::*;
use crate::agent::acp;

pub(in crate::agent::manager) fn acp_fallback_item_id(
    state: &mut AgentState,
    scope: &str,
    run_id: &str,
    thought: bool,
) -> String {
    let segment = state
        .acp_segments
        .entry(scope.to_string())
        .or_insert_with(|| (run_id.to_string(), new_id("acp-message")));
    if segment.0 != run_id {
        *segment = (run_id.to_string(), new_id("acp-message"));
    }
    if thought {
        format!("{}-thought", segment.1)
    } else {
        segment.1.clone()
    }
}

pub(in crate::agent::manager) fn end_acp_segment(state: &mut AgentState, scope: &str) {
    state.acp_segments.remove(scope);
}

pub(in crate::agent::manager) type AcpLaunch = (
    std::path::PathBuf,
    Vec<String>,
    Vec<(String, String)>,
    String,
);

pub(in crate::agent::manager) fn acp_launch(
    driver: &str,
    label: &str,
    binary_path: Option<&str>,
) -> Result<AcpLaunch, String> {
    let recipe = catalog::recipe(driver)
        .filter(|_| is_acp_driver(driver))
        .ok_or_else(|| format!("{label} is not an ACP provider."))?;
    let finder = crate::executable_finder();
    let detection = detect_provider(recipe, binary_path, &finder);
    let launch = match detection.launch.as_ref() {
        Some(launch) if detection.missing.is_empty() => launch,
        _ => return Err(missing_provider_error(label, binary_path, &detection)),
    };
    Ok((
        catalog::launch_path(launch).to_path_buf(),
        catalog::launch_args(recipe, launch),
        recipe
            .env
            .iter()
            .map(|(key, value)| (key.to_string(), value.to_string()))
            .collect(),
        catalog::launch_display(recipe, launch),
    ))
}

pub(in crate::agent::manager) fn start_acp_provider(
    app: &AppHandle,
    manager: &AgentManager,
    processes: &ProcessManager,
    provider: &AgentProviderInstance,
) -> Result<ProviderStatus, String> {
    let started = Instant::now();
    let (binary, args, env, display) = acp_launch(
        &provider.driver,
        &provider.label,
        provider.binary_path.as_deref(),
    )?;
    provider_process::log_timing("resolve", &provider.driver, started);
    let acp::SpawnedAcp {
        client,
        child,
        stdout,
        managed_id,
        stderr,
        started_at,
    } = acp::spawn(&provider.driver, &binary, &args, &env, processes)?;
    let generation = next_runtime_generation();
    let reader_app = app.clone();
    let inner = manager.inner.clone();
    let reader_client = client.clone();
    thread::spawn(move || {
        acp_reader(reader_app, inner, reader_client, stdout, generation);
    });
    let started = Instant::now();
    let version = match client.initialize() {
        Ok(response) => acp::agent_version(&response),
        Err(error) => {
            client.fail_pending();
            if let Some(managed) = managed_id {
                processes.stop(managed, Duration::from_millis(200));
            }
            let mut child = child;
            let _ = child.kill();
            let _ = child.wait();
            return Err(
                stderr.append_to(format!("{} ACP handshake failed: {error}", provider.label))
            );
        }
    };
    provider_process::log_timing("initialize", &provider.driver, started);
    let mut state = manager.lock();
    state.acp = Some(AcpRuntime {
        generation,
        client,
        child,
        version: version.clone(),
        binary: display.clone(),
        managed_id,
        started_at,
        models: Vec::new(),
    });
    state.active_provider = Some(provider.id.clone());
    drop_stale_model_cache(&mut state, &provider.id, &version);
    state.acp_sessions.clear();
    state.acp_requests.clear();
    state.acp_questions.clear();
    let status = provider_status(&state);
    events::emit(app, events::PROVIDER_STATUS, &status);
    Ok(status)
}

pub(in crate::agent::manager) fn acp_reader(
    app: AppHandle,
    inner: Arc<Mutex<AgentState>>,
    client: AcpClient,
    stdout: std::process::ChildStdout,
    generation: u64,
) {
    for line in BufReader::new(stdout).lines().map_while(Result::ok) {
        let Ok(value) = serde_json::from_str::<Value>(&line) else {
            continue;
        };
        if value.get("method").and_then(Value::as_str).is_some() {
            if value.get("id").is_some() {
                handle_acp_request(&app, &inner, &client, &value);
            } else {
                handle_acp_notification(&app, &inner, &value);
            }
        } else {
            client.dispatch_response(&value);
        }
    }
    client.fail_pending();
    mark_acp_down(&app, &inner, generation);
}

pub(in crate::agent::manager) fn acp_options(schema: &Value) -> Option<Vec<AgentQuestionOption>> {
    let mut options = Vec::new();
    if let Some(values) = schema.get("enum").and_then(Value::as_array) {
        for value in values {
            let label = value
                .as_str()
                .map(str::to_string)
                .unwrap_or_else(|| value.to_string());
            options.push(AgentQuestionOption {
                label,
                description: None,
                value: None,
            });
        }
    }
    for key in ["oneOf", "anyOf"] {
        let Some(entries) = schema.get(key).and_then(Value::as_array) else {
            continue;
        };
        for entry in entries {
            let label = entry
                .get("const")
                .or_else(|| entry.get("value"))
                .and_then(Value::as_str)
                .or_else(|| entry.get("title").and_then(Value::as_str));
            let Some(label) = label else {
                continue;
            };
            options.push(AgentQuestionOption {
                label: label.to_string(),
                description: entry
                    .get("description")
                    .and_then(Value::as_str)
                    .map(str::to_string),
                value: None,
            });
        }
    }
    (!options.is_empty()).then_some(options)
}

pub(in crate::agent::manager) fn acp_custom_question(value: &Value) -> Option<&Value> {
    if value.get("kind").and_then(Value::as_str) == Some("ask_user_question") {
        value.get("id")
    } else {
        None
    }
}

pub(in crate::agent::manager) fn register_acp_question(
    app: &AppHandle,
    state: &mut AgentState,
    thread_id: String,
    child: Option<AgentSubagent>,
    raw_id: Value,
    prompts: Vec<AgentQuestionPrompt>,
    custom: bool,
) {
    let run_id = active_run_id(state, &thread_id).unwrap_or_default();
    let driver = active_driver(state);
    let question = AgentQuestion {
        id: new_id("question"),
        thread_id: thread_id.clone(),
        run_id,
        provider_request_id: raw_id.to_string(),
        questions: prompts,
        answers: None,
        status: "pending".to_string(),
        source_subagent_id: child.as_ref().map(|entry| entry.id.clone()),
        source_title: child.as_ref().map(|entry| entry.title.clone()),
        driver,
        created_at: iso_now(),
    };
    let stored = if custom {
        json!({ "id": raw_id, "kind": "ask_user_question" })
    } else {
        raw_id
    };
    state.acp_questions.insert(question.id.clone(), stored);
    state
        .questions
        .insert(question.id.clone(), question.clone());
    let _ = state.store.append_record(
        &thread_id,
        &AgentRecord::Question {
            question: question.clone(),
        },
    );
    set_thread_ui(state, &thread_id, "needs-input");
    let _ = save_threads(state);
    events::emit(app, events::QUESTION_REQUESTED, &question);
}

pub(in crate::agent::manager) fn handle_acp_custom_question(
    app: &AppHandle,
    inner: &Arc<Mutex<AgentState>>,
    client: &AcpClient,
    raw_id: Value,
    params: &Value,
) {
    let session_id = params
        .get("sessionId")
        .and_then(Value::as_str)
        .unwrap_or_default();
    let prompts = parse_grok_questions(params);
    let mut state = inner
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    let child = state.subagents.get(session_id).cloned();
    let Some(thread_id) = child
        .as_ref()
        .map(|entry| entry.thread_id.clone())
        .or_else(|| acp_thread_for_session(&state, session_id))
    else {
        let _ = client.reply_error(&raw_id, -32600, "Unknown ACP session.");
        return;
    };
    if prompts.is_empty() {
        let _ = client.reply(&raw_id, json!({ "outcome": "skip_interview" }));
        return;
    }
    register_acp_question(app, &mut state, thread_id, child, raw_id, prompts, true);
}

pub(in crate::agent::manager) fn handle_acp_elicitation(
    app: &AppHandle,
    inner: &Arc<Mutex<AgentState>>,
    client: &AcpClient,
    raw_id: Value,
    params: &Value,
) {
    if params.get("mode").and_then(Value::as_str).unwrap_or("form") != "form" {
        let _ = client.reply_error(&raw_id, -32602, "Arc supports form elicitation only.");
        return;
    }
    let session_id = params
        .get("sessionId")
        .and_then(Value::as_str)
        .unwrap_or_default();
    let prompts = parse_acp_elicitation(params);
    let mut state = inner
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    let child = state.subagents.get(session_id).cloned();
    let Some(thread_id) = child
        .as_ref()
        .map(|entry| entry.thread_id.clone())
        .or_else(|| acp_thread_for_session(&state, session_id))
    else {
        let _ = client.reply_error(&raw_id, -32600, "Unknown ACP session.");
        return;
    };
    if prompts.is_empty() {
        let _ = client.reply(
            &raw_id,
            json!({ "action": "decline", "content": Value::Null }),
        );
        return;
    }
    register_acp_question(app, &mut state, thread_id, child, raw_id, prompts, false);
}

pub(in crate::agent::manager) fn handle_acp_request(
    app: &AppHandle,
    inner: &Arc<Mutex<AgentState>>,
    client: &AcpClient,
    value: &Value,
) {
    let method = value.get("method").and_then(Value::as_str).unwrap_or("");
    let Some(raw_id) = value.get("id").cloned() else {
        return;
    };
    let params = value.get("params").cloned().unwrap_or(Value::Null);
    if method == "elicitation/create" {
        handle_acp_elicitation(app, inner, client, raw_id, &params);
        return;
    }
    if method == "_x.ai/ask_user_question" {
        handle_acp_custom_question(app, inner, client, raw_id, &params);
        return;
    }
    if method != "session/request_permission" {
        let _ = client.reply_error(&raw_id, -32601, "Method not supported by Arc.");
        return;
    }
    let session_id = params
        .get("sessionId")
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_string();
    let mut state = inner
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    let child = state.subagents.get(&session_id).cloned();
    let Some(thread_id) = acp_thread_for_session(&state, &session_id) else {
        let _ = client.reply(&raw_id, json!({ "outcome": { "outcome": "cancelled" } }));
        return;
    };
    let tool = params.get("toolCall").cloned().unwrap_or(Value::Null);
    let title = tool
        .get("title")
        .and_then(Value::as_str)
        .filter(|title| !title.is_empty())
        .unwrap_or("Permission required")
        .to_string();
    let detail = tool
        .get("name")
        .and_then(Value::as_str)
        .or_else(|| tool.get("kind").and_then(Value::as_str))
        .unwrap_or("Tool call")
        .to_string();
    let options = params
        .get("options")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();
    let mode = state
        .threads
        .iter()
        .find(|thread| thread.id == thread_id)
        .map(|thread| thread.permission_mode.clone())
        .unwrap_or_else(|| PERMISSION_MODE_SUPERVISED.to_string());
    if permissions::should_auto_approve(&mode, &detail, &title) {
        let chosen = options
            .iter()
            .find(|option| option.get("kind").and_then(Value::as_str) == Some("allow_once"))
            .or_else(|| {
                options.iter().find(|option| {
                    option.get("kind").and_then(Value::as_str) == Some("allow_always")
                })
            })
            .and_then(|option| option.get("optionId").and_then(Value::as_str));
        if let Some(option_id) = chosen {
            let _ = client.reply(
                &raw_id,
                json!({ "outcome": { "outcome": "selected", "optionId": option_id } }),
            );
            set_thread_ui(&mut state, &thread_id, "working");
            return;
        }
    }
    let approval = AgentApproval {
        id: new_id("approval"),
        thread_id: thread_id.clone(),
        run_id: active_run_id(&state, &thread_id).unwrap_or_default(),
        provider_request_id: raw_id.to_string(),
        title,
        detail,
        action: tool.get("name").and_then(Value::as_str).map(str::to_string),
        resources: tool
            .get("locations")
            .and_then(Value::as_array)
            .map(|locations| {
                locations
                    .iter()
                    .filter_map(|location| {
                        location
                            .get("path")
                            .and_then(Value::as_str)
                            .map(str::to_string)
                    })
                    .collect()
            }),
        decision: None,
        subagent_id: child.as_ref().map(|entry| entry.id.clone()),
        provider_session_id: Some(session_id.clone()),
        source_title: child.as_ref().map(|entry| entry.title.clone()),
        created_at: iso_now(),
        resolved_at: None,
    };
    state
        .approvals
        .insert(approval.id.clone(), approval.clone());
    state
        .acp_requests
        .insert(approval.id.clone(), AcpApprovalRequest { raw_id, options });
    let _ = state.store.append_record(
        &thread_id,
        &AgentRecord::Approval {
            approval: approval.clone(),
        },
    );
    if let Some(index) = thread_index(&state, &thread_id) {
        state.threads[index].ui_status = "needs-input".to_string();
        let thread = state.threads[index].clone();
        let _ = save_threads(&state);
        events::emit(app, events::THREAD_UPDATED, &thread);
    }
    events::emit(app, events::APPROVAL_REQUESTED, &approval);
}

pub(in crate::agent::manager) fn acp_thread_for_session(
    state: &AgentState,
    session_id: &str,
) -> Option<String> {
    acp_session_thread(&state.acp_sessions, session_id).or_else(|| {
        state
            .subagents
            .get(session_id)
            .map(|child| child.thread_id.clone())
    })
}

pub(in crate::agent::manager) fn acp_session_thread(
    sessions: &HashMap<String, String>,
    session_id: &str,
) -> Option<String> {
    sessions
        .iter()
        .find_map(|(thread_id, session)| (session == session_id).then(|| thread_id.clone()))
}

pub(in crate::agent::manager) fn apply_acp_subagent_update(
    app: &AppHandle,
    state: &mut AgentState,
    update: &Value,
    kind: &str,
    subagent: &AgentSubagent,
) {
    let run_id = active_run_id(state, &subagent.thread_id).unwrap_or_default();
    match kind {
        "agent_message_chunk" => {
            if let Some(text) = update
                .get("content")
                .filter(|content| content.get("type").and_then(Value::as_str) == Some("text"))
                .and_then(|content| content.get("text"))
                .and_then(Value::as_str)
            {
                let item_id = match update.get("messageId").and_then(Value::as_str) {
                    Some(id) => format!("acp-{id}"),
                    None => acp_fallback_item_id(state, &subagent.id, &run_id, false),
                };
                append_subagent_text(app, state, subagent, &run_id, &item_id, text, false);
                set_subagent_status(
                    app,
                    state,
                    &subagent.id,
                    "running",
                    Some("Writing".to_string()),
                );
            }
        }
        "agent_thought_chunk" => {
            if let Some(text) = update
                .get("content")
                .filter(|content| content.get("type").and_then(Value::as_str) == Some("text"))
                .and_then(|content| content.get("text"))
                .and_then(Value::as_str)
            {
                let item_id = match update.get("messageId").and_then(Value::as_str) {
                    Some(id) => format!("acp-{id}-thought"),
                    None => acp_fallback_item_id(state, &subagent.id, &run_id, true),
                };
                append_subagent_text(app, state, subagent, &run_id, &item_id, text, true);
            }
        }
        "tool_call" => {
            end_acp_segment(state, &subagent.id);
            if let Some(item) = acp_tool_item(update, &run_id) {
                set_subagent_status(
                    app,
                    state,
                    &subagent.id,
                    "running",
                    Some("Running tool".to_string()),
                );
                append_subagent_item(app, state, subagent, item);
            }
        }
        "tool_call_update" => {
            let Some(tool_id) = update.get("toolCallId").and_then(Value::as_str) else {
                return;
            };
            let item_id = format!("{}:{tool_id}", subagent.id);
            let existing = state
                .items
                .get(&subagent.thread_id)
                .and_then(|items| items.iter().find(|item| item.id == item_id))
                .cloned();
            let mut item = existing.unwrap_or_else(|| AgentItem {
                id: tool_id.to_string(),
                run_id: run_id.clone(),
                kind: "tool".to_string(),
                text: None,
                reasoning: None,
                name: Some("tool".to_string()),
                input: None,
                output: None,
                status: Some("running".to_string()),
                message: None,
                subagent_id: None,
                created_at: iso_now(),
            });
            if let Some(title) = update.get("title").and_then(Value::as_str) {
                item.name = Some(title.to_string());
            } else if let Some(name) = update.get("name").and_then(Value::as_str) {
                item.name = Some(name.to_string());
            }
            if let Some(status) = update.get("status").and_then(Value::as_str) {
                item.status = Some(acp_tool_status(status).to_string());
            }
            if let Some(raw_input) = update.get("rawInput").filter(|value| !value.is_null()) {
                item.input = Some(raw_input.clone());
            }
            if let Some(raw_output) = update.get("rawOutput").filter(|value| !value.is_null()) {
                item.output = Some(raw_output.clone());
            }
            if let Some(text) = update.get("content").and_then(acp_content_text) {
                item.output = Some(Value::String(text));
            }
            let status = item.status.clone().unwrap_or_else(|| "running".to_string());
            append_subagent_item(app, state, subagent, item);
            if status == "running" {
                set_subagent_status(
                    app,
                    state,
                    &subagent.id,
                    "running",
                    Some("Running tool".to_string()),
                );
            }
        }
        "plan" => {
            let text = update
                .get("entries")
                .and_then(Value::as_array)
                .map(|entries| {
                    entries
                        .iter()
                        .filter_map(|entry| {
                            entry.get("content").and_then(Value::as_str).map(|content| {
                                let status = entry
                                    .get("status")
                                    .and_then(Value::as_str)
                                    .unwrap_or("pending");
                                format!("[{status}] {content}")
                            })
                        })
                        .collect::<Vec<_>>()
                        .join("\n")
                })
                .unwrap_or_default();
            if !text.is_empty() {
                append_subagent_item(
                    app,
                    state,
                    subagent,
                    AgentItem {
                        id: format!("acp-{run_id}-plan"),
                        run_id,
                        kind: "info".to_string(),
                        text: Some(text),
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
        }
        _ => {}
    }
}

pub(in crate::agent::manager) fn handle_acp_notification(
    app: &AppHandle,
    inner: &Arc<Mutex<AgentState>>,
    value: &Value,
) {
    let method = value.get("method").and_then(Value::as_str).unwrap_or("");
    if method != "session/update" {
        return;
    }
    let params = value.get("params").cloned().unwrap_or(Value::Null);
    let Some(session_id) = params.get("sessionId").and_then(Value::as_str) else {
        return;
    };
    let Some(update) = params.get("update") else {
        return;
    };
    let kind = update
        .get("sessionUpdate")
        .and_then(Value::as_str)
        .unwrap_or("");
    let mut state = inner
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    if kind == "subagent_update" {
        let Some(child_id) = update.get("sessionId").and_then(Value::as_str) else {
            return;
        };
        let parent = state.subagents.get(session_id).cloned();
        let Some(thread_id) = parent
            .as_ref()
            .map(|entry| entry.thread_id.clone())
            .or_else(|| acp_session_thread(&state.acp_sessions, session_id))
        else {
            return;
        };
        let state_value = update.get("state").cloned().unwrap_or(Value::Null);
        let stop_reason = state_value.get("stopReason").and_then(Value::as_str);
        let status = match stop_reason {
            Some("error") => "failed",
            Some("cancelled") => "idle",
            _ => match state_value.get("state").and_then(Value::as_str) {
                Some("running") => "running",
                Some("requires_action") => "waiting",
                Some("idle") => "idle",
                Some("completed") => "completed",
                Some("unknown") => "unknown",
                _ => "starting",
            },
        };
        let agent = update
            .get("agent")
            .and_then(Value::as_str)
            .map(str::to_string)
            .or_else(|| {
                update
                    .get("capabilities")
                    .and_then(|capabilities| capabilities.get("agent"))
                    .and_then(Value::as_str)
                    .map(str::to_string)
            });
        let title = update
            .get("title")
            .and_then(Value::as_str)
            .filter(|title| !title.trim().is_empty())
            .map(str::to_string)
            .or_else(|| agent.clone())
            .unwrap_or_else(|| "Subagent".to_string());
        let subagent = AgentSubagent {
            id: child_id.to_string(),
            thread_id,
            parent_subagent_id: parent.map(|entry| entry.id),
            title,
            agent,
            status: status.to_string(),
            last_activity: update
                .get("description")
                .and_then(Value::as_str)
                .map(str::to_string)
                .or_else(|| {
                    state_value
                        .get("message")
                        .and_then(Value::as_str)
                        .map(str::to_string)
                }),
            started_at: String::new(),
            updated_at: String::new(),
        };
        upsert_subagent(app, &mut state, subagent);
        return;
    }
    if let Some(subagent) = state.subagents.get(session_id).cloned() {
        apply_acp_subagent_update(app, &mut state, update, kind, &subagent);
        return;
    }
    let Some(thread_id) = acp_thread_for_session(&state, session_id) else {
        return;
    };
    let run_id = active_run_id(&state, &thread_id).unwrap_or_default();
    match kind {
        "usage_update" => {
            if let Some(usage) = acp_context_usage(update) {
                set_thread_context_usage(app, &mut state, &thread_id, usage);
            }
        }
        "agent_message_chunk" => {
            if let Some(text) = update
                .get("content")
                .filter(|content| content.get("type").and_then(Value::as_str) == Some("text"))
                .and_then(|content| content.get("text"))
                .and_then(Value::as_str)
            {
                let item_id = match update.get("messageId").and_then(Value::as_str) {
                    Some(id) => format!("acp-{id}"),
                    None => acp_fallback_item_id(&mut state, &thread_id, &run_id, false),
                };
                append_codex_text(app, &mut state, &thread_id, &run_id, &item_id, text, false);
            }
        }
        "agent_thought_chunk" => {
            if let Some(text) = update
                .get("content")
                .filter(|content| content.get("type").and_then(Value::as_str) == Some("text"))
                .and_then(|content| content.get("text"))
                .and_then(Value::as_str)
            {
                let item_id = match update.get("messageId").and_then(Value::as_str) {
                    Some(id) => format!("acp-{id}-thought"),
                    None => acp_fallback_item_id(&mut state, &thread_id, &run_id, true),
                };
                append_codex_text(app, &mut state, &thread_id, &run_id, &item_id, text, true);
            }
        }
        "tool_call" => {
            end_acp_segment(&mut state, &thread_id);
            if let Some(item) = acp_tool_item(update, &run_id) {
                upsert_part_item(app, &mut state, &thread_id, item);
            }
        }
        "tool_call_update" => {
            let Some(tool_id) = update.get("toolCallId").and_then(Value::as_str) else {
                return;
            };
            let item_id = tool_id.to_string();
            let existing = state
                .items
                .get(&thread_id)
                .and_then(|items| items.iter().find(|item| item.id == item_id))
                .cloned();
            let mut item = existing.unwrap_or_else(|| AgentItem {
                id: item_id.clone(),
                run_id: run_id.clone(),
                kind: "tool".to_string(),
                text: None,
                reasoning: None,
                name: Some("tool".to_string()),
                input: None,
                output: None,
                status: Some("running".to_string()),
                message: None,
                subagent_id: None,
                created_at: iso_now(),
            });
            if let Some(title) = update.get("title").and_then(Value::as_str) {
                item.name = Some(title.to_string());
            } else if let Some(name) = update.get("name").and_then(Value::as_str) {
                item.name = Some(name.to_string());
            }
            if let Some(status) = update.get("status").and_then(Value::as_str) {
                item.status = Some(acp_tool_status(status).to_string());
            }
            if let Some(raw_input) = update.get("rawInput").filter(|value| !value.is_null()) {
                item.input = Some(raw_input.clone());
            }
            if let Some(raw_output) = update.get("rawOutput").filter(|value| !value.is_null()) {
                item.output = Some(raw_output.clone());
            }
            if let Some(text) = update.get("content").and_then(acp_content_text) {
                item.output = Some(Value::String(text));
            }
            upsert_part_item(app, &mut state, &thread_id, item);
        }
        "plan" => {
            let text = update
                .get("entries")
                .and_then(Value::as_array)
                .map(|entries| {
                    entries
                        .iter()
                        .filter_map(|entry| {
                            entry.get("content").and_then(Value::as_str).map(|content| {
                                let status = entry
                                    .get("status")
                                    .and_then(Value::as_str)
                                    .unwrap_or("pending");
                                format!("[{status}] {content}")
                            })
                        })
                        .collect::<Vec<_>>()
                        .join("\n")
                })
                .unwrap_or_default();
            if !text.is_empty() {
                upsert_part_item(
                    app,
                    &mut state,
                    &thread_id,
                    AgentItem {
                        id: format!("acp-{run_id}-plan"),
                        run_id: run_id.clone(),
                        kind: "info".to_string(),
                        text: Some(text),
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
        }
        _ => {}
    }
}

pub(in crate::agent::manager) fn acp_tool_status(status: &str) -> &'static str {
    match status {
        "pending" | "in_progress" => "running",
        "failed" => "failed",
        _ => "success",
    }
}

pub(in crate::agent::manager) fn acp_content_text(content: &Value) -> Option<String> {
    let entries = content.as_array()?;
    let text = entries
        .iter()
        .filter_map(|entry| {
            entry
                .get("content")
                .or_else(|| entry.get("text").map(|_| entry))
                .and_then(|inner| {
                    if inner.get("type").and_then(Value::as_str) == Some("text") {
                        inner.get("text").and_then(Value::as_str)
                    } else {
                        None
                    }
                })
        })
        .collect::<Vec<_>>()
        .join("\n");
    (!text.is_empty()).then_some(text)
}

pub(in crate::agent::manager) fn acp_tool_item(item: &Value, run_id: &str) -> Option<AgentItem> {
    let id = item.get("toolCallId").and_then(Value::as_str)?.to_string();
    let name = item
        .get("title")
        .and_then(Value::as_str)
        .or_else(|| item.get("name").and_then(Value::as_str))
        .unwrap_or("tool")
        .to_string();
    Some(AgentItem {
        id,
        run_id: run_id.to_string(),
        kind: "tool".to_string(),
        text: None,
        reasoning: None,
        name: Some(name),
        input: item
            .get("rawInput")
            .cloned()
            .filter(|value| !value.is_null()),
        output: item
            .get("rawOutput")
            .cloned()
            .filter(|value| !value.is_null()),
        status: Some(
            acp_tool_status(
                item.get("status")
                    .and_then(Value::as_str)
                    .unwrap_or("pending"),
            )
            .to_string(),
        ),
        message: None,
        subagent_id: None,
        created_at: iso_now(),
    })
}

pub(in crate::agent::manager) fn acp_send(
    app: &AppHandle,
    manager: &AgentManager,
    thread_id: String,
    text: String,
    model: Option<AgentModelRef>,
) -> Result<String, String> {
    let (run_id, thread, project, client, session, seed) = {
        let mut state = manager.lock();
        let index =
            thread_index(&state, &thread_id).ok_or_else(|| "Chat not found.".to_string())?;
        let thread = state.threads[index].clone();
        if !project_trusted(&state, &thread.project_id) {
            return Err("Grant trust to this project before sending a message.".to_string());
        }
        if active_run_id(&state, &thread_id).is_some() {
            return Err("This chat already has a running request. Stop it first.".to_string());
        }
        let provider = state
            .providers
            .iter()
            .find(|provider| provider.id == thread.provider_instance_id)
            .cloned()
            .ok_or_else(|| "Provider instance not found.".to_string())?;
        if !is_acp_driver(&provider.driver) {
            return Err("This chat does not use an ACP provider.".to_string());
        }
        if state.active_provider.as_deref() != Some(provider.id.as_str()) {
            return Err(format!(
                "Start the {} provider before sending.",
                provider.label
            ));
        }
        let client = state
            .acp
            .as_ref()
            .map(|runtime| runtime.client.clone())
            .ok_or_else(|| "The ACP provider is not running. Start it first.".to_string())?;
        let project =
            thread_working_path(&state, &thread).ok_or_else(|| "Project not found.".to_string())?;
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
        state.acp_segments.remove(&thread_id);
        state.threads[index].ui_status = "working".to_string();
        state.threads[index].updated_at = now;
        ensure_thread_loaded(&mut state, &thread_id);
        state
            .store
            .append_record(&thread_id, &AgentRecord::Run { run: run.clone() })?;
        let seed = build_pending_handoff(&state, &thread_id, &project, &provider.label);
        let user_item = AgentItem {
            id: new_id("user"),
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
            .push(user_item.clone());
        state.store.append_record(
            &thread_id,
            &AgentRecord::Item {
                item: user_item.clone(),
            },
        )?;
        let thread = state.threads[index].clone();
        save_threads(&state)?;
        events::emit(app, events::THREAD_UPDATED, &thread);
        events::emit(app, events::RUN_UPDATED, &run);
        events::emit(app, events::ITEM_UPDATED, &user_item);
        let session = state.acp_sessions.get(&thread_id).cloned();
        (run_id, thread, project, client, session, seed)
    };
    let session = match session {
        Some(session) => session,
        None => {
            let response =
                match client.request("session/new", json!({ "cwd": project, "mcpServers": [] })) {
                    Ok(response) => response,
                    Err(error) => {
                        fail_run(app, &manager.inner, &thread_id, &run_id, &error);
                        return Err(error);
                    }
                };
            let Some(session) = response
                .get("sessionId")
                .and_then(Value::as_str)
                .map(str::to_string)
            else {
                let error = "The ACP provider did not return a session id.".to_string();
                fail_run(app, &manager.inner, &thread_id, &run_id, &error);
                return Err(error);
            };
            let mut state = manager.lock();
            state
                .acp_sessions
                .insert(thread_id.clone(), session.clone());
            cache_acp_models(&mut state, &thread.provider_instance_id, &response);
            if let Some(index) = thread_index(&state, &thread_id) {
                state.threads[index].native_session_id = Some(session.clone());
                let _ = save_threads(&state);
                let thread = state.threads[index].clone();
                events::emit(app, events::THREAD_UPDATED, &thread);
            }
            session
        }
    };
    if let Some(model) = thread.model.as_ref() {
        if model.model_id != "default" {
            let _ = client.request(
                "session/set_config_option",
                json!({
                    "sessionId": session,
                    "configId": "model",
                    "value": model.model_id,
                }),
            );
        }
    }
    let inner = manager.inner.clone();
    let prompt_app = app.clone();
    let prompt_client = client.clone();
    let prompt_thread = thread_id.clone();
    let prompt_run = run_id.clone();
    let prompt_session = session.clone();
    let outgoing = handoff::compose(seed.as_ref(), &text);
    thread::spawn(move || {
        let result = prompt_client.request_wait(
            "session/prompt",
            json!({
                "sessionId": prompt_session,
                "prompt": [{ "type": "text", "text": outgoing }],
            }),
        );
        match result {
            Ok(response) => {
                let stopped =
                    response.get("stopReason").and_then(Value::as_str) == Some("cancelled");
                let mut state = inner
                    .lock()
                    .unwrap_or_else(|poisoned| poisoned.into_inner());
                clear_handoff_pending(&prompt_app, &mut state, &prompt_thread);
                if stopped {
                    finish_run(&prompt_app, &mut state, &prompt_thread, "stopped", None);
                } else {
                    finish_run(&prompt_app, &mut state, &prompt_thread, "completed", None);
                }
            }
            Err(error) => {
                fail_run(&prompt_app, &inner, &prompt_thread, &prompt_run, &error);
            }
        }
    });
    Ok(run_id)
}

pub(in crate::agent::manager) fn acp_interrupt(
    manager: &AgentManager,
    thread_id: &str,
) -> Result<(), String> {
    let (client, session) = {
        let state = manager.lock();
        let client = state
            .acp
            .as_ref()
            .map(|runtime| runtime.client.clone())
            .ok_or_else(|| "The ACP provider is not running.".to_string())?;
        let session = state
            .acp_sessions
            .get(thread_id)
            .cloned()
            .ok_or_else(|| "The ACP session was not found.".to_string())?;
        (client, session)
    };
    client.notify("session/cancel", json!({ "sessionId": session }))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::agent::manager::test_support::*;

    #[test]
    fn acp_runs_without_message_ids_get_separate_items() {
        let (mut state, root) = terminal_test_state("acp-fallback");
        let first = acp_fallback_item_id(&mut state, "thread-1", "run-1", false);
        push_text_delta(&mut state, "thread-1", "run-1", &first, "one", false);
        let again = acp_fallback_item_id(&mut state, "thread-1", "run-1", false);
        assert_eq!(first, again);
        push_text_delta(&mut state, "thread-1", "run-1", &again, " more", false);
        let second = acp_fallback_item_id(&mut state, "thread-1", "run-2", false);
        assert_ne!(first, second);
        push_text_delta(&mut state, "thread-1", "run-2", &second, "two", false);
        end_acp_segment(&mut state, "thread-1");
        let third = acp_fallback_item_id(&mut state, "thread-1", "run-2", false);
        assert_ne!(second, third);
        assert!(!first.contains("run-"));
        let thought = acp_fallback_item_id(&mut state, "thread-1", "run-2", true);
        assert_eq!(thought, format!("{third}-thought"));
        let items = &state.items["thread-1"];
        let assistants: Vec<_> = items
            .iter()
            .filter(|item| item.kind == "assistant")
            .collect();
        assert_eq!(assistants.len(), 2);
        assert_eq!(assistants[0].text.as_deref(), Some("one more"));
        assert_eq!(assistants[1].text.as_deref(), Some("two"));
        let _ = std::fs::remove_dir_all(root);
    }

    #[test]
    fn maps_acp_session_to_thread() {
        let sessions = HashMap::from([("thread-1".to_string(), "session-1".to_string())]);
        assert_eq!(
            acp_session_thread(&sessions, "session-1"),
            Some("thread-1".to_string())
        );
        assert_eq!(acp_session_thread(&sessions, "missing"), None);
    }
}
