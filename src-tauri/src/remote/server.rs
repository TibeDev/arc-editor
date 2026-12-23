use crate::http::mime_type;
use crate::remote::{
    auth, config::RemoteConfig, fs as workspace_fs, rpc, tailscale::TailscaleInfo, ws, Ctx,
    WorkspaceState,
};
use crate::sync::MutexExt;
use axum::extract::{ConnectInfo, Query, Request, State, WebSocketUpgrade};
use axum::http::{header, HeaderMap, HeaderValue, Method, StatusCode, Uri};
use axum::middleware::{self, Next};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::net::{IpAddr, SocketAddr};
use std::path::{Component, Path, PathBuf};
use std::sync::Arc;
use tauri::Manager;

#[derive(Clone)]
pub struct AppState {
    pub ctx: Arc<Ctx>,
}

const APP_ORIGINS: [&str; 4] = [
    "capacitor://localhost",
    "ionic://localhost",
    "https://localhost",
    "http://localhost",
];

const DEV_ORIGINS: [&str; 2] = ["http://localhost:5173", "http://127.0.0.1:5173"];
const MAX_WS_MESSAGE_BYTES: usize = 12 * 1024 * 1024;

fn is_app_origin_with(origin: &str, include_dev: bool) -> bool {
    APP_ORIGINS
        .iter()
        .chain(DEV_ORIGINS.iter().filter(|_| include_dev))
        .any(|allowed| allowed.eq_ignore_ascii_case(origin))
}

fn is_app_origin(origin: &str) -> bool {
    is_app_origin_with(origin, cfg!(debug_assertions))
}

fn cors_headers(response: &mut Response, origin: &str) {
    let Ok(value) = HeaderValue::from_str(origin) else {
        return;
    };
    let headers = response.headers_mut();
    headers.insert(header::ACCESS_CONTROL_ALLOW_ORIGIN, value);
    headers.insert(header::VARY, HeaderValue::from_static("Origin"));
    headers.insert(
        header::ACCESS_CONTROL_ALLOW_CREDENTIALS,
        HeaderValue::from_static("true"),
    );
    headers.insert(
        header::ACCESS_CONTROL_ALLOW_METHODS,
        HeaderValue::from_static("GET, POST, OPTIONS"),
    );
    headers.insert(
        header::ACCESS_CONTROL_ALLOW_HEADERS,
        HeaderValue::from_static("authorization, content-type, accept, x-arc-csrf"),
    );
    headers.insert(
        header::ACCESS_CONTROL_MAX_AGE,
        HeaderValue::from_static("600"),
    );
}

async fn cors(request: Request, next: Next) -> Response {
    let origin = request
        .headers()
        .get(header::ORIGIN)
        .and_then(|value| value.to_str().ok())
        .filter(|value| is_app_origin(value))
        .map(str::to_string);
    if request.method() == Method::OPTIONS && origin.is_some() {
        let mut response = StatusCode::NO_CONTENT.into_response();
        if let Some(origin) = origin.as_deref() {
            cors_headers(&mut response, origin);
        }
        return response;
    }
    let mut response = next.run(request).await;
    if let Some(origin) = origin.as_deref() {
        cors_headers(&mut response, origin);
    }
    response
}

pub fn router(ctx: Arc<Ctx>) -> Router {
    let state = AppState { ctx };
    Router::new()
        .route("/api/access", post(access))
        .route("/api/logout", post(logout))
        .route("/api/health", get(health))
        .route("/api/bootstrap", get(bootstrap))
        .route("/api/workspace/tree", get(tree))
        .route("/api/workspace/file", get(file))
        .route("/api/workspace/meta", get(meta))
        .route("/api/ws", get(ws_upgrade))
        .route("/api/peer/identity", get(peer_identity))
        .route("/api/peer/request", post(peer_request))
        .route("/api/peer/complete", post(peer_complete))
        .route("/api/peer/join", post(peer_join))
        .route("/api/peer/ws", get(peer_ws_upgrade))
        .fallback(static_asset)
        .with_state(state)
        .layer(middleware::from_fn(cors))
}

async fn health() -> &'static str {
    "ok"
}

fn unauthorized() -> Response {
    (StatusCode::UNAUTHORIZED, "Not paired with Arc.").into_response()
}

fn bad_request(message: &str) -> Response {
    (StatusCode::BAD_REQUEST, message.to_string()).into_response()
}

