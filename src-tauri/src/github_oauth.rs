use crate::agent::ids::now_millis;
use crate::github::{parse_github_account, GithubAccount};
use crate::sync::MutexExt;
use serde::{Deserialize, Serialize};
use std::io::Read;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::Duration;

const GITHUB_OAUTH_CLIENT_ID: &str = "Ov23liAR6pVztZFFqfN0";
const OAUTH_KEYRING_SERVICE: &str = "dev.arc.ide.github";
const OAUTH_KEYRING_ACCOUNT: &str = "oauth";
const OAUTH_SCOPE: &str = "gist read:user offline_access";
const DEVICE_CODE_URL: &str = "https://github.com/login/device/code";
const ACCESS_TOKEN_URL: &str = "https://github.com/login/oauth/access_token";
const API_BASE_URL: &str = "https://api.github.com";
const HTTP_TIMEOUT: Duration = Duration::from_secs(30);
const MAX_HTTP_BODY_BYTES: u64 = 4 * 1024 * 1024;
const REFRESH_EARLY_MS: u64 = 60_000;
const SESSION_EXPIRED: &str = "GitHub session expired. Sign in again.";

static OAUTH_SESSION_LOCK: Mutex<()> = Mutex::new(());
static PENDING_DEVICE_FLOW: Mutex<Option<PendingDeviceFlow>> = Mutex::new(None);
static ATTEMPT_COUNTER: AtomicU64 = AtomicU64::new(1);

#[derive(Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
struct StoredOAuthSession {
    access_token: String,
    #[serde(default)]
    refresh_token: Option<String>,
    #[serde(default)]
    expires_at: Option<u64>,
    #[serde(default)]
    account: Option<GithubAccount>,
}

struct PendingDeviceFlow {
    attempt_id: u64,
    device_code: String,
    interval_seconds: u64,
    expires_at: u64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct GithubOAuthStart {
    attempt_id: u64,
    user_code: String,
    verification_uri: String,
    expires_in: u64,
    interval_seconds: u64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct GithubOAuthPoll {
    status: String,
    interval_seconds: u64,
    account: Option<GithubAccount>,
}

#[derive(Debug)]
struct DeviceCodeResponse {
    device_code: String,
    user_code: String,
    verification_uri: String,
    expires_in: u64,
    interval_seconds: u64,
}

#[derive(Debug)]
struct TokenGrant {
    access_token: String,
    refresh_token: Option<String>,
    expires_at: Option<u64>,
}

#[derive(Debug)]
enum DevicePollOutcome {
    Pending { interval_seconds: u64 },
    SlowDown { interval_seconds: u64 },
    Granted(TokenGrant),
}

enum ApiOutcome {
    Ok(serde_json::Value),
    NotFound,
    Unauthorized,
}

pub(crate) async fn run_blocking<T: Send + 'static>(
    task: impl FnOnce() -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(task)
        .await
        .map_err(|error| format!("GitHub request task failed: {error}"))?
}

fn session_entry() -> Result<keyring::Entry, String> {
    keyring::Entry::new(OAUTH_KEYRING_SERVICE, OAUTH_KEYRING_ACCOUNT)
        .map_err(|error| format!("OS credential store is unavailable: {error}"))
}

fn load_session() -> Result<Option<StoredOAuthSession>, String> {
    match session_entry()?.get_password() {
        Ok(raw) => serde_json::from_str(&raw)
            .map(Some)
            .map_err(|_| "Stored GitHub session is invalid. Sign in again.".to_string()),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(error) => Err(format!(
            "Could not read GitHub session from OS credential store: {error}"
        )),
    }
}

fn save_session(session: &StoredOAuthSession) -> Result<(), String> {
    let raw = serde_json::to_string(session)
        .map_err(|error| format!("Could not prepare GitHub session: {error}"))?;
    session_entry()?
        .set_password(&raw)
        .map_err(|error| format!("Could not store GitHub session in OS credential store: {error}"))
}

fn clear_session() -> Result<(), String> {
    match session_entry()?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(error) => Err(format!(
            "Could not remove GitHub session from OS credential store: {error}"
        )),
    }
}

