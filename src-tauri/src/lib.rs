mod agent;
#[cfg(all(feature = "agent-bench", debug_assertions))]
mod bench;
mod debug;
mod fsutil;
mod github;
mod github_oauth;
mod http;
#[cfg(target_os = "linux")]
mod linux_vblank;
#[cfg(target_os = "linux")]
mod linux_webview;
mod managed_tools;
mod peer;
mod perf;
mod plugin;
mod preview;
mod process;
mod push;
mod remote;
mod startup;
mod stt;
mod sync;
mod terminal;
mod toolpath;
mod traversal;
mod tray;
mod updater;
mod usage;
mod watcher;
mod workspace;

use agent::ids::{now_millis, percent_encode_path};
use base64::Engine as _;
use debug::*;
use github::*;
use github_oauth::{
    github_oauth_cancel, github_oauth_logout, github_oauth_poll, github_oauth_start,
};
use http::*;
use notify_debouncer_full::{
    new_debouncer,
    notify::{event::EventKind, event::ModifyKind, event::RenameMode, Event, RecommendedWatcher},
    Debouncer, RecommendedCache,
};
use plugin::net::*;
use plugin::process::*;
use portable_pty::{native_pty_system, CommandBuilder, MasterPty, PtySize};
use preview::*;
use process::*;
use serde::Serialize;
use std::collections::{HashMap, HashSet, VecDeque};
use std::env;
use std::fs;
use std::hash::{Hash, Hasher};
use std::io::{Read, Write};
use std::net::{Shutdown, TcpListener, TcpStream, ToSocketAddrs};
use std::path::{Component, Path, PathBuf};
use std::process::{Child, ChildStdin, Command, Output, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU64, AtomicUsize, Ordering};
use std::sync::mpsc::{channel, sync_channel, RecvTimeoutError};
use std::sync::{Arc, Mutex, OnceLock};
use std::thread::{self, JoinHandle};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use sync::MutexExt;
use tauri::{ipc::Channel, Emitter, Manager, State};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_fs::FsExt;
use tauri_plugin_opener::OpenerExt;
use tauri_plugin_updater::{Update, UpdaterExt};
use terminal::*;
use toolpath::*;
use updater::*;
use watcher::*;
use workspace::*;

#[tauri::command]
fn open_external_url(app: tauri::AppHandle, url: String) -> Result<(), String> {
    if !(url.starts_with("http://") || url.starts_with("https://")) {
        return Err("Only http:// and https:// URLs can be opened.".to_string());
    }
    app.opener()
        .open_url(url, None::<&str>)
        .map_err(|error| error.to_string())
}

#[cfg(target_os = "windows")]
fn folder_opener_command(path: &Path) -> Command {
    let mut command = external_command("explorer");
    command.arg(path);
    command
}

#[cfg(target_os = "macos")]
fn folder_opener_command(path: &Path) -> Command {
    let mut command = external_command("open");
    command.arg(path);
    command
}

#[cfg(all(unix, not(target_os = "macos")))]
fn folder_opener_command(path: &Path) -> Command {
    let mut command = external_command("xdg-open");
    command.arg(path);
    command
}

#[tauri::command(async)]
fn open_folder(path: String) -> Result<(), String> {
    let path =
        dunce::canonicalize(path).map_err(|error| format!("Could not access folder: {error}"))?;
    if !path.is_dir() {
        return Err("Path is not a folder.".to_string());
    }
    let mut child = folder_opener_command(&path)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|error| format!("Could not open folder: {error}"))?;
    thread::spawn(move || {
        let _ = child.wait();
    });
    Ok(())
}

fn editor_program(editor: &str) -> Option<(&'static [&'static str], &'static str)> {
    match editor {
        "vscode" => Some((&["code"], "VS Code")),
        "cursor" => Some((&["cursor", "cursor-bin"], "Cursor")),
        "zed" => Some((&["zed", "zeditor"], "Zed")),
        _ => None,
    }
}

