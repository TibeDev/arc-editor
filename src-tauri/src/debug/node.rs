use std::collections::HashMap;
use std::io::Read;
use std::process::{ChildStdin, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::mpsc::{sync_channel, SyncSender};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;

use futures_util::{SinkExt, StreamExt};
use serde_json::{json, Value};
use tauri::AppHandle;
use tokio::sync::mpsc::UnboundedSender;
use tokio_tungstenite::tungstenite::Message;

use crate::process::{external_command, ProcessManager, STOP_GRACE};
use crate::sync::MutexExt;

use super::session::{
    emit_breakpoints, emit_paused, emit_resumed, emit_state, remove_active_session, stop_managed,
    unregister_managed, DebugProtocol, OutputBatcher,
};
use super::{
    BreakpointVerification, DebugAdapterSpec, DebugResponse, DebugStartRequest, Scope, StackFrame,
    Variable,
};

#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct NodeLaunchPlan {
    pub(crate) program: String,
    pub(crate) args: Vec<String>,
    pub(crate) env: Vec<(String, String)>,
    pub(crate) cwd: String,
}

fn string_field<'a>(object: &'a serde_json::Map<String, Value>, key: &str) -> Option<&'a str> {
    object
        .get(key)
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|value| !value.is_empty())
}

fn string_array_field(
    object: &serde_json::Map<String, Value>,
    key: &str,
) -> Result<Vec<String>, String> {
    let Some(value) = object.get(key) else {
        return Ok(Vec::new());
    };
    if value.is_null() {
        return Ok(Vec::new());
    }
    let Some(array) = value.as_array() else {
        return Err(format!("{key} must be an array of strings."));
    };
    let mut result = Vec::with_capacity(array.len());
    for entry in array {
        let Some(text) = entry.as_str() else {
            return Err(format!("{key} must be an array of strings."));
        };
        result.push(text.to_string());
    }
    Ok(result)
}

fn env_field(
    object: &serde_json::Map<String, Value>,
    key: &str,
) -> Result<Vec<(String, String)>, String> {
    let Some(value) = object.get(key) else {
        return Ok(Vec::new());
    };
    if value.is_null() {
        return Ok(Vec::new());
    }
    let Some(entries) = value.as_object() else {
        return Err(format!("{key} must contain string values."));
    };
    let mut result = Vec::with_capacity(entries.len());
    for (name, entry) in entries {
        let Some(text) = entry.as_str() else {
            return Err(format!("{key} must contain string values."));
        };
        result.push((name.clone(), text.to_string()));
    }
    result.sort_by(|left, right| left.0.cmp(&right.0));
    Ok(result)
}

fn resolve_against(cwd: &str, path: &str) -> String {
    let candidate = std::path::Path::new(path);
    if candidate.is_absolute() {
        return path.to_string();
    }
    std::path::Path::new(cwd)
        .join(candidate)
        .to_string_lossy()
        .into_owned()
}

pub(crate) fn detect_package_manager(cwd: &str) -> &'static str {
    let base = std::path::Path::new(cwd);
    if base.join("pnpm-lock.yaml").is_file() {
        "pnpm"
    } else if base.join("yarn.lock").is_file() {
        "yarn"
    } else if base.join("bun.lock").is_file() || base.join("bun.lockb").is_file() {
        "bun"
    } else {
        "npm"
    }
}

pub(crate) fn append_node_options(existing: Option<&str>) -> String {
    let flag = "--inspect-brk=127.0.0.1:0";
    match existing.map(str::trim).filter(|value| !value.is_empty()) {
        Some(existing) => format!("{existing} {flag}"),
        None => flag.to_string(),
    }
}

