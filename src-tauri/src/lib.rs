mod agent;
mod github;
mod http;
mod plugin;
mod preview;
mod process;
mod push;
mod remote;
mod terminal;
mod tray;
mod updater;
mod watcher;
mod workspace;

use agent::ids::percent_encode_path;
use base64::Engine as _;
use github::*;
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
use tauri::{ipc::Channel, Emitter, Manager, State};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_fs::FsExt;
use tauri_plugin_opener::OpenerExt;
use tauri_plugin_updater::{Update, UpdaterExt};
use terminal::*;
use updater::*;
use watcher::*;
use workspace::*;

#[cfg(target_os = "linux")]
mod webkit_features {
    use std::ffi::{c_char, c_int, c_void, CStr};

    type AllFeatures = unsafe extern "C" fn() -> *mut c_void;
    type ListLength = unsafe extern "C" fn(*mut c_void) -> usize;
    type ListGet = unsafe extern "C" fn(*mut c_void, usize) -> *mut c_void;
    type ListUnref = unsafe extern "C" fn(*mut c_void);
    type FeatureIdentifier = unsafe extern "C" fn(*mut c_void) -> *const c_char;
    type SetFeatureEnabled = unsafe extern "C" fn(*mut c_void, *mut c_void, c_int);

    unsafe fn symbol<T>(name: &CStr) -> Option<T> {
        let pointer = libc::dlsym(libc::RTLD_DEFAULT, name.as_ptr());
        if pointer.is_null() {
            None
        } else {
            Some(std::mem::transmute_copy(&pointer))
        }
    }

    pub fn disable_damage_compositing(settings: *mut c_void) {
        unsafe {
            let symbols: Option<(
                AllFeatures,
                ListLength,
                ListGet,
                ListUnref,
                FeatureIdentifier,
                SetFeatureEnabled,
            )> = (|| {
                Some((
                    symbol(c"webkit_settings_get_all_features")?,
                    symbol(c"webkit_feature_list_get_length")?,
                    symbol(c"webkit_feature_list_get")?,
                    symbol(c"webkit_feature_list_unref")?,
                    symbol(c"webkit_feature_get_identifier")?,
                    symbol(c"webkit_settings_set_feature_enabled")?,
                ))
            })();
            let Some((all_features, list_length, list_get, list_unref, identifier, set_enabled)) =
                symbols
            else {
                eprintln!("WebKit feature API unavailable; leaving compositing unchanged");
                return;
            };
            let list = all_features();
            if list.is_null() {
                eprintln!("WebKit returned no feature list; leaving compositing unchanged");
                return;
            }
            for index in 0..list_length(list) {
                let feature = list_get(list, index);
                if feature.is_null() {
                    continue;
                }
                let name = identifier(feature);
                if !name.is_null()
                    && CStr::from_ptr(name) == c"UseDamagingInformationForCompositing"
                {
                    set_enabled(settings, feature, 0);
                    break;
                }
            }
            list_unref(list);
        }
    }
}

fn find_executable(executable: &str) -> Option<PathBuf> {
    let candidate = Path::new(executable);
    if candidate.components().count() > 1 {
        return candidate.is_file().then(|| candidate.to_path_buf());
    }
    let path = env::var_os("PATH")?;
    for directory in env::split_paths(&path) {
        let full = directory.join(executable);
        if full.is_file() {
            return Some(full);
        }
        #[cfg(windows)]
        {
            for extension in env::var_os("PATHEXT")
                .map(|value| value.to_string_lossy().into_owned())
                .unwrap_or_else(|| ".EXE;.CMD;.BAT;.COM".to_string())
                .split(';')
            {
                let full = directory.join(format!("{executable}{extension}"));
                if full.is_file() {
                    return Some(full);
                }
            }
        }
    }
    None
}

