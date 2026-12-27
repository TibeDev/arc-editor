use super::*;
use axum::body::Bytes;
use axum::extract::State;
use axum::http::{header, HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::post;
use axum::{Json, Router};
use std::collections::BTreeMap;
use std::sync::Weak;

pub(super) const MAX_VISUAL_BYTES: usize = 1024 * 1024;
const MAX_TOOL_BODY_BYTES: usize = 2 * 1024 * 1024;
const MCP_SERVER_NAME: &str = "arc_preview";

#[derive(Clone, Debug)]
pub(super) struct ToolServerInfo {
    pub(super) port: u16,
    pub(super) secret: String,
}

#[derive(Clone, Debug)]
pub(super) struct ToolToken {
    pub(super) thread_id: String,
    pub(super) run_id: String,
}

#[derive(Clone)]
struct ServerContext {
    sink: Arc<dyn events::EventSink>,
    inner: Weak<Mutex<AgentState>>,
    secret: String,
}

pub(super) fn bind() -> Result<(std::net::TcpListener, u16, String), String> {
    let listener = std::net::TcpListener::bind(("127.0.0.1", 0))
        .map_err(|error| format!("Could not start Arc visual tools: {error}"))?;
    listener
        .set_nonblocking(true)
        .map_err(|error| format!("Could not start Arc visual tools: {error}"))?;
    let port = listener
        .local_addr()
        .map_err(|error| format!("Could not start Arc visual tools: {error}"))?
        .port();
    Ok((listener, port, random_hex(32)))
}

pub(super) fn spawn(
    sink: Arc<dyn events::EventSink>,
    inner: Weak<Mutex<AgentState>>,
    listener: std::net::TcpListener,
    secret: String,
) {
    let router = router(sink, inner, secret);
    tauri::async_runtime::spawn(async move {
        let Ok(listener) = tokio::net::TcpListener::from_std(listener) else {
            return;
        };
        let _ = axum::serve(listener, router).await;
    });
}

fn router(
    sink: Arc<dyn events::EventSink>,
    inner: Weak<Mutex<AgentState>>,
    secret: String,
) -> Router {
    let context = ServerContext {
        sink,
        inner,
        secret,
    };
    Router::new()
        .route("/mcp", post(handle_mcp))
        .with_state(context)
}

fn bearer(headers: &HeaderMap) -> Option<String> {
    let value = headers.get(header::AUTHORIZATION)?.to_str().ok()?;
    let token = value
        .strip_prefix("Bearer ")
        .or_else(|| value.strip_prefix("bearer "))?
        .trim();
    (!token.is_empty()).then(|| token.to_string())
}

fn authorize(context: &ServerContext, headers: &HeaderMap) -> Option<ToolToken> {
    let token = bearer(headers)?;
    if !token.starts_with(&format!("{}_", context.secret)) {
        return None;
    }
    let inner = context.inner.upgrade()?;
    let state = inner.lock_or_recover();
    state.tool_tokens.get(&token).cloned()
}

fn json_response(body: Value) -> Response {
    (
        StatusCode::OK,
        [(header::CONTENT_TYPE, "application/json")],
        Json(body),
    )
        .into_response()
}

fn rpc_error(id: Value, code: i64, message: &str) -> Response {
    json_response(json!({
        "jsonrpc": "2.0",
        "id": id,
        "error": { "code": code, "message": message }
    }))
}

fn tool_result(id: Value, value: Value) -> Response {
    json_response(json!({
        "jsonrpc": "2.0",
        "id": id,
        "result": {
            "content": [{ "type": "text", "text": value.to_string() }],
            "structuredContent": value,
            "isError": false
        }
    }))
}

async fn handle_mcp(
    State(context): State<ServerContext>,
    headers: HeaderMap,
    body: Bytes,
) -> Response {
    let Some(token) = authorize(&context, &headers) else {
        return (
            StatusCode::UNAUTHORIZED,
            [(header::CONTENT_TYPE, "text/plain")],
            "Unauthorized.",
        )
            .into_response();
    };
    if body.len() > MAX_TOOL_BODY_BYTES {
        return (
            StatusCode::PAYLOAD_TOO_LARGE,
            [(header::CONTENT_TYPE, "text/plain")],
            "Request body is too large.",
        )
            .into_response();
    }
    let request: Value = match serde_json::from_slice(&body) {
        Ok(value) => value,
        Err(_) => return rpc_error(Value::Null, -32700, "Invalid JSON."),
    };
    let id = request.get("id").cloned().unwrap_or(Value::Null);
    let Some(method) = request.get("method").and_then(Value::as_str) else {
        return rpc_error(id, -32600, "Missing method.");
    };
    let params = request.get("params").cloned().unwrap_or(Value::Null);
    match method {
        "initialize" => json_response(json!({
            "jsonrpc": "2.0",
            "id": id,
            "result": {
                "protocolVersion": params
                    .get("protocolVersion")
                    .and_then(Value::as_str)
                    .unwrap_or("2024-11-05"),
                "capabilities": { "tools": {} },
                "serverInfo": { "name": MCP_SERVER_NAME, "version": env!("CARGO_PKG_VERSION") }
            }
        })),
        "notifications/initialized" => StatusCode::ACCEPTED.into_response(),
        "tools/list" => json_response(json!({
            "jsonrpc": "2.0",
            "id": id,
            "result": { "tools": tool_definitions() }
        })),
        "tools/call" => handle_tool_call(&context, id, &params, &token),
        _ => rpc_error(id, -32601, "Method not found."),
    }
}

fn tool_definitions() -> Value {
    json!([
        {
            "name": "render_html",
            "description": "Publish a self-contained HTML visual (chart, table, dashboard, diagram, or mockup) inline in the chat. Arc injects a visual kit and theme CSS variables. Prefer kit classes over custom base CSS: .arc-card, .arc-grid, .arc-stat (.arc-stat-label, .arc-stat-value, .arc-stat-delta), .arc-table (.arc-num), .arc-badge[data-tone], .arc-callout[data-tone], .arc-progress with .arc-progress-bar and inline width, .arc-bars with .arc-bar and inline height, .arc-muted, .arc-note. Tone values: accent, success, warning, error, muted. Match the active theme with var(--app-canvas), var(--app-surface), var(--app-raised), var(--app-border), var(--app-text), var(--app-secondary), var(--app-muted), var(--app-accent), var(--app-accent-text), var(--app-success), var(--app-warning), var(--app-error), var(--font-ui), and var(--font-code) instead of hard-coded light or dark colors. Use separate render_html calls for alternative versions. Line and area graphs: use an empty .arc-graph element with data-arc-graph values and optional data-arc-labels, data-arc-min, data-arc-max, data-arc-unit, data-arc-label, data-arc-area, data-tone. Arc gauges: use an empty .arc-gauge element with data-arc-gauge and optional data-arc-unit=\"%\", data-arc-max, data-arc-label, data-tone. The injected kit script renders both automatically.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "title": { "type": "string", "description": "Optional short title." },
                    "html": { "type": "string", "description": "Complete HTML document or fragment, at most 1 MiB." }
                },
                "required": ["html"]
            }
        }
    ])
}