pub(crate) fn node_launch_plan(
    configuration: &Value,
    workspace: &str,
    adapter: &DebugAdapterSpec,
) -> Result<NodeLaunchPlan, String> {
    let object = configuration
        .as_object()
        .ok_or_else(|| "Debug configuration must be an object.".to_string())?;
    let cwd = string_field(object, "cwd")
        .map(|value| resolve_against(workspace, value))
        .filter(|value| !value.is_empty())
        .unwrap_or_else(|| workspace.to_string());
    let mut env: HashMap<String, String> = adapter
        .env
        .iter()
        .map(|(key, value)| (key.clone(), value.clone()))
        .collect();
    for (key, value) in env_field(object, "env")? {
        env.insert(key, value);
    }
    let args = string_array_field(object, "args")?;
    let runtime_args = string_array_field(object, "runtimeArgs")?;
    let program = string_field(object, "program");
    let script = string_field(object, "script");
    let (program_name, launch_args, env_values) = match (program, script) {
        (Some(_), Some(_)) => {
            return Err("Use either program or script, not both.".to_string());
        }
        (None, None) => {
            return Err("Add a program or script to debug.".to_string());
        }
        (Some(program), None) => {
            let resolved = resolve_against(&cwd, program);
            let mut launch_args = vec!["--inspect-brk=127.0.0.1:0".to_string()];
            launch_args.extend(runtime_args);
            launch_args.push(resolved);
            launch_args.extend(args);
            ("node".to_string(), launch_args, env)
        }
        (None, Some(script)) => {
            let package_manager = string_field(object, "packageManager")
                .map(str::to_string)
                .unwrap_or_else(|| detect_package_manager(&cwd).to_string());
            let existing_options = env
                .get("NODE_OPTIONS")
                .cloned()
                .or_else(|| std::env::var("NODE_OPTIONS").ok());
            env.insert(
                "NODE_OPTIONS".to_string(),
                append_node_options(existing_options.as_deref()),
            );
            let mut launch_args = vec!["run".to_string(), script.to_string()];
            launch_args.extend(args);
            (package_manager, launch_args, env)
        }
    };
    let mut env_values: Vec<(String, String)> = env_values.into_iter().collect();
    env_values.sort_by(|left, right| left.0.cmp(&right.0));
    Ok(NodeLaunchPlan {
        program: program_name,
        args: launch_args,
        env: env_values,
        cwd,
    })
}

pub(crate) fn parse_inspector_url(text: &str) -> Option<String> {
    let marker = "Debugger listening on ws://";
    let start = text.find(marker)? + marker.len();
    let rest = &text[start..];
    let end = rest
        .find(|character: char| character.is_whitespace())
        .unwrap_or(rest.len());
    let candidate = rest[..end].trim_end_matches([',', '.', ')']);
    let authority = candidate.split('/').next()?;
    if candidate.len() <= authority.len() + 1 {
        return None;
    }
    let (host, port) = authority.rsplit_once(':')?;
    if host != "127.0.0.1" && host != "localhost" {
        return None;
    }
    if port.is_empty() || !port.chars().all(|character| character.is_ascii_digit()) {
        return None;
    }
    Some(format!("ws://{candidate}"))
}

fn percent_encode_segment(segment: &str) -> String {
    let mut output = String::new();
    for byte in segment.bytes() {
        let character = byte as char;
        if character.is_ascii_alphanumeric() || matches!(character, '-' | '.' | '_' | '~') {
            output.push(character);
        } else {
            output.push_str(&format!("%{byte:02X}"));
        }
    }
    output
}

pub(crate) fn file_url_for_path(path: &str) -> String {
    let normalized = path.replace('\\', "/");
    let prefixed = if normalized.starts_with('/') {
        normalized
    } else {
        format!("/{normalized}")
    };
    let encoded = prefixed
        .split('/')
        .map(percent_encode_segment)
        .collect::<Vec<_>>()
        .join("/");
    format!("file://{encoded}")
}

fn percent_decode(value: &str) -> String {
    let bytes = value.as_bytes();
    let mut output = Vec::with_capacity(bytes.len());
    let mut index = 0;
    while index < bytes.len() {
        if bytes[index] == b'%' && index + 2 < bytes.len() {
            let hex = std::str::from_utf8(&bytes[index + 1..index + 3]).ok();
            if let Some(decoded) = hex.and_then(|hex| u8::from_str_radix(hex, 16).ok()) {
                output.push(decoded);
                index += 3;
                continue;
            }
        }
        output.push(bytes[index]);
        index += 1;
    }
    String::from_utf8_lossy(&output).into_owned()
}

pub(crate) fn url_to_path(url: &str) -> Option<String> {
    let rest = url.strip_prefix("file://")?;
    let decoded = percent_decode(rest);
    #[cfg(windows)]
    {
        let trimmed = if decoded.starts_with('/') {
            decoded.trim_start_matches('/').to_string()
        } else {
            decoded
        };
        Some(trimmed.replace('/', "\\"))
    }
    #[cfg(not(windows))]
    {
        Some(decoded)
    }
}

pub(crate) fn map_paused_reason(
    reason: &str,
    hit_breakpoints: bool,
    first_pause: bool,
) -> &'static str {
    let lower = reason.to_ascii_lowercase();
    if lower.contains("break on start") {
        "entry"
    } else if lower.contains("breakpoint") {
        "breakpoint"
    } else if lower.contains("exception") || lower.contains("assert") {
        "exception"
    } else if lower.contains("step") {
        "step"
    } else if lower.contains("other") || lower.contains("debugcommand") || lower.contains("pause") {
        if hit_breakpoints {
            "breakpoint"
        } else if first_pause {
            "entry"
        } else {
            "step"
        }
    } else if hit_breakpoints {
        "breakpoint"
    } else {
        "step"
    }
}

