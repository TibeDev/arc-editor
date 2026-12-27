use std::collections::BTreeMap;

use serde::Deserialize;

use super::*;

const MAX_SERVERS: usize = 8;
const MAX_INSTRUCTIONS: usize = 8_000;
const MAX_OWNER: usize = 120;
const TOOL_TIMEOUT_SECS: u64 = 600;

#[derive(Deserialize, Clone, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub(crate) struct McpServerConfig {
    pub name: String,
    #[serde(rename = "type", default = "http_kind")]
    pub kind: String,
    pub url: String,
    #[serde(default)]
    pub headers: BTreeMap<String, String>,
}

fn http_kind() -> String {
    "http".to_string()
}

fn header_text_ok(value: &str) -> bool {
    !value
        .chars()
        .any(|character| character == '\r' || character == '\n')
}

pub(super) fn validate_servers(
    servers: Vec<McpServerConfig>,
) -> Result<Vec<McpServerConfig>, String> {
    if servers.len() > MAX_SERVERS {
        return Err(format!("A chat accepts at most {MAX_SERVERS} MCP servers."));
    }
    let mut names = HashSet::new();
    for server in &servers {
        let name = server.name.as_str();
        if name.is_empty()
            || name.len() > 64
            || !name.chars().all(|character| {
                character.is_ascii_alphanumeric() || character == '_' || character == '-'
            })
        {
            return Err("MCP server names use 1-64 letters, digits, '-' or '_'.".to_string());
        }
        if !names.insert(name) {
            return Err(format!("MCP server name {name} is used twice."));
        }
        if server.kind != "http" {
            return Err("Only http MCP servers are supported.".to_string());
        }
        let url = server.url.as_str();
        if !(url.starts_with("http://") || url.starts_with("https://"))
            || url.len() > 2_048
            || url.chars().any(char::is_whitespace)
        {
            return Err(format!("MCP server {name} needs an http or https URL."));
        }
        for (header, value) in &server.headers {
            if header.trim().is_empty() || !header_text_ok(header) || !header_text_ok(value) {
                return Err(format!("MCP server {name} has an invalid header."));
            }
        }
    }
    Ok(servers)
}

pub(super) fn normalize_instructions(instructions: Option<String>) -> Option<String> {
    instructions
        .map(|text| {
            text.trim()
                .chars()
                .take(MAX_INSTRUCTIONS)
                .collect::<String>()
        })
        .filter(|text| !text.is_empty())
}

const HTML_RENDER_PREFERENCE: &str = "When you present data, use an HTML visual instead of plain text, ASCII, or Markdown tables: call the render_html tool or use an html render fence. Charts, tables, dashboards, metrics, and comparisons should use the injected Arc visual kit classes listed in the render_html tool description.";

pub(super) fn with_instructions(instructions: Option<&str>, text: String) -> String {
    match instructions {
        Some(instructions) if !instructions.is_empty() => {
            format!("<instructions>\n{instructions}\n</instructions>\n\n{text}")
        }
        _ => text,
    }
}

pub(super) fn with_preferences(
    instructions: Option<&str>,
    html_render_data: bool,
    text: String,
) -> String {
    if !html_render_data {
        return with_instructions(instructions, text);
    }
    let combined = match instructions {
        Some(instructions) if !instructions.is_empty() => {
            format!("{instructions}\n\n{HTML_RENDER_PREFERENCE}")
        }
        _ => HTML_RENDER_PREFERENCE.to_string(),
    };
    with_instructions(Some(&combined), text)
}

pub(super) fn acp_mcp_servers(servers: &[McpServerConfig]) -> Value {
    Value::Array(
        servers
            .iter()
            .map(|server| {
                json!({
                    "type": "http",
                    "name": server.name,
                    "url": server.url,
                    "headers": server
                        .headers
                        .iter()
                        .map(|(name, value)| json!({ "name": name, "value": value }))
                        .collect::<Vec<_>>(),
                })
            })
            .collect(),
    )
}

pub(super) fn codex_mcp_config(servers: &[McpServerConfig]) -> Option<Value> {
    if servers.is_empty() {
        return None;
    }
    let mut config = serde_json::Map::new();
    for server in servers {
        config.insert(
            format!("mcp_servers.{}", server.name),
            json!({
                "url": server.url,
                "http_headers": server.headers,
                "tool_timeout_sec": TOOL_TIMEOUT_SECS,
            }),
        );
    }
    Some(Value::Object(config))
}

