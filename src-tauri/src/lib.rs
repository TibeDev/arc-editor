mod agent;
mod process;
mod push;
mod remote;
mod tray;

use agent::ids::percent_encode_path;
use base64::Engine as _;
use notify_debouncer_full::{
    new_debouncer,
    notify::{event::EventKind, event::ModifyKind, event::RenameMode, Event, RecommendedWatcher},
    Debouncer, RecommendedCache,
};
use portable_pty::{native_pty_system, CommandBuilder, MasterPty, PtySize};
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

#[derive(Default)]
struct TerminalState(Mutex<TerminalSessions>);

#[derive(Default)]
struct LocalHttpServerState(Mutex<HashMap<String, LocalHttpServer>>);

#[derive(Default)]
struct PluginProcessState(Mutex<HashMap<String, Arc<PluginProcess>>>);

struct PluginProcess {
    stdin: Mutex<Option<ChildStdin>>,
    child: Mutex<Child>,
    managed: Option<u64>,
}

#[derive(Default)]
struct PluginSocketState(Mutex<HashMap<String, Arc<PluginSocket>>>);

struct PluginSocket {
    writer: Mutex<PluginSocketConnection>,
    closer: PluginSocketCloser,
}

enum PluginSocketCloser {
    Tcp(TcpStream),
    #[cfg(unix)]
    Unix(std::os::unix::net::UnixStream),
    None,
}

impl PluginSocketCloser {
    fn for_connection(connection: &PluginSocketConnection) -> Self {
        match connection {
            PluginSocketConnection::Tcp(stream) => {
                stream.try_clone().map(Self::Tcp).unwrap_or(Self::None)
            }
            #[cfg(unix)]
            PluginSocketConnection::Unix(stream) => {
                stream.try_clone().map(Self::Unix).unwrap_or(Self::None)
            }
            #[cfg(windows)]
            PluginSocketConnection::Pipe(_) => Self::None,
        }
    }

    fn shutdown(&self) {
        match self {
            Self::Tcp(stream) => {
                let _ = stream.shutdown(Shutdown::Both);
            }
            #[cfg(unix)]
            Self::Unix(stream) => {
                let _ = stream.shutdown(Shutdown::Both);
            }
            Self::None => {}
        }
    }
}

enum PluginSocketConnection {
    Tcp(TcpStream),
    #[cfg(unix)]
    Unix(std::os::unix::net::UnixStream),
    #[cfg(windows)]
    Pipe(std::fs::File),
}

#[derive(Default)]
struct PluginHttpServerState(Mutex<HashMap<String, PluginHttpServer>>);

#[derive(Default)]
pub struct WorkspaceState(pub Mutex<Option<PathBuf>>);

#[derive(Default)]
struct PickedWorkspaces(Mutex<HashSet<PathBuf>>);

struct PluginHttpServer {
    stop: Arc<AtomicBool>,
    pending: Arc<Mutex<HashMap<String, std::sync::mpsc::Sender<HttpReply>>>>,
    thread: Option<JoinHandle<()>>,
    _active_connections: Arc<AtomicUsize>,
}

struct HttpReply {
    status: u16,
    headers: HashMap<String, String>,
    body: Vec<u8>,
}

#[derive(Serialize, Clone)]
struct PluginProcessOutput {
    id: String,
    stream: String,
    data: String,
}

#[derive(Serialize, Clone)]
struct PluginProcessExit {
    id: String,
    code: Option<i32>,
    signal: Option<String>,
}

#[derive(Serialize, Clone)]
struct PluginProcessErrorEvent {
    id: String,
    error: String,
}

#[derive(Serialize, Clone)]
struct TerminalExit {
    id: String,
    code: Option<u32>,
}

#[derive(Serialize, Clone)]
struct PluginSocketData {
    id: String,
    data: String,
}

