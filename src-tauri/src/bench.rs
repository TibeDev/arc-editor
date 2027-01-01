use std::future::Future;
use std::io::{self, BufRead, Write};
use std::path::PathBuf;

use serde_json::{json, Value};
use tauri::{AppHandle, Manager};

use crate::agent::bench_usage;
use crate::agent::manager::{
    local_agent_approval_respond, local_agent_project_add, local_agent_project_set_trust,
    local_agent_provider_start, local_agent_question_reject, local_agent_thread_create,
    local_agent_thread_interrupt, local_agent_thread_open, local_agent_thread_send,
    local_agent_thread_set_model, local_agent_thread_set_permission_mode,
};
use crate::agent::types::{AgentAttachment, AgentModelRef};
use crate::agent::AgentManager;
use crate::process::ProcessManager;

fn respond(id: &Value, result: Result<Value, String>) {
    let payload = match result {
        Ok(result) => json!({ "id": id, "ok": true, "result": result }),
        Err(error) => json!({ "id": id, "ok": false, "error": error }),
    };
    let mut stdout = io::stdout().lock();
    let _ = serde_json::to_writer(&mut stdout, &payload);
    let _ = stdout.write_all(b"\n");
    let _ = stdout.flush();
}

fn block<F: Future>(future: F) -> F::Output {
    tauri::async_runtime::block_on(future)
}

fn parse_model(value: &Value) -> Result<Option<AgentModelRef>, String> {
    if value.is_null() {
        return Ok(None);
    }
    serde_json::from_value::<AgentModelRef>(value.clone())
        .map(Some)
        .map_err(|error| format!("Invalid model: {error}"))
}

