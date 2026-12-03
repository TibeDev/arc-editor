use std::collections::{HashMap, HashSet};
use std::io::{BufRead, BufReader};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::Sender;
use std::sync::OnceLock;
use std::thread;
use std::time::{Duration, Instant};

use serde_json::{json, Value};

use super::ids::{base64, percent_encode_path};
use super::permissions::{supervised_ruleset, supervised_ruleset_v2};
use super::types::{AgentModel, AgentModelRef, AgentOption, ProviderCommand, ProviderSkill};

const CONNECT_TIMEOUT: Duration = Duration::from_secs(5);
const REQUEST_READ_TIMEOUT: Duration = Duration::from_secs(60);
const STREAM_READ_TIMEOUT: Duration = Duration::from_secs(30);

fn request_agent() -> &'static ureq::Agent {
    static AGENT: OnceLock<ureq::Agent> = OnceLock::new();
    AGENT.get_or_init(|| {
        ureq::AgentBuilder::new()
            .timeout_connect(CONNECT_TIMEOUT)
            .timeout_read(REQUEST_READ_TIMEOUT)
            .build()
    })
}

fn stream_agent() -> &'static ureq::Agent {
    static AGENT: OnceLock<ureq::Agent> = OnceLock::new();
    AGENT.get_or_init(|| {
        ureq::AgentBuilder::new()
            .timeout_connect(CONNECT_TIMEOUT)
            .timeout_read(STREAM_READ_TIMEOUT)
            .build()
    })
}

fn is_timeout(error: &std::io::Error) -> bool {
    matches!(
        error.kind(),
        std::io::ErrorKind::TimedOut | std::io::ErrorKind::WouldBlock
    )
}

#[derive(Clone)]
pub enum StreamMessage {
    Event(Value),
    Disconnected,
}

/// Connection to a running OpenCode server plus the API generation it speaks.
#[derive(Clone)]
pub struct Api {
    pub port: u16,
    pub password: String,
    pub major: u64,
}

impl Api {
    pub fn new(port: u16, password: &str, version: &str) -> Self {
        let major = version
            .trim()
            .trim_start_matches(['v', 'V'])
            .split('.')
            .next()
            .and_then(|value| value.parse().ok())
            .unwrap_or(1);
        Self {
            port,
            password: password.to_string(),
            major,
        }
    }

    pub fn v2(&self) -> bool {
        self.major >= 2
    }

    /// 1.x routes sit at the root, 2.x moved them under `/api`.
    fn path(&self, path: &str) -> String {
        if self.v2() {
            format!("/api{path}")
        } else {
            path.to_string()
        }
    }
}

fn auth_header(password: &str) -> String {
    format!(
        "Basic {}",
        base64(format!("opencode:{password}").as_bytes())
    )
}

fn url(port: u16, path: &str, directory: Option<&str>) -> String {
    match directory {
        Some(directory) if !directory.is_empty() => format!(
            "http://127.0.0.1:{port}{path}{}directory={}",
            if path.contains('?') { '&' } else { '?' },
            percent_encode_path(directory)
        ),
        _ => format!("http://127.0.0.1:{port}{path}"),
    }
}

pub fn request(
    api: &Api,
    method: &str,
    path: &str,
    directory: Option<&str>,
    body: Option<Value>,
) -> Result<Value, String> {
    let target = url(api.port, path, directory);
    let auth = auth_header(&api.password);
    let body = serde_json::to_string(&body.unwrap_or(Value::Null))
        .map_err(|error| format!("Could not encode request for {path}: {error}"))?;
    let agent = request_agent();
    let response = match method {
        "GET" => agent.get(&target).set("Authorization", &auth).call(),
        "DELETE" => agent.delete(&target).set("Authorization", &auth).call(),
        "PATCH" => agent
            .patch(&target)
            .set("Authorization", &auth)
            .set("Content-Type", "application/json")
            .send_string(&body),
        _ => agent
            .post(&target)
            .set("Authorization", &auth)
            .set("Content-Type", "application/json")
            .send_string(&body),
    };
    match response {
        Ok(response) => {
            let text = response.into_string().unwrap_or_default();
            if text.trim().is_empty() {
                Ok(Value::Null)
            } else {
                serde_json::from_str(&text)
                    .map_err(|error| format!("OpenCode returned invalid JSON for {path}: {error}"))
            }
        }
        Err(ureq::Error::Status(code, response)) => {
            let text = response.into_string().unwrap_or_default();
            Err(format!(
                "OpenCode {path} failed ({code}): {}",
                truncate(&text, 400)
            ))
        }
        Err(error) => Err(format!("OpenCode {path} failed: {error}")),
    }
}

fn truncate(value: &str, limit: usize) -> String {
    if value.len() <= limit {
        value.to_string()
    } else {
        format!("{}…", &value[..limit])
    }
}

pub fn health(api: &Api) -> Result<(), String> {
    let path = if api.v2() {
        "/api/info".to_string()
    } else {
        "/global/health".to_string()
    };
    request(api, "GET", &path, None, None).map(|_| ())
}