#[derive(Serialize, Clone)]
struct PluginSocketClose {
    id: String,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct PluginHttpRequestEvent {
    id: String,
    request_id: String,
    method: String,
    url: String,
    headers: HashMap<String, String>,
    body: Vec<u8>,
}

#[derive(Serialize, Clone)]
struct PluginHttpServerInfo {
    id: String,
    url: String,
}

static PLUGIN_PROCESS_COUNTER: AtomicU64 = AtomicU64::new(0);
static PLUGIN_SOCKET_COUNTER: AtomicU64 = AtomicU64::new(0);
static PLUGIN_HTTP_COUNTER: AtomicU64 = AtomicU64::new(0);
static PLUGIN_REQUEST_COUNTER: AtomicU64 = AtomicU64::new(0);

/// Upper bound on concurrently handled HTTP connections per embedded server.
const MAX_SERVER_CONNECTIONS: usize = 64;

struct ConnectionSlot(Arc<AtomicUsize>);

impl Drop for ConnectionSlot {
    fn drop(&mut self) {
        self.0.fetch_sub(1, Ordering::AcqRel);
    }
}

fn acquire_connection_slot(active: &Arc<AtomicUsize>) -> Option<ConnectionSlot> {
    if active.fetch_add(1, Ordering::AcqRel) >= MAX_SERVER_CONNECTIONS {
        active.fetch_sub(1, Ordering::AcqRel);
        return None;
    }
    Some(ConnectionSlot(Arc::clone(active)))
}

impl Drop for PluginProcessState {
    fn drop(&mut self) {
        let Ok(processes) = self.0.get_mut() else {
            return;
        };
        for process in processes.values() {
            if let Ok(mut child) = process.child.lock() {
                if child.try_wait().ok().flatten().is_none() {
                    let _ = child.kill();
                }
                let _ = child.wait();
            }
        }
    }
}

impl Drop for PluginHttpServerState {
    fn drop(&mut self) {
        let Ok(servers) = self.0.get_mut() else {
            return;
        };
        for (_, mut server) in servers.drain() {
            server.stop.store(true, Ordering::Relaxed);
            if let Some(thread) = server.thread.take() {
                let _ = thread.join();
            }
        }
    }
}

struct LocalHttpServer {
    root: PathBuf,
    port: u16,
    stop: Arc<AtomicBool>,
    threads: Vec<JoinHandle<()>>,
    _active_connections: Arc<AtomicUsize>,
}

#[derive(Default)]
struct TerminalSessions {
    active: HashMap<String, Arc<TerminalProcess>>,
    starting: HashSet<String>,
    closed: VecDeque<String>,
}

struct TerminalProcess {
    master: Mutex<Box<dyn MasterPty + Send>>,
    writer: Mutex<Box<dyn Write + Send>>,
    child: Mutex<Box<dyn portable_pty::Child + Send + Sync>>,
    managed: Option<u64>,
}

#[derive(Serialize, Clone)]
struct TerminalOutput {
    id: String,
    data: String,
}

#[derive(Serialize, Clone)]
struct LocalServerInfo {
    root: String,
    url: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct GithubChange {
    path: String,
    status: String,
    staged: bool,
    unstaged: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct GithubCliStatus {
    git_installed: bool,
    gh_installed: bool,
    authenticated: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct GithubRepo {
    name_with_owner: String,
    description: Option<String>,
    is_private: bool,
    updated_at: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct GithubStatus {
    platform: String,
    git_installed: bool,
    gh_installed: bool,
    authenticated: bool,
    is_repo: bool,
    is_github_repo: bool,
    branch: Option<String>,
    branches: Vec<String>,
    remote: Option<String>,
    repo_url: Option<String>,
    ahead: usize,
    behind: usize,
    changes: Vec<GithubChange>,
    user_name: String,
    user_email: String,
}

impl Drop for LocalHttpServer {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::Relaxed);
        for thread in self.threads.drain(..) {
            let _ = thread.join();
        }
    }
}

impl Drop for LocalHttpServerState {
    fn drop(&mut self) {
        if let Ok(servers) = self.0.get_mut() {
            servers.clear();
        }
    }
}

impl Drop for TerminalState {
    fn drop(&mut self) {
        let Ok(sessions) = self.0.get_mut() else {
            return;
        };
        for process in sessions.active.values() {
            if let Ok(mut child) = process.child.lock() {
                if child.try_wait().ok().flatten().is_none() {
                    let _ = child.kill();
                }
                let _ = child.wait();
            }
        }
    }
}

#[tauri::command(async)]
fn terminal_spawn(
    app: tauri::AppHandle,
    state: State<'_, TerminalState>,
    processes: State<'_, process::ProcessManager>,
    id: String,
    cwd: Option<String>,
    command: Option<String>,
) -> Result<(), String> {
    {
        let mut sessions = state.0.lock().map_err(|error| error.to_string())?;
        if sessions.closed.iter().any(|closed| closed == &id) {
            return Err("Terminal session is closed".to_string());
        }
        if sessions.active.contains_key(&id) || sessions.starting.contains(&id) {
            return Ok(());
        }
        sessions.starting.insert(id.clone());
    }

    let spawned = (|| -> Result<(Arc<TerminalProcess>, Box<dyn Read + Send>), String> {
        let pty = native_pty_system();
        let pair = pty
            .openpty(PtySize {
                rows: 24,
                cols: 80,
                pixel_width: 0,
                pixel_height: 0,
            })
            .map_err(|error| error.to_string())?;
        #[cfg(target_os = "windows")]
        let shell = env::var("COMSPEC").unwrap_or_else(|_| "cmd.exe".to_string());
        #[cfg(not(target_os = "windows"))]
        let shell = CommandBuilder::new_default_prog().get_shell();
        let mut command_builder = CommandBuilder::new(&shell);
        #[cfg(target_os = "windows")]
        command_builder.arg("/Q");
        #[cfg(not(target_os = "windows"))]
        command_builder.arg("-i");
        command_builder.env("TERM", "xterm-256color");
        command_builder.env("COLORTERM", "truecolor");
        #[cfg(target_os = "linux")]
        for (key, value) in appimage_env() {
            match value {
                Some(value) => {
                    command_builder.env(key, value);
                }
                None => {
                    command_builder.env_remove(key);
                }
            }
        }
        if let Some(directory) = cwd.filter(|path| !path.is_empty()) {
            command_builder.cwd(directory);
        }
        let mut child = pair
            .slave
            .spawn_command(command_builder)
            .map_err(|error| error.to_string())?;
        drop(pair.slave);
        let managed = child
            .process_id()
            .and_then(|pid| processes.register(format!("terminal:{id}"), pid));
        if child.process_id().is_some() && managed.is_none() {
            let _ = child.kill();
            return Err("Application is shutting down.".to_string());
        }
        let reader = pair
            .master
            .try_clone_reader()
            .map_err(|error| error.to_string())?;
        let writer = pair
            .master
            .take_writer()
            .map_err(|error| error.to_string())?;
        let process = Arc::new(TerminalProcess {
            master: Mutex::new(pair.master),
            writer: Mutex::new(writer),
            child: Mutex::new(child),
            managed,
        });
        Ok((process, reader))
    })();

    let (process, reader) = match spawned {
        Ok(spawned) => spawned,
        Err(error) => {
            if let Ok(mut sessions) = state.0.lock() {
                sessions.starting.remove(&id);
            }
            return Err(error);
        }
    };

    {
        let mut sessions = match state.0.lock() {
            Ok(sessions) => sessions,
            Err(error) => {
                terminate_terminal(&process, &processes);
                return Err(error.to_string());
            }
        };
        sessions.starting.remove(&id);
        if sessions.closed.iter().any(|closed| closed == &id) {
            drop(sessions);
            terminate_terminal(&process, &processes);
            return Err("Terminal session is closed".to_string());
        }
        if sessions.active.contains_key(&id) {
            drop(sessions);
            terminate_terminal(&process, &processes);
            return Ok(());
        }
        sessions.active.insert(id.clone(), process.clone());
    }

    if let Some(command) = command.filter(|command| !command.trim().is_empty()) {
        let result = process
            .writer
            .lock()
            .map_err(|error| error.to_string())
            .and_then(|mut writer| {
                writer
                    .write_all(format!("{}\r", command.trim()).as_bytes())
                    .map_err(|error| error.to_string())
            });
        if let Err(error) = result {
            if let Ok(mut sessions) = state.0.lock() {
                sessions.active.remove(&id);
            }
            terminate_terminal(&process, &processes);
            return Err(error);
        }
    }

    std::thread::spawn(move || read_terminal_output(app, id, reader));
    Ok(())
}

fn terminate_terminal(process: &TerminalProcess, processes: &process::ProcessManager) {
    if let Some(managed) = process.managed {
        processes.stop(managed, Duration::ZERO);
    }
    if let Ok(mut child) = process.child.lock() {
        let _ = child.kill();
        let _ = child.wait();
    }
}

fn read_terminal_output(app: tauri::AppHandle, id: String, mut reader: Box<dyn Read + Send>) {
    let (sender, receiver) = sync_channel::<Vec<u8>>(4);
    std::thread::spawn(move || {
        let mut buffer = [0_u8; 16 * 1024];
        loop {
            match reader.read(&mut buffer) {
                Ok(0) | Err(_) => break,
                Ok(length) => {
                    if sender.send(buffer[..length].to_vec()).is_err() {
                        break;
                    }
                }
            }
        }
    });

    let mut pending = Vec::with_capacity(32 * 1024);
    loop {
        match receiver.recv_timeout(Duration::from_millis(8)) {
            Ok(chunk) => {
                pending.extend_from_slice(&chunk);
                if pending.len() >= 32 * 1024 && !emit_terminal_output(&app, &id, &mut pending) {
                    break;
                }
            }
            Err(RecvTimeoutError::Timeout) => {
                if !emit_terminal_output(&app, &id, &mut pending) {
                    break;
                }
            }
            Err(RecvTimeoutError::Disconnected) => {
                emit_terminal_output(&app, &id, &mut pending);
                break;
            }
        }
    }

    if let Some(state) = app.try_state::<TerminalState>() {
        let process = state
            .0
            .lock()
            .ok()
            .and_then(|mut sessions| sessions.active.remove(&id));
        if let Some(process) = process {
            if let Some(managed) = process.managed {
                if let Some(processes) = app.try_state::<process::ProcessManager>() {
                    processes.stop(managed, Duration::ZERO);
                }
            }
            if let Ok(mut child) = process.child.lock() {
                if child.try_wait().ok().flatten().is_none() {
                    let _ = child.kill();
                }
                let status = child.wait().ok();
                let _ = app.emit(
                    "terminal-exit",
                    TerminalExit {
                        id: id.clone(),
                        code: status.map(|status| status.exit_code()),
                    },
                );
            }
        }
    }
}

fn decode_utf8_chunk(bytes: &mut Vec<u8>) -> String {
    match std::str::from_utf8(bytes) {
        Ok(text) => {
            let decoded = text.to_string();
            bytes.clear();
            decoded
        }
        Err(error) => {
            let valid = error.valid_up_to();
            let mut decoded = String::from_utf8_lossy(&bytes[..valid]).into_owned();
            match error.error_len() {
                None => {
                    bytes.drain(..valid);
                }
                Some(_) => {
                    decoded.push_str(&String::from_utf8_lossy(&bytes[valid..]));
                    bytes.clear();
                }
            }
            decoded
        }
    }
}

fn emit_terminal_output(app: &tauri::AppHandle, id: &str, pending: &mut Vec<u8>) -> bool {
    if pending.is_empty() {
        return true;
    }
    let data = decode_utf8_chunk(pending);
    if data.is_empty() {
        return true;
    }
    app.emit(
        "terminal-output",
        TerminalOutput {
            id: id.to_string(),
            data,
        },
    )
    .is_ok()
}

#[tauri::command(async)]
fn terminal_write(state: State<'_, TerminalState>, id: String, data: String) -> Result<(), String> {
    let process = state
        .0
        .lock()
        .map_err(|error| error.to_string())?
        .active
        .get(&id)
        .cloned()
        .ok_or_else(|| "Terminal session not found".to_string())?;
    let mut writer = process.writer.lock().map_err(|error| error.to_string())?;
    writer
        .write_all(data.as_bytes())
        .map_err(|error| error.to_string())
}

#[tauri::command(async)]
fn terminal_resize(
    state: State<'_, TerminalState>,
    id: String,
    cols: u16,
    rows: u16,
) -> Result<(), String> {
    let process = state
        .0
        .lock()
        .map_err(|error| error.to_string())?
        .active
        .get(&id)
        .cloned()
        .ok_or_else(|| "Terminal session not found".to_string())?;
    let master = process.master.lock().map_err(|error| error.to_string())?;
    master
        .resize(PtySize {
            rows: rows.max(1),
            cols: cols.max(1),
            pixel_width: 0,
            pixel_height: 0,
        })
        .map_err(|error| error.to_string())
}

#[tauri::command(async)]
fn terminal_close(
    state: State<'_, TerminalState>,
    processes: State<'_, process::ProcessManager>,
    id: String,
) -> Result<(), String> {
    let process = {
        let mut sessions = state.0.lock().map_err(|error| error.to_string())?;
        if !sessions.closed.iter().any(|closed| closed == &id) {
            sessions.closed.push_back(id.clone());
            if sessions.closed.len() > 128 {
                sessions.closed.pop_front();
            }
        }
        sessions.active.remove(&id)
    };
    if let Some(process) = process {
        if let Some(managed) = process.managed {
            processes.stop(managed, Duration::ZERO);
        }
        if let Ok(mut child) = process.child.lock() {
            let _ = child.kill();
            let _ = child.wait();
        }
    }
    Ok(())
}

#[tauri::command]
async fn workspace_pick(app: tauri::AppHandle) -> Result<Option<String>, String> {
    let dialog = app.dialog().file().set_title("Open workspace");
    let folder = if let Some(window) = app.get_webview_window("main") {
        dialog.set_parent(&window).blocking_pick_folder()
    } else {
        dialog.blocking_pick_folder()
    };
    let Some(folder) = folder else {
        return Ok(None);
    };
    let path = folder.into_path().map_err(|error| error.to_string())?;
    if let Ok(canonical) = path.canonicalize() {
        app.state::<PickedWorkspaces>()
            .0
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .insert(canonical);
    }
    Ok(Some(path.to_string_lossy().into_owned()))
}

static SAVE_PROMPT_BUSY: AtomicBool = AtomicBool::new(false);

struct SavePromptGuard;

impl Drop for SavePromptGuard {
    fn drop(&mut self) {
        SAVE_PROMPT_BUSY.store(false, Ordering::Release);
    }
}

#[tauri::command]
async fn save_builder_prompt(
    app: tauri::AppHandle,
    file_name: String,
    content: String,
) -> Result<Option<String>, String> {
    if SAVE_PROMPT_BUSY.swap(true, Ordering::AcqRel) {
        return Err("A save dialog is already open.".into());
    }
    let _guard = SavePromptGuard;
    let dialog = app
        .dialog()
        .file()
        .set_title("Save Arc build prompt")
        .set_file_name(&file_name)
        .add_filter("Markdown", &["md"]);
    let selected = if let Some(window) = app.get_webview_window("main") {
        dialog.set_parent(&window).blocking_save_file()
    } else {
        dialog.blocking_save_file()
    };
    let Some(selected) = selected else {
        return Ok(None);
    };
    let path = selected.into_path().map_err(|error| error.to_string())?;
    std::fs::write(&path, content).map_err(|error| format!("Could not save prompt: {error}"))?;
    Ok(Some(path.to_string_lossy().into_owned()))
}

#[tauri::command]
fn workspace_access_allowed(app: tauri::AppHandle, root: String) -> Result<bool, String> {
    let root = PathBuf::from(root)
        .canonicalize()
        .map_err(|error| format!("Could not access folder: {error}"))?;
    Ok(app.fs_scope().is_allowed(root))
}

#[tauri::command(async)]
fn workspace_grant_access(app: tauri::AppHandle, root: String) -> Result<bool, String> {
    let root = PathBuf::from(root)
        .canonicalize()
        .map_err(|error| format!("Could not access folder: {error}"))?;
    if !root.is_dir() {
        return Err("Workspace path is not a folder.".to_string());
    }
    let scope = app.fs_scope();
    if scope.is_allowed(&root) {
        return Ok(true);
    }
    let picked = app
        .state::<PickedWorkspaces>()
        .0
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .contains(&root);
    if !picked && !confirm_workspace_access(&app, &root) {
        return Ok(false);
    }
    scope
        .allow_directory(&root, true)
        .map_err(|error| error.to_string())?;
    Ok(true)
}

fn confirm_workspace_access(app: &tauri::AppHandle, root: &Path) -> bool {
    use tauri_plugin_dialog::{MessageDialogButtons, MessageDialogKind};
    let dialog = app
        .dialog()
        .message(format!(
            "Arc needs permission to read and edit files in this folder and its subfolders:\n\n{}\n\nGrant access for this app session?",
            root.display()
        ))
        .title("Allow folder access?")
        .kind(MessageDialogKind::Warning)
        .buttons(MessageDialogButtons::OkCancelCustom(
            "Allow".to_string(),
            "Cancel".to_string(),
        ));
    let dialog = match app.get_webview_window("main") {
        Some(window) => dialog.parent(&window),
        None => dialog,
    };
    dialog.blocking_show()
}

#[derive(serde::Deserialize)]
struct HiddenPathGrant {
    path: String,
    directory: bool,
}

#[tauri::command]
fn workspace_allow_hidden_paths(
    app: tauri::AppHandle,
    root: String,
    paths: Vec<HiddenPathGrant>,
) -> Result<(), String> {
    if paths.is_empty() {
        return Ok(());
    }
    let root = PathBuf::from(root)
        .canonicalize()
        .map_err(|error| format!("Could not access workspace: {error}"))?;
    let scope = app.fs_scope();
    for entry in paths {
        let path = PathBuf::from(entry.path)
            .canonicalize()
            .map_err(|error| format!("Could not access hidden path: {error}"))?;
        if !path.starts_with(&root) {
            return Err("Hidden path is outside the workspace.".to_string());
        }
        if scope.is_allowed(&path) {
            continue;
        }
        if entry.directory {
            scope
                .allow_directory(path, true)
                .map_err(|error| error.to_string())?;
        } else {
            scope.allow_file(path).map_err(|error| error.to_string())?;
        }
    }
    Ok(())
}

#[tauri::command]
fn workspace_set_current(
    app: tauri::AppHandle,
    state: State<'_, WorkspaceState>,
    root: String,
) -> Result<String, String> {
    let path = PathBuf::from(root.trim())
        .canonicalize()
        .map_err(|error| format!("Could not access workspace: {error}"))?;
    if !path.is_dir() {
        return Err("Workspace path is not a folder.".to_string());
    }
    let value = path.to_string_lossy().into_owned();
    *state
        .0
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner()) = Some(path);
    let _ = app.emit(
        "workspace://changed",
        serde_json::json!({ "workspace": value }),
    );
    Ok(value)
}

#[tauri::command]
fn workspace_current(state: State<'_, WorkspaceState>) -> Option<String> {
    state
        .0
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .as_ref()
        .map(|path| path.to_string_lossy().into_owned())
}

#[derive(Serialize)]
struct ImportResult {
    name: String,
    path: Option<String>,
    error: Option<String>,
}

#[tauri::command]
async fn workspace_import_paths(
    app: tauri::AppHandle,
    workspace: String,
    destination: String,
    sources: Vec<String>,
) -> Result<Vec<ImportResult>, String> {
    let workspace = PathBuf::from(workspace)
        .canonicalize()
        .map_err(|error| format!("Could not access workspace: {error}"))?;
    if !workspace.is_dir() {
        return Err("Workspace path is not a folder.".to_string());
    }
    if !app.fs_scope().is_allowed(&workspace) {
        return Err("Workspace is outside approved access.".to_string());
    }
    let destination = workspace
        .join(destination)
        .canonicalize()
        .map_err(|error| format!("Could not access destination: {error}"))?;
    if !destination_within_workspace(&workspace, &destination) {
        return Err("Destination is outside the workspace.".to_string());
    }
    if !destination.is_dir() {
        return Err("Destination is not a folder.".to_string());
    }
    tauri::async_runtime::spawn_blocking(move || {
        import_workspace_paths(&workspace, &destination, &sources)
    })
    .await
    .map_err(|error| error.to_string())
}

fn destination_within_workspace(workspace: &Path, destination: &Path) -> bool {
    destination.starts_with(workspace)
}

fn import_workspace_paths(
    workspace: &Path,
    destination: &Path,
    sources: &[String],
) -> Vec<ImportResult> {
    sources
        .iter()
        .map(|source| import_workspace_path(workspace, destination, source))
        .collect()
}

fn import_workspace_path(workspace: &Path, destination: &Path, source: &str) -> ImportResult {
    let source_path = PathBuf::from(source);
    let name = source_path
        .file_name()
        .map(|name| name.to_os_string())
        .unwrap_or_default();
    let name_text = if name.is_empty() {
        source.to_string()
    } else {
        name.to_string_lossy().into_owned()
    };
    let fail = |error: String| ImportResult {
        name: name_text.clone(),
        path: None,
        error: Some(error),
    };
    if name.is_empty() || name == std::ffi::OsStr::new(".") || name == std::ffi::OsStr::new("..") {
        return fail("Source has no usable file name.".to_string());
    }
    let metadata = match fs::symlink_metadata(&source_path) {
        Ok(metadata) => metadata,
        Err(error) => return fail(format!("Could not read source: {error}")),
    };
    if metadata.file_type().is_symlink() {
        return fail("Symbolic links are not imported.".to_string());
    }
    if !metadata.is_file() && !metadata.is_dir() {
        return fail("Only regular files and folders can be imported.".to_string());
    }
    let source_path = match source_path.canonicalize() {
        Ok(path) => path,
        Err(error) => return fail(format!("Could not resolve source: {error}")),
    };
    let is_directory = metadata.is_dir();
    if is_directory && destination.starts_with(&source_path) {
        return fail("Cannot copy a folder into itself or one of its subfolders.".to_string());
    }
    let target = unique_import_destination(destination, &name, is_directory);
    let mut skipped = Vec::new();
    let copied = if is_directory {
        copy_import_directory(&source_path, &target, &mut skipped)
    } else {
        fs::copy(&source_path, &target)
            .map(|_| ())
            .map_err(|error| format!("Could not copy file: {error}"))
    };
    match copied {
        Ok(()) => ImportResult {
            name: name_text,
            path: Some(relative_import_path(workspace, &target)),
            error: if skipped.is_empty() {
                None
            } else {
                Some(format!("Skipped {} unsupported item(s).", skipped.len()))
            },
        },
        Err(error) => {
            if is_directory {
                let _ = fs::remove_dir_all(&target);
            } else {
                let _ = fs::remove_file(&target);
            }
            fail(error)
        }
    }
}

fn relative_import_path(workspace: &Path, path: &Path) -> String {
    path.strip_prefix(workspace)
        .unwrap_or(path)
        .to_string_lossy()
        .replace('\\', "/")
}

fn copy_import_directory(
    source: &Path,
    destination: &Path,
    skipped: &mut Vec<PathBuf>,
) -> Result<(), String> {
    fs::create_dir_all(destination).map_err(|error| format!("Could not create folder: {error}"))?;
    for entry in fs::read_dir(source).map_err(|error| format!("Could not read folder: {error}"))? {
        let entry = entry.map_err(|error| format!("Could not read folder entry: {error}"))?;
        let path = entry.path();
        let file_type = entry
            .file_type()
            .map_err(|error| format!("Could not inspect entry: {error}"))?;
        if file_type.is_symlink() || (!file_type.is_file() && !file_type.is_dir()) {
            skipped.push(path);
            continue;
        }
        let target = destination.join(entry.file_name());
        if file_type.is_dir() {
            copy_import_directory(&path, &target, skipped)?;
        } else {
            fs::copy(&path, &target)
                .map_err(|error| format!("Could not copy {}: {error}", path.display()))?;
        }
    }
    Ok(())
}

fn import_name(name: &std::ffi::OsStr, is_directory: bool, index: usize) -> std::ffi::OsString {
    if index == 0 {
        return name.to_os_string();
    }
    let suffix = if index == 1 {
        " copy".to_string()
    } else {
        format!(" copy {index}")
    };
    let path = Path::new(name);
    let stem = path.file_stem().unwrap_or(name);
    let extension = if is_directory { None } else { path.extension() };
    let mut result = if is_directory {
        name.to_os_string()
    } else {
        stem.to_os_string()
    };
    result.push(suffix);
    if let Some(extension) = extension {
        result.push(".");
        result.push(extension);
    }
    result
}

fn unique_import_destination(
    directory: &Path,
    name: &std::ffi::OsStr,
    is_directory: bool,
) -> PathBuf {
    let mut index = 0;
    loop {
        let candidate = directory.join(import_name(name, is_directory, index));
        if fs::symlink_metadata(&candidate).is_err() {
            return candidate;
        }
        index += 1;
    }
}

#[tauri::command(async)]
fn plugin_process_is_running(names: Vec<String>) -> Result<bool, String> {
    if names.is_empty()
        || names.iter().any(|name| {
            name.is_empty()
                || name.contains('/')
                || name.contains('\\')
                || name.chars().any(char::is_whitespace)
        })
    {
        return Err("Process names must be non-empty executable names.".to_string());
    }
    #[cfg(target_os = "linux")]
    {
        let processes = fs::read_dir("/proc")
            .map_err(|error| format!("Could not inspect running processes: {error}"))?;
        for process in processes.flatten() {
            if !process
                .file_name()
                .to_string_lossy()
                .chars()
                .all(|character| character.is_ascii_digit())
            {
                continue;
            }
            let command_line = fs::read(process.path().join("cmdline")).unwrap_or_default();
            let matches = command_line
                .split(|byte| *byte == 0)
                .filter_map(|argument| std::str::from_utf8(argument).ok())
                .filter_map(|argument| Path::new(argument).file_name())
                .any(|name| {
                    names
                        .iter()
                        .any(|candidate| name.to_string_lossy() == candidate.as_str())
                });
            if matches {
                return Ok(true);
            }
        }
        Ok(false)
    }
    #[cfg(not(target_os = "linux"))]
    {
        Ok(false)
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ProcessExecResult {
    stdout: String,
    stderr: String,
    code: Option<i32>,
    signal: Option<String>,
}

fn process_exit_signal(status: &std::process::ExitStatus) -> Option<String> {
    #[cfg(unix)]
    {
        use std::os::unix::process::ExitStatusExt;
        status.signal().map(|signal| signal.to_string())
    }
    #[cfg(not(unix))]
    {
        let _ = status;
        None
    }
}

fn stream_process_output(
    app: tauri::AppHandle,
    id: String,
    stream: &'static str,
    mut reader: Box<dyn Read + Send>,
) {
    let (sender, receiver) = sync_channel::<Vec<u8>>(4);
    std::thread::spawn(move || {
        let mut buffer = [0_u8; 16 * 1024];
        loop {
            match reader.read(&mut buffer) {
                Ok(0) | Err(_) => break,
                Ok(length) => {
                    if sender.send(buffer[..length].to_vec()).is_err() {
                        break;
                    }
                }
            }
        }
    });

    let mut pending: Vec<u8> = Vec::with_capacity(32 * 1024);
    let emit = |pending: &mut Vec<u8>, finalize: bool| {
        if pending.is_empty() {
            return;
        }
        let mut data = decode_utf8_chunk(pending);
        if finalize && !pending.is_empty() {
            data.push_str(&String::from_utf8_lossy(pending));
            pending.clear();
        }
        if data.is_empty() {
            return;
        }
        let _ = app.emit(
            "plugin-process-output",
            PluginProcessOutput {
                id: id.clone(),
                stream: stream.to_string(),
                data,
            },
        );
    };
    loop {
        match receiver.recv_timeout(Duration::from_millis(8)) {
            Ok(chunk) => {
                pending.extend_from_slice(&chunk);
                if pending.len() >= 32 * 1024 {
                    emit(&mut pending, false);
                }
            }
            Err(RecvTimeoutError::Timeout) => emit(&mut pending, false),
            Err(RecvTimeoutError::Disconnected) => {
                emit(&mut pending, true);
                break;
            }
        }
    }
}

#[allow(clippy::too_many_arguments)]
#[tauri::command]
fn plugin_process_spawn(
    app: tauri::AppHandle,
    state: State<'_, PluginProcessState>,
    processes: State<'_, process::ProcessManager>,
    plugin_id: String,
    executable: String,
    args: Vec<String>,
    cwd: Option<String>,
    env: Option<HashMap<String, String>>,
) -> Result<String, String> {
    if executable.trim().is_empty() {
        return Err("An executable is required.".to_string());
    }
    let id = format!(
        "{plugin_id}-{}-{}",
        now_millis(),
        PLUGIN_PROCESS_COUNTER.fetch_add(1, Ordering::Relaxed)
    );
    let mut command = external_command(&executable);
    command
        .args(&args)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    if let Some(directory) = cwd.filter(|path| !path.is_empty()) {
        command.current_dir(directory);
    }
    for (key, value) in env.unwrap_or_default() {
        command.env(key, value);
    }
    let mut child = command
        .spawn()
        .map_err(|error| format!("Could not spawn {executable}: {error}"))?;
    let managed = processes.register(format!("plugin:{executable}"), child.id());
    if managed.is_none() {
        let _ = child.kill();
        let _ = child.wait();
        return Err("Application is shutting down.".to_string());
    }
    let stdin = child.stdin.take();
    let stdout = child.stdout.take();
    let stderr = child.stderr.take();
    let process = Arc::new(PluginProcess {
        stdin: Mutex::new(stdin),
        child: Mutex::new(child),
        managed,
    });
    let insertion = match state.0.lock() {
        Ok(mut processes) => {
            processes.insert(id.clone(), process.clone());
            Ok(())
        }
        Err(error) => Err(error.to_string()),
    };
    if let Err(error) = insertion {
        if let Some(managed) = managed {
            processes.unregister(managed);
        }
        if let Ok(mut child) = process.child.lock() {
            let _ = child.kill();
            let _ = child.wait();
        }
        return Err(error);
    }
    if let Some(stdout) = stdout {
        let app = app.clone();
        let output_id = id.clone();
        std::thread::spawn(move || {
            stream_process_output(app, output_id, "stdout", Box::new(stdout))
        });
    }
    if let Some(stderr) = stderr {
        let app = app.clone();
        let output_id = id.clone();
        std::thread::spawn(move || {
            stream_process_output(app, output_id, "stderr", Box::new(stderr))
        });
    }
    let app_exit = app.clone();
    let exit_id = id.clone();
    std::thread::spawn(move || {
        let mut interval = Duration::from_millis(50);
        loop {
            let status = {
                let Ok(mut child) = process.child.lock() else {
                    break;
                };
                match child.try_wait() {
                    Ok(Some(status)) => {
                        if let Some(managed) = process.managed {
                            if let Some(processes) = app_exit.try_state::<process::ProcessManager>()
                            {
                                processes.unregister(managed);
                            }
                        }
                        Some(status)
                    }
                    Ok(None) => None,
                    Err(ref error) => {
                        let _ = app_exit.emit(
                            "plugin-process-error",
                            PluginProcessErrorEvent {
                                id: exit_id.clone(),
                                error: error.to_string(),
                            },
                        );
                        break;
                    }
                }
            };
            if let Some(status) = status {
                let _ = app_exit.emit(
                    "plugin-process-exit",
                    PluginProcessExit {
                        id: exit_id.clone(),
                        code: status.code(),
                        signal: process_exit_signal(&status),
                    },
                );
                eprintln!(
                    "[process] event=exit id={exit_id} code={:?} signal={:?}",
                    status.code(),
                    process_exit_signal(&status)
                );
                if let Some(state) = app_exit.try_state::<PluginProcessState>() {
                    if let Ok(mut processes) = state.0.lock() {
                        processes.remove(&exit_id);
                    }
                }
                break;
            }
            std::thread::sleep(interval);
            interval = (interval * 2).min(Duration::from_millis(500));
        }
    });
    Ok(id)
}

#[tauri::command(async)]
fn plugin_process_write(
    state: State<'_, PluginProcessState>,
    id: String,
    data: String,
) -> Result<(), String> {
    let process = {
        let processes = state.0.lock().map_err(|error| error.to_string())?;
        processes.get(&id).cloned()
    };
    let process = process.ok_or_else(|| "Process is not running.".to_string())?;
    let mut stdin = process.stdin.lock().map_err(|error| error.to_string())?;
    let stdin = stdin
        .as_mut()
        .ok_or_else(|| "Process stdin is closed.".to_string())?;
    stdin
        .write_all(data.as_bytes())
        .map_err(|error| error.to_string())
}

#[tauri::command(async)]
fn plugin_process_close_stdin(
    state: State<'_, PluginProcessState>,
    id: String,
) -> Result<(), String> {
    let process = {
        let processes = state.0.lock().map_err(|error| error.to_string())?;
        processes.get(&id).cloned()
    };
    let process = process.ok_or_else(|| "Process is not running.".to_string())?;
    process
        .stdin
        .lock()
        .map_err(|error| error.to_string())?
        .take();
    Ok(())
}

#[tauri::command(async)]
fn plugin_process_stop(
    state: State<'_, PluginProcessState>,
    processes: State<'_, process::ProcessManager>,
    id: String,
    timeout_ms: Option<u64>,
) -> Result<(), String> {
    let process = {
        let processes = state.0.lock().map_err(|error| error.to_string())?;
        processes.get(&id).cloned()
    };
    let Some(process) = process else {
        return Ok(());
    };
    let timeout = Duration::from_millis(timeout_ms.unwrap_or(2000));
    let exited = process
        .child
        .lock()
        .map_err(|error| error.to_string())?
        .try_wait()
        .map_err(|error| error.to_string())?
        .is_some();
    if exited {
        return Ok(());
    }
    if let Some(managed) = process.managed {
        processes.stop(managed, timeout);
    }
    let mut child = process.child.lock().map_err(|error| error.to_string())?;
    if child
        .try_wait()
        .map_err(|error| error.to_string())?
        .is_none()
    {
        let _ = child.kill();
    }
    let deadline = Instant::now() + timeout;
    while Instant::now() < deadline {
        if child
            .try_wait()
            .map_err(|error| error.to_string())?
            .is_some()
        {
            return Ok(());
        }
        std::thread::sleep(Duration::from_millis(20));
    }
    Ok(())
}

#[tauri::command(async)]
fn plugin_process_exec(
    processes: State<'_, process::ProcessManager>,
    executable: String,
    args: Vec<String>,
    cwd: Option<String>,
    env: Option<HashMap<String, String>>,
    timeout_ms: Option<u64>,
) -> Result<ProcessExecResult, String> {
    const MAX_EXEC_OUTPUT: usize = 4 * 1024 * 1024;

    fn read_capped<R: Read>(mut reader: R, cap: usize) -> Vec<u8> {
        let mut output = Vec::new();
        let mut buffer = [0_u8; 8192];
        loop {
            match reader.read(&mut buffer) {
                Ok(0) | Err(_) => break,
                Ok(length) => {
                    let room = cap.saturating_sub(output.len());
                    if room > 0 {
                        output.extend_from_slice(&buffer[..length.min(room)]);
                    }
                }
            }
        }
        output
    }

    if executable.trim().is_empty() {
        return Err("An executable is required.".to_string());
    }
    let mut command = external_command(&executable);
    command
        .args(&args)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    if let Some(directory) = cwd.filter(|path| !path.is_empty()) {
        command.current_dir(directory);
    }
    for (key, value) in env.unwrap_or_default() {
        command.env(key, value);
    }
    let mut child = command
        .spawn()
        .map_err(|error| format!("Could not run {executable}: {error}"))?;
    let managed = processes.register(format!("exec:{executable}"), child.id());
    if managed.is_none() {
        let _ = child.kill();
        let _ = child.wait();
        return Err("Application is shutting down.".to_string());
    }
    let (stdout_tx, stdout_rx) = channel();
    if let Some(stdout) = child.stdout.take() {
        thread::spawn(move || {
            let _ = stdout_tx.send(read_capped(stdout, MAX_EXEC_OUTPUT));
        });
    }
    let (stderr_tx, stderr_rx) = channel();
    if let Some(stderr) = child.stderr.take() {
        thread::spawn(move || {
            let _ = stderr_tx.send(read_capped(stderr, MAX_EXEC_OUTPUT));
        });
    }
    let deadline = timeout_ms
        .filter(|millis| *millis > 0)
        .map(|millis| Instant::now() + Duration::from_millis(millis));
    let mut timed_out = false;
    let status = loop {
        match child.try_wait() {
            Ok(Some(status)) => break Some(status),
            Ok(None) => {}
            Err(error) => {
                if let Some(managed) = managed {
                    processes.stop(managed, Duration::from_millis(200));
                }
                let _ = child.wait();
                return Err(format!("Could not run {executable}: {error}"));
            }
        }
        if deadline.is_some_and(|deadline| Instant::now() >= deadline) {
            timed_out = true;
            if let Some(managed) = managed {
                processes.stop(managed, Duration::from_millis(200));
            }
            let _ = child.kill();
            break child.wait().ok();
        }
        thread::sleep(Duration::from_millis(20));
    };
    if !timed_out {
        if let Some(managed) = managed {
            processes.unregister(managed);
        }
    }
    let reader_timeout = Duration::from_millis(500);
    let stdout = stdout_rx.recv_timeout(reader_timeout);
    let stderr = stderr_rx.recv_timeout(reader_timeout);
    // A grandchild can inherit stdout/stderr and keep the pipe open after the
    // child exits. Kill the process group so the pipes close instead of
    // blocking this command past its deadline.
    if (stdout.is_err() || stderr.is_err()) && !timed_out {
        if let Some(managed) = managed {
            processes.stop(managed, Duration::from_millis(200));
        }
    }
    let stdout = stdout.unwrap_or_default();
    let stderr = stderr.unwrap_or_default();
    Ok(ProcessExecResult {
        stdout: String::from_utf8_lossy(&stdout).into_owned(),
        stderr: String::from_utf8_lossy(&stderr).into_owned(),
        code: status.as_ref().and_then(|status| status.code()),
        signal: status.as_ref().and_then(process_exit_signal),
    })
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

#[tauri::command(async)]
fn plugin_process_which(executable: String) -> Result<Option<String>, String> {
    Ok(find_executable(&executable).map(|path| path.to_string_lossy().into_owned()))
}

#[tauri::command(async)]
fn plugin_socket_connect(
    app: tauri::AppHandle,
    state: State<'_, PluginSocketState>,
    plugin_id: String,
    transport: String,
    target: String,
    timeout_ms: Option<u64>,
) -> Result<String, String> {
    let id = format!(
        "{plugin_id}-{}-{}",
        now_millis(),
        PLUGIN_SOCKET_COUNTER.fetch_add(1, Ordering::Relaxed)
    );
    let timeout = Duration::from_millis(timeout_ms.unwrap_or(10_000));
    let (connection, reader): (PluginSocketConnection, Box<dyn Read + Send>) = match transport
        .as_str()
    {
        "tcp" => {
            let address = target
                .to_socket_addrs()
                .map_err(|error| error.to_string())?
                .next()
                .ok_or_else(|| "Could not resolve address.".to_string())?;
            let stream =
                TcpStream::connect_timeout(&address, timeout).map_err(|error| error.to_string())?;
            let reader = stream.try_clone().map_err(|error| error.to_string())?;
            (PluginSocketConnection::Tcp(stream), Box::new(reader))
        }
        "unix" => {
            #[cfg(unix)]
            {
                let stream = std::os::unix::net::UnixStream::connect(&target)
                    .map_err(|error| error.to_string())?;
                let reader = stream.try_clone().map_err(|error| error.to_string())?;
                (PluginSocketConnection::Unix(stream), Box::new(reader))
            }
            #[cfg(not(unix))]
            {
                return Err("Unix-domain sockets are not supported on this platform.".to_string());
            }
        }
        "pipe" => {
            #[cfg(windows)]
            {
                let file = std::fs::OpenOptions::new()
                    .read(true)
                    .write(true)
                    .open(format!(r"\\.\pipe\{target}"))
                    .map_err(|error| error.to_string())?;
                let reader = file.try_clone().map_err(|error| error.to_string())?;
                (PluginSocketConnection::Pipe(file), Box::new(reader))
            }
            #[cfg(not(windows))]
            {
                return Err("Named pipes are only supported on Windows.".to_string());
            }
        }
        _ => return Err(format!("Unsupported socket transport: {transport}")),
    };
    state.0.lock().map_err(|error| error.to_string())?.insert(
        id.clone(),
        Arc::new(PluginSocket {
            closer: PluginSocketCloser::for_connection(&connection),
            writer: Mutex::new(connection),
        }),
    );
    let read_id = id.clone();
    std::thread::spawn(move || {
        let mut reader = reader;
        let mut buffer = [0_u8; 16 * 1024];
        loop {
            match reader.read(&mut buffer) {
                Ok(0) | Err(_) => break,
                Ok(length) => {
                    if app
                        .emit(
                            "plugin-socket-data",
                            PluginSocketData {
                                id: read_id.clone(),
                                data: base64::engine::general_purpose::STANDARD
                                    .encode(&buffer[..length]),
                            },
                        )
                        .is_err()
                    {
                        break;
                    }
                }
            }
        }
        let _ = app.emit(
            "plugin-socket-close",
            PluginSocketClose {
                id: read_id.clone(),
            },
        );
        if let Some(state) = app.try_state::<PluginSocketState>() {
            if let Ok(mut sockets) = state.0.lock() {
                sockets.remove(&read_id);
            }
        }
    });
    Ok(id)
}

#[tauri::command(async)]
fn plugin_socket_write(
    state: State<'_, PluginSocketState>,
    id: String,
    data: Vec<u8>,
) -> Result<(), String> {
    let socket = state
        .0
        .lock()
        .map_err(|error| error.to_string())?
        .get(&id)
        .cloned()
        .ok_or_else(|| "Socket is not connected.".to_string())?;
    let mut socket = socket.writer.lock().map_err(|error| error.to_string())?;
    match &mut *socket {
        PluginSocketConnection::Tcp(stream) => {
            stream.write_all(&data).map_err(|error| error.to_string())
        }
        #[cfg(unix)]
        PluginSocketConnection::Unix(stream) => {
            stream.write_all(&data).map_err(|error| error.to_string())
        }
        #[cfg(windows)]
        PluginSocketConnection::Pipe(file) => {
            file.write_all(&data).map_err(|error| error.to_string())
        }
    }
}

#[tauri::command(async)]
fn plugin_socket_close(state: State<'_, PluginSocketState>, id: String) -> Result<(), String> {
    let socket = state
        .0
        .lock()
        .map_err(|error| error.to_string())?
        .remove(&id);
    if let Some(socket) = socket {
        socket.closer.shutdown();
    }
    Ok(())
}

type HttpRequestParts = (String, String, HashMap<String, String>, Vec<u8>);

fn read_http_request(stream: &mut TcpStream) -> Result<HttpRequestParts, String> {
    const MAX_HTTP_BODY: usize = 16 * 1024 * 1024;
    stream
        .set_read_timeout(Some(Duration::from_secs(15)))
        .map_err(|error| error.to_string())?;
    let mut buffer = Vec::new();
    let mut chunk = [0_u8; 4096];
    let header_end = loop {
        let length = stream.read(&mut chunk).map_err(|error| error.to_string())?;
        if length == 0 {
            return Err("Connection closed before request headers.".to_string());
        }
        buffer.extend_from_slice(&chunk[..length]);
        if let Some(index) = buffer.windows(4).position(|window| window == b"\r\n\r\n") {
            break index + 4;
        }
        if buffer.len() > 64 * 1024 {
            return Err("Request headers are too large.".to_string());
        }
    };
    let header_text = String::from_utf8_lossy(&buffer[..header_end]).into_owned();
    let mut lines = header_text.split("\r\n");
    let request_line = lines.next().unwrap_or_default();
    let mut parts = request_line.split_whitespace();
    let method = parts.next().unwrap_or("GET").to_string();
    let url = parts.next().unwrap_or("/").to_string();
    let mut headers = HashMap::new();
    for line in lines {
        if line.is_empty() {
            break;
        }
        if let Some((key, value)) = line.split_once(':') {
            headers.insert(key.trim().to_ascii_lowercase(), value.trim().to_string());
        }
    }
    let content_length = headers
        .get("content-length")
        .and_then(|value| value.parse::<usize>().ok())
        .unwrap_or(0);
    if content_length > MAX_HTTP_BODY {
        let _ = write_http_response(
            stream,
            HttpReply {
                status: 413,
                headers: HashMap::from([("content-type".to_string(), "text/plain".to_string())]),
                body: b"Request body is too large.".to_vec(),
            },
        );
        return Err("Request body is too large.".to_string());
    }
    let mut body = buffer[header_end..].to_vec();
    while body.len() < content_length {
        let length = stream.read(&mut chunk).map_err(|error| error.to_string())?;
        if length == 0 {
            break;
        }
        body.extend_from_slice(&chunk[..length]);
    }
    body.truncate(content_length);
    Ok((method, url, headers, body))
}

fn http_reason(status: u16) -> &'static str {
    match status {
        200 => "OK",
        201 => "Created",
        202 => "Accepted",
        204 => "No Content",
        301 => "Moved Permanently",
        302 => "Found",
        304 => "Not Modified",
        400 => "Bad Request",
        401 => "Unauthorized",
        403 => "Forbidden",
        404 => "Not Found",
        405 => "Method Not Allowed",
        413 => "Payload Too Large",
        500 => "Internal Server Error",
        502 => "Bad Gateway",
        503 => "Service Unavailable",
        504 => "Gateway Timeout",
        _ => "OK",
    }
}

fn write_http_response(stream: &mut TcpStream, reply: HttpReply) -> Result<(), String> {
    let mut headers = reply.headers;
    headers
        .entry("content-length".to_string())
        .or_insert_with(|| reply.body.len().to_string());
    let mut response = format!(
        "HTTP/1.1 {} {}\r\n",
        reply.status,
        http_reason(reply.status)
    );
    for (key, value) in &headers {
        response.push_str(&format!("{key}: {value}\r\n"));
    }
    response.push_str("connection: close\r\n\r\n");
    stream
        .write_all(response.as_bytes())
        .map_err(|error| error.to_string())?;
    stream
        .write_all(&reply.body)
        .map_err(|error| error.to_string())
}

fn handle_plugin_http_connection(
    app: tauri::AppHandle,
    server_id: String,
    pending: Arc<Mutex<HashMap<String, std::sync::mpsc::Sender<HttpReply>>>>,
    mut stream: TcpStream,
    loopback: bool,
) {
    let Ok((method, url, headers, body)) = read_http_request(&mut stream) else {
        return;
    };
    if !plugin_http_host_allowed(loopback, &headers) {
        let _ = write_http_response(
            &mut stream,
            HttpReply {
                status: 403,
                headers: HashMap::from([("content-type".to_string(), "text/plain".to_string())]),
                body: b"Host is not allowed.".to_vec(),
            },
        );
        return;
    }
    let request_id = format!(
        "request-{}",
        PLUGIN_REQUEST_COUNTER.fetch_add(1, Ordering::Relaxed)
    );
    let (sender, receiver) = channel();
    if let Ok(mut waiting) = pending.lock() {
        waiting.insert(request_id.clone(), sender);
    }
    let _ = app.emit(
        "plugin-http-request",
        PluginHttpRequestEvent {
            id: server_id.clone(),
            request_id: request_id.clone(),
            method,
            url,
            headers,
            body,
        },
    );
    let reply = receiver
        .recv_timeout(Duration::from_secs(30))
        .unwrap_or_else(|_| HttpReply {
            status: 504,
            headers: HashMap::from([("content-type".to_string(), "text/plain".to_string())]),
            body: b"Plugin HTTP handler timed out.".to_vec(),
        });
    if let Ok(mut waiting) = pending.lock() {
        waiting.remove(&request_id);
    }
    let _ = write_http_response(&mut stream, reply);
}

#[tauri::command(async)]
fn plugin_http_server_start(
    app: tauri::AppHandle,
    state: State<'_, PluginHttpServerState>,
    plugin_id: String,
    host: String,
    port: u16,
) -> Result<PluginHttpServerInfo, String> {
    let listener = TcpListener::bind((host.as_str(), port)).map_err(|error| error.to_string())?;
    listener
        .set_nonblocking(true)
        .map_err(|error| error.to_string())?;
    let local_addr = listener.local_addr().map_err(|error| error.to_string())?;
    let port = local_addr.port();
    let loopback = local_addr.ip().is_loopback();
    let id = format!(
        "{plugin_id}-{}-{}",
        now_millis(),
        PLUGIN_HTTP_COUNTER.fetch_add(1, Ordering::Relaxed)
    );
    let stop = Arc::new(AtomicBool::new(false));
    let pending: Arc<Mutex<HashMap<String, std::sync::mpsc::Sender<HttpReply>>>> =
        Arc::new(Mutex::new(HashMap::new()));
    let thread_stop = stop.clone();
    let thread_pending = pending.clone();
    let thread_id = id.clone();
    let active_connections = Arc::new(AtomicUsize::new(0));
    let thread_connections = Arc::clone(&active_connections);
    let thread = std::thread::spawn(move || {
        while !thread_stop.load(Ordering::Relaxed) {
            match listener.accept() {
                Ok((mut stream, _)) => {
                    if stream.set_nonblocking(false).is_err() {
                        continue;
                    }
                    let Some(slot) = acquire_connection_slot(&thread_connections) else {
                        let _ = write_http_response(
                            &mut stream,
                            HttpReply {
                                status: 503,
                                headers: HashMap::from([(
                                    "content-type".to_string(),
                                    "text/plain".to_string(),
                                )]),
                                body: b"Too many concurrent requests.".to_vec(),
                            },
                        );
                        continue;
                    };
                    let app = app.clone();
                    let server_id = thread_id.clone();
                    let pending = thread_pending.clone();
                    std::thread::spawn(move || {
                        let _slot = slot;
                        handle_plugin_http_connection(app, server_id, pending, stream, loopback)
                    });
                }
                Err(ref error) if error.kind() == std::io::ErrorKind::WouldBlock => {
                    std::thread::sleep(Duration::from_millis(25));
                }
                Err(_) => break,
            }
        }
    });
    state.0.lock().map_err(|error| error.to_string())?.insert(
        id.clone(),
        PluginHttpServer {
            stop,
            pending,
            thread: Some(thread),
            _active_connections: active_connections,
        },
    );
    Ok(PluginHttpServerInfo {
        url: format!("http://{host}:{port}"),
        id,
    })
}

#[tauri::command(async)]
fn plugin_http_respond(
    state: State<'_, PluginHttpServerState>,
    id: String,
    request_id: String,
    status: u16,
    headers: Option<HashMap<String, String>>,
    body: Vec<u8>,
) -> Result<(), String> {
    let reply = HttpReply {
        status,
        headers: headers.unwrap_or_default(),
        body,
    };
    let servers = state.0.lock().map_err(|error| error.to_string())?;
    let server = servers
        .get(&id)
        .ok_or_else(|| "HTTP server is not running.".to_string())?;
    let sender = server
        .pending
        .lock()
        .map_err(|error| error.to_string())?
        .remove(&request_id)
        .ok_or_else(|| "HTTP request is no longer pending.".to_string())?;
    sender.send(reply).map_err(|error| error.to_string())
}

#[tauri::command(async)]
fn plugin_http_server_stop(
    state: State<'_, PluginHttpServerState>,
    id: String,
) -> Result<(), String> {
    let server = state
        .0
        .lock()
        .map_err(|error| error.to_string())?
        .remove(&id);
    if let Some(mut server) = server {
        server.stop.store(true, Ordering::Relaxed);
        if let Some(thread) = server.thread.take() {
            let _ = thread.join();
        }
    }
    Ok(())
}

const PLUGIN_SECRET_SERVICE: &str = "dev.arc.ide.plugins";

fn plugin_secret_entry(plugin_id: &str, key: &str) -> Result<keyring::Entry, String> {
    if plugin_id.trim().is_empty() || key.trim().is_empty() {
        return Err("Plugin secret ID and key must not be empty.".to_string());
    }
    if plugin_id.len() > 128 || key.len() > 256 {
        return Err("Plugin secret ID or key is too long.".to_string());
    }
    let username = format!("{plugin_id}:{key}");
    keyring::Entry::new(PLUGIN_SECRET_SERVICE, &username)
        .map_err(|error| format!("OS credential store is unavailable: {error}"))
}

#[tauri::command(async)]
fn plugin_secret_set(plugin_id: String, key: String, value: String) -> Result<(), String> {
    plugin_secret_entry(&plugin_id, &key)?
        .set_password(&value)
        .map_err(|error| format!("Could not store plugin secret: {error}"))
}

#[tauri::command(async)]
fn plugin_secret_get(plugin_id: String, key: String) -> Result<Option<String>, String> {
    match plugin_secret_entry(&plugin_id, &key)?.get_password() {
        Ok(value) => Ok(Some(value)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(error) => Err(format!("Could not read plugin secret: {error}")),
    }
}

#[tauri::command(async)]
fn plugin_secret_delete(plugin_id: String, key: String) -> Result<(), String> {
    match plugin_secret_entry(&plugin_id, &key)?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(error) => Err(format!("Could not delete plugin secret: {error}")),
    }
}

#[tauri::command(async)]
fn workspace_save_file(app: tauri::AppHandle, path: String, content: String) -> Result<(), String> {
    let target = PathBuf::from(&path);
    if !app.fs_scope().is_allowed(&target) {
        return Err(format!("Saving {path} is not allowed."));
    }
    save_file_preserving(&target, content.as_bytes())
}

static SAVE_TEMP_COUNTER: AtomicU64 = AtomicU64::new(0);

fn save_file_preserving(path: &Path, content: &[u8]) -> Result<(), String> {
    let target = match fs::canonicalize(path) {
        Ok(resolved) => resolved,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            if fs::symlink_metadata(path).is_ok() {
                fs::read_link(path)
                    .map(|link| match path.parent() {
                        Some(parent) if link.is_relative() => parent.join(link),
                        _ => link,
                    })
                    .map_err(|error| error.to_string())?
            } else {
                path.to_path_buf()
            }
        }
        Err(error) => return Err(error.to_string()),
    };
    let existing = fs::metadata(&target).ok();
    if let Some(metadata) = existing.as_ref() {
        if metadata.is_dir() {
            return Err("Cannot save over a directory.".to_string());
        }
        #[cfg(unix)]
        {
            use std::os::unix::fs::MetadataExt;
            if metadata.nlink() > 1 {
                let mut file = fs::OpenOptions::new()
                    .write(true)
                    .truncate(true)
                    .open(&target)
                    .map_err(|error| error.to_string())?;
                file.write_all(content).map_err(|error| error.to_string())?;
                return file.sync_all().map_err(|error| error.to_string());
            }
        }
    }
    let directory = target
        .parent()
        .ok_or_else(|| "File has no parent directory.".to_string())?;
    let name = target
        .file_name()
        .map(|name| name.to_string_lossy().into_owned())
        .unwrap_or_else(|| "file".to_string());
    let (temporary, mut file) = loop {
        let counter = SAVE_TEMP_COUNTER.fetch_add(1, Ordering::Relaxed);
        let candidate = directory.join(format!(
            ".{name}.{}-{}-{counter}.arc-tmp",
            std::process::id(),
            now_millis()
        ));
        match fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&candidate)
        {
            Ok(file) => break (candidate, file),
            Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(error) => return Err(error.to_string()),
        }
    };
    let result = (|| {
        file.write_all(content).map_err(|error| error.to_string())?;
        file.sync_all().map_err(|error| error.to_string())?;
        if let Some(metadata) = existing.as_ref() {
            fs::set_permissions(&temporary, metadata.permissions())
                .map_err(|error| error.to_string())?;
        }
        drop(file);
        fs::rename(&temporary, &target).map_err(|error| error.to_string())
    })();
    if result.is_err() {
        let _ = fs::remove_file(&temporary);
    }
    result
}

#[tauri::command(async)]
fn plugin_trash_path(app: tauri::AppHandle, path: String) -> Result<(), String> {
    let source = PathBuf::from(&path);
    if !source.exists() {
        return Err(format!("Path does not exist: {path}"));
    }
    let workspace = app
        .state::<WorkspaceState>()
        .0
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .clone();
    let source = workspace_trash_source(workspace.as_deref(), &source)?;
    let cache = app
        .path()
        .app_cache_dir()
        .map_err(|error| error.to_string())?;
    let trash = cache.join("plugin-trash");
    fs::create_dir_all(&trash).map_err(|error| error.to_string())?;
    let now = now_millis();
    prune_plugin_trash(&trash, now);
    move_to_plugin_trash(&trash, &source, now)?;
    Ok(())
}

static PLUGIN_TRASH_COUNTER: AtomicU64 = AtomicU64::new(0);

fn move_to_plugin_trash(trash: &Path, source: &Path, now: u64) -> Result<PathBuf, String> {
    let name = source
        .file_name()
        .map(|name| name.to_string_lossy().into_owned())
        .unwrap_or_else(|| "item".to_string());
    let destination = loop {
        let counter = PLUGIN_TRASH_COUNTER.fetch_add(1, Ordering::Relaxed);
        let candidate = trash.join(format!("{now}-{counter}-{name}"));
        if fs::symlink_metadata(&candidate).is_err() {
            break candidate;
        }
    };
    if fs::rename(source, &destination).is_err() {
        if fs::symlink_metadata(&destination).is_ok() {
            return Err("Trash destination already exists.".to_string());
        }
        let metadata = fs::symlink_metadata(source).map_err(|error| error.to_string())?;
        if metadata.is_dir() {
            copy_directory(source, &destination)?;
            fs::remove_dir_all(source).map_err(|error| error.to_string())?;
        } else if metadata.file_type().is_symlink() {
            copy_symlink(source, &destination)?;
            fs::remove_file(source).map_err(|error| error.to_string())?;
        } else {
            fs::OpenOptions::new()
                .write(true)
                .create_new(true)
                .open(&destination)
                .map_err(|error| error.to_string())?;
            fs::copy(source, &destination).map_err(|error| error.to_string())?;
            fs::remove_file(source).map_err(|error| error.to_string())?;
        }
    }
    Ok(destination)
}

fn plugin_trash_entry_millis(name: &str) -> Option<u64> {
    name.split('-').next()?.parse().ok()
}

const PLUGIN_TRASH_RETENTION_MS: u64 = 7 * 24 * 60 * 60 * 1000;

fn workspace_trash_source(workspace: Option<&Path>, source: &Path) -> Result<PathBuf, String> {
    let workspace = workspace.ok_or("Open a workspace before deleting files.")?;
    let workspace = workspace
        .canonicalize()
        .map_err(|error| format!("Could not resolve workspace: {error}"))?;
    let source = source
        .canonicalize()
        .map_err(|error| format!("Could not resolve path: {error}"))?;
    if source == workspace {
        return Err("Cannot delete the workspace root.".to_string());
    }
    if !source.starts_with(&workspace) {
        return Err("Path is outside the workspace.".to_string());
    }
    Ok(source)
}

fn prune_plugin_trash(trash: &Path, now: u64) {
    let Ok(entries) = fs::read_dir(trash) else {
        return;
    };
    for entry in entries.flatten() {
        let Some(trashed_at) = plugin_trash_entry_millis(&entry.file_name().to_string_lossy())
        else {
            continue;
        };
        if now.saturating_sub(trashed_at) > PLUGIN_TRASH_RETENTION_MS {
            let path = entry.path();
            let is_dir = fs::symlink_metadata(&path)
                .map(|metadata| metadata.is_dir())
                .unwrap_or(false);
            if is_dir {
                let _ = fs::remove_dir_all(&path);
            } else {
                let _ = fs::remove_file(&path);
            }
        }
    }
}

fn copy_directory(source: &Path, destination: &Path) -> Result<(), String> {
    fs::create_dir(destination).map_err(|error| error.to_string())?;
    for entry in fs::read_dir(source)
        .map_err(|error| error.to_string())?
        .flatten()
    {
        let path = entry.path();
        let target = destination.join(entry.file_name());
        let file_type = entry.file_type().map_err(|error| error.to_string())?;
        if file_type.is_symlink() {
            copy_symlink(&path, &target)?;
        } else if file_type.is_dir() {
            copy_directory(&path, &target)?;
        } else {
            fs::copy(&path, &target).map_err(|error| error.to_string())?;
        }
    }
    Ok(())
}

#[cfg(unix)]
fn copy_symlink(source: &Path, destination: &Path) -> Result<(), String> {
    let target = fs::read_link(source).map_err(|error| error.to_string())?;
    std::os::unix::fs::symlink(target, destination).map_err(|error| error.to_string())
}

#[cfg(not(unix))]
fn copy_symlink(_source: &Path, _destination: &Path) -> Result<(), String> {
    Ok(())
}

#[tauri::command(async)]
fn github_diff(root: String, path: Option<String>, staged: bool) -> Result<String, String> {
    let root_path = PathBuf::from(&root);
    let mut args: Vec<&str> = vec!["diff"];
    if staged {
        args.push("--cached");
    }
    if let Some(path) = path.as_deref().filter(|path| !path.is_empty()) {
        args.push("--");
        args.push(path);
    }
    let output = git_output(&root_path, &args)?;
    if !output.status.success() {
        return Err(output_message(&output));
    }
    Ok(String::from_utf8_lossy(&output.stdout).into_owned())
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

fn gh_command() -> Command {
    let mut command = external_command("gh");
    command.env("GIT_TERMINAL_PROMPT", "0");
    command
}

pub(crate) fn git_command() -> Command {
    let mut command = external_command("git");
    command.env("GIT_TERMINAL_PROMPT", "0");
    command
}

const NETWORK_COMMAND_TIMEOUT: Duration = Duration::from_secs(5 * 60);

fn run_with_timeout(mut command: Command, timeout: Duration) -> Result<Output, String> {
    let program = command.get_program().to_string_lossy().into_owned();
    command
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    let mut child = command
        .spawn()
        .map_err(|error| format!("Could not run {program}: {error}"))?;
    let stdout = child.stdout.take().map(|mut stdout| {
        thread::spawn(move || {
            let mut buffer = Vec::new();
            let _ = stdout.read_to_end(&mut buffer);
            buffer
        })
    });
    let stderr = child.stderr.take().map(|mut stderr| {
        thread::spawn(move || {
            let mut buffer = Vec::new();
            let _ = stderr.read_to_end(&mut buffer);
            buffer
        })
    });
    let deadline = Instant::now() + timeout;
    let status = loop {
        match child.try_wait() {
            Ok(Some(status)) => break status,
            Ok(None) if Instant::now() >= deadline => {
                kill_command_tree(&mut child);
                let _ = child.wait();
                let minutes = timeout.as_secs() / 60;
                return Err(if minutes > 0 {
                    format!("{program} did not finish within {minutes} minutes.")
                } else {
                    format!(
                        "{program} did not finish within {} seconds.",
                        timeout.as_secs()
                    )
                });
            }
            Ok(None) => thread::sleep(Duration::from_millis(25)),
            Err(error) => {
                kill_command_tree(&mut child);
                let _ = child.wait();
                return Err(format!("Could not run {program}: {error}"));
            }
        }
    };
    Ok(Output {
        status,
        stdout: stdout
            .and_then(|handle| handle.join().ok())
            .unwrap_or_default(),
        stderr: stderr
            .and_then(|handle| handle.join().ok())
            .unwrap_or_default(),
    })
}

fn kill_command_tree(child: &mut Child) {
    #[cfg(unix)]
    unsafe {
        libc::kill(-(child.id() as i32), libc::SIGKILL);
    }
    let _ = child.kill();
}

fn git_output(root: &Path, args: &[&str]) -> Result<Output, String> {
    git_command()
        .args(args)
        .current_dir(root)
        .output()
        .map_err(|error| format!("Could not run Git: {error}"))
}

fn output_message(output: &Output) -> String {
    let stdout = String::from_utf8_lossy(&output.stdout).trim().to_string();
    let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
    match (stdout.is_empty(), stderr.is_empty()) {
        (true, true) => "Command failed.".to_string(),
        (false, true) => stdout,
        (true, false) => stderr,
        (false, false) => format!("{stdout}\n{stderr}"),
    }
}

fn require_success(output: Output) -> Result<Output, String> {
    if output.status.success() {
        Ok(output)
    } else {
        Err(output_message(&output))
    }
}

fn resolve_git_root(root: &Path) -> Result<PathBuf, String> {
    let root = root
        .canonicalize()
        .map_err(|error| format!("Could not access workspace: {error}"))?;
    let output = git_output(&root, &["rev-parse", "--show-toplevel"])?;
    if !output.status.success() {
        return Err("This folder is not inside a Git repository.".to_string());
    }
    let path = String::from_utf8_lossy(&output.stdout).trim().to_string();
    PathBuf::from(path)
        .canonicalize()
        .map_err(|error| format!("Could not access Git repository: {error}"))
}

fn git_config_value(root: &Path, key: &str) -> String {
    git_output(root, &["config", "--get", key])
        .ok()
        .filter(|output| output.status.success())
        .map(|output| String::from_utf8_lossy(&output.stdout).trim().to_string())
        .unwrap_or_default()
}

fn remote_url(root: &Path, remote: &str) -> Option<String> {
    git_output(root, &["remote", "get-url", remote])
        .ok()
        .filter(|output| output.status.success())
        .map(|output| String::from_utf8_lossy(&output.stdout).trim().to_string())
}

fn github_web_url(remote: &str) -> Option<String> {
    let value = if let Some(path) = remote.strip_prefix("git@github.com:") {
        format!("https://github.com/{path}")
    } else if let Some(path) = remote.strip_prefix("ssh://git@github.com/") {
        format!("https://github.com/{path}")
    } else if remote.starts_with("https://github.com/") || remote.starts_with("http://github.com/")
    {
        remote.to_string()
    } else {
        return None;
    };
    Some(
        value
            .trim_end_matches('/')
            .trim_end_matches(".git")
            .to_string(),
    )
}

fn list_remotes(root: &Path) -> Vec<String> {
    git_output(root, &["remote"])
        .ok()
        .filter(|output| output.status.success())
        .map(|output| {
            String::from_utf8_lossy(&output.stdout)
                .lines()
                .map(str::trim)
                .filter(|line| !line.is_empty())
                .map(str::to_string)
                .collect()
        })
        .unwrap_or_default()
}

fn github_remote_name(root: &Path) -> Option<String> {
    let remotes = list_remotes(root);
    remotes
        .iter()
        .find(|remote| {
            remote_url(root, remote)
                .and_then(|url| github_web_url(&url))
                .is_some()
        })
        .cloned()
        .or_else(|| {
            remotes
                .iter()
                .find(|remote| remote.as_str() == "origin")
                .cloned()
        })
        .or_else(|| remotes.first().cloned())
}

fn describe_change(path: String, index: char, worktree: char) -> GithubChange {
    let code = [index, worktree];
    let status = if code == ['?', '?'] {
        "Untracked"
    } else if code.contains(&'R') {
        "Renamed"
    } else if code.contains(&'C') {
        "Copied"
    } else if code.contains(&'D') {
        "Deleted"
    } else if code.contains(&'A') {
        "Added"
    } else if code.contains(&'U') {
        "Conflict"
    } else {
        "Modified"
    };
    GithubChange {
        path,
        status: status.to_string(),
        staged: index != ' ' && index != '?',
        unstaged: worktree != ' ',
    }
}

fn parse_changes(data: &[u8]) -> Vec<GithubChange> {
    let records = String::from_utf8_lossy(data);
    let mut entries = records.split('\0').filter(|entry| !entry.is_empty());
    let mut changes = Vec::new();
    while let Some(record) = entries.next() {
        let bytes = record.as_bytes();
        if bytes.len() < 4 {
            continue;
        }
        let index = bytes[0] as char;
        let worktree = bytes[1] as char;
        let path = String::from_utf8_lossy(&bytes[3..]).into_owned();
        changes.push(describe_change(path, index, worktree));
        if index == 'R' || index == 'C' || worktree == 'R' || worktree == 'C' {
            entries.next();
        }
    }
    changes
}

#[tauri::command(async)]
fn github_status(root: String) -> Result<GithubStatus, String> {
    static GIT_INSTALLED: OnceLock<Mutex<Option<(Instant, bool)>>> = OnceLock::new();
    static GH_INSTALLED: OnceLock<Mutex<Option<(Instant, bool)>>> = OnceLock::new();
    static GH_AUTH_CACHE: OnceLock<Mutex<Option<(Instant, bool)>>> = OnceLock::new();
    let root = PathBuf::from(root)
        .canonicalize()
        .map_err(|error| format!("Could not access workspace: {error}"))?;
    let git_installed = {
        let cache = GIT_INSTALLED.get_or_init(|| Mutex::new(None));
        let mut guard = cache.lock().unwrap_or_else(|error| error.into_inner());
        match *guard {
            Some((checked_at, value)) if checked_at.elapsed() < Duration::from_secs(15) => value,
            _ => {
                let value = git_command()
                    .arg("--version")
                    .output()
                    .map(|output| output.status.success())
                    .unwrap_or(false);
                *guard = Some((Instant::now(), value));
                value
            }
        }
    };
    let gh_installed = {
        let cache = GH_INSTALLED.get_or_init(|| Mutex::new(None));
        let mut guard = cache.lock().unwrap_or_else(|error| error.into_inner());
        match *guard {
            Some((checked_at, value)) if checked_at.elapsed() < Duration::from_secs(15) => value,
            _ => {
                let value = gh_command()
                    .arg("--version")
                    .output()
                    .map(|output| output.status.success())
                    .unwrap_or(false);
                *guard = Some((Instant::now(), value));
                value
            }
        }
    };
    let authenticated = if gh_installed {
        let cache = GH_AUTH_CACHE.get_or_init(|| Mutex::new(None));
        let mut guard = cache.lock().unwrap_or_else(|error| error.into_inner());
        match *guard {
            Some((checked_at, value)) if checked_at.elapsed() < Duration::from_secs(3) => value,
            _ => {
                let value = gh_command()
                    .args(["auth", "status"])
                    .current_dir(&root)
                    .output()
                    .map(|output| output.status.success())
                    .unwrap_or(false);
                *guard = Some((Instant::now(), value));
                value
            }
        }
    } else {
        false
    };
    let mut status = GithubStatus {
        platform: env::consts::OS.to_string(),
        git_installed,
        gh_installed,
        authenticated,
        is_repo: false,
        is_github_repo: false,
        branch: None,
        branches: Vec::new(),
        remote: None,
        repo_url: None,
        ahead: 0,
        behind: 0,
        changes: Vec::new(),
        user_name: String::new(),
        user_email: String::new(),
    };
    if !git_installed {
        return Ok(status);
    }
    let Ok(repo_root) = resolve_git_root(&root) else {
        return Ok(status);
    };
    status.is_repo = true;
    status.user_name = git_config_value(&repo_root, "user.name");
    status.user_email = git_config_value(&repo_root, "user.email");
    status.branch = git_output(&repo_root, &["branch", "--show-current"])
        .ok()
        .filter(|output| output.status.success())
        .map(|output| String::from_utf8_lossy(&output.stdout).trim().to_string())
        .filter(|branch| !branch.is_empty());
    status.branches = git_output(&repo_root, &["branch", "--format=%(refname:short)"])
        .ok()
        .filter(|output| output.status.success())
        .map(|output| {
            String::from_utf8_lossy(&output.stdout)
                .lines()
                .map(str::trim)
                .filter(|branch| !branch.is_empty())
                .map(str::to_string)
                .collect()
        })
        .unwrap_or_default();
    status.changes = git_output(
        &repo_root,
        &["status", "--porcelain=v1", "-z", "--untracked-files=all"],
    )
    .ok()
    .filter(|output| output.status.success())
    .map(|output| parse_changes(&output.stdout))
    .unwrap_or_default();
    let remotes = list_remotes(&repo_root);
    status.is_github_repo = remotes.iter().any(|remote| {
        remote_url(&repo_root, remote)
            .and_then(|url| github_web_url(&url))
            .is_some()
    });
    status.remote = github_remote_name(&repo_root);
    status.repo_url = status
        .remote
        .as_ref()
        .and_then(|remote| remote_url(&repo_root, remote).and_then(|url| github_web_url(&url)));
    if let (Some(remote), Some(branch)) = (status.remote.as_ref(), status.branch.as_ref()) {
        let tracking_ref = format!("{remote}/{branch}");
        if let Ok(output) = git_output(
            &repo_root,
            &[
                "rev-list",
                "--left-right",
                "--count",
                &format!("{tracking_ref}...HEAD"),
            ],
        ) {
            if output.status.success() {
                let counts: Vec<usize> = String::from_utf8_lossy(&output.stdout)
                    .split_whitespace()
                    .filter_map(|count| count.parse().ok())
                    .collect();
                if counts.len() == 2 {
                    status.behind = counts[0];
                    status.ahead = counts[1];
                }
            }
        }
    }
    Ok(status)
}

#[tauri::command(async)]
fn github_configure_identity(name: String, email: String) -> Result<(), String> {
    let name = name.trim();
    let email = email.trim();
    if name.is_empty() || email.is_empty() {
        return Err("Enter both your Git name and email.".to_string());
    }
    require_success(
        git_command()
            .args(["config", "--global", "user.name", name])
            .output()
            .map_err(|error| format!("Could not run Git: {error}"))?,
    )?;
    require_success(
        git_command()
            .args(["config", "--global", "user.email", email])
            .output()
            .map_err(|error| format!("Could not run Git: {error}"))?,
    )?;
    Ok(())
}

#[tauri::command(async)]
fn github_stage(root: String, path: String, stage: bool) -> Result<(), String> {
    let root = resolve_git_root(Path::new(&root))?;
    let output = if stage {
        git_command()
            .args(["add", "--"])
            .arg(path)
            .current_dir(root)
            .output()
    } else {
        git_command()
            .args(["reset", "--"])
            .arg(path)
            .current_dir(root)
            .output()
    }
    .map_err(|error| format!("Could not run Git: {error}"))?;
    require_success(output)?;
    Ok(())
}

#[tauri::command(async)]
fn github_stage_all(root: String) -> Result<(), String> {
    let root = resolve_git_root(Path::new(&root))?;
    let output = git_command()
        .args(["add", "-A"])
        .current_dir(root)
        .output()
        .map_err(|error| format!("Could not run Git: {error}"))?;
    require_success(output)?;
    Ok(())
}

#[tauri::command(async)]
fn github_unstage_all(root: String) -> Result<(), String> {
    let root = resolve_git_root(Path::new(&root))?;
    let output = git_command()
        .arg("reset")
        .current_dir(root)
        .output()
        .map_err(|error| format!("Could not run Git: {error}"))?;
    require_success(output)?;
    Ok(())
}

#[tauri::command(async)]
fn github_auth_status(root: String) -> Result<bool, String> {
    let root = PathBuf::from(&root)
        .canonicalize()
        .map_err(|error| format!("Could not access workspace: {error}"))?;
    Ok(gh_command()
        .args(["auth", "status"])
        .current_dir(root)
        .output()
        .map(|output| output.status.success())
        .unwrap_or(false))
}

#[tauri::command(async)]
fn github_commit(root: String, message: String, description: Option<String>) -> Result<(), String> {
    let root = resolve_git_root(Path::new(&root))?;
    let message = message.trim();
    if message.is_empty() {
        return Err("Enter a commit message.".to_string());
    }
    let description = description.unwrap_or_default();
    let description = description.trim();
    let mut command = git_command();
    command.args(["commit", "-m", message]);
    if !description.is_empty() {
        command.args(["-m", description]);
    }
    let output = command
        .current_dir(root)
        .output()
        .map_err(|error| format!("Could not run Git: {error}"))?;
    require_success(output)?;
    Ok(())
}

#[tauri::command(async)]
fn github_fetch(root: String) -> Result<(), String> {
    let root = resolve_git_root(Path::new(&root))?;
    let remote = github_remote_name(&root)
        .ok_or_else(|| "Add a GitHub remote before checking for updates.".to_string())?;
    let mut command = git_command();
    command.args(["fetch", &remote]).current_dir(root);
    let output = run_with_timeout(command, NETWORK_COMMAND_TIMEOUT)?;
    require_success(output)?;
    Ok(())
}

#[tauri::command(async)]
fn github_pull(root: String) -> Result<(), String> {
    let root = resolve_git_root(Path::new(&root))?;
    let remote = github_remote_name(&root)
        .ok_or_else(|| "Add a GitHub remote before pulling.".to_string())?;
    let branch = git_output(&root, &["branch", "--show-current"])?;
    let branch = String::from_utf8_lossy(&branch.stdout).trim().to_string();
    if branch.is_empty() {
        return Err("Create or switch to a branch before pulling.".to_string());
    }
    let mut command = git_command();
    command
        .args(["pull", "--rebase", &remote, &branch])
        .current_dir(root);
    let output = run_with_timeout(command, NETWORK_COMMAND_TIMEOUT)?;
    require_success(output)?;
    Ok(())
}

#[tauri::command(async)]
fn github_push(root: String) -> Result<(), String> {
    let root = resolve_git_root(Path::new(&root))?;
    let remote = github_remote_name(&root)
        .ok_or_else(|| "Add a GitHub remote before pushing.".to_string())?;
    let branch = git_output(&root, &["branch", "--show-current"])?;
    let branch = String::from_utf8_lossy(&branch.stdout).trim().to_string();
    if branch.is_empty() {
        return Err("Create or switch to a branch before pushing.".to_string());
    }
    let mut command = git_command();
    command
        .args(["push", "--set-upstream", &remote, &branch])
        .current_dir(root);
    let output = run_with_timeout(command, NETWORK_COMMAND_TIMEOUT)?;
    require_success(output)?;
    Ok(())
}

fn validate_branch_name(root: &Path, branch: &str) -> Result<String, String> {
    let branch = branch.trim();
    if branch.is_empty() {
        return Err("Enter a branch name.".to_string());
    }
    if branch.starts_with('-') {
        return Err("Branch names cannot start with a dash.".to_string());
    }
    require_success(
        git_command()
            .args(["check-ref-format", "--branch", branch])
            .current_dir(root)
            .output()
            .map_err(|error| format!("Could not run Git: {error}"))?,
    )?;
    Ok(branch.to_string())
}

#[tauri::command(async)]
fn github_switch_branch(root: String, branch: String) -> Result<(), String> {
    let root = resolve_git_root(Path::new(&root))?;
    let branch = validate_branch_name(&root, &branch)?;
    let output = git_command()
        .args(["switch", &branch])
        .current_dir(root)
        .output()
        .map_err(|error| format!("Could not run Git: {error}"))?;
    require_success(output)?;
    Ok(())
}

#[tauri::command(async)]
fn github_create_branch(root: String, branch: String) -> Result<(), String> {
    let root = resolve_git_root(Path::new(&root))?;
    let branch = validate_branch_name(&root, &branch)?;
    let output = git_command()
        .args(["switch", "-c", &branch])
        .current_dir(root)
        .output()
        .map_err(|error| format!("Could not run Git: {error}"))?;
    require_success(output)?;
    Ok(())
}

#[tauri::command(async)]
fn github_create_repo(root: String, name: String, visibility: String) -> Result<(), String> {
    if visibility != "public" && visibility != "private" {
        return Err("Choose public or private visibility.".to_string());
    }
    let name = name.trim();
    if name.is_empty() {
        return Err("Enter a repository name.".to_string());
    }
    let root = PathBuf::from(root)
        .canonicalize()
        .map_err(|error| format!("Could not access workspace: {error}"))?;
    let auth = gh_command()
        .args(["auth", "status"])
        .current_dir(&root)
        .output()
        .map_err(|error| format!("GitHub CLI is not installed: {error}"))?;
    if !auth.status.success() {
        return Err("Sign in to GitHub before creating a repository.".to_string());
    }
    let existing_root = git_output(&root, &["rev-parse", "--show-toplevel"])
        .ok()
        .filter(|output| output.status.success())
        .map(|output| PathBuf::from(String::from_utf8_lossy(&output.stdout).trim()).canonicalize())
        .transpose()
        .map_err(|error| format!("Could not access Git repository: {error}"))?;
    let repo_root = if let Some(repo_root) = existing_root {
        repo_root
    } else {
        let init = git_command()
            .args(["init", "--initial-branch=main"])
            .current_dir(&root)
            .output()
            .map_err(|error| format!("Could not run Git: {error}"))?;
        if !init.status.success() {
            let fallback = git_command()
                .arg("init")
                .current_dir(&root)
                .output()
                .map_err(|error| format!("Could not run Git: {error}"))?;
            require_success(fallback)?;
            let _ = git_output(&root, &["branch", "-M", "main"]);
        }
        root
    };
    let remotes = list_remotes(&repo_root);
    let remote = if remotes.iter().any(|remote| remote == "origin") {
        let mut candidate = "github".to_string();
        let mut suffix = 2;
        while remotes.contains(&candidate) {
            candidate = format!("github-{suffix}");
            suffix += 1;
        }
        candidate
    } else {
        "origin".to_string()
    };
    let visibility_flag = format!("--{visibility}");
    let mut command = gh_command();
    command
        .args(["repo", "create", name, "--source"])
        .arg(&repo_root)
        .args(["--remote", &remote, &visibility_flag])
        .current_dir(&repo_root);
    let create = run_with_timeout(command, NETWORK_COMMAND_TIMEOUT)?;
    require_success(create)?;
    let has_commit = git_output(&repo_root, &["rev-parse", "--verify", "HEAD"])
        .map(|output| output.status.success())
        .unwrap_or(false);
    if has_commit {
        let branch = git_output(&repo_root, &["branch", "--show-current"])?;
        let branch = String::from_utf8_lossy(&branch.stdout).trim().to_string();
        if !branch.is_empty() {
            let mut command = git_command();
            command
                .args(["push", "--set-upstream", &remote, &branch])
                .current_dir(&repo_root);
            let push = run_with_timeout(command, NETWORK_COMMAND_TIMEOUT)
                .map_err(|error| format!("Repository created, but push failed: {error}"))?;
            if !push.status.success() {
                return Err(format!(
                    "Repository created, but push failed: {}",
                    output_message(&push)
                ));
            }
        }
    }
    Ok(())
}

#[tauri::command(async)]
fn plugin_local_server_start(
    app: tauri::AppHandle,
    state: State<'_, LocalHttpServerState>,
    plugin_id: String,
    root: String,
    entry: String,
) -> Result<LocalServerInfo, String> {
    start_local_server(&app, &state, &plugin_id, root, entry)
}

#[tauri::command(async)]
fn plugin_local_server_stop(
    state: State<'_, LocalHttpServerState>,
    plugin_id: String,
) -> Result<bool, String> {
    stop_local_server(&state, &plugin_id)
}

#[tauri::command(async)]
fn preview_server_start(
    app: tauri::AppHandle,
    state: State<'_, LocalHttpServerState>,
    root: String,
    entry: String,
) -> Result<LocalServerInfo, String> {
    start_local_server(&app, &state, "arc-preview", root, entry)
}

#[tauri::command(async)]
fn preview_server_stop(state: State<'_, LocalHttpServerState>) -> Result<bool, String> {
    stop_local_server(&state, "arc-preview")
}

#[tauri::command(async)]
async fn preview_frame_check(url: String) -> Result<bool, String> {
    if !(url.starts_with("http://") || url.starts_with("https://")) {
        return Err("Only http:// and https:// URLs can be previewed.".to_string());
    }
    tauri::async_runtime::spawn_blocking(move || check_frame_headers(&url))
        .await
        .map_err(|error| error.to_string())?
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

fn clone_target(parent: &Path, name: &str) -> Result<PathBuf, String> {
    let target = parent.join(name);
    if target.exists() {
        return Err(format!("{} already exists.", target.display()));
    }
    Ok(target)
}

fn validate_repo_slug(slug: &str) -> Result<(&str, &str), String> {
    let (owner, name) = slug
        .split_once('/')
        .ok_or_else(|| "Repository slug must be owner/name.".to_string())?;
    let valid = |part: &str| {
        !part.is_empty()
            && part != "."
            && part != ".."
            && part
                .chars()
                .all(|ch| ch.is_ascii_alphanumeric() || matches!(ch, '_' | '.' | '-'))
    };
    if !valid(owner) || !valid(name) {
        return Err("Repository slug must be owner/name.".to_string());
    }
    Ok((owner, name))
}

#[tauri::command(async)]
fn github_cli_status() -> GithubCliStatus {
    let git_installed = find_executable("git").is_some();
    let gh_installed = find_executable("gh").is_some();
    let authenticated = gh_installed
        && gh_command()
            .args(["auth", "status"])
            .output()
            .map(|output| output.status.success())
            .unwrap_or(false);
    GithubCliStatus {
        git_installed,
        gh_installed,
        authenticated,
    }
}

#[tauri::command(async)]
fn github_list_repos() -> Result<Vec<GithubRepo>, String> {
    if find_executable("gh").is_none() {
        return Err("GitHub CLI is not installed.".to_string());
    }
    let mut command = gh_command();
    command.args([
        "repo",
        "list",
        "--limit",
        "200",
        "--json",
        "nameWithOwner,description,isPrivate,updatedAt",
    ]);
    let output = run_with_timeout(command, NETWORK_COMMAND_TIMEOUT)?;
    if !output.status.success() {
        return Err(output_message(&output));
    }
    let entries: Vec<serde_json::Value> = serde_json::from_slice(&output.stdout)
        .map_err(|error| format!("Could not read repository list: {error}"))?;
    let mut repos: Vec<GithubRepo> = entries
        .into_iter()
        .filter_map(|entry| {
            Some(GithubRepo {
                name_with_owner: entry.get("nameWithOwner")?.as_str()?.to_string(),
                description: entry
                    .get("description")
                    .and_then(|value| value.as_str())
                    .map(str::to_string),
                is_private: entry.get("isPrivate").and_then(|value| value.as_bool())?,
                updated_at: entry.get("updatedAt")?.as_str()?.to_string(),
            })
        })
        .collect();
    repos.sort_by(|a, b| b.updated_at.cmp(&a.updated_at));
    Ok(repos)
}

#[tauri::command(async)]
fn github_clone_repo(slug: String, parent: Option<String>) -> Result<String, String> {
    let (_, name) = validate_repo_slug(&slug)?;
    let parent = match parent {
        Some(path) => PathBuf::from(path),
        None => PathBuf::from(
            env::var_os("HOME").ok_or_else(|| "Could not find home folder.".to_string())?,
        ),
    };
    let parent = parent
        .canonicalize()
        .map_err(|error| format!("Could not access clone folder: {error}"))?;
    if !parent.is_dir() {
        return Err("Clone folder is not a folder.".to_string());
    }
    let target = clone_target(&parent, name)?;
    let mut command = gh_command();
    command.args(["repo", "clone", &slug]).arg(&target);
    let output = run_with_timeout(command, NETWORK_COMMAND_TIMEOUT)?;
    if !output.status.success() {
        if target.is_dir()
            && fs::read_dir(&target)
                .map(|mut d| d.next().is_none())
                .unwrap_or(false)
        {
            let _ = fs::remove_dir(&target);
        }
        return Err(output_message(&output));
    }
    target
        .canonicalize()
        .map(|path| path.to_string_lossy().into_owned())
        .map_err(|error| format!("Could not access cloned repository: {error}"))
}

fn start_local_server(
    app: &tauri::AppHandle,
    state: &State<'_, LocalHttpServerState>,
    key: &str,
    root: String,
    entry: String,
) -> Result<LocalServerInfo, String> {
    let root = PathBuf::from(root)
        .canonicalize()
        .map_err(|error| format!("Could not access local server folder: {error}"))?;
    if !root.is_dir() {
        return Err("Local server needs a folder.".to_string());
    }
    if !app.fs_scope().is_allowed(&root) {
        return Err("Local server folder is outside approved workspace access.".to_string());
    }
    if entry.contains('\\')
        || Path::new(&entry)
            .components()
            .any(|component| !matches!(component, Component::Normal(_)))
    {
        return Err("Invalid local server entry path.".to_string());
    }

    let previous = {
        let mut active = state.0.lock().map_err(|error| error.to_string())?;
        if let Some(server) = active.get(key).filter(|server| server.root == root) {
            return Ok(local_server_info(&server.root, server.port, &entry));
        }
        active.remove(key)
    };
    drop(previous);

    let server = create_local_http_server(root)?;
    let info = local_server_info(&server.root, server.port, &entry);
    state
        .0
        .lock()
        .map_err(|error| error.to_string())?
        .insert(key.to_string(), server);
    Ok(info)
}

fn stop_local_server(state: &State<'_, LocalHttpServerState>, key: &str) -> Result<bool, String> {
    let server = state
        .0
        .lock()
        .map_err(|error| error.to_string())?
        .remove(key);
    let was_running = server.is_some();
    drop(server);
    Ok(was_running)
}

fn check_frame_headers(url: &str) -> Result<bool, String> {
    let agent = ureq::AgentBuilder::new()
        .timeout(Duration::from_secs(5))
        .redirects(3)
        .user_agent("Arc Preview")
        .build();
    match agent.get(url).call() {
        Ok(response) => Ok(response_allows_framing(&response)),
        Err(ureq::Error::Status(_, response)) => Ok(response_allows_framing(&response)),
        Err(_) => Ok(true),
    }
}

fn response_allows_framing(response: &ureq::Response) -> bool {
    let x_frame_options = response.header("x-frame-options");
    let csp = response.all("content-security-policy").join(", ");
    framing_allowed(
        x_frame_options,
        if csp.is_empty() { None } else { Some(&csp) },
    )
}

fn framing_allowed(x_frame_options: Option<&str>, csp: Option<&str>) -> bool {
    if x_frame_options.is_some_and(|value| {
        value.split(',').any(|option| {
            matches!(
                option.trim().to_ascii_lowercase().as_str(),
                "deny" | "sameorigin"
            )
        })
    }) {
        return false;
    }
    let Some(csp) = csp else {
        return true;
    };
    for policy in csp.split(',') {
        for directive in policy.split(';') {
            let mut parts = directive.split_whitespace();
            if !parts
                .next()
                .is_some_and(|name| name.eq_ignore_ascii_case("frame-ancestors"))
            {
                continue;
            }
            let sources = parts.collect::<Vec<_>>();
            let allowed = sources.iter().any(|source| {
                *source == "*"
                    || source.eq_ignore_ascii_case("tauri://localhost")
                    || source.eq_ignore_ascii_case("http://tauri.localhost")
            });
            if !allowed {
                return false;
            }
        }
    }
    true
}

fn local_server_info(root: &Path, port: u16, entry: &str) -> LocalServerInfo {
    let encoded_entry = percent_encode_path(entry);
    let path = if encoded_entry.is_empty() {
        "/".to_string()
    } else {
        format!("/{encoded_entry}")
    };
    LocalServerInfo {
        root: root.to_string_lossy().into_owned(),
        url: format!("http://127.0.0.1:{port}{path}"),
    }
}

fn create_local_http_server(root: PathBuf) -> Result<LocalHttpServer, String> {
    let listener = TcpListener::bind(("127.0.0.1", 5500))
        .or_else(|_| TcpListener::bind(("127.0.0.1", 0)))
        .map_err(|error| format!("Could not start local server: {error}"))?;
    let port = listener
        .local_addr()
        .map_err(|error| format!("Could not read local server address: {error}"))?
        .port();
    listener
        .set_nonblocking(true)
        .map_err(|error| format!("Could not configure local server: {error}"))?;

    let stop = Arc::new(AtomicBool::new(false));
    let generation = Arc::new(AtomicU64::new(local_file_signature(&root)));
    let server_stop = Arc::clone(&stop);
    let server_generation = Arc::clone(&generation);
    let server_root = root.clone();
    let active_connections = Arc::new(AtomicUsize::new(0));
    let server_connections = Arc::clone(&active_connections);
    let server_thread = thread::spawn(move || {
        while !server_stop.load(Ordering::Relaxed) {
            match listener.accept() {
                Ok((mut stream, _)) => {
                    if stream.set_nonblocking(false).is_err() {
                        continue;
                    }
                    let Some(slot) = acquire_connection_slot(&server_connections) else {
                        respond_live_request(
                            &mut stream,
                            "503 Service Unavailable",
                            "text/plain",
                            b"Too many concurrent requests.",
                            false,
                        );
                        continue;
                    };
                    let request_root = server_root.clone();
                    let request_generation = Arc::clone(&server_generation);
                    thread::spawn(move || {
                        let _slot = slot;
                        handle_local_request(stream, &request_root, &request_generation);
                    });
                }
                Err(error) if error.kind() == std::io::ErrorKind::WouldBlock => {
                    thread::sleep(Duration::from_millis(40));
                }
                Err(_) => break,
            }
        }
    });

    let watcher_thread =
        spawn_local_server_watcher(Arc::clone(&stop), Arc::clone(&generation), root.clone());

    Ok(LocalHttpServer {
        root,
        port,
        stop,
        threads: vec![server_thread, watcher_thread],
        _active_connections: active_connections,
    })
}

fn spawn_local_server_watcher(
    stop: Arc<AtomicBool>,
    generation: Arc<AtomicU64>,
    root: PathBuf,
) -> JoinHandle<()> {
    let (send, receive) = channel::<notify_debouncer_full::DebounceEventResult>();
    let Ok(mut debouncer) = new_debouncer(WATCH_DEBOUNCE, None, send) else {
        return thread::spawn(move || run_local_server_poll(stop, generation, root));
    };
    let filter = build_local_server_filter(&root);
    let mut watched = HashSet::new();
    let mut failures = 0;
    let stalled = watch_directory_tree(
        &mut debouncer,
        &mut watched,
        &filter,
        &root,
        &root,
        &mut failures,
    );
    if !watched.contains(&root) || stalled || failures >= WATCH_MAX_FAILURES {
        return thread::spawn(move || run_local_server_poll(stop, generation, root));
    }
    thread::spawn(move || {
        run_local_server_watcher(stop, generation, root, debouncer, receive, filter, watched)
    })
}

fn run_local_server_watcher(
    stop: Arc<AtomicBool>,
    generation: Arc<AtomicU64>,
    root: PathBuf,
    mut debouncer: Debouncer<RecommendedWatcher, RecommendedCache>,
    receive: std::sync::mpsc::Receiver<notify_debouncer_full::DebounceEventResult>,
    filter: ignore::gitignore::Gitignore,
    mut watched: HashSet<PathBuf>,
) {
    let mut failures = 0;
    while !stop.load(Ordering::Relaxed) {
        match receive.recv_timeout(Duration::from_millis(500)) {
            Ok(Ok(events)) => {
                let mut changed = false;
                for debounced in events {
                    let Some(mapped) = map_fs_event(&filter, &root, &debounced.event) else {
                        continue;
                    };
                    changed = true;
                    if mapped.kind != "created" || mapped.is_dir != Some(true) {
                        continue;
                    }
                    let Some(path) = mapped.paths.last().map(PathBuf::from) else {
                        continue;
                    };
                    watch_directory_tree(
                        &mut debouncer,
                        &mut watched,
                        &filter,
                        &root,
                        &path,
                        &mut failures,
                    );
                }
                if changed {
                    generation.fetch_add(1, Ordering::Relaxed);
                }
            }
            Ok(Err(_)) => {}
            Err(RecvTimeoutError::Timeout) => {}
            Err(RecvTimeoutError::Disconnected) => break,
        }
    }
}

fn run_local_server_poll(stop: Arc<AtomicBool>, generation: Arc<AtomicU64>, root: PathBuf) {
    let mut previous = generation.load(Ordering::Relaxed);
    while !stop.load(Ordering::Relaxed) {
        thread::sleep(Duration::from_millis(2000));
        if stop.load(Ordering::Relaxed) {
            break;
        }
        let current = local_file_signature(&root);
        if current != previous {
            generation.store(current, Ordering::Relaxed);
            previous = current;
        }
    }
}

fn now_millis() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}

fn allowed_local_host(value: &str) -> bool {
    let host = value.trim().to_ascii_lowercase();
    let name = match host.rsplit_once(':') {
        Some((name, port)) if port.chars().all(|character| character.is_ascii_digit()) => name,
        _ => host.as_str(),
    };
    matches!(name, "127.0.0.1" | "localhost" | "[::1]")
}

fn plugin_http_host_allowed(loopback: bool, headers: &HashMap<String, String>) -> bool {
    !loopback
        || headers
            .iter()
            .find(|(name, _)| name.eq_ignore_ascii_case("host"))
            .is_some_and(|(_, value)| allowed_local_host(value))
}

fn handle_local_request(mut stream: TcpStream, root: &Path, generation: &AtomicU64) {
    let _ = stream.set_read_timeout(Some(Duration::from_secs(2)));
    let mut request = Vec::with_capacity(1024);
    let mut buffer = [0_u8; 1024];
    while request.len() < 16 * 1024 && !request.windows(4).any(|bytes| bytes == b"\r\n\r\n") {
        match stream.read(&mut buffer) {
            Ok(0) | Err(_) => break,
            Ok(length) => request.extend_from_slice(&buffer[..length]),
        }
    }
    let header_end = request
        .windows(4)
        .position(|bytes| bytes == b"\r\n\r\n")
        .unwrap_or(request.len());
    let request_line = String::from_utf8_lossy(&request[..header_end]);
    let Some(mut parts) = request_line.lines().next().map(str::split_whitespace) else {
        respond_live_request(
            &mut stream,
            "400 Bad Request",
            "text/plain",
            b"Bad request",
            false,
        );
        return;
    };
    let method = parts.next().unwrap_or("");
    let Some(raw_path) = parts.next() else {
        respond_live_request(
            &mut stream,
            "400 Bad Request",
            "text/plain",
            b"Bad request",
            false,
        );
        return;
    };
    let is_head = method == "HEAD";
    if method != "GET" && !is_head {
        respond_live_request(
            &mut stream,
            "405 Method Not Allowed",
            "text/plain",
            b"Method not allowed",
            false,
        );
        return;
    }

    let headers = String::from_utf8_lossy(&request[..header_end]);
    let host_allowed = headers
        .lines()
        .skip(1)
        .filter_map(|line| line.split_once(':'))
        .find(|(name, _)| name.eq_ignore_ascii_case("host"))
        .is_some_and(|(_, value)| allowed_local_host(value));
    if !host_allowed {
        respond_live_request(
            &mut stream,
            "403 Forbidden",
            "text/plain",
            b"Forbidden",
            is_head,
        );
        return;
    }

    let raw_path = raw_path.split(['?', '#']).next().unwrap_or("/");
    let Some(relative) = decode_url_path(raw_path) else {
        respond_live_request(
            &mut stream,
            "400 Bad Request",
            "text/plain",
            b"Invalid path",
            is_head,
        );
        return;
    };
    if relative == "__arc_live_reload" {
        let body = generation.load(Ordering::Relaxed).to_string();
        respond_live_request(
            &mut stream,
            "200 OK",
            "text/plain; charset=utf-8",
            body.as_bytes(),
            is_head,
        );
        return;
    }

    let relative_path = Path::new(&relative);
    if relative_path.components().any(|component| match component {
        Component::Normal(name) => name.to_string_lossy().starts_with('.'),
        _ => true,
    }) {
        respond_live_request(
            &mut stream,
            "403 Forbidden",
            "text/plain",
            b"Forbidden",
            is_head,
        );
        return;
    }
    let requested = root.join(relative_path);
    let Ok(mut path) = requested.canonicalize() else {
        respond_live_request(
            &mut stream,
            "404 Not Found",
            "text/plain",
            b"Not found",
            is_head,
        );
        return;
    };
    if !path.starts_with(root) {
        respond_live_request(
            &mut stream,
            "403 Forbidden",
            "text/plain",
            b"Forbidden",
            is_head,
        );
        return;
    }

    if path.is_dir() {
        if let Some(index) = ["index.html", "index.htm"]
            .iter()
            .map(|name| path.join(name))
            .find(|candidate| candidate.is_file())
        {
            path = match index.canonicalize() {
                Ok(index) if index.starts_with(root) => index,
                _ => {
                    respond_live_request(
                        &mut stream,
                        "403 Forbidden",
                        "text/plain",
                        b"Forbidden",
                        is_head,
                    );
                    return;
                }
            };
        } else {
            let body = directory_listing(root, &path);
            respond_live_request(
                &mut stream,
                "200 OK",
                "text/html; charset=utf-8",
                body.as_bytes(),
                is_head,
            );
            return;
        }
    }

    let content_type = mime_type(&path);
    if content_type == "text/html; charset=utf-8" {
        let Ok(body) = fs::read(&path) else {
            respond_live_request(
                &mut stream,
                "404 Not Found",
                "text/plain",
                b"Not found",
                is_head,
            );
            return;
        };
        respond_live_request(
            &mut stream,
            "200 OK",
            content_type,
            &inject_live_reload(body),
            is_head,
        );
        return;
    }
    let Ok(mut file) = fs::File::open(&path) else {
        respond_live_request(
            &mut stream,
            "404 Not Found",
            "text/plain",
            b"Not found",
            is_head,
        );
        return;
    };
    let length = file.metadata().map(|metadata| metadata.len()).unwrap_or(0);
    if write_live_response_header(&mut stream, "200 OK", content_type, length) && !is_head {
        let _ = std::io::copy(&mut file, &mut stream);
    }
}

fn write_live_response_header(
    stream: &mut TcpStream,
    status: &str,
    content_type: &str,
    content_length: u64,
) -> bool {
    let header = format!(
        "HTTP/1.1 {status}\r\nContent-Type: {content_type}\r\nContent-Length: {content_length}\r\nCache-Control: no-cache\r\nX-Content-Type-Options: nosniff\r\nConnection: close\r\n\r\n"
    );
    stream.write_all(header.as_bytes()).is_ok()
}

fn respond_live_request(
    stream: &mut TcpStream,
    status: &str,
    content_type: &str,
    body: &[u8],
    is_head: bool,
) {
    if write_live_response_header(stream, status, content_type, body.len() as u64) && !is_head {
        let _ = stream.write_all(body);
    }
}

fn decode_url_path(path: &str) -> Option<String> {
    let mut decoded = Vec::with_capacity(path.len());
    let bytes = path.as_bytes();
    let mut index = 0;
    while index < bytes.len() {
        if bytes[index] == b'%' {
            let high = *bytes.get(index + 1)?;
            let low = *bytes.get(index + 2)?;
            decoded.push((hex_value(high)? << 4) | hex_value(low)?);
            index += 3;
        } else {
            decoded.push(bytes[index]);
            index += 1;
        }
    }
    let decoded = String::from_utf8(decoded).ok()?;
    Some(decoded.trim_start_matches('/').to_string())
}

fn hex_value(byte: u8) -> Option<u8> {
    match byte {
        b'0'..=b'9' => Some(byte - b'0'),
        b'a'..=b'f' => Some(byte - b'a' + 10),
        b'A'..=b'F' => Some(byte - b'A' + 10),
        _ => None,
    }
}

fn mime_type(path: &Path) -> &'static str {
    match path
        .extension()
        .and_then(|extension| extension.to_str())
        .unwrap_or("")
        .to_ascii_lowercase()
        .as_str()
    {
        "html" | "htm" => "text/html; charset=utf-8",
        "css" => "text/css; charset=utf-8",
        "js" | "mjs" => "text/javascript; charset=utf-8",
        "json" | "map" => "application/json; charset=utf-8",
        "svg" => "image/svg+xml",
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "ico" => "image/x-icon",
        "txt" => "text/plain; charset=utf-8",
        "md" => "text/markdown; charset=utf-8",
        "wasm" => "application/wasm",
        "woff" => "font/woff",
        "woff2" => "font/woff2",
        _ => "application/octet-stream",
    }
}

fn inject_live_reload(body: Vec<u8>) -> Vec<u8> {
    let mut html = String::from_utf8_lossy(&body).into_owned();
    let script = "<script>(()=>{let last='';const poll=async()=>{try{const response=await fetch('/__arc_live_reload',{cache:'no-store'});const next=await response.text();if(last&&next!==last)location.reload();last=next}catch{}setTimeout(poll,1000)};poll()})()</script>";
    if let Some(position) = html.rfind("</body>") {
        html.insert_str(position, script);
    } else {
        html.push_str(script);
    }
    html.into_bytes()
}

fn directory_listing(root: &Path, directory: &Path) -> String {
    let mut entries = fs::read_dir(directory)
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|entry| {
            let file_type = entry.file_type().ok()?;
            if file_type.is_symlink() {
                return None;
            }
            Some((
                entry.file_name().to_string_lossy().into_owned(),
                file_type.is_dir(),
            ))
        })
        .collect::<Vec<_>>();
    entries.sort_by_key(|left| left.0.to_lowercase());
    let relative = directory.strip_prefix(root).unwrap_or(Path::new(""));
    let parent = if relative.as_os_str().is_empty() {
        String::new()
    } else {
        "<li><a href='../'>..</a></li>".to_string()
    };
    let rows = entries
        .into_iter()
        .map(|(name, is_directory)| {
            let suffix = if is_directory { "/" } else { "" };
            let relative_url = relative.to_string_lossy().replace('\\', "/");
            let prefix = if relative_url.is_empty() {
                String::new()
            } else {
                format!("{}/", percent_encode_path(&relative_url))
            };
            let href = format!("/{prefix}{}{suffix}", percent_encode_path(&name));
            format!(
                "<li><a href=\"{href}\">{}{suffix}</a></li>",
                html_escape(&name)
            )
        })
        .collect::<String>();
    let title = if relative.is_empty() {
        "/"
    } else {
        relative.to_str().unwrap_or("/")
    };
    format!("<!doctype html><meta charset='utf-8'><title>Index of {}</title><h1>Index of {}</h1><ul>{parent}{rows}</ul>", html_escape(title), html_escape(title))
}

fn html_escape(value: &str) -> String {
    value
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&#39;")
}

const LOCAL_SERVER_IGNORED_NAMES: &[&str] = &["node_modules", ".git", "target", ".next", ".cache"];

fn build_local_server_filter(root: &Path) -> ignore::gitignore::Gitignore {
    let mut builder = ignore::gitignore::GitignoreBuilder::new(root);
    for name in LOCAL_SERVER_IGNORED_NAMES {
        let _ = builder.add_line(None, name);
    }
    builder.build().unwrap_or_else(|_| {
        ignore::gitignore::GitignoreBuilder::new(Path::new(""))
            .build()
            .expect("empty gitignore builder cannot fail")
    })
}

fn local_file_signature(root: &Path) -> u64 {
    let mut hasher = std::collections::hash_map::DefaultHasher::new();
    let mut pending = vec![root.to_path_buf()];
    let mut count = 0;
    while let Some(directory) = pending.pop() {
        let Ok(entries) = fs::read_dir(directory) else {
            continue;
        };
        for entry in entries.flatten() {
            let path = entry.path();
            let Ok(file_type) = entry.file_type() else {
                continue;
            };
            if file_type.is_symlink() {
                continue;
            }
            let name = entry.file_name();
            if file_type.is_dir() {
                if name
                    .to_str()
                    .map(|name| LOCAL_SERVER_IGNORED_NAMES.contains(&name))
                    .unwrap_or(false)
                {
                    continue;
                }
                pending.push(path.clone());
            }
            path.strip_prefix(root)
                .unwrap_or(&path)
                .as_os_str()
                .hash(&mut hasher);
            if let Ok(metadata) = entry.metadata() {
                metadata.len().hash(&mut hasher);
                metadata
                    .modified()
                    .unwrap_or(SystemTime::UNIX_EPOCH)
                    .duration_since(UNIX_EPOCH)
                    .unwrap_or_default()
                    .as_nanos()
                    .hash(&mut hasher);
            }
            count += 1;
            if count >= 20_000 {
                // shortcut: entries past 20,000 are not in the signature, so their
                // changes do not trigger the polling reload; upgrade to an ordered
                // full-tree hash if large workspaces need live reload.
                return hasher.finish();
            }
        }
    }
    hasher.finish()
}

// ---------- Workspace file watcher ----------

const WATCH_IGNORED_NAMES: &[&str] = &[
    "node_modules",
    ".git",
    "dist",
    "build",
    ".next",
    "target",
    "__pycache__",
    ".venv",
    "venv",
    ".cache",
];
/// Upper bound on directories we register with inotify so a large
/// dependency tree can not exhaust `fs.inotify.max_user_watches`.
const WATCH_MAX_DIRS: usize = 3000;
/// Upper bound on entries reported by the catch-up listing for a freshly
/// created directory (bytes for a wholly new subtree).
const WATCH_MAX_ENTRIES: usize = 5000;
/// Once this many `watch()` calls failed (watch-limit reached), stop trying
/// to register more directories and report the error once.
const WATCH_MAX_FAILURES: usize = 32;
/// Debounce window before events are forwarded to the frontend.
const WATCH_DEBOUNCE: Duration = Duration::from_millis(200);

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct FsEvent {
    root: String,
    kind: String,
    paths: Vec<String>,
    is_dir: Option<bool>,
}

#[derive(Default)]
struct WatcherInner {
    watcher: Option<Debouncer<RecommendedWatcher, RecommendedCache>>,
    root: Option<PathBuf>,
    watched: HashSet<PathBuf>,
    failures: usize,
    reported_limit: bool,
    filter: Option<ignore::gitignore::Gitignore>,
}

#[derive(Default)]
struct WatcherState {
    inner: Arc<Mutex<WatcherInner>>,
}

fn build_watch_filter(root: &Path) -> ignore::gitignore::Gitignore {
    let mut builder = ignore::gitignore::GitignoreBuilder::new(root);
    for name in WATCH_IGNORED_NAMES {
        let _ = builder.add_line(None, name);
    }
    if let Ok(body) = fs::read_to_string(root.join(".arcwatchignore")) {
        for raw in body.lines() {
            let line = raw.trim();
            if line.is_empty() || line.starts_with('#') {
                continue;
            }
            let _ = builder.add_line(None, line);
        }
    }
    builder.build().unwrap_or_else(|_| {
        ignore::gitignore::GitignoreBuilder::new(Path::new(""))
            .build()
            .expect("empty gitignore builder cannot fail")
    })
}

/// True when a path should produce no tree-sync events because it sits in a
/// tooling directory or matches a user's `.arcwatchignore` pattern.
fn is_watch_ignored(
    filter: &ignore::gitignore::Gitignore,
    root: &Path,
    path: &Path,
    is_dir: bool,
) -> bool {
    let Ok(relative) = path.strip_prefix(root) else {
        return true;
    };
    let mut stack = PathBuf::new();
    let depth = relative.components().count();
    for (index, component) in relative.components().enumerate() {
        let Component::Normal(name) = component else {
            return true;
        };
        if WATCH_IGNORED_NAMES.contains(&name.to_string_lossy().as_ref()) {
            return true;
        }
        let Some(name) = name.to_str() else {
            return true;
        };
        stack.push(name);
        let component_is_dir = index + 1 < depth || is_dir && index + 1 == depth;
        if filter.matched(&stack, component_is_dir).is_ignore() {
            return true;
        }
    }
    false
}

fn map_fs_event(
    filter: &ignore::gitignore::Gitignore,
    root: &Path,
    event: &Event,
) -> Option<FsEvent> {
    if event.paths.is_empty() {
        return None;
    }
    let accepted = |path: &Path, is_dir: Option<bool>| -> bool {
        if !path.starts_with(root) {
            return false;
        }
        !is_watch_ignored(filter, root, path, is_dir.unwrap_or(false))
    };
    let root_string = root.to_string_lossy().replace('\\', "/");
    let absolute_paths = |paths: &[PathBuf]| -> Vec<String> {
        paths
            .iter()
            .map(|path| path.to_string_lossy().replace('\\', "/"))
            .collect()
    };
    let (kind, is_dir) = match &event.kind {
        EventKind::Create(_) | EventKind::Modify(ModifyKind::Name(RenameMode::To)) => {
            let path = event.paths.last().unwrap();
            let is_dir = fs::metadata(path).map(|data| data.is_dir()).ok();
            if !accepted(path, is_dir) {
                return None;
            }
            ("created", is_dir)
        }
        EventKind::Remove(_) => {
            let path = event.paths.last().unwrap();
            if !path.starts_with(root) || is_watch_ignored(filter, root, path, true) {
                return None;
            }
            ("removed", None)
        }
        EventKind::Modify(ModifyKind::Name(RenameMode::Both)) if event.paths.len() >= 2 => {
            let to = &event.paths[1];
            let is_dir = fs::metadata(to).map(|data| data.is_dir()).ok();
            if accepted(to, is_dir) {
                ("renamed", is_dir)
            } else if accepted(&event.paths[0], None) {
                // filename renamed out of the workspace from the tree's view
                ("removed", None)
            } else {
                return None;
            }
        }
        EventKind::Modify(ModifyKind::Name(RenameMode::From)) => {
            let path = &event.paths[0];
            if !accepted(path, None) {
                return None;
            }
            ("removed", None)
        }
        EventKind::Modify(_) => {
            let path = event.paths.last().unwrap();
            if !accepted(path, None) {
                return None;
            }
            ("modified", None)
        }
        _ => return None,
    };
    let paths_out = if kind == "removed" {
        let last = event.paths.last().unwrap();
        absolute_paths(std::slice::from_ref(last))
    } else {
        absolute_paths(&event.paths)
    };
    Some(FsEvent {
        root: root_string,
        kind: kind.to_string(),
        paths: paths_out,
        is_dir,
    })
}

/// Point the watcher at `dir` and every non-ignored subdirectory below it.
/// Per-directory registration instead of one recursive watch keeps
/// `node_modules`-style churn from exhausting inotify watches.
fn watch_directory_tree(
    debouncer: &mut Debouncer<RecommendedWatcher, RecommendedCache>,
    watched: &mut HashSet<PathBuf>,
    filter: &ignore::gitignore::Gitignore,
    root: &Path,
    dir: &Path,
    failures: &mut usize,
) -> bool {
    let mut stack = vec![dir.to_path_buf()];
    let mut stalled = false;
    while let Some(current) = stack.pop() {
        if watched.len() >= WATCH_MAX_DIRS || *failures >= WATCH_MAX_FAILURES {
            stalled = true;
            break;
        }
        if !watched.insert(current.clone()) {
            continue; // already registered
        }
        if let Err(_error) = debouncer.watch(
            &current,
            notify_debouncer_full::notify::RecursiveMode::NonRecursive,
        ) {
            *failures += 1;
            watched.remove(&current);
            stalled = true;
            continue;
        }
        let Ok(entries) = fs::read_dir(&current) else {
            continue; // vanished before the watch could apply
        };
        for entry in entries.flatten() {
            if !entry.file_type().map(|kind| kind.is_dir()).unwrap_or(false) {
                continue;
            }
            let child = entry.path();
            if is_watch_ignored(filter, root, &child, true) {
                continue;
            }
            stack.push(child);
        }
    }
    stalled
}

/// List `dir` and everything below it (skipping tooling directories and
/// `.arcwatchignore` matches) as one synthetic `created` event per entry.
/// This closes the races between a fresh folder tree and the watcher tree
/// registration.
fn list_catch_up_events(
    filter: &ignore::gitignore::Gitignore,
    root: &Path,
    dir: &Path,
) -> Vec<FsEvent> {
    let root_string = root.to_string_lossy().replace('\\', "/");
    let mut out = Vec::new();
    let mut pending = vec![dir.to_path_buf()];
    while let Some(current) = pending.pop() {
        if out.len() >= WATCH_MAX_ENTRIES {
            break;
        }
        let Ok(entries) = fs::read_dir(&current) else {
            continue; // vanished between the event and the registration
        };
        for entry in entries.flatten() {
            if out.len() >= WATCH_MAX_ENTRIES {
                break;
            }
            let path = entry.path();
            let is_dir = entry.file_type().map(|kind| kind.is_dir()).unwrap_or(false);
            if is_watch_ignored(filter, root, &path, is_dir) {
                continue;
            }
            if relative_watch_path(root, &path).is_empty() {
                continue;
            }
            out.push(FsEvent {
                root: root_string.clone(),
                kind: "created".to_string(),
                paths: vec![path.to_string_lossy().replace('\\', "/")],
                is_dir: Some(is_dir),
            });
            if is_dir {
                pending.push(path);
            }
        }
    }
    out
}

fn relative_watch_path(root: &Path, path: &Path) -> String {
    path.strip_prefix(root)
        .map(|rest| rest.to_string_lossy().replace('\\', "/"))
        .unwrap_or_default()
}

#[tauri::command(async)]
fn watch_project(
    app: tauri::AppHandle,
    state: State<'_, WatcherState>,
    root: String,
) -> Result<String, String> {
    let root_path =
        fs::canonicalize(&root).map_err(|error| format!("Could not watch {root}: {error}"))?;
    let filter = build_watch_filter(&root_path);
    let (send, receive) = channel::<notify_debouncer_full::DebounceEventResult>();
    let mut debouncer = new_debouncer(WATCH_DEBOUNCE, None, send)
        .map_err(|error| format!("Could not start file watcher: {error}"))?;

    let mut watched = HashSet::new();
    let mut failures = 0_usize;
    let previous = {
        let mut inner = state.inner.lock().map_err(|_error| "watcher poisoned")?;
        inner.root = None;
        inner.watched.clear();
        inner.failures = 0;
        inner.filter = None;
        inner.reported_limit = false;
        inner.watcher.take()
    };
    drop(previous);

    watch_directory_tree(
        &mut debouncer,
        &mut watched,
        &filter,
        &root_path,
        &root_path,
        &mut failures,
    );
    if !watched.contains(&root_path) {
        return Err(format!(
            "Could not watch {root}: watcher registration failed"
        ));
    }
    {
        let mut inner = state.inner.lock().map_err(|_error| "watcher poisoned")?;
        inner.watcher = Some(debouncer);
        inner.root = Some(root_path.clone());
        inner.watched = watched;
        inner.failures = failures;
        inner.filter = Some(filter);
        inner.reported_limit = false;
    }
    if failures >= WATCH_MAX_FAILURES {
        let _ = app.emit(
            "fs-watcher-error",
            "Live file updates stopped: too many files (watch limit reached). Changes will appear after refresh.",
        );
    }

    let app_handle = app.clone();
    let inner_state = state.inner.clone();
    let thread_root = root_path.clone();
    thread::spawn(move || {
        let mut last_reported = Instant::now() - Duration::from_secs(30);
        for result in receive {
            match result {
                Ok(events) => {
                    let filter = {
                        let inner = match inner_state.lock() {
                            Ok(inner) => inner,
                            Err(_) => return,
                        };
                        if inner.root.as_deref() != Some(thread_root.as_path()) {
                            return;
                        }
                        match inner.filter.as_ref() {
                            Some(filter) => filter.clone(),
                            None => return,
                        }
                    };
                    let mut removed: Vec<PathBuf> = Vec::new();
                    let mut created_dirs: Vec<PathBuf> = Vec::new();
                    let mut mapped: Vec<FsEvent> = Vec::new();
                    for debounced in events {
                        if let Some(event) = map_fs_event(&filter, &thread_root, &debounced.event) {
                            match event.kind.as_str() {
                                "created" | "renamed" => {
                                    created_dirs.push(PathBuf::from(
                                        event.paths.last().cloned().unwrap_or_default(),
                                    ));
                                }
                                "removed" => removed.push(PathBuf::from(
                                    event.paths.last().cloned().unwrap_or_default(),
                                )),
                                _ => {}
                            }
                            if event.kind == "renamed" && event.paths.len() > 1 {
                                removed.push(PathBuf::from(event.paths[0].clone()));
                            }
                            mapped.push(event);
                        }
                    }
                    if !mapped.is_empty() {
                        app_handle.emit("fs-changed", mapped).ok();
                    }
                    if !removed.is_empty() || !created_dirs.is_empty() {
                        let mut guard = match inner_state.lock() {
                            Ok(inner) => inner,
                            Err(_) => return,
                        };
                        let inner: &mut WatcherInner = &mut guard;
                        for path in removed {
                            inner.watched.retain(|watched| {
                                !(watched == &path || watched.starts_with(&path))
                            });
                        }
                        for path in created_dirs {
                            let Ok(is_dir) = fs::metadata(&path).map(|data| data.is_dir()) else {
                                continue;
                            };
                            if !is_dir {
                                continue;
                            }
                            let mut debouncer = match inner.watcher.take() {
                                Some(debouncer) => debouncer,
                                None => continue,
                            };
                            let stalled = watch_directory_tree(
                                &mut debouncer,
                                &mut inner.watched,
                                &filter,
                                &thread_root,
                                &path,
                                &mut inner.failures,
                            );
                            if inner.root.as_deref() != Some(thread_root.as_path()) {
                                // A workspace switch replaced the watcher while we
                                // were walking; keep the new one intact.
                                continue;
                            }
                            inner.watcher = Some(debouncer);
                            if inner.failures == WATCH_MAX_FAILURES && !inner.reported_limit {
                                inner.reported_limit = true;
                                let _ = app_handle.emit(
                                    "fs-watcher-error",
                                    "Live file updates stopped: too many files (watch limit reached). Changes will appear after refresh.",
                                );
                            }
                            if !stalled {
                                let catch_up = list_catch_up_events(&filter, &thread_root, &path);
                                if !catch_up.is_empty() {
                                    app_handle.emit("fs-changed", catch_up).ok();
                                }
                            }
                        }
                    }
                }
                Err(errors) => {
                    if last_reported.elapsed() > Duration::from_secs(5) {
                        last_reported = Instant::now();
                        let message = errors
                            .iter()
                            .map(|error| error.to_string())
                            .next()
                            .unwrap_or_else(|| "watcher error".to_string());
                        app_handle
                            .emit(
                                "fs-watcher-error",
                                format!("Live file updates limited: {message}"),
                            )
                            .ok();
                    }
                }
            }
        }
    });

    Ok(root_path.to_string_lossy().replace('\\', "/"))
}

#[tauri::command(async)]
fn unwatch_project(state: State<'_, WatcherState>, root: String) -> Result<(), String> {
    let Ok(root_path) = fs::canonicalize(&root) else {
        return Ok(()); // root gone; dropping the watcher below is enough
    };
    let watcher = {
        let mut inner = state.inner.lock().map_err(|_error| "watcher poisoned")?;
        if inner.root.as_deref() != Some(root_path.as_path()) {
            return Ok(());
        }
        inner.root = None;
        inner.watched.clear();
        inner.failures = 0;
        inner.reported_limit = false;
        inner.filter = None;
        inner.watcher.take()
    };
    drop(watcher);
    Ok(())
}

struct PendingUpdate(Mutex<Option<Update>>);

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct UpdateInfo {
    version: String,
    current_version: String,
    notes: Option<String>,
    date: Option<String>,
}

#[derive(Serialize)]
#[serde(
    tag = "event",
    content = "data",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
enum UpdateDownloadEvent {
    Started { content_length: Option<u64> },
    Progress { chunk_length: usize },
    Finished,
}

fn update_endpoint(channel: &str) -> Result<&'static str, String> {
    match channel {
        "stable" => {
            Ok("https://github.com/TibeDev/arc-editor/releases/latest/download/latest.json")
        }
        "beta" => Ok("https://github.com/TibeDev/arc-editor/releases/download/beta/latest.json"),
        _ => Err(format!("unknown update channel: {channel}")),
    }
}