fn encode_form_value(value: &str) -> String {
    let mut encoded = String::new();
    for byte in value.bytes() {
        match byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'.' | b'_' | b'~' => {
                encoded.push(byte as char);
            }
            b' ' => encoded.push('+'),
            _ => encoded.push_str(&format!("%{byte:02X}")),
        }
    }
    encoded
}

fn encode_form(fields: &[(&str, &str)]) -> String {
    fields
        .iter()
        .map(|(name, value)| format!("{}={}", encode_form_value(name), encode_form_value(value)))
        .collect::<Vec<_>>()
        .join("&")
}

fn agent() -> ureq::Agent {
    ureq::AgentBuilder::new()
        .timeout(HTTP_TIMEOUT)
        .user_agent(concat!("Arc/", env!("CARGO_PKG_VERSION")))
        .build()
}

fn read_json_body(response: ureq::Response) -> Result<serde_json::Value, String> {
    let mut body = String::new();
    response
        .into_reader()
        .take(MAX_HTTP_BODY_BYTES + 1)
        .read_to_string(&mut body)
        .map_err(|_| "Could not read GitHub response.".to_string())?;
    if body.len() as u64 > MAX_HTTP_BODY_BYTES {
        return Err("GitHub response is too large.".to_string());
    }
    serde_json::from_str(&body).map_err(|_| "Could not parse GitHub response.".to_string())
}

fn map_http_status(code: u16, not_found: &str) -> String {
    match code {
        401 => "GitHub authorization failed. Sign in again.".to_string(),
        403 | 429 => "GitHub API rate limit reached. Try again later.".to_string(),
        404 => not_found.to_string(),
        422 => "GitHub rejected the request.".to_string(),
        _ => format!("GitHub request failed (HTTP {code})."),
    }
}

fn map_transport_error() -> String {
    "Could not reach GitHub. Check your connection and try again.".to_string()
}

fn oauth_error_message(code: &str) -> String {
    match code {
        "authorization_pending" => "GitHub sign-in is still pending.".to_string(),
        "slow_down" => "GitHub asked Arc to slow down sign-in polling.".to_string(),
        "access_denied" => "GitHub sign-in was cancelled.".to_string(),
        "expired_token" => "GitHub sign-in code expired. Try again.".to_string(),
        "device_flow_disabled" => {
            "GitHub sign-in is not enabled for this app. Enable Device Flow in the GitHub OAuth App settings."
                .to_string()
        }
        "invalid_grant" | "bad_refresh_token" => SESSION_EXPIRED.to_string(),
        "invalid_client" | "incorrect_client_credentials" | "unauthorized_client" => {
            "GitHub sign-in is not configured correctly.".to_string()
        }
        "rate_limit" => "GitHub API rate limit reached. Try again later.".to_string(),
        "unsupported_grant_type" | "incorrect_device_code" => {
            "GitHub sign-in failed. Try again.".to_string()
        }
        _ => "GitHub sign-in failed. Try again.".to_string(),
    }
}

fn post_oauth_form(url: &str, fields: &[(&str, &str)]) -> Result<serde_json::Value, String> {
    let body = encode_form(fields);
    let result = agent()
        .post(url)
        .set("Accept", "application/json")
        .set("Content-Type", "application/x-www-form-urlencoded")
        .send_string(&body);
    match result {
        Ok(response) => read_json_body(response),
        Err(ureq::Error::Status(code, response)) => {
            if matches!(code, 400 | 401) {
                if let Ok(value) = read_json_body(response) {
                    if let Some(error) = value.get("error").and_then(|field| field.as_str()) {
                        return Err(oauth_error_message(error));
                    }
                }
            }
            Err(map_http_status(code, "GitHub resource was not found."))
        }
        Err(ureq::Error::Transport(_)) => Err(map_transport_error()),
    }
}

