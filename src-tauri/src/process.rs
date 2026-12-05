use crate::sync::MutexExt;
use std::collections::HashMap;
#[cfg(target_os = "linux")]
use std::env;
use std::io::Read;
#[cfg(target_os = "linux")]
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Output, Stdio};
use std::sync::{Mutex, MutexGuard};
use std::thread;
use std::time::{Duration, Instant};

pub const STOP_GRACE: Duration = Duration::from_millis(1500);

#[derive(Default)]
pub struct ProcessManager {
    inner: Mutex<Registry>,
}

#[derive(Default)]
struct Registry {
    next_id: u64,
    shutting_down: bool,
    processes: HashMap<u64, ManagedProcess>,
}

struct ManagedProcess {
    pid: u32,
    label: String,
    #[cfg(windows)]
    job: Option<windows_job::JobHandle>,
}

pub fn prepare_command(command: &mut Command) {
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;

        command.process_group(0);
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;

        use windows_sys::Win32::System::Threading::{CREATE_NEW_PROCESS_GROUP, CREATE_NO_WINDOW};

        command.creation_flags(CREATE_NEW_PROCESS_GROUP | CREATE_NO_WINDOW);
    }
}

impl ProcessManager {
    pub fn register(&self, label: impl Into<String>, pid: u32) -> Option<u64> {
        let label = label.into();
        #[cfg(windows)]
        let job = windows_job::create(pid);
        #[cfg(windows)]
        if job.is_none() {
            log("job_unavailable", &format!("pid={pid} label={label:?}"));
        }

        let mut registry = self.registry();
        if registry.shutting_down {
            log("register_rejected", &format!("pid={pid} label={label:?}"));
            return None;
        }
        registry.next_id = registry.next_id.saturating_add(1);
        let id = registry.next_id;
        registry.processes.insert(
            id,
            ManagedProcess {
                pid,
                label: label.clone(),
                #[cfg(windows)]
                job,
            },
        );
        log("spawned", &format!("id={id} pid={pid} label={label:?}"));
        Some(id)
    }

    pub fn unregister(&self, id: u64) {
        let process = self.registry().processes.remove(&id);
        drop(process);
    }

    pub fn stop(&self, id: u64, grace: Duration) {
        let process = self.registry().processes.remove(&id);
        if let Some(process) = process {
            process.terminate(grace);
        }
    }

    pub fn shutdown(&self) {
        let processes = {
            let mut registry = self.registry();
            if registry.shutting_down {
                return;
            }
            registry.shutting_down = true;
            let processes: Vec<ManagedProcess> = registry
                .processes
                .drain()
                .map(|(_, process)| process)
                .collect();
            processes
        };
        if processes.is_empty() {
            log("shutdown", "count=0");
            return;
        }

        #[cfg(unix)]
        {
            for process in &processes {
                process.signal(libc::SIGTERM);
            }
            let deadline = Instant::now() + STOP_GRACE;
            while Instant::now() < deadline && processes.iter().any(ManagedProcess::is_alive) {
                thread::sleep(Duration::from_millis(25));
            }
            for process in &processes {
                if process.is_alive() {
                    process.signal(libc::SIGKILL);
                    log(
                        "shutdown_forced",
                        &format!("pid={} label={:?}", process.pid, process.label),
                    );
                }
            }
        }
        #[cfg(windows)]
        {
            for process in &processes {
                process.terminate(Duration::ZERO);
            }
        }

        log("shutdown", &format!("count={}", processes.len()));
    }

    fn registry(&self) -> MutexGuard<'_, Registry> {
        self.inner.lock_or_recover()
    }
}

impl Drop for ProcessManager {
    fn drop(&mut self) {
        self.shutdown();
    }
}

impl ManagedProcess {
    fn terminate(&self, grace: Duration) {
        log(
            "stopping",
            &format!("pid={} label={:?}", self.pid, self.label),
        );
        #[cfg(unix)]
        {
            self.signal(libc::SIGTERM);
            if grace.is_zero() {
                self.signal(libc::SIGKILL);
            } else {
                let deadline = Instant::now() + grace;
                while Instant::now() < deadline {
                    if !self.is_alive() {
                        break;
                    }
                    thread::sleep(Duration::from_millis(20));
                }
                if self.is_alive() {
                    self.signal(libc::SIGKILL);
                    log(
                        "forced",
                        &format!("pid={} label={:?}", self.pid, self.label),
                    );
                }
            }
        }
        #[cfg(windows)]
        {
            let _ = grace;
            if let Some(job) = &self.job {
                windows_job::terminate_job(job);
            } else if !windows_job::taskkill_tree(self.pid) {
                for descendant in windows_job::descendants(self.pid).into_iter().rev() {
                    windows_job::terminate(descendant);
                }
                windows_job::terminate(self.pid);
            }
        }
    }