fn update_is_newer(current: &str, update: &str, allow_downgrade: bool) -> bool {
    let (Ok(current), Ok(update)) = (
        semver::Version::parse(current),
        semver::Version::parse(update),
    ) else {
        return false;
    };
    if allow_downgrade {
        update != current
    } else {
        update > current
    }
}

#[tauri::command]
async fn updater_check(
    app: tauri::AppHandle,
    channel: String,
    allow_downgrade: bool,
    pending: State<'_, PendingUpdate>,
) -> Result<Option<UpdateInfo>, String> {
    #[cfg(target_os = "linux")]
    if std::env::var_os("APPIMAGE").is_none() {
        return Err("Automatic updates require the AppImage build of Arc.".to_string());
    }

    let endpoint = update_endpoint(&channel)?
        .parse()
        .map_err(|error| format!("invalid update endpoint: {error}"))?;

    *pending.0.lock().map_err(|error| error.to_string())? = None;

    let update = app
        .updater_builder()
        .endpoints(vec![endpoint])
        .map_err(|error| error.to_string())?
        .version_comparator(move |current, update| {
            update_is_newer(
                &current.to_string(),
                &update.version.to_string(),
                allow_downgrade,
            )
        })
        .build()
        .map_err(|error| error.to_string())?
        .check()
        .await
        .map_err(|error| error.to_string())?;

    let info = update.as_ref().map(|update| UpdateInfo {
        version: update.version.clone(),
        current_version: update.current_version.clone(),
        notes: update.body.clone(),
        date: update.date.map(|date| date.to_string()),
    });

    *pending.0.lock().map_err(|error| error.to_string())? = update;
    Ok(info)
}

