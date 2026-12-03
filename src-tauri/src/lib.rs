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
    let extensions = executable_extensions();
    let candidate = Path::new(executable);
    if candidate.components().count() > 1 {
        return resolve_with_extensions(candidate, extensions.as_deref());
    }
    find_in_dirs(executable, &executable_search_dirs(), extensions.as_deref())
}

pub(crate) fn resolve_executable_path(candidate: &Path) -> Option<PathBuf> {
    resolve_with_extensions(candidate, executable_extensions().as_deref())
}

#[cfg(windows)]
fn executable_extensions() -> Option<Vec<String>> {
    let raw = env::var_os("PATHEXT")
        .map(|value| value.to_string_lossy().into_owned())
        .unwrap_or_default();
    Some(parse_pathext(&raw))
}

#[cfg(not(windows))]
fn executable_extensions() -> Option<Vec<String>> {
    None
}

#[cfg_attr(not(windows), allow(dead_code))]
fn parse_pathext(raw: &str) -> Vec<String> {
    let extensions: Vec<String> = raw
        .split(';')
        .map(str::trim)
        .filter(|value| value.len() > 1 && value.starts_with('.'))
        .map(str::to_string)
        .collect();
    if extensions.is_empty() {
        [".COM", ".EXE", ".BAT", ".CMD"]
            .into_iter()
            .map(str::to_string)
            .collect()
    } else {
        extensions
    }
}

fn has_known_extension(path: &Path, extensions: &[String]) -> bool {
    let Some(extension) = path.extension() else {
        return false;
    };
    let extension = extension.to_string_lossy();
    extensions
        .iter()
        .any(|known| known[1..].eq_ignore_ascii_case(&extension))
}

// Windows can return a .cmd or .bat shim here. Rust std refuses batch-file arguments it
// cannot escape safely, so arguments passed to these programs must stay simple; pass
// anything richer through a config file or an environment variable.
fn resolve_with_extensions(base: &Path, extensions: Option<&[String]>) -> Option<PathBuf> {
    match extensions {
        Some(extensions) if !has_known_extension(base, extensions) => {
            extensions.iter().find_map(|extension| {
                let mut name = base.as_os_str().to_os_string();
                name.push(extension);
                let full = PathBuf::from(name);
                full.is_file().then_some(full)
            })
        }
        _ => base.is_file().then(|| base.to_path_buf()),
    }
}

fn find_in_dirs(executable: &str, dirs: &[PathBuf], exts: Option<&[String]>) -> Option<PathBuf> {
    dirs.iter()
        .find_map(|directory| resolve_with_extensions(&directory.join(executable), exts))
}

fn dedupe_dirs(dirs: Vec<PathBuf>, case_insensitive: bool) -> Vec<PathBuf> {
    let mut seen = HashSet::new();
    dirs.into_iter()
        .filter(|directory| {
            let raw = directory.to_string_lossy();
            let trimmed = raw.trim_end_matches(['/', '\\']);
            let key = if trimmed.is_empty() {
                raw.as_ref()
            } else {
                trimmed
            };
            let key = if case_insensitive {
                key.to_lowercase()
            } else {
                key.to_string()
            };
            seen.insert(key)
        })
        .collect()
}

fn merge_path_dirs(
    process: Vec<PathBuf>,
    extra: Vec<PathBuf>,
    case_insensitive: bool,
) -> Vec<PathBuf> {
    let dirs = process
        .into_iter()
        .chain(extra)
        .filter(|directory| !directory.as_os_str().is_empty())
        .collect();
    dedupe_dirs(dirs, case_insensitive)
}

fn process_path_dirs() -> Vec<PathBuf> {
    let dirs: Vec<PathBuf> = env::var_os("PATH")
        .map(|path| env::split_paths(&path).collect())
        .unwrap_or_default();
    #[cfg(target_os = "linux")]
    if let Some(appdir) = env::var_os("APPDIR").filter(|value| !value.is_empty()) {
        let appdir = PathBuf::from(appdir);
        return dirs
            .into_iter()
            .filter(|directory| !directory.starts_with(&appdir))
            .collect();
    }
    dirs
}

fn executable_search_dirs() -> Vec<PathBuf> {
    search_dirs(true)
}

