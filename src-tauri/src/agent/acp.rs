use std::process::{Child, ChildStdout, Stdio};
use std::time::{Duration, Instant};

use serde_json::{json, Value};

use super::ids::iso_now;
use super::jsonrpc::{IdStyle, StdioClient};
use super::provider_process::{log_timing, strip_foreign_credentials, StderrTail};

const REQUEST_TIMEOUT: Duration = Duration::from_secs(60);
const INITIALIZE_TIMEOUT: Duration = Duration::from_secs(180);

#[derive(Clone)]
pub struct AcpClient {
    rpc: StdioClient,
}

pub struct SpawnedAcp {
    pub client: AcpClient,
    pub child: Child,
    pub stdout: ChildStdout,
    pub managed_id: Option<u64>,
    pub stderr: StderrTail,
    pub started_at: String,
}

pub fn spawn(
    driver: &str,
    binary: &std::path::Path,
    args: &[String],
    env: &[(String, String)],
    processes: &crate::process::ProcessManager,
) -> Result<SpawnedAcp, String> {
    let started = Instant::now();
    let mut command = crate::external_command(&binary.to_string_lossy());
    command
        .args(args)
        .envs(env.iter().cloned())
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    strip_foreign_credentials(&mut command);
    let mut child = command
        .spawn()
        .map_err(|error| format!("Could not start the ACP provider: {error}"))?;
    let managed_id = processes.register("agent:acp", child.id());
    let stdin = child
        .stdin
        .take()
        .ok_or_else(|| "Could not open the ACP provider stdin.".to_string())?;
    let stdout = child
        .stdout
        .take()
        .ok_or_else(|| "Could not read the ACP provider output.".to_string())?;
    let stderr = StderrTail::capture(child.stderr.take());
    log_timing("spawn", driver, started);
    Ok(SpawnedAcp {
        client: AcpClient {
            rpc: StdioClient::new(stdin, IdStyle::String, "ACP", "the ACP provider"),
        },
        child,
        stdout,
        managed_id,
        stderr,
        started_at: iso_now(),
    })
}

pub fn client_capabilities() -> Value {
    json!({
        "fs": { "readTextFile": false, "writeTextFile": false },
        "terminal": false,
        "auth": { "terminal": false },
        "elicitation": { "form": {} },
        "subagents": {}
    })
}

#[cfg(test)]
impl AcpClient {
    pub(crate) fn test_client() -> (Self, std::sync::Arc<std::sync::Mutex<Vec<u8>>>) {
        let (rpc, output) = super::jsonrpc::test_client(IdStyle::String, "ACP", "the ACP provider");
        (Self { rpc }, output)
    }
}

impl AcpClient {
    pub fn initialize(&self) -> Result<Value, String> {
        self.request_with_timeout(
            "initialize",
            json!({
                "protocolVersion": 1,
                "clientCapabilities": client_capabilities(),
                "clientInfo": { "name": "Arc", "version": env!("CARGO_PKG_VERSION") }
            }),
            INITIALIZE_TIMEOUT,
        )
    }

    pub fn request(&self, method: &str, params: Value) -> Result<Value, String> {
        self.request_with_timeout(method, params, REQUEST_TIMEOUT)
    }

    pub fn request_wait(&self, method: &str, params: Value) -> Result<Value, String> {
        let response = self.rpc.request(method, params, None)?;
        response_result(method, response)
    }

    fn request_with_timeout(
        &self,
        method: &str,
        params: Value,
        timeout: Duration,
    ) -> Result<Value, String> {
        let response = self.rpc.request(method, params, Some(timeout))?;
        response_result(method, response)
    }

    pub fn notify(&self, method: &str, params: Value) -> Result<(), String> {
        self.rpc.notify(method, params)
    }

    pub fn reply(&self, request_id: &Value, result: Value) -> Result<(), String> {
        self.rpc.reply(request_id, result)
    }

    pub fn reply_error(&self, request_id: &Value, code: i64, message: &str) -> Result<(), String> {
        self.rpc.reply_error(request_id, code, message)
    }

    pub fn fail_pending(&self) {
        self.rpc.fail_pending();
    }

    pub fn rpc(&self) -> &StdioClient {
        &self.rpc
    }
}

pub fn agent_version(initialize: &Value) -> String {
    initialize
        .pointer("/agentInfo/version")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|version| !version.is_empty())
        .unwrap_or("ACP")
        .to_string()
}

fn response_result(method: &str, response: Value) -> Result<Value, String> {
    if let Some(error) = response.get("error") {
        let message = error
            .get("message")
            .and_then(Value::as_str)
            .unwrap_or("unknown error");
        Err(format!("ACP {method} failed: {message}"))
    } else {
        Ok(response.get("result").cloned().unwrap_or(Value::Null))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn advertises_form_elicitation_and_subagents() {
        let capabilities = client_capabilities();
        assert_eq!(capabilities["elicitation"]["form"], json!({}));
        assert_eq!(capabilities["subagents"], json!({}));
        assert!(capabilities["elicitation"].get("url").is_none());
    }

    #[test]
    fn reads_agent_version_from_initialize() {
        let response = json!({
            "protocolVersion": 1,
            "agentInfo": { "name": "claude-agent-acp", "version": "0.31.2" }
        });
        assert_eq!(agent_version(&response), "0.31.2");
        assert_eq!(agent_version(&json!({ "protocolVersion": 1 })), "ACP");
        assert_eq!(
            agent_version(&json!({ "agentInfo": { "version": " " } })),
            "ACP"
        );
    }

    #[test]
    fn permission_response_shape() {
        let value = json!({
            "outcome": { "outcome": "selected", "optionId": "allow_once" }
        });
        assert_eq!(value["outcome"]["optionId"], "allow_once");
    }
}
