use crate::agent::manager;
use crate::agent::types::{
    AgentAttachment, AgentContextAttachment, AgentModelRef, AgentSidebarEntry,
};
use crate::agent::AgentManager;
use crate::peer::graph::SourceCatalog;
use crate::peer::ids;
use crate::process::ProcessManager;
use crate::remote::RemoteState;
use serde_json::Value;
use tauri::{AppHandle, Manager};

fn local_manager(app: &AppHandle) -> &AgentManager {
    app.state::<AgentManager>().inner()
}

pub(crate) fn local_environment_id(app: &AppHandle) -> String {
    app.try_state::<RemoteState>()
        .map(|state| state.peer().local_env.clone())
        .unwrap_or_default()
}

fn value<T: serde::Serialize>(result: Result<T, String>) -> Result<Value, String> {
    serde_json::to_value(result?).map_err(|error| error.to_string())
}

fn list_value<T: serde::Serialize>(items: Vec<T>) -> Result<Value, String> {
    serde_json::to_value(items).map_err(|error| error.to_string())
}

fn missing(name: &str) -> String {
    format!("Missing parameter: {name}")
}

fn req_str(params: &Value, name: &str) -> Result<String, String> {
    params
        .get(name)
        .and_then(Value::as_str)
        .map(str::to_string)
        .ok_or_else(|| missing(name))
}

fn opt_str(params: &Value, name: &str) -> Option<String> {
    params
        .get(name)
        .and_then(Value::as_str)
        .filter(|value| !value.is_empty())
        .map(str::to_string)
}

fn req_bool(params: &Value, name: &str) -> Result<bool, String> {
    params
        .get(name)
        .and_then(Value::as_bool)
        .ok_or_else(|| missing(name))
}

fn opt_model(params: &Value, name: &str) -> Result<Option<AgentModelRef>, String> {
    match params.get(name) {
        None | Some(Value::Null) => Ok(None),
        Some(value) => serde_json::from_value(value.clone())
            .map(Some)
            .map_err(|_| format!("Invalid parameter: {name}")),
    }
}

fn opt_attachments(params: &Value, name: &str) -> Result<Option<Vec<AgentAttachment>>, String> {
    match params.get(name) {
        None | Some(Value::Null) => Ok(None),
        Some(value) => serde_json::from_value(value.clone())
            .map(Some)
            .map_err(|_| format!("Invalid parameter: {name}")),
    }
}

fn opt_context(params: &Value, name: &str) -> Result<Option<Vec<AgentContextAttachment>>, String> {
    match params.get(name) {
        None | Some(Value::Null) => Ok(None),
        Some(value) => serde_json::from_value(value.clone())
            .map(Some)
            .map_err(|_| format!("Invalid parameter: {name}")),
    }
}

pub(crate) fn local_catalog(app: &AppHandle, owner: &str) -> SourceCatalog {
    let manager = local_manager(app);
    let projects = list_value(manager::local_agent_project_list(manager)).unwrap_or_default();
    let threads = list_value(manager::local_agent_thread_list(manager, None)).unwrap_or_default();
    let projects = match projects {
        Value::Array(items) => items
            .into_iter()
            .map(|item| ids::qualify_project(item, owner))
            .collect(),
        _ => Vec::new(),
    };
    let threads = match threads {
        Value::Array(items) => items
            .into_iter()
            .map(|item| ids::qualify_thread_summary(item, owner))
            .collect(),
        _ => Vec::new(),
    };
    SourceCatalog {
        source_id: owner.to_string(),
        name: app
            .try_state::<RemoteState>()
            .map(|state| state.peer().local_name().to_string())
            .unwrap_or_else(|| owner.to_string()),
        projects,
        threads,
        seq: 0,
    }
}

