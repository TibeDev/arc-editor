use super::*;
use crate::agent::{codex, jsonrpc};

pub(in crate::agent::manager) fn start_codex_provider(
    app: &AppHandle,
    manager: &AgentManager,
    processes: &ProcessManager,
    provider: &AgentProviderInstance,
) -> Result<ProviderStatus, String> {
    let binary = provider_process::resolve_binary("codex", provider.binary_path.as_deref())?;
    let codex::SpawnedCodex {
        client,
        child,
        stdout,
        version,
        binary,
        pid,
        managed_id,
        stderr,
        started_at,
    } = codex::spawn(&binary, processes)?;
    let generation = next_runtime_generation();
    let reader_client = client.clone();
    let reader_app = app.clone();
    let inner = manager.inner.clone();
    thread::spawn(move || {
        codex_reader(reader_app, inner, reader_client, stdout, generation);
    });
    let started = Instant::now();
    if let Err(error) = client.request(
        "initialize",
        json!({
            "clientInfo": { "name": "arc", "title": "Arc", "version": env!("CARGO_PKG_VERSION") },
            "capabilities": { "experimentalApi": true }
        }),
    ) {
        if let Some(managed) = managed_id {
            processes.stop(managed, Duration::from_millis(200));
        }
        let mut child = child;
        let _ = child.kill();
        let _ = child.wait();
        return Err(stderr.append_to(format!("Codex handshake failed: {error}")));
    }
    provider_process::log_timing("initialize", "codex", started);
    let _ = client.notify("initialized", json!({}));
    let mut state = manager.lock();
    let common = RuntimeCommon {
        provider_id: provider.id.clone(),
        generation,
        version: version.clone(),
        binary: binary.clone(),
        managed_id,
        started_at,
    };
    state.runtime = Some(ProviderRuntime::Codex(CodexRuntime {
        common,
        client,
        child,
    }));
    drop_stale_model_cache(&mut state, &provider.id, &version);
    state.codex_loaded_threads.clear();
    state.codex_turns.clear();
    state.codex_requests.clear();
    state.codex_questions.clear();
    eprintln!("[agent] event=provider_started driver=codex pid={pid} version={version}");
    let status = provider_status(&state);
    events::emit(app, events::PROVIDER_STATUS, &status);
    Ok(status)
}

pub(in crate::agent::manager) fn codex_reader(
    app: AppHandle,
    inner: Arc<Mutex<AgentState>>,
    client: CodexClient,
    stdout: std::process::ChildStdout,
    generation: u64,
) {
    jsonrpc::read_loop(
        client.rpc(),
        stdout,
        |value| handle_codex_request(&app, &inner, &client, value),
        |value| handle_codex_notification(&app, &inner, value),
    );
    mark_codex_down(&app, &inner, generation);
}

pub(in crate::agent::manager) fn codex_thread_id(
    state: &AgentState,
    native: &str,
) -> Option<String> {
    thread_for_session(state, native)
}

