use crate::agent::manager;
use crate::agent::types::AgentModelRef;
use crate::agent::AgentManager;
use crate::process::ProcessManager;
use crate::push::PushState;
use crate::remote::auth;
use crate::remote::Ctx;
use crate::WorkspaceState;
use serde::Serialize;
use serde_json::{json, Value};
use std::path::Path;
use tauri::Manager;

fn scope_for(method: &str) -> &'static str {
    match method {
        "remote_bootstrap"
        | "agent_project_list"
        | "agent_provider_list"
        | "agent_provider_status"
        | "agent_thread_list"
        | "agent_thread_open"
        | "agent_subagent_open"
        | "agent_model_list"
        | "agent_agent_list"
        | "agent_command_list"
        | "agent_skill_list"
        | "github_cli_status"
        | "github_list_repos"
        | "github_status" => "agents:read",
        "push_vapid_public" | "push_web_subscribe" | "push_device_register" => "agents:read",
        "push_web_unsubscribe" | "push_device_unregister" => "agents:admin",
        "agent_project_add"
        | "agent_project_remove"
        | "agent_project_set_trust"
        | "agent_provider_start"
        | "agent_provider_stop"
        | "agent_provider_restart"
        | "agent_reconcile" => "agents:admin",
        _ => "agents:operate",
    }
}

fn arg_str(params: &Value, key: &str) -> Result<String, String> {
    params
        .get(key)
        .and_then(Value::as_str)
        .map(str::to_string)
        .ok_or_else(|| format!("Missing parameter: {key}"))
}

fn opt_str(params: &Value, key: &str) -> Option<String> {
    params.get(key).and_then(Value::as_str).map(str::to_string)
}

fn arg_bool(params: &Value, key: &str) -> Result<bool, String> {
    params
        .get(key)
        .and_then(Value::as_bool)
        .ok_or_else(|| format!("Missing parameter: {key}"))
}

fn model_arg(params: &Value) -> Result<Option<AgentModelRef>, String> {
    match params.get("model") {
        None | Some(Value::Null) => Ok(None),
        Some(value) => serde_json::from_value(value.clone())
            .map(Some)
            .map_err(|error| error.to_string()),
    }
}

fn value<T: Serialize>(result: Result<T, String>) -> Result<Value, String> {
    let value = result?;
    serde_json::to_value(value).map_err(|error| error.to_string())
}

fn path_allowed(canonical: &Path, workspace: Option<&Path>, projects: &[String]) -> bool {
    if workspace.is_some_and(|workspace| canonical.starts_with(workspace)) {
        return true;
    }
    projects
        .iter()
        .any(|project| Path::new(project) == canonical)
}

fn project_path_allowed(ctx: &Ctx, canonical: &Path) -> bool {
    let workspace = ctx
        .app
        .state::<WorkspaceState>()
        .0
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .clone();
    let projects: Vec<String> = manager::agent_project_list(ctx.app.state::<AgentManager>())
        .into_iter()
        .map(|project| project.path)
        .collect();
    path_allowed(canonical, workspace.as_deref(), &projects)
}

async fn add_project(ctx: &Ctx, path: String) -> Result<Value, String> {
    let canonical = std::fs::canonicalize(path.trim())
        .map_err(|error| format!("Could not resolve project path: {error}"))?;
    if !project_path_allowed(ctx, &canonical) {
        return Err(
            "Remote project paths must be inside the current workspace or an existing project."
                .to_string(),
        );
    }
    value(
        manager::agent_project_add(
            ctx.app.clone(),
            ctx.app.state::<AgentManager>(),
            canonical.to_string_lossy().into_owned(),
        )
        .await,
    )
}

