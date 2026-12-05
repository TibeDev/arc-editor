use super::*;
use crate::agent::opencode::form_questions;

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
            "session.step.ended" => opencode_context_usage(data.get("tokens")?)
                .map(|usage| ProviderEvent::Context { session, usage }),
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
                self.tools.insert(key, item.clone());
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
            "session.compaction.ended" => Some(ProviderEvent::Compacted { session }),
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
    Context {
        session: String,
        usage: AgentContextUsage,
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
                    "working"
                } else {
                    "idle"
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
                finish_run(sink, &mut state, &thread_id, "completed", None);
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
                finish_run(sink, &mut state, &thread_id, "failed", Some(message));
            }
        }
        ProviderEvent::Context { session, usage } => {
            if let Some(thread_id) = thread_for(&state, &session) {
                set_thread_context_usage(sink, &mut state, &thread_id, usage);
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
                        if crate::agent::opencode::reply_permission(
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
            }
        }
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