pub(crate) fn preview_remote_object(value: &Value) -> String {
    if let Some(text) = value.get("unserializableValue").and_then(Value::as_str) {
        return text.to_string();
    }
    if let Some(description) = value.get("description").and_then(Value::as_str) {
        let mut text = description.to_string();
        if value
            .get("preview")
            .and_then(|preview| preview.get("overflow"))
            .and_then(Value::as_bool)
            .unwrap_or(false)
        {
            text.push('…');
        }
        return text;
    }
    match value.get("value") {
        Some(Value::String(text)) => text.clone(),
        Some(Value::Null) | None => "undefined".to_string(),
        Some(other) => other.to_string(),
    }
}

fn scope_name(kind: &str) -> &'static str {
    match kind {
        "local" => "Local",
        "closure" => "Closure",
        "script" => "Script",
        "global" => "Global",
        "with" => "With",
        "catch" => "Catch",
        "block" => "Block",
        "module" => "Module",
        "eval" => "Eval",
        _ => "Scope",
    }
}

struct NodeOutgoing {
    id: u64,
    method: String,
    params: Value,
}

struct NodeScope {
    name: String,
    variables_reference: u32,
    expensive: bool,
}

struct NodeFrame {
    call_frame_id: String,
    scopes: Vec<NodeScope>,
}

struct NodeSessionState {
    frames: HashMap<u64, NodeFrame>,
    var_refs: HashMap<u32, String>,
    next_frame_id: u64,
    next_ref_id: u32,
    paused: bool,
    first_pause: bool,
    breakpoints: HashMap<String, Vec<u32>>,
    breakpoint_ids: HashMap<(String, u32), String>,
}

struct NodeShared {
    id: String,
    app: AppHandle,
    managed: Option<u64>,
    outgoing: Mutex<Option<UnboundedSender<NodeOutgoing>>>,
    pending: Mutex<HashMap<u64, SyncSender<Result<Value, String>>>>,
    next_id: AtomicU64,
    stopped: AtomicBool,
    state: Mutex<NodeSessionState>,
    output: Arc<OutputBatcher>,
}

impl NodeShared {
    fn send_cdp(&self, method: &str, params: Value) -> Result<Value, String> {
        let outgoing = self
            .outgoing
            .lock_or_recover()
            .clone()
            .ok_or_else(|| "The debugger is not connected yet.".to_string())?;
        let id = self.next_id.fetch_add(1, Ordering::Relaxed);
        let (sender, receiver) = sync_channel(1);
        self.pending.lock_or_recover().insert(id, sender);
        if outgoing
            .send(NodeOutgoing {
                id,
                method: method.to_string(),
                params,
            })
            .is_err()
        {
            self.pending.lock_or_recover().remove(&id);
            return Err("Debugger connection closed.".to_string());
        }
        match receiver.recv_timeout(Duration::from_secs(30)) {
            Ok(result) => result,
            Err(_) => {
                self.pending.lock_or_recover().remove(&id);
                Err(format!("Debugger did not answer {method}."))
            }
        }
    }

    fn fail_pending(&self, message: &str) {
        let pending: HashMap<u64, SyncSender<Result<Value, String>>> = {
            let mut pending = self.pending.lock_or_recover();
            pending.drain().collect()
        };
        for (_, sender) in pending {
            let _ = sender.send(Err(message.to_string()));
        }
    }

    fn allocate_variable_ref(&self, object_id: &str) -> u32 {
        let mut state = self.state.lock_or_recover();
        state.next_ref_id = state.next_ref_id.saturating_add(1);
        let reference = state.next_ref_id;
        state.var_refs.insert(reference, object_id.to_string());
        reference
    }

