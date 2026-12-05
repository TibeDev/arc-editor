use super::*;
use crate::agent::codex;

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
    state.codex = Some(CodexRuntime {
        generation,
        client,
        child,
        version: version.clone(),
        binary: binary.clone(),
        managed_id,
        started_at,
    });
    state.active_provider = Some(provider.id.clone());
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
    for line in BufReader::new(stdout).lines().map_while(Result::ok) {
        let Ok(value) = serde_json::from_str::<Value>(&line) else {
            continue;
        };
        if value.get("method").and_then(Value::as_str).is_some() {
            if value.get("id").is_some() {
                handle_codex_request(&app, &inner, &client, &value);
            } else {
                handle_codex_notification(&app, &inner, &value);
            }
        } else {
            client.dispatch_response(&value);
        }
    }
    client.fail_pending();
    mark_codex_down(&app, &inner, generation);
}

pub(in crate::agent::manager) fn codex_thread_id(
    state: &AgentState,
    native: &str,
) -> Option<String> {
    thread_for_session(state, native)
}

pub(in crate::agent::manager) fn handle_codex_request(
    app: &AppHandle,
    inner: &Arc<Mutex<AgentState>>,
    client: &CodexClient,
    value: &Value,
) {
    let method = value.get("method").and_then(Value::as_str).unwrap_or("");
    let params = value.get("params").cloned().unwrap_or(Value::Null);
    let raw_id = value.get("id").cloned().unwrap_or(Value::Null);
    let mut state = inner
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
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
    let turn_id = params.get("turnId").and_then(Value::as_str).unwrap_or("");
    let run_id = state
        .codex_turns
        .get(turn_id)
        .map(|(_, run)| run.clone())
        .or_else(|| active_run_id(&state, &thread_id))
        .unwrap_or_default();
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
                set_thread_ui(&mut state, &thread_id, "working");
                return;
            }
            let approval = AgentApproval {
                id: new_id("approval"),
                thread_id: thread_id.clone(),
                run_id,
                provider_request_id: raw_id.to_string(),
                title: "Approve command".to_string(),
                detail: if cwd.is_empty() {
                    command.clone()
                } else {
                    format!("{command}\n\ncwd: {cwd}")
                },
                action: Some("command".to_string()),
                resources: Some(vec![command]),
                decision: None,
                subagent_id: child.as_ref().map(|entry| entry.id.clone()),
                provider_session_id: Some(native.to_string()),
                source_title: child.as_ref().map(|entry| entry.title.clone()),
                created_at: iso_now(),
                resolved_at: None,
            };
            state.codex_requests.insert(approval.id.clone(), raw_id);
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
        "item/fileChange/requestApproval" | "applyPatchApproval" => {
            let reason = params
                .get("reason")
                .and_then(Value::as_str)
                .unwrap_or("Codex wants to change files.");
            if permissions::should_auto_approve(&mode, "fileChange", reason) {
                let _ = client.reply(&raw_id, json!({ "decision": "accept" }));
                set_thread_ui(&mut state, &thread_id, "working");
                return;
            }
            let approval = AgentApproval {
                id: new_id("approval"),
                thread_id: thread_id.clone(),
                run_id,
                provider_request_id: raw_id.to_string(),
                title: "Approve file changes".to_string(),
                detail: reason.to_string(),
                action: Some("fileChange".to_string()),
                resources: None,
                decision: None,
                subagent_id: child.as_ref().map(|entry| entry.id.clone()),
                provider_session_id: Some(native.to_string()),
                source_title: child.as_ref().map(|entry| entry.title.clone()),
                created_at: iso_now(),
                resolved_at: None,
            };
            state.codex_requests.insert(approval.id.clone(), raw_id);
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
                    Some(AgentQuestionPrompt {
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
                    })
                })
                .collect();
            if prompts.is_empty() {
                let _ = client.reply(&raw_id, json!({ "answers": {} }));
                return;
            }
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
                driver: Some("codex".to_string()),
                created_at: iso_now(),
            };
            state.codex_questions.insert(question.id.clone(), raw_id);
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
        _ => {
            let _ = client.reply(
                &raw_id,
                json!({ "error": format!("Arc does not handle {method}.") }),
            );
        }
    }
}