fn search_dirs(wait_for_shell: bool) -> Vec<PathBuf> {
    #[cfg(windows)]
    {
        let _ = wait_for_shell;
        let mut extra = windows_path::registry_path_dirs();
        extra.extend(
            windows_path::known_install_dirs()
                .into_iter()
                .filter(|directory| directory.is_dir()),
        );
        merge_path_dirs(process_path_dirs(), extra, true)
    }
    #[cfg(not(windows))]
    {
        let shell = if wait_for_shell {
            shell_path::get()
        } else {
            shell_path::peek()
        };
        let mut extra: Vec<PathBuf> = shell
            .map(|path| env::split_paths(&path).collect())
            .unwrap_or_default();
        extra.extend(
            unix_known_install_dirs()
                .into_iter()
                .filter(|directory| directory.is_dir()),
        );
        merge_path_dirs(process_path_dirs(), extra, false)
    }
}

pub(crate) fn tool_path() -> std::ffi::OsString {
    let dirs: Vec<PathBuf> = search_dirs(false)
        .into_iter()
        .filter(|directory| env::join_paths([directory]).is_ok())
        .collect();
    env::join_paths(dirs).unwrap_or_default()
}

pub(crate) fn refresh_tool_path() {
    #[cfg(not(windows))]
    shell_path::refresh();
}

pub(crate) fn start_tool_path_capture() {
    #[cfg(not(windows))]
    shell_path::start();
}

pub(crate) fn executable_finder() -> impl Fn(&str) -> Option<PathBuf> {
    let extensions = executable_extensions();
    let dirs = executable_search_dirs();
    move |executable| {
        let candidate = Path::new(executable);
        if candidate.components().count() > 1 {
            return resolve_with_extensions(candidate, extensions.as_deref());
        }
        find_in_dirs(executable, &dirs, extensions.as_deref())
    }
}

#[cfg(not(windows))]
fn unix_known_install_dirs() -> Vec<PathBuf> {
    let mut dirs = Vec::new();
    if let Some(home) = env::var_os("HOME").filter(|value| !value.is_empty()) {
        let home = PathBuf::from(home);
        for tail in [
            ".local/bin",
            ".bun/bin",
            ".opencode/bin",
            ".npm-global/bin",
            ".cargo/bin",
            ".volta/bin",
            ".local/share/mise/shims",
            ".local/share/pnpm",
            "Library/pnpm",
        ] {
            dirs.push(home.join(tail));
        }
    }
    dirs.push(PathBuf::from("/opt/homebrew/bin"));
    dirs.push(PathBuf::from("/usr/local/bin"));
    dirs
}

const PATH_BEGIN_MARKER: &str = "__ARC_PATH_BEGIN__";
const PATH_END_MARKER: &str = "__ARC_PATH_END__";

#[cfg_attr(windows, allow(dead_code))]
fn parse_marked_path(output: &str) -> Option<std::ffi::OsString> {
    let start = output.find(PATH_BEGIN_MARKER)? + PATH_BEGIN_MARKER.len();
    let rest = &output[start..];
    let value = rest[..rest.find(PATH_END_MARKER)?].trim();
    (!value.is_empty()).then(|| std::ffi::OsString::from(value))
}

#[cfg_attr(windows, allow(dead_code))]
fn shell_path_script(shell: &Path) -> String {
    let fish = shell
        .file_name()
        .is_some_and(|name| name.to_string_lossy() == "fish");
    let value = if fish {
        "(string join : $PATH)"
    } else {
        "\"$PATH\""
    };
    format!("printf '{PATH_BEGIN_MARKER}%s{PATH_END_MARKER}' {value}")
}

#[cfg(not(windows))]
mod shell_path {
    use super::{apply_host_env, parse_marked_path, shell_path_script};
    use std::env;
    use std::ffi::OsString;
    use std::io::Read;
    use std::os::unix::process::CommandExt;
    use std::path::{Path, PathBuf};
    use std::process::Stdio;
    use std::sync::mpsc::channel;
    use std::sync::{Condvar, Mutex, OnceLock};
    use std::thread;
    use std::time::{Duration, Instant};

    const CAPTURE_TIMEOUT: Duration = Duration::from_secs(5);

    enum Capture {
        Idle,
        Running,
        Done(Option<OsString>),
    }