    fn apply_breakpoints(&self, source: &str, lines: &[u32]) -> Result<(), String> {
        let old_ids: Vec<String> = {
            let mut state = self.state.lock_or_recover();
            let mut lines = lines.to_vec();
            lines.sort_unstable();
            lines.dedup();
            if lines.is_empty() {
                state.breakpoints.remove(source);
            } else {
                state.breakpoints.insert(source.to_string(), lines);
            }
            let keys: Vec<(String, u32)> = state
                .breakpoint_ids
                .keys()
                .filter(|(key_source, _)| key_source == source)
                .cloned()
                .collect();
            keys.into_iter()
                .filter_map(|key| state.breakpoint_ids.remove(&key))
                .collect()
        };
        for breakpoint_id in old_ids {
            let _ = self.send_cdp(
                "Debugger.removeBreakpoint",
                json!({ "breakpointId": breakpoint_id }),
            );
        }
        let url = file_url_for_path(source);
        let mut new_ids: Vec<(u32, String)> = Vec::new();
        let mut verified: Vec<BreakpointVerification> = Vec::new();
        let mut last_error: Option<String> = None;
        for line in lines {
            if *line == 0 {
                continue;
            }
            let result = self.send_cdp(
                "Debugger.setBreakpointByUrl",
                json!({
                    "url": url,
                    "lineNumber": line.saturating_sub(1),
                    "columnNumber": 0,
                }),
            );
            match result {
                Ok(value) => {
                    if let Some(id) = value.get("breakpointId").and_then(Value::as_str) {
                        new_ids.push((*line, id.to_string()));
                    }
                    verified.push(BreakpointVerification {
                        source: source.to_string(),
                        line: *line,
                        verified: true,
                    });
                }
                Err(error) => {
                    last_error = Some(error);
                    verified.push(BreakpointVerification {
                        source: source.to_string(),
                        line: *line,
                        verified: false,
                    });
                }
            }
        }
        if !new_ids.is_empty() {
            let mut state = self.state.lock_or_recover();
            for (line, id) in new_ids {
                state.breakpoint_ids.insert((source.to_string(), line), id);
            }
        }
        if !verified.is_empty() {
            emit_breakpoints(&self.app, &self.id, verified);
        }
        match last_error {
            Some(error) => Err(error),
            None => Ok(()),
        }
    }

    fn handle_message(&self, text: &str) {
        let Ok(value) = serde_json::from_str::<Value>(text) else {
            return;
        };
        if let Some(id) = value.get("id").and_then(Value::as_u64) {
            let Some(sender) = self.pending.lock_or_recover().remove(&id) else {
                return;
            };
            let result = if let Some(error) = value.get("error") {
                Err(error
                    .get("message")
                    .and_then(Value::as_str)
                    .unwrap_or("Debugger request failed.")
                    .to_string())
            } else {
                Ok(value.get("result").cloned().unwrap_or(Value::Null))
            };
            let _ = sender.send(result);
            return;
        }
        let method = value.get("method").and_then(Value::as_str).unwrap_or("");
        let params = value.get("params").cloned().unwrap_or(Value::Null);
        match method {
            "Debugger.paused" => self.handle_paused(params),
            "Debugger.resumed" => {
                {
                    let mut state = self.state.lock_or_recover();
                    state.paused = false;
                    state.frames.clear();
                    state.var_refs.clear();
                }
                emit_resumed(&self.app, &self.id);
            }
            _ => {}
        }
    }

    fn handle_paused(&self, params: Value) {
        let call_frames = params
            .get("callFrames")
            .and_then(Value::as_array)
            .cloned()
            .unwrap_or_default();
        let raw_reason = params
            .get("reason")
            .and_then(Value::as_str)
            .unwrap_or("other");
        let hit_breakpoints = params
            .get("hitBreakpoints")
            .and_then(Value::as_array)
            .map(|entries| !entries.is_empty())
            .unwrap_or(false);
        let description = params
            .get("data")
            .and_then(|data| data.get("description"))
            .and_then(Value::as_str)
            .or_else(|| params.get("description").and_then(Value::as_str))
            .map(str::to_string);
        let mut frames_out = Vec::with_capacity(call_frames.len());
        let reason = {
            let mut state = self.state.lock_or_recover();
            let reason = map_paused_reason(raw_reason, hit_breakpoints, state.first_pause);
            state.first_pause = false;
            state.paused = true;
            state.frames.clear();
            state.var_refs.clear();
            state.next_frame_id = 0;
            state.next_ref_id = 0;
            for call_frame in call_frames {
                let Some(call_frame_id) = call_frame
                    .get("callFrameId")
                    .and_then(Value::as_str)
                    .map(str::to_string)
                else {
                    continue;
                };
                state.next_frame_id += 1;
                let id = state.next_frame_id;
                let name = call_frame
                    .get("functionName")
                    .and_then(Value::as_str)
                    .filter(|value| !value.is_empty())
                    .unwrap_or("(anonymous)")
                    .to_string();
                let url = call_frame.get("url").and_then(Value::as_str).unwrap_or("");
                let source = url_to_path(url);
                let location = call_frame.get("location");
                let line = location
                    .and_then(|location| location.get("lineNumber"))
                    .and_then(Value::as_u64)
                    .unwrap_or(0) as u32
                    + 1;
                let column = location
                    .and_then(|location| location.get("columnNumber"))
                    .and_then(Value::as_u64)
                    .unwrap_or(0) as u32
                    + 1;
                let mut scopes = Vec::new();
                if let Some(chain) = call_frame.get("scopeChain").and_then(Value::as_array) {
                    for scope in chain {
                        let kind = scope.get("type").and_then(Value::as_str).unwrap_or("");
                        let object_id = scope
                            .get("object")
                            .and_then(|object| object.get("objectId"))
                            .and_then(Value::as_str);
                        let variables_reference = if let Some(object_id) = object_id {
                            state.next_ref_id = state.next_ref_id.saturating_add(1);
                            let reference = state.next_ref_id;
                            state.var_refs.insert(reference, object_id.to_string());
                            reference
                        } else {
                            0
                        };
                        scopes.push(NodeScope {
                            name: scope_name(kind).to_string(),
                            variables_reference,
                            expensive: kind == "global",
                        });
                    }
                }
                state.frames.insert(
                    id,
                    NodeFrame {
                        call_frame_id,
                        scopes,
                    },
                );
                frames_out.push(StackFrame {
                    id,
                    name,
                    source,
                    line,
                    column,
                });
            }
            reason
        };
        emit_paused(&self.app, &self.id, reason, description, frames_out);
    }
}

