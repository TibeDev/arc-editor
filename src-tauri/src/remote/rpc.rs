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
use std::path::{Path, PathBuf};
use tauri::Manager;

const READ: &str = "agents:read";
const OPERATE: &str = "agents:operate";
const ADMIN: &str = "agents:admin";

/// Every method `dispatch` handles, with the scope it requires. Methods not
/// listed here are rejected.
const METHOD_SCOPES: &[(&str, &str)] = &[
    ("remote_bootstrap", READ),
    ("push_vapid_public", READ),
    ("push_web_subscribe", READ),
    ("push_web_unsubscribe", READ),
    ("agent_project_list", READ),
    ("agent_provider_list", READ),
    ("agent_provider_status", READ),
    ("agent_provider_detect", READ),
    ("agent_thread_list", READ),
    ("agent_thread_open", READ),
    ("agent_subagent_open", READ),
    ("agent_model_list", READ),
    ("agent_model_cache", READ),
    ("agent_agent_list", READ),
    ("agent_command_list", READ),
    ("agent_skill_list", READ),
    ("github_cli_status", READ),
    ("github_list_repos", READ),
    ("github_status", READ),
    ("github_switch_branch", OPERATE),
    ("github_clone_repo", OPERATE),
    ("open_project_in_editor", OPERATE),
    ("agent_thread_create", OPERATE),
    ("agent_thread_rename", OPERATE),
    ("agent_thread_set_model", OPERATE),
    ("agent_thread_set_permission_mode", OPERATE),
    ("agent_thread_set_provider", OPERATE),
    ("agent_thread_archive", OPERATE),
    ("agent_thread_delete", OPERATE),
    ("agent_thread_send", OPERATE),
    ("agent_thread_interrupt", OPERATE),
    ("agent_approval_respond", OPERATE),
    ("agent_question_respond", OPERATE),
    ("agent_question_reject", OPERATE),
    ("agent_project_add", ADMIN),
    ("agent_project_remove", ADMIN),
    ("agent_project_set_trust", ADMIN),
    ("agent_provider_start", ADMIN),
    ("agent_provider_stop", ADMIN),
    ("agent_provider_restart", ADMIN),
    ("agent_reconcile", ADMIN),
];

fn scope_for(method: &str) -> Option<&'static str> {
    METHOD_SCOPES
        .iter()
        .find(|(name, _)| *name == method)
        .map(|(_, scope)| *scope)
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

async fn blocking<T, F>(task: F) -> Result<T, String>
where
    T: Send + 'static,
    F: FnOnce() -> T + Send + 'static,
{
    tauri::async_runtime::spawn_blocking(task)
        .await
        .map_err(|error| error.to_string())
}

async fn canonicalize(path: String) -> Result<PathBuf, String> {
    blocking(move || dunce::canonicalize(path.trim()))
        .await?
        .map_err(|error| format!("Could not resolve project path: {error}"))
}

async fn allowed_project_path(ctx: &Ctx, path: String) -> Result<String, String> {
    let canonical = canonicalize(path).await?;
    if !project_path_allowed(ctx, &canonical) {
        return Err(
            "Remote project paths must be inside the current workspace or an existing project."
                .to_string(),
        );
    }
    Ok(canonical.to_string_lossy().into_owned())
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
    let canonical = allowed_project_path(ctx, path).await?;
    value(
        manager::agent_project_add(ctx.app.clone(), ctx.app.state::<AgentManager>(), canonical)
            .await,
    )
}

