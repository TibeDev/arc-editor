use crate::agent::types::{AgentAttachment, AgentModelRef};
use crate::peer::gateway;
use crate::peer::protocol::PeerOverview;
use crate::remote::RemoteState;
use serde_json::{json, Value};
use tauri::{AppHandle, Manager};

fn peer(app: &AppHandle) -> Arc<crate::peer::PeerRuntime> {
    app.state::<RemoteState>().peer()
}

use std::sync::Arc;

#[tauri::command]
pub fn peer_overview(app: AppHandle) -> PeerOverview {
    peer(&app).overview()
}

#[tauri::command(async)]
pub async fn peer_request(app: AppHandle, environment_id: String) -> Result<(), String> {
    peer(&app).request_candidate(&environment_id).await
}

#[tauri::command(async)]
pub async fn peer_approve(app: AppHandle, environment_id: String) -> Result<(), String> {
    peer(&app).approve_request(&environment_id).await
}

#[tauri::command]
pub fn peer_reject(app: AppHandle, environment_id: String) {
    peer(&app).reject_request(&environment_id);
}

#[tauri::command(async)]
pub async fn peer_join(app: AppHandle, link: String) -> Result<(), String> {
    peer(&app).join_link(&link).await
}

#[tauri::command(async)]
pub async fn peer_disconnect(app: AppHandle, environment_id: String) {
    peer(&app).disconnect(&environment_id).await;
}

#[tauri::command]
pub fn peer_hide(app: AppHandle, environment_id: String, hidden: bool) -> Result<(), String> {
    peer(&app).set_hidden(&environment_id, hidden)
}

#[tauri::command]
pub fn agent_computers(app: AppHandle, include_hidden: Option<bool>) -> Value {
    json!(peer(&app).computers(include_hidden.unwrap_or(false)))
}

#[tauri::command(async)]
pub async fn agent_project_list(app: AppHandle) -> Result<Value, String> {
    gateway::default_dispatch(&app, "agent_project_list", json!({})).await
}

#[tauri::command(async)]
pub async fn agent_project_add(app: AppHandle, path: String) -> Result<Value, String> {
    gateway::default_dispatch(&app, "agent_project_add", json!({ "path": path })).await
}

#[tauri::command(async)]
pub async fn agent_project_remove(app: AppHandle, project_id: String) -> Result<Value, String> {
    gateway::default_dispatch(
        &app,
        "agent_project_remove",
        json!({ "projectId": project_id }),
    )
    .await
}

#[tauri::command(async)]
pub async fn agent_project_set_trust(
    app: AppHandle,
    project_id: String,
    trusted: bool,
) -> Result<Value, String> {
    gateway::default_dispatch(
        &app,
        "agent_project_set_trust",
        json!({ "projectId": project_id, "trusted": trusted }),
    )
    .await
}

#[tauri::command(async)]
pub async fn agent_folder_list(
    app: AppHandle,
    project_id: Option<String>,
) -> Result<Value, String> {
    gateway::default_dispatch(
        &app,
        "agent_folder_list",
        json!({ "projectId": project_id }),
    )
    .await
}

#[tauri::command(async)]
pub async fn agent_folder_create(
    app: AppHandle,
    project_id: String,
    name: String,
) -> Result<Value, String> {
    gateway::default_dispatch(
        &app,
        "agent_folder_create",
        json!({ "projectId": project_id, "name": name }),
    )
    .await
}

#[tauri::command(async)]
pub async fn agent_folder_rename(
    app: AppHandle,
    folder_id: String,
    name: String,
) -> Result<Value, String> {
    gateway::default_dispatch(
        &app,
        "agent_folder_rename",
        json!({ "folderId": folder_id, "name": name }),
    )
    .await
}

#[tauri::command(async)]
pub async fn agent_folder_delete(app: AppHandle, folder_id: String) -> Result<Value, String> {
    gateway::default_dispatch(
        &app,
        "agent_folder_delete",
        json!({ "folderId": folder_id }),
    )
    .await
}

#[tauri::command(async)]
pub async fn agent_sidebar_order(
    app: AppHandle,
    project_id: String,
    entries: Value,
) -> Result<Value, String> {
    gateway::default_dispatch(
        &app,
        "agent_sidebar_order",
        json!({ "projectId": project_id, "entries": entries }),
    )
    .await
}

#[tauri::command(async)]
pub async fn agent_provider_list(app: AppHandle, source: Option<String>) -> Result<Value, String> {
    gateway::default_dispatch(&app, "agent_provider_list", json!({ "source": source })).await
}