fn is_executable_file(path: &Path) -> bool {
    let Ok(metadata) = fs::metadata(path) else {
        return false;
    };
    if !metadata.is_file() {
        return false;
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        metadata.permissions().mode() & 0o111 != 0
    }
    #[cfg(not(unix))]
    {
        true
    }
}

fn resolve_editor_program(candidates: &[&str]) -> Option<PathBuf> {
    candidates
        .iter()
        .find_map(|candidate| find_executable(candidate).filter(|path| is_executable_file(path)))
}

#[tauri::command(async)]
fn open_project_in_editor(path: String, editor: String) -> Result<(), String> {
    let (candidates, label) =
        editor_program(&editor).ok_or_else(|| "Unsupported editor.".to_string())?;
    let path =
        dunce::canonicalize(path).map_err(|error| format!("Could not access project: {error}"))?;
    if !path.is_dir() {
        return Err("Editor target is not a folder.".to_string());
    }
    let program = resolve_editor_program(candidates).ok_or_else(|| {
        format!(
            "{label} is not installed (looked for {}).",
            candidates.join(", ")
        )
    })?;
    let mut child = external_command(&program.to_string_lossy())
        .arg(&path)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|error| format!("Could not launch {label}: {error}"))?;
    thread::spawn(move || {
        let _ = child.wait();
    });
    Ok(())
}

#[tauri::command]
fn app_hide_to_tray(app: tauri::AppHandle) -> Result<(), String> {
    if app.tray_by_id(tray::TRAY_ID).is_none() {
        return Err("The system tray is not available.".to_string());
    }
    if let Some(window) = app.get_webview_window("main") {
        window.hide().map_err(|error| error.to_string())?;
    }
    Ok(())
}

pub(crate) fn hide_main_window_for_quit(app: &tauri::AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.hide();
    }
}

#[tauri::command]
fn app_quit(app: tauri::AppHandle) {
    hide_main_window_for_quit(&app);
    app.exit(0);
}

