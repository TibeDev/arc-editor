use std::process::{Child, ChildStdout, Stdio};
use std::time::{Duration, Instant};

use serde_json::Value;

use super::ids::iso_now;
use super::jsonrpc::{IdStyle, StdioClient};
use super::provider_process::{log_timing, strip_foreign_credentials, StderrTail};

const REQUEST_TIMEOUT: Duration = Duration::from_secs(30);

#[derive(Clone)]
pub struct CodexClient {
    rpc: StdioClient,
}

pub struct SpawnedCodex {
    pub client: CodexClient,
    pub child: Child,
    pub stdout: ChildStdout,
    pub version: String,
    pub binary: String,
    pub pid: u32,
    pub managed_id: Option<u64>,
    pub stderr: StderrTail,
    pub started_at: String,
}

pub fn spawn(
    binary: &std::path::Path,
    processes: &crate::process::ProcessManager,
) -> Result<SpawnedCodex, String> {
    let started = Instant::now();
    let version = super::provider_process::read_version(binary)?;
    log_timing("version", "codex", started);
    let started = Instant::now();
    let mut command = crate::external_command(&binary.to_string_lossy());
    command
        .arg("app-server")
        .arg("--listen")
        .arg("stdio://")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    strip_foreign_credentials(&mut command);
    let mut child = command
        .spawn()
        .map_err(|error| format!("Could not start Codex: {error}"))?;
    let pid = child.id();
    let managed_id = processes.register("agent:codex", pid);
    let stdin = child
        .stdin
        .take()
        .ok_or_else(|| "Could not open Codex stdin.".to_string())?;
    let stdout = child
        .stdout
        .take()
        .ok_or_else(|| "Could not read Codex output.".to_string())?;
    let stderr = StderrTail::capture(child.stderr.take());
    log_timing("spawn", "codex", started);
    Ok(SpawnedCodex {
        client: CodexClient {
            rpc: StdioClient::new(stdin, IdStyle::Number, "Codex", "Codex"),
        },
        child,
        stdout,
        version,
        binary: binary.to_string_lossy().into_owned(),
        pid,
        managed_id,
        stderr,
        started_at: iso_now(),
    })
}

#[cfg(test)]
impl CodexClient {
    pub(crate) fn test_client() -> (Self, std::sync::Arc<std::sync::Mutex<Vec<u8>>>) {
        let (rpc, output) = super::jsonrpc::test_client(IdStyle::Number, "Codex", "Codex");
        (Self { rpc }, output)
    }
}

impl CodexClient {
    pub fn request(&self, method: &str, params: Value) -> Result<Value, String> {
        let response = self.rpc.request(method, params, Some(REQUEST_TIMEOUT))?;
        if let Some(error) = response.get("error") {
            Err(format!("Codex {method} failed: {error}"))
        } else {
            Ok(response.get("result").cloned().unwrap_or(Value::Null))
        }
    }

    pub fn notify(&self, method: &str, params: Value) -> Result<(), String> {
        self.rpc.notify(method, params)
    }

    pub fn reply(&self, request_id: &Value, result: Value) -> Result<(), String> {
        self.rpc.reply(request_id, result)
    }

    pub fn rpc(&self) -> &StdioClient {
        &self.rpc
    }
}
