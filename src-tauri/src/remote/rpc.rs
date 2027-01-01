use crate::agent::manager;
use crate::agent::types::{
    AgentAttachment, AgentContextAttachment, AgentEfficiencyPrefs, AgentModelRef, AgentSidebarEntry,
};
use crate::agent::AgentManager;
use crate::process::ProcessManager;
use crate::push::PushState;
use crate::remote::auth;
use crate::remote::Ctx;
use crate::stt::remote as stt;
use crate::sync::MutexExt;
use crate::WorkspaceState;
use base64::Engine as _;
use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::future::Future;
use std::path::{Path, PathBuf};
use std::pin::Pin;
use tauri::Manager;

const READ: &str = "agents:read";
const OPERATE: &str = "agents:operate";
const ADMIN: &str = "agents:admin";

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
        .lock_or_recover()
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

type RpcFuture<'a> = Pin<Box<dyn Future<Output = Result<Value, String>> + Send + 'a>>;

struct Rpc {
    name: &'static str,
    scope: &'static str,
    call: for<'a> fn(&'a Ctx, &'a str, Value) -> RpcFuture<'a>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct NoArgs {}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct PushSubscribeArgs {
    endpoint: String,
    p256dh: String,
    auth: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct EndpointArgs {
    endpoint: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ThreadListArgs {
    #[serde(default)]
    project_id: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ThreadPolicyArgs {
    thread_id: String,
    #[serde(default)]
    fresh_mode_override: Option<String>,
    #[serde(default)]
    fresh_threshold_override: Option<u8>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct EfficiencyPrefsArgs {
    prefs: AgentEfficiencyPrefs,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ToolEnableArgs {
    tool_id: String,
    enabled: bool,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ThreadArgs {
    thread_id: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SubagentArgs {
    subagent_id: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ProviderArgs {
    provider_instance_id: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct OptionalProviderArgs {
    #[serde(default)]
    provider_instance_id: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RootArgs {
    root: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct BranchArgs {
    root: String,
    branch: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct EditorArgs {
    path: String,
    editor: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ProjectArgs {
    project_id: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct PathArgs {
    path: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SlugArgs {
    slug: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ListIssuesArgs {
    #[serde(default)]
    repo: Option<String>,
    page: u32,
    per_page: u32,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct IssueDetailArgs {
    repo: String,
    number: u64,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct TrustArgs {
    project_id: String,
    trusted: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ThreadCreateArgs {
    project_id: String,
    provider_instance_id: String,
    #[serde(default)]
    model: Option<AgentModelRef>,
    #[serde(default)]
    folder_id: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct FolderCreateArgs {
    project_id: String,
    name: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct FolderArgs {
    folder_id: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct FolderRenameArgs {
    folder_id: String,
    name: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SidebarOrderArgs {
    project_id: String,
    entries: Vec<AgentSidebarEntry>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ThreadRenameArgs {
    thread_id: String,
    title: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ThreadModelArgs {
    thread_id: String,
    #[serde(default)]
    model: Option<AgentModelRef>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ThreadModeArgs {
    thread_id: String,
    mode: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ThreadProviderArgs {
    thread_id: String,
    provider_instance_id: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ThreadArchiveArgs {
    thread_id: String,
    archived: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ThreadCloseArgs {
    thread_id: String,
    closed: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ThreadMoveArgs {
    thread_id: String,
    project_id: String,
    #[serde(default)]
    folder_id: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ThreadSendArgs {
    thread_id: String,
    text: String,
    #[serde(default)]
    model: Option<AgentModelRef>,
    #[serde(default)]
    attachments: Option<Vec<AgentAttachment>>,
    #[serde(default)]
    context: Option<Vec<AgentContextAttachment>>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ApprovalArgs {
    approval_id: String,
    decision: String,
    #[serde(default)]
    feedback: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct QuestionAnswerArgs {
    question_id: String,
    #[serde(default)]
    answers: Value,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct QuestionArgs {
    question_id: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct TranscribeArgs {
    audio: String,
    format: String,
    #[serde(default)]
    sample_rate: Option<u32>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct StreamStartArgs {
    sample_rate: u32,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct StreamAudioArgs {
    stream_id: String,
    audio: String,
    sample_rate: u32,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct StreamArgs {
    stream_id: String,
}

fn audio_bytes(audio: &str) -> Result<Vec<u8>, String> {
    if audio.len() > stt::MAX_AUDIO_BYTES.div_ceil(3) * 4 {
        return Err("The recording is too long. Keep clips under about 4 minutes.".to_string());
    }
    base64::engine::general_purpose::STANDARD
        .decode(audio)
        .map_err(|_| "The audio data is malformed.".to_string())
}

fn audio_format(format: &str, sample_rate: Option<u32>) -> Result<stt::AudioFormat, String> {
    match format {
        "pcm16" => sample_rate
            .map(|sample_rate| stt::AudioFormat::Pcm16 { sample_rate })
            .ok_or_else(|| "Missing parameter: sampleRate".to_string()),
        "m4a" => Ok(stt::AudioFormat::M4a),
        _ => Err(format!("Unsupported audio format: {format}")),
    }
}

fn decode<T: DeserializeOwned>(params: Value) -> Result<T, String> {
    let params = if params.is_null() { json!({}) } else { params };
    serde_json::from_value(params).map_err(|error| {
        let text = error.to_string();
        text.strip_prefix("missing field `")
            .and_then(|rest| rest.split_once('`'))
            .map(|(field, _)| format!("Missing parameter: {field}"))
            .unwrap_or(text)
    })
}

macro_rules! rpc {
    ($name:ident, $args:ty, |$ctx:ident, $session:ident, $app:ident, $a:ident| $body:expr) => {
        fn $name<'a>(ctx: &'a Ctx, session: &'a str, params: Value) -> RpcFuture<'a> {
            Box::pin(async move {
                let $ctx = ctx;
                let $session = session;
                let $app = &ctx.app;
                let $a: $args = decode(params)?;
                let _ = ($ctx, $app, $session, &$a);
                $body
            })
        }
    };
}

rpc!(rpc_remote_bootstrap, NoArgs, |ctx, session, app, args| {
    Ok(crate::remote::bootstrap(ctx))
});
rpc!(rpc_push_vapid_public, NoArgs, |ctx, session, app, args| {
    Ok(json!({
        "publicKey": app.state::<PushState>().vapid_public()?
    }))
});
rpc!(
    rpc_push_web_subscribe,
    PushSubscribeArgs,
    |ctx, session, app, args| {
        value(app.state::<PushState>().web_subscribe_for_session(
            args.endpoint,
            args.p256dh,
            args.auth,
            Some(session.to_string()),
        ))
    }
);
rpc!(
    rpc_push_web_unsubscribe,
    EndpointArgs,
    |ctx, session, app, args| value(app.state::<PushState>().web_unsubscribe(&args.endpoint))
);
rpc!(rpc_agent_computers, NoArgs, |ctx, session, app, args| {
    crate::peer::gateway::default_dispatch(app, "agent_computers", json!({})).await
});
rpc!(rpc_agent_project_list, NoArgs, |ctx, session, app, args| {
    Ok(json!(manager::agent_project_list(
        app.state::<AgentManager>()
    )))
});
rpc!(
    rpc_agent_project_add,
    PathArgs,
    |ctx, session, app, args| add_project(ctx, args.path).await
);
rpc!(
    rpc_agent_project_remove,
    ProjectArgs,
    |ctx, session, app, args| {
        value(
            manager::agent_project_remove(
                app.clone(),
                app.state::<AgentManager>(),
                args.project_id,
            )
            .await,
        )
    }
);
rpc!(
    rpc_agent_project_set_trust,
    TrustArgs,
    |ctx, session, app, args| {
        value(
            manager::agent_project_set_trust(
                app.clone(),
                app.state::<AgentManager>(),
                args.project_id,
                args.trusted,
            )
            .await,
        )
    }
);
rpc!(
    rpc_agent_provider_list,
    NoArgs,
    |ctx, session, app, args| {
        Ok(json!(manager::agent_provider_list(
            app.state::<AgentManager>()
        )))
    }
);
rpc!(
    rpc_agent_provider_status,
    NoArgs,
    |ctx, session, app, args| {
        Ok(json!(manager::agent_provider_status(
            app.state::<AgentManager>()
        )))
    }
);
rpc!(
    rpc_agent_provider_detect,
    NoArgs,
    |ctx, session, app, args| {
        value(manager::agent_provider_detect(app.clone(), Some(false)).await)
    }
);
rpc!(
    rpc_agent_provider_start,
    OptionalProviderArgs,
    |ctx, session, app, args| {
        value(manager::agent_provider_start(app.clone(), args.provider_instance_id).await)
    }
);
rpc!(
    rpc_agent_provider_stop,
    NoArgs,
    |ctx, session, app, args| {
        value(
            manager::agent_provider_stop(
                app.clone(),
                app.state::<AgentManager>(),
                app.state::<ProcessManager>(),
            )
            .await,
        )
    }
);
rpc!(
    rpc_agent_provider_restart,
    OptionalProviderArgs,
    |ctx, session, app, args| {
        value(manager::agent_provider_restart(app.clone(), args.provider_instance_id).await)
    }
);
rpc!(
    rpc_agent_thread_list,
    ThreadListArgs,
    |ctx, session, app, args| {
        Ok(json!(manager::agent_thread_list(
            app.state::<AgentManager>(),
            args.project_id,
        )))
    }
);
rpc!(
    rpc_agent_thread_create,
    ThreadCreateArgs,
    |ctx, session, app, args| {
        value(
            manager::agent_thread_create(
                app.clone(),
                app.state::<AgentManager>(),
                args.project_id,
                args.provider_instance_id,
                args.model,
                args.folder_id,
            )
            .await,
        )
    }
);
rpc!(
    rpc_agent_folder_list,
    ThreadListArgs,
    |ctx, session, app, args| {
        Ok(json!(manager::agent_folder_list(
            app.state::<AgentManager>(),
            args.project_id,
        )))
    }
);
rpc!(
    rpc_agent_folder_create,
    FolderCreateArgs,
    |ctx, session, app, args| {
        value(manager::agent_folder_create(
            app.clone(),
            app.state::<AgentManager>(),
            args.project_id,
            args.name,
        ))
    }
);
rpc!(
    rpc_agent_folder_rename,
    FolderRenameArgs,
    |ctx, session, app, args| {
        value(manager::agent_folder_rename(
            app.clone(),
            app.state::<AgentManager>(),
            args.folder_id,
            args.name,
        ))
    }
);
rpc!(
    rpc_agent_folder_delete,
    FolderArgs,
    |ctx, session, app, args| {
        value(manager::agent_folder_delete(
            app.clone(),
            app.state::<AgentManager>(),
            args.folder_id,
        ))
    }
);
rpc!(
    rpc_agent_sidebar_order,
    SidebarOrderArgs,
    |ctx, session, app, args| {
        value(manager::agent_sidebar_order(
            app.clone(),
            app.state::<AgentManager>(),
            args.project_id,
            args.entries,
        ))
    }
);
rpc!(
    rpc_agent_thread_open,
    ThreadArgs,
    |ctx, session, app, args| {
        value(
            manager::agent_thread_open(app.clone(), app.state::<AgentManager>(), args.thread_id)
                .await,
        )
    }
);
rpc!(
    rpc_agent_subagent_open,
    SubagentArgs,
    |ctx, session, app, args| {
        value(manager::agent_subagent_open(
            app.state::<AgentManager>(),
            args.subagent_id,
        ))
    }
);
rpc!(
    rpc_agent_thread_rename,
    ThreadRenameArgs,
    |ctx, session, app, args| {
        value(
            manager::agent_thread_rename(
                app.clone(),
                app.state::<AgentManager>(),
                args.thread_id,
                args.title,
            )
            .await,
        )
    }
);
rpc!(
    rpc_agent_thread_set_model,
    ThreadModelArgs,
    |ctx, session, app, args| {
        value(
            manager::agent_thread_set_model(
                app.clone(),
                app.state::<AgentManager>(),
                args.thread_id,
                args.model,
            )
            .await,
        )
    }
);
rpc!(
    rpc_agent_thread_set_permission_mode,
    ThreadModeArgs,
    |ctx, session, app, args| {
        value(
            manager::agent_thread_set_permission_mode(
                app.clone(),
                app.state::<AgentManager>(),
                args.thread_id,
                args.mode,
            )
            .await,
        )
    }
);
rpc!(
    rpc_agent_thread_set_provider,
    ThreadProviderArgs,
    |ctx, session, app, args| {
        value(
            manager::agent_thread_set_provider(
                app.clone(),
                app.state::<AgentManager>(),
                args.thread_id,
                args.provider_instance_id,
            )
            .await,
        )
    }
);
rpc!(
    rpc_agent_thread_archive,
    ThreadArchiveArgs,
    |ctx, session, app, args| {
        value(
            manager::agent_thread_archive(
                app.clone(),
                app.state::<AgentManager>(),
                args.thread_id,
                args.archived,
            )
            .await,
        )
    }
);
rpc!(
    rpc_agent_thread_close,
    ThreadCloseArgs,
    |ctx, session, app, args| {
        value(
            manager::agent_thread_close(
                app.clone(),
                app.state::<AgentManager>(),
                args.thread_id,
                args.closed,
            )
            .await,
        )
    }
);
rpc!(
    rpc_agent_thread_move,
    ThreadMoveArgs,
    |ctx, session, app, args| {
        value(
            manager::agent_thread_move(
                app.clone(),
                app.state::<AgentManager>(),
                args.thread_id,
                args.project_id,
                args.folder_id,
            )
            .await,
        )
    }
);
rpc!(
    rpc_agent_thread_delete,
    ThreadArgs,
    |ctx, session, app, args| {
        value(
            manager::agent_thread_delete(app.clone(), app.state::<AgentManager>(), args.thread_id)
                .await,
        )
    }
);
rpc!(
    rpc_agent_thread_send,
    ThreadSendArgs,
    |ctx, session, app, args| {
        value(
            manager::agent_thread_send(
                app.clone(),
                app.state::<AgentManager>(),
                args.thread_id,
                args.text,
                args.model,
                args.attachments,
                args.context,
            )
            .await,
        )
    }
);
rpc!(
    rpc_agent_thread_policy_set,
    ThreadPolicyArgs,
    |ctx, session, app, args| {
        value(
            manager::agent_thread_policy_set(
                app.clone(),
                app.state::<AgentManager>(),
                args.thread_id,
                args.fresh_mode_override,
                args.fresh_threshold_override,
            )
            .await,
        )
    }
);
rpc!(
    rpc_agent_thread_fresh_session,
    ThreadArgs,
    |ctx, session, app, args| {
        value(
            manager::agent_thread_fresh_session(
                app.clone(),
                app.state::<AgentManager>(),
                args.thread_id,
            )
            .await,
        )
    }
);
rpc!(
    rpc_agent_efficiency_prefs_get,
    NoArgs,
    |ctx, session, app, _args| {
        value(Ok(manager::agent_efficiency_prefs_get(
            app.state::<AgentManager>(),
        )))
    }
);
rpc!(
    rpc_agent_efficiency_prefs_set,
    EfficiencyPrefsArgs,
    |ctx, session, app, args| {
        value(Ok(manager::agent_efficiency_prefs_set(
            app.clone(),
            app.state::<AgentManager>(),
            args.prefs,
        )))
    }
);
rpc!(
    rpc_agent_tools_status,
    NoArgs,
    |ctx, session, app, _args| {
        value(Ok(manager::agent_tools_status(app.state::<AgentManager>())))
    }
);
rpc!(
    rpc_agent_tool_set_enabled,
    ToolEnableArgs,
    |ctx, session, app, args| {
        value(manager::agent_tool_set_enabled(
            app.clone(),
            app.state::<AgentManager>(),
            args.tool_id,
            args.enabled,
        ))
    }
);
rpc!(
    rpc_agent_thread_interrupt,
    ThreadArgs,
    |ctx, session, app, args| {
        value(
            manager::agent_thread_interrupt(
                app.clone(),
                app.state::<AgentManager>(),
                args.thread_id,
            )
            .await,
        )
    }
);
rpc!(
    rpc_agent_model_list,
    ProviderArgs,
    |ctx, session, app, args| {
        value(manager::agent_model_list(app.clone(), args.provider_instance_id).await)
    }
);
rpc!(rpc_agent_model_cache, NoArgs, |ctx, session, app, args| {
    Ok(json!(manager::agent_model_cache(
        app.state::<AgentManager>()
    )))
});
rpc!(
    rpc_agent_agent_list,
    ProviderArgs,
    |ctx, session, app, args| {
        value(manager::agent_agent_list(app.clone(), args.provider_instance_id).await)
    }
);
rpc!(
    rpc_agent_command_list,
    ProviderArgs,
    |ctx, session, app, args| {
        value(manager::agent_command_list(app.clone(), args.provider_instance_id).await)
    }
);
rpc!(
    rpc_agent_skill_list,
    ProviderArgs,
    |ctx, session, app, args| {
        value(manager::agent_skill_list(app.clone(), args.provider_instance_id).await)
    }
);
rpc!(
    rpc_agent_approval_respond,
    ApprovalArgs,
    |ctx, session, app, args| {
        value(
            manager::agent_approval_respond(
                app.clone(),
                app.state::<AgentManager>(),
                args.approval_id,
                args.decision,
                args.feedback,
            )
            .await,
        )
    }
);
rpc!(
    rpc_agent_question_respond,
    QuestionAnswerArgs,
    |ctx, session, app, args| {
        value(
            manager::agent_question_respond(
                app.clone(),
                app.state::<AgentManager>(),
                args.question_id,
                args.answers,
            )
            .await,
        )
    }
);
rpc!(
    rpc_agent_question_reject,
    QuestionArgs,
    |ctx, session, app, args| {
        value(
            manager::agent_question_reject(
                app.clone(),
                app.state::<AgentManager>(),
                args.question_id,
            )
            .await,
        )
    }
);
rpc!(rpc_agent_reconcile, NoArgs, |ctx, session, app, args| {
    value(manager::agent_reconcile(app.clone(), app.state::<AgentManager>()).await)
});
rpc!(rpc_github_status, RootArgs, |ctx, session, app, args| {
    let root = allowed_project_path(ctx, args.root).await?;
    value(blocking(move || crate::github_status(root)).await?)
});
rpc!(
    rpc_github_switch_branch,
    BranchArgs,
    |ctx, session, app, args| {
        let root = allowed_project_path(ctx, args.root).await?;
        value(blocking(move || crate::github_switch_branch(root, args.branch)).await?)
    }
);
rpc!(rpc_github_cli_status, NoArgs, |ctx, session, app, args| {
    Ok(json!(blocking(crate::github_cli_status).await?))
});
rpc!(rpc_github_list_repos, NoArgs, |ctx, session, app, args| {
    value(blocking(crate::github_list_repos).await?)
});
rpc!(
    rpc_github_list_issues,
    ListIssuesArgs,
    |ctx, session, app, args| {
        value(
            blocking(move || crate::github_list_issues(args.repo, args.page, args.per_page))
                .await?,
        )
    }
);
rpc!(
    rpc_github_issue_detail,
    IssueDetailArgs,
    |ctx, session, app, args| {
        value(blocking(move || crate::github_issue_detail(args.repo, args.number)).await?)
    }
);
rpc!(
    rpc_github_clone_repo,
    SlugArgs,
    |ctx, session, app, args| clone_repo(ctx, args.slug).await
);
rpc!(
    rpc_open_project_in_editor,
    EditorArgs,
    |ctx, session, app, args| {
        let path = allowed_project_path(ctx, args.path).await?;
        value(blocking(move || crate::open_project_in_editor(path, args.editor)).await?)
    }
);
rpc!(
    rpc_stt_transcribe,
    TranscribeArgs,
    |ctx, session, app, args| {
        let format = audio_format(&args.format, args.sample_rate)?;
        let bytes = audio_bytes(&args.audio)?;
        let app = app.clone();
        let text = blocking(move || stt::transcribe(&app, bytes, format)).await??;
        Ok(json!({ "text": text }))
    }
);
rpc!(
    rpc_stt_stream_start,
    StreamStartArgs,
    |ctx, session, app, args| {
        let app = app.clone();
        let owner = session.to_string();
        value(blocking(move || stt::stream_start(&app, &owner, args.sample_rate)).await?)
    }
);
rpc!(
    rpc_stt_stream_audio,
    StreamAudioArgs,
    |ctx, session, app, args| {
        let bytes = audio_bytes(&args.audio)?;
        let app = app.clone();
        let owner = session.to_string();
        value(
            blocking(move || {
                stt::stream_audio(&app, &owner, &args.stream_id, bytes, args.sample_rate)
            })
            .await?,
        )
    }
);
rpc!(
    rpc_stt_stream_finish,
    StreamArgs,
    |ctx, session, app, args| {
        let app = app.clone();
        let owner = session.to_string();
        let text = blocking(move || stt::stream_finish(&app, &owner, &args.stream_id)).await??;
        Ok(json!({ "text": text }))
    }
);
rpc!(
    rpc_stt_stream_cancel,
    StreamArgs,
    |ctx, session, app, args| {
        let app = app.clone();
        let owner = session.to_string();
        blocking(move || stt::stream_cancel(&app, &owner, &args.stream_id)).await??;
        Ok(json!({}))
    }
);

const METHODS: &[Rpc] = &[
    Rpc {
        name: "remote_bootstrap",
        scope: READ,
        call: rpc_remote_bootstrap,
    },
    Rpc {
        name: "push_vapid_public",
        scope: READ,
        call: rpc_push_vapid_public,
    },
    Rpc {
        name: "push_web_subscribe",
        scope: READ,
        call: rpc_push_web_subscribe,
    },
    Rpc {
        name: "push_web_unsubscribe",
        scope: READ,
        call: rpc_push_web_unsubscribe,
    },
    Rpc {
        name: "agent_computers",
        scope: READ,
        call: rpc_agent_computers,
    },
    Rpc {
        name: "agent_project_list",
        scope: READ,
        call: rpc_agent_project_list,
    },
    Rpc {
        name: "agent_project_add",
        scope: ADMIN,
        call: rpc_agent_project_add,
    },
    Rpc {
        name: "agent_project_remove",
        scope: ADMIN,
        call: rpc_agent_project_remove,
    },
    Rpc {
        name: "agent_project_set_trust",
        scope: ADMIN,
        call: rpc_agent_project_set_trust,
    },
    Rpc {
        name: "agent_folder_list",
        scope: READ,
        call: rpc_agent_folder_list,
    },
    Rpc {
        name: "agent_folder_create",
        scope: OPERATE,
        call: rpc_agent_folder_create,
    },
    Rpc {
        name: "agent_folder_rename",
        scope: OPERATE,
        call: rpc_agent_folder_rename,
    },
    Rpc {
        name: "agent_folder_delete",
        scope: OPERATE,
        call: rpc_agent_folder_delete,
    },
    Rpc {
        name: "agent_sidebar_order",
        scope: OPERATE,
        call: rpc_agent_sidebar_order,
    },
    Rpc {
        name: "agent_provider_list",
        scope: READ,
        call: rpc_agent_provider_list,
    },
    Rpc {
        name: "agent_provider_status",
        scope: READ,
        call: rpc_agent_provider_status,
    },
    Rpc {
        name: "agent_provider_detect",
        scope: READ,
        call: rpc_agent_provider_detect,
    },
    Rpc {
        name: "agent_provider_start",
        scope: ADMIN,
        call: rpc_agent_provider_start,
    },
    Rpc {
        name: "agent_provider_stop",
        scope: ADMIN,
        call: rpc_agent_provider_stop,
    },
    Rpc {
        name: "agent_provider_restart",
        scope: ADMIN,
        call: rpc_agent_provider_restart,
    },
    Rpc {
        name: "agent_thread_list",
        scope: READ,
        call: rpc_agent_thread_list,
    },
    Rpc {
        name: "agent_thread_create",
        scope: OPERATE,
        call: rpc_agent_thread_create,
    },
    Rpc {
        name: "agent_thread_open",
        scope: READ,
        call: rpc_agent_thread_open,
    },
    Rpc {
        name: "agent_subagent_open",
        scope: READ,
        call: rpc_agent_subagent_open,
    },
    Rpc {
        name: "agent_thread_rename",
        scope: OPERATE,
        call: rpc_agent_thread_rename,
    },
    Rpc {
        name: "agent_thread_set_model",
        scope: OPERATE,
        call: rpc_agent_thread_set_model,
    },
    Rpc {
        name: "agent_thread_set_permission_mode",
        scope: OPERATE,
        call: rpc_agent_thread_set_permission_mode,
    },
    Rpc {
        name: "agent_thread_set_provider",
        scope: OPERATE,
        call: rpc_agent_thread_set_provider,
    },
    Rpc {
        name: "agent_thread_archive",
        scope: OPERATE,
        call: rpc_agent_thread_archive,
    },
    Rpc {
        name: "agent_thread_close",
        scope: OPERATE,
        call: rpc_agent_thread_close,
    },
    Rpc {
        name: "agent_thread_move",
        scope: OPERATE,
        call: rpc_agent_thread_move,
    },
    Rpc {
        name: "agent_thread_delete",
        scope: OPERATE,
        call: rpc_agent_thread_delete,
    },
    Rpc {
        name: "agent_thread_send",
        scope: OPERATE,
        call: rpc_agent_thread_send,
    },
    Rpc {
        name: "agent_thread_interrupt",
        scope: OPERATE,
        call: rpc_agent_thread_interrupt,
    },
    Rpc {
        name: "agent_model_list",
        scope: READ,
        call: rpc_agent_model_list,
    },
    Rpc {
        name: "agent_model_cache",
        scope: READ,
        call: rpc_agent_model_cache,
    },
    Rpc {
        name: "agent_agent_list",
        scope: READ,
        call: rpc_agent_agent_list,
    },
    Rpc {
        name: "agent_command_list",
        scope: READ,
        call: rpc_agent_command_list,
    },
    Rpc {
        name: "agent_skill_list",
        scope: READ,
        call: rpc_agent_skill_list,
    },
    Rpc {
        name: "agent_approval_respond",
        scope: OPERATE,
        call: rpc_agent_approval_respond,
    },
    Rpc {
        name: "agent_question_respond",
        scope: OPERATE,
        call: rpc_agent_question_respond,
    },
    Rpc {
        name: "agent_question_reject",
        scope: OPERATE,
        call: rpc_agent_question_reject,
    },
    Rpc {
        name: "agent_reconcile",
        scope: ADMIN,
        call: rpc_agent_reconcile,
    },
    Rpc {
        name: "agent_thread_policy_set",
        scope: OPERATE,
        call: rpc_agent_thread_policy_set,
    },
    Rpc {
        name: "agent_thread_fresh_session",
        scope: OPERATE,
        call: rpc_agent_thread_fresh_session,
    },
    Rpc {
        name: "agent_efficiency_prefs_get",
        scope: READ,
        call: rpc_agent_efficiency_prefs_get,
    },
    Rpc {
        name: "agent_efficiency_prefs_set",
        scope: OPERATE,
        call: rpc_agent_efficiency_prefs_set,
    },
    Rpc {
        name: "agent_tools_status",
        scope: READ,
        call: rpc_agent_tools_status,
    },
    Rpc {
        name: "agent_tool_set_enabled",
        scope: OPERATE,
        call: rpc_agent_tool_set_enabled,
    },
    Rpc {
        name: "github_status",
        scope: READ,
        call: rpc_github_status,
    },
    Rpc {
        name: "github_switch_branch",
        scope: OPERATE,
        call: rpc_github_switch_branch,
    },
    Rpc {
        name: "github_cli_status",
        scope: READ,
        call: rpc_github_cli_status,
    },
    Rpc {
        name: "github_list_repos",
        scope: READ,
        call: rpc_github_list_repos,
    },
    Rpc {
        name: "github_clone_repo",
        scope: OPERATE,
        call: rpc_github_clone_repo,
    },
    Rpc {
        name: "github_list_issues",
        scope: READ,
        call: rpc_github_list_issues,
    },
    Rpc {
        name: "github_issue_detail",
        scope: READ,
        call: rpc_github_issue_detail,
    },
    Rpc {
        name: "open_project_in_editor",
        scope: OPERATE,
        call: rpc_open_project_in_editor,
    },
    Rpc {
        name: "stt_transcribe",
        scope: OPERATE,
        call: rpc_stt_transcribe,
    },
    Rpc {
        name: "stt_stream_start",
        scope: OPERATE,
        call: rpc_stt_stream_start,
    },
    Rpc {
        name: "stt_stream_audio",
        scope: OPERATE,
        call: rpc_stt_stream_audio,
    },
    Rpc {
        name: "stt_stream_finish",
        scope: OPERATE,
        call: rpc_stt_stream_finish,
    },
    Rpc {
        name: "stt_stream_cancel",
        scope: OPERATE,
        call: rpc_stt_stream_cancel,
    },
];

pub fn peer_method_allowed(method: &str) -> Result<(), String> {
    if find_method(method).is_some() {
        Ok(())
    } else {
        Err(format!("Unknown remote method: {method}"))
    }
}

fn find_method(name: &str) -> Option<&'static Rpc> {
    METHODS.iter().find(|method| method.name == name)
}

async fn clone_repo(ctx: &Ctx, slug: String) -> Result<Value, String> {
    let root = ctx
        .app
        .state::<WorkspaceState>()
        .0
        .lock_or_recover()
        .clone()
        .ok_or_else(|| "No workspace is open in Arc.".to_string())?;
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

pub async fn dispatch(
    ctx: &Ctx,
    method: &str,
    params: Value,
    scopes: &[String],
    session_id: &str,
) -> Result<Value, String> {
    let Some(entry) = find_method(method) else {
        return Err(format!("Unknown remote method: {method}"));
    };
    if !scopes.iter().any(|scope| scope == entry.scope) {
        return Err("This session lacks permission for that action.".to_string());
    }
    if method == "agent_computers" || method.starts_with("agent_") {
        return crate::peer::gateway::default_dispatch(&ctx.app, method, params).await;
    }
    (entry.call)(ctx, session_id, params).await
}

pub fn csrf_ok(token: &str, header: &str) -> bool {
    auth::constant_time_eq(&auth::csrf_for(token), header)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashSet;

    #[test]
    fn every_remote_method_has_one_scope() {
        assert!(METHODS.len() > 30);
        let names: HashSet<&str> = METHODS.iter().map(|method| method.name).collect();
        assert_eq!(names.len(), METHODS.len(), "duplicate method name");
        for method in METHODS {
            assert!(
                matches!(method.scope, READ | OPERATE | ADMIN),
                "{} has an unknown scope",
                method.name
            );
        }
    }

    #[test]
    fn desktop_only_commands_are_absent() {
        for name in [
            "agent_notification_prefs_set",
            "agent_active_thread_set",
            "agent_notification_test",
            "agent_project_pick",
            "agent_workspace_focus_set",
            "agent_workspace_focus_get",
            "agent_tool_install",
            "agent_tool_update",
            "agent_tool_rollback",
            "agent_tool_uninstall",
        ] {
            assert!(find_method(name).is_none(), "{name} must stay desktop-only");
        }
        assert!(find_method("remote_link_reset").is_none());
    }

    #[test]
    fn wrong_param_names_fail() {
        let error = decode::<ThreadArgs>(json!({ "thread_id": "thread-1" })).unwrap_err();
        assert_eq!(error, "Missing parameter: threadId");
        let args: ThreadArgs = decode(json!({ "threadId": "thread-1" })).unwrap();
        assert_eq!(args.thread_id, "thread-1");
        let args: ThreadSendArgs = decode(json!({
            "threadId": "thread-1",
            "text": "hi"
        }))
        .unwrap();
        assert!(args.attachments.is_none());
        let args: ThreadSendArgs = decode(json!({
            "threadId": "thread-1",
            "text": "",
            "attachments": [{
                "name": "shot.png",
                "mime": "image/png",
                "dataUrl": "data:image/png;base64,QUJD"
            }]
        }))
        .unwrap();
        assert_eq!(
            args.attachments.unwrap()[0].data_url,
            "data:image/png;base64,QUJD"
        );
        assert!(decode::<NoArgs>(Value::Null).is_ok());
    }

    #[test]
    fn folder_methods_are_scoped() {
        assert_eq!(find_method("agent_folder_list").unwrap().scope, READ);
        for name in [
            "agent_folder_create",
            "agent_folder_rename",
            "agent_folder_delete",
            "agent_sidebar_order",
            "agent_thread_close",
            "agent_thread_move",
        ] {
            assert_eq!(find_method(name).unwrap().scope, OPERATE, "{name}");
        }
        let args: ThreadCreateArgs = decode(json!({
            "projectId": "project-1",
            "providerInstanceId": "opencode-default",
            "folderId": "folder-1"
        }))
        .unwrap();
        assert_eq!(args.folder_id.as_deref(), Some("folder-1"));
    }

    #[test]
    fn github_issue_methods_are_read_only() {
        assert_eq!(find_method("github_list_issues").unwrap().scope, READ);
        assert_eq!(find_method("github_issue_detail").unwrap().scope, READ);
    }

    #[test]
    fn unknown_methods_have_no_scope() {
        assert_eq!(find_method("agent_thread_send").unwrap().scope, OPERATE);
        assert_eq!(find_method("agent_reconcile").unwrap().scope, ADMIN);
        assert!(find_method("remote_link_reset").is_none());
    }

    #[test]
    fn speech_methods_operate_and_desktop_commands_stay_local() {
        for name in [
            "stt_transcribe",
            "stt_stream_start",
            "stt_stream_audio",
            "stt_stream_finish",
            "stt_stream_cancel",
        ] {
            assert_eq!(find_method(name).unwrap().scope, OPERATE, "{name}");
        }
        for name in [
            "stt_start",
            "stt_model_install",
            "stt_model_remove",
            "remote_stt_sync",
        ] {
            assert!(find_method(name).is_none(), "{name} must stay desktop-only");
        }
    }

    #[test]
    fn speech_params_are_validated() {
        assert!(matches!(
            audio_format("pcm16", Some(48_000)),
            Ok(stt::AudioFormat::Pcm16 {
                sample_rate: 48_000
            })
        ));
        assert!(matches!(
            audio_format("m4a", None),
            Ok(stt::AudioFormat::M4a)
        ));
        assert_eq!(
            audio_format("pcm16", None).err().unwrap(),
            "Missing parameter: sampleRate"
        );
        assert!(audio_format("ogg", None).is_err());
        assert_eq!(audio_bytes("AAEC").unwrap(), vec![0, 1, 2]);
        assert_eq!(
            audio_bytes("@@@").unwrap_err(),
            "The audio data is malformed."
        );
        let oversized = "A".repeat(stt::MAX_AUDIO_BYTES.div_ceil(3) * 4 + 4);
        assert!(audio_bytes(&oversized).unwrap_err().contains("too long"));
        assert!(decode::<StreamAudioArgs>(json!({
            "streamId": "s",
            "audio": "",
            "sampleRate": 16000
        }))
        .is_ok());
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