fn parse_device_code_response(value: &serde_json::Value) -> Result<DeviceCodeResponse, String> {
    if let Some(error) = value.get("error").and_then(|field| field.as_str()) {
        return Err(oauth_error_message(error));
    }
    let required_text = |key: &str| {
        value
            .get(key)
            .and_then(|field| field.as_str())
            .map(str::trim)
            .filter(|text| !text.is_empty())
            .map(str::to_string)
            .ok_or_else(|| "GitHub sign-in response is incomplete.".to_string())
    };
    let expires_in = value
        .get("expires_in")
        .and_then(|field| field.as_u64())
        .filter(|seconds| *seconds > 0)
        .ok_or_else(|| "GitHub sign-in response is incomplete.".to_string())?;
    let interval_seconds = value
        .get("interval")
        .and_then(|field| field.as_u64())
        .filter(|seconds| *seconds > 0)
        .unwrap_or(5);
    Ok(DeviceCodeResponse {
        device_code: required_text("device_code")?,
        user_code: required_text("user_code")?,
        verification_uri: required_text("verification_uri")?,
        expires_in,
        interval_seconds,
    })
}

fn parse_grant_response(value: &serde_json::Value, now_ms: u64) -> Result<TokenGrant, String> {
    if let Some(error) = value.get("error").and_then(|field| field.as_str()) {
        return Err(oauth_error_message(error));
    }
    let access_token = value
        .get("access_token")
        .and_then(|field| field.as_str())
        .map(str::trim)
        .filter(|token| !token.is_empty())
        .map(str::to_string)
        .ok_or_else(|| "GitHub sign-in response is incomplete.".to_string())?;
    let refresh_token = value
        .get("refresh_token")
        .and_then(|field| field.as_str())
        .map(str::trim)
        .filter(|token| !token.is_empty())
        .map(str::to_string);
    let expires_at = value
        .get("expires_in")
        .and_then(|field| field.as_u64())
        .map(|seconds| now_ms.saturating_add(seconds.saturating_mul(1000)));
    Ok(TokenGrant {
        access_token,
        refresh_token,
        expires_at,
    })
}

fn apply_token_grant(session: &mut StoredOAuthSession, grant: TokenGrant) {
    session.access_token = grant.access_token;
    if grant.refresh_token.is_some() {
        session.refresh_token = grant.refresh_token;
    }
    session.expires_at = grant.expires_at;
}

fn parse_device_poll_response(
    value: &serde_json::Value,
    current_interval: u64,
    now_ms: u64,
) -> Result<DevicePollOutcome, String> {
    if let Some(error) = value.get("error").and_then(|field| field.as_str()) {
        return match error {
            "authorization_pending" => Ok(DevicePollOutcome::Pending {
                interval_seconds: current_interval,
            }),
            "slow_down" => {
                let server_interval = value
                    .get("interval")
                    .and_then(|field| field.as_u64())
                    .unwrap_or(0);
                Ok(DevicePollOutcome::SlowDown {
                    interval_seconds: server_interval.max(current_interval.saturating_add(5)),
                })
            }
            _ => Err(oauth_error_message(error)),
        };
    }
    parse_grant_response(value, now_ms).map(DevicePollOutcome::Granted)
}

fn session_needs_refresh(expires_at: Option<u64>, now_ms: u64) -> bool {
    expires_at.is_some_and(|at| at <= now_ms.saturating_add(REFRESH_EARLY_MS))
}

fn refresh_session_locked() -> Result<String, String> {
    let result = (|| {
        let Some(mut session) = load_session()? else {
            return Err(SESSION_EXPIRED.to_string());
        };
        let Some(refresh_token) = session.refresh_token.clone() else {
            return Err(SESSION_EXPIRED.to_string());
        };
        let value = post_oauth_form(
            ACCESS_TOKEN_URL,
            &[
                ("client_id", GITHUB_OAUTH_CLIENT_ID),
                ("grant_type", "refresh_token"),
                ("refresh_token", refresh_token.as_str()),
            ],
        )?;
        let grant = parse_grant_response(&value, now_millis())?;
        apply_token_grant(&mut session, grant);
        save_session(&session)?;
        Ok(session.access_token)
    })();
    if result.is_err() {
        let _ = clear_session();
    }
    result
}