pub(in crate::agent::manager) fn handle_codex_request(
    sink: &dyn events::EventSink,
    inner: &Arc<Mutex<AgentState>>,
    client: &CodexClient,
    value: &Value,
) {
    let method = value.get("method").and_then(Value::as_str).unwrap_or("");
    let params = value.get("params").cloned().unwrap_or(Value::Null);
    let raw_id = value.get("id").cloned().unwrap_or(Value::Null);
    let mut state = inner.lock_or_recover();
    let native = params
        .get("threadId")
        .and_then(Value::as_str)
        .unwrap_or_default();
    let child = state.subagents.get(native).cloned();
    let Some(thread_id) = child
        .as_ref()
        .map(|entry| entry.thread_id.clone())
        .or_else(|| codex_thread_id(&state, native))
    else {
        let _ = client.reply(
            &raw_id,
            json!({ "decision": "decline", "error": "Unknown thread." }),
        );
        return;
    };
    let mode = state
        .threads
        .iter()
        .find(|thread| thread.id == thread_id)
        .map(|thread| thread.permission_mode.clone())
        .unwrap_or_else(|| PERMISSION_MODE_SUPERVISED.to_string());
    match method {
        "item/commandExecution/requestApproval" => {
            let command = params
                .get("command")
                .and_then(Value::as_str)
                .unwrap_or("command")
                .to_string();
            let cwd = params.get("cwd").and_then(Value::as_str).unwrap_or("");
            if permissions::should_auto_approve(&mode, "command", &command) {
                let _ = client.reply(&raw_id, json!({ "decision": "accept" }));
                set_thread_ui(&mut state, &thread_id, UiStatus::Working);
                return;
            }
            let detail = if cwd.is_empty() {
                command.clone()
            } else {
                format!("{command}\n\ncwd: {cwd}")
            };
            drop(state);
            reduce(
                sink,
                inner,
                ProviderEvent::CodexApproval {
                    session: native.to_string(),
                    request_id: raw_id.to_string(),
                    raw_id,
                    title: "Approve command".to_string(),
                    detail,
                    action: Some("command".to_string()),
                    resources: Some(vec![command]),
                    provider_session: native.to_string(),
                },
            );
        }
        "item/fileChange/requestApproval" | "applyPatchApproval" => {
            let reason = params
                .get("reason")
                .and_then(Value::as_str)
                .unwrap_or("Codex wants to change files.");
            if permissions::should_auto_approve(&mode, "fileChange", reason) {
                let _ = client.reply(&raw_id, json!({ "decision": "accept" }));
                set_thread_ui(&mut state, &thread_id, UiStatus::Working);
                return;
            }
            drop(state);
            reduce(
                sink,
                inner,
                ProviderEvent::CodexApproval {
                    session: native.to_string(),
                    request_id: raw_id.to_string(),
                    raw_id,
                    title: "Approve file changes".to_string(),
                    detail: reason.to_string(),
                    action: Some("fileChange".to_string()),
                    resources: None,
                    provider_session: native.to_string(),
                },
            );
        }
        "item/tool/requestUserInput" => {
            let questions = params
                .get("questions")
                .and_then(Value::as_array)
                .cloned()
                .unwrap_or_default();
            let prompts: Vec<AgentQuestionPrompt> = questions
                .into_iter()
                .filter_map(|question| {
                    let id = question.get("id").and_then(Value::as_str)?.to_string();
                    let options: Option<Vec<AgentQuestionOption>> = question
                        .get("options")
                        .and_then(Value::as_array)
                        .map(|options| {
                            options
                                .iter()
                                .filter_map(|option| {
                                    let label = option.get("label").and_then(Value::as_str)?;
                                    Some(AgentQuestionOption {
                                        label: label.to_string(),
                                        description: option
                                            .get("description")
                                            .and_then(Value::as_str)
                                            .map(str::to_string),
                                        value: option
                                            .get("value")
                                            .and_then(Value::as_str)
                                            .map(str::to_string),
                                    })
                                })
                                .collect()
                        });
                    let kind = if options.as_ref().is_some_and(|options| !options.is_empty()) {
                        "select"
                    } else {
                        "text"
                    };
                    Some(
                        QuestionDraft {
                            id,
                            header: question
                                .get("header")
                                .and_then(Value::as_str)
                                .unwrap_or("Question")
                                .to_string(),
                            question: question
                                .get("question")
                                .and_then(Value::as_str)
                                .unwrap_or_default()
                                .to_string(),
                            options,
                            multiple: None,
                            kind: Some(kind.to_string()),
                            required: question.get("required").and_then(Value::as_bool),
                            allow_custom: question
                                .get("isOther")
                                .or_else(|| question.get("allowCustom"))
                                .and_then(Value::as_bool),
                            secret: question.get("isSecret").and_then(Value::as_bool),
                            default_value: question.get("default").cloned(),
                            min: question.get("min").and_then(Value::as_f64),
                            max: question.get("max").and_then(Value::as_f64),
                        }
                        .into(),
                    )
                })
                .collect();
            if prompts.is_empty() {
                let _ = client.reply(&raw_id, json!({ "answers": {} }));
                return;
            }
            drop(state);
            reduce(
                sink,
                inner,
                ProviderEvent::CodexQuestion {
                    session: native.to_string(),
                    request_id: raw_id.to_string(),
                    raw_id,
                    prompts,
                },
            );
        }
        _ => {
            let _ = client.reply(
                &raw_id,
                json!({ "error": format!("Arc does not handle {method}.") }),
            );
        }
    }
}

pub(in crate::agent::manager) struct CodexAdapter;