fn hostname_of(host: &str) -> String {
    if let Some(rest) = host.strip_prefix('[') {
        return rest.split(']').next().unwrap_or(rest).to_string();
    }
    host.split(':').next().unwrap_or(host).to_string()
}

fn host_is_allowed(host: &str, config: &RemoteConfig, tailscale: &TailscaleInfo) -> bool {
    let hostname = hostname_of(host);
    if config.allowed_hosts.iter().any(|allowed| {
        allowed.eq_ignore_ascii_case(host) || allowed.eq_ignore_ascii_case(&hostname)
    }) {
        return true;
    }
    if config.public_host.as_deref().is_some_and(|public| {
        public.eq_ignore_ascii_case(&hostname) || public.eq_ignore_ascii_case(host)
    }) {
        return true;
    }
    if hostname.eq_ignore_ascii_case("localhost") || hostname.parse::<IpAddr>().is_ok() {
        return true;
    }
    if tailscale
        .dns_name
        .as_deref()
        .is_some_and(|name| name.eq_ignore_ascii_case(&hostname))
    {
        return true;
    }
    tailscale
        .ips
        .iter()
        .any(|ip| ip.eq_ignore_ascii_case(&hostname))
}

fn host_allowed(ctx: &Ctx, headers: &HeaderMap) -> Option<String> {
    let host = headers.get(header::HOST)?.to_str().ok()?.to_string();
    let config = ctx.config.lock_or_recover().clone();
    let tailscale = crate::remote::cached_tailscale(ctx);
    host_is_allowed(&host, &config, &tailscale).then_some(host)
}

fn origin_matches(headers: &HeaderMap, host: &str) -> bool {
    let Some(origin) = headers
        .get(header::ORIGIN)
        .and_then(|value| value.to_str().ok())
    else {
        return true;
    };
    if is_app_origin(origin) {
        return true;
    }
    origin.eq_ignore_ascii_case(&format!("http://{host}"))
        || origin.eq_ignore_ascii_case(&format!("https://{host}"))
}

fn session_token(headers: &HeaderMap) -> Option<String> {
    let cookies = headers.get(header::COOKIE)?.to_str().ok()?;
    for cookie in cookies.split(';') {
        let cookie = cookie.trim();
        if let Some(value) = cookie.strip_prefix("arc_session=") {
            return Some(value.to_string());
        }
    }
    None
}

fn bearer_token(headers: &HeaderMap) -> Option<String> {
    let value = headers.get(header::AUTHORIZATION)?.to_str().ok()?;
    let token = value
        .strip_prefix("Bearer ")
        .or_else(|| value.strip_prefix("bearer "))?
        .trim();
    (!token.is_empty()).then(|| token.to_string())
}

fn request_token(headers: &HeaderMap) -> Option<String> {
    bearer_token(headers).or_else(|| session_token(headers))
}

fn authorize(state: &AppState, headers: &HeaderMap) -> Option<(String, Vec<String>)> {
    let token = request_token(headers)?;
    let session = state.ctx.auth.lock_or_recover().find(&token);
    if let Some(session) = session {
        return Some((token, session.scopes));
    }
    if bearer_token(headers).is_some() && state.ctx.peer().auth_peer_token(&token).is_ok() {
        let scopes = auth::ALL_SCOPES
            .iter()
            .map(|scope| scope.to_string())
            .collect();
        return Some((token, scopes));
    }
    None
}

fn session_cookie(token: &str, headers: &HeaderMap) -> String {
    let secure = headers
        .get("x-forwarded-proto")
        .and_then(|value| value.to_str().ok())
        .map(|value| value.eq_ignore_ascii_case("https"))
        .unwrap_or(false);
    format!(
        "arc_session={token}; HttpOnly; SameSite=Strict; Path=/; Max-Age={}{}",
        auth::SESSION_TTL_SECONDS,
        if secure { "; Secure" } else { "" }
    )
}