pub fn create_session(
    api: &Api,
    directory: &str,
    title: &str,
    model: Option<&AgentModelRef>,
) -> Result<String, String> {
    let mut body = if api.v2() {
        json!({
            "title": title,
            "permissions": supervised_ruleset_v2(),
            "location": { "directory": directory },
        })
    } else {
        json!({
            "title": title,
            "permission": supervised_ruleset(),
        })
    };
    if let Some(model) = model {
        body["model"] = json!({
            "providerID": model.provider_id,
            "id": model.model_id,
        });
    }
    let path = api.path("/session");
    let response = request(api, "POST", &path, Some(directory), Some(body))?;
    response
        .get("data")
        .and_then(|data| data.get("id"))
        .and_then(Value::as_str)
        .or_else(|| response.get("id").and_then(Value::as_str))
        .or_else(|| {
            response
                .get("info")
                .and_then(|info| info.get("id"))
                .and_then(Value::as_str)
        })
        .map(str::to_string)
        .ok_or_else(|| "OpenCode did not return a session id.".to_string())
}

/// 2.x keeps the model on the session, so a model switch has to be pushed to
/// the server before the next prompt.
pub fn switch_model(
    api: &Api,
    directory: &str,
    session_id: &str,
    model: Option<&AgentModelRef>,
) -> Result<(), String> {
    if !api.v2() {
        return Ok(());
    }
    let Some(model) = model else {
        return Ok(());
    };
    let path = api.path(&format!("/session/{session_id}/model"));
    request(
        api,
        "POST",
        &path,
        Some(directory),
        Some(json!({
            "model": { "providerID": model.provider_id, "id": model.model_id },
        })),
    )
    .map(|_| ())
}

pub fn send_prompt(
    api: &Api,
    directory: &str,
    session_id: &str,
    text: &str,
    model: Option<&AgentModelRef>,
) -> Result<Option<String>, String> {
    let (path, body) = if api.v2() {
        (
            format!("/api/session/{session_id}/prompt"),
            json!({ "text": text }),
        )
    } else {
        let mut body = json!({
            "parts": [{ "type": "text", "text": text }],
        });
        if let Some(model) = model {
            body["model"] = json!({
                "providerID": model.provider_id,
                "modelID": model.model_id,
            });
        }
        (format!("/session/{session_id}/prompt_async"), body)
    };
    let response = request(api, "POST", &path, Some(directory), Some(body))?;
    Ok(message_id_from(&response))
}

fn message_id_from(response: &Value) -> Option<String> {
    response
        .get("data")
        .and_then(|data| data.get("id"))
        .and_then(Value::as_str)
        .or_else(|| {
            response
                .get("info")
                .and_then(|info| info.get("id"))
                .and_then(Value::as_str)
        })
        .or_else(|| response.get("messageID").and_then(Value::as_str))
        .or_else(|| response.get("id").and_then(Value::as_str))
        .map(str::to_string)
}

pub fn abort(api: &Api, directory: &str, session_id: &str) -> Result<(), String> {
    let path = if api.v2() {
        format!("/api/session/{session_id}/interrupt")
    } else {
        format!("/session/{session_id}/abort")
    };
    request(api, "POST", &path, Some(directory), Some(json!({}))).map(|_| ())
}

pub fn delete_session(api: &Api, directory: &str, session_id: &str) -> Result<(), String> {
    let path = api.path(&format!("/session/{session_id}"));
    request(api, "DELETE", &path, Some(directory), None).map(|_| ())
}

#[derive(Clone, Debug)]
pub struct ChildSession {
    pub id: String,
    #[allow(dead_code)]
    pub parent_id: Option<String>,
    pub title: Option<String>,
    pub agent: Option<String>,
}

fn child_session(value: &Value) -> Option<ChildSession> {
    let info = value.get("info").unwrap_or(value);
    let id = info.get("id").and_then(Value::as_str)?.to_string();
    let agent = info.get("agent").and_then(|agent| {
        agent.as_str().map(str::to_string).or_else(|| {
            agent
                .get("name")
                .and_then(Value::as_str)
                .map(str::to_string)
        })
    });
    Some(ChildSession {
        id,
        parent_id: info
            .get("parentID")
            .or_else(|| info.get("parentId"))
            .and_then(Value::as_str)
            .map(str::to_string),
        title: info
            .get("title")
            .and_then(Value::as_str)
            .filter(|title| !title.trim().is_empty())
            .map(str::to_string),
        agent,
    })
}

pub fn session_children(
    api: &Api,
    directory: &str,
    parent_id: &str,
) -> Result<Vec<ChildSession>, String> {
    let (path, query_directory) = if api.v2() {
        (
            format!(
                "/api/session?parentID={}&directory={}",
                percent_encode_path(parent_id),
                percent_encode_path(directory)
            ),
            None,
        )
    } else {
        (
            format!("/session/{}/children", percent_encode_path(parent_id)),
            Some(directory),
        )
    };
    let response = request(api, "GET", &path, query_directory, None)?;
    let list = response
        .as_array()
        .or_else(|| response.get("data").and_then(Value::as_array))
        .or_else(|| response.get("children").and_then(Value::as_array))
        .cloned()
        .unwrap_or_default();
    Ok(list.iter().filter_map(child_session).collect())
}