#[tauri::command]
async fn updater_install(
    app: tauri::AppHandle,
    pending: State<'_, PendingUpdate>,
    on_event: Channel<UpdateDownloadEvent>,
) -> Result<(), String> {
    let update = pending
        .0
        .lock()
        .map_err(|error| error.to_string())?
        .take()
        .ok_or_else(|| "no pending update".to_string())?;

    let started_channel = on_event.clone();
    let progress_channel = on_event.clone();
    let finished_channel = on_event;
    let mut started = false;

    update
        .download_and_install(
            |chunk_length, content_length| {
                if !started {
                    let _ = started_channel.send(UpdateDownloadEvent::Started { content_length });
                    started = true;
                }
                let _ = progress_channel.send(UpdateDownloadEvent::Progress { chunk_length });
            },
            || {
                let _ = finished_channel.send(UpdateDownloadEvent::Finished);
            },
        )
        .await
        .map_err(|error| error.to_string())?;

    app.restart();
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
mod tests {
    use super::*;

    fn request(port: u16, path: &str) -> String {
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

    fn request_with_host(port: u16, path: &str, host: &str) -> String {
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

    #[test]
    fn bounds_concurrent_server_connections() {
        let active = Arc::new(AtomicUsize::new(0));
        let slots: Vec<_> = (0..MAX_SERVER_CONNECTIONS)
            .map(|_| acquire_connection_slot(&active).expect("slot available"))
            .collect();
        assert!(acquire_connection_slot(&active).is_none());
        drop(slots);
        assert!(acquire_connection_slot(&active).is_some());
    }

    #[test]
    fn maps_http_reason_phrases() {
        assert_eq!(http_reason(200), "OK");
        assert_eq!(http_reason(404), "Not Found");
        assert_eq!(http_reason(413), "Payload Too Large");
        assert_eq!(http_reason(500), "Internal Server Error");
    }

    #[test]
    fn rejects_oversize_http_bodies_with_413() {
        let listener = TcpListener::bind(("127.0.0.1", 0)).unwrap();
        let port = listener.local_addr().unwrap().port();
        let client = thread::spawn(move || {
            let mut stream = TcpStream::connect(("127.0.0.1", port)).unwrap();
            write!(
                stream,
                "POST /upload HTTP/1.1\r\nHost: localhost\r\nContent-Length: {}\r\n\r\n",
                17 * 1024 * 1024
            )
            .unwrap();
            let mut response = String::new();
            stream.read_to_string(&mut response).unwrap();
            response
        });
        let (mut server, _) = listener.accept().unwrap();
        assert!(read_http_request(&mut server).is_err());
        drop(server);
        assert!(client
            .join()
            .unwrap()
            .starts_with("HTTP/1.1 413 Payload Too Large"));
    }

    #[test]
    fn parses_git_status_and_github_remote_urls() {
        let changes = parse_changes(b" M work.txt\0A  staged.txt\0?? new.txt\0");
        assert_eq!(changes.len(), 3);
        assert_eq!(changes[0].path, "work.txt");
        assert!(changes[0].unstaged);
        assert!(!changes[0].staged);
        assert_eq!(changes[1].status, "Added");
        assert!(changes[1].staged);
        assert_eq!(changes[2].status, "Untracked");

        assert_eq!(
            github_web_url("git@github.com:owner/project.git").as_deref(),
            Some("https://github.com/owner/project")
        );
        assert_eq!(
            github_web_url("https://github.com/owner/project.git").as_deref(),
            Some("https://github.com/owner/project")
        );
        assert_eq!(github_web_url("https://gitlab.com/owner/project"), None);
    }

    #[test]
    fn decodes_split_utf8_across_chunks() {
        let bytes = "é".as_bytes();
        let mut pending = vec![bytes[0]];
        assert_eq!(decode_utf8_chunk(&mut pending), "");
        pending.push(bytes[1]);
        assert_eq!(decode_utf8_chunk(&mut pending), "é");
        assert!(pending.is_empty());

        let emoji = "🚀".as_bytes();
        let mut pending = emoji[..2].to_vec();
        assert_eq!(decode_utf8_chunk(&mut pending), "");
        pending.extend_from_slice(&emoji[2..]);
        assert_eq!(decode_utf8_chunk(&mut pending), "🚀");
        assert!(pending.is_empty());
    }

    #[test]
    fn local_server_serves_files_blocks_traversal_and_reloads() {
        let suffix = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let root = std::env::temp_dir().join(format!("arc-local-server-{suffix}"));
        fs::create_dir_all(&root).unwrap();
        fs::write(root.join("index.html"), "<!doctype html><body>hello</body>").unwrap();
        fs::write(root.join(".env"), "SECRET=1").unwrap();
        let server = create_local_http_server(root.clone()).unwrap();

        let page = request(server.port, "/");
        assert!(page.starts_with("HTTP/1.1 200 OK"));
        assert!(page.contains("hello"));
        assert!(page.contains("__arc_live_reload"));
        assert!(request(server.port, "/..%2Fsecret").starts_with("HTTP/1.1 403 Forbidden"));
        assert!(request(server.port, "/.env").starts_with("HTTP/1.1 403 Forbidden"));
        assert!(request_with_host(server.port, "/", "evil.example")
            .starts_with("HTTP/1.1 403 Forbidden"));
        assert!(
            request_with_host(server.port, "/", "localhost:5500").starts_with("HTTP/1.1 200 OK")
        );

        let before = request(server.port, "/__arc_live_reload")
            .split("\r\n\r\n")
            .nth(1)
            .unwrap()
            .to_string();
        fs::write(root.join("style.css"), "body { color: red; }").unwrap();
        let css = request(server.port, "/style.css");
        assert!(css.starts_with("HTTP/1.1 200 OK"));
        assert!(css.ends_with("body { color: red; }"));
        thread::sleep(Duration::from_millis(900));
        let after = request(server.port, "/__arc_live_reload")
            .split("\r\n\r\n")
            .nth(1)
            .unwrap()
            .to_string();
        assert_ne!(before, after);

        drop(server);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn frame_check_blocks_framing_headers() {
        assert!(framing_allowed(None, None));
        assert!(!framing_allowed(Some("DENY"), None));
        assert!(!framing_allowed(Some("SAMEORIGIN"), None));
        assert!(!framing_allowed(None, Some("frame-ancestors 'self'")));
        assert!(framing_allowed(None, Some("frame-ancestors *")));
        assert!(framing_allowed(
            None,
            Some("frame-ancestors tauri://localhost")
        ));
        assert!(framing_allowed(None, Some("default-src 'self'")));
    }

    #[test]
    fn local_server_encodes_file_urls() {
        assert_eq!(
            percent_encode_path("folder/a file.html"),
            "folder/a%20file.html"
        );
        assert_eq!(
            decode_url_path("/folder/a%20file.html").as_deref(),
            Some("folder/a file.html")
        );
    }

    #[test]
    fn watcher_maps_events_and_filters_ignore_paths() {
        use notify_debouncer_full::notify as notify_crate;
        use notify_debouncer_full::notify::event::{CreateKind, RemoveKind};

        let unique = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let root = std::env::temp_dir().join(format!("arc-watch-root-{unique}"));
        fs::create_dir_all(root.join("node_modules/pkgs")).unwrap();
        fs::write(root.join("nested.txt"), "x").unwrap();
        fs::write(root.join(".arcwatchignore"), "private/").unwrap();
        let filter = build_watch_filter(&root);

        let event = |kind: notify_crate::EventKind, paths: Vec<PathBuf>| {
            let mut event = notify_crate::Event::new(kind);
            event.paths = paths;
            event
        };

        let created = map_fs_event(
            &filter,
            &root,
            &event(
                notify_crate::EventKind::Create(CreateKind::File),
                vec![root.join("nested.txt")],
            ),
        )
        .unwrap();
        assert_eq!(
            (created.kind.as_str(), created.is_dir),
            ("created", Some(false))
        );
        assert_eq!(created.root, root.to_string_lossy().replace('\\', "/"));

        assert!(map_fs_event(
            &filter,
            &root,
            &event(
                notify_crate::EventKind::Create(CreateKind::File),
                vec![root.join("node_modules").join("pkg.js")],
            ),
        )
        .is_none());

        assert!(map_fs_event(
            &filter,
            &root,
            &event(
                notify_crate::EventKind::Create(CreateKind::Folder),
                vec![root.join("private").join("x")],
            ),
        )
        .is_none());

        assert!(
            !map_fs_event(
                &filter,
                &root,
                &event(
                    notify_crate::EventKind::Remove(RemoveKind::File),
                    vec![root.join("nested.txt")],
                ),
            )
            .is_none() // removed events must pass; metadata is gone anyway
        );

        assert!(map_fs_event(
            &filter,
            &root,
            &event(
                notify_crate::EventKind::Create(CreateKind::File),
                vec!["/etc/passwd".into()],
            ),
        )
        .is_none());

        let renamed = map_fs_event(
            &filter,
            &root,
            &event(
                notify_debouncer_full::notify::event::EventKind::Modify(
                    notify_debouncer_full::notify::event::ModifyKind::Name(
                        notify_debouncer_full::notify::event::RenameMode::Both,
                    ),
                ),
                vec![root.join("a.txt"), root.join("b.txt")],
            ),
        )
        .unwrap();
        assert_eq!(renamed.kind, "renamed");
        assert_eq!(renamed.paths.len(), 2);

        assert_eq!(
            relative_watch_path(&root, &root.join("kid").join("deep",)),
            "kid/deep"
        );
        assert_eq!(relative_watch_path(&root, Path::new("/etc")), "");

        drop(fs::remove_dir_all(root));
    }

    #[test]
    fn updater_channels_map_to_release_manifests() {
        assert_eq!(
            update_endpoint("stable").unwrap(),
            "https://github.com/TibeDev/arc-editor/releases/latest/download/latest.json"
        );
        assert_eq!(
            update_endpoint("beta").unwrap(),
            "https://github.com/TibeDev/arc-editor/releases/download/beta/latest.json"
        );
        assert!(update_endpoint("nightly").is_err());
        assert!(update_endpoint("off").is_err());
    }

    #[test]
    fn updater_events_use_camel_case_fields() {
        assert_eq!(
            serde_json::to_value(UpdateDownloadEvent::Started {
                content_length: Some(42)
            })
            .unwrap(),
            serde_json::json!({
                "event": "started",
                "data": { "contentLength": 42 }
            })
        );
        assert_eq!(
            serde_json::to_value(UpdateDownloadEvent::Progress { chunk_length: 7 }).unwrap(),
            serde_json::json!({
                "event": "progress",
                "data": { "chunkLength": 7 }
            })
        );
        assert_eq!(
            serde_json::to_value(UpdateDownloadEvent::Finished).unwrap(),
            serde_json::json!({ "event": "finished" })
        );
    }

    #[test]
    fn compares_update_versions_semantically() {
        assert!(update_is_newer("0.1.9", "0.1.10", false));
        assert!(!update_is_newer("0.1.10", "0.1.9", false));
        assert!(!update_is_newer("0.1.4", "0.1.4-beta.4", false));
        assert!(!update_is_newer("0.1.4", "0.1.4", false));
        assert!(!update_is_newer("0.1.4", "0.1.4", true));
        assert!(update_is_newer("0.2.0", "0.1.0", true));
        assert!(!update_is_newer("0.2.0", "0.1.0", false));
        assert!(!update_is_newer("bad", "0.1.4", true));
    }

    #[test]
    fn plugin_trash_stays_inside_the_workspace() {
        let root = std::env::temp_dir().join(format!(
            "arc-trash-scope-{}-{}",
            std::process::id(),
            now_millis()
        ));
        let workspace = root.join("workspace");
        let outside = root.join("outside");
        fs::create_dir_all(workspace.join("src")).unwrap();
        fs::create_dir_all(&outside).unwrap();
        fs::write(workspace.join("src/app.ts"), "a").unwrap();
        fs::write(outside.join("secret.txt"), "s").unwrap();

        let allowed =
            workspace_trash_source(Some(&workspace), &workspace.join("src/app.ts")).unwrap();
        assert_eq!(
            allowed,
            workspace.join("src/app.ts").canonicalize().unwrap()
        );
        assert!(workspace_trash_source(None, &workspace.join("src/app.ts")).is_err());
        assert!(workspace_trash_source(Some(&workspace), &workspace).is_err());
        assert!(workspace_trash_source(Some(&workspace), &outside.join("secret.txt")).is_err());
        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn rejects_option_like_and_empty_branch_names() {
        let missing = Path::new("/nonexistent-arc-branch-root");
        assert_eq!(
            validate_branch_name(missing, "--orphan=x").unwrap_err(),
            "Branch names cannot start with a dash."
        );
        assert_eq!(
            validate_branch_name(missing, " -f").unwrap_err(),
            "Branch names cannot start with a dash."
        );
        assert_eq!(
            validate_branch_name(missing, "   ").unwrap_err(),
            "Enter a branch name."
        );
        let root = test_dir("branch-name");
        if git_command()
            .args(["init", "-q"])
            .current_dir(&root)
            .status()
            .is_ok_and(|status| status.success())
        {
            assert_eq!(
                validate_branch_name(&root, " feature/x ").unwrap(),
                "feature/x"
            );
            assert!(validate_branch_name(&root, "bad..name").is_err());
        }
        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn accepted_streams_block_after_nonblocking_accept() {
        let listener = TcpListener::bind(("127.0.0.1", 0)).unwrap();
        listener.set_nonblocking(true).unwrap();
        let port = listener.local_addr().unwrap().port();
        let client = thread::spawn(move || {
            let mut stream = TcpStream::connect(("127.0.0.1", port)).unwrap();
            thread::sleep(Duration::from_millis(150));
            stream.write_all(b"GET / HTTP/1.1\r\n\r\n").unwrap();
        });
        let deadline = Instant::now() + Duration::from_secs(5);
        let mut stream = loop {
            match listener.accept() {
                Ok((stream, _)) => break stream,
                Err(error) if error.kind() == std::io::ErrorKind::WouldBlock => {
                    assert!(Instant::now() < deadline);
                    thread::sleep(Duration::from_millis(10));
                }
                Err(error) => panic!("{error}"),
            }
        };
        stream.set_nonblocking(false).unwrap();
        let mut buffer = [0_u8; 18];
        stream.read_exact(&mut buffer).unwrap();
        assert_eq!(&buffer, b"GET / HTTP/1.1\r\n\r\n");
        client.join().unwrap();
    }

    #[test]
    fn run_with_timeout_stops_slow_commands() {
        if find_executable("sleep").is_none() {
            return;
        }
        let mut command = external_command("sleep");
        command.arg("5");
        let started = Instant::now();
        let error = run_with_timeout(command, Duration::from_millis(200)).unwrap_err();
        assert!(error.contains("did not finish"), "{error}");
        assert!(started.elapsed() < Duration::from_secs(3));
        let mut quick = external_command("sleep");
        quick.arg("0");
        assert!(run_with_timeout(quick, Duration::from_secs(5))
            .unwrap()
            .status
            .success());
    }

    #[test]
    fn git_commands_disable_terminal_prompts() {
        let command = git_command();
        assert!(command
            .get_envs()
            .any(|(key, value)| key == "GIT_TERMINAL_PROMPT"
                && value == Some(std::ffi::OsStr::new("0"))));
        let command = gh_command();
        assert!(command
            .get_envs()
            .any(|(key, value)| key == "GIT_TERMINAL_PROMPT"
                && value == Some(std::ffi::OsStr::new("0"))));
    }

    #[test]
    fn loopback_plugin_servers_check_the_host_header() {
        let headers = |host: &str| HashMap::from([("Host".to_string(), host.to_string())]);
        assert!(plugin_http_host_allowed(true, &headers("127.0.0.1:8080")));
        assert!(plugin_http_host_allowed(true, &headers("localhost")));
        assert!(plugin_http_host_allowed(true, &headers("[::1]:9000")));
        assert!(!plugin_http_host_allowed(
            true,
            &headers("evil.example:8080")
        ));
        assert!(!plugin_http_host_allowed(true, &HashMap::new()));
        assert!(plugin_http_host_allowed(false, &headers("evil.example")));
    }

    #[test]
    fn validates_repo_slugs_and_editor_programs() {
        assert_eq!(validate_repo_slug("owner/name").unwrap(), ("owner", "name"));
        assert!(validate_repo_slug("owner").is_err());
        assert!(validate_repo_slug("owner/name/extra").is_err());
        assert!(validate_repo_slug("../name").is_err());
        assert!(validate_repo_slug("owner/..").is_err());
        assert_eq!(editor_program("vscode"), Some(("code", "VS Code")));
        assert_eq!(editor_program("cursor"), Some(("cursor", "Cursor")));
        assert_eq!(editor_program("zed"), Some(("zed", "Zed")));
        assert_eq!(editor_program("arc"), None);
        assert_eq!(editor_program("sh"), None);
        let root = std::env::temp_dir().join(format!(
            "arc-clone-target-{}-{}",
            std::process::id(),
            now_millis()
        ));
        fs::create_dir_all(&root).unwrap();
        assert_eq!(clone_target(&root, "repo").unwrap(), root.join("repo"));
        fs::create_dir_all(root.join("repo")).unwrap();
        assert!(clone_target(&root, "repo").is_err());
        let _ = fs::remove_dir_all(root);
    }

    fn test_dir(label: &str) -> PathBuf {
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

    #[test]
    fn plugin_trash_keeps_items_with_old_mtimes() {
        let root = test_dir("trash-mtime");
        let trash = root.join("plugin-trash");
        fs::create_dir_all(&trash).unwrap();
        let source = root.join("old.txt");
        fs::write(&source, "old").unwrap();
        let old_time =
            SystemTime::now() - Duration::from_millis(PLUGIN_TRASH_RETENTION_MS + 60_000);
        let file = fs::OpenOptions::new().write(true).open(&source).unwrap();
        file.set_times(fs::FileTimes::new().set_modified(old_time))
            .unwrap();
        drop(file);
        let now = now_millis();
        let trashed = move_to_plugin_trash(&trash, &source, now).unwrap();
        prune_plugin_trash(&trash, now);
        assert!(trashed.exists());
        assert!(!source.exists());
        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn plugin_trash_prunes_entries_by_name_prefix() {
        let root = test_dir("trash-prune");
        let trash = root.join("plugin-trash");
        fs::create_dir_all(&trash).unwrap();
        let now = now_millis();
        let old = trash.join(format!(
            "{}-0-old.txt",
            now - PLUGIN_TRASH_RETENTION_MS - 1000
        ));
        let fresh = trash.join(format!("{now}-1-fresh.txt"));
        let unparsed = trash.join("notes.txt");
        let old_dir = trash.join(format!("{}-2-dir", now - PLUGIN_TRASH_RETENTION_MS - 1000));
        fs::write(&old, "old").unwrap();
        fs::write(&fresh, "fresh").unwrap();
        fs::write(&unparsed, "keep").unwrap();
        fs::create_dir_all(old_dir.join("inner")).unwrap();
        prune_plugin_trash(&trash, now);
        assert!(!old.exists());
        assert!(!old_dir.exists());
        assert!(fresh.exists());
        assert!(unparsed.exists());
        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn plugin_trash_keeps_same_named_items() {
        let root = test_dir("trash-collide");
        let trash = root.join("plugin-trash");
        fs::create_dir_all(&trash).unwrap();
        let now = now_millis();
        for content in ["first", "second"] {
            let dir = root.join(content);
            fs::create_dir_all(&dir).unwrap();
            let source = dir.join("same.txt");
            fs::write(&source, content).unwrap();
            move_to_plugin_trash(&trash, &source, now).unwrap();
        }
        let mut contents: Vec<String> = fs::read_dir(&trash)
            .unwrap()
            .flatten()
            .map(|entry| fs::read_to_string(entry.path()).unwrap())
            .collect();
        contents.sort();
        assert_eq!(contents, vec!["first".to_string(), "second".to_string()]);
        let _ = fs::remove_dir_all(root);
    }

    #[cfg(unix)]
    #[test]
    fn save_keeps_mode_symlinks_and_hard_links() {
        use std::os::unix::fs::{MetadataExt, PermissionsExt};
        let root = test_dir("save-preserve");
        let script = root.join("run.sh");
        fs::write(&script, "old").unwrap();
        fs::set_permissions(&script, fs::Permissions::from_mode(0o755)).unwrap();
        save_file_preserving(&script, b"new").unwrap();
        assert_eq!(fs::read_to_string(&script).unwrap(), "new");
        assert_eq!(
            fs::metadata(&script).unwrap().permissions().mode() & 0o777,
            0o755
        );

        let real = root.join("real.txt");
        let link = root.join("link.txt");
        fs::write(&real, "old").unwrap();
        std::os::unix::fs::symlink("real.txt", &link).unwrap();
        save_file_preserving(&link, b"through link").unwrap();
        assert!(fs::symlink_metadata(&link)
            .unwrap()
            .file_type()
            .is_symlink());
        assert_eq!(fs::read_to_string(&real).unwrap(), "through link");

        let first = root.join("first.txt");
        let second = root.join("second.txt");
        fs::write(&first, "old").unwrap();
        fs::hard_link(&first, &second).unwrap();
        save_file_preserving(&first, b"shared").unwrap();
        assert_eq!(fs::metadata(&first).unwrap().nlink(), 2);
        assert_eq!(fs::read_to_string(&second).unwrap(), "shared");

        let fresh = root.join("fresh.txt");
        save_file_preserving(&fresh, b"created").unwrap();
        assert_eq!(fs::read_to_string(&fresh).unwrap(), "created");
        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn failed_save_leaves_no_temp_file() {
        let root = test_dir("save-fail");
        let missing = root.join("missing-dir").join("file.txt");
        assert!(save_file_preserving(&missing, b"x").is_err());
        let target = root.join("dir-target");
        fs::create_dir_all(&target).unwrap();
        assert!(save_file_preserving(&target, b"x").is_err());
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let readonly = root.join("readonly");
            fs::create_dir_all(&readonly).unwrap();
            let file = readonly.join("file.txt");
            fs::write(&file, "old").unwrap();
            fs::set_permissions(&readonly, fs::Permissions::from_mode(0o555)).unwrap();
            let result = save_file_preserving(&file, b"new");
            fs::set_permissions(&readonly, fs::Permissions::from_mode(0o755)).unwrap();
            if result.is_err() {
                assert_eq!(fs::read_to_string(&file).unwrap(), "old");
            }
            let leftovers: Vec<_> = fs::read_dir(&readonly)
                .unwrap()
                .flatten()
                .filter(|entry| entry.file_name().to_string_lossy().ends_with(".arc-tmp"))
                .collect();
            assert!(leftovers.is_empty());
        }
        let leftovers: Vec<_> = fs::read_dir(&root)
            .unwrap()
            .flatten()
            .filter(|entry| entry.file_name().to_string_lossy().ends_with(".arc-tmp"))
            .collect();
        assert!(leftovers.is_empty());
        let _ = fs::remove_dir_all(root);
    }

    #[cfg(unix)]
    #[test]
    fn copy_directory_does_not_follow_symlinked_directories() {
        let root = test_dir("trash-symlink");
        let outside = root.join("outside");
        fs::create_dir_all(&outside).unwrap();
        fs::write(outside.join("secret.txt"), "s").unwrap();
        let source = root.join("source");
        fs::create_dir_all(&source).unwrap();
        fs::write(source.join("file.txt"), "f").unwrap();
        std::os::unix::fs::symlink(&outside, source.join("link")).unwrap();
        let destination = root.join("copy");
        copy_directory(&source, &destination).unwrap();
        assert_eq!(
            fs::read_to_string(destination.join("file.txt")).unwrap(),
            "f"
        );
        let link = fs::symlink_metadata(destination.join("link")).unwrap();
        assert!(link.file_type().is_symlink());
        assert_eq!(fs::read_link(destination.join("link")).unwrap(), outside);
        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn import_names_use_copy_suffixes() {
        use std::ffi::{OsStr, OsString};
        assert_eq!(
            import_name(OsStr::new("index.html"), false, 0),
            OsString::from("index.html")
        );
        assert_eq!(
            import_name(OsStr::new("index.html"), false, 1),
            OsString::from("index copy.html")
        );
        assert_eq!(
            import_name(OsStr::new("index.html"), false, 2),
            OsString::from("index copy 2.html")
        );
        assert_eq!(
            import_name(OsStr::new("assets"), true, 1),
            OsString::from("assets copy")
        );
        assert_eq!(
            import_name(OsStr::new(".env"), false, 1),
            OsString::from(".env copy")
        );
    }

    #[test]
    fn import_destinations_stay_inside_the_workspace() {
        let workspace = Path::new("/tmp/arc-workspace");
        assert!(destination_within_workspace(
            workspace,
            Path::new("/tmp/arc-workspace/src")
        ));
        assert!(!destination_within_workspace(
            workspace,
            Path::new("/tmp/arc-workspace-evil")
        ));
    }

    #[test]
    fn import_destinations_skip_existing_names() {
        use std::ffi::OsStr;
        let root = std::env::temp_dir().join(format!(
            "arc-import-name-{}-{}",
            std::process::id(),
            now_millis()
        ));
        fs::create_dir_all(&root).unwrap();
        fs::write(root.join("app.ts"), "a").unwrap();
        fs::write(root.join("app copy.ts"), "b").unwrap();
        assert_eq!(
            unique_import_destination(&root, OsStr::new("app.ts"), false),
            root.join("app copy 2.ts")
        );
        let _ = fs::remove_dir_all(root);
    }

    #[cfg(unix)]
    #[test]
    fn import_skips_symlinks_and_special_files() {
        use std::ffi::CString;
        use std::os::unix::fs::symlink;
        let root = std::env::temp_dir().join(format!(
            "arc-import-special-{}-{}",
            std::process::id(),
            now_millis()
        ));
        let source = root.join("source");
        let destination = root.join("destination");
        fs::create_dir_all(&source).unwrap();
        fs::create_dir_all(&destination).unwrap();
        fs::write(source.join("file.txt"), "x").unwrap();
        symlink("file.txt", source.join("link.txt")).unwrap();
        let pipe = source.join("pipe");
        let pipe_path = CString::new(pipe.to_string_lossy().as_bytes()).unwrap();
        assert_eq!(unsafe { libc::mkfifo(pipe_path.as_ptr(), 0o600) }, 0);
        let result = import_workspace_path(&root, &destination, source.to_str().unwrap());
        assert_eq!(result.path.as_deref(), Some("destination/source"));
        assert!(result
            .error
            .unwrap()
            .contains("Skipped 2 unsupported item(s)"));
        assert!(destination.join("source/file.txt").exists());
        assert!(!destination.join("source/link.txt").exists());
        assert!(!destination.join("source/pipe").exists());
        let _ = fs::remove_dir_all(root);
    }
}