fn command(app: &AppHandle, id: &Value, name: &str, params: &Value) {
    let result = match name {
        "hello" => {
            let manager = app.state::<AgentManager>();
            Ok(json!({
                "version": env!("CARGO_PKG_VERSION"),
                "capabilities": ["usage", "approvals", "projects", "threads"],
                "providers": crate::agent::manager::local_agent_provider_list(&manager),
            }))
        }
        "usage" => Ok(bench_usage::snapshot()),
        "efficiency_prefs_set" => {
            let prefs: crate::agent::types::AgentEfficiencyPrefs = match params
                .get("prefs")
                .cloned()
                .ok_or_else(|| "prefs is required".to_string())
                .and_then(|value| {
                    serde_json::from_value(value).map_err(|error| format!("Invalid prefs: {error}"))
                }) {
                Ok(prefs) => prefs,
                Err(error) => return respond(id, Err(error)),
            };
            let state = app.state::<AgentManager>();
            let updated =
                crate::agent::manager::agent_efficiency_prefs_set(app.clone(), state, prefs);
            Ok(serde_json::to_value(updated).unwrap_or(Value::Null))
        }
        "thread_policy_set" => {
            let thread_id = params
                .get("threadId")
                .and_then(Value::as_str)
                .unwrap_or_default()
                .to_string();
            let fresh_mode_override = params
                .get("freshModeOverride")
                .and_then(Value::as_str)
                .map(str::to_string);
            let fresh_threshold_override = params
                .get("freshThresholdOverride")
                .and_then(Value::as_u64)
                .map(|value| value as u8);
            let state = app.state::<AgentManager>();
            block(crate::agent::manager::agent_thread_policy_set(
                app.clone(),
                state,
                thread_id,
                fresh_mode_override,
                fresh_threshold_override,
            ))
            .map(|thread| json!(thread))
        }
        "model_list" => {
            let provider_id = params
                .get("providerInstanceId")
                .and_then(Value::as_str)
                .unwrap_or("opencode-default")
                .to_string();
            block(crate::agent::manager::agent_model_list(
                app.clone(),
                provider_id,
            ))
            .map(|models| json!(models))
        }
        "context_budget" => {
            let manager = app.state::<AgentManager>();
            let prefs = manager.lock_prefs_for_bench();
            Ok(crate::agent::context_budget::report(&prefs))
        }
        "project_add" => {
            let path = params
                .get("path")
                .and_then(Value::as_str)
                .ok_or_else(|| "path is required".to_string())
                .map(str::to_string);
            match path {
                Ok(path) => {
                    let manager = app.state::<AgentManager>();
                    let added = block(local_agent_project_add(app, &manager, path));
                    match added {
                        Ok(project) => {
                            if params
                                .get("trusted")
                                .and_then(Value::as_bool)
                                .unwrap_or(true)
                            {
                                block(local_agent_project_set_trust(
                                    app,
                                    &manager,
                                    project.id.clone(),
                                    true,
                                ))
                                .map(|project| json!(project))
                            } else {
                                Ok(json!(project))
                            }
                        }
                        Err(error) => Err(error),
                    }
                }
                Err(error) => Err(error),
            }
        }
        "provider_start" => {
            let provider = params
                .get("providerInstanceId")
                .and_then(Value::as_str)
                .map(str::to_string);
            let manager = app.state::<AgentManager>();
            block(local_agent_provider_start(&manager, app, provider)).map(|status| json!(status))
        }
        "provider_stop" => {
            let manager = app.state::<AgentManager>();
            let processes = app.state::<ProcessManager>();
            block(crate::agent::manager::local_agent_provider_stop(
                app, &manager, &processes,
            ))
            .map(|status| json!(status))
        }
        "thread_create" => {
            let project_id = params
                .get("projectId")
                .and_then(Value::as_str)
                .unwrap_or_default()
                .to_string();
            let provider = params
                .get("providerInstanceId")
                .and_then(Value::as_str)
                .unwrap_or_default()
                .to_string();
            let model = match parse_model(params.get("model").unwrap_or(&Value::Null)) {
                Ok(model) => model,
                Err(error) => return respond(id, Err(error)),
            };
            let manager = app.state::<AgentManager>();
            let thread = block(local_agent_thread_create(
                app, &manager, project_id, provider, model, None,
            ));
            match thread {
                Ok(thread) => {
                    if let Some(mode) = params.get("permissionMode").and_then(Value::as_str) {
                        let _ = block(local_agent_thread_set_permission_mode(
                            app,
                            &manager,
                            thread.id.clone(),
                            mode.to_string(),
                        ));
                    }
                    Ok(json!(thread))
                }
                Err(error) => Err(error),
            }
        }
        "thread_open" => {
            let thread_id = params
                .get("threadId")
                .and_then(Value::as_str)
                .unwrap_or_default()
                .to_string();
            let manager = app.state::<AgentManager>();
            block(local_agent_thread_open(app, &manager, thread_id)).map(|detail| json!(detail))
        }
        "thread_send" => {
            let thread_id = params
                .get("threadId")
                .and_then(Value::as_str)
                .unwrap_or_default()
                .to_string();
            let text = params
                .get("text")
                .and_then(Value::as_str)
                .unwrap_or_default()
                .to_string();
            let model = match parse_model(params.get("model").unwrap_or(&Value::Null)) {
                Ok(model) => model,
                Err(error) => return respond(id, Err(error)),
            };
            let attachments = match params.get("attachments") {
                None | Some(Value::Null) => None,
                Some(value) => {
                    match serde_json::from_value::<Vec<AgentAttachment>>(value.clone()) {
                        Ok(attachments) => Some(attachments),
                        Err(error) => {
                            return respond(id, Err(format!("Invalid attachments: {error}")))
                        }
                    }
                }
            };
            let manager = app.state::<AgentManager>();
            block(local_agent_thread_send(
                app,
                &manager,
                thread_id,
                text,
                model,
                attachments,
                None,
            ))
            .map(|run_id| json!({ "runId": run_id }))
        }
        "thread_interrupt" => {
            let thread_id = params
                .get("threadId")
                .and_then(Value::as_str)
                .unwrap_or_default()
                .to_string();
            let manager = app.state::<AgentManager>();
            block(local_agent_thread_interrupt(app, &manager, thread_id)).map(|_| json!({}))
        }
        "thread_set_model" => {
            let thread_id = params
                .get("threadId")
                .and_then(Value::as_str)
                .unwrap_or_default()
                .to_string();
            let model = match parse_model(params.get("model").unwrap_or(&Value::Null)) {
                Ok(model) => model,
                Err(error) => return respond(id, Err(error)),
            };
            let manager = app.state::<AgentManager>();
            block(local_agent_thread_set_model(
                app, &manager, thread_id, model,
            ))
            .map(|thread| json!(thread))
        }
        "approval_respond" => {
            let approval_id = params
                .get("approvalId")
                .and_then(Value::as_str)
                .unwrap_or_default()
                .to_string();
            let decision = params
                .get("decision")
                .and_then(Value::as_str)
                .unwrap_or("once")
                .to_string();
            let feedback = params
                .get("feedback")
                .and_then(Value::as_str)
                .map(str::to_string);
            let manager = app.state::<AgentManager>();
            block(local_agent_approval_respond(
                app,
                &manager,
                approval_id,
                decision,
                feedback,
            ))
            .map(|_| json!({}))
        }
        "question_reject" => {
            let question_id = params
                .get("questionId")
                .and_then(Value::as_str)
                .unwrap_or_default()
                .to_string();
            let manager = app.state::<AgentManager>();
            block(local_agent_question_reject(app, &manager, question_id)).map(|_| json!({}))
        }
        "shutdown" => {
            if let Some(manager) = app.try_state::<AgentManager>() {
                manager.flush_transcripts();
            }
            if let Some(processes) = app.try_state::<ProcessManager>() {
                processes.shutdown();
            }
            let handle = app.clone();
            std::thread::spawn(move || {
                std::thread::sleep(std::time::Duration::from_millis(50));
                handle.exit(0);
            });
            Ok(json!({}))
        }
        other => Err(format!("Unknown bench command: {other}")),
    };
    respond(id, result);
}