pub async fn dispatch(
    ctx: &Ctx,
    method: &str,
    params: Value,
    scopes: &[String],
    session_id: &str,
) -> Result<Value, String> {
    let Some(required) = scope_for(method) else {
        return Err(format!("Unknown remote method: {method}"));
    };
    if !scopes.iter().any(|scope| scope == required) {
        return Err("This session lacks permission for that action.".to_string());
    }
    let app = &ctx.app;
    match method {
        "remote_bootstrap" => Ok(crate::remote::bootstrap(ctx)),
        "push_vapid_public" => Ok(json!({
            "publicKey": app.state::<PushState>().vapid_public()?
        })),
        "push_web_subscribe" => value(app.state::<PushState>().web_subscribe_for_session(
            arg_str(&params, "endpoint")?,
            arg_str(&params, "p256dh")?,
            arg_str(&params, "auth")?,
            Some(session_id.to_string()),
        )),
        "push_web_unsubscribe" => value(
            app.state::<PushState>()
                .web_unsubscribe(&arg_str(&params, "endpoint")?),
        ),
        "agent_project_list" => Ok(json!(manager::agent_project_list(
            app.state::<AgentManager>()
        ))),
        "agent_project_add" => add_project(ctx, arg_str(&params, "path")?).await,
        "github_status" => {
            let root = allowed_project_path(ctx, arg_str(&params, "root")?).await?;
            value(blocking(move || crate::github_status(root)).await?)
        }
        "github_switch_branch" => {
            let root = allowed_project_path(ctx, arg_str(&params, "root")?).await?;
            let branch = arg_str(&params, "branch")?;
            value(blocking(move || crate::github_switch_branch(root, branch)).await?)
        }
        "github_cli_status" => Ok(json!(blocking(crate::github_cli_status).await?)),
        "github_list_repos" => value(blocking(crate::github_list_repos).await?),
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
            let parent = root.to_string_lossy().into_owned();
            let cloned = blocking(move || crate::github_clone_repo(slug, Some(parent))).await??;
            let canonical = blocking(move || dunce::canonicalize(&cloned))
                .await?
                .map_err(|error| format!("Could not resolve cloned path: {error}"))?;
            if !canonical.starts_with(&root) {
                return Err("Cloned repository is outside the workspace.".to_string());
            }
            add_project(ctx, canonical.to_string_lossy().into_owned()).await
        }
        "open_project_in_editor" => {
            let path = allowed_project_path(ctx, arg_str(&params, "path")?).await?;
            let editor = arg_str(&params, "editor")?;
            value(blocking(move || crate::open_project_in_editor(path, editor)).await?)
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
        "agent_provider_detect" => {
            value(manager::agent_provider_detect(app.clone(), Some(false)).await)
        }
        "agent_provider_start" => value(
            manager::agent_provider_start(app.clone(), opt_str(&params, "providerInstanceId"))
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
            manager::agent_provider_restart(app.clone(), opt_str(&params, "providerInstanceId"))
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
            manager::agent_model_list(app.clone(), arg_str(&params, "providerInstanceId")?).await,
        ),
        "agent_model_cache" => Ok(json!(manager::agent_model_cache(
            app.state::<AgentManager>()
        ))),
        "agent_agent_list" => value(
            manager::agent_agent_list(app.clone(), arg_str(&params, "providerInstanceId")?).await,
        ),
        "agent_command_list" => value(
            manager::agent_command_list(app.clone(), arg_str(&params, "providerInstanceId")?).await,
        ),
        "agent_skill_list" => value(
            manager::agent_skill_list(app.clone(), arg_str(&params, "providerInstanceId")?).await,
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
    use std::collections::HashSet;

    fn dispatched_methods() -> Vec<&'static str> {
        let source = include_str!("rpc.rs");
        let body = &source[source.find("pub async fn dispatch(").unwrap()..];
        let body = &body[..body.find("other => Err(").unwrap()];
        body.lines()
            .filter_map(|line| {
                let rest = line.trim_start().strip_prefix('"')?;
                let (name, tail) = rest.split_once('"')?;
                tail.trim_start().starts_with("=>").then_some(name)
            })
            .collect()
    }

    #[test]
    fn every_dispatched_method_has_an_explicit_scope() {
        let dispatched = dispatched_methods();
        assert!(dispatched.len() > 30);
        let listed: HashSet<&str> = METHOD_SCOPES.iter().map(|(name, _)| *name).collect();
        assert_eq!(listed.len(), METHOD_SCOPES.len(), "duplicate scope entry");
        for method in &dispatched {
            assert!(listed.contains(method), "{method} has no scope");
        }
        assert_eq!(
            dispatched.len(),
            listed.len(),
            "scope listed for an unknown method"
        );
    }

    #[test]
    fn unknown_methods_have_no_scope() {
        assert_eq!(scope_for("agent_thread_send"), Some(OPERATE));
        assert_eq!(scope_for("agent_reconcile"), Some(ADMIN));
        assert_eq!(scope_for("remote_link_reset"), None);
    }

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