async fn access(
    State(state): State<AppState>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    Json(body): Json<Value>,
) -> Response {
    let Some(host) = host_allowed(&state.ctx, &headers) else {
        return bad_request("Host is not allowed.");
    };
    if !origin_matches(&headers, &host) {
        return bad_request("Origin is not allowed.");
    }
    if !state
        .ctx
        .auth
        .lock_or_recover()
        .rate_limit_ok(&peer.ip().to_string())
    {
        return (
            StatusCode::TOO_MANY_REQUESTS,
            "Too many access attempts. Try again shortly.",
        )
            .into_response();
    }
    let token = body.get("token").and_then(Value::as_str).unwrap_or("");
    let config = state.ctx.config.lock_or_recover().clone();
    if !access_token_valid(&config, token, crate::agent::ids::now_millis()) {
        return unauthorized();
    }
    let label = headers
        .get(header::USER_AGENT)
        .and_then(|value| value.to_str().ok())
        .unwrap_or("Browser")
        .chars()
        .take(80)
        .collect::<String>();
    let device_id = body.get("deviceId").and_then(Value::as_str);
    let session = state
        .ctx
        .auth
        .lock_or_recover()
        .create_session(&label, device_id);
    crate::remote::sync_push_sessions(&state.ctx);
    let csrf = auth::csrf_for(&session);
    (
        StatusCode::OK,
        [(header::SET_COOKIE, session_cookie(&session, &headers))],
        Json(json!({ "token": session, "csrfToken": csrf, "label": label })),
    )
        .into_response()
}

pub(crate) fn access_token_valid(config: &RemoteConfig, token: &str, now: u64) -> bool {
    let expected = config.access_token.as_deref().unwrap_or("");
    !expected.is_empty()
        && auth::constant_time_eq(expected, token)
        && !config.access_token_expired(now)
}

async fn logout(State(state): State<AppState>, headers: HeaderMap) -> Response {
    let Some(host) = host_allowed(&state.ctx, &headers) else {
        return bad_request("Host is not allowed.");
    };
    if !origin_matches(&headers, &host) {
        return bad_request("Origin is not allowed.");
    }
    let Some((token, _)) = authorize(&state, &headers) else {
        return unauthorized();
    };
    if bearer_token(&headers).is_none() {
        let csrf = headers
            .get("x-arc-csrf")
            .and_then(|value| value.to_str().ok())
            .unwrap_or("");
        if !rpc::csrf_ok(&token, csrf) {
            return (StatusCode::FORBIDDEN, "Invalid CSRF token.").into_response();
        }
    }
    let session_id = state
        .ctx
        .auth
        .lock_or_recover()
        .find(&token)
        .map(|session| session.id);
    if let Some(id) = session_id {
        state.ctx.auth.lock_or_recover().revoke(&id);
        crate::remote::sync_push_sessions(&state.ctx);
    }
    (
        StatusCode::OK,
        [(
            "set-cookie",
            "arc_session=; Max-Age=0; Path=/; SameSite=Strict; HttpOnly",
        )],
        Json(json!({ "ok": true })),
    )
        .into_response()
}

fn check_request_origin(ctx: &Ctx, headers: &HeaderMap) -> Result<(), &'static str> {
    let Some(host) = host_allowed(ctx, headers) else {
        return Err("Host is not allowed.");
    };
    if !origin_matches(headers, &host) {
        return Err("Origin is not allowed.");
    }
    Ok(())
}

async fn bootstrap(State(state): State<AppState>, headers: HeaderMap) -> Response {
    if let Err(message) = check_request_origin(&state.ctx, &headers) {
        return bad_request(message);
    }
    let Some((token, _)) = authorize(&state, &headers) else {
        return unauthorized();
    };
    let mut body = crate::remote::bootstrap(&state.ctx);
    if let Value::Object(map) = &mut body {
        map.insert("csrfToken".into(), Value::String(auth::csrf_for(&token)));
    }
    Json(body).into_response()
}

async fn tree(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(query): Query<HashMap<String, String>>,
) -> Response {
    if let Err(message) = check_request_origin(&state.ctx, &headers) {
        return bad_request(message);
    }
    let Some((_, scopes)) = authorize(&state, &headers) else {
        return unauthorized();
    };
    if !scopes.iter().any(|scope| scope == "files:read") {
        return (StatusCode::FORBIDDEN, "No file access.").into_response();
    }
    let Some(root) = workspace_root(&state.ctx) else {
        return (StatusCode::CONFLICT, "No workspace is open in Arc.").into_response();
    };
    let path = query.get("path").map(String::as_str).unwrap_or("");
    match workspace_fs::list(&root, path) {
        Ok(entries) => Json(json!({ "entries": entries })).into_response(),
        Err(error) => (StatusCode::BAD_REQUEST, error).into_response(),
    }
}

