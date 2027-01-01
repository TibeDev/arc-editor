use super::*;
use crate::agent::opencode::form_questions;
use crate::agent::usage::UsageMetrics;

#[derive(Default)]
pub(in crate::agent::manager) struct ProviderAdapter {
    tools: HashMap<String, AgentItem>,
    reasoning: HashMap<String, String>,
}

impl ProviderAdapter {
    pub(in crate::agent::manager) fn v2(&mut self, event: &Value) -> Option<ProviderEvent> {
        let kind = event.get("type").and_then(Value::as_str)?;
        let data = event.get("data").unwrap_or(&Value::Null);
        let session = data
            .get("sessionID")
            .or_else(|| data.get("form").and_then(|form| form.get("sessionID")))
            .and_then(Value::as_str)
            .unwrap_or_default()
            .to_string();
        let message = data
            .get("assistantMessageID")
            .and_then(Value::as_str)
            .unwrap_or_default();
        let ordinal = data
            .get("ordinal")
            .and_then(Value::as_u64)
            .unwrap_or_default();
        match kind {
            "session.created" | "session.updated" | "session.forked" => {
                let info = data.get("info").unwrap_or(data);
                let id = info
                    .get("id")
                    .or_else(|| info.get("sessionID"))
                    .and_then(Value::as_str)
                    .unwrap_or_default()
                    .to_string();
                let parent = info
                    .get("parentID")
                    .or_else(|| info.get("parentId"))
                    .and_then(Value::as_str)
                    .map(str::to_string)?;
                Some(ProviderEvent::SubagentStarted {
                    session: id,
                    parent,
                    title: info
                        .get("title")
                        .and_then(Value::as_str)
                        .map(str::to_string),
                    agent: info
                        .get("agent")
                        .and_then(Value::as_str)
                        .map(str::to_string),
                })
            }
            "session.execution.started" => Some(ProviderEvent::Status {
                session,
                running: true,
            }),
            "session.execution.succeeded" | "session.execution.interrupted" | "session.idle" => {
                self.clear_session(&session);
                Some(ProviderEvent::Idle { session })
            }
            "session.execution.failed" => Some(ProviderEvent::Failed {
                session,
                message: provider_error(data.get("error").unwrap_or(&Value::Null)),
            }),
            "session.step.ended" => {
                #[cfg(all(feature = "agent-bench", debug_assertions))]
                crate::agent::bench_usage::record_opencode_v2_step(data, &session);
                crate::agent::usage::opencode_v2_usage(data, &session).map(|(step_id, metrics)| {
                    ProviderEvent::Usage {
                        session,
                        step_id,
                        metrics,
                    }
                })
            }
            "session.text.delta" => Some(ProviderEvent::TextDelta {
                session,
                item_id: part_id("text", message, ordinal),
                delta: data
                    .get("delta")
                    .or_else(|| data.get("text"))
                    .and_then(Value::as_str)
                    .unwrap_or_default()
                    .to_string(),
                reasoning: false,
            }),
            "session.text.ended" => Some(ProviderEvent::Item {
                session,
                item: Box::new(text_item(
                    part_id("text", message, ordinal),
                    data.get("text").and_then(Value::as_str),
                    false,
                )),
            }),
            "session.reasoning.started" | "session.reasoning.delta" | "session.reasoning.ended" => {
                let id = part_id("reasoning", message, ordinal);
                let key = format!("{session}:{id}");
                if kind == "session.reasoning.ended" {
                    self.reasoning.remove(&key);
                    return Some(ProviderEvent::Item {
                        session,
                        item: Box::new(text_item(
                            id,
                            data.get("text").and_then(Value::as_str),
                            true,
                        )),
                    });
                }
                if kind == "session.reasoning.started" {
                    self.reasoning.insert(key, String::new());
                    return Some(ProviderEvent::Item {
                        session,
                        item: Box::new(text_item(id, Some(""), true)),
                    });
                }
                let delta = data
                    .get("delta")
                    .and_then(Value::as_str)
                    .unwrap_or_default();
                let text = self.reasoning.entry(key).or_default();
                text.push_str(delta);
                Some(ProviderEvent::Item {
                    session,
                    item: Box::new(text_item(id, Some(text), true)),
                })
            }
            "session.tool.input.started"
            | "session.tool.input.ended"
            | "session.tool.called"
            | "session.tool.success"
            | "session.tool.failed" => {
                let call = data
                    .get("callID")
                    .or_else(|| data.get("callId"))
                    .or_else(|| data.get("id"))
                    .and_then(Value::as_str)
                    .unwrap_or_default()
                    .to_string();
                let key = format!("{session}:{call}");
                let mut item = self.tools.get(&key).cloned().unwrap_or_else(|| {
                    tool_item(call.clone(), None, "running".to_string(), None, None)
                });
                match kind {
                    "session.tool.input.started" => {
                        item.name = data.get("name").and_then(Value::as_str).map(str::to_string);
                    }
                    "session.tool.input.ended" => {
                        item.input = data
                            .get("text")
                            .and_then(Value::as_str)
                            .and_then(|text| serde_json::from_str(text).ok())
                            .or_else(|| data.get("input").cloned());
                    }
                    "session.tool.called" => {
                        item.input = data.get("input").cloned();
                    }
                    "session.tool.success" => {
                        item.status = Some("success".to_string());
                        item.output = data.get("content").and_then(tool_output).map(Value::String);
                    }
                    "session.tool.failed" => {
                        item.status = Some("failed".to_string());
                        item.output = Some(Value::String(provider_error(
                            data.get("error").unwrap_or(&Value::Null),
                        )));
                    }
                    _ => {}
                }
                if item.name.is_none() {
                    item.name = data.get("name").and_then(Value::as_str).map(str::to_string);
                }
                let suppressed = item.name.as_deref().is_some_and(is_builtin_tool_name);
                self.tools.insert(key, item.clone());
                if suppressed {
                    return None;
                }
                Some(ProviderEvent::Item {
                    session,
                    item: Box::new(item),
                })
            }
            "permission.asked" => Some(ProviderEvent::ApprovalAsked {
                session,
                request_id: data
                    .get("id")
                    .and_then(Value::as_str)
                    .unwrap_or_default()
                    .to_string(),
                action: data
                    .get("action")
                    .and_then(Value::as_str)
                    .unwrap_or("permission")
                    .to_string(),
                resources: data
                    .get("resources")
                    .and_then(Value::as_array)
                    .map(|values| {
                        values
                            .iter()
                            .filter_map(Value::as_str)
                            .map(str::to_string)
                            .collect()
                    })
                    .unwrap_or_default(),
                title: data
                    .get("message")
                    .and_then(Value::as_str)
                    .map(str::to_string),
            }),
            "permission.replied" => Some(ProviderEvent::ApprovalResolved {
                request_id: data
                    .get("requestID")
                    .or_else(|| data.get("requestId"))
                    .and_then(Value::as_str)
                    .unwrap_or_default()
                    .to_string(),
                decision: data
                    .get("reply")
                    .and_then(Value::as_str)
                    .unwrap_or("once")
                    .to_string(),
            }),
            "form.created" => {
                let form = data.get("form").unwrap_or(data);
                let prompts = parse_questions(&form_questions(data));
                if prompts.is_empty() {
                    return None;
                }
                Some(ProviderEvent::QuestionAsked {
                    session: form
                        .get("sessionID")
                        .and_then(Value::as_str)
                        .unwrap_or(&session)
                        .to_string(),
                    request_id: form
                        .get("id")
                        .and_then(Value::as_str)
                        .unwrap_or_default()
                        .to_string(),
                    prompts,
                })
            }
            "form.replied" => Some(ProviderEvent::QuestionResolved {
                request_id: data
                    .get("id")
                    .and_then(Value::as_str)
                    .unwrap_or_default()
                    .to_string(),
                status: "answered".to_string(),
            }),
            "form.cancelled" => Some(ProviderEvent::QuestionResolved {
                request_id: data.get("id").and_then(Value::as_str)?.to_string(),
                status: "rejected".to_string(),
            }),
            "session.compaction.ended" => {
                #[cfg(all(feature = "agent-bench", debug_assertions))]
                crate::agent::bench_usage::record_event("compaction", "opencode", &session);
                Some(ProviderEvent::Compacted { session })
            }
            _ => None,
        }
    }