    #[cfg(unix)]
    fn signal(&self, signal: i32) {
        let result = unsafe { libc::kill(-(self.pid as i32), signal) };
        if result == -1 {
            let error = std::io::Error::last_os_error();
            if error.raw_os_error() != Some(libc::ESRCH) {
                log(
                    "signal_failed",
                    &format!(
                        "pid={} label={:?} signal={signal} error={error}",
                        self.pid, self.label
                    ),
                );
            }
        }
    }

    #[cfg(unix)]
    fn is_alive(&self) -> bool {
        unsafe { libc::kill(-(self.pid as i32), 0) == 0 }
    }
}

fn log(event: &str, fields: &str) {
    eprintln!("[process] event={event} {fields}");
}

#[cfg(windows)]
mod windows_job {
    use std::ffi::c_void;
    use std::mem::size_of;
    use std::ptr;

    use windows_sys::Win32::Foundation::{CloseHandle, FILETIME, HANDLE, INVALID_HANDLE_VALUE};
    use windows_sys::Win32::System::Diagnostics::ToolHelp::{
        CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W,
        TH32CS_SNAPPROCESS,
    };
    use windows_sys::Win32::System::JobObjects::{
        AssignProcessToJobObject, CreateJobObjectW, JobObjectExtendedLimitInformation,
        SetInformationJobObject, TerminateJobObject, JOBOBJECT_EXTENDED_LIMIT_INFORMATION,
        JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
    };
    use windows_sys::Win32::System::Threading::{
        GetProcessTimes, OpenProcess, TerminateProcess, PROCESS_QUERY_LIMITED_INFORMATION,
        PROCESS_SET_QUOTA, PROCESS_TERMINATE,
    };

    const ASSIGN_PASSES: usize = 2;

    pub struct JobHandle(HANDLE);

    unsafe impl Send for JobHandle {}

    impl Drop for JobHandle {
        fn drop(&mut self) {
            unsafe {
                if !self.0.is_null() {
                    CloseHandle(self.0);
                }
            }
        }
    }

    pub fn create(pid: u32) -> Option<JobHandle> {
        unsafe {
            let job = CreateJobObjectW(ptr::null(), ptr::null());
            if job.is_null() {
                return None;
            }
            let mut info: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = std::mem::zeroed();
            info.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
            let configured = SetInformationJobObject(
                job,
                JobObjectExtendedLimitInformation,
                &info as *const _ as *const c_void,
                size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32,
            );
            if configured == 0 {
                CloseHandle(job);
                return None;
            }
            if !assign(job, pid) {
                CloseHandle(job);
                return None;
            }
            for _ in 0..ASSIGN_PASSES {
                for descendant in descendants(pid) {
                    assign(job, descendant);
                }
            }
            Some(JobHandle(job))
        }
    }

    unsafe fn assign(job: HANDLE, pid: u32) -> bool {
        let process = OpenProcess(PROCESS_SET_QUOTA | PROCESS_TERMINATE, 0, pid);
        if process.is_null() {
            return false;
        }
        let assigned = AssignProcessToJobObject(job, process);
        CloseHandle(process);
        assigned != 0
    }

    fn creation_time(pid: u32) -> Option<u64> {
        unsafe {
            let process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
            if process.is_null() {
                return None;
            }
            let mut created: FILETIME = std::mem::zeroed();
            let mut exited: FILETIME = std::mem::zeroed();
            let mut kernel: FILETIME = std::mem::zeroed();
            let mut user: FILETIME = std::mem::zeroed();
            let ok = GetProcessTimes(process, &mut created, &mut exited, &mut kernel, &mut user);
            CloseHandle(process);
            (ok != 0).then(|| {
                (u64::from(created.dwHighDateTime) << 32) | u64::from(created.dwLowDateTime)
            })
        }
    }

    fn process_parents() -> Vec<(u32, u32)> {
        let mut entries = Vec::new();
        unsafe {
            let snapshot = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
            if snapshot == INVALID_HANDLE_VALUE || snapshot.is_null() {
                return entries;
            }
            let mut entry: PROCESSENTRY32W = std::mem::zeroed();
            entry.dwSize = size_of::<PROCESSENTRY32W>() as u32;
            if Process32FirstW(snapshot, &mut entry) != 0 {
                loop {
                    entries.push((entry.th32ProcessID, entry.th32ParentProcessID));
                    if Process32NextW(snapshot, &mut entry) == 0 {
                        break;
                    }
                }
            }
            CloseHandle(snapshot);
        }
        entries
    }

    pub fn descendants(root: u32) -> Vec<u32> {
        let Some(root_created) = creation_time(root) else {
            return Vec::new();
        };
        let entries = process_parents();
        let mut found = Vec::new();
        let mut queue = vec![(root, root_created)];
        while let Some((parent, parent_created)) = queue.pop() {
            for &(pid, parent_pid) in &entries {
                if parent_pid != parent || pid == parent || pid == root || found.contains(&pid) {
                    continue;
                }
                let Some(created) = creation_time(pid) else {
                    continue;
                };
                if created < parent_created {
                    continue;
                }
                found.push(pid);
                queue.push((pid, created));
            }
        }
        found
    }