#[tauri::command]
fn set_native_background_blur(window: tauri::WebviewWindow, enabled: bool) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        if enabled {
            window_vibrancy::apply_acrylic(&window, None)
        } else {
            window_vibrancy::clear_acrylic(&window)
        }
        .map_err(|error| error.to_string())
    }
    #[cfg(target_os = "linux")]
    {
        if enabled {
            window_vibrancy_wayland::apply_blur(&window, None)
        } else {
            match window_vibrancy_wayland::clear_blur(&window) {
                Err(
                    window_vibrancy_wayland::Error::UnsupportedPlatform(_)
                    | window_vibrancy_wayland::Error::UnsupportedPlatformVersion(_),
                ) => Ok(()),
                result => result,
            }
        }
        .map_err(|error| error.to_string())
    }
    #[cfg(target_os = "macos")]
    {
        if enabled {
            window_vibrancy::apply_vibrancy(
                &window,
                window_vibrancy::NSVisualEffectMaterial::UnderWindowBackground,
                None,
                None,
            )
        } else {
            window_vibrancy::clear_vibrancy(&window).map(|_| ())
        }
        .map_err(|error| error.to_string())
    }
    #[cfg(not(any(target_os = "windows", target_os = "linux", target_os = "macos")))]
    {
        let _ = (window, enabled);
        Err("Native desktop blur is unsupported on this platform.".to_string())
    }
}

#[cfg(target_os = "linux")]
const APPIMAGE_ENV_REMOVE: &[&str] = &[
    "APPDIR",
    "APPIMAGE",
    "APPIMAGE_EXTRACT_AND_RUN",
    "APPIMAGE_GTK_THEME",
    "ARGV0",
    "OWD",
    "GTK_THEME",
];

#[cfg(target_os = "linux")]
const APPIMAGE_PATH_LISTS: &[&str] = &[
    "PATH",
    "LD_LIBRARY_PATH",
    "XDG_DATA_DIRS",
    "PERLLIB",
    "PYTHONPATH",
    "QT_PLUGIN_PATH",
    "GI_TYPELIB_PATH",
    "GST_PLUGIN_SYSTEM_PATH",
    "GST_PLUGIN_SYSTEM_PATH_1_0",
];

/// Remove AppImage-only paths from env vars so child processes use the host system.
#[cfg(target_os = "linux")]
fn appimage_env_edits(
    appdir: &Path,
    vars: impl IntoIterator<Item = (std::ffi::OsString, std::ffi::OsString)>,
) -> Vec<(std::ffi::OsString, Option<std::ffi::OsString>)> {
    let appdir_text = appdir.to_string_lossy();
    let mut edits = Vec::new();
    for (key, value) in vars {
        let Some(name) = key.to_str() else { continue };
        if APPIMAGE_ENV_REMOVE.contains(&name) {
            edits.push((key, None));
            continue;
        }
        if !value.to_string_lossy().contains(&*appdir_text) {
            continue;
        }
        if APPIMAGE_PATH_LISTS.contains(&name) {
            let kept: Vec<PathBuf> = env::split_paths(&value)
                .filter(|path| !path.starts_with(appdir))
                .collect();
            if kept.is_empty() {
                edits.push((key, None));
            } else if let Ok(joined) = env::join_paths(kept) {
                edits.push((key, Some(joined)));
            }
        } else {
            edits.push((key, None));
        }
    }
    edits
}

#[cfg(target_os = "linux")]
fn appimage_env() -> Vec<(std::ffi::OsString, Option<std::ffi::OsString>)> {
    match env::var_os("APPDIR") {
        Some(appdir) => appimage_env_edits(Path::new(&appdir), env::vars_os()),
        None => Vec::new(),
    }
}

fn external_command(program: &str) -> Command {
    let mut command = Command::new(program);
    process::prepare_command(&mut command);
    #[cfg(target_os = "linux")]
    for (key, value) in appimage_env() {
        match value {
            Some(value) => {
                command.env(key, value);
            }
            None => {
                command.env_remove(key);
            }
        }
    }
    command
}

#[tauri::command]
fn open_external_url(app: tauri::AppHandle, url: String) -> Result<(), String> {
    if !(url.starts_with("http://") || url.starts_with("https://")) {
        return Err("Only http:// and https:// URLs can be opened.".to_string());
    }
    app.opener()
        .open_url(url, None::<&str>)
        .map_err(|error| error.to_string())
}