    fn clear_session(&mut self, session: &str) {
        let prefix = format!("{session}:");
        self.tools.retain(|key, _| !key.starts_with(&prefix));
        self.reasoning.retain(|key, _| !key.starts_with(&prefix));
    }
}

pub(in crate::agent::manager) enum ProviderEvent {
    SubagentStarted {
        session: String,
        parent: String,
        title: Option<String>,
        agent: Option<String>,
    },
    Status {
        session: String,
        running: bool,
    },
    Idle {
        session: String,
    },
    Failed {
        session: String,
        message: String,
    },
    Usage {
        session: String,
        step_id: String,
        metrics: UsageMetrics,
    },
    TextDelta {
        session: String,
        item_id: String,
        delta: String,
        reasoning: bool,
    },
    Item {
        session: String,
        item: Box<AgentItem>,
    },
    ApprovalAsked {
        session: String,
        request_id: String,
        action: String,
        resources: Vec<String>,
        title: Option<String>,
    },
    ApprovalResolved {
        request_id: String,
        decision: String,
    },
    QuestionAsked {
        session: String,
        request_id: String,
        prompts: Vec<AgentQuestionPrompt>,
    },
    QuestionResolved {
        request_id: String,
        status: String,
    },
    Compacted {
        session: String,
    },
    MessageDelta {
        session: String,
        item_id: String,
        delta: String,
        reasoning: bool,
        activity: Option<String>,
    },
    AcpMessage {
        session: String,
        message_id: Option<String>,
        delta: String,
        reasoning: bool,
        activity: Option<String>,
    },
    OutputDelta {
        session: String,
        item_id: String,
        delta: String,
    },
    ThreadStatus {
        session: String,
        status: UiStatus,
    },
    TurnStarted {
        session: String,
        turn_id: Option<String>,
    },
    TurnCompleted {
        session: String,
        turn_id: String,
        status: String,
        error: Option<String>,
    },
    ChildUpsert {
        id: String,
        parent: String,
        title: Option<String>,
        agent: Option<String>,
        status: String,
        activity: Option<String>,
    },
    ChildActivity {
        id: String,
        parent: String,
        title: Option<String>,
        agent: Option<String>,
        status: String,
        activity: Option<String>,
    },
    ToolItem {
        session: String,
        item: Box<AgentItem>,
    },
    ToolUpdate {
        session: String,
        tool: ToolUpdate,
    },
    Plan {
        session: String,
        text: String,
    },
    CodexApproval {
        session: String,
        request_id: String,
        raw_id: Value,
        title: String,
        detail: String,
        action: Option<String>,
        resources: Option<Vec<String>>,
        provider_session: String,
    },
    AcpApproval {
        session: String,
        request_id: String,
        raw_id: Value,
        options: Vec<Value>,
        title: String,
        detail: String,
        action: Option<String>,
        resources: Option<Vec<String>>,
        provider_session: String,
    },
    CodexQuestion {
        session: String,
        request_id: String,
        raw_id: Value,
        prompts: Vec<AgentQuestionPrompt>,
    },
    AcpQuestion {
        session: String,
        request_id: String,
        raw_id: Value,
        prompts: Vec<AgentQuestionPrompt>,
        custom: bool,
    },
}