fn opencode_remote_config(server: &McpServerConfig) -> Value {
    json!({ "type": "remote", "url": server.url, "headers": server.headers })
}

#[derive(Clone)]
pub(crate) struct AppliedMcp {
    fingerprint: String,
    names: Vec<String>,
}

fn opencode_fingerprint(servers: &[McpServerConfig]) -> String {
    servers
        .iter()
        .map(|server| {
            let headers: Vec<String> = server
                .headers
                .iter()
                .map(|(name, value)| format!("{name}={value}"))
                .collect();
            format!("{}|{}|{}", server.name, server.url, headers.join("&"))
        })
        .collect::<Vec<_>>()
        .join("\n")
}

fn opencode_put(
    api: &opencode::Api,
    directory: &str,
    server: &McpServerConfig,
) -> Result<(), String> {
    let config = opencode_remote_config(server);
    if api.v2() {
        let path = format!("/api/experimental/mcp/{}", server.name);
        opencode::request(
            api,
            "PUT",
            &path,
            Some(directory),
            Some(json!({ "config": config })),
        )
    } else {
        opencode::request(
            api,
            "POST",
            "/mcp",
            Some(directory),
            Some(json!({ "name": server.name, "config": config })),
        )
    }
    .map(|_| ())
}

fn opencode_remove(api: &opencode::Api, directory: &str, name: &str) {
    let result = if api.v2() {
        opencode::request(
            api,
            "DELETE",
            &format!("/api/experimental/mcp/{name}"),
            Some(directory),
            None,
        )
    } else {
        opencode::request(
            api,
            "POST",
            &format!("/mcp/{name}/disconnect"),
            Some(directory),
            None,
        )
    };
    if result.is_err() {
        eprintln!("[agent] event=mcp_remove_failed driver=opencode");
    }
}

pub(super) fn sync_opencode_mcp(
    manager: &AgentManager,
    api: &opencode::Api,
    directory: &str,
    thread_id: &str,
) -> Result<(), String> {
    let (servers, fingerprint, previous) = {
        let state = manager.lock();
        let servers = servers_for_thread(&state, thread_id);
        let fingerprint = opencode_fingerprint(&servers);
        let previous = state.opencode_mcp_applied.get(directory).cloned();
        if previous
            .as_ref()
            .is_some_and(|applied| applied.fingerprint == fingerprint)
        {
            return Ok(());
        }
        (servers, fingerprint, previous)
    };
    if let Some(applied) = previous {
        let desired: HashSet<&str> = servers.iter().map(|server| server.name.as_str()).collect();
        for name in applied.names {
            if !desired.contains(name.as_str()) {
                opencode_remove(api, directory, &name);
            }
        }
    }
    for server in &servers {
        opencode_put(api, directory, server)?;
    }
    manager.lock().opencode_mcp_applied.insert(
        directory.to_string(),
        AppliedMcp {
            fingerprint,
            names: servers.iter().map(|server| server.name.clone()).collect(),
        },
    );
    Ok(())
}

pub(super) fn mcp_unavailable_item(run_id: &str, label: &str) -> AgentItem {
    AgentItem {
        id: new_id("info"),
        run_id: run_id.to_string(),
        kind: "info".to_string(),
        text: Some(format!("{label} did not accept Arc tools for this chat.")),
        reasoning: None,
        name: None,
        input: None,
        output: None,
        status: None,
        message: None,
        subagent_id: None,
        attachments: None,
        created_at: iso_now(),
    }
}

#[tauri::command(async)]
pub async fn agent_thread_create_owned(
    app: AppHandle,
    state: State<'_, AgentManager>,
    project_id: String,
    provider_instance_id: String,
    model: Option<AgentModelRef>,
    owner: String,
    instructions: Option<String>,
) -> Result<AgentThread, String> {
    let owner = owner.trim();
    if owner.is_empty() || owner.len() > MAX_OWNER {
        return Err("A chat owner id is required.".to_string());
    }
    create_thread(
        &app,
        &state,
        project_id,
        provider_instance_id,
        model,
        None,
        Some(ThreadOwner {
            plugin_id: owner.to_string(),
            instructions: normalize_instructions(instructions),
        }),
    )
}