impl CodexAdapter {
    pub(in crate::agent::manager) fn notification(&self, value: &Value) -> Vec<ProviderEvent> {
        let method = value.get("method").and_then(Value::as_str).unwrap_or("");
        let params = value.get("params").cloned().unwrap_or(Value::Null);
        let Some(native) = params
            .get("threadId")
            .and_then(Value::as_str)
            .or_else(|| {
                params
                    .get("thread")
                    .and_then(|thread| thread.get("id"))
                    .and_then(Value::as_str)
            })
            .map(str::to_string)
        else {
            return Vec::new();
        };
        if method == "thread/started" {
            return codex_child_started(&params).into_iter().collect();
        }
        let mut events = Vec::new();
        if method == "item/started" || method == "item/completed" {
            events.extend(codex_item_children(&params, &native));
        }
        let turn_id = params.get("turnId").and_then(Value::as_str).unwrap_or("");
        match method {
            "thread/tokenUsage/updated" => {
                if let Some(token_usage) = params.get("tokenUsage") {
                    #[cfg(all(feature = "agent-bench", debug_assertions))]
                    crate::agent::bench_usage::record_codex_token_usage(
                        &native,
                        turn_id,
                        token_usage,
                    );
                    if let Some((step_id, metrics)) =
                        crate::agent::usage::codex_usage(token_usage, &native, turn_id)
                    {
                        events.push(ProviderEvent::Usage {
                            session: native.clone(),
                            step_id,
                            metrics,
                        });
                    }
                }
            }
            "thread/status/changed" => {
                let status = params
                    .get("status")
                    .and_then(|status| status.get("type"))
                    .and_then(Value::as_str);
                if let Some(status) = status.and_then(|status| match status {
                    "active" => Some(UiStatus::Working),
                    "idle" => Some(UiStatus::Idle),
                    "systemError" => Some(UiStatus::Error),
                    _ => None,
                }) {
                    events.push(ProviderEvent::ThreadStatus {
                        session: native,
                        status,
                    });
                }
            }
            "turn/started" => events.push(ProviderEvent::TurnStarted {
                session: native,
                turn_id: params
                    .get("turn")
                    .and_then(|turn| turn.get("id"))
                    .and_then(Value::as_str)
                    .map(str::to_string),
            }),
            "turn/completed" => {
                let turn = params.get("turn").cloned().unwrap_or(Value::Null);
                let status = match turn
                    .get("status")
                    .and_then(Value::as_str)
                    .unwrap_or("completed")
                {
                    "completed" => "completed",
                    "interrupted" => "stopped",
                    _ => "failed",
                };
                let error = turn
                    .get("error")
                    .and_then(|error| error.get("message"))
                    .and_then(Value::as_str)
                    .map(str::to_string);
                events.push(ProviderEvent::TurnCompleted {
                    session: native,
                    turn_id: turn_id.to_string(),
                    status: status.to_string(),
                    error,
                });
            }
            "item/agentMessage/delta" => {
                if let Some(delta) = params.get("delta").and_then(Value::as_str) {
                    events.push(ProviderEvent::MessageDelta {
                        session: native,
                        item_id: params
                            .get("itemId")
                            .and_then(Value::as_str)
                            .unwrap_or("assistant")
                            .to_string(),
                        delta: delta.to_string(),
                        reasoning: false,
                        activity: None,
                    });
                }
            }
            "item/reasoning/textDelta" | "item/reasoning/summaryTextDelta" => {
                if let Some(delta) = params.get("delta").and_then(Value::as_str) {
                    events.push(ProviderEvent::MessageDelta {
                        session: native,
                        item_id: params
                            .get("itemId")
                            .and_then(Value::as_str)
                            .unwrap_or("reasoning")
                            .to_string(),
                        delta: delta.to_string(),
                        reasoning: true,
                        activity: None,
                    });
                }
            }
            "item/commandExecution/outputDelta" | "item/fileChange/outputDelta" => {
                if let Some(delta) = params.get("delta").and_then(Value::as_str) {
                    events.push(ProviderEvent::OutputDelta {
                        session: native,
                        item_id: params
                            .get("itemId")
                            .and_then(Value::as_str)
                            .unwrap_or("tool")
                            .to_string(),
                        delta: delta.to_string(),
                    });
                }
            }
            "item/started" | "item/completed" => {
                if let Some(item) = params.get("item").and_then(|item| codex_item(item, "")) {
                    events.push(ProviderEvent::Item {
                        session: native,
                        item: Box::new(item),
                    });
                }
            }
            "error" => {
                let message = params
                    .get("error")
                    .and_then(|error| error.get("message"))
                    .and_then(Value::as_str)
                    .unwrap_or("Codex reported an error.")
                    .to_string();
                events.push(ProviderEvent::Failed {
                    session: native,
                    message,
                });
            }
            "serverRequest/resolved" => {
                if let Some(request_id) = params.get("requestId") {
                    events.push(ProviderEvent::ApprovalResolved {
                        request_id: request_id.to_string(),
                        decision: "expired".to_string(),
                    });
                }
            }
            _ => {}
        }
        events
    }
}

