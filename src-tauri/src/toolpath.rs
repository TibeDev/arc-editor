use crate::*;

pub(crate) fn find_system_executable(executable: &str) -> Option<PathBuf> {
    let extensions = executable_extensions();
    let dirs: Vec<PathBuf> = search_dirs(true)
        .into_iter()
        .filter(|directory| !crate::managed_tools::is_managed_path(directory))
        .collect();
    find_in_dirs(executable, &dirs, extensions.as_deref())
}

pub(crate) fn find_executable(executable: &str) -> Option<PathBuf> {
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
    let managed = crate::managed_tools::active_bin_dirs();
    #[cfg(windows)]
    {
        let _ = wait_for_shell;
        let mut extra = windows_path::registry_path_dirs();
        extra.extend(
            windows_path::known_install_dirs()
                .into_iter()
                .filter(|directory| directory.is_dir()),
        );
        let process = managed.into_iter().chain(process_path_dirs()).collect();
        merge_path_dirs(process, extra, true)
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
        let process = managed.into_iter().chain(process_path_dirs()).collect();
        merge_path_dirs(process, extra, false)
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
    use crate::sync::MutexExt;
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
        let mut state = lock.lock_or_recover();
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
        *lock.lock_or_recover() = Capture::Done(value);
        ready.notify_all();
    }

    pub fn get() -> Option<OsString> {
        if cfg!(test) {
            return None;
        }
        start();
        let (lock, ready) = slot();
        let state = lock.lock_or_recover();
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
        match &*lock.lock_or_recover() {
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
        let mut state = lock.lock_or_recover();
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
            crate::process::kill_tree(&mut child);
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
}
