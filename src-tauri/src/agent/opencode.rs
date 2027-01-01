use std::collections::{HashMap, HashSet};
use std::io::{BufRead, BufReader};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::Sender;
use std::sync::{Mutex, OnceLock};
use std::thread;
use std::time::{Duration, Instant};

use serde_json::{json, Value};

use super::ids::{base64, percent_encode_path};
use super::permissions::{supervised_ruleset, supervised_ruleset_v2};
use super::types::{
    AgentAttachment, AgentModel, AgentModelRef, AgentOption, ProviderCommand, ProviderSkill,
};

const CONNECT_TIMEOUT: Duration = Duration::from_secs(5);
const REQUEST_READ_TIMEOUT: Duration = Duration::from_secs(60);
const STREAM_READ_TIMEOUT: Duration = Duration::from_secs(30);
const V2_CATALOG_SETTLE: Duration = Duration::from_millis(700);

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

fn url(api: &Api, path: &str, directory: Option<&str>) -> String {
    match directory {
        Some(directory) if !directory.is_empty() => {
            let key = if api.v2() {
                "location[directory]"
            } else {
                "directory"
            };
            let separator = if path.contains('?') { '&' } else { '?' };
            format!(
                "http://127.0.0.1:{}{}{}{key}={}",
                api.port,
                path,
                separator,
                percent_encode_path(directory)
            )
        }
        _ => format!("http://127.0.0.1:{}{path}", api.port),
    }
}

pub fn request(
    api: &Api,
    method: &str,
    path: &str,
    directory: Option<&str>,
    body: Option<Value>,
) -> Result<Value, String> {
    let target = url(api, path, directory);
    let auth = auth_header(&api.password);
    let body = serde_json::to_string(&body.unwrap_or(Value::Null))
        .map_err(|error| format!("Could not encode request for {path}: {error}"))?;
    let agent = request_agent();
    let response = match method {
        "GET" => agent.get(&target).set("Authorization", &auth).call(),
        "DELETE" => agent.delete(&target).set("Authorization", &auth).call(),
        "PUT" => agent
            .put(&target)
            .set("Authorization", &auth)
            .set("Content-Type", "application/json")
            .send_string(&body),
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
    if value.chars().count() <= limit {
        value.to_string()
    } else {
        let prefix: String = value.chars().take(limit).collect();
        format!("{prefix}…")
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
        if let Some(variant) = model
            .variant
            .as_deref()
            .filter(|variant| !variant.is_empty())
        {
            body["variant"] = json!(variant);
        }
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
    let mut body = json!({
        "model": { "providerID": model.provider_id, "id": model.model_id },
    });
    if let Some(variant) = model
        .variant
        .as_deref()
        .filter(|variant| !variant.is_empty())
    {
        body["variant"] = json!(variant);
    }
    request(api, "POST", &path, Some(directory), Some(body)).map(|_| ())
}

pub fn send_prompt(
    api: &Api,
    directory: &str,
    session_id: &str,
    text: &str,
    model: Option<&AgentModelRef>,
    attachments: &[AgentAttachment],
) -> Result<Option<String>, String> {
    let (path, body) = if api.v2() {
        let mut body = json!({ "text": text });
        if !attachments.is_empty() {
            let files: Vec<Value> = attachments
                .iter()
                .map(|attachment| json!({ "uri": attachment.data_url, "name": attachment.name }))
                .collect();
            body["files"] = json!(files);
        }
        if let Some(variant) = model
            .and_then(|model| model.variant.as_deref())
            .filter(|variant| !variant.is_empty())
        {
            body["variant"] = json!(variant);
        }
        (format!("/api/session/{session_id}/prompt"), body)
    } else {
        let mut parts = vec![json!({ "type": "text", "text": text })];
        for attachment in attachments {
            parts.push(json!({
                "type": "file",
                "mime": attachment.mime,
                "filename": attachment.name,
                "url": attachment.data_url,
            }));
        }
        let mut body = json!({ "parts": parts });
        if let Some(model) = model {
            body["model"] = json!({
                "providerID": model.provider_id,
                "modelID": model.model_id,
            });
            if let Some(variant) = model
                .variant
                .as_deref()
                .filter(|variant| !variant.is_empty())
            {
                body["variant"] = json!(variant);
            }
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
            format!("/api/session?parentID={}", percent_encode_path(parent_id)),
            Some(directory),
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

fn model_variants(model: &Value) -> Vec<String> {
    let mut variants = Vec::new();
    match model.get("variants") {
        Some(Value::Array(list)) => {
            for entry in list {
                if let Some(id) = entry
                    .as_str()
                    .or_else(|| entry.get("id").and_then(Value::as_str))
                {
                    if !id.is_empty() && !variants.iter().any(|value| value == id) {
                        variants.push(id.to_string());
                    }
                }
            }
        }
        Some(Value::Object(map)) => {
            for id in map.keys() {
                if !id.is_empty() && !variants.contains(id) {
                    variants.push(id.clone());
                }
            }
        }
        _ => {}
    }
    variants
}

fn model_context_window(model: &Value) -> Option<u64> {
    model
        .get("limit")
        .and_then(|limit| limit.get("context"))
        .and_then(Value::as_u64)
        .or_else(|| {
            model
                .get("limits")
                .and_then(|limit| limit.get("context"))
                .and_then(Value::as_u64)
        })
        .or_else(|| model.get("contextWindow").and_then(Value::as_u64))
        .or_else(|| model.get("context_window").and_then(Value::as_u64))
        .or_else(|| model.get("contextLimit").and_then(Value::as_u64))
        .or_else(|| model.get("maxContextTokens").and_then(Value::as_u64))
        .filter(|context| *context > 0)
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
            context_window: model_context_window(model),
            variants: model_variants(model),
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
                context_window: model_context_window(model),
                variants: model_variants(model),
            });
        }
    }
    models
}

fn primed_locations() -> &'static Mutex<HashSet<(u16, String)>> {
    static PRIMED: OnceLock<Mutex<HashSet<(u16, String)>>> = OnceLock::new();
    PRIMED.get_or_init(|| Mutex::new(HashSet::new()))
}

