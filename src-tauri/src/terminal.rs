use crate::*;

#[derive(Default)]
pub(crate) struct TerminalState(pub(crate) Mutex<TerminalSessions>);

#[derive(Serialize, Clone)]
pub(crate) struct TerminalExit {
    pub(crate) id: String,
    pub(crate) code: Option<u32>,
}

#[derive(Default)]
pub(crate) struct TerminalSessions {
    pub(crate) active: HashMap<String, Arc<TerminalProcess>>,
    pub(crate) starting: HashSet<String>,
    pub(crate) closed: VecDeque<String>,
}

pub(crate) struct TerminalProcess {
    pub(crate) master: Mutex<Box<dyn MasterPty + Send>>,
    pub(crate) writer: Mutex<Box<dyn Write + Send>>,
    pub(crate) child: Mutex<Box<dyn portable_pty::Child + Send + Sync>>,
    pub(crate) managed: Option<u64>,
}

#[derive(Serialize, Clone)]
pub(crate) struct TerminalOutput {
    pub(crate) id: String,
    pub(crate) data: String,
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
pub(crate) fn terminal_spawn(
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
        #[cfg(target_os = "macos")]
        command_builder.arg("-il");
        #[cfg(not(any(target_os = "windows", target_os = "macos")))]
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
        let path = tool_path();
        if !path.is_empty() {
            command_builder.env("PATH", path);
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

pub(crate) fn terminate_terminal(process: &TerminalProcess, processes: &process::ProcessManager) {
    if let Some(managed) = process.managed {
        processes.stop(managed, Duration::ZERO);
    }
    if let Ok(mut child) = process.child.lock() {
        let _ = child.kill();
        let _ = child.wait();
    }
}

pub(crate) fn read_terminal_output(
    app: tauri::AppHandle,
    id: String,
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

pub(crate) fn decode_utf8_chunk(bytes: &mut Vec<u8>) -> String {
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

pub(crate) fn emit_terminal_output(
    app: &tauri::AppHandle,
    id: &str,
    pending: &mut Vec<u8>,
) -> bool {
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
pub(crate) fn terminal_write(
    state: State<'_, TerminalState>,
    id: String,
    data: String,
) -> Result<(), String> {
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
pub(crate) fn terminal_resize(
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
pub(crate) fn terminal_close(
    state: State<'_, TerminalState>,
    processes: State<'_, process::ProcessManager>,
    id: String,
) -> Result<(), String> {
    let process = {
        let mut sessions = state.0.lock().map_err(|error| error.to_string())?;
        let known = sessions.active.contains_key(&id) || sessions.starting.contains(&id);
        if known && !sessions.closed.iter().any(|closed| closed == &id) {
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

#[cfg(test)]
mod tests {
    use super::*;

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
    #[ignore = "perf benchmark"]
    fn perf_terminal_coalescing() {
        let chunks: Vec<Vec<u8>> = (0..2048)
            .map(|index| {
                format!("{index:08} {} \r\n", "terminal-output-line ".repeat(40)).into_bytes()
            })
            .collect();
        let mut samples = crate::perf::PerfSamples::new();
        for _ in 0..9 {
            samples.time(|| {
                let mut pending = Vec::with_capacity(64 * 1024);
                let mut emitted = 0usize;
                for chunk in &chunks {
                    pending.extend_from_slice(chunk);
                    if pending.len() >= 32 * 1024 {
                        emitted += decode_utf8_chunk(&mut pending).len();
                    }
                }
                emitted += decode_utf8_chunk(&mut pending).len();
                std::hint::black_box(emitted);
            });
        }
        samples.report(
            "terminal",
            "coalesce 2048 chunks (~2 MB)",
            "src-tauri/src/terminal.rs read_terminal_output + decode_utf8_chunk",
            2,
            7,
        );
    }
}