fn clean_title(value: Option<&Value>) -> Option<String> {
    value
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|title| !title.is_empty())
        .map(|title| title.chars().take(120).collect())
}

fn handle_tool_call(
    context: &ServerContext,
    id: Value,
    params: &Value,
    token: &ToolToken,
) -> Response {
    let Some(name) = params.get("name").and_then(Value::as_str) else {
        return rpc_error(id, -32602, "Missing tool name.");
    };
    let arguments = params
        .get("arguments")
        .cloned()
        .unwrap_or_else(|| json!({}));
    let Some(inner) = context.inner.upgrade() else {
        return rpc_error(id, -32000, "Arc is closing.");
    };
    let active = {
        let mut state = inner.lock_or_recover();
        ensure_thread_loaded(&mut state, &token.thread_id);
        active_run_id(&state, &token.thread_id).as_deref() == Some(token.run_id.as_str())
    };
    if !active {
        return rpc_error(id, -32000, "The visual tool call is no longer active.");
    }
    let item = match name {
        "render_html" => {
            let Some(html) = arguments.get("html").and_then(Value::as_str) else {
                return rpc_error(id, -32602, "HTML is required.");
            };
            if html.trim().is_empty() {
                return rpc_error(id, -32602, "HTML cannot be empty.");
            }
            if html.len() > MAX_VISUAL_BYTES {
                return rpc_error(id, -32602, "HTML must be 1 MiB or smaller.");
            }
            AgentItem {
                id: new_id("visual"),
                run_id: token.run_id.clone(),
                kind: "visual".to_string(),
                text: Some(html.to_string()),
                reasoning: None,
                name: clean_title(arguments.get("title")),
                input: None,
                output: None,
                status: None,
                message: None,
                subagent_id: None,
                attachments: None,
                created_at: iso_now(),
            }
        }
        other => return rpc_error(id, -32602, &format!("Unknown tool: {other}")),
    };
    let item_id = item.id.clone();
    let mut state = inner.lock_or_recover();
    let still_active =
        active_run_id(&state, &token.thread_id).as_deref() == Some(token.run_id.as_str());
    if !still_active {
        return rpc_error(id, -32000, "The visual tool call is no longer active.");
    }
    append_item(&*context.sink, &mut state, &token.thread_id, item);
    tool_result(id, json!({ "ok": true, "itemId": item_id }))
}