fn codex_child_started(params: &Value) -> Option<ProviderEvent> {
    let info = params.get("thread").unwrap_or(params);
    let child_id = info
        .get("id")
        .or_else(|| info.get("threadId"))
        .and_then(Value::as_str)?;
    let parent = info
        .get("parentThreadId")
        .or_else(|| info.get("parentThreadID"))
        .or_else(|| params.get("parentThreadId"))
        .and_then(Value::as_str)?;
    Some(ProviderEvent::ChildUpsert {
        id: child_id.to_string(),
        parent: parent.to_string(),
        title: info
            .get("title")
            .or_else(|| info.get("name"))
            .and_then(Value::as_str)
            .map(str::to_string),
        agent: info
            .get("agentName")
            .or_else(|| info.get("agent"))
            .and_then(Value::as_str)
            .map(str::to_string),
        status: "starting".to_string(),
        activity: Some("Starting".to_string()),
    })
}

pub(in crate::agent::manager) fn codex_item_children(
    params: &Value,
    native: &str,
) -> Vec<ProviderEvent> {
    let Some(item) = params.get("item") else {
        return Vec::new();
    };
    let item_type = item.get("type").and_then(Value::as_str).unwrap_or("");
    let status = item
        .get("status")
        .and_then(Value::as_str)
        .unwrap_or("running");
    let child_status = if status.contains("fail") || status.contains("error") {
        "failed"
    } else if status.contains("complete") || status.contains("done") {
        "completed"
    } else {
        "running"
    };
    match item_type {
        "subAgentActivity" => {
            let Some(child_id) = item
                .get("agentThreadId")
                .or_else(|| item.get("threadId"))
                .and_then(Value::as_str)
            else {
                return Vec::new();
            };
            let kind = item.get("kind").and_then(Value::as_str).unwrap_or("");
            let status = if kind.contains("fail") || kind.contains("error") {
                "failed"
            } else if kind.contains("complete") || kind.contains("done") {
                "completed"
            } else {
                "running"
            };
            let activity = item
                .get("message")
                .or_else(|| item.get("description"))
                .and_then(Value::as_str)
                .map(str::to_string)
                .or_else(|| Some(kind.to_string()).filter(|value| !value.is_empty()));
            vec![ProviderEvent::ChildActivity {
                id: child_id.to_string(),
                parent: native.to_string(),
                title: item
                    .get("title")
                    .and_then(Value::as_str)
                    .map(str::to_string),
                agent: item
                    .get("agentName")
                    .or_else(|| item.get("agent"))
                    .and_then(Value::as_str)
                    .map(str::to_string),
                status: status.to_string(),
                activity,
            }]
        }
        "collabAgentToolCall" => {
            let Some(children) = item.get("receiverThreadIds").and_then(Value::as_array) else {
                return Vec::new();
            };
            let title = item
                .get("title")
                .or_else(|| item.get("name"))
                .and_then(Value::as_str)
                .map(str::to_string);
            let agent = item
                .get("agent")
                .or_else(|| item.get("tool"))
                .and_then(Value::as_str)
                .map(str::to_string);
            children
                .iter()
                .filter_map(|child| child.as_str())
                .map(|child_id| ProviderEvent::ChildActivity {
                    id: child_id.to_string(),
                    parent: native.to_string(),
                    title: title.clone(),
                    agent: agent.clone(),
                    status: child_status.to_string(),
                    activity: Some("Delegating".to_string()),
                })
                .collect()
        }
        _ => Vec::new(),
    }
}