pub(crate) async fn execute_local(
    app: &AppHandle,
    method: &str,
    params: Value,
    qualify_owner: Option<&str>,
) -> Result<Value, String> {
    let manager = local_manager(app);
    let result = match method {
        "agent_project_list" => list_value(manager::local_agent_project_list(manager)),
        "agent_project_add" => {
            let path = req_str(&params, "path")?;
            value(manager::local_agent_project_add(app, manager, path).await)
        }
        "agent_project_remove" => {
            let project_id = req_str(&params, "projectId")?;
            value(manager::local_agent_project_remove(app, manager, project_id).await)
        }
        "agent_project_set_trust" => {
            let project_id = req_str(&params, "projectId")?;
            let trusted = req_bool(&params, "trusted")?;
            value(manager::local_agent_project_set_trust(app, manager, project_id, trusted).await)
        }
        "agent_folder_list" => {
            let project_id = opt_str(&params, "projectId");
            list_value(manager::local_agent_folder_list(manager, project_id))
        }
        "agent_folder_create" => {
            let project_id = req_str(&params, "projectId")?;
            let name = req_str(&params, "name")?;
            value(manager::local_agent_folder_create(
                app, manager, project_id, name,
            ))
        }
        "agent_folder_rename" => {
            let folder_id = req_str(&params, "folderId")?;
            let name = req_str(&params, "name")?;
            value(manager::local_agent_folder_rename(
                app, manager, folder_id, name,
            ))
        }
        "agent_folder_delete" => {
            let folder_id = req_str(&params, "folderId")?;
            value(manager::local_agent_folder_delete(app, manager, folder_id))
        }
        "agent_sidebar_order" => {
            let project_id = req_str(&params, "projectId")?;
            let entries: Vec<AgentSidebarEntry> = serde_json::from_value(
                params
                    .get("entries")
                    .cloned()
                    .unwrap_or(Value::Array(Vec::new())),
            )
            .map_err(|_| "Invalid parameter: entries".to_string())?;
            value(manager::local_agent_sidebar_order(
                app, manager, project_id, entries,
            ))
        }
        "agent_provider_list" => list_value(manager::local_agent_provider_list(manager)),
        "agent_provider_status" => value(Ok(manager::local_agent_provider_status(manager))),
        "agent_provider_detect" => {
            let refresh = params.get("refresh").and_then(Value::as_bool);
            value(manager::local_agent_provider_detect(manager, app, refresh).await)
        }
        "agent_provider_start" => {
            let provider_id = opt_str(&params, "providerInstanceId");
            value(manager::local_agent_provider_start(manager, app, provider_id).await)
        }
        "agent_provider_stop" => {
            let processes = app.state::<ProcessManager>();
            value(manager::local_agent_provider_stop(app, manager, &processes).await)
        }
        "agent_provider_restart" => {
            let provider_id = opt_str(&params, "providerInstanceId");
            value(manager::local_agent_provider_restart(manager, app, provider_id).await)
        }
        "agent_thread_list" => {
            let project_id = opt_str(&params, "projectId");
            list_value(manager::local_agent_thread_list(manager, project_id))
        }
        "agent_thread_create" => {
            let project_id = req_str(&params, "projectId")?;
            let provider_id = req_str(&params, "providerInstanceId")?;
            let model = opt_model(&params, "model")?;
            let folder_id = opt_str(&params, "folderId");
            value(
                manager::local_agent_thread_create(
                    app,
                    manager,
                    project_id,
                    provider_id,
                    model,
                    folder_id,
                )
                .await,
            )
        }
        "agent_thread_open" => {
            let thread_id = req_str(&params, "threadId")?;
            value(manager::local_agent_thread_open(app, manager, thread_id).await)
        }
        "agent_subagent_open" => {
            let subagent_id = req_str(&params, "subagentId")?;
            value(manager::local_agent_subagent_open(manager, subagent_id))
        }
        "agent_thread_rename" => {
            let thread_id = req_str(&params, "threadId")?;
            let title = req_str(&params, "title")?;
            value(manager::local_agent_thread_rename(app, manager, thread_id, title).await)
        }
        "agent_thread_set_model" => {
            let thread_id = req_str(&params, "threadId")?;
            let model = opt_model(&params, "model")?;
            value(manager::local_agent_thread_set_model(app, manager, thread_id, model).await)
        }
        "agent_thread_set_permission_mode" => {
            let thread_id = req_str(&params, "threadId")?;
            let mode = req_str(&params, "mode")?;
            value(
                manager::local_agent_thread_set_permission_mode(app, manager, thread_id, mode)
                    .await,
            )
        }
        "agent_thread_set_provider" => {
            let thread_id = req_str(&params, "threadId")?;
            let provider_id = req_str(&params, "providerInstanceId")?;
            value(
                manager::local_agent_thread_set_provider(app, manager, thread_id, provider_id)
                    .await,
            )
        }
        "agent_thread_archive" => {
            let thread_id = req_str(&params, "threadId")?;
            let archived = req_bool(&params, "archived")?;
            value(manager::local_agent_thread_archive(app, manager, thread_id, archived).await)
        }
        "agent_thread_close" => {
            let thread_id = req_str(&params, "threadId")?;
            let closed = req_bool(&params, "closed")?;
            value(manager::local_agent_thread_close(app, manager, thread_id, closed).await)
        }
        "agent_thread_move" => {
            let thread_id = req_str(&params, "threadId")?;
            let project_id = req_str(&params, "projectId")?;
            let folder_id = opt_str(&params, "folderId");
            value(
                manager::local_agent_thread_move(app, manager, thread_id, project_id, folder_id)
                    .await,
            )
        }
        "agent_thread_delete" => {
            let thread_id = req_str(&params, "threadId")?;
            value(manager::local_agent_thread_delete(app, manager, thread_id).await)
        }
        "agent_thread_send" => {
            let thread_id = req_str(&params, "threadId")?;
            let text = req_str(&params, "text")?;
            let model = opt_model(&params, "model")?;
            let attachments = opt_attachments(&params, "attachments")?;
            let context = opt_context(&params, "context")?;
            value(
                manager::local_agent_thread_send(
                    app,
                    manager,
                    thread_id,
                    text,
                    model,
                    attachments,
                    context,
                )
                .await,
            )
        }
        "agent_thread_interrupt" => {
            let thread_id = req_str(&params, "threadId")?;
            value(manager::local_agent_thread_interrupt(app, manager, thread_id).await)
        }
        "agent_thread_policy_set" => {
            let thread_id = req_str(&params, "threadId")?;
            let fresh_mode_override = opt_str(&params, "freshModeOverride");
            let fresh_threshold_override = params
                .get("freshThresholdOverride")
                .and_then(Value::as_u64)
                .map(|value| value as u8);
            value(
                manager::agent_thread_policy_set(
                    app.clone(),
                    app.state::<AgentManager>(),
                    thread_id,
                    fresh_mode_override,
                    fresh_threshold_override,
                )
                .await,
            )
        }
        "agent_thread_fresh_session" => {
            let thread_id = req_str(&params, "threadId")?;
            value(
                manager::agent_thread_fresh_session(
                    app.clone(),
                    app.state::<AgentManager>(),
                    thread_id,
                )
                .await,
            )
        }
        "agent_efficiency_prefs_get" => value(Ok(manager::agent_efficiency_prefs_get(
            app.state::<AgentManager>(),
        ))),
        "agent_efficiency_prefs_set" => {
            let prefs = params
                .get("prefs")
                .cloned()
                .ok_or_else(|| "Missing parameter: prefs".to_string())
                .and_then(|value| {
                    serde_json::from_value(value)
                        .map_err(|_| "Invalid parameter: prefs".to_string())
                })?;
            value(Ok(manager::agent_efficiency_prefs_set(
                app.clone(),
                app.state::<AgentManager>(),
                prefs,
            )))
        }
        "agent_tools_status" => value(Ok(manager::agent_tools_status(app.state::<AgentManager>()))),
        "agent_tool_set_enabled" => {
            let tool_id = req_str(&params, "toolId")?;
            let enabled = req_bool(&params, "enabled")?;
            value(manager::agent_tool_set_enabled(
                app.clone(),
                app.state::<AgentManager>(),
                tool_id,
                enabled,
            ))
        }
        "agent_model_list" => {
            let provider_id = req_str(&params, "providerInstanceId")?;
            value(manager::local_agent_model_list(manager, app, provider_id).await)
        }
        "agent_model_cache" => value(Ok(manager::local_agent_model_cache(manager))),
        "agent_agent_list" => {
            let provider_id = req_str(&params, "providerInstanceId")?;
            value(manager::local_agent_agent_list(manager, app, provider_id).await)
        }
        "agent_command_list" => {
            let provider_id = req_str(&params, "providerInstanceId")?;
            value(manager::local_agent_command_list(manager, app, provider_id).await)
        }
        "agent_skill_list" => {
            let provider_id = req_str(&params, "providerInstanceId")?;
            value(manager::local_agent_skill_list(manager, app, provider_id).await)
        }
        "agent_approval_respond" => {
            let approval_id = req_str(&params, "approvalId")?;
            let decision = req_str(&params, "decision")?;
            let feedback = opt_str(&params, "feedback");
            value(
                manager::local_agent_approval_respond(
                    app,
                    manager,
                    approval_id,
                    decision,
                    feedback,
                )
                .await,
            )
        }
        "agent_question_respond" => {
            let question_id = req_str(&params, "questionId")?;
            let answers = params.get("answers").cloned().unwrap_or(Value::Null);
            value(manager::local_agent_question_respond(app, manager, question_id, answers).await)
        }
        "agent_question_reject" => {
            let question_id = req_str(&params, "questionId")?;
            value(manager::local_agent_question_reject(app, manager, question_id).await)
        }
        "agent_reconcile" => value(manager::local_agent_reconcile(app, manager).await),
        "agent_computers" => {
            let app_state = app.state::<RemoteState>();
            value(Ok(app_state.peer().computers(false)))
        }
        _ => Err(format!("Unknown remote method: {method}")),
    }?;
    Ok(match qualify_owner {
        Some(owner) => ids::qualify_rpc_response(method, result, owner),
        None => result,
    })
}