#[allow(clippy::too_many_arguments)]
pub(in crate::agent::manager) fn upsert_codex_child(
    app: &AppHandle,
    state: &mut AgentState,
    child_id: &str,
    parent_native: &str,
    title: Option<String>,
    agent: Option<String>,
    status: &str,
    activity: Option<String>,
) {
    let parent = state.subagents.get(parent_native).cloned();
    let Some(thread_id) = parent
        .as_ref()
        .map(|entry| entry.thread_id.clone())
        .or_else(|| thread_for_session(state, parent_native))
    else {
        return;
    };
    let existing = state.subagents.get(child_id).cloned();
    let title = title
        .filter(|title| !title.trim().is_empty())
        .or_else(|| existing.as_ref().map(|entry| entry.title.clone()))
        .or_else(|| agent.clone())
        .unwrap_or_else(|| "Subagent".to_string());
    let subagent = AgentSubagent {
        id: child_id.to_string(),
        thread_id,
        parent_subagent_id: parent.map(|entry| entry.id),
        title,
        agent: agent.or_else(|| existing.as_ref().and_then(|entry| entry.agent.clone())),
        status: status.to_string(),
        last_activity: activity.or_else(|| {
            existing
                .as_ref()
                .and_then(|entry| entry.last_activity.clone())
        }),
        started_at: String::new(),
        updated_at: String::new(),
    };
    upsert_subagent(app, state, subagent);
}

pub(in crate::agent::manager) fn codex_item_children(
    app: &AppHandle,
    state: &mut AgentState,
    params: &Value,
    native: &str,
) {
    let Some(item) = params.get("item") else {
        return;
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
                return;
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
            upsert_codex_child(
                app,
                state,
                child_id,
                native,
                item.get("title")
                    .and_then(Value::as_str)
                    .map(str::to_string),
                item.get("agentName")
                    .or_else(|| item.get("agent"))
                    .and_then(Value::as_str)
                    .map(str::to_string),
                status,
                activity,
            );
        }
        "collabAgentToolCall" => {
            let Some(children) = item.get("receiverThreadIds").and_then(Value::as_array) else {
                return;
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
            for child in children {
                let Some(child_id) = child.as_str() else {
                    continue;
                };
                upsert_codex_child(
                    app,
                    state,
                    child_id,
                    native,
                    title.clone(),
                    agent.clone(),
                    child_status,
                    Some("Delegating".to_string()),
                );
            }
        }
        _ => {}
    }
}

pub(in crate::agent::manager) fn codex_thread_started_child(
    app: &AppHandle,
    state: &mut AgentState,
    params: &Value,
    _native: &str,
) {
    let info = params.get("thread").unwrap_or(params);
    let Some(child_id) = info
        .get("id")
        .or_else(|| info.get("threadId"))
        .and_then(Value::as_str)
    else {
        return;
    };
    let Some(parent_id) = info
        .get("parentThreadId")
        .or_else(|| info.get("parentThreadID"))
        .or_else(|| params.get("parentThreadId"))
        .and_then(Value::as_str)
    else {
        return;
    };
    upsert_codex_child(
        app,
        state,
        child_id,
        parent_id,
        info.get("title")
            .or_else(|| info.get("name"))
            .and_then(Value::as_str)
            .map(str::to_string),
        info.get("agentName")
            .or_else(|| info.get("agent"))
            .and_then(Value::as_str)
            .map(str::to_string),
        "starting",
        Some("Starting".to_string()),
    );
}