pub fn reply_permission(
    api: &Api,
    directory: &str,
    session_id: &str,
    request_id: &str,
    decision: &str,
    feedback: Option<&str>,
) -> Result<(), String> {
    let (path, body) = if api.v2() {
        let mut body = json!({ "decision": decision });
        if let Some(feedback) = feedback.filter(|value| !value.trim().is_empty()) {
            body["message"] = json!(feedback);
        }
        (
            format!("/api/session/{session_id}/permission/{request_id}/reply"),
            body,
        )
    } else {
        let mut body = json!({ "response": decision });
        if let Some(feedback) = feedback.filter(|value| !value.trim().is_empty()) {
            body["feedback"] = json!(feedback);
        }
        (
            format!("/session/{session_id}/permissions/{request_id}"),
            body,
        )
    };
    request(api, "POST", &path, Some(directory), Some(body)).map(|_| ())
}

pub fn reply_question(
    api: &Api,
    directory: Option<&str>,
    session_id: &str,
    request_id: &str,
    answers: Value,
) -> Result<(), String> {
    let (path, body) = if api.v2() {
        (
            format!("/api/session/{session_id}/form/{request_id}/reply"),
            json!({ "answer": answers }),
        )
    } else {
        (
            format!("/question/{request_id}/reply"),
            json!({ "answers": answers }),
        )
    };
    request(api, "POST", &path, directory, Some(body)).map(|_| ())
}

pub fn reject_question(
    api: &Api,
    directory: Option<&str>,
    session_id: &str,
    request_id: &str,
) -> Result<(), String> {
    if api.v2() {
        let path = format!("/api/session/{session_id}/form/{request_id}");
        request(api, "DELETE", &path, directory, None).map(|_| ())
    } else {
        let path = format!("/question/{request_id}/reject");
        request(api, "POST", &path, directory, Some(json!({}))).map(|_| ())
    }
}

pub fn models(api: &Api) -> Result<Vec<AgentModel>, String> {
    models_until(api, false)
}

pub fn models_settled(api: &Api) -> Result<Vec<AgentModel>, String> {
    models_until(api, true)
}

fn models_until(api: &Api, settle: bool) -> Result<Vec<AgentModel>, String> {
    if api.v2() {
        // 2.x fills its model registry shortly after the server listens and the
        // providers appear one at a time. The first non-empty list is returned
        // right away unless the caller waits for the list to stop growing.
        let providers = request(api, "GET", "/api/provider", None, None).ok();
        let deadline = Instant::now() + Duration::from_secs(10);
        let mut previous = 0;
        loop {
            let value = request(api, "GET", "/api/model", None, None)?;
            let models = extract_models_v2(&value, providers.as_ref());
            let done = !models.is_empty() && (!settle || models.len() == previous);
            if done || Instant::now() >= deadline {
                return Ok(models);
            }
            previous = models.len();
            thread::sleep(Duration::from_millis(250));
        }
    }
    let value = request(api, "GET", "/config/providers", None, None)?;
    Ok(extract_models(&value))
}

fn extract_models_v2(value: &Value, providers: Option<&Value>) -> Vec<AgentModel> {
    let provider_names: HashMap<String, String> = providers
        .and_then(|providers| providers.get("data").and_then(Value::as_array))
        .map(|list| {
            list.iter()
                .filter_map(|provider| {
                    let id = provider.get("id").and_then(Value::as_str)?;
                    let name = provider.get("name").and_then(Value::as_str)?;
                    Some((id.to_string(), name.to_string()))
                })
                .collect()
        })
        .unwrap_or_default();
    let mut seen = HashSet::new();
    let mut models = Vec::new();
    for model in value
        .get("data")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
    {
        let provider_id = model
            .get("providerID")
            .and_then(Value::as_str)
            .unwrap_or_default()
            .to_string();
        let model_id = model
            .get("modelID")
            .and_then(Value::as_str)
            .unwrap_or_default()
            .to_string();
        if provider_id.is_empty() || model_id.is_empty() {
            continue;
        }
        if !seen.insert((provider_id.clone(), model_id.clone())) {
            continue;
        }
        models.push(AgentModel {
            provider_name: provider_names
                .get(&provider_id)
                .cloned()
                .unwrap_or_else(|| provider_id.clone()),
            name: model
                .get("name")
                .and_then(Value::as_str)
                .unwrap_or(&model_id)
                .to_string(),
            provider_id,
            model_id,
            context_window: None,
        });
    }
    models
}