async fn file(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(query): Query<HashMap<String, String>>,
) -> Response {
    if let Err(message) = check_request_origin(&state.ctx, &headers) {
        return bad_request(message);
    }
    let Some((_, scopes)) = authorize(&state, &headers) else {
        return unauthorized();
    };
    if !scopes.iter().any(|scope| scope == "files:read") {
        return (StatusCode::FORBIDDEN, "No file access.").into_response();
    }
    let Some(root) = workspace_root(&state.ctx) else {
        return (StatusCode::CONFLICT, "No workspace is open in Arc.").into_response();
    };
    let path = query.get("path").map(String::as_str).unwrap_or("");
    match workspace_fs::read_file(&root, path) {
        Ok((bytes, mime)) => Response::builder()
            .status(StatusCode::OK)
            .header(header::CONTENT_TYPE, mime)
            .header(header::X_CONTENT_TYPE_OPTIONS, "nosniff")
            .header("cross-origin-resource-policy", "same-origin")
            .header("content-security-policy", "default-src 'none'; sandbox")
            .body(bytes.into())
            .unwrap_or_else(|_| {
                (StatusCode::INTERNAL_SERVER_ERROR, "Read failed.").into_response()
            }),
        Err(error) => (StatusCode::BAD_REQUEST, error).into_response(),
    }
}

async fn meta(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(query): Query<HashMap<String, String>>,
) -> Response {
    if let Err(message) = check_request_origin(&state.ctx, &headers) {
        return bad_request(message);
    }
    let Some((_, scopes)) = authorize(&state, &headers) else {
        return unauthorized();
    };
    if !scopes.iter().any(|scope| scope == "files:read") {
        return (StatusCode::FORBIDDEN, "No file access.").into_response();
    }
    let Some(root) = workspace_root(&state.ctx) else {
        return (StatusCode::CONFLICT, "No workspace is open in Arc.").into_response();
    };
    let path = query.get("path").map(String::as_str).unwrap_or("");
    match workspace_fs::meta(&root, path) {
        Ok(meta) => Json(meta).into_response(),
        Err(error) => (StatusCode::BAD_REQUEST, error).into_response(),
    }
}

async fn ws_upgrade(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(query): Query<HashMap<String, String>>,
    upgrade: WebSocketUpgrade,
) -> Response {
    let Some(host) = host_allowed(&state.ctx, &headers) else {
        return bad_request("Host is not allowed.");
    };
    if headers.get(header::ORIGIN).is_none() || !origin_matches(&headers, &host) {
        return bad_request("Origin is not allowed.");
    }
    let Some(token) = upgrade_token(&headers, &query) else {
        return unauthorized();
    };
    let known = state.ctx.auth.lock_or_recover().find(&token).is_some()
        || (bearer_token(&headers).is_some() && state.ctx.peer().auth_peer_token(&token).is_ok());
    if !known {
        return unauthorized();
    }
    let ctx = state.ctx.clone();
    upgrade
        .max_message_size(MAX_WS_MESSAGE_BYTES)
        .max_frame_size(MAX_WS_MESSAGE_BYTES)
        .on_upgrade(move |socket| ws::run(ctx, socket, token))
}

async fn peer_identity(
    State(state): State<AppState>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
) -> Response {
    if let Err(message) = check_peer_host(&state.ctx, &headers) {
        return bad_request(message);
    }
    if !state
        .ctx
        .auth
        .lock_or_recover()
        .rate_limit_ok(&peer.ip().to_string())
    {
        return (StatusCode::TOO_MANY_REQUESTS, "Too many requests.").into_response();
    }
    Json(state.ctx.peer().identity()).into_response()
}

fn check_peer_host(ctx: &Ctx, headers: &HeaderMap) -> Result<(), &'static str> {
    host_allowed(ctx, headers)
        .map(|_| ())
        .ok_or("Host is not allowed.")
}

fn peer_rate_ok(ctx: &Ctx, peer: SocketAddr) -> bool {
    ctx.auth
        .lock_or_recover()
        .rate_limit_ok(&peer.ip().to_string())
}