fn access_token(force_refresh: bool) -> Result<String, String> {
    let _guard = OAUTH_SESSION_LOCK.lock_or_recover();
    let Some(session) = load_session()? else {
        return Err(SESSION_EXPIRED.to_string());
    };
    if !force_refresh && !session_needs_refresh(session.expires_at, now_millis()) {
        return Ok(session.access_token);
    }
    refresh_session_locked()
}

fn refresh_after_unauthorized(failed_token: &str) -> Result<String, String> {
    let _guard = OAUTH_SESSION_LOCK.lock_or_recover();
    let Some(session) = load_session()? else {
        return Err(SESSION_EXPIRED.to_string());
    };
    if session.access_token != failed_token {
        return Ok(session.access_token);
    }
    refresh_session_locked()
}

fn api_request(
    method: &str,
    path: &str,
    token: &str,
    body: Option<&str>,
) -> Result<ApiOutcome, String> {
    let url = format!("{API_BASE_URL}/{path}");
    let request = agent()
        .request(method, &url)
        .set("Accept", "application/vnd.github+json")
        .set("Authorization", &format!("Bearer {token}"));
    let result = match body {
        Some(body) => request
            .set("Content-Type", "application/json")
            .send_string(body),
        None => request.call(),
    };
    match result {
        Ok(response) => read_json_body(response).map(ApiOutcome::Ok),
        Err(ureq::Error::Status(401, _)) => Ok(ApiOutcome::Unauthorized),
        Err(ureq::Error::Status(404, _)) => Ok(ApiOutcome::NotFound),
        Err(ureq::Error::Status(code, _)) => {
            Err(map_http_status(code, "GitHub resource was not found."))
        }
        Err(ureq::Error::Transport(_)) => Err(map_transport_error()),
    }
}

pub(crate) fn api_json(
    method: &str,
    path: &str,
    body: Option<&str>,
    allow_not_found: bool,
) -> Result<Option<serde_json::Value>, String> {
    let token = access_token(false)?;
    match api_request(method, path, &token, body)? {
        ApiOutcome::Ok(value) => Ok(Some(value)),
        ApiOutcome::NotFound if allow_not_found => Ok(None),
        ApiOutcome::NotFound => Err("GitHub resource was not found.".to_string()),
        ApiOutcome::Unauthorized => {
            let refreshed = refresh_after_unauthorized(&token)?;
            match api_request(method, path, &refreshed, body)? {
                ApiOutcome::Ok(value) => Ok(Some(value)),
                ApiOutcome::NotFound if allow_not_found => Ok(None),
                ApiOutcome::NotFound => Err("GitHub resource was not found.".to_string()),
                ApiOutcome::Unauthorized => {
                    let _ = clear_session();
                    Err(SESSION_EXPIRED.to_string())
                }
            }
        }
    }
}

fn fetch_account_with_token(token: &str) -> Result<GithubAccount, String> {
    match api_request("GET", "user", token, None)? {
        ApiOutcome::Ok(value) => parse_github_account(&value),
        ApiOutcome::Unauthorized => Err("GitHub authorization failed. Sign in again.".to_string()),
        ApiOutcome::NotFound => Err("GitHub account was not found.".to_string()),
    }
}

pub(crate) fn account_get() -> Result<Option<GithubAccount>, String> {
    {
        let _guard = OAUTH_SESSION_LOCK.lock_or_recover();
        let Some(session) = load_session()? else {
            return Ok(None);
        };
        if let Some(account) = session.account {
            return Ok(Some(account));
        }
    }
    let Some(value) = api_json("GET", "user", None, false)? else {
        return Ok(None);
    };
    let account = parse_github_account(&value)?;
    let _guard = OAUTH_SESSION_LOCK.lock_or_recover();
    if let Some(mut session) = load_session()? {
        session.account = Some(account.clone());
        save_session(&session)?;
    }
    Ok(Some(account))
}