fn extract_models(value: &Value) -> Vec<AgentModel> {
    let providers = value
        .get("providers")
        .and_then(Value::as_array)
        .or_else(|| value.get("all").and_then(Value::as_array))
        .or_else(|| value.as_array());
    let Some(providers) = providers else {
        return Vec::new();
    };
    let mut models = Vec::new();
    for provider in providers {
        let provider_id = provider
            .get("id")
            .and_then(Value::as_str)
            .unwrap_or_default()
            .to_string();
        let provider_name = provider
            .get("name")
            .and_then(Value::as_str)
            .unwrap_or(&provider_id)
            .to_string();
        let entries: Vec<(String, &Value)> = match provider.get("models") {
            Some(Value::Object(map)) => map
                .iter()
                .map(|(key, value)| (key.clone(), value))
                .collect(),
            Some(Value::Array(list)) => list
                .iter()
                .filter_map(|model| {
                    model
                        .get("id")
                        .and_then(Value::as_str)
                        .map(|id| (id.to_string(), model))
                })
                .collect(),
            _ => Vec::new(),
        };
        for (key, model) in entries {
            let model_id = model
                .get("id")
                .and_then(Value::as_str)
                .unwrap_or(&key)
                .to_string();
            let name = model
                .get("name")
                .and_then(Value::as_str)
                .unwrap_or(&model_id)
                .to_string();
            if provider_id.is_empty() || model_id.is_empty() {
                continue;
            }
            models.push(AgentModel {
                provider_id: provider_id.clone(),
                model_id,
                name,
                provider_name: provider_name.clone(),
                context_window: model
                    .get("limit")
                    .and_then(|limit| limit.get("context"))
                    .and_then(Value::as_u64)
                    .filter(|context| *context > 0),
            });
        }
    }
    models
}

pub fn agents(api: &Api) -> Result<Vec<AgentOption>, String> {
    let value = request(api, "GET", &api.path("/agent"), None, None)?;
    let list = value
        .get("data")
        .and_then(Value::as_array)
        .cloned()
        .or_else(|| value.as_array().cloned())
        .or_else(|| value.get("agents").and_then(Value::as_array).cloned())
        .unwrap_or_default();
    Ok(list
        .into_iter()
        .filter(|agent| {
            agent
                .get("mode")
                .and_then(Value::as_str)
                .map(|mode| mode == "primary")
                .unwrap_or(true)
        })
        .filter_map(|agent| {
            let name = agent
                .get("name")
                .and_then(Value::as_str)
                .or_else(|| agent.get("id").and_then(Value::as_str))?
                .to_string();
            Some(AgentOption {
                id: name.clone(),
                name,
                description: agent
                    .get("description")
                    .and_then(Value::as_str)
                    .map(str::to_string),
            })
        })
        .collect())
}

pub fn commands(api: &Api) -> Result<Vec<ProviderCommand>, String> {
    let value = request(api, "GET", &api.path("/command"), None, None)?;
    let list = value
        .get("data")
        .and_then(Value::as_array)
        .cloned()
        .or_else(|| value.as_array().cloned())
        .or_else(|| value.get("commands").and_then(Value::as_array).cloned())
        .unwrap_or_default();
    Ok(list
        .into_iter()
        .filter_map(|command| {
            let name = command
                .get("name")
                .and_then(Value::as_str)
                .or_else(|| command.get("id").and_then(Value::as_str))?
                .to_string();
            Some(ProviderCommand {
                name,
                description: command
                    .get("description")
                    .and_then(Value::as_str)
                    .map(str::to_string),
            })
        })
        .collect())
}

pub fn skills(api: &Api) -> Result<Vec<ProviderSkill>, String> {
    let value = request(api, "GET", &api.path("/skill"), None, None)?;
    let list = value
        .get("data")
        .and_then(Value::as_array)
        .cloned()
        .or_else(|| value.as_array().cloned())
        .or_else(|| value.get("skills").and_then(Value::as_array).cloned())
        .unwrap_or_default();
    Ok(list
        .into_iter()
        .filter_map(|skill| {
            let name = skill
                .get("name")
                .and_then(Value::as_str)
                .or_else(|| skill.get("id").and_then(Value::as_str))?
                .to_string();
            Some(ProviderSkill {
                name,
                description: skill
                    .get("description")
                    .and_then(Value::as_str)
                    .map(str::to_string),
            })
        })
        .collect())
}

pub fn event_stream_loop(
    api: &Api,
    stop: &AtomicBool,
    project_stop: &AtomicBool,
    sender: Sender<StreamMessage>,
    directory: Option<&str>,
) {
    let path = if api.v2() { "/api/event" } else { "/event" };
    let target = url(api.port, path, directory);
    let auth = auth_header(&api.password);
    let mut bridge = V2Bridge::default();
    let mut backoff = Duration::from_millis(250);
    while !stop.load(Ordering::Relaxed) && !project_stop.load(Ordering::Relaxed) {
        match stream_agent()
            .get(&target)
            .set("Authorization", &auth)
            .call()
        {
            Ok(response) => {
                backoff = Duration::from_millis(250);
                let reader = BufReader::new(response.into_reader());
                let mut timed_out = false;
                for line in reader.lines() {
                    if stop.load(Ordering::Relaxed) || project_stop.load(Ordering::Relaxed) {
                        return;
                    }
                    let line = match line {
                        Ok(line) => line,
                        Err(error) => {
                            timed_out = is_timeout(&error);
                            break;
                        }
                    };
                    let Some(data) = line.strip_prefix("data:") else {
                        continue;
                    };
                    let data = data.trim();
                    if data.is_empty() || data == "[DONE]" {
                        continue;
                    }
                    match serde_json::from_str::<Value>(data) {
                        Ok(event) => {
                            let event = if api.v2() {
                                match bridge.translate(&event) {
                                    Some(event) => event,
                                    None => continue,
                                }
                            } else {
                                event
                            };
                            if sender.send(StreamMessage::Event(event)).is_err() {
                                return;
                            }
                        }
                        Err(error) => {
                            eprintln!("[agent] event=invalid_sse_json error={error}");
                        }
                    }
                }
                if timed_out {
                    continue;
                }
                let _ = sender.send(StreamMessage::Disconnected);
            }
            Err(error) => {
                eprintln!("[agent] event=stream_failed error={error}");
                let _ = sender.send(StreamMessage::Disconnected);
            }
        }
        if stop.load(Ordering::Relaxed) || project_stop.load(Ordering::Relaxed) {
            return;
        }
        thread::sleep(backoff);
        backoff = (backoff * 2).min(Duration::from_secs(10));
    }
}

