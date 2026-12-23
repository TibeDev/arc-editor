mod breakpoints;
mod dap;
mod node;
mod session;

use std::collections::HashMap;
use std::sync::{Arc, Mutex};

use serde::{Deserialize, Serialize};
use serde_json::Value;
use tauri::{AppHandle, State};

use crate::process::ProcessManager;
use crate::sync::MutexExt;
use session::DebugSession;

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct DebugAdapterSpec {
    pub(crate) protocol: String,
    #[serde(default)]
    pub(crate) command: Option<String>,
    #[serde(default)]
    pub(crate) args: Vec<String>,
    #[serde(default)]
    pub(crate) cwd: Option<String>,
    #[serde(default)]
    pub(crate) env: HashMap<String, String>,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
pub(crate) struct SourceBreakpoints {
    pub(crate) source: String,
    pub(crate) lines: Vec<u32>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct DebugStartRequest {
    pub(crate) id: String,
    pub(crate) adapter: DebugAdapterSpec,
    pub(crate) configuration: Value,
    pub(crate) cwd: String,
    #[serde(default)]
    pub(crate) breakpoints: Vec<SourceBreakpoints>,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub(crate) enum DebugClientRequest {
    Continue,
    Pause,
    StepOver,
    StepInto,
    StepOut,
    Evaluate {
        expression: String,
        #[serde(default, rename = "frameId")]
        frame_id: Option<u64>,
    },
    SetBreakpoints {
        source: String,
        lines: Vec<u32>,
    },
    Scopes {
        #[serde(rename = "frameId")]
        frame_id: u64,
    },
    Variables {
        #[serde(rename = "variablesReference")]
        variables_reference: u32,
    },
    ResolveFrame {
        #[serde(rename = "frameId")]
        frame_id: u64,
    },
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(tag = "type", rename_all = "camelCase")]
pub(crate) enum DebugResponse {
    Ok,
    Evaluate {
        result: String,
        #[serde(rename = "variablesReference")]
        variables_reference: u32,
    },
    Scopes {
        scopes: Vec<Scope>,
    },
    Variables {
        variables: Vec<Variable>,
    },
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub(crate) struct StackFrame {
    pub(crate) id: u64,
    pub(crate) name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) source: Option<String>,
    pub(crate) line: u32,
    pub(crate) column: u32,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Scope {
    pub(crate) name: String,
    #[serde(rename = "variablesReference")]
    pub(crate) variables_reference: u32,
    pub(crate) expensive: bool,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Variable {
    pub(crate) name: String,
    pub(crate) value: String,
    #[serde(default, rename = "type", skip_serializing_if = "Option::is_none")]
    pub(crate) r#type: Option<String>,
    #[serde(rename = "variablesReference")]
    pub(crate) variables_reference: u32,
}

#[derive(Clone, Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub(crate) struct BreakpointVerification {
    pub(crate) source: String,
    pub(crate) line: u32,
    pub(crate) verified: bool,
}

#[derive(Clone, Debug, Serialize)]
pub(crate) struct DebugSessionInfo {
    pub(crate) id: String,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct DebugStateEvent {
    pub(crate) id: String,
    pub(crate) status: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) exit_code: Option<i32>,
}

#[derive(Clone, Debug, Serialize)]
pub(crate) struct DebugOutputEvent {
    pub(crate) id: String,
    pub(crate) category: String,
    pub(crate) text: String,
}

#[derive(Clone, Debug, Serialize)]
pub(crate) struct DebugPaused {
    pub(crate) id: String,
    pub(crate) reason: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) description: Option<String>,
    pub(crate) frames: Vec<StackFrame>,
}

#[derive(Clone, Debug, Serialize)]
pub(crate) struct DebugResumed {
    pub(crate) id: String,
}

#[derive(Clone, Debug, Serialize)]
pub(crate) struct DebugBreakpointsEvent {
    pub(crate) id: String,
    pub(crate) verified: Vec<BreakpointVerification>,
}

#[derive(Default)]
pub(crate) struct DebugState(pub(crate) Mutex<DebugSessions>);

#[derive(Default)]
pub(crate) struct DebugSessions {
    pub(crate) active: HashMap<String, Arc<DebugSession>>,
}

impl Drop for DebugState {
    fn drop(&mut self) {
        let Ok(sessions) = self.0.get_mut() else {
            return;
        };
        let active: Vec<Arc<DebugSession>> = sessions
            .active
            .drain()
            .map(|(_, session)| session)
            .collect();
        for session in active {
            session.protocol.disconnect();
            session.protocol.stop(false);
        }
    }
}

fn active_session(state: &State<'_, DebugState>, id: &str) -> Result<Arc<DebugSession>, String> {
    state
        .0
        .lock_or_recover()
        .active
        .get(id)
        .cloned()
        .ok_or_else(|| format!("Debug session {id} is not running."))
}

#[tauri::command(async)]
pub(crate) fn debug_start(
    app: AppHandle,
    state: State<'_, DebugState>,
    processes: State<'_, ProcessManager>,
    request: DebugStartRequest,
) -> Result<DebugSessionInfo, String> {
    let existing: Vec<Arc<DebugSession>> = {
        let mut sessions = state.0.lock_or_recover();
        sessions
            .active
            .drain()
            .map(|(_, session)| session)
            .collect()
    };
    for session in existing {
        session.stop(true);
    }
    let id = request.id.clone();
    let session = Arc::new(DebugSession::start(app, &processes, request)?);
    state.0.lock_or_recover().active.insert(id.clone(), session);
    Ok(DebugSessionInfo { id })
}

#[tauri::command(async)]
pub(crate) fn debug_stop(state: State<'_, DebugState>, id: String) -> Result<(), String> {
    let session = state
        .0
        .lock_or_recover()
        .active
        .remove(&id)
        .ok_or_else(|| format!("Debug session {id} is not running."))?;
    session.stop(true);
    Ok(())
}

#[tauri::command(async)]
pub(crate) fn debug_restart(
    app: AppHandle,
    state: State<'_, DebugState>,
    processes: State<'_, ProcessManager>,
    id: String,
) -> Result<(), String> {
    let session = state
        .0
        .lock_or_recover()
        .active
        .remove(&id)
        .ok_or_else(|| format!("Debug session {id} is not running."))?;
    let request = session.current_request();
    session.stop(false);
    drop(session);
    let next = Arc::new(DebugSession::start(app, &processes, request)?);
    state.0.lock_or_recover().active.insert(id, next);
    Ok(())
}

#[tauri::command(async)]
pub(crate) fn debug_request(
    state: State<'_, DebugState>,
    id: String,
    request: DebugClientRequest,
) -> Result<DebugResponse, String> {
    let session = active_session(&state, &id)?;
    match request {
        DebugClientRequest::Continue => {
            session.protocol.continue_()?;
            Ok(DebugResponse::Ok)
        }
        DebugClientRequest::Pause => {
            session.protocol.pause()?;
            Ok(DebugResponse::Ok)
        }
        DebugClientRequest::StepOver => {
            session.protocol.step_over()?;
            Ok(DebugResponse::Ok)
        }
        DebugClientRequest::StepInto => {
            session.protocol.step_into()?;
            Ok(DebugResponse::Ok)
        }
        DebugClientRequest::StepOut => {
            session.protocol.step_out()?;
            Ok(DebugResponse::Ok)
        }
        DebugClientRequest::Evaluate {
            expression,
            frame_id,
        } => session.protocol.evaluate(&expression, frame_id),
        DebugClientRequest::SetBreakpoints { source, lines } => {
            session.update_breakpoints(&source, &lines);
            session.protocol.set_breakpoints(&source, &lines)?;
            Ok(DebugResponse::Ok)
        }
        DebugClientRequest::Scopes { frame_id } => Ok(DebugResponse::Scopes {
            scopes: session.protocol.scopes(frame_id)?,
        }),
        DebugClientRequest::Variables {
            variables_reference,
        } => Ok(DebugResponse::Variables {
            variables: session.protocol.variables(variables_reference)?,
        }),
        DebugClientRequest::ResolveFrame { frame_id } => {
            session.protocol.resolve_frame(frame_id)?;
            Ok(DebugResponse::Ok)
        }
    }
}

#[tauri::command(async)]
pub(crate) fn debug_breakpoints_load(
    app: AppHandle,
    workspace: String,
) -> Result<Vec<SourceBreakpoints>, String> {
    let data_dir = breakpoints::app_data_dir(&app)?;
    breakpoints::load(&data_dir, &workspace)
}

#[tauri::command(async)]
pub(crate) fn debug_breakpoints_save(
    app: AppHandle,
    workspace: String,
    breakpoints: Vec<SourceBreakpoints>,
) -> Result<(), String> {
    let data_dir = breakpoints::app_data_dir(&app)?;
    breakpoints::save(&data_dir, &workspace, breakpoints)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn deserializes_tagged_client_requests() {
        let continue_request: DebugClientRequest =
            serde_json::from_str(r#"{"type":"continue"}"#).unwrap();
        assert!(matches!(continue_request, DebugClientRequest::Continue));
        let evaluate: DebugClientRequest =
            serde_json::from_str(r#"{"type":"evaluate","expression":"a + 1","frameId":7}"#)
                .unwrap();
        match evaluate {
            DebugClientRequest::Evaluate {
                expression,
                frame_id,
            } => {
                assert_eq!(expression, "a + 1");
                assert_eq!(frame_id, Some(7));
            }
            _ => panic!("expected evaluate"),
        }
        let scopes: DebugClientRequest =
            serde_json::from_str(r#"{"type":"scopes","frameId":3}"#).unwrap();
        assert!(matches!(scopes, DebugClientRequest::Scopes { frame_id: 3 }));
        let variables: DebugClientRequest =
            serde_json::from_str(r#"{"type":"variables","variablesReference":9}"#).unwrap();
        assert!(matches!(
            variables,
            DebugClientRequest::Variables {
                variables_reference: 9
            }
        ));
        let set: DebugClientRequest =
            serde_json::from_str(r#"{"type":"setBreakpoints","source":"/tmp/a.js","lines":[1,4]}"#)
                .unwrap();
        match set {
            DebugClientRequest::SetBreakpoints { source, lines } => {
                assert_eq!(source, "/tmp/a.js");
                assert_eq!(lines, vec![1, 4]);
            }
            _ => panic!("expected setBreakpoints"),
        }
        let resolve: DebugClientRequest =
            serde_json::from_str(r#"{"type":"resolveFrame","frameId":2}"#).unwrap();
        assert!(matches!(
            resolve,
            DebugClientRequest::ResolveFrame { frame_id: 2 }
        ));
    }

    #[test]
    fn serializes_responses_and_events_as_camel_case() {
        let response = DebugResponse::Evaluate {
            result: "42".to_string(),
            variables_reference: 5,
        };
        let json = serde_json::to_value(&response).unwrap();
        assert_eq!(
            json,
            serde_json::json!({"type":"evaluate","result":"42","variablesReference":5})
        );
        let scopes = DebugResponse::Scopes {
            scopes: vec![Scope {
                name: "Local".to_string(),
                variables_reference: 1,
                expensive: false,
            }],
        };
        assert_eq!(
            serde_json::to_value(&scopes).unwrap(),
            serde_json::json!({"type":"scopes","scopes":[{"name":"Local","variablesReference":1,"expensive":false}]})
        );
        let frame = StackFrame {
            id: 1,
            name: "main".to_string(),
            source: Some("/tmp/app.js".to_string()),
            line: 3,
            column: 2,
        };
        let json = serde_json::to_value(&frame).unwrap();
        assert_eq!(
            json,
            serde_json::json!({"id":1,"name":"main","source":"/tmp/app.js","line":3,"column":2})
        );
        let state = DebugStateEvent {
            id: "s".to_string(),
            status: "stopped".to_string(),
            exit_code: Some(1),
        };
        assert_eq!(
            serde_json::to_value(&state).unwrap(),
            serde_json::json!({"id":"s","status":"stopped","exitCode":1})
        );
    }

    #[test]
    fn serializes_start_request_round_trip() {
        let request = DebugStartRequest {
            id: "debug-1".to_string(),
            adapter: DebugAdapterSpec {
                protocol: "node-inspector".to_string(),
                command: None,
                args: vec![],
                cwd: None,
                env: HashMap::new(),
            },
            configuration: serde_json::json!({"type":"node","program":"/tmp/app.js"}),
            cwd: "/tmp".to_string(),
            breakpoints: vec![SourceBreakpoints {
                source: "/tmp/app.js".to_string(),
                lines: vec![2],
            }],
        };
        let text = serde_json::to_string(&request).unwrap();
        let parsed: DebugStartRequest = serde_json::from_str(&text).unwrap();
        assert_eq!(parsed.id, "debug-1");
        assert_eq!(parsed.adapter.protocol, "node-inspector");
        assert_eq!(parsed.breakpoints[0].lines, vec![2]);
    }
}