fn command_loop(app: AppHandle) {
    let stdin = io::stdin();
    for line in stdin.lock().lines().map_while(Result::ok) {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let request: Value = match serde_json::from_str(trimmed) {
            Ok(value) => value,
            Err(error) => {
                respond(&Value::Null, Err(format!("Invalid request JSON: {error}")));
                continue;
            }
        };
        let id = request.get("id").cloned().unwrap_or(Value::Null);
        let Some(name) = request.get("cmd").and_then(Value::as_str) else {
            respond(&id, Err("cmd is required".to_string()));
            continue;
        };
        let params = request.get("params").cloned().unwrap_or_else(|| json!({}));
        if name == "shutdown" {
            command(&app, &id, name, &params);
            return;
        }
        command(&app, &id, name, &params);
    }
}

pub fn run() {
    let data_dir = std::env::var_os("ARC_AGENT_BENCH_DATA")
        .map(PathBuf::from)
        .unwrap_or_else(|| std::env::temp_dir().join("arc-agent-bench-data"));
    let mut context = tauri::generate_context!();
    context.config_mut().app.windows.clear();
    let app = tauri::Builder::default()
        .manage(ProcessManager::default())
        .setup(move |app| {
            crate::start_tool_path_capture();
            let manager = AgentManager::new_for_bench(app.handle(), data_dir.clone())
                .map_err(|error| format!("Could not start bench manager: {error}"))?;
            manager.bench_disable_notifications();
            app.manage(manager);
            let handle = app.handle().clone();
            std::thread::Builder::new()
                .name("arc-agent-bench".to_string())
                .spawn(move || command_loop(handle))
                .map_err(|error| format!("Could not start bench loop: {error}"))?;
            Ok(())
        })
        .build(context)
        .expect("error while starting Arc bench runner");
    app.run(|app_handle, event| {
        if let tauri::RunEvent::Exit = event {
            if let Some(agent) = app_handle.try_state::<AgentManager>() {
                agent.flush_transcripts();
            }
            if let Some(processes) = app_handle.try_state::<ProcessManager>() {
                processes.shutdown();
            }
        }
    });
}
