use std::collections::HashMap;
use std::io::{BufRead, BufReader, Read, Write};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::mpsc::{channel, Sender};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde_json::{json, Value};

use crate::sync::MutexExt;

/// How request ids look on the wire. Codex expects numbers, ACP strings.
#[derive(Clone, Copy)]
pub enum IdStyle {
    Number,
    String,
}

/// Newline-delimited JSON-RPC 2.0 over a child's stdin. Responses come back
/// through [`read_loop`], which resolves the matching pending request.
#[derive(Clone)]
pub struct StdioClient {
    stdin: Arc<Mutex<Box<dyn Write + Send>>>,
    pending: Arc<Mutex<HashMap<String, Sender<Value>>>>,
    next_id: Arc<AtomicU64>,
    ids: IdStyle,
    /// Protocol name used in error messages ("Codex", "ACP").
    name: &'static str,
    /// What a failed write could not reach ("Codex", "the ACP provider").
    peer: &'static str,
}

impl StdioClient {
    pub fn new(
        stdin: impl Write + Send + 'static,
        ids: IdStyle,
        name: &'static str,
        peer: &'static str,
    ) -> Self {
        Self {
            stdin: Arc::new(Mutex::new(Box::new(stdin))),
            pending: Arc::new(Mutex::new(HashMap::new())),
            next_id: Arc::new(AtomicU64::new(1)),
            ids,
            name,
            peer,
        }
    }

    /// Sends a request and returns the whole response frame. With a timeout the
    /// request is dropped from the pending table when it expires; without one it
    /// waits until the response arrives or the connection closes.
    pub fn request(
        &self,
        method: &str,
        params: Value,
        timeout: Option<Duration>,
    ) -> Result<Value, String> {
        let number = self.next_id.fetch_add(1, Ordering::Relaxed);
        let key = number.to_string();
        let id = match self.ids {
            IdStyle::Number => Value::from(number),
            IdStyle::String => Value::String(key.clone()),
        };
        let (sender, receiver) = channel();
        self.pending.lock_or_recover().insert(key.clone(), sender);
        self.write(json!({
            "jsonrpc": "2.0",
            "id": id,
            "method": method,
            "params": params,
        }))?;
        let name = self.name;
        match timeout {
            Some(timeout) => receiver.recv_timeout(timeout).map_err(|_| {
                self.pending.lock_or_recover().remove(&key);
                format!("{name} {method} timed out.")
            }),
            None => receiver
                .recv()
                .map_err(|_| format!("{name} {method} connection closed.")),
        }
    }

    pub fn notify(&self, method: &str, params: Value) -> Result<(), String> {
        self.write(json!({ "jsonrpc": "2.0", "method": method, "params": params }))
    }

    pub fn reply(&self, request_id: &Value, result: Value) -> Result<(), String> {
        self.write(json!({ "jsonrpc": "2.0", "id": request_id, "result": result }))
    }

    pub fn reply_error(&self, request_id: &Value, code: i64, message: &str) -> Result<(), String> {
        self.write(json!({
            "jsonrpc": "2.0",
            "id": request_id,
            "error": { "code": code, "message": message }
        }))
    }

    fn write(&self, value: Value) -> Result<(), String> {
        let line = serde_json::to_string(&value)
            .map_err(|error| format!("Could not encode {} message: {error}", self.name))?;
        let mut stdin = self.stdin.lock_or_recover();
        stdin
            .write_all(line.as_bytes())
            .and_then(|_| stdin.write_all(b"\n"))
            .and_then(|_| stdin.flush())
            .map_err(|error| format!("Could not write to {}: {error}", self.peer))
    }

    fn dispatch_response(&self, value: &Value) -> bool {
        let key = match (self.ids, value.get("id")) {
            (IdStyle::Number, Some(id)) => id.as_u64().map(|number| number.to_string()),
            (IdStyle::String, Some(Value::String(text))) => Some(text.clone()),
            (IdStyle::String, Some(Value::Number(number))) => Some(number.to_string()),
            _ => None,
        };
        let Some(key) = key else {
            return false;
        };
        let sender = self.pending.lock_or_recover().remove(&key);
        if let Some(sender) = sender {
            let _ = sender.send(value.clone());
            true
        } else {
            false
        }
    }

    /// Answers every waiting request with a disconnect error.
    pub fn fail_pending(&self) {
        fail_all(&self.pending, self.name);
    }
}

#[cfg(test)]
struct CapturedWriter(Arc<Mutex<Vec<u8>>>);

#[cfg(test)]
impl Write for CapturedWriter {
    fn write(&mut self, buf: &[u8]) -> std::io::Result<usize> {
        self.0.lock_or_recover().extend_from_slice(buf);
        Ok(buf.len())
    }

    fn flush(&mut self) -> std::io::Result<()> {
        Ok(())
    }
}

#[cfg(test)]
pub(crate) fn test_client(
    ids: IdStyle,
    name: &'static str,
    peer: &'static str,
) -> (StdioClient, Arc<Mutex<Vec<u8>>>) {
    let output = Arc::new(Mutex::new(Vec::new()));
    let client = StdioClient::new(CapturedWriter(output.clone()), ids, name, peer);
    (client, output)
}

fn fail_all(pending: &Mutex<HashMap<String, Sender<Value>>>, name: &str) {
    let mut pending = pending.lock_or_recover();
    for (_, sender) in pending.drain() {
        let _ = sender.send(json!({
            "error": { "code": -32000, "message": format!("{name} provider disconnected.") }
        }));
    }
}

/// Reads frames from `stdout` until EOF, skipping lines that are not JSON.
/// Responses resolve `client`'s pending requests; requests (with an id) and
/// notifications go to their handlers. Pending requests fail at EOF.
pub fn read_loop(
    client: &StdioClient,
    stdout: impl Read,
    mut on_request: impl FnMut(&Value),
    mut on_notification: impl FnMut(&Value),
) {
    for line in BufReader::new(stdout).lines().map_while(Result::ok) {
        let Ok(value) = serde_json::from_str::<Value>(&line) else {
            continue;
        };
        if value.get("method").and_then(Value::as_str).is_some() {
            if value.get("id").is_some() {
                on_request(&value);
            } else {
                on_notification(&value);
            }
        } else {
            client.dispatch_response(&value);
        }
    }
    client.fail_pending();
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn encodes_jsonrpc_lines() {
        let value = json!({"jsonrpc":"2.0","id":1,"method":"initialize","params":{}});
        let line = serde_json::to_string(&value).unwrap();
        assert!(line.contains("\"method\":\"initialize\""));
        assert!(!line.contains('\n'));
    }

    #[test]
    fn fail_all_answers_pending_requests_with_an_error() {
        let pending = Mutex::new(HashMap::new());
        let (sender, receiver) = channel();
        pending.lock().unwrap().insert("1".to_string(), sender);
        fail_all(&pending, "Codex");
        let response = receiver.try_recv().unwrap();
        assert_eq!(response["error"]["code"], -32000);
        assert_eq!(response["error"]["message"], "Codex provider disconnected.");
        assert!(pending.lock().unwrap().is_empty());
    }
}