pub async fn dispatch(
    ctx: &Ctx,
    method: &str,
    params: Value,
    scopes: &[String],
) -> Result<Value, String> {
    if !scopes.iter().any(|scope| scope == scope_for(method)) {
        return Err("This session lacks permission for that action.".to_string());
    }
    let app = &ctx.app;
    match method {
        "remote_bootstrap" => Ok(crate::remote::bootstrap(ctx)),
        "push_vapid_public" => Ok(json!({
            "publicKey": app.state::<PushState>().vapid_public()?
        })),
        "push_web_subscribe" => value(app.state::<PushState>().web_subscribe(
            arg_str(&params, "endpoint")?,
            arg_str(&params, "p256dh")?,
            arg_str(&params, "auth")?,
        )),
        "push_web_unsubscribe" => value(
            app.state::<PushState>()
                .web_unsubscribe(&arg_str(&params, "endpoint")?),
        ),
        "push_device_register" => value(app.state::<PushState>().device_register(
            arg_str(&params, "token")?,
            arg_str(&params, "platform")?,
            opt_str(&params, "label").unwrap_or_default(),
        )),
        "push_device_unregister" => value(
            app.state::<PushState>()
                .device_unregister(&arg_str(&params, "token")?),
        ),
        "agent_project_list" => Ok(json!(manager::agent_project_list(
            app.state::<AgentManager>()
        ))),
        "agent_project_add" => add_project(ctx, arg_str(&params, "path")?).await,
        "github_status" => {
            let root = arg_str(&params, "root")?;
            let canonical = std::fs::canonicalize(root.trim())
                .map_err(|error| format!("Could not resolve project path: {error}"))?;
            if !project_path_allowed(ctx, &canonical) {
                return Err(
                    "Remote project paths must be inside the current workspace or an existing project."
                        .to_string(),
                );
            }
            value(crate::github_status(
                canonical.to_string_lossy().into_owned(),
            ))
        }
        "github_switch_branch" => {
            let root = arg_str(&params, "root")?;
            let canonical = std::fs::canonicalize(root.trim())
                .map_err(|error| format!("Could not resolve project path: {error}"))?;
            if !project_path_allowed(ctx, &canonical) {
                return Err(
                    "Remote project paths must be inside the current workspace or an existing project."
                        .to_string(),
                );
            }
            value(crate::github_switch_branch(
                canonical.to_string_lossy().into_owned(),
                arg_str(&params, "branch")?,
            ))
        }
        "github_cli_status" => Ok(json!(crate::github_cli_status())),
        "github_list_repos" => value(crate::github_list_repos()),
        "github_clone_repo" => {
            let root = ctx
                .app
                .state::<WorkspaceState>()
                .0
                .lock()
                .unwrap_or_else(|poisoned| poisoned.into_inner())
                .clone()
                .ok_or_else(|| "No workspace is open in Arc.".to_string())?;
            let slug = arg_str(&params, "slug")?;
            let cloned = crate::github_clone_repo(slug, Some(root.to_string_lossy().into_owned()))?;
            let canonical = std::fs::canonicalize(&cloned)
                .map_err(|error| format!("Could not resolve cloned path: {error}"))?;
            if !canonical.starts_with(&root) {
                return Err("Cloned repository is outside the workspace.".to_string());
            }
            add_project(ctx, canonical.to_string_lossy().into_owned()).await
        }
        "open_project_in_editor" => {
            let path = arg_str(&params, "path")?;
            let canonical = std::fs::canonicalize(path.trim())
                .map_err(|error| format!("Could not resolve project path: {error}"))?;
            if !project_path_allowed(ctx, &canonical) {
                return Err(
                    "Remote project paths must be inside the current workspace or an existing project."
                        .to_string(),
                );
            }
            value(crate::open_project_in_editor(
                canonical.to_string_lossy().into_owned(),
                arg_str(&params, "editor")?,
            ))
        }
        "agent_project_remove" => value(
            manager::agent_project_remove(
                app.clone(),
                app.state::<AgentManager>(),
                arg_str(&params, "projectId")?,
            )
            .await,
        ),
        "agent_project_set_trust" => value(
            manager::agent_project_set_trust(
                app.clone(),
                app.state::<AgentManager>(),
                arg_str(&params, "projectId")?,
                arg_bool(&params, "trusted")?,
            )
            .await,
        ),
        "agent_provider_list" => Ok(json!(manager::agent_provider_list(
            app.state::<AgentManager>()
        ))),
        "agent_provider_status" => Ok(json!(manager::agent_provider_status(
            app.state::<AgentManager>()
        ))),
        "agent_provider_start" => value(
            manager::agent_provider_start(
                app.clone(),
                app.state::<AgentManager>(),
                app.state::<ProcessManager>(),
                opt_str(&params, "providerInstanceId"),
            )
            .await,
        ),
        "agent_provider_stop" => value(
            manager::agent_provider_stop(
                app.clone(),
                app.state::<AgentManager>(),
                app.state::<ProcessManager>(),
            )
            .await,
        ),
        "agent_provider_restart" => value(
            manager::agent_provider_restart(
                app.clone(),
                app.state::<AgentManager>(),
                app.state::<ProcessManager>(),
                opt_str(&params, "providerInstanceId"),
            )
            .await,
        ),
        "agent_thread_list" => Ok(json!(manager::agent_thread_list(
            app.state::<AgentManager>(),
            opt_str(&params, "projectId"),
        ))),
        "agent_thread_create" => value(
            manager::agent_thread_create(
                app.clone(),
                app.state::<AgentManager>(),
                arg_str(&params, "projectId")?,
                arg_str(&params, "providerInstanceId")?,
                model_arg(&params)?,
            )
            .await,
        ),
        "agent_thread_open" => value(
            manager::agent_thread_open(
                app.clone(),
                app.state::<AgentManager>(),
                arg_str(&params, "threadId")?,
            )
            .await,
        ),
        "agent_subagent_open" => value(manager::agent_subagent_open(
            app.state::<AgentManager>(),
            arg_str(&params, "subagentId")?,
        )),
        "agent_thread_rename" => value(
            manager::agent_thread_rename(
                app.clone(),
                app.state::<AgentManager>(),
                arg_str(&params, "threadId")?,
                arg_str(&params, "title")?,
            )
            .await,
        ),
        "agent_thread_set_model" => value(
            manager::agent_thread_set_model(
                app.clone(),
                app.state::<AgentManager>(),
                arg_str(&params, "threadId")?,
                model_arg(&params)?,
            )
            .await,
        ),
        "agent_thread_set_permission_mode" => value(
            manager::agent_thread_set_permission_mode(
                app.clone(),
                app.state::<AgentManager>(),
                arg_str(&params, "threadId")?,
                arg_str(&params, "mode")?,
            )
            .await,
        ),
        "agent_thread_set_provider" => value(
            manager::agent_thread_set_provider(
                app.clone(),
                app.state::<AgentManager>(),
                arg_str(&params, "threadId")?,
                arg_str(&params, "providerInstanceId")?,
            )
            .await,
        ),
        "agent_thread_archive" => value(
            manager::agent_thread_archive(
                app.clone(),
                app.state::<AgentManager>(),
                arg_str(&params, "threadId")?,
                arg_bool(&params, "archived")?,
            )
            .await,
        ),
        "agent_thread_delete" => value(
            manager::agent_thread_delete(
                app.clone(),
                app.state::<AgentManager>(),
                arg_str(&params, "threadId")?,
            )
            .await,
        ),
        "agent_thread_send" => value(
            manager::agent_thread_send(
                app.clone(),
                app.state::<AgentManager>(),
                arg_str(&params, "threadId")?,
                arg_str(&params, "text")?,
                model_arg(&params)?,
            )
            .await,
        ),
        "agent_thread_interrupt" => value(
            manager::agent_thread_interrupt(
                app.clone(),
                app.state::<AgentManager>(),
                arg_str(&params, "threadId")?,
            )
            .await,
        ),
        "agent_model_list" => value(
            manager::agent_model_list(
                app.state::<AgentManager>(),
                app.state::<ProcessManager>(),
                arg_str(&params, "providerInstanceId")?,
            )
            .await,
        ),
        "agent_agent_list" => value(
            manager::agent_agent_list(
                app.state::<AgentManager>(),
                arg_str(&params, "providerInstanceId")?,
            )
            .await,
        ),
        "agent_command_list" => value(
            manager::agent_command_list(
                app.state::<AgentManager>(),
                arg_str(&params, "providerInstanceId")?,
            )
            .await,
        ),
        "agent_skill_list" => value(
            manager::agent_skill_list(
                app.state::<AgentManager>(),
                arg_str(&params, "providerInstanceId")?,
            )
            .await,
        ),
        "agent_approval_respond" => value(
            manager::agent_approval_respond(
                app.clone(),
                app.state::<AgentManager>(),
                arg_str(&params, "approvalId")?,
                arg_str(&params, "decision")?,
                opt_str(&params, "feedback"),
            )
            .await,
        ),
        "agent_question_respond" => value(
            manager::agent_question_respond(
                app.clone(),
                app.state::<AgentManager>(),
                arg_str(&params, "questionId")?,
                params.get("answers").cloned().unwrap_or(Value::Null),
            )
            .await,
        ),
        "agent_question_reject" => value(
            manager::agent_question_reject(
                app.clone(),
                app.state::<AgentManager>(),
                arg_str(&params, "questionId")?,
            )
            .await,
        ),
        "agent_reconcile" => {
            value(manager::agent_reconcile(app.clone(), app.state::<AgentManager>()).await)
        }
        other => Err(format!("Unknown remote method: {other}")),
    }
}

pub fn csrf_ok(token: &str, header: &str) -> bool {
    auth::constant_time_eq(&auth::csrf_for(token), header)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn restricts_remote_project_paths() {
        let workspace = Path::new("/work/arc");
        let projects = vec!["/projects/app".to_string()];
        assert!(path_allowed(
            Path::new("/work/arc/src"),
            Some(workspace),
            &[]
        ));
        assert!(path_allowed(
            Path::new("/projects/app"),
            Some(workspace),
            &projects
        ));
        assert!(!path_allowed(
            Path::new("/projects/other"),
            Some(workspace),
            &projects
        ));
        assert!(!path_allowed(
            Path::new("/home/user/secret"),
            Some(workspace),
            &projects
        ));
        assert!(!path_allowed(Path::new("/home/user/secret"), None, &[]));
    }
}