#[cfg(all(feature = "agent-bench", debug_assertions))]
pub fn run_agent_bench() {
    bench::run();
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _argv, _cwd| {
            tray::show_main_window(app);
        }))
        .plugin(tauri_plugin_deep_link::init())
        .manage(process::ProcessManager::default())
        .manage(TerminalState::default())
        .manage(DebugState::default())
        .manage(LocalHttpServerState::default())
        .manage(PluginProcessState::default())
        .manage(PluginSocketState::default())
        .manage(PluginHttpServerState::default())
        .manage(WatcherState::default())
        .manage(WorkspaceState::default())
        .manage(PickedWorkspaces::default())
        .manage(PendingUpdate(Mutex::new(None)))
        .manage(stt::SttState::default())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_notification::init())
        .invoke_handler(tauri::generate_handler![
            workspace_pick,
            save_builder_prompt,
            workspace_access_allowed,
            workspace_grant_access,
            workspace_allow_hidden_paths,
            workspace_scan_files,
            workspace_set_current,
            workspace_import_paths,
            remote::remote_config_set,
            remote::remote_status,
            remote::remote_auto_start_set,
            remote::remote_start,
            remote::remote_stop,
            remote::remote_lan_set,
            remote::remote_link_reset,
            remote::remote_tailscale_enable_https,
            remote::remote_tailscale_disable_https,
            remote::remote_tailscale_set,
            remote::remote_firewall_allow,
            remote::remote_session_revoke,
            remote::remote_session_revoke_all,
            peer::commands::peer_overview,
            peer::commands::peer_request,
            peer::commands::peer_approve,
            peer::commands::peer_reject,
            peer::commands::peer_join,
            peer::commands::peer_disconnect,
            peer::commands::peer_hide,
            peer::commands::agent_computers,
            watch_project,
            unwatch_project,
            plugin_process_is_running,
            plugin_process_spawn,
            plugin_process_write,
            plugin_process_close_stdin,
            plugin_process_stop,
            plugin_process_exec,
            plugin_process_which,
            plugin_socket_connect,
            plugin_socket_write,
            plugin_socket_close,
            plugin_http_server_start,
            plugin_http_respond,
            plugin_http_server_stop,
            plugin_secret_set,
            plugin_secret_get,
            plugin_secret_delete,
            plugin_trash_path,
            workspace_read_file,
            workspace_save_file,
            github_diff,
            terminal_spawn,
            terminal_write,
            terminal_resize,
            terminal_close,
            debug_start,
            debug_stop,
            debug_restart,
            debug_request,
            debug_breakpoints_load,
            debug_breakpoints_save,
            github_status,
            github_configure_identity,
            github_stage,
            github_stage_all,
            github_unstage_all,
            github_auth_status,
            github_commit,
            github_fetch,
            github_pull,
            github_push,
            github_switch_branch,
            github_create_branch,
            github_create_repo,
            plugin_local_server_start,
            plugin_local_server_stop,
            preview_server_start,
            startup::startup_screen_check,
            startup::startup_screen_confirm,
            open_external_url,
            open_folder,
            open_project_in_editor,
            github_cli_status,
            github_list_repos,
            github_clone_repo,
            github_list_issues,
            github_issue_detail,
            github_account_get,
            github_oauth_start,
            github_oauth_poll,
            github_oauth_cancel,
            github_oauth_logout,
            github_profile_gist_get,
            github_profile_gist_save,
            updater_check,
            updater_install,
            peer::commands::agent_project_list,
            agent::manager::agent_project_pick,
            peer::commands::agent_project_add,
            peer::commands::agent_project_remove,
            peer::commands::agent_project_set_trust,
            peer::commands::agent_folder_list,
            peer::commands::agent_folder_create,
            peer::commands::agent_folder_rename,
            peer::commands::agent_folder_delete,
            peer::commands::agent_sidebar_order,
            peer::commands::agent_provider_list,
            peer::commands::agent_provider_status,
            peer::commands::agent_provider_detect,
            peer::commands::agent_provider_start,
            peer::commands::agent_provider_stop,
            peer::commands::agent_provider_restart,
            peer::commands::agent_thread_list,
            peer::commands::agent_thread_create,
            agent::manager::agent_thread_create_owned,
            agent::manager::agent_thread_set_instructions,
            agent::manager::agent_thread_mcp_set,
            agent::manager::agent_thread_mcp_clear,
            peer::commands::agent_thread_open,
            peer::commands::agent_subagent_open,
            peer::commands::agent_thread_rename,
            peer::commands::agent_thread_set_model,
            peer::commands::agent_thread_set_permission_mode,
            peer::commands::agent_thread_archive,
            peer::commands::agent_thread_close,
            peer::commands::agent_thread_move,
            peer::commands::agent_thread_set_provider,
            peer::commands::agent_thread_delete,
            peer::commands::agent_thread_send,
            agent::manager::agent_terminal_launch,
            agent::manager::agent_terminal_session,
            peer::commands::agent_thread_interrupt,
            peer::commands::agent_model_list,
            peer::commands::agent_model_cache,
            peer::commands::agent_agent_list,
            peer::commands::agent_command_list,
            peer::commands::agent_skill_list,
            peer::commands::agent_approval_respond,
            peer::commands::agent_question_respond,
            peer::commands::agent_question_reject,
            peer::commands::agent_reconcile,
            agent::manager::agent_notification_prefs_set,
            agent::manager::agent_html_render_prefs_set,
            agent::manager::agent_active_thread_set,
            agent::manager::agent_notification_test,
            agent::manager::agent_efficiency_prefs_set,
            agent::manager::agent_efficiency_prefs_get,
            agent::manager::agent_thread_policy_set,
            agent::manager::agent_thread_fresh_session,
            agent::manager::agent_workspace_focus_set,
            agent::manager::agent_workspace_focus_get,
            agent::manager::agent_tools_status,
            agent::manager::agent_tool_set_enabled,
            agent::manager::agent_tool_install,
            agent::manager::agent_tool_update,
            agent::manager::agent_tool_rollback,
            agent::manager::agent_tool_uninstall,
            stt::stt_status,
            stt::stt_models,
            stt::stt_model_install,
            stt::stt_model_remove,
            stt::stt_start,
            stt::stt_stop,
            stt::stt_cancel,
            stt::remote::remote_stt_sync,
            push::push_status,
            push::push_test,
            usage::usage_overview,
            app_hide_to_tray,
            app_quit
        ])
        .setup(|app| {
            perf::mark("process_setup_start");
            let startup = startup::StartupState::capture(app.handle())
                .unwrap_or_else(startup::StartupState::failed);
            app.manage(startup);
            start_tool_path_capture();
            restore_workspace_access(app.handle());
            perf::mark("workspace_access_restored");
            #[cfg(any(target_os = "linux", all(debug_assertions, windows)))]
            {
                use tauri_plugin_deep_link::DeepLinkExt;
                if let Err(error) = app.handle().deep_link().register_all() {
                    eprintln!("[deep-link] registration failed error={error}");
                }
            }
            #[cfg(target_os = "linux")]
            linux_webview::install(app)?;
            let agent = agent::AgentManager::new(app.handle())
                .map_err(|error| format!("Could not start the Agents workspace: {error}"))?;
            app.manage(agent);
            perf::mark("agent_manager_ready");
            let app_data = app
                .path()
                .app_data_dir()
                .map_err(|error| format!("Could not resolve app data: {error}"))?;
            managed_tools::set_root(app_data.join("tools"));
            managed_tools::start_auto_update_thread();
            let push = push::PushState::new(&app_data)
                .map_err(|error| format!("Could not start push notifications: {error}"))?;
            app.manage(push);
            app.manage(usage::UsageState::new(app_data.join("usage")));
            let remote = remote::RemoteState::new(app.handle().clone());
            let remote =
                remote.map_err(|error| format!("Could not load remote settings: {error}"))?;
            remote.start_if_auto();
            app.manage(remote);
            let tray_app = app.handle().clone();
            perf::mark("remote_ready");
            std::thread::spawn(move || {
                if let Err(error) = tray::setup(&tray_app) {
                    eprintln!("[tray] setup failed error={error}");
                }
                perf::mark("tray_ready");
            });
            let notify_app = app.handle().clone();
            std::thread::spawn(move || {
                agent::notify::request_permission(&notify_app);
            });
            perf::mark("process_setup_end");
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while running Arc");
    app.run(|app_handle, event| match event {
        tauri::RunEvent::Exit => {
            hide_main_window_for_quit(app_handle);
            if let Some(agents) = app_handle.try_state::<agent::AgentManager>() {
                agents.flush_transcripts();
            }
            if let Some(processes) = app_handle.try_state::<process::ProcessManager>() {
                processes.shutdown();
            }
        }
        #[cfg(target_os = "macos")]
        tauri::RunEvent::Reopen { .. } => tray::show_main_window(app_handle),
        _ => {}
    });
}

#[cfg(test)]
pub(crate) mod test_support {
    use super::*;

    pub(crate) fn request(port: u16, path: &str) -> String {
        let mut stream = TcpStream::connect(("127.0.0.1", port)).unwrap();
        write!(
            stream,
            "GET {path} HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n"
        )
        .unwrap();
        let mut response = String::new();
        stream.read_to_string(&mut response).unwrap();
        response
    }

    pub(crate) fn request_with_host(port: u16, path: &str, host: &str) -> String {
        let mut stream = TcpStream::connect(("127.0.0.1", port)).unwrap();
        write!(
            stream,
            "GET {path} HTTP/1.1\r\nHost: {host}\r\nConnection: close\r\n\r\n"
        )
        .unwrap();
        let mut response = String::new();
        stream.read_to_string(&mut response).unwrap();
        response
    }

    pub(crate) fn test_dir(label: &str) -> PathBuf {
        static COUNTER: AtomicU64 = AtomicU64::new(0);
        let dir = std::env::temp_dir().join(format!(
            "arc-{label}-{}-{}-{}",
            std::process::id(),
            now_millis(),
            COUNTER.fetch_add(1, Ordering::Relaxed)
        ));
        fs::create_dir_all(&dir).unwrap();
        dir
    }
}