fn fetch_catalog(api: &Api, path: &str) -> Result<Value, String> {
    fetch_catalog_settled(
        api,
        path,
        |target| request(api, "GET", target, None, None),
        V2_CATALOG_SETTLE,
    )
}

fn fetch_catalog_settled(
    api: &Api,
    path: &str,
    mut get: impl FnMut(&str) -> Result<Value, String>,
    settle: Duration,
) -> Result<Value, String> {
    let first = get(path)?;
    if !api.v2() {
        return Ok(first);
    }
    let key = (api.port, api.password.clone());
    let primed = primed_locations()
        .lock()
        .map(|set| set.contains(&key))
        .unwrap_or(false);
    if primed {
        return Ok(first);
    }
    // OpenCode 2.x loads location commands, agents and skills asynchronously after the first request.
    thread::sleep(settle);
    let next = get(path)?;
    if let Ok(mut set) = primed_locations().lock() {
        set.insert(key);
    }
    Ok(next)
}

pub fn agents(api: &Api) -> Result<Vec<AgentOption>, String> {
    let value = fetch_catalog(api, &api.path("/agent"))?;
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
    let value = fetch_catalog(api, &api.path("/command"))?;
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
    let value = fetch_catalog(api, &api.path("/skill"))?;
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
    let target = url(api, path, directory);
    let auth = auth_header(&api.password);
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

pub(crate) fn form_questions(data: &Value) -> Value {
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn truncates_on_char_boundaries() {
        assert_eq!(truncate("日本語テキスト", 3), "日本語…");
        assert_eq!(truncate("ééé", 3), "ééé");
    }

    #[test]
    fn encodes_directory_query() {
        let v1 = Api::new(1234, "p", "1.19.6");
        let target = url(&v1, "/session", Some("/home/me/my project"));
        assert_eq!(
            target,
            "http://127.0.0.1:1234/session?directory=/home/me/my%20project"
        );
        let target = url(&v1, "/session?limit=5", Some("/tmp"));
        assert_eq!(
            target,
            "http://127.0.0.1:1234/session?limit=5&directory=/tmp"
        );
        let v2 = Api::new(1234, "p", "2.4.3");
        let target = url(&v2, "/api/session", Some("/home/me/my project"));
        assert_eq!(
            target,
            "http://127.0.0.1:1234/api/session?location[directory]=/home/me/my%20project"
        );
        let target = url(&v2, "/api/session?limit=5", Some("/tmp"));
        assert_eq!(
            target,
            "http://127.0.0.1:1234/api/session?limit=5&location[directory]=/tmp"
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
    fn waits_for_v2_catalog_to_settle_once() {
        use std::cell::Cell;
        let api = Api::new(65001, "settle-test", "2.4.3");
        let first = Cell::new(true);
        let calls = Cell::new(0);
        let mut get = |_path: &str| {
            calls.set(calls.get() + 1);
            if first.replace(false) {
                return Ok(json!({ "data": [] }));
            }
            Ok(json!({ "data": [{ "name": "review" }] }))
        };
        let value = fetch_catalog_settled(&api, "/api/command", &mut get, Duration::from_millis(1))
            .unwrap();
        assert_eq!(value["data"][0]["name"], "review");
        assert_eq!(calls.get(), 2);
        calls.set(0);
        fetch_catalog_settled(&api, "/api/command", &mut get, Duration::from_millis(1)).unwrap();
        assert_eq!(calls.get(), 1);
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
                {
                    "providerID": "opencode-go",
                    "modelID": "flash",
                    "name": "Flash",
                    "variants": [{ "id": "low" }, { "id": "high" }]
                },
                { "providerID": "opencode-go", "modelID": "flash", "name": "Flash dup" }
            ]
        });
        let providers = json!({ "data": [{ "id": "opencode-go", "name": "OpenCode Go" }] });
        let models = extract_models_v2(&value, Some(&providers));
        assert_eq!(models.len(), 1);
        assert_eq!(models[0].provider_name, "OpenCode Go");
        assert_eq!(models[0].model_id, "flash");
        assert_eq!(models[0].variants, vec!["low", "high"]);
    }

    #[test]
    fn extracts_legacy_model_variants() {
        let value = json!({
            "providers": [{
                "id": "anthropic",
                "name": "Anthropic",
                "models": [{
                    "id": "claude",
                    "name": "Claude",
                    "variants": { "thinking": {}, "fast": {} }
                }]
            }]
        });
        let models = extract_models(&value);
        assert_eq!(models.len(), 1);
        assert_eq!(models[0].variants.len(), 2);
        assert!(models[0].variants.contains(&"thinking".to_string()));
        assert!(models[0].variants.contains(&"fast".to_string()));
    }
}