pub(super) fn mint_tool_token(
    state: &mut AgentState,
    thread_id: &str,
    run_id: &str,
) -> Option<String> {
    let info = state.tool_server.clone()?;
    let token = if let Some(existing) = state.thread_tool_tokens.get(thread_id).cloned() {
        existing
    } else {
        let token = format!("{}_{}", info.secret, random_hex(18));
        state
            .thread_tool_tokens
            .insert(thread_id.to_string(), token.clone());
        token
    };
    state.tool_tokens.insert(
        token.clone(),
        ToolToken {
            thread_id: thread_id.to_string(),
            run_id: run_id.to_string(),
        },
    );
    Some(token)
}

pub(super) fn revoke_tool_tokens_for_run(state: &mut AgentState, run_id: &str) {
    state.tool_tokens.retain(|_, token| token.run_id != run_id);
}

pub(super) fn revoke_tool_tokens_for_thread(state: &mut AgentState, thread_id: &str) {
    state
        .tool_tokens
        .retain(|_, token| token.thread_id != thread_id);
    state.thread_tool_tokens.remove(thread_id);
}

pub(super) fn builtin_mcp_server(state: &AgentState, thread_id: &str) -> Option<McpServerConfig> {
    let info = state.tool_server.as_ref()?;
    let active_run = active_run_id(state, thread_id)?;
    let token = state
        .tool_tokens
        .iter()
        .find(|(_, token)| token.thread_id == thread_id && token.run_id == active_run)
        .map(|(token, _)| token.clone())?;
    Some(McpServerConfig {
        name: MCP_SERVER_NAME.to_string(),
        kind: "http".to_string(),
        url: format!("http://127.0.0.1:{}/mcp", info.port),
        headers: BTreeMap::from([("Authorization".to_string(), format!("Bearer {token}"))]),
    })
}

pub(super) fn servers_for_thread(state: &AgentState, thread_id: &str) -> Vec<McpServerConfig> {
    let mut servers = state.thread_mcp.get(thread_id).cloned().unwrap_or_default();
    if let Some(server) = builtin_mcp_server(state, thread_id) {
        servers.push(server);
    }
    servers
}

pub(super) fn is_builtin_tool_name(name: &str) -> bool {
    let lower = name.trim().to_ascii_lowercase();
    if lower.is_empty() {
        return false;
    }
    let normalized = lower
        .replace(['-', '.', ':', '/', ' '], "_")
        .replace("__", "_");
    let has_server = normalized.contains("arc_preview") || lower.contains("arc preview");
    if !has_server {
        return false;
    }
    normalized.contains("render_html")
}

pub(super) fn is_builtin_tool_ref(server: Option<&str>, name: Option<&str>) -> bool {
    if let Some(server) = server {
        let server = server.trim().to_ascii_lowercase();
        if server == "arc_preview"
            || server.ends_with("__arc_preview")
            || server.ends_with("arc_preview")
        {
            if let Some(name) = name {
                return is_builtin_tool_name(&format!("arc_preview_{name}"));
            }
            return true;
        }
    }
    name.is_some_and(is_builtin_tool_name)
}