pub(in crate::agent::manager) fn handle_codex_child_notification(
    app: &AppHandle,
    state: &mut AgentState,
    method: &str,
    params: &Value,
    subagent: &AgentSubagent,
) {
    let run_id = active_run_id(state, &subagent.thread_id).unwrap_or_default();
    match method {
        "thread/started" => {
            codex_thread_started_child(app, state, params, &subagent.id);
        }
        "thread/status/changed" => {
            let status = params
                .get("status")
                .and_then(|status| status.get("type"))
                .and_then(Value::as_str);
            match status {
                Some("active") => set_subagent_status(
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
                Some("systemError") => set_subagent_status(
                    app,
                    state,
                    &subagent.id,
                    "failed",
                    Some("Failed".to_string()),
                ),
                _ => {}
            }
        }
        "turn/started" => set_subagent_status(
            app,
            state,
            &subagent.id,
            "running",
            Some("Running".to_string()),
        ),
        "turn/completed" => {
            let status = params
                .get("turn")
                .and_then(|turn| turn.get("status"))
                .and_then(Value::as_str)
                .unwrap_or("completed");
            let next = match status {
                "completed" => ("completed", "Done"),
                "interrupted" => ("idle", "Stopped"),
                _ => ("failed", "Failed"),
            };
            set_subagent_status(app, state, &subagent.id, next.0, Some(next.1.to_string()));
        }
        "item/agentMessage/delta" => {
            if let Some(delta) = params.get("delta").and_then(Value::as_str) {
                let item_id = params
                    .get("itemId")
                    .and_then(Value::as_str)
                    .unwrap_or("assistant");
                append_subagent_text(app, state, subagent, &run_id, item_id, delta, false);
            }
        }
        "item/reasoning/textDelta" | "item/reasoning/summaryTextDelta" => {
            if let Some(delta) = params.get("delta").and_then(Value::as_str) {
                let item_id = params
                    .get("itemId")
                    .and_then(Value::as_str)
                    .unwrap_or("reasoning");
                append_subagent_text(app, state, subagent, &run_id, item_id, delta, true);
            }
        }
        "item/commandExecution/outputDelta" | "item/fileChange/outputDelta" => {
            if let Some(delta) = params.get("delta").and_then(Value::as_str) {
                let item_id = params
                    .get("itemId")
                    .and_then(Value::as_str)
                    .unwrap_or("tool");
                append_subagent_output(app, state, subagent, item_id, delta);
            }
        }
        "item/started" | "item/completed" => {
            if let Some(item) = params.get("item") {
                if let Some(mapped) = codex_item(item, &run_id) {
                    append_subagent_item(app, state, subagent, mapped);
                }
            }
        }
        "error" => set_subagent_status(
            app,
            state,
            &subagent.id,
            "failed",
            Some("Failed".to_string()),
        ),
        _ => {}
    }
}

pub(in crate::agent::manager) fn handle_codex_notification(
    app: &AppHandle,
    inner: &Arc<Mutex<AgentState>>,
    value: &Value,
) {
    let method = value.get("method").and_then(Value::as_str).unwrap_or("");
    let params = value.get("params").cloned().unwrap_or(Value::Null);
    let mut state = inner
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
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
        return;
    };
    if let Some(child) = subagent_for_provider_session(&state, &native) {
        handle_codex_child_notification(app, &mut state, method, &params, &child);
        return;
    }
    if method == "thread/started" {
        codex_thread_started_child(app, &mut state, &params, &native);
    }
    let Some(thread_id) = codex_thread_id(&state, &native) else {
        return;
    };
    ensure_thread_loaded(&mut state, &thread_id);
    if method == "thread/started" {
        return;
    }
    if method == "item/started" || method == "item/completed" {
        codex_item_children(app, &mut state, &params, &native);
    }
    let turn_id = params.get("turnId").and_then(Value::as_str).unwrap_or("");
    let run_id = state
        .codex_turns
        .get(turn_id)
        .map(|(_, run)| run.clone())
        .or_else(|| active_run_id(&state, &thread_id))
        .unwrap_or_default();
    match method {
        "thread/tokenUsage/updated" => {
            if let Some(usage) = params.get("tokenUsage").and_then(codex_context_usage) {
                set_thread_context_usage(app, &mut state, &thread_id, usage);
            }
        }
        "thread/status/changed" => {
            let status = params
                .get("status")
                .and_then(|status| status.get("type"))
                .and_then(Value::as_str);
            match status {
                Some("active") => set_thread_ui(&mut state, &thread_id, "working"),
                Some("idle") => {
                    if active_run_id(&state, &thread_id).is_none() {
                        set_thread_ui(&mut state, &thread_id, "idle");
                    }
                }
                Some("systemError") => set_thread_ui(&mut state, &thread_id, "error"),
                _ => {}
            }
        }
        "turn/started" => {
            if let Some(id) = params
                .get("turn")
                .and_then(|turn| turn.get("id"))
                .and_then(Value::as_str)
            {
                state
                    .codex_turns
                    .insert(id.to_string(), (thread_id.clone(), run_id.clone()));
            }
            if let Some(run) = state.runs.get_mut(&run_id) {
                run.status = "running".to_string();
                let run = run.clone();
                let _ = state
                    .store
                    .append_record(&thread_id, &AgentRecord::Run { run: run.clone() });
                events::emit(app, events::RUN_UPDATED, &run);
            }
            set_thread_ui(&mut state, &thread_id, "working");
        }
        "turn/completed" => {
            let turn = params.get("turn").cloned().unwrap_or(Value::Null);
            let status = turn
                .get("status")
                .and_then(Value::as_str)
                .unwrap_or("completed");
            let error = turn
                .get("error")
                .and_then(|error| error.get("message"))
                .and_then(Value::as_str)
                .map(str::to_string);
            let (run_status, ui) = match status {
                "completed" => ("completed", "idle"),
                "interrupted" => ("stopped", "idle"),
                _ => ("failed", "error"),
            };
            if let Some(run) = state.runs.get_mut(&run_id) {
                run.status = run_status.to_string();
                run.ended_at = Some(iso_now());
                run.error = error.clone();
                let run = run.clone();
                let _ = state
                    .store
                    .append_record(&thread_id, &AgentRecord::Run { run: run.clone() });
                events::emit(app, events::RUN_UPDATED, &run);
            }
            set_thread_ui(&mut state, &thread_id, ui);
            state.codex_turns.remove(turn_id);
            let _ = save_threads(&state);
            if let Some(index) = thread_index(&state, &thread_id) {
                let thread = state.threads[index].clone();
                events::emit(app, events::THREAD_UPDATED, &thread);
            }
        }
        "item/agentMessage/delta" => {
            if let Some(delta) = params.get("delta").and_then(Value::as_str) {
                let item_id = params
                    .get("itemId")
                    .and_then(Value::as_str)
                    .unwrap_or("assistant");
                append_codex_text(app, &mut state, &thread_id, &run_id, item_id, delta, false);
            }
        }
        "item/reasoning/textDelta" | "item/reasoning/summaryTextDelta" => {
            if let Some(delta) = params.get("delta").and_then(Value::as_str) {
                let item_id = params
                    .get("itemId")
                    .and_then(Value::as_str)
                    .unwrap_or("reasoning");
                append_codex_text(app, &mut state, &thread_id, &run_id, item_id, delta, true);
            }
        }
        "item/commandExecution/outputDelta" | "item/fileChange/outputDelta" => {
            if let Some(delta) = params.get("delta").and_then(Value::as_str) {
                let item_id = params
                    .get("itemId")
                    .and_then(Value::as_str)
                    .unwrap_or("tool");
                append_codex_output(app, &mut state, &thread_id, item_id, delta);
            }
        }
        "item/started" | "item/completed" => {
            if let Some(item) = params.get("item") {
                if let Some(mapped) = codex_item(item, &run_id) {
                    upsert_part_item(app, &mut state, &thread_id, mapped);
                }
            }
        }
        "error" => {
            let message = params
                .get("error")
                .and_then(|error| error.get("message"))
                .and_then(Value::as_str)
                .unwrap_or("Codex reported an error.")
                .to_string();
            finish_run(app, &mut state, &thread_id, "failed", Some(message));
        }
        "serverRequest/resolved" => {
            let request_id = params.get("requestId").cloned().unwrap_or(Value::Null);
            let approval_id = state
                .codex_requests
                .iter()
                .find(|(_, raw)| *raw == &request_id)
                .map(|(id, _)| id.clone());
            if let Some(approval_id) = approval_id {
                if let Some(approval) = state.approvals.get_mut(&approval_id) {
                    approval.decision = Some("expired".to_string());
                    approval.resolved_at = Some(iso_now());
                    let approval = approval.clone();
                    let _ = state.store.append_record(
                        &thread_id,
                        &AgentRecord::ApprovalResolved {
                            approval_id: approval.id.clone(),
                            decision: "expired".to_string(),
                        },
                    );
                    state.codex_requests.remove(&approval.id);
                    events::emit(app, events::APPROVAL_RESOLVED, &approval);
                }
            }
        }
        _ => {}
    }
}