pub(crate) struct NodeProtocol {
    shared: Arc<NodeShared>,
    _stdin: Mutex<Option<ChildStdin>>,
}

impl NodeProtocol {
    pub(crate) fn start(
        app: AppHandle,
        processes: &ProcessManager,
        request: &DebugStartRequest,
    ) -> Result<(Self, Option<u64>), String> {
        let id = request.id.clone();
        emit_state(&app, &id, "starting", None);
        let plan = node_launch_plan(&request.configuration, &request.cwd, &request.adapter)?;
        let mut command = external_command(&plan.program);
        command
            .args(&plan.args)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        if !plan.cwd.is_empty() {
            command.current_dir(&plan.cwd);
        }
        for (key, value) in &plan.env {
            command.env(key, value);
        }
        let mut child = command
            .spawn()
            .map_err(|error| format!("Could not start {}: {error}", plan.program))?;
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
        let breakpoints = request
            .breakpoints
            .iter()
            .map(|entry| (entry.source.clone(), entry.lines.clone()))
            .collect();
        let shared = Arc::new(NodeShared {
            id: id.clone(),
            app: app.clone(),
            managed,
            outgoing: Mutex::new(None),
            pending: Mutex::new(HashMap::new()),
            next_id: AtomicU64::new(0),
            stopped: AtomicBool::new(false),
            state: Mutex::new(NodeSessionState {
                frames: HashMap::new(),
                var_refs: HashMap::new(),
                next_frame_id: 0,
                next_ref_id: 0,
                paused: false,
                first_pause: true,
                breakpoints,
                breakpoint_ids: HashMap::new(),
            }),
            output: output.clone(),
        });
        let (url_sender, url_receiver) = tokio::sync::mpsc::unbounded_channel::<String>();
        if let Some(mut stdout) = stdout {
            let output = output.clone();
            thread::spawn(move || {
                let mut buffer = [0_u8; 8192];
                loop {
                    match stdout.read(&mut buffer) {
                        Ok(0) | Err(_) => break,
                        Ok(length) => {
                            let text = String::from_utf8_lossy(&buffer[..length]);
                            output.send("stdout", text.into_owned());
                        }
                    }
                }
            });
        }
        if let Some(mut stderr) = stderr {
            let output = output.clone();
            thread::spawn(move || {
                let mut buffer = [0_u8; 8192];
                let mut scan = String::new();
                let mut sent_url = false;
                loop {
                    match stderr.read(&mut buffer) {
                        Ok(0) | Err(_) => break,
                        Ok(length) => {
                            let text = String::from_utf8_lossy(&buffer[..length]);
                            output.send("stderr", text.to_string());
                            if !sent_url {
                                scan.push_str(&text);
                                if let Some(url) = parse_inspector_url(&scan) {
                                    sent_url = true;
                                    let _ = url_sender.send(url);
                                } else if scan.len() > 64 * 1024 {
                                    let keep = scan.len().saturating_sub(4096);
                                    scan.drain(..keep);
                                }
                            }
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
        let connect_shared = shared.clone();
        tauri::async_runtime::spawn(async move {
            connect_inspector(connect_shared, url_receiver).await;
        });
        Ok((
            Self {
                shared,
                _stdin: Mutex::new(stdin),
            },
            managed,
        ))
    }
}

async fn connect_inspector(
    shared: Arc<NodeShared>,
    mut url_receiver: tokio::sync::mpsc::UnboundedReceiver<String>,
) {
    let url = match tokio::time::timeout(Duration::from_secs(30), url_receiver.recv()).await {
        Ok(Some(url)) => url,
        Ok(None) | Err(_) => {
            if !shared.stopped.load(Ordering::SeqCst) {
                shared
                    .output
                    .send("stderr", "Timed out waiting for the Node debugger.\n");
            }
            return;
        }
    };
    if shared.stopped.load(Ordering::SeqCst) {
        return;
    }
    let (websocket, _) = match tokio_tungstenite::connect_async(url).await {
        Ok(value) => value,
        Err(error) => {
            shared
                .output
                .send("stderr", format!("Could not connect to Node: {error}\n"));
            return;
        }
    };
    if shared.stopped.load(Ordering::SeqCst) {
        return;
    }
    let (mut sink, mut stream) = websocket.split();
    let (outgoing_sender, mut outgoing_receiver) =
        tokio::sync::mpsc::unbounded_channel::<NodeOutgoing>();
    *shared.outgoing.lock_or_recover() = Some(outgoing_sender);
    let writer_shared = shared.clone();
    tokio::spawn(async move {
        while let Some(outgoing) = outgoing_receiver.recv().await {
            let payload = json!({
                "id": outgoing.id,
                "method": outgoing.method,
                "params": outgoing.params,
            });
            if sink
                .send(Message::Text(payload.to_string().into()))
                .await
                .is_err()
            {
                writer_shared.fail_pending("Debugger connection closed.");
                break;
            }
        }
    });
    let setup_shared = shared.clone();
    thread::spawn(move || {
        if setup_shared.send_cdp("Runtime.enable", json!({})).is_err() {
            return;
        }
        if setup_shared.send_cdp("Debugger.enable", json!({})).is_err() {
            return;
        }
        let initial: Vec<(String, Vec<u32>)> = {
            let state = setup_shared.state.lock_or_recover();
            state
                .breakpoints
                .iter()
                .map(|(source, lines)| (source.clone(), lines.clone()))
                .collect()
        };
        for (source, lines) in initial {
            let _ = setup_shared.apply_breakpoints(&source, &lines);
        }
        if setup_shared.stopped.load(Ordering::SeqCst) {
            return;
        }
        emit_state(&setup_shared.app, &setup_shared.id, "running", None);
        let _ = setup_shared.send_cdp("Runtime.runIfWaitingForDebugger", json!({}));
    });
    while let Some(message) = stream.next().await {
        match message {
            Ok(Message::Text(text)) => shared.handle_message(&text),
            Ok(Message::Binary(bytes)) => {
                if let Ok(text) = String::from_utf8(bytes.to_vec()) {
                    shared.handle_message(&text);
                }
            }
            Ok(Message::Close(_)) => break,
            Ok(_) => {}
            Err(_) => break,
        }
    }
    *shared.outgoing.lock_or_recover() = None;
}

impl DebugProtocol for NodeProtocol {
    fn continue_(&self) -> Result<(), String> {
        self.shared
            .send_cdp("Debugger.resume", json!({}))
            .map(|_| ())
    }

    fn pause(&self) -> Result<(), String> {
        self.shared
            .send_cdp("Debugger.pause", json!({}))
            .map(|_| ())
    }

    fn step_over(&self) -> Result<(), String> {
        self.shared
            .send_cdp("Debugger.stepOver", json!({}))
            .map(|_| ())
    }

    fn step_into(&self) -> Result<(), String> {
        self.shared
            .send_cdp("Debugger.stepInto", json!({}))
            .map(|_| ())
    }

    fn step_out(&self) -> Result<(), String> {
        self.shared
            .send_cdp("Debugger.stepOut", json!({}))
            .map(|_| ())
    }

    fn evaluate(&self, expression: &str, frame_id: Option<u64>) -> Result<DebugResponse, String> {
        let call_frame_id = frame_id.and_then(|frame_id| {
            let state = self.shared.state.lock_or_recover();
            if !state.paused {
                return None;
            }
            state
                .frames
                .get(&frame_id)
                .map(|frame| frame.call_frame_id.clone())
        });
        let result = if let Some(call_frame_id) = call_frame_id {
            self.shared.send_cdp(
                "Debugger.evaluateOnCallFrame",
                json!({
                    "callFrameId": call_frame_id,
                    "expression": expression,
                    "generatePreview": true,
                    "returnByValue": false,
                }),
            )?
        } else {
            self.shared.send_cdp(
                "Runtime.evaluate",
                json!({
                    "expression": expression,
                    "generatePreview": true,
                    "returnByValue": false,
                    "includeCommandLineAPI": true,
                }),
            )?
        };
        if let Some(exception) = result.get("exceptionDetails") {
            let message = exception
                .get("exception")
                .and_then(|value| value.get("description"))
                .and_then(Value::as_str)
                .or_else(|| exception.get("text").and_then(Value::as_str))
                .unwrap_or("Evaluation failed.");
            return Err(message.to_string());
        }
        let remote = result.get("result").cloned().unwrap_or(Value::Null);
        let text = preview_remote_object(&remote);
        let variables_reference = remote
            .get("objectId")
            .and_then(Value::as_str)
            .map(|object_id| self.shared.allocate_variable_ref(object_id))
            .unwrap_or(0);
        Ok(DebugResponse::Evaluate {
            result: text,
            variables_reference,
        })
    }

    fn scopes(&self, frame_id: u64) -> Result<Vec<Scope>, String> {
        let state = self.shared.state.lock_or_recover();
        let frame = state
            .frames
            .get(&frame_id)
            .ok_or_else(|| "Unknown stack frame.".to_string())?;
        Ok(frame
            .scopes
            .iter()
            .map(|scope| Scope {
                name: scope.name.clone(),
                variables_reference: scope.variables_reference,
                expensive: scope.expensive,
            })
            .collect())
    }

    fn variables(&self, variables_reference: u32) -> Result<Vec<Variable>, String> {
        let object_id = self
            .shared
            .state
            .lock_or_recover()
            .var_refs
            .get(&variables_reference)
            .cloned()
            .ok_or_else(|| "Unknown variables reference.".to_string())?;
        let result = self.shared.send_cdp(
            "Runtime.getProperties",
            json!({
                "objectId": object_id,
                "ownProperties": true,
                "accessorPropertiesOnly": false,
                "generatePreview": true,
            }),
        )?;
        let properties = result
            .get("result")
            .and_then(Value::as_array)
            .cloned()
            .unwrap_or_default();
        let mut variables = Vec::new();
        for property in properties {
            if property.get("enumerable").and_then(Value::as_bool) == Some(false) {
                continue;
            }
            let Some(name) = property.get("name").and_then(Value::as_str) else {
                continue;
            };
            if name.is_empty() {
                continue;
            }
            let Some(value) = property.get("value") else {
                if property.get("get").is_some_and(Value::is_object) {
                    variables.push(Variable {
                        name: name.to_string(),
                        value: "<getter>".to_string(),
                        r#type: None,
                        variables_reference: 0,
                    });
                }
                continue;
            };
            let value_text = preview_remote_object(value);
            let type_name = value
                .get("type")
                .and_then(Value::as_str)
                .map(str::to_string);
            let child_reference = value
                .get("objectId")
                .and_then(Value::as_str)
                .map(|object_id| self.shared.allocate_variable_ref(object_id))
                .unwrap_or(0);
            variables.push(Variable {
                name: name.to_string(),
                value: value_text,
                r#type: type_name,
                variables_reference: child_reference,
            });
            if variables.len() >= 2000 {
                break;
            }
        }
        Ok(variables)
    }

    fn resolve_frame(&self, frame_id: u64) -> Result<(), String> {
        let state = self.shared.state.lock_or_recover();
        if state.frames.contains_key(&frame_id) {
            Ok(())
        } else {
            Err("Unknown stack frame.".to_string())
        }
    }

    fn set_breakpoints(&self, source: &str, lines: &[u32]) -> Result<(), String> {
        let connected = self.shared.outgoing.lock_or_recover().is_some();
        if !connected {
            let mut state = self.shared.state.lock_or_recover();
            if lines.is_empty() {
                state.breakpoints.remove(source);
            } else {
                state.breakpoints.insert(source.to_string(), lines.to_vec());
            }
            return Ok(());
        }
        self.shared.apply_breakpoints(source, lines)
    }

    fn disconnect(&self) {
        self.shared.fail_pending("Debug session stopped.");
        *self.shared.outgoing.lock_or_recover() = None;
    }

    fn stop(&self, report_state: bool) {
        if self.shared.stopped.swap(true, Ordering::SeqCst) {
            return;
        }
        self.disconnect();
        stop_managed(&self.shared.app, self.shared.managed, STOP_GRACE);
        if report_state {
            emit_state(&self.shared.app, &self.shared.id, "stopped", None);
            remove_active_session(&self.shared.app, &self.shared.id);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn adapter() -> DebugAdapterSpec {
        DebugAdapterSpec {
            protocol: "node-inspector".to_string(),
            command: None,
            args: vec![],
            cwd: None,
            env: HashMap::new(),
        }
    }

    #[test]
    fn parses_the_first_inspector_url_and_ignores_others() {
        let text = "Debugger listening on ws://127.0.0.1:9229/abc-123\nFor help, see http://x\n";
        assert_eq!(
            parse_inspector_url(text).as_deref(),
            Some("ws://127.0.0.1:9229/abc-123")
        );
        let first = "Debugger listening on ws://localhost:4100/first\n";
        assert_eq!(
            parse_inspector_url(&format!("{first}{text}")).as_deref(),
            Some("ws://localhost:4100/first")
        );
        assert_eq!(parse_inspector_url("nothing here"), None);
        assert_eq!(
            parse_inspector_url("Debugger listening on ws://10.0.0.1:9229/x"),
            None
        );
        assert_eq!(
            parse_inspector_url("Debugger listening on ws://127.0.0.1:9229/"),
            None
        );
    }

    #[test]
    fn builds_node_program_arguments() {
        let config = json!({
            "program": "src/app.js",
            "args": ["one", "two"],
            "runtimeArgs": ["--require", "preload.js"],
            "cwd": "/tmp/project",
        });
        let plan = node_launch_plan(&config, "/tmp/project", &adapter()).unwrap();
        assert_eq!(plan.program, "node");
        assert_eq!(
            plan.args,
            vec![
                "--inspect-brk=127.0.0.1:0",
                "--require",
                "preload.js",
                "/tmp/project/src/app.js",
                "one",
                "two"
            ]
        );
        assert_eq!(plan.cwd, "/tmp/project");
    }

    #[test]
    fn builds_script_arguments_with_node_options() {
        let config = json!({
            "script": "dev",
            "packageManager": "pnpm",
            "args": ["--watch"],
            "env": { "NODE_OPTIONS": "--max-old-space-size=2048" }
        });
        let plan = node_launch_plan(&config, "/tmp/project", &adapter()).unwrap();
        assert_eq!(plan.program, "pnpm");
        assert_eq!(plan.args, vec!["run", "dev", "--watch"]);
        let node_options = plan
            .env
            .iter()
            .find(|(key, _)| key == "NODE_OPTIONS")
            .map(|(_, value)| value.as_str())
            .unwrap();
        assert!(node_options.starts_with("--max-old-space-size=2048 "));
        assert!(node_options.contains("--inspect-brk=127.0.0.1:0"));
    }

    #[test]
    fn rejects_missing_or_conflicting_program_and_script() {
        assert!(node_launch_plan(&json!({}), "/tmp/project", &adapter()).is_err());
        assert!(node_launch_plan(
            &json!({"program": "a.js", "script": "dev"}),
            "/tmp/project",
            &adapter()
        )
        .is_err());
        assert!(node_launch_plan(
            &json!({"program": "a.js", "args": "bad"}),
            "/tmp/project",
            &adapter()
        )
        .is_err());
    }

    #[test]
    fn appends_node_options_without_dropping_existing_values() {
        assert_eq!(append_node_options(None), "--inspect-brk=127.0.0.1:0");
        assert_eq!(
            append_node_options(Some("  --trace-warnings ")),
            "--trace-warnings --inspect-brk=127.0.0.1:0"
        );
    }

    #[test]
    fn converts_paths_to_file_urls() {
        assert_eq!(file_url_for_path("/tmp/a b.js"), "file:///tmp/a%20b.js");
        assert_eq!(file_url_for_path("/tmp/app.js"), "file:///tmp/app.js");
        assert_eq!(
            url_to_path("file:///tmp/a%20b.js").as_deref(),
            Some("/tmp/a b.js")
        );
        assert_eq!(url_to_path("node:internal/modules"), None);
    }

    #[test]
    fn maps_paused_reasons_to_entry_breakpoint_step_exception() {
        assert_eq!(map_paused_reason("Break on start", false, true), "entry");
        assert_eq!(map_paused_reason("other", false, true), "entry");
        assert_eq!(map_paused_reason("other", true, false), "breakpoint");
        assert_eq!(map_paused_reason("breakpoint", false, false), "breakpoint");
        assert_eq!(map_paused_reason("exception", false, false), "exception");
        assert_eq!(map_paused_reason("step", false, false), "step");
        assert_eq!(map_paused_reason("other", false, false), "step");
    }

    #[test]
    fn previews_remote_values() {
        assert_eq!(
            preview_remote_object(&json!({"unserializableValue": "NaN"})),
            "NaN"
        );
        assert_eq!(
            preview_remote_object(&json!({"description": "Object"})),
            "Object"
        );
        assert_eq!(
            preview_remote_object(
                &json!({"description": "Array(3)", "preview": {"overflow": true}})
            ),
            "Array(3)…"
        );
        assert_eq!(preview_remote_object(&json!({"value": "hi"})), "hi");
    }
}