fn target_source(app: &AppHandle, params: &Value) -> Result<Option<String>, String> {
    let local = local_environment_id(app);
    if let Some(source) = opt_str(params, "source") {
        if source == local || source == "local" {
            return Ok(None);
        }
        return Ok(Some(source));
    }
    let sources = ids::sources_in_params(&local, params);
    let mut sources: Vec<String> = sources.into_iter().collect();
    sources.sort();
    if sources.len() > 1 {
        return Err("Items from different computers cannot be combined in one action.".to_string());
    }
    if let Some(source) = sources.pop() {
        return Ok(Some(source));
    }
    Ok(None)
}

fn merged_projects(app: &AppHandle) -> Result<Value, String> {
    let manager = local_manager(app);
    let mut projects = list_value(manager::local_agent_project_list(manager))?;
    let runtime = app.try_state::<RemoteState>().map(|state| state.peer());
    if let Some(runtime) = runtime {
        if let Some(items) = projects.as_array_mut() {
            for catalog in runtime.visible_catalogs(false) {
                items.extend(catalog.projects);
            }
        }
    }
    Ok(projects)
}

fn merged_threads(app: &AppHandle, project_id: Option<String>) -> Result<Value, String> {
    let manager = local_manager(app);
    let has_project = project_id.is_some();
    let mut threads = list_value(manager::local_agent_thread_list(manager, project_id))?;
    if !has_project {
        if let Some(runtime) = app.try_state::<RemoteState>().map(|state| state.peer()) {
            if let Some(items) = threads.as_array_mut() {
                for catalog in runtime.visible_catalogs(false) {
                    items.extend(catalog.threads);
                }
            }
        }
    }
    Ok(threads)
}

pub(crate) async fn default_dispatch(
    app: &AppHandle,
    method: &str,
    params: Value,
) -> Result<Value, String> {
    let local = local_environment_id(app);
    let source = target_source(app, &params)?;
    if let Some(source) = source {
        let runtime = match app.try_state::<RemoteState>() {
            Some(state) => state.peer(),
            None => return Err("Remote Development is not available.".to_string()),
        };
        let mut forward = params.clone();
        if let Value::Object(object) = &mut forward {
            object.remove("source");
        }
        return runtime.call_peer(&source, method, forward).await;
    }
    match method {
        "agent_project_list" => return merged_projects(app),
        "agent_thread_list" => {
            let project_id = opt_str(&params, "projectId");
            return merged_threads(app, project_id);
        }
        _ => {}
    }
    let cleaned = ids::strip_params(&local, params)?;
    execute_local(app, method, cleaned, None).await
}

pub(crate) async fn handle_peer_rpc(
    app: &AppHandle,
    owner: &str,
    method: &str,
    params: Value,
) -> Result<Value, String> {
    crate::remote::rpc::peer_method_allowed(method)?;
    let cleaned = ids::strip_params(owner, params)?;
    execute_local(app, method, cleaned, Some(owner)).await
}