#[tauri::command(async)]
pub async fn agent_thread_set_instructions(
    app: AppHandle,
    state: State<'_, AgentManager>,
    thread_id: String,
    instructions: Option<String>,
) -> Result<AgentThread, String> {
    let mut state = state.lock();
    let index = thread_index(&state, &thread_id).ok_or_else(|| "Chat not found.".to_string())?;
    state.threads[index].instructions = normalize_instructions(instructions);
    let thread = state.threads[index].clone();
    save_threads(&state)?;
    events::emit(&app, events::THREAD_UPDATED, &thread);
    Ok(thread)
}

#[tauri::command(async)]
pub async fn agent_thread_mcp_set(
    state: State<'_, AgentManager>,
    thread_id: String,
    servers: Vec<McpServerConfig>,
) -> Result<(), String> {
    let servers = validate_servers(servers)?;
    let target = {
        let mut state = state.lock();
        let index =
            thread_index(&state, &thread_id).ok_or_else(|| "Chat not found.".to_string())?;
        let thread = state.threads[index].clone();
        if servers.is_empty() {
            state.thread_mcp.remove(&thread_id);
        } else {
            state.thread_mcp.insert(thread_id.clone(), servers);
        }
        let api = state
            .runtime
            .as_ref()
            .filter(|runtime| runtime.provider_id() == thread.provider_instance_id)
            .and_then(|runtime| runtime.opencode_api());
        api.zip(thread_working_path(&state, &thread))
    };
    if let Some((api, directory)) = target {
        sync_opencode_mcp(&state, &api, &directory, &thread_id)?;
    }
    Ok(())
}