pub(in crate::agent::manager) struct ToolUpdate {
    pub(in crate::agent::manager) id: String,
    pub(in crate::agent::manager) title: Option<String>,
    pub(in crate::agent::manager) name: Option<String>,
    pub(in crate::agent::manager) status: Option<String>,
    pub(in crate::agent::manager) input: Option<Value>,
    pub(in crate::agent::manager) output: Option<Value>,
    pub(in crate::agent::manager) text: Option<String>,
}

pub(in crate::agent::manager) fn reduce(
    sink: &dyn events::EventSink,
    inner: &Arc<Mutex<AgentState>>,
    event: ProviderEvent,
) {
    let mut state = inner.lock_or_recover();
    let child_for = |state: &AgentState, session: &str| state.subagents.get(session).cloned();
    let thread_for = |state: &AgentState, session: &str| {
        child_for(state, session)
            .map(|child| child.thread_id)
            .or_else(|| thread_for_session(state, session))
            .or_else(|| acp_session_thread(&state.acp_sessions, session))
    };
    match event {
        ProviderEvent::SubagentStarted {
            session,
            parent,
            title,
            agent,
        } => {
            let parent_sub = state.subagents.get(&parent).cloned();
            let Some(thread_id) = parent_sub
                .as_ref()
                .map(|entry| entry.thread_id.clone())
                .or_else(|| thread_for_session(&state, &parent))
            else {
                return;
            };
            let title = title
                .filter(|title| !title.trim().is_empty())
                .or_else(|| agent.clone())
                .unwrap_or_else(|| "Subagent".to_string());
            upsert_subagent(
                sink,
                &mut state,
                AgentSubagent {
                    id: session,
                    thread_id,
                    parent_subagent_id: parent_sub.map(|entry| entry.id.clone()),
                    title,
                    agent,
                    status: "running".to_string(),
                    last_activity: None,
                    started_at: String::new(),
                    updated_at: String::new(),
                },
            );
        }
        ProviderEvent::Status { session, running } => {
            if let Some(sub) = child_for(&state, &session) {
                set_subagent_status(
                    sink,
                    &mut state,
                    &sub.id,
                    if running { "running" } else { "completed" },
                    Some(if running { "Running" } else { "Done" }.to_string()),
                );
            } else if let Some(thread_id) = thread_for(&state, &session) {
                let status = if running || active_run_id(&state, &thread_id).is_some() {
                    UiStatus::Working
                } else {
                    UiStatus::Idle
                };
                set_thread_ui(&mut state, &thread_id, status);
            }
        }
        ProviderEvent::Idle { session } => {
            if let Some(sub) = child_for(&state, &session) {
                set_subagent_status(
                    sink,
                    &mut state,
                    &sub.id,
                    "completed",
                    Some("Done".to_string()),
                );
            } else if let Some(thread_id) = thread_for(&state, &session) {
                finish_run(sink, &mut state, &thread_id, RunStatus::Completed, None);
            }
        }
        ProviderEvent::Failed { session, message } => {
            if let Some(sub) = child_for(&state, &session) {
                set_subagent_status(
                    sink,
                    &mut state,
                    &sub.id,
                    "failed",
                    Some("Failed".to_string()),
                );
            } else if let Some(thread_id) = thread_for(&state, &session) {
                finish_run(
                    sink,
                    &mut state,
                    &thread_id,
                    RunStatus::Failed,
                    Some(message),
                );
            }
        }
        ProviderEvent::Usage {
            session,
            step_id,
            metrics,
        } => {
            let child = child_for(&state, &session).is_some();
            if let Some(thread_id) = root_thread_for_provider_session(&state, &session) {
                if !child {
                    if let Some(usage) = metrics.context_usage() {
                        set_thread_context_usage(sink, &mut state, &thread_id, usage);
                    }
                }
                record_usage(sink, &mut state, &thread_id, step_id, metrics);
            }
        }
        ProviderEvent::TextDelta {
            session,
            item_id,
            delta,
            reasoning,
        } => {
            if let Some(sub) = child_for(&state, &session) {
                let run_id = active_run_id(&state, &sub.thread_id).unwrap_or_default();
                append_subagent_text(sink, &mut state, &sub, &run_id, &item_id, &delta, reasoning);
            } else if let Some(thread_id) = thread_for(&state, &session) {
                let run_id = active_run_id(&state, &thread_id).unwrap_or_default();
                stream_item(
                    sink, &mut state, &thread_id, &run_id, &item_id, &delta, reasoning,
                );
            }
        }
        ProviderEvent::Item { session, item } => {
            let mut item = *item;
            if item.kind == "tool"
                && (is_builtin_tool_item(&item) || state.suppressed_tools.contains(&item.id))
            {
                state.suppressed_tools.insert(item.id);
                return;
            }
            if let Some(sub) = child_for(&state, &session) {
                item.run_id = active_run_id(&state, &sub.thread_id).unwrap_or_default();
                append_subagent_item(sink, &mut state, &sub, item);
            } else if let Some(thread_id) = thread_for(&state, &session) {
                item.run_id = active_run_id(&state, &thread_id).unwrap_or_default();
                upsert_item(sink, &mut state, &thread_id, item);
            }
        }
        ProviderEvent::ApprovalAsked {
            session,
            request_id,
            action,
            resources,
            title,
        } => {
            let Some(thread_id) = thread_for(&state, &session) else {
                return;
            };
            let child = child_for(&state, &session);
            let run_id = active_run_id(&state, &thread_id).unwrap_or_default();
            let detail = if resources.is_empty() {
                title.unwrap_or_else(|| "OpenCode requested approval.".to_string())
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
                    let project = thread_working_path(&state, &thread);
                    let api = state
                        .runtime
                        .as_ref()
                        .and_then(|runtime| runtime.opencode_api());
                    if let (Some(project), Some(api)) = (project, api) {
                        drop(state);
                        let approved = crate::agent::opencode::reply_permission(
                            &api,
                            &project,
                            &session,
                            &request_id,
                            "once",
                            None,
                        )
                        .is_ok();
                        state = inner.lock_or_recover();
                        if approved {
                            set_thread_ui(&mut state, &thread_id, UiStatus::Working);
                            return;
                        }
                    }
                }
            }
            request_approval(
                sink,
                &mut state,
                AgentApproval {
                    id: new_id("approval"),
                    thread_id: thread_id.clone(),
                    run_id,
                    provider_request_id: request_id,
                    title: format!("Approve {action}"),
                    detail,
                    action: Some(action),
                    resources: (!resources.is_empty()).then_some(resources),
                    decision: None,
                    subagent_id: child.as_ref().map(|entry| entry.id.clone()),
                    provider_session_id: Some(session),
                    source_title: child.as_ref().map(|entry| entry.title.clone()),
                    created_at: iso_now(),
                    resolved_at: None,
                },
                false,
            );
        }
        ProviderEvent::ApprovalResolved {
            request_id,
            decision,
        } => resolve_approval_by_request(sink, &mut state, &request_id, &decision),
        ProviderEvent::QuestionAsked {
            session,
            request_id,
            prompts,
        } => {
            let Some(thread_id) = thread_for(&state, &session) else {
                return;
            };
            let child = child_for(&state, &session);
            let question = AgentQuestion {
                id: new_id("question"),
                thread_id: thread_id.clone(),
                run_id: active_run_id(&state, &thread_id).unwrap_or_default(),
                provider_request_id: request_id,
                questions: prompts,
                answers: None,
                status: "pending".to_string(),
                source_subagent_id: child.as_ref().map(|entry| entry.id.clone()),
                source_title: child.as_ref().map(|entry| entry.title.clone()),
                driver: Some("opencode".to_string()),
                created_at: iso_now(),
            };
            request_question(sink, &mut state, question, false);
        }
        ProviderEvent::QuestionResolved { request_id, status } => {
            resolve_question_by_request(sink, &mut state, &request_id, &status);
        }
        ProviderEvent::Compacted { session } => {
            let item = info_item(
                active_run_id(&state, &session).unwrap_or_default(),
                "Session compacted.",
            );
            if let Some(sub) = child_for(&state, &session) {
                append_subagent_item(sink, &mut state, &sub, item);
            } else if let Some(thread_id) = thread_for(&state, &session) {
                append_item(sink, &mut state, &thread_id, item);
                record_usage_event(sink, &mut state, &thread_id, "compaction", None);
            }
        }
        ProviderEvent::MessageDelta {
            session,
            item_id,
            delta,
            reasoning,
            activity,
        } => {
            if let Some(sub) = child_for(&state, &session) {
                let run_id = active_run_id(&state, &sub.thread_id).unwrap_or_default();
                append_subagent_text(sink, &mut state, &sub, &run_id, &item_id, &delta, reasoning);
                if let Some(activity) = activity {
                    set_subagent_status(sink, &mut state, &sub.id, "running", Some(activity));
                }
            } else if let Some(thread_id) = thread_for(&state, &session) {
                let run_id = active_run_id(&state, &thread_id).unwrap_or_default();
                stream_item(
                    sink, &mut state, &thread_id, &run_id, &item_id, &delta, reasoning,
                );
            }
        }
        ProviderEvent::AcpMessage {
            session,
            message_id,
            delta,
            reasoning,
            activity,
        } => {
            if let Some(sub) = child_for(&state, &session) {
                let run_id = active_run_id(&state, &sub.thread_id).unwrap_or_default();
                let item_id = match message_id.as_deref() {
                    Some(id) => acp_message_item_id(id, reasoning),
                    None => acp_fallback_item_id(&mut state, &sub.id, &run_id, reasoning),
                };
                append_subagent_text(sink, &mut state, &sub, &run_id, &item_id, &delta, reasoning);
                if let Some(activity) = activity {
                    set_subagent_status(sink, &mut state, &sub.id, "running", Some(activity));
                }
            } else if let Some(thread_id) = thread_for(&state, &session) {
                let run_id = active_run_id(&state, &thread_id).unwrap_or_default();
                let item_id = match message_id.as_deref() {
                    Some(id) => acp_message_item_id(id, reasoning),
                    None => acp_fallback_item_id(&mut state, &thread_id, &run_id, reasoning),
                };
                stream_item(
                    sink, &mut state, &thread_id, &run_id, &item_id, &delta, reasoning,
                );
            }
        }
        ProviderEvent::OutputDelta {
            session,
            item_id,
            delta,
        } => {
            if let Some(sub) = child_for(&state, &session) {
                append_subagent_output(sink, &mut state, &sub, &item_id, &delta);
            } else if let Some(thread_id) = thread_for(&state, &session) {
                append_codex_output(sink, &mut state, &thread_id, &item_id, &delta);
            }
        }
        ProviderEvent::ThreadStatus { session, status } => {
            if let Some(sub) = child_for(&state, &session) {
                let next = match status {
                    UiStatus::Working => ("running", "Running"),
                    UiStatus::Idle => ("completed", "Done"),
                    _ => ("failed", "Failed"),
                };
                set_subagent_status(sink, &mut state, &sub.id, next.0, Some(next.1.to_string()));
            } else if let Some(thread_id) = thread_for(&state, &session) {
                if status == UiStatus::Idle && active_run_id(&state, &thread_id).is_some() {
                    return;
                }
                set_thread_ui(&mut state, &thread_id, status);
            }
        }
        ProviderEvent::TurnStarted { session, turn_id } => {
            if let Some(sub) = child_for(&state, &session) {
                set_subagent_status(
                    sink,
                    &mut state,
                    &sub.id,
                    "running",
                    Some("Running".to_string()),
                );
            } else if let Some(thread_id) = thread_for(&state, &session) {
                let run_id = active_run_id(&state, &thread_id).unwrap_or_default();
                if let Some(turn_id) = turn_id {
                    state
                        .codex_turns
                        .insert(turn_id, (thread_id.clone(), run_id.clone()));
                }
                update_run(
                    sink,
                    &mut state,
                    &thread_id,
                    &run_id,
                    RunStatus::Running,
                    None,
                    false,
                );
                set_thread_ui(&mut state, &thread_id, UiStatus::Working);
            }
        }
        ProviderEvent::TurnCompleted {
            session,
            turn_id,
            status,
            error,
        } => {
            if let Some(sub) = child_for(&state, &session) {
                let next = match status.as_str() {
                    "completed" => ("completed", "Done"),
                    "stopped" => ("idle", "Stopped"),
                    _ => ("failed", "Failed"),
                };
                set_subagent_status(sink, &mut state, &sub.id, next.0, Some(next.1.to_string()));
            } else if let Some(thread_id) = thread_for(&state, &session) {
                let (run_status, ui) = match status.as_str() {
                    "completed" => (RunStatus::Completed, UiStatus::Idle),
                    "stopped" => (RunStatus::Stopped, UiStatus::Idle),
                    _ => (RunStatus::Failed, UiStatus::Error),
                };
                let run_id = state
                    .codex_turns
                    .get(&turn_id)
                    .map(|(_, run)| run.clone())
                    .or_else(|| active_run_id(&state, &thread_id))
                    .unwrap_or_default();
                update_run(
                    sink,
                    &mut state,
                    &thread_id,
                    &run_id,
                    run_status,
                    error.as_deref(),
                    true,
                );
                set_thread_ui(&mut state, &thread_id, ui);
                state.codex_turns.remove(&turn_id);
                let _ = save_threads(&state);
                if let Some(index) = thread_index(&state, &thread_id) {
                    let thread = state.threads[index].clone();
                    events::emit(sink, events::THREAD_UPDATED, &thread);
                }
            }
        }
        ProviderEvent::ChildUpsert {
            id,
            parent,
            title,
            agent,
            status,
            activity,
        } => upsert_child(sink, &mut state, id, parent, title, agent, status, activity),
        ProviderEvent::ChildActivity {
            id,
            parent,
            title,
            agent,
            status,
            activity,
        } => {
            if state.subagents.contains_key(&parent) {
                return;
            }
            upsert_child(sink, &mut state, id, parent, title, agent, status, activity);
        }
        ProviderEvent::ToolItem { session, item } => {
            if is_builtin_tool_item(&item) || state.suppressed_tools.contains(&item.id) {
                state.suppressed_tools.insert(item.id);
                return;
            }
            if let Some(sub) = child_for(&state, &session) {
                end_acp_segment(&mut state, &sub.id);
                set_subagent_status(
                    sink,
                    &mut state,
                    &sub.id,
                    "running",
                    Some("Running tool".to_string()),
                );
                append_subagent_item(sink, &mut state, &sub, *item);
            } else if let Some(thread_id) = thread_for(&state, &session) {
                end_acp_segment(&mut state, &thread_id);
                upsert_item(sink, &mut state, &thread_id, *item);
            }
        }
        ProviderEvent::ToolUpdate { session, tool } => {
            let builtin = tool
                .name
                .as_deref()
                .or(tool.title.as_deref())
                .is_some_and(is_builtin_tool_name);
            if builtin || state.suppressed_tools.contains(&tool.id) {
                state.suppressed_tools.insert(tool.id);
                return;
            }
            if let Some(sub) = child_for(&state, &session) {
                let item_id = format!("{}:{}", sub.id, tool.id);
                let existing = state
                    .items
                    .get(&sub.thread_id)
                    .and_then(|items| items.iter().find(|item| item.id == item_id))
                    .cloned();
                let run_id = active_run_id(&state, &sub.thread_id).unwrap_or_default();
                let mut item = existing.unwrap_or_else(|| {
                    tool_item(
                        tool.id.clone(),
                        Some("tool".to_string()),
                        "running".to_string(),
                        None,
                        None,
                    )
                });
                apply_tool_update(&mut item, &tool);
                item.id = tool.id.clone();
                item.run_id = run_id;
                let status = item.status.clone().unwrap_or_else(|| "running".to_string());
                append_subagent_item(sink, &mut state, &sub, item);
                if status == "running" {
                    set_subagent_status(
                        sink,
                        &mut state,
                        &sub.id,
                        "running",
                        Some("Running tool".to_string()),
                    );
                }
            } else if let Some(thread_id) = thread_for(&state, &session) {
                let existing = state
                    .items
                    .get(&thread_id)
                    .and_then(|items| items.iter().find(|item| item.id == tool.id))
                    .cloned();
                let run_id = active_run_id(&state, &thread_id).unwrap_or_default();
                let mut item = existing.unwrap_or_else(|| {
                    tool_item(
                        tool.id.clone(),
                        Some("tool".to_string()),
                        "running".to_string(),
                        None,
                        None,
                    )
                });
                apply_tool_update(&mut item, &tool);
                item.run_id = run_id;
                upsert_item(sink, &mut state, &thread_id, item);
            }
        }
        ProviderEvent::Plan { session, text } => {
            let run_id = active_run_id(&state, &session).unwrap_or_default();
            let item = AgentItem {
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
                attachments: None,
                context: None,
                hidden: false,
                created_at: iso_now(),
            };
            if let Some(sub) = child_for(&state, &session) {
                append_subagent_item(sink, &mut state, &sub, item);
            } else if let Some(thread_id) = thread_for(&state, &session) {
                upsert_item(sink, &mut state, &thread_id, item);
            }
        }
        ProviderEvent::CodexApproval {
            session,
            request_id,
            raw_id,
            title,
            detail,
            action,
            resources,
            provider_session,
        } => {
            let Some(thread_id) = thread_for(&state, &session) else {
                return;
            };
            let child = child_for(&state, &session);
            let approval = AgentApproval {
                id: new_id("approval"),
                thread_id: thread_id.clone(),
                run_id: active_run_id(&state, &thread_id).unwrap_or_default(),
                provider_request_id: request_id,
                title,
                detail,
                action,
                resources,
                decision: None,
                subagent_id: child.as_ref().map(|entry| entry.id.clone()),
                provider_session_id: Some(provider_session),
                source_title: child.as_ref().map(|entry| entry.title.clone()),
                created_at: iso_now(),
                resolved_at: None,
            };
            let approval_id = approval.id.clone();
            if request_approval(sink, &mut state, approval, false) {
                state.codex_requests.insert(approval_id, raw_id);
            }
        }
        ProviderEvent::AcpApproval {
            session,
            request_id,
            raw_id,
            options,
            title,
            detail,
            action,
            resources,
            provider_session,
        } => {
            let Some(thread_id) = thread_for(&state, &session) else {
                return;
            };
            let child = child_for(&state, &session);
            let approval = AgentApproval {
                id: new_id("approval"),
                thread_id: thread_id.clone(),
                run_id: active_run_id(&state, &thread_id).unwrap_or_default(),
                provider_request_id: request_id,
                title,
                detail,
                action,
                resources,
                decision: None,
                subagent_id: child.as_ref().map(|entry| entry.id.clone()),
                provider_session_id: Some(provider_session),
                source_title: child.as_ref().map(|entry| entry.title.clone()),
                created_at: iso_now(),
                resolved_at: None,
            };
            let approval_id = approval.id.clone();
            if request_approval(sink, &mut state, approval, true) {
                state
                    .acp_requests
                    .insert(approval_id, AcpApprovalRequest { raw_id, options });
            }
        }
        ProviderEvent::CodexQuestion {
            session,
            request_id,
            raw_id,
            prompts,
        } => {
            let Some(thread_id) = thread_for(&state, &session) else {
                return;
            };
            let child = child_for(&state, &session);
            let question = AgentQuestion {
                id: new_id("question"),
                thread_id: thread_id.clone(),
                run_id: active_run_id(&state, &thread_id).unwrap_or_default(),
                provider_request_id: request_id,
                questions: prompts,
                answers: None,
                status: "pending".to_string(),
                source_subagent_id: child.as_ref().map(|entry| entry.id.clone()),
                source_title: child.as_ref().map(|entry| entry.title.clone()),
                driver: Some("codex".to_string()),
                created_at: iso_now(),
            };
            let question_id = question.id.clone();
            if request_question(sink, &mut state, question, false) {
                state.codex_questions.insert(question_id, raw_id);
            }
        }
        ProviderEvent::AcpQuestion {
            session,
            request_id,
            raw_id,
            prompts,
            custom,
        } => {
            let Some(thread_id) = thread_for(&state, &session) else {
                return;
            };
            let child = child_for(&state, &session);
            let driver =
                driver_for_thread(&state, &thread_id).map(|driver| driver.as_str().to_string());
            let question = AgentQuestion {
                id: new_id("question"),
                thread_id: thread_id.clone(),
                run_id: active_run_id(&state, &thread_id).unwrap_or_default(),
                provider_request_id: request_id,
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
            let question_id = question.id.clone();
            if request_question(sink, &mut state, question, false) {
                state.acp_questions.insert(question_id, stored);
            }
        }
    }
}