fn clear_pending_if(attempt_id: u64) {
    let mut pending = PENDING_DEVICE_FLOW.lock_or_recover();
    if pending
        .as_ref()
        .is_some_and(|flow| flow.attempt_id == attempt_id)
    {
        *pending = None;
    }
}

pub(crate) fn oauth_start() -> Result<GithubOAuthStart, String> {
    if GITHUB_OAUTH_CLIENT_ID.trim().is_empty() {
        return Err("GitHub sign-in is not configured.".to_string());
    }
    *PENDING_DEVICE_FLOW.lock_or_recover() = None;
    let value = post_oauth_form(
        DEVICE_CODE_URL,
        &[
            ("client_id", GITHUB_OAUTH_CLIENT_ID),
            ("scope", OAUTH_SCOPE),
        ],
    )?;
    let response = parse_device_code_response(&value)?;
    let now = now_millis();
    let attempt_id = ATTEMPT_COUNTER.fetch_add(1, Ordering::Relaxed);
    let flow = PendingDeviceFlow {
        attempt_id,
        device_code: response.device_code,
        interval_seconds: response.interval_seconds,
        expires_at: now.saturating_add(response.expires_in.saturating_mul(1000)),
    };
    *PENDING_DEVICE_FLOW.lock_or_recover() = Some(flow);
    Ok(GithubOAuthStart {
        attempt_id,
        user_code: response.user_code,
        verification_uri: response.verification_uri,
        expires_in: response.expires_in,
        interval_seconds: response.interval_seconds,
    })
}

pub(crate) fn oauth_poll(attempt_id: u64) -> Result<GithubOAuthPoll, String> {
    let (device_code, interval_seconds) = {
        let mut pending = PENDING_DEVICE_FLOW.lock_or_recover();
        let Some(flow) = pending.as_mut() else {
            return Err("GitHub sign-in was cancelled or expired. Try again.".to_string());
        };
        if flow.attempt_id != attempt_id {
            return Err("GitHub sign-in was cancelled or expired. Try again.".to_string());
        }
        if now_millis() >= flow.expires_at {
            *pending = None;
            return Err("GitHub sign-in code expired. Try again.".to_string());
        }
        (flow.device_code.clone(), flow.interval_seconds)
    };
    let value = post_oauth_form(
        ACCESS_TOKEN_URL,
        &[
            ("client_id", GITHUB_OAUTH_CLIENT_ID),
            ("device_code", device_code.as_str()),
            ("grant_type", "urn:ietf:params:oauth:grant-type:device_code"),
        ],
    )?;
    let outcome = match parse_device_poll_response(&value, interval_seconds, now_millis()) {
        Ok(outcome) => outcome,
        Err(error) => {
            clear_pending_if(attempt_id);
            return Err(error);
        }
    };
    match outcome {
        DevicePollOutcome::Pending { interval_seconds } => Ok(GithubOAuthPoll {
            status: "pending".to_string(),
            interval_seconds,
            account: None,
        }),
        DevicePollOutcome::SlowDown { interval_seconds } => {
            let mut pending = PENDING_DEVICE_FLOW.lock_or_recover();
            if let Some(flow) = pending
                .as_mut()
                .filter(|flow| flow.attempt_id == attempt_id)
            {
                flow.interval_seconds = interval_seconds;
            }
            Ok(GithubOAuthPoll {
                status: "pending".to_string(),
                interval_seconds,
                account: None,
            })
        }
        DevicePollOutcome::Granted(grant) => {
            let account = match fetch_account_with_token(&grant.access_token) {
                Ok(account) => account,
                Err(error) => {
                    clear_pending_if(attempt_id);
                    return Err(error);
                }
            };
            let mut pending = PENDING_DEVICE_FLOW.lock_or_recover();
            if !pending
                .as_ref()
                .is_some_and(|flow| flow.attempt_id == attempt_id)
            {
                return Err("GitHub sign-in was cancelled.".to_string());
            }
            let session = StoredOAuthSession {
                access_token: grant.access_token,
                refresh_token: grant.refresh_token,
                expires_at: grant.expires_at,
                account: Some(account.clone()),
            };
            let saved = save_session(&session);
            *pending = None;
            saved?;
            Ok(GithubOAuthPoll {
                status: "complete".to_string(),
                interval_seconds,
                account: Some(account),
            })
        }
    }
}