/// Translates OpenCode 2.x events into the 1.x shapes the manager consumes.
#[derive(Default)]
struct V2Bridge {
    tools: HashMap<String, Value>,
    reasoning: HashMap<String, String>,
}

fn part_id(prefix: &str, message_id: &str, ordinal: u64) -> String {
    format!("{prefix}:{message_id}:{ordinal}")
}

fn tool_part_output(content: &Value) -> Option<String> {
    let text: Vec<&str> = content
        .as_array()?
        .iter()
        .filter_map(|item| item.get("text").and_then(Value::as_str))
        .collect();
    (!text.is_empty()).then(|| text.join(""))
}

fn form_questions(data: &Value) -> Value {
    let form = data.get("form").unwrap_or(data);
    let required_fields = form
        .get("required")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();
    let questions: Vec<Value> = form
        .get("fields")
        .and_then(Value::as_array)
        .map(|fields| {
            fields
                .iter()
                .filter_map(|field| {
                    let key = field.get("key").and_then(Value::as_str)?;
                    let title = field.get("title").and_then(Value::as_str).unwrap_or(key);
                    let field_type = field.get("type").and_then(Value::as_str).unwrap_or("text");
                    let options = field.get("options").and_then(Value::as_array).map(|options| {
                        options
                            .iter()
                            .filter_map(|option| {
                                let value = option.get("value").and_then(Value::as_str);
                                let label = option
                                    .get("label")
                                    .and_then(Value::as_str)
                                    .or(value)?;
                                let mut entry = json!({ "label": label });
                                if let Some(value) = value {
                                    entry["value"] = json!(value);
                                }
                                if let Some(description) =
                                    option.get("description").and_then(Value::as_str)
                                {
                                    entry["description"] = json!(description);
                                }
                                Some(entry)
                            })
                            .collect::<Vec<_>>()
                    });
                    let kind = match field_type {
                        "select" => "select",
                        "multiselect" => "multiselect",
                        "number" | "integer" => "number",
                        "boolean" | "bool" => "boolean",
                        _ if options.is_some() => "select",
                        _ => "text",
                    };
                    let required = field
                        .get("required")
                        .and_then(Value::as_bool)
                        .unwrap_or_else(|| {
                            required_fields
                                .iter()
                                .any(|value| value.as_str() == Some(key))
                        });
                    let allow_custom = field
                        .get("allowCustom")
                        .or_else(|| field.get("allow_custom"))
                        .or_else(|| field.get("other"))
                        .or_else(|| field.get("freeform"))
                        .or_else(|| field.get("custom"))
                        .and_then(Value::as_bool)
                        .unwrap_or(false);
                    let secret = field
                        .get("secret")
                        .or_else(|| field.get("isSecret"))
                        .and_then(Value::as_bool)
                        .unwrap_or(false);
                    Some(json!({
                        "id": key,
                        "header": title,
                        "question": field.get("description").and_then(Value::as_str).unwrap_or(title),
                        "options": options,
                        "multiple": field_type == "multiselect",
                        "kind": kind,
                        "required": required,
                        "allowCustom": allow_custom,
                        "secret": secret,
                        "defaultValue": field.get("default").cloned(),
                        "min": field.get("min").or_else(|| field.get("minimum")).cloned(),
                        "max": field.get("max").or_else(|| field.get("maximum")).cloned(),
                    }))
                })
                .collect()
        })
        .unwrap_or_default();
    Value::Array(questions)
}