pub(in crate::agent::manager) fn handle_codex_notification(
    sink: &dyn events::EventSink,
    inner: &Arc<Mutex<AgentState>>,
    value: &Value,
) {
    let events = CodexAdapter.notification(value);
    if events.is_empty() {
        return;
    }
    {
        let native = value
            .get("params")
            .and_then(|params| {
                params.get("threadId").and_then(Value::as_str).or_else(|| {
                    params
                        .get("thread")
                        .and_then(|thread| thread.get("id"))
                        .and_then(Value::as_str)
                })
            })
            .unwrap_or_default();
        let mut state = inner.lock_or_recover();
        let thread_id = state
            .subagents
            .get(native)
            .map(|child| child.thread_id.clone())
            .or_else(|| thread_for_session(&state, native));
        if let Some(thread_id) = thread_id {
            ensure_thread_loaded(&mut state, &thread_id);
        }
    }
    for event in events {
        reduce(sink, inner, event);
    }
}

pub(in crate::agent::manager) fn append_codex_output(
    sink: &dyn events::EventSink,
    state: &mut AgentState,
    thread_id: &str,
    item_id: &str,
    delta: &str,
) {
    let items = state.items.entry(thread_id.to_string()).or_default();
    let Some(item) = items.iter_mut().find(|item| item.id == item_id) else {
        return;
    };
    let mut output = item
        .output
        .as_ref()
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_string();
    output.push_str(delta);
    item.output = Some(Value::String(output));
    let stored = item.clone();
    trim_items(items);
    if state.store.stream_item(thread_id, &stored) {
        events::emit_item(sink, thread_id, &stored);
    }
}

pub(in crate::agent::manager) fn codex_item(item: &Value, run_id: &str) -> Option<AgentItem> {
    let id = item.get("id").and_then(Value::as_str)?.to_string();
    let kind = item.get("type").and_then(Value::as_str).unwrap_or("");
    let status = match item
        .get("status")
        .and_then(Value::as_str)
        .unwrap_or("completed")
    {
        "inProgress" | "running" => "running",
        "failed" => "failed",
        _ => "success",
    };
    match kind {
        "userMessage" => None,
        "agentMessage" => Some(AgentItem {
            id,
            run_id: run_id.to_string(),
            kind: "assistant".to_string(),
            text: item.get("text").and_then(Value::as_str).map(str::to_string),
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
        }),
        "reasoning" => Some(AgentItem {
            id,
            run_id: run_id.to_string(),
            kind: "assistant".to_string(),
            text: None,
            reasoning: item.get("text").and_then(Value::as_str).map(str::to_string),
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
        }),
        "commandExecution" => Some(AgentItem {
            id,
            run_id: run_id.to_string(),
            kind: "tool".to_string(),
            text: None,
            reasoning: None,
            name: Some("command".to_string()),
            input: Some(json!({
                "command": item.get("command").cloned().unwrap_or(Value::Null),
                "cwd": item.get("cwd").cloned().unwrap_or(Value::Null),
            })),
            output: item
                .get("aggregatedOutput")
                .cloned()
                .filter(|value| !value.is_null()),
            status: Some(status.to_string()),
            message: None,
            subagent_id: None,
            attachments: None,
            context: None,
            hidden: false,
            created_at: iso_now(),
        }),
        "fileChange" => Some(AgentItem {
            id,
            run_id: run_id.to_string(),
            kind: "tool".to_string(),
            text: None,
            reasoning: None,
            name: Some("fileChange".to_string()),
            input: item.get("changes").cloned(),
            output: None,
            status: Some(status.to_string()),
            message: None,
            subagent_id: None,
            attachments: None,
            context: None,
            hidden: false,
            created_at: iso_now(),
        }),
        "mcpToolCall" | "functionCall" | "webSearch" => {
            let server = item
                .get("server")
                .or_else(|| item.get("serverName"))
                .or_else(|| item.get("mcpServer"))
                .and_then(Value::as_str);
            let tool_name = item
                .get("tool")
                .or_else(|| item.get("name"))
                .or_else(|| item.get("function"))
                .and_then(Value::as_str);
            if is_builtin_tool_ref(server, tool_name) {
                return None;
            }
            Some(AgentItem {
                id,
                run_id: run_id.to_string(),
                kind: "tool".to_string(),
                text: None,
                reasoning: None,
                name: Some(kind.to_string()),
                input: item.get("arguments").cloned(),
                output: item.get("result").cloned(),
                status: Some(status.to_string()),
                message: None,
                subagent_id: None,
                attachments: None,
                context: None,
                hidden: false,
                created_at: iso_now(),
            })
        }
        _ => None,
    }
}