#[tauri::command(async)]
pub async fn agent_thread_mcp_clear(
    state: State<'_, AgentManager>,
    thread_id: String,
) -> Result<(), String> {
    let target = {
        let mut state = state.lock();
        if state.thread_mcp.remove(&thread_id).is_none() {
            return Ok(());
        }
        let thread = state
            .threads
            .iter()
            .find(|thread| thread.id == thread_id)
            .cloned();
        let api = state
            .runtime
            .as_ref()
            .and_then(|runtime| runtime.opencode_api());
        let directory = thread.and_then(|thread| thread_working_path(&state, &thread));
        match (api, directory) {
            (Some(api), Some(directory)) => state
                .opencode_mcp_applied
                .remove(&directory)
                .map(|applied| (api, directory, applied.names)),
            _ => None,
        }
    };
    if let Some((api, directory, names)) = target {
        for name in names {
            opencode_remove(&api, &directory, &name);
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn server(name: &str) -> McpServerConfig {
        McpServerConfig {
            name: name.to_string(),
            kind: "http".to_string(),
            url: "http://127.0.0.1:4000/mcp/plugin/arc-assistant".to_string(),
            headers: BTreeMap::from([("Authorization".to_string(), "Bearer secret".to_string())]),
        }
    }

    #[test]
    fn validates_servers() {
        assert!(validate_servers(vec![server("arc")]).is_ok());
        assert!(validate_servers(vec![server("arc"), server("arc")]).is_err());
        assert!(validate_servers(vec![server("bad name")]).is_err());
        assert!(
            validate_servers((0..9).map(|index| server(&format!("s{index}"))).collect()).is_err()
        );
        let mut ftp = server("arc");
        ftp.url = "ftp://host".to_string();
        assert!(validate_servers(vec![ftp]).is_err());
        let mut stdio = server("arc");
        stdio.kind = "stdio".to_string();
        assert!(validate_servers(vec![stdio]).is_err());
        let mut injected = server("arc");
        injected
            .headers
            .insert("X".to_string(), "a\r\nb".to_string());
        assert!(validate_servers(vec![injected]).is_err());
    }

    #[test]
    fn builds_provider_payloads() {
        let servers = vec![server("arc")];
        assert_eq!(
            acp_mcp_servers(&servers),
            json!([{
                "type": "http",
                "name": "arc",
                "url": "http://127.0.0.1:4000/mcp/plugin/arc-assistant",
                "headers": [{ "name": "Authorization", "value": "Bearer secret" }],
            }])
        );
        let codex = codex_mcp_config(&servers).unwrap();
        assert_eq!(
            codex["mcp_servers.arc"]["http_headers"]["Authorization"],
            "Bearer secret"
        );
        assert_eq!(codex["mcp_servers.arc"]["tool_timeout_sec"], 600);
        assert!(codex_mcp_config(&[]).is_none());
        assert_eq!(
            opencode_remote_config(&servers[0]),
            json!({
                "type": "remote",
                "url": "http://127.0.0.1:4000/mcp/plugin/arc-assistant",
                "headers": { "Authorization": "Bearer secret" },
            })
        );
    }

    #[test]
    fn wraps_instructions_only_when_present() {
        assert_eq!(with_instructions(None, "hi".to_string()), "hi");
        assert_eq!(with_instructions(Some(""), "hi".to_string()), "hi");
        assert_eq!(
            with_instructions(Some("Be brief."), "hi".to_string()),
            "<instructions>\nBe brief.\n</instructions>\n\nhi"
        );
        assert_eq!(
            with_preferences(Some("Be brief."), false, "hi".to_string()),
            "<instructions>\nBe brief.\n</instructions>\n\nhi"
        );
        let preference = with_preferences(None, true, "hi".to_string());
        assert!(preference.contains("render_html"));
        assert!(preference.ends_with("</instructions>\n\nhi"));
        let combined = with_preferences(Some("Be brief."), true, "hi".to_string());
        assert!(combined.starts_with("<instructions>\nBe brief.\n\nWhen you present data"));
        assert_eq!(normalize_instructions(Some("  ".to_string())), None);
        assert_eq!(
            normalize_instructions(Some("x".repeat(9_000))).map(|text| text.len()),
            Some(8_000)
        );
    }

    #[test]
    fn owned_chats_and_mcp_headers_are_never_saved() {
        let (mut state, root) = super::super::test_support::terminal_test_state("mcp");
        state.threads[0].owner = Some("arc-assistant".to_string());
        state.threads[0].instructions = Some("Use arc tools.".to_string());
        state.store.set_ephemeral("thread-1", true);
        state
            .thread_mcp
            .insert("thread-1".to_string(), vec![server("arc")]);
        save_threads(&state).unwrap();
        let sink = super::super::test_support::RecordingSink::new();
        append_item(
            &sink,
            &mut state,
            "thread-1",
            mcp_unavailable_item("run-1", "Claude"),
        );
        let mut saved = String::new();
        for entry in walk(&root) {
            saved.push_str(&std::fs::read_to_string(entry).unwrap_or_default());
        }
        let _ = std::fs::remove_dir_all(&root);
        assert!(!saved.contains("arc-assistant"));
        assert!(!saved.contains("Use arc tools."));
        assert!(!saved.contains("did not accept Arc tools"));
        assert!(!saved.contains("Bearer"));
        assert_eq!(sink.names(), vec![events::ITEM_UPDATED.to_string()]);
    }

    #[test]
    fn owned_thread_updates_are_not_broadcast() {
        let sink = super::super::test_support::RecordingSink::new();
        events::emit(
            &sink,
            events::THREAD_UPDATED,
            json!({ "id": "a", "owner": "arc-assistant" }),
        );
        events::emit(&sink, events::THREAD_UPDATED, json!({ "id": "b" }));
        events::emit(
            &sink,
            events::RUN_UPDATED,
            json!({ "id": "c", "owner": "x" }),
        );
        assert_eq!(
            sink.names(),
            vec![
                events::THREAD_UPDATED.to_string(),
                events::RUN_UPDATED.to_string()
            ]
        );
    }

    struct MockOpencode {
        port: u16,
        requests: std::sync::Arc<std::sync::Mutex<Vec<(String, String)>>>,
        handle: Option<std::thread::JoinHandle<()>>,
    }

    impl MockOpencode {
        fn start(expected: usize) -> Self {
            use std::io::{Read, Write};
            use std::net::{TcpListener, TcpStream};
            use std::sync::{Arc, Mutex};
            use std::time::Duration;

            fn read_request(stream: &mut TcpStream) -> (String, String) {
                let mut buffer = Vec::new();
                let mut chunk = [0_u8; 1024];
                let header_end = loop {
                    let read = stream.read(&mut chunk).unwrap();
                    if read == 0 {
                        break buffer.len();
                    }
                    buffer.extend_from_slice(&chunk[..read]);
                    if let Some(index) = buffer.windows(4).position(|window| window == b"\r\n\r\n")
                    {
                        break index + 4;
                    }
                };
                let head = String::from_utf8_lossy(&buffer[..header_end]).to_string();
                let content_length = head
                    .lines()
                    .find_map(|line| {
                        let (name, value) = line.split_once(':')?;
                        if name.eq_ignore_ascii_case("content-length") {
                            value.trim().parse::<usize>().ok()
                        } else {
                            None
                        }
                    })
                    .unwrap_or(0);
                while buffer.len() < header_end + content_length {
                    let read = stream.read(&mut chunk).unwrap();
                    if read == 0 {
                        break;
                    }
                    buffer.extend_from_slice(&chunk[..read]);
                }
                let mut parts = head.lines().next().unwrap_or("").split_whitespace();
                (
                    parts.next().unwrap_or("").to_string(),
                    parts.next().unwrap_or("").to_string(),
                )
            }

            let listener = TcpListener::bind(("127.0.0.1", 0)).unwrap();
            let port = listener.local_addr().unwrap().port();
            let requests = Arc::new(Mutex::new(Vec::new()));
            let recorded = requests.clone();
            let handle = std::thread::spawn(move || {
                for _ in 0..expected {
                    let (mut stream, _) = listener.accept().unwrap();
                    stream
                        .set_read_timeout(Some(Duration::from_secs(5)))
                        .unwrap();
                    let request = read_request(&mut stream);
                    recorded.lock().unwrap().push(request);
                    stream
                        .write_all(
                            b"HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: 2\r\nConnection: close\r\n\r\n{}",
                        )
                        .unwrap();
                    stream.flush().unwrap();
                }
            });
            Self {
                port,
                requests,
                handle: Some(handle),
            }
        }

        fn finish(mut self) -> Vec<(String, String)> {
            self.handle.take().unwrap().join().unwrap();
            self.requests.lock().unwrap().clone()
        }
    }

    fn manager_with_servers(servers: Vec<McpServerConfig>) -> (AgentManager, std::path::PathBuf) {
        let (mut state, root) = super::super::test_support::terminal_test_state("mcp-sync");
        state.thread_mcp.insert("thread-1".to_string(), servers);
        let manager = AgentManager {
            inner: std::sync::Arc::new(std::sync::Mutex::new(state)),
            provider_lock: std::sync::Mutex::new(()),
            model_probes: std::sync::Mutex::new(HashMap::new()),
        };
        (manager, root)
    }

    #[test]
    fn removed_opencode_servers_are_disconnected() {
        let (manager, root) = manager_with_servers(vec![server("alpha"), server("beta")]);
        let mock = MockOpencode::start(4);
        let api = opencode::Api::new(mock.port, "secret", "1.20.0");
        let directory = "/tmp/arc-mcp-remove";
        sync_opencode_mcp(&manager, &api, directory, "thread-1").unwrap();
        manager
            .lock()
            .thread_mcp
            .insert("thread-1".to_string(), vec![server("alpha")]);
        sync_opencode_mcp(&manager, &api, directory, "thread-1").unwrap();
        let requests = mock.finish();
        let put = format!("/mcp?directory={directory}");
        let remove = format!("/mcp/beta/disconnect?directory={directory}");
        assert_eq!(
            requests,
            vec![
                ("POST".to_string(), put.clone()),
                ("POST".to_string(), put.clone()),
                ("POST".to_string(), remove),
                ("POST".to_string(), put),
            ]
        );
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn clearing_opencode_servers_removes_all() {
        let (manager, root) = manager_with_servers(vec![server("alpha")]);
        let mock = MockOpencode::start(2);
        let api = opencode::Api::new(mock.port, "secret", "1.20.0");
        let directory = "/tmp/arc-mcp-clear";
        sync_opencode_mcp(&manager, &api, directory, "thread-1").unwrap();
        manager.lock().thread_mcp.remove("thread-1");
        sync_opencode_mcp(&manager, &api, directory, "thread-1").unwrap();
        sync_opencode_mcp(&manager, &api, directory, "thread-1").unwrap();
        let requests = mock.finish();
        assert_eq!(
            requests,
            vec![
                ("POST".to_string(), format!("/mcp?directory={directory}")),
                (
                    "POST".to_string(),
                    format!("/mcp/alpha/disconnect?directory={directory}")
                ),
            ]
        );
        let state = manager.lock();
        let applied = state.opencode_mcp_applied.get(directory).unwrap();
        assert_eq!(applied.fingerprint, "");
        assert!(applied.names.is_empty());
        drop(state);
        let _ = std::fs::remove_dir_all(&root);
    }

    fn walk(root: &std::path::Path) -> Vec<std::path::PathBuf> {
        let mut files = Vec::new();
        for entry in std::fs::read_dir(root).into_iter().flatten().flatten() {
            let path = entry.path();
            if path.is_dir() {
                files.extend(walk(&path));
            } else {
                files.push(path);
            }
        }
        files
    }
}