#[allow(clippy::too_many_arguments)]
fn upsert_child(
    sink: &dyn events::EventSink,
    state: &mut AgentState,
    id: String,
    parent: String,
    title: Option<String>,
    agent: Option<String>,
    status: String,
    activity: Option<String>,
) {
    let parent_sub = state.subagents.get(&parent).cloned();
    let Some(thread_id) = parent_sub
        .as_ref()
        .map(|entry| entry.thread_id.clone())
        .or_else(|| thread_for_session(state, &parent))
        .or_else(|| acp_session_thread(&state.acp_sessions, &parent))
    else {
        return;
    };
    let existing = state.subagents.get(&id).cloned();
    let title = title
        .filter(|title| !title.trim().is_empty())
        .or_else(|| existing.as_ref().map(|entry| entry.title.clone()))
        .or_else(|| agent.clone())
        .unwrap_or_else(|| "Subagent".to_string());
    let subagent = AgentSubagent {
        id,
        thread_id,
        parent_subagent_id: parent_sub.map(|entry| entry.id),
        title,
        agent: agent.or_else(|| existing.as_ref().and_then(|entry| entry.agent.clone())),
        status,
        last_activity: activity.or_else(|| {
            existing
                .as_ref()
                .and_then(|entry| entry.last_activity.clone())
        }),
        started_at: String::new(),
        updated_at: String::new(),
    };
    upsert_subagent(sink, state, subagent);
}