#[allow(clippy::too_many_arguments)]
fn request_with_mcp(
    app: &AppHandle,
    manager: &AgentManager,
    client: &CodexClient,
    method: &str,
    body: Value,
    mcp: Option<&Value>,
    thread_id: &str,
    run_id: &str,
) -> Result<Value, String> {
    let Some(config) = mcp else {
        return client.request(method, body);
    };
    let mut with_config = body.clone();
    with_config["config"] = config.clone();
    match client.request(method, with_config) {
        Ok(response) => Ok(response),
        Err(_) => {
            let response = client.request(method, body)?;
            let mut state = manager.lock();
            append_item(
                app,
                &mut state,
                thread_id,
                mcp_unavailable_item(run_id, "Codex"),
            );
            Ok(response)
        }
    }
}

fn codex_thread_loaded(state: &AgentState, native_session_id: Option<&str>) -> bool {
    native_session_id.is_some_and(|native| state.codex_loaded_threads.contains(native))
}

pub(in crate::agent::manager) fn codex_send(
    app: &AppHandle,
    manager: &AgentManager,
    thread_id: String,
    text: String,
    model: Option<AgentModelRef>,
    attachments: Vec<AgentAttachment>,
    context_attachments: Vec<AgentContextAttachment>,
) -> Result<String, String> {
    let (run_id, thread, project, client, native, loaded, seed, mcp, html_render_data, efficiency) = {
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
        if provider.driver != Driver::Codex {
            return Err("This chat does not use Codex.".to_string());
        }
        if !state
            .runtime
            .as_ref()
            .is_some_and(|runtime| runtime.provider_id() == provider.id)
        {
            return Err("Start the Codex provider before sending.".to_string());
        }
        let client = state
            .runtime
            .as_ref()
            .and_then(|runtime| runtime.codex_client())
            .ok_or_else(|| "Codex is not running. Start it first.".to_string())?;
        let project =
            thread_working_path(&state, &thread).ok_or_else(|| "Project not found.".to_string())?;
        if model.is_some() && model != thread.model {
            state.threads[index].model = model.clone();
        }
        let opened = open_run(
            app,
            &mut state,
            &thread_id,
            &text,
            "user",
            &attachments,
            &context_attachments,
        )?;
        mint_tool_token(&mut state, &thread_id, &opened.run.id);
        let seed = build_pending_handoff(&state, &thread_id, &project, &provider.label);
        let native = state.threads[index].native_session_id.clone();
        let loaded = codex_thread_loaded(&state, native.as_deref());
        let servers = servers_for_thread(&state, &thread_id);
        (
            opened.run.id,
            opened.thread,
            project,
            client,
            native,
            loaded,
            seed,
            codex_mcp_config(&servers),
            state.html_render_data,
            state.efficiency.clone(),
        )
    };
    let native = match native {
        Some(native) if loaded => native,
        Some(native) => {
            let resumed = request_with_mcp(
                app,
                manager,
                &client,
                "thread/resume",
                json!({ "threadId": native }),
                mcp.as_ref(),
                &thread_id,
                &run_id,
            );
            if let Err(error) = resumed {
                fail_run(
                    app,
                    &manager.inner,
                    &thread_id,
                    &run_id,
                    &format!("Could not resume Codex thread: {error}"),
                );
                return Err(error);
            }
            let mut state = manager.lock();
            state.codex_loaded_threads.insert(native.clone());
            native
        }
        None => {
            let mut body = json!({
                "cwd": project,
                "approvalPolicy": "on-request",
                "sandbox": "workspace-write",
            });
            if let Some(model) = thread.model.as_ref() {
                body["model"] = json!(model.model_id);
            }
            match request_with_mcp(
                app,
                manager,
                &client,
                "thread/start",
                body,
                mcp.as_ref(),
                &thread_id,
                &run_id,
            ) {
                Ok(response) => {
                    let id = match response
                        .get("thread")
                        .and_then(|thread| thread.get("id"))
                        .and_then(Value::as_str)
                    {
                        Some(id) => id.to_string(),
                        None => {
                            let error = "Codex did not return a thread id.".to_string();
                            fail_run(app, &manager.inner, &thread_id, &run_id, &error);
                            return Err(error);
                        }
                    };
                    let mut state = manager.lock();
                    if let Some(index) = thread_index(&state, &thread_id) {
                        state.threads[index].native_session_id = Some(id.clone());
                        let _ = save_threads(&state);
                        let thread = state.threads[index].clone();
                        events::emit(app, events::THREAD_UPDATED, &thread);
                    }
                    state.codex_loaded_threads.insert(id.clone());
                    id
                }
                Err(error) => {
                    fail_run(app, &manager.inner, &thread_id, &run_id, &error);
                    return Err(error);
                }
            }
        }
    };
    let contextual_text = crate::agent::context::compose_user_text(&text, &context_attachments);
    let outgoing = with_preferences(
        thread.instructions.as_deref(),
        html_render_data,
        &efficiency,
        handoff::compose(seed.as_ref(), &contextual_text),
    );
    let mut input = vec![json!({ "type": "text", "text": outgoing })];
    for attachment in &attachments {
        input.push(json!({ "type": "image", "url": attachment.data_url }));
    }
    let response = match client.request(
        "turn/start",
        json!({
            "threadId": native,
            "input": input,
        }),
    ) {
        Ok(response) => response,
        Err(error) => {
            fail_run(app, &manager.inner, &thread_id, &run_id, &error);
            return Err(error);
        }
    };
    let turn_id = response
        .get("turn")
        .and_then(|turn| turn.get("id"))
        .and_then(Value::as_str)
        .unwrap_or_default()
        .to_string();
    let mut state = manager.lock();
    clear_handoff_pending(app, &mut state, &thread_id);
    if !turn_id.is_empty() {
        state
            .codex_turns
            .insert(turn_id.clone(), (thread_id.clone(), run_id.clone()));
    }
    update_run(
        app,
        &mut state,
        &thread_id,
        &run_id,
        RunStatus::Running,
        None,
        false,
    );
    save_threads(&state)?;
    Ok(run_id)
}