async fn peer_request(
    State(state): State<AppState>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    Json(body): Json<crate::peer::protocol::PeerRequestBody>,
) -> Response {
    if let Err(message) = check_peer_host(&state.ctx, &headers) {
        return bad_request(message);
    }
    if !peer_rate_ok(&state.ctx, peer) {
        return (StatusCode::TOO_MANY_REQUESTS, "Too many requests.").into_response();
    }
    match state
        .ctx
        .peer()
        .receive_request(body, peer.ip().to_string())
    {
        Ok(()) => Json(json!({ "ok": true })).into_response(),
        Err(error) => bad_request(&error),
    }
}

async fn peer_complete(
    State(state): State<AppState>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    Json(body): Json<crate::peer::protocol::PeerCompleteBody>,
) -> Response {
    if let Err(message) = check_peer_host(&state.ctx, &headers) {
        return bad_request(message);
    }
    if !peer_rate_ok(&state.ctx, peer) {
        return (StatusCode::TOO_MANY_REQUESTS, "Too many requests.").into_response();
    }
    match state.ctx.peer().receive_complete(body) {
        Ok(()) => Json(json!({ "ok": true })).into_response(),
        Err(error) => bad_request(&error),
    }
}

async fn peer_join(
    State(state): State<AppState>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    Json(body): Json<crate::peer::protocol::PeerJoinBody>,
) -> Response {
    if let Err(message) = check_peer_host(&state.ctx, &headers) {
        return bad_request(message);
    }
    if !peer_rate_ok(&state.ctx, peer) {
        return (StatusCode::TOO_MANY_REQUESTS, "Too many requests.").into_response();
    }
    let config = state.ctx.config.lock_or_recover().clone();
    if !access_token_valid(&config, &body.access_token, crate::agent::ids::now_millis()) {
        return unauthorized();
    }
    match state.ctx.peer().receive_join(body, peer.ip().to_string()) {
        Ok(response) => Json(response).into_response(),
        Err(error) => bad_request(&error),
    }
}

async fn peer_ws_upgrade(
    State(state): State<AppState>,
    headers: HeaderMap,
    upgrade: WebSocketUpgrade,
) -> Response {
    if let Err(message) = check_peer_host(&state.ctx, &headers) {
        return bad_request(message);
    }
    let Some(token) = bearer_token(&headers) else {
        return (StatusCode::UNAUTHORIZED, "Peer token is required.").into_response();
    };
    let record = match state.ctx.peer().auth_peer_token(&token) {
        Ok(record) => record,
        Err(crate::peer::store::PeerAuthError::Revoked) => {
            return (StatusCode::FORBIDDEN, "Peer access was revoked.").into_response()
        }
        Err(crate::peer::store::PeerAuthError::Invalid) => {
            return (StatusCode::UNAUTHORIZED, "Invalid peer token.").into_response()
        }
    };
    let runtime = state.ctx.peer();
    upgrade
        .max_message_size(MAX_WS_MESSAGE_BYTES)
        .max_frame_size(MAX_WS_MESSAGE_BYTES)
        .on_upgrade(move |socket| async move {
            runtime.run_inbound_socket(socket, record.environment_id);
        })
}

fn upgrade_token(headers: &HeaderMap, query: &HashMap<String, String>) -> Option<String> {
    if let Some(token) = request_token(headers) {
        return Some(token);
    }
    let from_app = headers
        .get(header::ORIGIN)
        .and_then(|value| value.to_str().ok())
        .is_some_and(is_app_origin);
    query
        .get("session")
        .filter(|_| from_app)
        .filter(|token| !token.is_empty())
        .cloned()
}

fn workspace_root(ctx: &Ctx) -> Option<PathBuf> {
    ctx.app
        .state::<WorkspaceState>()
        .0
        .lock_or_recover()
        .clone()
}

fn dist_root(ctx: &Ctx) -> PathBuf {
    if let Ok(resources) = ctx.app.path().resource_dir() {
        let candidate = resources.join("remote-dist");
        if candidate.join("index.html").exists() {
            return candidate;
        }
        if resources.join("index.html").exists() {
            return resources;
        }
    }
    Path::new(env!("CARGO_MANIFEST_DIR")).join("remote-dist")
}