fn editor_program(editor: &str) -> Option<(&'static str, &'static str)> {
    match editor {
        "vscode" => Some(("code", "VS Code")),
        "cursor" => Some(("cursor", "Cursor")),
        "zed" => Some(("zed", "Zed")),
        _ => None,
    }
}

#[tauri::command(async)]
fn open_project_in_editor(path: String, editor: String) -> Result<(), String> {
    let (program, label) =
        editor_program(&editor).ok_or_else(|| "Unsupported editor.".to_string())?;
    let path = PathBuf::from(path)
        .canonicalize()
        .map_err(|error| format!("Could not access project: {error}"))?;
    if !path.is_dir() {
        return Err("Editor target is not a folder.".to_string());
    }
    let mut child = external_command(program)
        .arg(&path)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|_| format!("{label} is not installed on this computer."))?;
    thread::spawn(move || {
        let _ = child.wait();
    });
    Ok(())
}

fn now_millis() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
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

#[tauri::command]
fn app_quit(app: tauri::AppHandle) {
    app.exit(0);
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _argv, _cwd| {
            tray::show_main_window(app);
        }))
        .manage(process::ProcessManager::default())
        .manage(TerminalState::default())
        .manage(LocalHttpServerState::default())
        .manage(PluginProcessState::default())
        .manage(PluginSocketState::default())
        .manage(PluginHttpServerState::default())
        .manage(WatcherState::default())
        .manage(WorkspaceState::default())
        .manage(PickedWorkspaces::default())
        .manage(PendingUpdate(Mutex::new(None)))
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
            workspace_set_current,
            workspace_current,
            workspace_import_paths,
            remote::remote_config_get,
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
            remote::remote_sessions_list,
            remote::remote_session_revoke,
            remote::remote_session_revoke_all,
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
            workspace_save_file,
            github_diff,
            set_native_background_blur,
            terminal_spawn,
            terminal_write,
            terminal_resize,
            terminal_close,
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
            preview_server_stop,
            preview_frame_check,
            open_external_url,
            open_project_in_editor,
            github_cli_status,
            github_list_repos,
            github_clone_repo,
            updater_check,
            updater_install,
            agent::manager::agent_project_list,
            agent::manager::agent_project_pick,
            agent::manager::agent_project_add,
            agent::manager::agent_project_remove,
            agent::manager::agent_project_set_trust,
            agent::manager::agent_provider_list,
            agent::manager::agent_provider_status,
            agent::manager::agent_provider_start,
            agent::manager::agent_provider_stop,
            agent::manager::agent_provider_restart,
            agent::manager::agent_thread_list,
            agent::manager::agent_thread_create,
            agent::manager::agent_thread_open,
            agent::manager::agent_subagent_open,
            agent::manager::agent_thread_rename,
            agent::manager::agent_thread_set_model,
            agent::manager::agent_thread_set_permission_mode,
            agent::manager::agent_thread_archive,
            agent::manager::agent_thread_set_provider,
            agent::manager::agent_thread_delete,
            agent::manager::agent_thread_send,
            agent::manager::agent_terminal_launch,
            agent::manager::agent_terminal_session,
            agent::manager::agent_thread_interrupt,
            agent::manager::agent_model_list,
            agent::manager::agent_agent_list,
            agent::manager::agent_command_list,
            agent::manager::agent_skill_list,
            agent::manager::agent_approval_respond,
            agent::manager::agent_question_respond,
            agent::manager::agent_question_reject,
            agent::manager::agent_reconcile,
            agent::manager::agent_notification_prefs_set,
            agent::manager::agent_active_thread_set,
            agent::manager::agent_notification_test,
            push::push_status,
            push::push_test,
            app_hide_to_tray,
            app_quit
        ])
        .setup(|app| {
            #[cfg(target_os = "linux")]
            {
                use gtk::prelude::*;
                use std::sync::{Arc, Mutex};
                use webkit2gtk::{glib::object::ObjectType, WebViewExt};

                let handle = app.handle().clone();
                if let Some(window) = app.get_webview_window("main") {
                    window.with_webview(move |webview| {
                        let webview = webview.inner();
                        if let Some(settings) = WebViewExt::settings(&webview) {
                            webkit_features::disable_damage_compositing(settings.as_ptr().cast());
                        }
                        let previous_scale = Arc::new(Mutex::new(1.0_f64));
                        webview.connect_event(move |_, event| {
                            if let Some(pinch) = event.downcast_ref::<gdk::EventTouchpadPinch>() {
                                let mut previous = previous_scale.lock().unwrap();
                                let scale = pinch.scale();
                                let factor = if (scale - 1.0).abs() < f64::EPSILON {
                                    1.0
                                } else {
                                    scale / *previous
                                };
                                *previous = scale;
                                let _ = handle.emit("pinch-zoom", factor);
                                return gtk::glib::Propagation::Stop;
                            }
                            if let Some(scroll) = event.downcast_ref::<gdk::EventScroll>() {
                                if scroll.state().contains(gdk::ModifierType::CONTROL_MASK) {
                                    let (_, dy) = scroll.delta();
                                    let _ = handle.emit("pinch-zoom", (-dy * 0.08).exp());
                                    return gtk::glib::Propagation::Stop;
                                }
                            }
                            gtk::glib::Propagation::Proceed
                        });
                    })?;
                }
            }
            let agent = agent::AgentManager::new(app.handle())
                .map_err(|error| format!("Could not start the Agents workspace: {error}"))?;
            app.manage(agent);
            let push = push::PushState::new(
                &app.path()
                    .app_data_dir()
                    .map_err(|error| format!("Could not resolve app data: {error}"))?,
            )
            .map_err(|error| format!("Could not start push notifications: {error}"))?;
            app.manage(push);
            let remote = remote::RemoteState::new(app.handle().clone());
            let remote =
                remote.map_err(|error| format!("Could not load remote settings: {error}"))?;
            remote.start_if_auto();
            app.manage(remote);
            if let Err(error) = tray::setup(app.handle()) {
                eprintln!("[tray] setup failed error={error}");
            }
            agent::notify::request_permission(app.handle());
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while running Arc");
    app.run(|app_handle, event| match event {
        tauri::RunEvent::Exit => {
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

#[cfg(test)]
mod tests {
    use super::*;

    #[cfg(target_os = "linux")]
    #[test]
    fn strips_appimage_environment_for_child_processes() {
        use std::ffi::OsString;

        let appdir = Path::new("/tmp/.mount_Arc123");
        let vars = vec![
            (
                OsString::from("APPDIR"),
                OsString::from("/tmp/.mount_Arc123"),
            ),
            (
                OsString::from("APPIMAGE"),
                OsString::from("/home/user/Arc.AppImage"),
            ),
            (
                OsString::from("PATH"),
                OsString::from("/tmp/.mount_Arc123/usr/bin:/usr/bin:/tmp/.mount_Arc123/bin"),
            ),
            (
                OsString::from("PYTHONHOME"),
                OsString::from("/tmp/.mount_Arc123/usr/"),
            ),
            (
                OsString::from("LD_LIBRARY_PATH"),
                OsString::from("/tmp/.mount_Arc123/usr/lib"),
            ),
            (OsString::from("HOME"), OsString::from("/home/user")),
        ];

        let edits: std::collections::HashMap<_, _> =
            appimage_env_edits(appdir, vars).into_iter().collect();
        assert!(matches!(edits.get(&OsString::from("APPDIR")), Some(None)));
        assert!(matches!(edits.get(&OsString::from("APPIMAGE")), Some(None)));
        assert!(matches!(
            edits.get(&OsString::from("PYTHONHOME")),
            Some(None)
        ));
        assert!(matches!(
            edits.get(&OsString::from("LD_LIBRARY_PATH")),
            Some(None)
        ));
        assert_eq!(
            edits.get(&OsString::from("PATH")),
            Some(&Some(OsString::from("/usr/bin")))
        );
        assert!(!edits.contains_key(&OsString::from("HOME")));
    }
}