pub(crate) fn oauth_cancel(attempt_id: u64) -> Result<(), String> {
    clear_pending_if(attempt_id);
    Ok(())
}

pub(crate) fn oauth_logout() -> Result<(), String> {
    let _guard = OAUTH_SESSION_LOCK.lock_or_recover();
    *PENDING_DEVICE_FLOW.lock_or_recover() = None;
    clear_session()
}

#[tauri::command]
pub(crate) async fn github_oauth_logout() -> Result<(), String> {
    run_blocking(oauth_logout).await
}

#[tauri::command]
pub(crate) async fn github_oauth_start() -> Result<GithubOAuthStart, String> {
    run_blocking(oauth_start).await
}

#[tauri::command]
pub(crate) async fn github_oauth_poll(attempt_id: u64) -> Result<GithubOAuthPoll, String> {
    run_blocking(move || oauth_poll(attempt_id)).await
}

#[tauri::command]
pub(crate) async fn github_oauth_cancel(attempt_id: u64) -> Result<(), String> {
    run_blocking(move || oauth_cancel(attempt_id)).await
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_start_value() -> serde_json::Value {
        serde_json::json!({
            "device_code": "device-secret",
            "user_code": "ABCD-1234",
            "verification_uri": "https://github.com/login/device",
            "expires_in": 900,
            "interval": 5
        })
    }

    #[test]
    fn encodes_form_components() {
        assert_eq!(
            encode_form_value("gist read:user offline_access"),
            "gist+read%3Auser+offline_access"
        );
        assert_eq!(encode_form_value("a-b_c.d~e"), "a-b_c.d~e");
        assert_eq!(encode_form_value("x&y=z"), "x%26y%3Dz");
        assert_eq!(
            encode_form(&[("scope", "gist read:user"), ("client_id", "abc")]),
            "scope=gist+read%3Auser&client_id=abc"
        );
    }

    #[test]
    fn parses_device_start_and_rejects_bad_responses() {
        let parsed =
            parse_device_code_response(&sample_start_value()).expect("device response parses");
        assert_eq!(parsed.device_code, "device-secret");
        assert_eq!(parsed.user_code, "ABCD-1234");
        assert_eq!(parsed.verification_uri, "https://github.com/login/device");
        assert_eq!(parsed.expires_in, 900);
        assert_eq!(parsed.interval_seconds, 5);

        let mut missing_user_code = sample_start_value();
        missing_user_code
            .as_object_mut()
            .unwrap()
            .remove("user_code");
        assert!(parse_device_code_response(&missing_user_code).is_err());

        let disabled = serde_json::json!({ "error": "device_flow_disabled" });
        assert!(parse_device_code_response(&disabled)
            .unwrap_err()
            .to_lowercase()
            .contains("device flow"));
    }

    #[test]
    fn parses_device_pending_slow_down_and_terminal_errors() {
        let pending = parse_device_poll_response(
            &serde_json::json!({ "error": "authorization_pending" }),
            5,
            1000,
        )
        .expect("pending parses");
        assert!(matches!(
            pending,
            DevicePollOutcome::Pending {
                interval_seconds: 5
            }
        ));

        let slow =
            parse_device_poll_response(&serde_json::json!({ "error": "slow_down" }), 5, 1000)
                .expect("slow down parses");
        assert!(matches!(
            slow,
            DevicePollOutcome::SlowDown {
                interval_seconds: 10
            }
        ));

        let slow_server = parse_device_poll_response(
            &serde_json::json!({ "error": "slow_down", "interval": 20 }),
            5,
            1000,
        )
        .expect("slow down parses");
        assert!(matches!(
            slow_server,
            DevicePollOutcome::SlowDown {
                interval_seconds: 20
            }
        ));

        for (code, expected) in [
            ("access_denied", "cancelled"),
            ("expired_token", "expired"),
            ("device_flow_disabled", "not enabled"),
        ] {
            let error = parse_device_poll_response(&serde_json::json!({ "error": code }), 5, 1000)
                .unwrap_err()
                .to_lowercase();
            assert!(
                error.contains(expected),
                "unexpected message for {code}: {error}"
            );
        }
    }

    #[test]
    fn parses_token_grants_and_preserves_rotated_refresh_tokens() {
        let now = 100_000;
        let grant = parse_grant_response(
            &serde_json::json!({
                "access_token": "access-one",
                "refresh_token": "refresh-one",
                "expires_in": 28800
            }),
            now,
        )
        .expect("grant parses");
        assert_eq!(grant.access_token, "access-one");
        assert_eq!(grant.refresh_token.as_deref(), Some("refresh-one"));
        assert_eq!(grant.expires_at, Some(now + 28_800_000));

        let mut session = StoredOAuthSession {
            access_token: "old-access".to_string(),
            refresh_token: Some("old-refresh".to_string()),
            expires_at: Some(now),
            account: None,
        };
        apply_token_grant(&mut session, grant);
        assert_eq!(session.access_token, "access-one");
        assert_eq!(session.refresh_token.as_deref(), Some("refresh-one"));

        let rotated = parse_grant_response(
            &serde_json::json!({
                "access_token": "access-two",
                "refresh_token": "refresh-two",
                "expires_in": 3600
            }),
            now,
        )
        .expect("rotated grant parses");
        apply_token_grant(&mut session, rotated);
        assert_eq!(session.refresh_token.as_deref(), Some("refresh-two"));

        let no_rotation = parse_grant_response(
            &serde_json::json!({ "access_token": "access-three", "expires_in": 3600 }),
            now,
        )
        .expect("grant without refresh token parses");
        apply_token_grant(&mut session, no_rotation);
        assert_eq!(session.access_token, "access-three");
        assert_eq!(session.refresh_token.as_deref(), Some("refresh-two"));
    }

    #[test]
    fn refreshes_expiring_sessions_before_expiry() {
        assert!(session_needs_refresh(Some(1_000_000), 941_000));
        assert!(session_needs_refresh(Some(1_000_000), 1_001_000));
        assert!(!session_needs_refresh(Some(1_000_000), 939_000));
        assert!(!session_needs_refresh(None, 1_000_000));
    }

    #[test]
    fn serializes_sessions_and_maps_refresh_errors_without_tokens() {
        let session = StoredOAuthSession {
            access_token: "access-secret".to_string(),
            refresh_token: Some("refresh-secret".to_string()),
            expires_at: Some(42),
            account: Some(GithubAccount {
                login: "octocat".to_string(),
                name: None,
                avatar_url: "https://github.com/octocat.png".to_string(),
                html_url: "https://github.com/octocat".to_string(),
            }),
        };
        let raw = serde_json::to_string(&session).unwrap();
        let parsed: StoredOAuthSession = serde_json::from_str(&raw).unwrap();
        assert_eq!(parsed.access_token, session.access_token);
        assert_eq!(parsed.refresh_token, session.refresh_token);
        assert_eq!(parsed.expires_at, session.expires_at);
        assert_eq!(parsed.account, session.account);

        let error = parse_grant_response(
            &serde_json::json!({
                "error": "invalid_grant",
                "error_description": "refresh-secret was revoked"
            }),
            0,
        )
        .unwrap_err();
        assert_eq!(error, SESSION_EXPIRED);
        assert!(!error.contains("refresh-secret"));
        assert!(!oauth_error_message("unknown error with access-secret").contains("access-secret"));
    }
}