    pub fn terminate(pid: u32) {
        unsafe {
            let process = OpenProcess(PROCESS_TERMINATE, 0, pid);
            if process.is_null() {
                super::log(
                    "terminate_failed",
                    &format!("pid={pid} error={}", std::io::Error::last_os_error()),
                );
                return;
            }
            if TerminateProcess(process, 1) == 0 {
                super::log(
                    "terminate_failed",
                    &format!("pid={pid} error={}", std::io::Error::last_os_error()),
                );
            }
            CloseHandle(process);
        }
    }

    pub fn taskkill_tree(pid: u32) -> bool {
        let program = std::env::var_os("SystemRoot")
            .map(|root| {
                std::path::PathBuf::from(root)
                    .join("System32")
                    .join("taskkill.exe")
            })
            .unwrap_or_else(|| std::path::PathBuf::from("taskkill.exe"));
        let mut command = std::process::Command::new(program);
        super::prepare_command(&mut command);
        command
            .args(["/T", "/F", "/PID", &pid.to_string()])
            .stdin(std::process::Stdio::null())
            .stdout(std::process::Stdio::null())
            .stderr(std::process::Stdio::null())
            .status()
            .is_ok_and(|status| status.success())
    }

    pub fn terminate_job(job: &JobHandle) {
        unsafe {
            if TerminateJobObject(job.0, 1) == 0 {
                super::log(
                    "terminate_job_failed",
                    &format!("error={}", std::io::Error::last_os_error()),
                );
            }
        }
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
pub(crate) fn appimage_env() -> Vec<(std::ffi::OsString, Option<std::ffi::OsString>)> {
    match env::var_os("APPDIR") {
        Some(appdir) => appimage_env_edits(Path::new(&appdir), env::vars_os()),
        None => Vec::new(),
    }
}

pub(crate) fn apply_host_env(command: &mut Command) {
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
    prepare_command(&mut command);
    apply_host_env(&mut command);
    command
}

pub(crate) fn external_command(program: &str) -> Command {
    let mut command = base_command(program);
    let path = crate::toolpath::tool_path();
    if !path.is_empty() {
        command.env("PATH", path);
    }
    command
}

/// Why [`run_with_deadline`] returned no output.
pub(crate) enum RunError {
    Io(std::io::Error),
    TimedOut,
}

/// Runs `command` with stdin closed and reads stdout and stderr while it runs, so
/// a chatty child cannot fill a pipe and stall. Kills the process tree when
/// `timeout` passes.
pub(crate) fn run_with_deadline(
    mut command: Command,
    timeout: Duration,
) -> Result<Output, RunError> {
    command
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    let mut child = command.spawn().map_err(RunError::Io)?;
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
                kill_tree(&mut child);
                let _ = child.wait();
                return Err(RunError::TimedOut);
            }
            Ok(None) => thread::sleep(Duration::from_millis(25)),
            Err(error) => {
                kill_tree(&mut child);
                let _ = child.wait();
                return Err(RunError::Io(error));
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

pub(crate) fn run_with_timeout(command: Command, timeout: Duration) -> Result<Output, String> {
    let program = command.get_program().to_string_lossy().into_owned();
    run_with_deadline(command, timeout).map_err(|error| match error {
        RunError::Io(error) => format!("Could not run {program}: {error}"),
        RunError::TimedOut => {
            let minutes = timeout.as_secs() / 60;
            if minutes > 0 {
                format!("{program} did not finish within {minutes} minutes.")
            } else {
                format!(
                    "{program} did not finish within {} seconds.",
                    timeout.as_secs()
                )
            }
        }
    })
}

/// Kills the child and, on Unix, its process group (see [`prepare_command`]).
pub(crate) fn kill_tree(child: &mut Child) {
    #[cfg(unix)]
    unsafe {
        libc::kill(-(child.id() as i32), libc::SIGKILL);
    }
    let _ = child.kill();
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;
    use std::process::Stdio;

    #[test]
    fn stops_the_whole_process_group() {
        let mut command = Command::new("sh");
        command
            .arg("-c")
            .arg("sleep 30 & wait")
            .stdout(Stdio::null())
            .stderr(Stdio::null());
        prepare_command(&mut command);
        let mut child = command.spawn().expect("spawn shell");
        let manager = ProcessManager::default();
        let id = manager
            .register("test:process-group", child.id())
            .expect("register process");
        let started = Instant::now();
        manager.stop(id, Duration::from_millis(500));
        child.wait().expect("wait for shell");
        assert!(started.elapsed() < Duration::from_secs(3));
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
    fn run_with_timeout_stops_slow_commands() {
        if crate::toolpath::find_executable("sleep").is_none() {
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
}