pub(in crate::agent::manager) fn codex_interrupt(
    app: &AppHandle,
    manager: &AgentManager,
    thread_id: &str,
) -> Result<(), String> {
    let (client, native, turn_id, run_id) = {
        let state = manager.lock();
        let thread = state
            .threads
            .iter()
            .find(|thread| thread.id == thread_id)
            .ok_or_else(|| "Chat not found.".to_string())?;
        let client = state
            .runtime
            .as_ref()
            .and_then(|runtime| runtime.codex_client())
            .ok_or_else(|| "Codex is not running.".to_string())?;
        let native = thread
            .native_session_id
            .clone()
            .ok_or_else(|| "Codex thread not found.".to_string())?;
        let run_id = active_run_id(&state, thread_id).unwrap_or_default();
        let turn_id = state
            .codex_turns
            .iter()
            .find(|(_, (thread, run))| thread == thread_id && run == &run_id)
            .map(|(turn, _)| turn.clone())
            .unwrap_or_default();
        (client, native, turn_id, run_id)
    };
    if !turn_id.is_empty() {
        let _ = client.request(
            "turn/interrupt",
            json!({ "threadId": native, "turnId": turn_id }),
        );
    }
    let mut state = manager.lock();
    update_run(
        app,
        &mut state,
        thread_id,
        &run_id,
        RunStatus::Stopped,
        None,
        true,
    );
    state.codex_turns.remove(&turn_id);
    set_thread_ui(&mut state, thread_id, UiStatus::Idle);
    let _ = save_threads(&state);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::agent::manager::test_support::terminal_test_state;

    #[test]
    fn loaded_codex_thread_uses_native_session_id() {
        let (mut state, root) = terminal_test_state("codex-loaded");
        state.codex_loaded_threads.insert("thread-1".into());
        assert!(!codex_thread_loaded(&state, None));
        assert!(!codex_thread_loaded(&state, Some("native-1")));
        state.threads[0].native_session_id = Some("native-1".into());
        state.codex_loaded_threads.insert("native-1".into());
        assert!(codex_thread_loaded(
            &state,
            state.threads[0].native_session_id.as_deref()
        ));
        let _ = std::fs::remove_dir_all(root);
    }
}