fn resolve_static_asset(root: &Path, uri_path: &str) -> Option<PathBuf> {
    if uri_path.starts_with("/api/") {
        return None;
    }
    let relative = uri_path.strip_prefix('/').unwrap_or(uri_path);
    let relative = if relative.is_empty() {
        "index.html"
    } else {
        relative
    };
    if relative.contains('\0') {
        return None;
    }
    let path = Path::new(relative);
    if path.is_absolute()
        || !path
            .components()
            .all(|component| matches!(component, Component::Normal(_)))
    {
        return None;
    }
    let canonical_root = dunce::canonicalize(root).ok()?;
    let joined = canonical_root.join(relative);
    let candidate = match dunce::canonicalize(&joined) {
        Ok(candidate) if candidate.starts_with(&canonical_root) => candidate,
        Ok(_) => return None,
        Err(_) => dunce::canonicalize(canonical_root.join("index.html")).ok()?,
    };
    if candidate.is_file() {
        return Some(candidate);
    }
    let index = dunce::canonicalize(canonical_root.join("index.html")).ok()?;
    index.starts_with(&canonical_root).then_some(index)
}

async fn static_asset(State(state): State<AppState>, uri: Uri) -> Response {
    let root = dist_root(&state.ctx);
    let Some(candidate) = resolve_static_asset(&root, uri.path()) else {
        return (StatusCode::NOT_FOUND, "Not found.").into_response();
    };
    let Ok(body) = std::fs::read(&candidate) else {
        return (
            StatusCode::SERVICE_UNAVAILABLE,
            "Remote UI is not built. Run `npm run build:remote`.",
        )
            .into_response();
    };
    let is_index = candidate.ends_with("index.html");
    let cache = if uri.path().starts_with("/assets/") {
        "public, max-age=31536000, immutable"
    } else {
        "no-cache"
    };
    let mut builder = Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, mime_type(&candidate))
        .header(header::X_CONTENT_TYPE_OPTIONS, "nosniff")
        .header("cross-origin-resource-policy", "same-origin")
        .header(header::CACHE_CONTROL, cache);
    if is_index {
        builder = builder
            .header(header::X_FRAME_OPTIONS, "DENY")
            .header(
                "content-security-policy",
                "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' ws: wss:; font-src 'self' data:; frame-ancestors 'none'; base-uri 'none'",
            );
    }
    builder.body(body.into()).unwrap_or_else(|_| {
        (StatusCode::INTERNAL_SERVER_ERROR, "Could not serve asset.").into_response()
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn info() -> TailscaleInfo {
        TailscaleInfo {
            running: true,
            dns_name: Some("arc-box.tailnet.ts.net".to_string()),
            ips: vec!["100.64.1.2".to_string()],
            ..TailscaleInfo::default()
        }
    }

    fn headers(pairs: &[(&'static str, &str)]) -> HeaderMap {
        let mut map = HeaderMap::new();
        for (name, value) in pairs {
            map.insert(*name, HeaderValue::from_str(value).unwrap());
        }
        map
    }

    #[test]
    fn query_session_token_is_only_accepted_from_app_origins() {
        let query = HashMap::from([("session".to_string(), "abc".to_string())]);
        assert_eq!(upgrade_token(&headers(&[]), &query), None);
        assert_eq!(
            upgrade_token(&headers(&[("origin", "http://192.168.1.5:4780")]), &query),
            None
        );
        assert_eq!(
            upgrade_token(&headers(&[("origin", "capacitor://localhost")]), &query),
            Some("abc".to_string())
        );
        assert_eq!(
            upgrade_token(
                &headers(&[
                    ("origin", "http://192.168.1.5:4780"),
                    ("cookie", "arc_session=cookie-token")
                ]),
                &query
            ),
            Some("cookie-token".to_string())
        );
    }

    #[test]
    fn dev_origins_are_debug_only() {
        assert!(!is_app_origin_with("http://localhost:5173", false));
        assert!(!is_app_origin_with("http://127.0.0.1:5173", false));
        assert!(is_app_origin_with("http://localhost:5173", true));
        assert!(is_app_origin_with("capacitor://localhost", false));
    }

    #[test]
    fn rejects_disallowed_host_and_origin() {
        let config = RemoteConfig::default();
        assert!(!host_is_allowed("evil.example.com", &config, &info()));
        assert!(!origin_matches(
            &headers(&[("origin", "http://evil.example.com")]),
            "127.0.0.1:4780"
        ));
        assert!(origin_matches(
            &headers(&[("origin", "http://127.0.0.1:4780")]),
            "127.0.0.1:4780"
        ));
    }

    #[test]
    fn expired_pairing_tokens_are_rejected() {
        let now = crate::agent::ids::now_millis();
        let mut config = RemoteConfig {
            access_token: Some("pair".to_string()),
            access_token_created_at: Some(now),
            ..RemoteConfig::default()
        };
        assert!(access_token_valid(&config, "pair", now));
        assert!(!access_token_valid(&config, "other", now));
        config.access_token_created_at =
            Some(now - config.access_token_ttl_days * 24 * 60 * 60 * 1000 - 1);
        assert!(!access_token_valid(&config, "pair", now));
    }

    #[test]
    fn allows_detected_magic_dns() {
        let config = RemoteConfig::default();
        assert!(host_is_allowed("arc-box.tailnet.ts.net", &config, &info()));
        assert!(host_is_allowed(
            "arc-box.tailnet.ts.net:443",
            &config,
            &info()
        ));
    }

    #[test]
    fn rejects_other_tailnet_names() {
        let config = RemoteConfig::default();
        assert!(!host_is_allowed(
            "other-box.tailnet.ts.net",
            &config,
            &info()
        ));
    }

    #[test]
    fn allows_tailnet_ip() {
        let config = RemoteConfig::default();
        assert!(host_is_allowed("100.64.1.2", &config, &info()));
    }

    #[test]
    fn rejects_public_dns_unless_configured() {
        let mut config = RemoteConfig::default();
        assert!(!host_is_allowed("arc.example.com", &config, &info()));
        config.public_host = Some("arc.example.com".to_string());
        assert!(host_is_allowed("arc.example.com", &config, &info()));
    }

    fn static_root(label: &str) -> PathBuf {
        let suffix = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let root = std::env::temp_dir().join(format!(
            "arc-static-{label}-{}-{suffix}",
            std::process::id()
        ));
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir_all(root.join("assets")).unwrap();
        std::fs::write(root.join("index.html"), "index").unwrap();
        std::fs::write(root.join("assets/app.js"), "app").unwrap();
        std::fs::write(root.join("secret.txt"), "secret").unwrap();
        root
    }

    #[test]
    fn serves_a_file_under_the_static_root() {
        let root = static_root("file");
        let resolved = resolve_static_asset(&root, "/assets/app.js").expect("asset");
        assert_eq!(
            resolved,
            dunce::canonicalize(root.join("assets/app.js")).unwrap()
        );
        let _ = std::fs::remove_dir_all(root);
    }

    #[test]
    fn falls_back_to_index_for_a_missing_asset() {
        let root = static_root("missing");
        let resolved = resolve_static_asset(&root, "/missing.js").expect("index");
        assert_eq!(
            resolved,
            dunce::canonicalize(root.join("index.html")).unwrap()
        );
        let _ = std::fs::remove_dir_all(root);
    }

    #[test]
    fn rejects_static_traversal() {
        let root = static_root("traversal");
        assert!(resolve_static_asset(&root, "/../secret.txt").is_none());
        assert!(resolve_static_asset(&root, "/assets/../../secret.txt").is_none());
        let _ = std::fs::remove_dir_all(root);
    }

    #[test]
    fn rejects_absolute_static_paths() {
        let root = static_root("absolute");
        assert!(resolve_static_asset(&root, "//etc/passwd").is_none());
        let _ = std::fs::remove_dir_all(root);
    }

    #[test]
    fn serves_the_service_worker_with_javascript_content_type() {
        let root = static_root("service-worker");
        std::fs::write(root.join("sw.js"), "self").unwrap();
        let resolved = resolve_static_asset(&root, "/sw.js").expect("service worker");
        assert_eq!(resolved, dunce::canonicalize(root.join("sw.js")).unwrap());
        assert_eq!(mime_type(&resolved), "text/javascript; charset=utf-8");
        assert!(resolve_static_asset(&root, "/../sw.js").is_none());
        let _ = std::fs::remove_dir_all(root);
    }

    #[cfg(unix)]
    #[test]
    fn rejects_static_symlinks_that_leave_the_root() {
        let root = static_root("symlink");
        let outside = static_root("symlink-outside");
        std::os::unix::fs::symlink(outside.join("secret.txt"), root.join("link.txt")).unwrap();
        assert!(resolve_static_asset(&root, "/link.txt").is_none());
        let _ = std::fs::remove_dir_all(root);
        let _ = std::fs::remove_dir_all(outside);
    }
}