    fn slot() -> &'static (Mutex<Capture>, Condvar) {
        static SLOT: OnceLock<(Mutex<Capture>, Condvar)> = OnceLock::new();
        SLOT.get_or_init(|| (Mutex::new(Capture::Idle), Condvar::new()))
    }

    pub fn start() {
        let (lock, _) = slot();
        let mut state = lock.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        if !matches!(*state, Capture::Idle) {
            return;
        }
        *state = Capture::Running;
        drop(state);
        let spawned = thread::Builder::new()
            .name("arc-shell-path".to_string())
            .spawn(|| finish(capture()));
        if spawned.is_err() {
            finish(None);
        }
    }

    fn finish(value: Option<OsString>) {
        let (lock, ready) = slot();
        *lock.lock().unwrap_or_else(|poisoned| poisoned.into_inner()) = Capture::Done(value);
        ready.notify_all();
    }

    pub fn get() -> Option<OsString> {
        if cfg!(test) {
            return None;
        }
        start();
        let (lock, ready) = slot();
        let state = lock.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        let (state, _) = ready
            .wait_timeout_while(state, CAPTURE_TIMEOUT * 2, |state| {
                matches!(*state, Capture::Running)
            })
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        match &*state {
            Capture::Done(value) => value.clone(),
            _ => None,
        }
    }

    pub fn peek() -> Option<OsString> {
        let (lock, _) = slot();
        match &*lock.lock().unwrap_or_else(|poisoned| poisoned.into_inner()) {
            Capture::Done(value) => value.clone(),
            _ => None,
        }
    }

    pub fn refresh() {
        if cfg!(test) {
            return;
        }
        let value = capture();
        let (lock, ready) = slot();
        let mut state = lock.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        if value.is_some() || !matches!(*state, Capture::Done(Some(_))) {
            *state = Capture::Done(value);
        }
        ready.notify_all();
    }

    fn capture() -> Option<OsString> {
        let shell = env::var_os("SHELL")
            .filter(|value| !value.is_empty())
            .map(PathBuf::from)
            .unwrap_or_else(|| PathBuf::from("/bin/sh"));
        let script = shell_path_script(&shell);
        let started = Instant::now();
        let value = ["-ilc", "-lc"]
            .into_iter()
            .find_map(|flags| run(&shell, flags, &script));
        eprintln!(
            "[agent] event=timing step=shell_path ok={} ms={}",
            value.is_some(),
            started.elapsed().as_millis()
        );
        value
    }

    fn run(shell: &Path, flags: &str, script: &str) -> Option<OsString> {
        let mut command = std::process::Command::new(shell);
        apply_host_env(&mut command);
        unsafe {
            command.pre_exec(|| {
                libc::setsid();
                Ok(())
            });
        }
        command
            .arg(flags)
            .arg(script)
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::null());
        let mut child = command.spawn().ok()?;
        let mut stdout = child.stdout.take()?;
        let (sender, receiver) = channel();
        thread::spawn(move || {
            let mut output = Vec::new();
            let mut chunk = [0u8; 4096];
            loop {
                match stdout.read(&mut chunk) {
                    Ok(0) | Err(_) => break,
                    Ok(read) => {
                        output.extend_from_slice(&chunk[..read]);
                        if let Some(value) = parse_marked_path(&String::from_utf8_lossy(&output)) {
                            let _ = sender.send(Some(value));
                            return;
                        }
                    }
                }
            }
            let _ = sender.send(None);
        });
        let value = receiver.recv_timeout(CAPTURE_TIMEOUT).ok().flatten();
        if !matches!(child.try_wait(), Ok(Some(_))) {
            unsafe {
                libc::kill(-(child.id() as i32), libc::SIGKILL);
            }
            let _ = child.kill();
        }
        thread::spawn(move || {
            let _ = child.wait();
        });
        value
    }
}

#[cfg(windows)]
mod windows_path {
    use std::env;
    use std::ffi::OsString;
    use std::os::windows::ffi::OsStringExt;
    use std::path::PathBuf;
    use std::ptr;

    use windows_sys::Win32::Foundation::ERROR_SUCCESS;
    use windows_sys::Win32::System::Environment::ExpandEnvironmentStringsW;
    use windows_sys::Win32::System::Registry::{
        RegGetValueW, HKEY, HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE, RRF_NOEXPAND,
        RRF_RT_REG_EXPAND_SZ, RRF_RT_REG_SZ,
    };

    fn wide(value: &str) -> Vec<u16> {
        value.encode_utf16().chain(Some(0)).collect()
    }

    fn trim_nul(mut value: Vec<u16>) -> Vec<u16> {
        while value.last() == Some(&0) {
            value.pop();
        }
        value
    }

    fn read_string(root: HKEY, subkey: &str, value: &str) -> Option<Vec<u16>> {
        let subkey = wide(subkey);
        let value = wide(value);
        let flags = RRF_RT_REG_SZ | RRF_RT_REG_EXPAND_SZ | RRF_NOEXPAND;
        unsafe {
            let mut size = 0u32;
            let status = RegGetValueW(
                root,
                subkey.as_ptr(),
                value.as_ptr(),
                flags,
                ptr::null_mut(),
                ptr::null_mut(),
                &mut size,
            );
            if status != ERROR_SUCCESS || size == 0 {
                return None;
            }
            let mut buffer = vec![0u16; (size as usize).div_ceil(2)];
            let mut size = (buffer.len() * 2) as u32;
            let status = RegGetValueW(
                root,
                subkey.as_ptr(),
                value.as_ptr(),
                flags,
                ptr::null_mut(),
                buffer.as_mut_ptr().cast(),
                &mut size,
            );
            if status != ERROR_SUCCESS {
                return None;
            }
            buffer.truncate(size as usize / 2);
            Some(trim_nul(buffer))
        }
    }