#[tauri::command(async)]
pub async fn agent_provider_status(
    app: AppHandle,
    source: Option<String>,
) -> Result<Value, String> {
    gateway::default_dispatch(&app, "agent_provider_status", json!({ "source": source })).await
}

#[tauri::command(async)]
pub async fn agent_provider_detect(
    app: AppHandle,
    refresh: Option<bool>,
    source: Option<String>,
) -> Result<Value, String> {
    gateway::default_dispatch(
        &app,
        "agent_provider_detect",
        json!({ "refresh": refresh, "source": source }),
    )
    .await
}

#[tauri::command(async)]
pub async fn agent_provider_start(
    app: AppHandle,
    provider_instance_id: Option<String>,
    source: Option<String>,
) -> Result<Value, String> {
    gateway::default_dispatch(
        &app,
        "agent_provider_start",
        json!({ "providerInstanceId": provider_instance_id, "source": source }),
    )
    .await
}

#[tauri::command(async)]
pub async fn agent_provider_stop(app: AppHandle, source: Option<String>) -> Result<Value, String> {
    gateway::default_dispatch(&app, "agent_provider_stop", json!({ "source": source })).await
}

#[tauri::command(async)]
pub async fn agent_provider_restart(
    app: AppHandle,
    provider_instance_id: Option<String>,
    source: Option<String>,
) -> Result<Value, String> {
    gateway::default_dispatch(
        &app,
        "agent_provider_restart",
        json!({ "providerInstanceId": provider_instance_id, "source": source }),
    )
    .await
}

#[tauri::command(async)]
pub async fn agent_thread_list(
    app: AppHandle,
    project_id: Option<String>,
) -> Result<Value, String> {
    gateway::default_dispatch(
        &app,
        "agent_thread_list",
        json!({ "projectId": project_id }),
    )
    .await
}

#[tauri::command(async)]
pub async fn agent_thread_create(
    app: AppHandle,
    project_id: String,
    provider_instance_id: String,
    model: Option<AgentModelRef>,
    folder_id: Option<String>,
) -> Result<Value, String> {
    gateway::default_dispatch(
        &app,
        "agent_thread_create",
        json!({
            "projectId": project_id,
            "providerInstanceId": provider_instance_id,
            "model": model,
            "folderId": folder_id
        }),
    )
    .await
}

#[tauri::command(async)]
pub async fn agent_thread_open(app: AppHandle, thread_id: String) -> Result<Value, String> {
    gateway::default_dispatch(&app, "agent_thread_open", json!({ "threadId": thread_id })).await
}

#[tauri::command(async)]
pub async fn agent_subagent_open(app: AppHandle, subagent_id: String) -> Result<Value, String> {
    gateway::default_dispatch(
        &app,
        "agent_subagent_open",
        json!({ "subagentId": subagent_id }),
    )
    .await
}

#[tauri::command(async)]
pub async fn agent_thread_rename(
    app: AppHandle,
    thread_id: String,
    title: String,
) -> Result<Value, String> {
    gateway::default_dispatch(
        &app,
        "agent_thread_rename",
        json!({ "threadId": thread_id, "title": title }),
    )
    .await
}

#[tauri::command(async)]
pub async fn agent_thread_set_model(
    app: AppHandle,
    thread_id: String,
    model: Option<AgentModelRef>,
) -> Result<Value, String> {
    gateway::default_dispatch(
        &app,
        "agent_thread_set_model",
        json!({ "threadId": thread_id, "model": model }),
    )
    .await
}

#[tauri::command(async)]
pub async fn agent_thread_set_permission_mode(
    app: AppHandle,
    thread_id: String,
    mode: String,
) -> Result<Value, String> {
    gateway::default_dispatch(
        &app,
        "agent_thread_set_permission_mode",
        json!({ "threadId": thread_id, "mode": mode }),
    )
    .await
}

#[tauri::command(async)]
pub async fn agent_thread_set_provider(
    app: AppHandle,
    thread_id: String,
    provider_instance_id: String,
) -> Result<Value, String> {
    gateway::default_dispatch(
        &app,
        "agent_thread_set_provider",
        json!({ "threadId": thread_id, "providerInstanceId": provider_instance_id }),
    )
    .await
}

#[tauri::command(async)]
pub async fn agent_thread_archive(
    app: AppHandle,
    thread_id: String,
    archived: bool,
) -> Result<Value, String> {
    gateway::default_dispatch(
        &app,
        "agent_thread_archive",
        json!({ "threadId": thread_id, "archived": archived }),
    )
    .await
}

