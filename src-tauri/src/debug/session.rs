use std::collections::HashMap;
use std::sync::mpsc::{sync_channel, RecvTimeoutError, SyncSender};
use std::sync::Mutex;
use std::thread;
use std::time::Duration;

use tauri::{AppHandle, Emitter, Manager};

use crate::process::ProcessManager;
use crate::sync::MutexExt;

use super::{
    BreakpointVerification, DebugBreakpointsEvent, DebugOutputEvent, DebugPaused, DebugResponse,
    DebugResumed, DebugStartRequest, DebugState, DebugStateEvent, Scope, SourceBreakpoints,
    StackFrame, Variable,
};

pub(crate) trait DebugProtocol: Send + Sync {
    fn continue_(&self) -> Result<(), String>;
    fn pause(&self) -> Result<(), String>;
    fn step_over(&self) -> Result<(), String>;
    fn step_into(&self) -> Result<(), String>;
    fn step_out(&self) -> Result<(), String>;
    fn evaluate(&self, expression: &str, frame_id: Option<u64>) -> Result<DebugResponse, String>;
    fn scopes(&self, frame_id: u64) -> Result<Vec<Scope>, String>;
    fn variables(&self, variables_reference: u32) -> Result<Vec<Variable>, String>;
    fn resolve_frame(&self, frame_id: u64) -> Result<(), String>;
    fn set_breakpoints(&self, source: &str, lines: &[u32]) -> Result<(), String>;
    fn disconnect(&self);
    fn stop(&self, emit_state: bool);
}

pub(crate) struct DebugSession {
    pub(crate) request: DebugStartRequest,
    pub(crate) protocol: Box<dyn DebugProtocol>,
    pub(crate) breakpoints: Mutex<HashMap<String, Vec<u32>>>,
}

impl DebugSession {
    pub(crate) fn start(
        app: AppHandle,
        processes: &ProcessManager,
        request: DebugStartRequest,
    ) -> Result<Self, String> {
        let breakpoints: HashMap<String, Vec<u32>> = request
            .breakpoints
            .iter()
            .map(|entry| (entry.source.clone(), entry.lines.clone()))
            .collect();
        let (protocol, _managed): (Box<dyn DebugProtocol>, Option<u64>) =
            match request.adapter.protocol.as_str() {
                "node-inspector" => {
                    let (protocol, managed) =
                        super::node::NodeProtocol::start(app, processes, &request)?;
                    (Box::new(protocol), managed)
                }
                "dap" => {
                    let (protocol, managed) =
                        super::dap::DapProtocol::start(app, processes, &request)?;
                    (Box::new(protocol), managed)
                }
                other => return Err(format!("Unsupported debug protocol: {other}")),
            };
        Ok(Self {
            request,
            protocol,
            breakpoints: Mutex::new(breakpoints),
        })
    }

    pub(crate) fn current_request(&self) -> DebugStartRequest {
        let mut request = self.request.clone();
        let breakpoints = self.breakpoints.lock_or_recover();
        request.breakpoints = breakpoints
            .iter()
            .map(|(source, lines)| SourceBreakpoints {
                source: source.clone(),
                lines: lines.clone(),
            })
            .collect();
        request
    }

    pub(crate) fn update_breakpoints(&self, source: &str, lines: &[u32]) {
        let mut breakpoints = self.breakpoints.lock_or_recover();
        if lines.is_empty() {
            breakpoints.remove(source);
        } else {
            let mut lines = lines.to_vec();
            lines.sort_unstable();
            lines.dedup();
            breakpoints.insert(source.to_string(), lines);
        }
    }

    pub(crate) fn stop(&self, emit_state: bool) {
        self.protocol.disconnect();
        self.protocol.stop(emit_state);
    }
}

pub(crate) fn stop_managed(app: &AppHandle, managed: Option<u64>, grace: Duration) {
    let Some(id) = managed else { return };
    if let Some(processes) = app.try_state::<ProcessManager>() {
        processes.stop(id, grace);
    }
}

pub(crate) fn unregister_managed(app: &AppHandle, managed: Option<u64>) {
    let Some(id) = managed else { return };
    if let Some(processes) = app.try_state::<ProcessManager>() {
        processes.unregister(id);
    }
}

pub(crate) fn remove_active_session(app: &AppHandle, id: &str) {
    if let Some(state) = app.try_state::<DebugState>() {
        state.0.lock_or_recover().active.remove(id);
    }
}

pub(crate) fn emit_state(app: &AppHandle, id: &str, status: &str, exit_code: Option<i32>) {
    let _ = app.emit(
        "debug:state",
        DebugStateEvent {
            id: id.to_string(),
            status: status.to_string(),
            exit_code,
        },
    );
}

pub(crate) fn emit_paused(
    app: &AppHandle,
    id: &str,
    reason: &str,
    description: Option<String>,
    frames: Vec<StackFrame>,
) {
    let _ = app.emit(
        "debug:paused",
        DebugPaused {
            id: id.to_string(),
            reason: reason.to_string(),
            description,
            frames,
        },
    );
}

pub(crate) fn emit_resumed(app: &AppHandle, id: &str) {
    let _ = app.emit("debug:resumed", DebugResumed { id: id.to_string() });
}

pub(crate) fn emit_breakpoints(app: &AppHandle, id: &str, verified: Vec<BreakpointVerification>) {
    let _ = app.emit(
        "debug:breakpoints",
        DebugBreakpointsEvent {
            id: id.to_string(),
            verified,
        },
    );
}

struct OutputChunk {
    category: String,
    text: String,
}

pub(crate) struct OutputBatcher {
    sender: Mutex<SyncSender<OutputChunk>>,
}

impl OutputBatcher {
    pub(crate) fn new(app: AppHandle, id: String) -> Self {
        let (sender, receiver) = sync_channel::<OutputChunk>(512);
        thread::spawn(move || {
            let mut pending: Vec<OutputChunk> = Vec::new();
            let mut pending_bytes = 0usize;
            let flush = |pending: &mut Vec<OutputChunk>, pending_bytes: &mut usize| {
                if pending.is_empty() {
                    return;
                }
                let mut combined: Vec<OutputChunk> = Vec::new();
                for chunk in pending.drain(..) {
                    if let Some(last) = combined.last_mut() {
                        if last.category == chunk.category {
                            last.text.push_str(&chunk.text);
                            continue;
                        }
                    }
                    combined.push(chunk);
                }
                *pending_bytes = 0;
                for chunk in combined {
                    let _ = app.emit(
                        "debug:output",
                        DebugOutputEvent {
                            id: id.clone(),
                            category: chunk.category,
                            text: chunk.text,
                        },
                    );
                }
            };
            loop {
                match receiver.recv_timeout(Duration::from_millis(50)) {
                    Ok(chunk) => {
                        pending_bytes += chunk.text.len();
                        pending.push(chunk);
                        if pending_bytes >= 32 * 1024 {
                            flush(&mut pending, &mut pending_bytes);
                        }
                    }
                    Err(RecvTimeoutError::Timeout) => flush(&mut pending, &mut pending_bytes),
                    Err(RecvTimeoutError::Disconnected) => {
                        flush(&mut pending, &mut pending_bytes);
                        break;
                    }
                }
            }
        });
        Self {
            sender: Mutex::new(sender),
        }
    }

    pub(crate) fn send(&self, category: &str, text: impl Into<String>) {
        let text = text.into();
        if text.is_empty() {
            return;
        }
        let _ = self.sender.lock_or_recover().send(OutputChunk {
            category: category.to_string(),
            text,
        });
    }
}