pub(in crate::agent::manager) fn append_codex_text(
    app: &AppHandle,
    state: &mut AgentState,
    thread_id: &str,
    run_id: &str,
    item_id: &str,
    delta: &str,
    reasoning: bool,
) {
    if let Some(item) = push_text_delta(state, thread_id, run_id, item_id, delta, reasoning) {
        events::emit(app, events::ITEM_UPDATED, &item);
    }
}

pub(in crate::agent::manager) fn append_codex_output(
    app: &AppHandle,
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
        events::emit(app, events::ITEM_UPDATED, &stored);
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
            created_at: iso_now(),
        }),
        "mcpToolCall" | "functionCall" | "webSearch" => Some(AgentItem {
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
            created_at: iso_now(),
        }),
        _ => None,
    }
}

pub(in crate::agent::manager) fn codex_send(
    app: &AppHandle,
    manager: &AgentManager,
    thread_id: String,
    text: String,
    model: Option<AgentModelRef>,
) -> Result<String, String> {
    let (run_id, thread, project, client, native, loaded, seed) = {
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
        if provider.driver != "codex" {
            return Err("This chat does not use Codex.".to_string());
        }
        if state.active_provider.as_deref() != Some(provider.id.as_str()) {
            return Err("Start the Codex provider before sending.".to_string());
        }
        let client = state
            .codex
            .as_ref()
            .map(|runtime| runtime.client.clone())
            .ok_or_else(|| "Codex is not running. Start it first.".to_string())?;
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
        let loaded = state.codex_loaded_threads.contains(&thread.id);
        (
            run_id,
            thread,
            project,
            client,
            state.threads[index].native_session_id.clone(),
            loaded,
            seed,
        )
    };
    let native = match native {
        Some(native) if loaded => native,
        Some(native) => {
            if let Err(error) = client.request("thread/resume", json!({ "threadId": native })) {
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
            match client.request("thread/start", body) {
                Ok(response) => {
                    let id = response
                        .get("thread")
                        .and_then(|thread| thread.get("id"))
                        .and_then(Value::as_str)
                        .ok_or_else(|| "Codex did not return a thread id.".to_string())?
                        .to_string();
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
    let outgoing = handoff::compose(seed.as_ref(), &text);
    let response = match client.request(
        "turn/start",
        json!({
            "threadId": native,
            "input": [{ "type": "text", "text": outgoing }],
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
    if let Some(run) = state.runs.get_mut(&run_id) {
        run.status = "running".to_string();
        let run = run.clone();
        let _ = state
            .store
            .append_record(&thread_id, &AgentRecord::Run { run: run.clone() });
        events::emit(app, events::RUN_UPDATED, &run);
    }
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
            .codex
            .as_ref()
            .map(|runtime| runtime.client.clone())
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
    if let Some(run) = state.runs.get_mut(&run_id) {
        run.status = "stopped".to_string();
        run.ended_at = Some(iso_now());
        let run = run.clone();
        let _ = state
            .store
            .append_record(thread_id, &AgentRecord::Run { run: run.clone() });
        events::emit(app, events::RUN_UPDATED, &run);
    }
    state.codex_turns.remove(&turn_id);
    set_thread_ui(&mut state, thread_id, "idle");
    let _ = save_threads(&state);
    Ok(())
}