fn acp_message_item_id(id: &str, thought: bool) -> String {
    if thought {
        format!("acp-{id}-thought")
    } else {
        format!("acp-{id}")
    }
}

fn apply_tool_update(item: &mut AgentItem, tool: &ToolUpdate) {
    if let Some(title) = tool.title.as_ref() {
        item.name = Some(title.clone());
    } else if let Some(name) = tool.name.as_ref() {
        item.name = Some(name.clone());
    }
    if let Some(status) = tool.status.as_deref() {
        item.status = Some(acp_tool_status(status).to_string());
    }
    if let Some(input) = tool.input.as_ref().filter(|value| !value.is_null()) {
        item.input = Some(input.clone());
    }
    if let Some(output) = tool.output.as_ref().filter(|value| !value.is_null()) {
        item.output = Some(output.clone());
    }
    if let Some(text) = tool.text.as_ref() {
        item.output = Some(Value::String(text.clone()));
    }
}

fn text_item(id: String, text: Option<&str>, reasoning: bool) -> AgentItem {
    AgentItem {
        id,
        run_id: String::new(),
        kind: "assistant".to_string(),
        text: if reasoning {
            None
        } else {
            text.map(str::to_string)
        },
        reasoning: reasoning.then(|| text.unwrap_or_default().to_string()),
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

fn tool_item(
    id: String,
    name: Option<String>,
    status: String,
    input: Option<Value>,
    output: Option<Value>,
) -> AgentItem {
    AgentItem {
        id,
        run_id: String::new(),
        kind: "tool".to_string(),
        text: None,
        reasoning: None,
        name,
        input,
        output,
        status: Some(status),
        message: None,
        subagent_id: None,
        attachments: None,
        context: None,
        hidden: false,
        created_at: iso_now(),
    }
}

fn info_item(run_id: String, text: &str) -> AgentItem {
    AgentItem {
        id: new_id("info"),
        run_id,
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

fn part_id(prefix: &str, message: &str, ordinal: u64) -> String {
    format!("{prefix}:{message}:{ordinal}")
}

fn provider_error(value: &Value) -> String {
    value
        .get("message")
        .and_then(Value::as_str)
        .or_else(|| value.as_str())
        .unwrap_or("The provider reported an error.")
        .to_string()
}

fn tool_output(content: &Value) -> Option<String> {
    content.as_array().map(|parts| {
        parts
            .iter()
            .filter_map(|part| part.get("text").and_then(Value::as_str))
            .collect::<Vec<_>>()
            .join("")
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::agent::manager::test_support::{terminal_test_state, RecordingSink};

    #[test]
    fn subagent_tool_update_reuses_initial_item() {
        let (mut state, root) = terminal_test_state("subagent-tool-update");
        state.subagents.insert(
            "child-session".into(),
            AgentSubagent {
                id: "child-1".into(),
                thread_id: "thread-1".into(),
                parent_subagent_id: None,
                title: "Child".into(),
                agent: None,
                status: "running".into(),
                last_activity: None,
                started_at: "now".into(),
                updated_at: "now".into(),
            },
        );
        let inner = Arc::new(Mutex::new(state));
        let sink = RecordingSink::new();
        reduce(
            &sink,
            &inner,
            ProviderEvent::ToolItem {
                session: "child-session".into(),
                item: Box::new(tool_item(
                    "tool-1".into(),
                    Some("Read".into()),
                    "running".into(),
                    None,
                    None,
                )),
            },
        );
        reduce(
            &sink,
            &inner,
            ProviderEvent::ToolUpdate {
                session: "child-session".into(),
                tool: ToolUpdate {
                    id: "tool-1".into(),
                    title: None,
                    name: Some("Read".into()),
                    status: Some("completed".into()),
                    input: None,
                    output: None,
                    text: Some("done".into()),
                },
            },
        );
        let state = inner.lock_or_recover();
        let items = state.items.get("thread-1").unwrap();
        assert_eq!(items.len(), 1);
        assert_eq!(items[0].id, "child-1:tool-1");
        assert_eq!(items[0].status.as_deref(), Some("success"));
        assert_eq!(items[0].output, Some(Value::String("done".into())));
        drop(state);
        let _ = std::fs::remove_dir_all(root);
    }
}
