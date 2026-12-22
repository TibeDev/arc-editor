use std::collections::{HashMap, HashSet};
use std::io::{Read, Write};
use std::path::Path;
use std::process::{ChildStdin, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::mpsc::{sync_channel, SyncSender};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

use serde_json::{json, Value};
use tauri::AppHandle;

use crate::process::{external_command, ProcessManager, STOP_GRACE};
use crate::sync::MutexExt;

use super::session::{
    emit_breakpoints, emit_paused, emit_resumed, emit_state, remove_active_session, stop_managed,
    unregister_managed, DebugProtocol, OutputBatcher,
};
use super::{
    BreakpointVerification, DebugResponse, DebugStartRequest, Scope, SourceBreakpoints, StackFrame,
    Variable,
};

pub(crate) fn encode_dap_message(value: &Value) -> Vec<u8> {
    let body = serde_json::to_vec(value).unwrap_or_else(|_| b"{}".to_vec());
    let mut frame = format!("Content-Length: {}\r\n\r\n", body.len()).into_bytes();
    frame.extend_from_slice(&body);
    frame
}

pub(crate) fn parse_dap_frame(buffer: &mut Vec<u8>) -> Result<Option<Value>, String> {
    let Some(header_end) = buffer.windows(4).position(|window| window == b"\r\n\r\n") else {
        return Ok(None);
    };
    let header = String::from_utf8_lossy(&buffer[..header_end]).into_owned();
    let mut length: Option<usize> = None;
    for line in header.split("\r\n") {
        let Some((name, value)) = line.split_once(':') else {
            continue;
        };
        if name.trim().eq_ignore_ascii_case("content-length") {
            length = Some(
                value
                    .trim()
                    .parse::<usize>()
                    .map_err(|error| format!("Invalid Content-Length header: {error}"))?,
            );
        }
    }
    let Some(length) = length else {
        return Err("DAP frame is missing Content-Length.".to_string());
    };
    let body_start = header_end + 4;
    let frame_end = body_start.saturating_add(length);
    if buffer.len() < frame_end {
        return Ok(None);
    }
    let body = buffer[body_start..frame_end].to_vec();
    buffer.drain(..frame_end);
    serde_json::from_slice::<Value>(&body)
        .map(Some)
        .map_err(|error| format!("Invalid DAP JSON body: {error}"))
}

enum PendingReply {
    Sync(SyncSender<Result<Value, String>>),
    StackTrace {
        reason: String,
        description: Option<String>,
    },
    Breakpoints {
        source: String,
        lines: Vec<u32>,
    },
    Launch,
    Ignore,
}

struct PendingEntry {
    reply: PendingReply,
}

struct DapSessionState {
    adapter_id: String,
    initial_breakpoints: Vec<SourceBreakpoints>,
    initialized: bool,
    launch_completed: bool,
    breakpoints_sent: bool,
    configuration_done_sent: bool,
    thread_id: Option<u64>,
    frames: HashSet<u64>,
}

struct DapShared {
    id: String,
    app: AppHandle,
    managed: Option<u64>,
    stdin: Mutex<Option<ChildStdin>>,
    next_seq: AtomicU64,
    pending: Mutex<HashMap<u64, PendingEntry>>,
    state: Mutex<DapSessionState>,
    output: Arc<OutputBatcher>,
    stopped: AtomicBool,
    disconnect_sent: AtomicBool,
}

impl DapShared {
    fn write_message(&self, message: &Value) -> Result<(), String> {
        let frame = encode_dap_message(message);
        let mut stdin = self.stdin.lock_or_recover();
        let Some(stdin) = stdin.as_mut() else {
            return Err("Debug adapter stdin is closed.".to_string());
        };
        stdin
            .write_all(&frame)
            .map_err(|error| format!("Could not write to debug adapter: {error}"))
    }

    fn write_request(
        &self,
        command: &str,
        arguments: Value,
        reply: PendingReply,
    ) -> Result<u64, String> {
        let sequence = self.next_seq.fetch_add(1, Ordering::Relaxed) + 1;
        self.pending
            .lock_or_recover()
            .insert(sequence, PendingEntry { reply });
        let message = json!({
            "seq": sequence,
            "type": "request",
            "command": command,
            "arguments": arguments,
        });
        if let Err(error) = self.write_message(&message) {
            self.pending.lock_or_recover().remove(&sequence);
            return Err(error);
        }
        Ok(sequence)
    }

    fn request_sync(
        &self,
        command: &str,
        arguments: Value,
        timeout: Duration,
    ) -> Result<Value, String> {
        let (sender, receiver) = sync_channel(1);
        let sequence = self.write_request(command, arguments, PendingReply::Sync(sender))?;
        match receiver.recv_timeout(timeout) {
            Ok(result) => result,
            Err(_) => {
                self.pending.lock_or_recover().remove(&sequence);
                Err(format!("Debug adapter did not answer {command}."))
            }
        }
    }

    fn fail_pending(&self, message: &str) {
        let pending: Vec<PendingEntry> = {
            let mut pending = self.pending.lock_or_recover();
            pending.drain().map(|(_, entry)| entry).collect()
        };
        for entry in pending {
            if let PendingReply::Sync(sender) = entry.reply {
                let _ = sender.send(Err(message.to_string()));
            }
        }
    }

    fn ensure_breakpoints_sent(self: &Arc<Self>) {
        let initial = {
            let mut state = self.state.lock_or_recover();
            if state.breakpoints_sent {
                return;
            }
            state.breakpoints_sent = true;
            state.initial_breakpoints.clone()
        };
        for entry in initial {
            let mut lines: Vec<u32> = entry.lines.into_iter().filter(|line| *line > 0).collect();
            lines.sort_unstable();
            lines.dedup();
            if lines.is_empty() {
                continue;
            }
            let breakpoints: Vec<Value> =
                lines.iter().map(|line| json!({ "line": line })).collect();
            let _ = self.write_request(
                "setBreakpoints",
                json!({
                    "source": { "path": entry.source },
                    "breakpoints": breakpoints,
                    "sourceModified": false,
                }),
                PendingReply::Breakpoints {
                    source: entry.source,
                    lines,
                },
            );
        }
        let _ = self.write_request(
            "setExceptionBreakpoints",
            json!({ "filters": [] }),
            PendingReply::Ignore,
        );
    }

    fn maybe_configuration_done(self: &Arc<Self>) {
        let should_send = {
            let mut state = self.state.lock_or_recover();
            if state.launch_completed && state.breakpoints_sent && !state.configuration_done_sent {
                state.configuration_done_sent = true;
                true
            } else {
                false
            }
        };
        if should_send {
            let _ = self.write_request("configurationDone", json!({}), PendingReply::Ignore);
        }
    }

    fn handle_initialized(self: &Arc<Self>) {
        {
            let mut state = self.state.lock_or_recover();
            state.initialized = true;
        }
        self.ensure_breakpoints_sent();
        self.maybe_configuration_done();
    }

    fn handle_response(self: &Arc<Self>, message: &Value) {
        let success = message
            .get("success")
            .and_then(Value::as_bool)
            .unwrap_or(false);
        let command = message
            .get("command")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_string();
        let request_seq = message.get("request_seq").and_then(Value::as_u64);
        let body = message.get("body").cloned().unwrap_or(Value::Null);
        let error_message = message
            .get("message")
            .and_then(Value::as_str)
            .map(str::to_string);
        let entry = request_seq.and_then(|seq| self.pending.lock_or_recover().remove(&seq));
        let Some(entry) = entry else { return };
        match entry.reply {
            PendingReply::Sync(sender) => {
                let result = if success {
                    Ok(body)
                } else {
                    Err(error_message.unwrap_or_else(|| format!("{command} failed.")))
                };
                let _ = sender.send(result);
            }
            PendingReply::Launch => {
                if success {
                    {
                        let mut state = self.state.lock_or_recover();
                        state.launch_completed = true;
                    }
                    self.ensure_breakpoints_sent();
                    self.maybe_configuration_done();
                } else {
                    self.output.send(
                        "stderr",
                        format!(
                            "Debug adapter launch failed: {}\n",
                            error_message.unwrap_or_else(|| command.clone())
                        ),
                    );
                    finish_natural_shared(self, None);
                }
            }
            PendingReply::StackTrace {
                reason,
                description,
            } => {
                if success {
                    let frame_values = body
                        .get("stackFrames")
                        .and_then(Value::as_array)
                        .cloned()
                        .unwrap_or_default();
                    let mut frames = Vec::with_capacity(frame_values.len());
                    let mut ids = HashSet::new();
                    for frame in frame_values {
                        let Some(id) = frame.get("id").and_then(Value::as_u64) else {
                            continue;
                        };
                        let name = frame
                            .get("name")
                            .and_then(Value::as_str)
                            .unwrap_or("(anonymous)")
                            .to_string();
                        let source = frame
                            .get("source")
                            .and_then(|source| source.get("path").or_else(|| source.get("name")))
                            .and_then(Value::as_str)
                            .map(str::to_string);
                        let line = frame.get("line").and_then(Value::as_u64).unwrap_or(1) as u32;
                        let column =
                            frame.get("column").and_then(Value::as_u64).unwrap_or(1) as u32;
                        ids.insert(id);
                        frames.push(StackFrame {
                            id,
                            name,
                            source,
                            line,
                            column,
                        });
                    }
                    {
                        let mut state = self.state.lock_or_recover();
                        state.frames = ids;
                    }
                    emit_paused(&self.app, &self.id, &reason, description, frames);
                } else {
                    self.output.send(
                        "console",
                        format!(
                            "Could not read the call stack: {}\n",
                            error_message.unwrap_or_else(|| command.clone())
                        ),
                    );
                }
            }
            PendingReply::Breakpoints { source, lines } => {
                let mut verified = Vec::with_capacity(lines.len());
                if success {
                    let entries = body
                        .get("breakpoints")
                        .and_then(Value::as_array)
                        .cloned()
                        .unwrap_or_default();
                    for (index, line) in lines.iter().enumerate() {
                        let is_verified = entries
                            .get(index)
                            .and_then(|entry| entry.get("verified"))
                            .and_then(Value::as_bool)
                            .unwrap_or(false);
                        verified.push(BreakpointVerification {
                            source: source.clone(),
                            line: *line,
                            verified: is_verified,
                        });
                    }
                } else {
                    for line in lines {
                        verified.push(BreakpointVerification {
                            source: source.clone(),
                            line,
                            verified: false,
                        });
                    }
                }
                emit_breakpoints(&self.app, &self.id, verified);
            }
            PendingReply::Ignore => {}
        }
    }

    fn handle_event(self: &Arc<Self>, method: &str, params: &Value) {
        match method {
            "initialized" => self.handle_initialized(),
            "stopped" => {
                let reason = params
                    .get("reason")
                    .and_then(Value::as_str)
                    .unwrap_or("pause")
                    .to_string();
                let description = params
                    .get("description")
                    .and_then(Value::as_str)
                    .or_else(|| params.get("text").and_then(Value::as_str))
                    .map(str::to_string);
                let thread_id = params.get("threadId").and_then(Value::as_u64);
                {
                    let mut state = self.state.lock_or_recover();
                    state.thread_id = thread_id;
                }
                let thread = thread_id.unwrap_or(1);
                let _ = self.write_request(
                    "stackTrace",
                    json!({ "threadId": thread, "startFrame": 0, "levels": 50 }),
                    PendingReply::StackTrace {
                        reason,
                        description,
                    },
                );
            }
            "continued" => {
                self.state.lock_or_recover().frames.clear();
                emit_resumed(&self.app, &self.id);
            }
            "output" => {
                let raw_category = params
                    .get("category")
                    .and_then(Value::as_str)
                    .unwrap_or("stdout");
                let category = match raw_category {
                    "stderr" => "stderr",
                    "console" => "console",
                    "telemetry" => "telemetry",
                    _ => "stdout",
                };
                if let Some(text) = params.get("output").and_then(Value::as_str) {
                    self.output.send(category, text.to_string());
                }
            }
            "exited" => {
                let exit_code = params
                    .get("exitCode")
                    .and_then(Value::as_i64)
                    .map(|code| code as i32);
                finish_natural_shared(self, exit_code);
            }
            "terminated" => {
                finish_natural_shared(self, None);
            }
            _ => {}
        }
    }

    fn handle_message(self: &Arc<Self>, message: Value) {
        match message.get("type").and_then(Value::as_str).unwrap_or("") {
            "response" => self.handle_response(&message),
            "event" => {
                let method = message.get("event").and_then(Value::as_str).unwrap_or("");
                let params = message.get("params").cloned().unwrap_or(Value::Null);
                self.handle_event(method, &params);
            }
            "request" => {
                let request_seq = message.get("seq").and_then(Value::as_u64).unwrap_or(0);
                let command = message
                    .get("command")
                    .and_then(Value::as_str)
                    .unwrap_or("")
                    .to_string();
                let sequence = self.next_seq.fetch_add(1, Ordering::Relaxed) + 1;
                let response = json!({
                    "seq": sequence,
                    "type": "response",
                    "request_seq": request_seq,
                    "success": false,
                    "command": command,
                    "message": "Unsupported request",
                });
                let _ = self.write_message(&response);
            }
            _ => {}
        }
    }
}

fn finish_natural_shared(shared: &Arc<DapShared>, exit_code: Option<i32>) {
    if shared.stopped.swap(true, Ordering::SeqCst) {
        return;
    }
    stop_managed(&shared.app, shared.managed, STOP_GRACE);
    shared.fail_pending("Debug session stopped.");
    emit_state(&shared.app, &shared.id, "stopped", exit_code);
    remove_active_session(&shared.app, &shared.id);
}

pub(crate) struct DapProtocol {
    shared: Arc<DapShared>,
}

impl DapProtocol {
    pub(crate) fn start(
        app: AppHandle,
        processes: &ProcessManager,
        request: &DebugStartRequest,
    ) -> Result<(Self, Option<u64>), String> {
        let id = request.id.clone();
        emit_state(&app, &id, "starting", None);
        let command_name = request
            .adapter
            .command
            .as_deref()
            .map(str::trim)
            .filter(|value| !value.is_empty())
            .ok_or_else(|| "DAP debug adapter needs a command.".to_string())?
            .to_string();
        let mut command = external_command(&command_name);
        command
            .args(&request.adapter.args)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        let cwd = request
            .adapter
            .cwd
            .as_deref()
            .map(str::trim)
            .filter(|value| !value.is_empty())
            .map(|value| {
                if Path::new(value).is_absolute() {
                    value.to_string()
                } else {
                    Path::new(&request.cwd)
                        .join(value)
                        .to_string_lossy()
                        .into_owned()
                }
            })
            .unwrap_or_else(|| request.cwd.clone());
        if !cwd.is_empty() {
            command.current_dir(cwd);
        }
        for (key, value) in &request.adapter.env {
            command.env(key, value);
        }
        let mut child = command
            .spawn()
            .map_err(|error| format!("Could not start debug adapter {command_name}: {error}"))?;
        let managed = processes.register(format!("debug:{id}"), child.id());
        if managed.is_none() {
            let _ = child.kill();
            let _ = child.wait();
            return Err("Application is shutting down.".to_string());
        }
        let stdin = child.stdin.take();
        let stdout = child.stdout.take();
        let stderr = child.stderr.take();
        let output = Arc::new(OutputBatcher::new(app.clone(), id.clone()));
        let adapter_id = request
            .configuration
            .get("type")
            .and_then(Value::as_str)
            .unwrap_or("dap")
            .to_string();
        let shared = Arc::new(DapShared {
            id: id.clone(),
            app: app.clone(),
            managed,
            stdin: Mutex::new(stdin),
            next_seq: AtomicU64::new(0),
            pending: Mutex::new(HashMap::new()),
            state: Mutex::new(DapSessionState {
                adapter_id,
                initial_breakpoints: request.breakpoints.clone(),
                initialized: false,
                launch_completed: false,
                breakpoints_sent: false,
                configuration_done_sent: false,
                thread_id: None,
                frames: HashSet::new(),
            }),
            output: output.clone(),
            stopped: AtomicBool::new(false),
            disconnect_sent: AtomicBool::new(false),
        });
        if let Some(mut stdout) = stdout {
            let reader_shared = shared.clone();
            thread::spawn(move || {
                let mut buffer = Vec::new();
                let mut chunk = [0_u8; 8192];
                loop {
                    match stdout.read(&mut chunk) {
                        Ok(0) | Err(_) => break,
                        Ok(length) => {
                            buffer.extend_from_slice(&chunk[..length]);
                            loop {
                                match parse_dap_frame(&mut buffer) {
                                    Ok(Some(message)) => reader_shared.handle_message(message),
                                    Ok(None) => break,
                                    Err(error) => {
                                        reader_shared.output.send(
                                            "console",
                                            format!("Debug adapter error: {error}\n"),
                                        );
                                        buffer.clear();
                                        break;
                                    }
                                }
                            }
                        }
                    }
                }
            });
        }
        if let Some(mut stderr) = stderr {
            let output = output.clone();
            thread::spawn(move || {
                let mut buffer = [0_u8; 8192];
                loop {
                    match stderr.read(&mut buffer) {
                        Ok(0) | Err(_) => break,
                        Ok(length) => {
                            output.send(
                                "stderr",
                                String::from_utf8_lossy(&buffer[..length]).into_owned(),
                            );
                        }
                    }
                }
            });
        }
        let wait_shared = shared.clone();
        thread::spawn(move || {
            let status = child.wait();
            let exit_code = status.ok().and_then(|status| status.code());
            unregister_managed(&wait_shared.app, wait_shared.managed);
            if !wait_shared.stopped.swap(true, Ordering::SeqCst) {
                wait_shared.fail_pending("Debug session stopped.");
                emit_state(&wait_shared.app, &wait_shared.id, "stopped", exit_code);
                remove_active_session(&wait_shared.app, &wait_shared.id);
            }
        });
        let protocol = Self { shared };
        if let Err(error) = protocol.initialize(&request.configuration) {
            protocol.stop(true);
            return Err(error);
        }
        Ok((protocol, managed))
    }

    fn initialize(&self, configuration: &Value) -> Result<(), String> {
        let adapter_id = self.shared.state.lock_or_recover().adapter_id.clone();
        let initialize_args = json!({
            "adapterID": adapter_id,
            "clientID": "arc",
            "linesStartAt1": true,
            "columnsStartAt1": true,
            "pathFormat": "path",
            "supportsRunInTerminalRequest": false,
            "supportsConfigurationDoneRequest": true,
        });
        self.shared
            .request_sync("initialize", initialize_args, Duration::from_secs(15))?;
        let deadline = Instant::now() + Duration::from_secs(2);
        loop {
            if self.shared.state.lock_or_recover().initialized {
                break;
            }
            if Instant::now() >= deadline {
                break;
            }
            thread::sleep(Duration::from_millis(20));
        }
        self.shared.ensure_breakpoints_sent();
        let launch_arguments = configuration.clone();
        self.shared
            .write_request("launch", launch_arguments, PendingReply::Launch)?;
        Ok(())
    }

    fn thread_id(&self) -> u64 {
        self.shared.state.lock_or_recover().thread_id.unwrap_or(1)
    }
}

impl DebugProtocol for DapProtocol {
    fn continue_(&self) -> Result<(), String> {
        self.shared.request_sync(
            "continue",
            json!({ "threadId": self.thread_id() }),
            Duration::from_secs(15),
        )?;
        Ok(())
    }

    fn pause(&self) -> Result<(), String> {
        self.shared.request_sync(
            "pause",
            json!({ "threadId": self.thread_id() }),
            Duration::from_secs(15),
        )?;
        Ok(())
    }

    fn step_over(&self) -> Result<(), String> {
        self.shared.request_sync(
            "next",
            json!({ "threadId": self.thread_id() }),
            Duration::from_secs(15),
        )?;
        Ok(())
    }

    fn step_into(&self) -> Result<(), String> {
        self.shared.request_sync(
            "stepIn",
            json!({ "threadId": self.thread_id() }),
            Duration::from_secs(15),
        )?;
        Ok(())
    }

    fn step_out(&self) -> Result<(), String> {
        self.shared.request_sync(
            "stepOut",
            json!({ "threadId": self.thread_id() }),
            Duration::from_secs(15),
        )?;
        Ok(())
    }

    fn evaluate(&self, expression: &str, frame_id: Option<u64>) -> Result<DebugResponse, String> {
        let mut arguments = json!({ "expression": expression, "context": "repl" });
        if let Some(frame_id) = frame_id {
            arguments["frameId"] = json!(frame_id);
        }
        let body = self
            .shared
            .request_sync("evaluate", arguments, Duration::from_secs(15))?;
        Ok(DebugResponse::Evaluate {
            result: body
                .get("result")
                .and_then(Value::as_str)
                .unwrap_or("")
                .to_string(),
            variables_reference: body
                .get("variablesReference")
                .and_then(Value::as_u64)
                .unwrap_or(0) as u32,
        })
    }

    fn scopes(&self, frame_id: u64) -> Result<Vec<Scope>, String> {
        let body = self.shared.request_sync(
            "scopes",
            json!({ "frameId": frame_id }),
            Duration::from_secs(15),
        )?;
        let scopes = body
            .get("scopes")
            .and_then(Value::as_array)
            .cloned()
            .unwrap_or_default();
        Ok(scopes
            .into_iter()
            .map(|scope| Scope {
                name: scope
                    .get("name")
                    .and_then(Value::as_str)
                    .unwrap_or("Scope")
                    .to_string(),
                variables_reference: scope
                    .get("variablesReference")
                    .and_then(Value::as_u64)
                    .unwrap_or(0) as u32,
                expensive: scope
                    .get("expensive")
                    .and_then(Value::as_bool)
                    .unwrap_or(false),
            })
            .collect())
    }

    fn variables(&self, variables_reference: u32) -> Result<Vec<Variable>, String> {
        let body = self.shared.request_sync(
            "variables",
            json!({ "variablesReference": variables_reference }),
            Duration::from_secs(15),
        )?;
        let variables = body
            .get("variables")
            .and_then(Value::as_array)
            .cloned()
            .unwrap_or_default();
        Ok(variables
            .into_iter()
            .filter_map(|variable| {
                let name = variable.get("name").and_then(Value::as_str)?.to_string();
                let value = variable
                    .get("value")
                    .and_then(Value::as_str)
                    .unwrap_or("")
                    .to_string();
                let type_name = variable
                    .get("type")
                    .and_then(Value::as_str)
                    .map(str::to_string);
                let variables_reference = variable
                    .get("variablesReference")
                    .and_then(Value::as_u64)
                    .unwrap_or(0) as u32;
                Some(Variable {
                    name,
                    value,
                    r#type: type_name,
                    variables_reference,
                })
            })
            .collect())
    }

    fn resolve_frame(&self, frame_id: u64) -> Result<(), String> {
        if self
            .shared
            .state
            .lock_or_recover()
            .frames
            .contains(&frame_id)
        {
            Ok(())
        } else {
            Err("Unknown stack frame.".to_string())
        }
    }

    fn set_breakpoints(&self, source: &str, lines: &[u32]) -> Result<(), String> {
        let breakpoints: Vec<Value> = lines
            .iter()
            .filter(|line| **line > 0)
            .map(|line| json!({ "line": line }))
            .collect();
        let arguments = json!({
            "source": { "path": source },
            "breakpoints": breakpoints,
            "sourceModified": false,
        });
        let result = self
            .shared
            .request_sync("setBreakpoints", arguments, Duration::from_secs(15));
        let patches = result
            .as_ref()
            .ok()
            .and_then(|body| body.get("breakpoints").and_then(Value::as_array))
            .cloned()
            .unwrap_or_default();
        let verified: Vec<BreakpointVerification> = lines
            .iter()
            .filter(|line| **line > 0)
            .enumerate()
            .map(|(index, line)| BreakpointVerification {
                source: source.to_string(),
                line: *line,
                verified: result.is_ok()
                    && patches
                        .get(index)
                        .and_then(|entry| entry.get("verified"))
                        .and_then(Value::as_bool)
                        .unwrap_or(false),
            })
            .collect();
        if !verified.is_empty() {
            emit_breakpoints(&self.shared.app, &self.shared.id, verified);
        }
        match result {
            Ok(_) => Ok(()),
            Err(error) => Err(error),
        }
    }

    fn disconnect(&self) {
        if self.shared.disconnect_sent.swap(true, Ordering::SeqCst) {
            return;
        }
        let _ = self.shared.write_request(
            "disconnect",
            json!({ "restart": false, "terminateDebuggee": true }),
            PendingReply::Ignore,
        );
    }

    fn stop(&self, report_state: bool) {
        if self.shared.stopped.swap(true, Ordering::SeqCst) {
            return;
        }
        self.disconnect();
        stop_managed(&self.shared.app, self.shared.managed, STOP_GRACE);
        self.shared.fail_pending("Debug session stopped.");
        if report_state {
            emit_state(&self.shared.app, &self.shared.id, "stopped", None);
            remove_active_session(&self.shared.app, &self.shared.id);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn frames_messages_with_byte_content_length() {
        let message =
            json!({"seq": 1, "type": "request", "command": "initialize", "name": "héllo"});
        let frame = encode_dap_message(&message);
        let text = String::from_utf8(frame.clone()).unwrap();
        let header_end = text.find("\r\n\r\n").unwrap();
        let header = &text[..header_end];
        let body = &frame[header_end + 4..];
        assert!(header.to_ascii_lowercase().starts_with("content-length:"));
        let declared: usize = header.split_once(':').unwrap().1.trim().parse().unwrap();
        assert_eq!(declared, body.len());
        assert_eq!(serde_json::from_slice::<Value>(body).unwrap(), message);
    }

    #[test]
    fn parses_frames_case_insensitively_across_chunks() {
        let first = json!({"seq": 1, "type": "response", "success": true});
        let second = json!({"seq": 2, "type": "event", "event": "initialized"});
        let body_first = serde_json::to_string(&first).unwrap();
        let body_second = serde_json::to_string(&second).unwrap();
        let mut buffer: Vec<u8> = format!(
            "content-length: {}\r\nX-Other: 1\r\n\r\n{}CONTENT-LENGTH:{}\r\n\r\n{}",
            body_first.len(),
            body_first,
            body_second.len(),
            body_second
        )
        .into_bytes();
        assert_eq!(parse_dap_frame(&mut buffer).unwrap(), Some(first));
        assert_eq!(parse_dap_frame(&mut buffer).unwrap(), Some(second));
        assert_eq!(parse_dap_frame(&mut buffer).unwrap(), None);
    }

    #[test]
    fn returns_none_until_the_body_is_complete() {
        let message = json!({"seq": 1, "type": "event", "event": "output"});
        let frame = encode_dap_message(&message);
        let mut partial = frame[..frame.len() - 2].to_vec();
        assert_eq!(parse_dap_frame(&mut partial).unwrap(), None);
        partial.extend_from_slice(&frame[frame.len() - 2..]);
        assert_eq!(parse_dap_frame(&mut partial).unwrap(), Some(message));
        assert!(partial.is_empty());
    }

    #[test]
    fn rejects_frames_without_content_length() {
        let mut buffer = b"X-Test: 1\r\n\r\n{}".to_vec();
        assert!(parse_dap_frame(&mut buffer).is_err());
    }
}