#[tauri::command(async)]
pub async fn agent_thread_close(
    app: AppHandle,
    thread_id: String,
    closed: bool,
) -> Result<Value, String> {
    gateway::default_dispatch(
        &app,
        "agent_thread_close",
        json!({ "threadId": thread_id, "closed": closed }),
    )
    .await
}

#[tauri::command(async)]
pub async fn agent_thread_move(
    app: AppHandle,
    thread_id: String,
    project_id: String,
    folder_id: Option<String>,
) -> Result<Value, String> {
    gateway::default_dispatch(
        &app,
        "agent_thread_move",
        json!({
            "threadId": thread_id,
            "projectId": project_id,
            "folderId": folder_id
        }),
    )
    .await
}

#[tauri::command(async)]
pub async fn agent_thread_delete(app: AppHandle, thread_id: String) -> Result<Value, String> {
    gateway::default_dispatch(
        &app,
        "agent_thread_delete",
        json!({ "threadId": thread_id }),
    )
    .await
}

#[tauri::command(async)]
pub async fn agent_thread_send(
    app: AppHandle,
    thread_id: String,
    text: String,
    model: Option<AgentModelRef>,
    attachments: Option<Vec<AgentAttachment>>,
) -> Result<Value, String> {
    gateway::default_dispatch(
        &app,
        "agent_thread_send",
        json!({
            "threadId": thread_id,
            "text": text,
            "model": model,
            "attachments": attachments,
        }),
    )
    .await
}

#[tauri::command(async)]
pub async fn agent_thread_interrupt(app: AppHandle, thread_id: String) -> Result<Value, String> {
    gateway::default_dispatch(
        &app,
        "agent_thread_interrupt",
        json!({ "threadId": thread_id }),
    )
    .await
}

#[tauri::command(async)]
pub async fn agent_model_list(
    app: AppHandle,
    provider_instance_id: String,
    source: Option<String>,
) -> Result<Value, String> {
    gateway::default_dispatch(
        &app,
        "agent_model_list",
        json!({ "providerInstanceId": provider_instance_id, "source": source }),
    )
    .await
}

#[tauri::command(async)]
pub async fn agent_model_cache(app: AppHandle, source: Option<String>) -> Result<Value, String> {
    gateway::default_dispatch(&app, "agent_model_cache", json!({ "source": source })).await
}

#[tauri::command(async)]
pub async fn agent_agent_list(
    app: AppHandle,
    provider_instance_id: String,
    source: Option<String>,
) -> Result<Value, String> {
    gateway::default_dispatch(
        &app,
        "agent_agent_list",
        json!({ "providerInstanceId": provider_instance_id, "source": source }),
    )
    .await
}

#[tauri::command(async)]
pub async fn agent_command_list(
    app: AppHandle,
    provider_instance_id: String,
    source: Option<String>,
) -> Result<Value, String> {
    gateway::default_dispatch(
        &app,
        "agent_command_list",
        json!({ "providerInstanceId": provider_instance_id, "source": source }),
    )
    .await
}

#[tauri::command(async)]
pub async fn agent_skill_list(
    app: AppHandle,
    provider_instance_id: String,
    source: Option<String>,
) -> Result<Value, String> {
    gateway::default_dispatch(
        &app,
        "agent_skill_list",
        json!({ "providerInstanceId": provider_instance_id, "source": source }),
    )
    .await
}

#[tauri::command(async)]
pub async fn agent_approval_respond(
    app: AppHandle,
    approval_id: String,
    decision: String,
    feedback: Option<String>,
) -> Result<Value, String> {
    gateway::default_dispatch(
        &app,
        "agent_approval_respond",
        json!({ "approvalId": approval_id, "decision": decision, "feedback": feedback }),
    )
    .await
}

#[tauri::command(async)]
pub async fn agent_question_respond(
    app: AppHandle,
    question_id: String,
    answers: Value,
) -> Result<Value, String> {
    gateway::default_dispatch(
        &app,
        "agent_question_respond",
        json!({ "questionId": question_id, "answers": answers }),
    )
    .await
}

#[tauri::command(async)]
pub async fn agent_question_reject(app: AppHandle, question_id: String) -> Result<Value, String> {
    gateway::default_dispatch(
        &app,
        "agent_question_reject",
        json!({ "questionId": question_id }),
    )
    .await
}

#[tauri::command(async)]
pub async fn agent_reconcile(app: AppHandle) -> Result<Value, String> {
    gateway::default_dispatch(&app, "agent_reconcile", json!({})).await
}
