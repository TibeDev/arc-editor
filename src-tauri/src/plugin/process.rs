use crate::*;

#[derive(Default)]
pub(crate) struct PluginProcessState(pub(crate) Mutex<HashMap<String, Arc<PluginProcess>>>);

pub(crate) struct PluginProcess {
    pub(crate) stdin: Mutex<Option<ChildStdin>>,
    pub(crate) child: Mutex<Child>,
    pub(crate) managed: Option<u64>,
}

#[derive(Serialize, Clone)]
pub(crate) struct PluginProcessOutput {
    pub(crate) id: String,
    pub(crate) stream: String,
    pub(crate) data: String,
}

#[derive(Serialize, Clone)]
pub(crate) struct PluginProcessExit {
    pub(crate) id: String,
    pub(crate) code: Option<i32>,
    pub(crate) signal: Option<String>,
}

#[derive(Serialize, Clone)]
pub(crate) struct PluginProcessErrorEvent {
    pub(crate) id: String,
    pub(crate) error: String,
}

pub(crate) static PLUGIN_PROCESS_COUNTER: AtomicU64 = AtomicU64::new(0);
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

#[tauri::command(async)]
pub(crate) fn plugin_process_is_running(names: Vec<String>) -> Result<bool, String> {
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
pub(crate) struct ProcessExecResult {
    pub(crate) stdout: String,
    pub(crate) stderr: String,
    pub(crate) code: Option<i32>,
    pub(crate) signal: Option<String>,
}

pub(crate) fn process_exit_signal(status: &std::process::ExitStatus) -> Option<String> {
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

pub(crate) fn stream_process_output(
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
pub(crate) fn plugin_process_spawn(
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
pub(crate) fn plugin_process_write(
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
pub(crate) fn plugin_process_close_stdin(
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
pub(crate) fn plugin_process_stop(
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
pub(crate) fn plugin_process_exec(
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

#[tauri::command(async)]
pub(crate) fn plugin_process_which(executable: String) -> Result<Option<String>, String> {
    Ok(find_executable(&executable).map(|path| path.to_string_lossy().into_owned()))
}