impl V2Bridge {
    fn translate(&mut self, event: &Value) -> Option<Value> {
        let kind = event.get("type").and_then(Value::as_str)?;
        let data = event.get("data")?;
        let session = data
            .get("sessionID")
            .and_then(Value::as_str)
            .or_else(|| {
                data.get("form")
                    .and_then(|form| form.get("sessionID"))
                    .and_then(Value::as_str)
            })
            .unwrap_or_default();
        let message = data
            .get("assistantMessageID")
            .and_then(Value::as_str)
            .unwrap_or_default();
        let ordinal = data.get("ordinal").and_then(Value::as_u64).unwrap_or(0);
        let part_event = |part: &Value| {
            Some(json!({
                "type": "message.part.updated",
                "properties": { "sessionID": session, "part": part },
            }))
        };
        match kind {
            "session.created" | "session.updated" | "session.forked" => {
                let info = data.get("info").unwrap_or(data);
                let id = info
                    .get("id")
                    .or_else(|| info.get("sessionID"))
                    .cloned()
                    .unwrap_or(Value::Null);
                if id.is_null() {
                    return None;
                }
                Some(json!({
                    "type": kind,
                    "properties": {
                        "sessionID": session,
                        "info": {
                            "id": id,
                            "parentID": info.get("parentID").or_else(|| info.get("parentId")).cloned(),
                            "title": info.get("title").cloned(),
                            "agent": info.get("agent").cloned(),
                        },
                    },
                }))
            }
            "session.execution.started" => Some(json!({
                "type": "session.status",
                "properties": { "sessionID": session, "status": { "type": "busy" } },
            })),
            "session.execution.succeeded" | "session.execution.interrupted" | "session.idle" => {
                let prefix = format!("{session}:");
                self.tools.retain(|key, _| !key.starts_with(&prefix));
                self.reasoning.retain(|key, _| !key.starts_with(&prefix));
                Some(json!({ "type": "session.idle", "properties": { "sessionID": session } }))
            }
            "session.execution.failed" => Some(json!({
                "type": "session.error",
                "properties": {
                    "sessionID": session,
                    "error": data.get("error").cloned().unwrap_or(Value::Null),
                },
            })),
            "session.step.ended" => data.get("tokens").map(|tokens| {
                json!({
                    "type": "message.updated",
                    "properties": {
                        "sessionID": session,
                        "info": { "id": message, "role": "assistant", "tokens": tokens },
                    },
                })
            }),
            "session.text.delta" => Some(json!({
                "type": "message.part.delta",
                "properties": {
                    "sessionID": session,
                    "partID": part_id("text", message, ordinal),
                    "delta": data.get("delta").cloned().unwrap_or(Value::Null),
                },
            })),
            "session.text.ended" => Some(json!({
                "type": "message.part.updated",
                "properties": {
                    "sessionID": session,
                    "part": {
                        "id": part_id("text", message, ordinal),
                        "messageID": message,
                        "type": "text",
                        "text": data.get("text").cloned().unwrap_or(Value::Null),
                    },
                },
            })),
            "session.reasoning.started" => Some(json!({
                "type": "message.part.updated",
                "properties": {
                    "sessionID": session,
                    "part": {
                        "id": part_id("reasoning", message, ordinal),
                        "messageID": message,
                        "type": "reasoning",
                        "text": "",
                    },
                },
            })),
            "session.reasoning.delta" => {
                let id = part_id("reasoning", message, ordinal);
                let key = format!("{session}:{id}");
                let text = self.reasoning.entry(key).or_default();
                if let Some(fragment) = data.get("delta").and_then(Value::as_str) {
                    text.push_str(fragment);
                }
                let text = text.clone();
                Some(json!({
                    "type": "message.part.updated",
                    "properties": {
                        "sessionID": session,
                        "part": { "id": id, "messageID": message, "type": "reasoning", "text": text },
                    },
                }))
            }
            "session.reasoning.ended" => {
                let id = part_id("reasoning", message, ordinal);
                self.reasoning.remove(&format!("{session}:{id}"));
                Some(json!({
                    "type": "message.part.updated",
                    "properties": {
                        "sessionID": session,
                        "part": {
                            "id": id,
                            "messageID": message,
                            "type": "reasoning",
                            "text": data.get("text").cloned().unwrap_or(Value::Null),
                        },
                    },
                }))
            }
            "session.tool.input.started" => {
                let call = data.get("id").and_then(Value::as_str)?.to_string();
                let key = format!("{session}:{call}");
                let part = self.tools.entry(key).or_insert_with(|| {
                    json!({
                        "id": call,
                        "callID": call,
                        "messageID": message,
                        "type": "tool",
                        "tool": Value::Null,
                        "state": { "status": "running" },
                    })
                });
                if let Some(name) = data.get("name") {
                    part["tool"] = name.clone();
                }
                part_event(part)
            }
            "session.tool.input.ended" => {
                let call = data.get("id").and_then(Value::as_str)?;
                let key = format!("{session}:{call}");
                let part = self.tools.entry(key).or_insert_with(|| {
                    json!({
                        "id": call,
                        "callID": call,
                        "messageID": message,
                        "type": "tool",
                        "state": { "status": "running" },
                    })
                });
                if let Some(text) = data.get("text").and_then(Value::as_str) {
                    if let Ok(input) = serde_json::from_str::<Value>(text) {
                        part["state"]["input"] = input;
                    }
                }
                part_event(part)
            }
            "session.tool.called" => {
                let call = data.get("id").and_then(Value::as_str)?;
                let key = format!("{session}:{call}");
                let part = self.tools.entry(key).or_insert_with(|| {
                    json!({
                        "id": call,
                        "callID": call,
                        "messageID": message,
                        "type": "tool",
                        "state": { "status": "running" },
                    })
                });
                if let Some(input) = data.get("input") {
                    part["state"]["input"] = input.clone();
                }
                part_event(part)
            }
            "session.tool.success" => {
                let call = data.get("id").and_then(Value::as_str)?;
                let key = format!("{session}:{call}");
                let part = self.tools.entry(key).or_insert_with(|| {
                    json!({
                        "id": call,
                        "callID": call,
                        "messageID": message,
                        "type": "tool",
                        "state": { "status": "running" },
                    })
                });
                part["state"]["status"] = json!("completed");
                if let Some(output) = data.get("content").and_then(tool_part_output) {
                    part["state"]["output"] = json!(output);
                }
                part_event(part)
            }
            "session.tool.failed" => {
                let call = data.get("id").and_then(Value::as_str)?;
                let key = format!("{session}:{call}");
                let part = self.tools.entry(key).or_insert_with(|| {
                    json!({
                        "id": call,
                        "callID": call,
                        "messageID": message,
                        "type": "tool",
                        "state": { "status": "running" },
                    })
                });
                part["state"]["status"] = json!("error");
                if let Some(error) = data.get("error") {
                    part["state"]["output"] = error
                        .get("message")
                        .cloned()
                        .unwrap_or_else(|| error.clone());
                }
                part_event(part)
            }
            "permission.asked" => Some(json!({
                "type": "permission.asked",
                "properties": {
                    "sessionID": session,
                    "id": data.get("id").cloned().unwrap_or(Value::Null),
                    "permission": data.get("action").cloned().unwrap_or(Value::Null),
                    "patterns": data.get("resources").cloned().unwrap_or(Value::Null),
                    "title": data.get("message").cloned().unwrap_or(Value::Null),
                },
            })),
            "permission.replied" => Some(json!({
                "type": "permission.replied",
                "properties": {
                    "sessionID": session,
                    "requestID": data.get("requestID").cloned().unwrap_or(Value::Null),
                    "response": data.get("reply").cloned().unwrap_or(Value::Null),
                },
            })),
            "form.created" => {
                let form = data.get("form").cloned().unwrap_or(Value::Null);
                Some(json!({
                    "type": "question.asked",
                    "properties": {
                        "sessionID": session,
                        "id": form.get("id").cloned().unwrap_or(Value::Null),
                        "questions": form_questions(data),
                    },
                }))
            }
            "form.replied" => Some(json!({
                "type": "question.replied",
                "properties": {
                    "sessionID": session,
                    "id": data.get("id").cloned().unwrap_or(Value::Null),
                },
            })),
            "form.cancelled" => Some(json!({
                "type": "question.rejected",
                "properties": {
                    "sessionID": session,
                    "id": data.get("id").cloned().unwrap_or(Value::Null),
                },
            })),
            "session.compaction.ended" => Some(json!({
                "type": "session.compacted",
                "properties": { "sessionID": session },
            })),
            _ => None,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn event(value: Value) -> Value {
        V2Bridge::default().translate(&value).unwrap()
    }

    #[test]
    fn encodes_directory_query() {
        let target = url(1234, "/session", Some("/home/me/my project"));
        assert_eq!(
            target,
            "http://127.0.0.1:1234/session?directory=/home/me/my%20project"
        );
        let target = url(1234, "/session?limit=5", Some("/tmp"));
        assert_eq!(
            target,
            "http://127.0.0.1:1234/session?limit=5&directory=/tmp"
        );
    }

    #[test]
    fn detects_api_generation() {
        assert!(!Api::new(1, "p", "1.19.6").v2());
        assert_eq!(Api::new(1, "p", "1.19.6").path("/agent"), "/agent");
        assert!(Api::new(1, "p", "v2.4.3").v2());
        assert_eq!(Api::new(1, "p", "v2.4.3").path("/agent"), "/api/agent");
    }

    #[test]
    fn extracts_models_tolerantly() {
        let value = json!({
            "providers": [{
                "id": "anthropic",
                "name": "Anthropic",
                "models": {
                    "claude": { "id": "claude", "name": "Claude" }
                }
            }]
        });
        let models = extract_models(&value);
        assert_eq!(models.len(), 1);
        assert_eq!(models[0].provider_id, "anthropic");
        assert_eq!(models[0].model_id, "claude");
    }

    #[test]
    fn extracts_v2_models_with_provider_names() {
        let value = json!({
            "data": [
                { "providerID": "opencode-go", "modelID": "flash", "name": "Flash" },
                { "providerID": "opencode-go", "modelID": "flash", "name": "Flash dup" }
            ]
        });
        let providers = json!({ "data": [{ "id": "opencode-go", "name": "OpenCode Go" }] });
        let models = extract_models_v2(&value, Some(&providers));
        assert_eq!(models.len(), 1);
        assert_eq!(models[0].provider_name, "OpenCode Go");
        assert_eq!(models[0].model_id, "flash");
    }

    #[test]
    fn bridges_text_and_completion() {
        let start = event(json!({
            "type": "session.execution.started",
            "data": { "sessionID": "ses_1" }
        }));
        assert_eq!(start["type"], "session.status");
        let delta = event(json!({
            "type": "session.text.delta",
            "data": { "sessionID": "ses_1", "assistantMessageID": "msg_1", "ordinal": 0, "delta": "hi" }
        }));
        assert_eq!(delta["type"], "message.part.delta");
        assert_eq!(delta["properties"]["partID"], "text:msg_1:0");
        let done = event(json!({
            "type": "session.execution.succeeded",
            "data": { "sessionID": "ses_1" }
        }));
        assert_eq!(done["type"], "session.idle");
    }

    #[test]
    fn bridges_tool_lifecycle() {
        let mut bridge = V2Bridge::default();
        bridge
            .translate(&json!({
                "type": "session.tool.input.started",
                "data": { "sessionID": "ses_1", "assistantMessageID": "msg_1", "id": "call_1", "name": "shell" }
            }))
            .unwrap();
        let called = bridge
            .translate(&json!({
                "type": "session.tool.called",
                "data": { "sessionID": "ses_1", "assistantMessageID": "msg_1", "id": "call_1", "input": { "command": "ls" }, "executed": false }
            }))
            .unwrap();
        let done = bridge
            .translate(&json!({
                "type": "session.tool.success",
                "data": {
                    "sessionID": "ses_1",
                    "assistantMessageID": "msg_1",
                    "id": "call_1",
                    "content": [{ "type": "text", "text": "ok" }],
                    "executed": false
                }
            }))
            .unwrap();
        assert_eq!(called["properties"]["part"]["tool"], "shell");
        assert_eq!(
            called["properties"]["part"]["state"]["input"]["command"],
            "ls"
        );
        assert_eq!(done["properties"]["part"]["state"]["status"], "completed");
        assert_eq!(done["properties"]["part"]["state"]["output"], "ok");
    }

    #[test]
    fn bridges_child_sessions_and_session_scoped_tools() {
        let mut bridge = V2Bridge::default();
        let created = bridge
            .translate(&json!({
                "type": "session.created",
                "data": {
                    "id": "child-1",
                    "parentID": "root-1",
                    "title": "Explore",
                    "agent": "explore"
                }
            }))
            .unwrap();
        assert_eq!(created["type"], "session.created");
        assert_eq!(created["properties"]["info"]["id"], "child-1");
        assert_eq!(created["properties"]["info"]["parentID"], "root-1");
        bridge
            .translate(&json!({
                "type": "session.tool.input.started",
                "data": { "sessionID": "ses_1", "assistantMessageID": "msg_1", "id": "call_1", "name": "shell" }
            }))
            .unwrap();
        bridge
            .translate(&json!({
                "type": "session.execution.succeeded",
                "data": { "sessionID": "ses_2" }
            }))
            .unwrap();
        assert!(bridge.tools.contains_key("ses_1:call_1"));
        bridge
            .translate(&json!({
                "type": "session.execution.succeeded",
                "data": { "sessionID": "ses_1" }
            }))
            .unwrap();
        assert!(!bridge.tools.contains_key("ses_1:call_1"));
    }

    #[test]
    fn bridges_forms_and_permissions() {
        let asked = event(json!({
            "type": "form.created",
            "data": {
                "form": {
                    "id": "frm_1",
                    "sessionID": "ses_1",
                    "title": "Pick",
                    "fields": [{
                        "key": "choice",
                        "title": "Choose one",
                        "type": "multiselect",
                        "options": [{ "value": "a", "label": "A" }]
                    }, {
                        "key": "size",
                        "title": "Size",
                        "type": "string",
                        "custom": true,
                        "options": [{ "value": "s", "label": "Small" }]
                    }, {
                        "key": "count",
                        "title": "Count",
                        "type": "integer",
                        "minimum": 1,
                        "maximum": 9
                    }]
                }
            }
        }));
        assert_eq!(asked["type"], "question.asked");
        assert_eq!(asked["properties"]["sessionID"], "ses_1");
        assert_eq!(asked["properties"]["id"], "frm_1");
        assert_eq!(asked["properties"]["questions"][0]["id"], "choice");
        assert_eq!(asked["properties"]["questions"][0]["multiple"], true);
        assert_eq!(asked["properties"]["questions"][0]["kind"], "multiselect");
        assert_eq!(
            asked["properties"]["questions"][0]["options"][0]["value"],
            "a"
        );
        assert_eq!(asked["properties"]["questions"][1]["kind"], "select");
        assert_eq!(asked["properties"]["questions"][1]["allowCustom"], true);
        assert_eq!(asked["properties"]["questions"][2]["kind"], "number");
        assert_eq!(asked["properties"]["questions"][2]["min"], 1);
        let permission = event(json!({
            "type": "permission.asked",
            "data": { "sessionID": "ses_1", "id": "per_1", "action": "shell", "resources": ["*"] }
        }));
        assert_eq!(permission["properties"]["permission"], "shell");
        assert_eq!(permission["properties"]["patterns"][0], "*");
    }
}