pub(super) fn is_builtin_tool_item(item: &AgentItem) -> bool {
    item.kind == "tool"
        && (item.name.as_deref().is_some_and(is_builtin_tool_name)
            || item
                .input
                .as_ref()
                .and_then(|input| input.get("name").or_else(|| input.get("tool")))
                .and_then(Value::as_str)
                .is_some_and(is_builtin_tool_name))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::agent::manager::test_support::{terminal_test_state, RecordingSink};

    fn server_state(label: &str) -> (Arc<Mutex<AgentState>>, std::path::PathBuf, String) {
        let (mut state, root) = terminal_test_state(label);
        state.tool_server = Some(ToolServerInfo {
            port: 0,
            secret: "testsecret".to_string(),
        });
        state.runs.insert(
            "run-1".into(),
            AgentRun {
                id: "run-1".into(),
                thread_id: "thread-1".into(),
                status: RunStatus::Running,
                started_at: "now".into(),
                ended_at: None,
                error: None,
            },
        );
        let token = mint_tool_token(&mut state, "thread-1", "run-1").unwrap();
        (Arc::new(Mutex::new(state)), root, token)
    }

    async fn start_server(
        inner: Arc<Mutex<AgentState>>,
        sink: Arc<RecordingSink>,
    ) -> (u16, tokio::task::JoinHandle<()>) {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = listener.local_addr().unwrap().port();
        let state: Arc<Mutex<AgentState>> = inner;
        let sink_dyn: Arc<dyn events::EventSink> = sink;
        let router = router(sink_dyn, Arc::downgrade(&state), "testsecret".to_string());
        let handle = tokio::spawn(async move {
            let _ = axum::serve(listener, router).await;
        });
        (port, handle)
    }

    async fn rpc(
        client: &reqwest::Client,
        port: u16,
        token: Option<&str>,
        body: Value,
    ) -> reqwest::Response {
        let mut request = client.post(format!("http://127.0.0.1:{port}/mcp"));
        if let Some(token) = token {
            request = request.header(header::AUTHORIZATION, format!("Bearer {token}"));
        }
        request.json(&body).send().await.unwrap()
    }

    #[tokio::test]
    async fn handshake_auth_tools_and_persistence() {
        let (inner, root, token) = server_state("tool-server");
        let sink = Arc::new(RecordingSink::new());
        let (port, handle) = start_server(inner.clone(), sink.clone()).await;
        let client = reqwest::Client::new();
        let init = json!({ "jsonrpc": "2.0", "id": 1, "method": "initialize", "params": { "protocolVersion": "2024-11-05" } });

        let unauthorized = rpc(&client, port, None, init.clone()).await;
        assert_eq!(unauthorized.status(), StatusCode::UNAUTHORIZED);
        let wrong = rpc(&client, port, Some("wrong"), init.clone()).await;
        assert_eq!(wrong.status(), StatusCode::UNAUTHORIZED);

        let response = rpc(&client, port, Some(&token), init).await;
        assert_eq!(response.status(), 200);
        let body: Value = response.json().await.unwrap();
        assert_eq!(body["result"]["serverInfo"]["name"], "arc_preview");

        let note = rpc(
            &client,
            port,
            Some(&token),
            json!({ "jsonrpc": "2.0", "method": "notifications/initialized" }),
        )
        .await;
        assert_eq!(note.status(), StatusCode::ACCEPTED);

        let list = rpc(
            &client,
            port,
            Some(&token),
            json!({ "jsonrpc": "2.0", "id": 2, "method": "tools/list" }),
        )
        .await
        .json::<Value>()
        .await
        .unwrap();
        let names: Vec<&str> = list["result"]["tools"]
            .as_array()
            .unwrap()
            .iter()
            .filter_map(|tool| tool["name"].as_str())
            .collect();
        assert_eq!(names, vec!["render_html"]);

        let visual = rpc(
            &client,
            port,
            Some(&token),
            json!({
                "jsonrpc": "2.0",
                "id": 3,
                "method": "tools/call",
                "params": { "name": "render_html", "arguments": { "title": "Chart", "html": "<svg></svg>" } }
            }),
        )
        .await
        .json::<Value>()
        .await
        .unwrap();
        let visual_result =
            serde_json::from_str::<Value>(visual["result"]["content"][0]["text"].as_str().unwrap())
                .unwrap();
        assert_eq!(visual_result["ok"], true);
        let item_id = visual_result["itemId"].as_str().unwrap().to_string();

        {
            let state = inner.lock_or_recover();
            let items = state.items.get("thread-1").unwrap();
            assert_eq!(items.len(), 1);
            assert_eq!(items[0].kind, "visual");
            assert_eq!(items[0].id, item_id);
            assert_eq!(items[0].name.as_deref(), Some("Chart"));
            assert_eq!(items[0].text.as_deref(), Some("<svg></svg>"));
        }
        let records = inner
            .lock_or_recover()
            .store
            .read_records("thread-1")
            .unwrap();
        let persisted = records
            .iter()
            .filter(|record| matches!(record, super::AgentRecord::Item { item } if item.kind == "visual"))
            .count();
        assert_eq!(persisted, 1);
        assert_eq!(sink.payloads(events::ITEM_UPDATED).len(), 1);

        handle.abort();
        let _ = std::fs::remove_dir_all(root);
    }

    #[tokio::test]
    async fn rejects_invalid_and_oversized_tool_input() {
        let (inner, root, token) = server_state("tool-server-invalid");
        let sink = Arc::new(RecordingSink::new());
        let (port, handle) = start_server(inner.clone(), sink).await;
        let client = reqwest::Client::new();
        let call = |args: Value| {
            json!({
                "jsonrpc": "2.0",
                "id": 1,
                "method": "tools/call",
                "params": { "name": "render_html", "arguments": args }
            })
        };
        for args in [
            json!({ "html": "   " }),
            json!({ "html": "x".repeat(MAX_VISUAL_BYTES + 1) }),
            json!({ "nope": "x" }),
        ] {
            let response = rpc(&client, port, Some(&token), call(args)).await;
            let status = response.status();
            let text = response.text().await.unwrap();
            let response: Value = serde_json::from_str(&text)
                .unwrap_or_else(|error| panic!("status {status} body {text:?}: {error}"));
            assert!(response.get("error").is_some(), "{response}");
        }
        let unknown = rpc(
            &client,
            port,
            Some(&token),
            json!({
                "jsonrpc": "2.0",
                "id": 2,
                "method": "tools/call",
                "params": { "name": "other", "arguments": {} }
            }),
        )
        .await
        .json::<Value>()
        .await
        .unwrap();
        assert!(unknown.get("error").is_some());
        handle.abort();
        let _ = std::fs::remove_dir_all(root);
    }

    #[test]
    fn revoking_a_run_token_rejects_calls_and_builtin_server_uses_active_token() {
        let (mut state, root) = terminal_test_state("tool-token-revoke");
        state.tool_server = Some(ToolServerInfo {
            port: 45123,
            secret: "secret".to_string(),
        });
        state.runs.insert(
            "run-1".into(),
            AgentRun {
                id: "run-1".into(),
                thread_id: "thread-1".into(),
                status: RunStatus::Running,
                started_at: "now".into(),
                ended_at: None,
                error: None,
            },
        );
        let token = mint_tool_token(&mut state, "thread-1", "run-1").unwrap();
        let config = builtin_mcp_server(&state, "thread-1").unwrap();
        assert_eq!(config.name, "arc_preview");
        assert_eq!(config.url, "http://127.0.0.1:45123/mcp");
        assert_eq!(
            config.headers.get("Authorization").unwrap(),
            &format!("Bearer {token}")
        );
        revoke_tool_tokens_for_run(&mut state, "run-1");
        assert!(state.tool_tokens.is_empty());
        assert!(builtin_mcp_server(&state, "thread-1").is_none());
        let again = mint_tool_token(&mut state, "thread-1", "run-1").unwrap();
        assert_eq!(again, token);
        revoke_tool_tokens_for_thread(&mut state, "thread-1");
        assert!(state.thread_tool_tokens.is_empty());
        let _ = std::fs::remove_dir_all(root);
    }

    #[test]
    fn recognizes_builtin_tool_names_from_provider_fixtures() {
        for name in [
            "arc_preview_render_html",
            "mcp__arc_preview__render_html",
            "arc-preview-render-html",
        ] {
            assert!(is_builtin_tool_name(name), "{name}");
        }
        assert!(!is_builtin_tool_name("shell"));
        assert!(!is_builtin_tool_name("render_html"));
        assert!(!is_builtin_tool_name("arc_preview.preview_app"));
        assert!(is_builtin_tool_ref(
            Some("arc_preview"),
            Some("render_html")
        ));
        assert!(!is_builtin_tool_ref(
            Some("arc_preview"),
            Some("preview_app")
        ));
        assert!(!is_builtin_tool_ref(Some("other"), Some("render_html")));
    }
}