    fn expand(raw: &[u16]) -> OsString {
        let mut input = raw.to_vec();
        input.push(0);
        unsafe {
            let needed = ExpandEnvironmentStringsW(input.as_ptr(), ptr::null_mut(), 0);
            if needed == 0 {
                return OsString::from_wide(raw);
            }
            let mut output = vec![0u16; needed as usize];
            let written = ExpandEnvironmentStringsW(input.as_ptr(), output.as_mut_ptr(), needed);
            if written == 0 || written > needed {
                return OsString::from_wide(raw);
            }
            output.truncate(written as usize);
            OsString::from_wide(&trim_nul(output))
        }
    }

    pub fn registry_path_dirs() -> Vec<PathBuf> {
        [
            (HKEY_CURRENT_USER, "Environment"),
            (
                HKEY_LOCAL_MACHINE,
                r"SYSTEM\CurrentControlSet\Control\Session Manager\Environment",
            ),
        ]
        .into_iter()
        .filter_map(|(root, subkey)| read_string(root, subkey, "Path"))
        .flat_map(|raw| env::split_paths(&expand(&raw)).collect::<Vec<_>>())
        .filter(|directory| !directory.as_os_str().is_empty())
        .collect()
    }

    pub fn known_install_dirs() -> Vec<PathBuf> {
        let from = |key: &str, tail: &[&str]| {
            env::var_os(key)
                .filter(|value| !value.is_empty())
                .map(|value| {
                    tail.iter()
                        .fold(PathBuf::from(value), |path, part| path.join(part))
                })
        };
        [
            from("APPDATA", &["npm"]),
            from("LOCALAPPDATA", &["pnpm"]),
            from("USERPROFILE", &[".local", "bin"]),
            from("USERPROFILE", &[".bun", "bin"]),
            from("USERPROFILE", &[".opencode", "bin"]),
            from("USERPROFILE", &["scoop", "shims"]),
            from("LOCALAPPDATA", &["Microsoft", "WinGet", "Links"]),
        ]
        .into_iter()
        .flatten()
        .collect()
    }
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

fn apply_host_env(command: &mut Command) {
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
    #[cfg(not(target_os = "linux"))]
    let _ = command;
}

fn base_command(program: &str) -> Command {
    let mut command = Command::new(program);
    process::prepare_command(&mut command);
    apply_host_env(&mut command);
    command
}

fn external_command(program: &str) -> Command {
    let mut command = base_command(program);
    let path = tool_path();
    if !path.is_empty() {
        command.env("PATH", path);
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
    let path =
        dunce::canonicalize(path).map_err(|error| format!("Could not access project: {error}"))?;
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
            agent::manager::agent_provider_detect,
            agent::manager::agent_provider_install_command,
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
            agent::manager::agent_model_cache,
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
            start_tool_path_capture();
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

    fn windows_extensions() -> Vec<String> {
        parse_pathext(".com;.exe;.bat;.cmd")
    }

    #[test]
    fn npm_shim_directory_resolves_cmd_on_windows_and_bare_name_on_unix() {
        let dir = test_support::test_dir("npm-shims");
        for name in ["opencode", "opencode.cmd", "opencode.ps1"] {
            fs::write(dir.join(name), "").unwrap();
        }
        let dirs = vec![dir.clone()];
        let extensions = windows_extensions();
        assert_eq!(
            find_in_dirs("opencode", &dirs, Some(&extensions)),
            Some(dir.join("opencode.cmd"))
        );
        assert_eq!(
            find_in_dirs("opencode", &dirs, None),
            Some(dir.join("opencode"))
        );
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn pathext_order_decides_between_exe_and_cmd() {
        let dir = test_support::test_dir("pathext-order");
        fs::write(dir.join("codex.cmd"), "").unwrap();
        fs::write(dir.join("codex.exe"), "").unwrap();
        let dirs = vec![dir.clone()];
        assert_eq!(
            find_in_dirs("codex", &dirs, Some(&windows_extensions())),
            Some(dir.join("codex.exe"))
        );
        let cmd_first = parse_pathext(".cmd;.exe");
        assert_eq!(
            find_in_dirs("codex", &dirs, Some(&cmd_first)),
            Some(dir.join("codex.cmd"))
        );
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn explicit_extension_is_checked_as_is() {
        let dir = test_support::test_dir("explicit-extension");
        fs::write(dir.join("node.exe"), "").unwrap();
        let dirs = vec![dir.clone()];
        let extensions = windows_extensions();
        assert_eq!(
            find_in_dirs("node.exe", &dirs, Some(&extensions)),
            Some(dir.join("node.exe"))
        );
        assert!(has_known_extension(Path::new("tool.cmd"), &extensions));
        assert!(!has_known_extension(Path::new("python3.12"), &extensions));
        assert_eq!(find_in_dirs("node.bat", &dirs, Some(&extensions)), None);
        assert_eq!(
            resolve_with_extensions(&dir.join("node"), Some(&extensions)),
            Some(dir.join("node.exe"))
        );
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn missing_pathext_falls_back_to_defaults() {
        assert_eq!(parse_pathext(""), parse_pathext(".COM;.EXE;.BAT;.CMD"));
        assert_eq!(parse_pathext("").len(), 4);
        assert_eq!(parse_pathext(";;.EXE;bad;"), vec![".EXE".to_string()]);
    }

    #[test]
    fn duplicate_directories_are_visited_once() {
        let dirs = vec![
            PathBuf::from(r"C:\Users\me\AppData\Roaming\npm"),
            PathBuf::from(r"c:\users\me\appdata\roaming\npm\"),
            PathBuf::from("/usr/bin"),
            PathBuf::from("/usr/bin/"),
            PathBuf::from("/usr/local/bin"),
        ];
        assert_eq!(
            dedupe_dirs(dirs.clone(), true),
            vec![
                PathBuf::from(r"C:\Users\me\AppData\Roaming\npm"),
                PathBuf::from("/usr/bin"),
                PathBuf::from("/usr/local/bin"),
            ]
        );
        assert_eq!(dedupe_dirs(dirs, false).len(), 4);
    }

    #[test]
    fn merged_path_keeps_process_dirs_first_and_drops_duplicates() {
        let process = vec![
            PathBuf::from("/usr/bin"),
            PathBuf::new(),
            PathBuf::from("/home/me/.local/bin"),
        ];
        let extra = vec![
            PathBuf::from("/opt/homebrew/bin"),
            PathBuf::from("/usr/bin/"),
            PathBuf::from("/home/me/.local/bin"),
        ];
        assert_eq!(
            merge_path_dirs(process, extra, false),
            vec![
                PathBuf::from("/usr/bin"),
                PathBuf::from("/home/me/.local/bin"),
                PathBuf::from("/opt/homebrew/bin"),
            ]
        );
        let windows = merge_path_dirs(
            vec![PathBuf::from(r"C:\Windows\System32")],
            vec![
                PathBuf::from(r"c:\windows\system32"),
                PathBuf::from(r"C:\Users\me\AppData\Roaming\npm"),
            ],
            true,
        );
        assert_eq!(windows.len(), 2);
        assert_eq!(windows[0], PathBuf::from(r"C:\Windows\System32"));
    }

    #[test]
    fn marked_path_ignores_shell_noise() {
        let output = "Welcome back!\nnvm: using node 22\n__ARC_PATH_BEGIN__/home/me/.nvm/bin:/usr/bin__ARC_PATH_END__\nbye";
        assert_eq!(
            parse_marked_path(output),
            Some(std::ffi::OsString::from("/home/me/.nvm/bin:/usr/bin"))
        );
        assert_eq!(
            parse_marked_path("__ARC_PATH_BEGIN____ARC_PATH_END__"),
            None
        );
        assert_eq!(parse_marked_path("__ARC_PATH_BEGIN__/usr/bin"), None);
        assert_eq!(parse_marked_path("no markers"), None);
    }

    #[test]
    fn shell_path_script_uses_fish_list_syntax() {
        let fish = shell_path_script(Path::new("/usr/bin/fish"));
        assert!(fish.contains("(string join : $PATH)"));
        assert!(fish.starts_with("printf '__ARC_PATH_BEGIN__%s__ARC_PATH_END__'"));
        let zsh = shell_path_script(Path::new("/bin/zsh"));
        assert!(zsh.ends_with("\"$PATH\""));
        let fish_output = "__ARC_PATH_BEGIN__/opt/homebrew/bin:/usr/bin__ARC_PATH_END__";
        assert_eq!(
            parse_marked_path(fish_output),
            Some(std::ffi::OsString::from("/opt/homebrew/bin:/usr/bin"))
        );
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
}
