use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};

use crate::agent::ids::now_millis;
use crate::fsutil::write_private_file;

// Every session receives all scopes, so a paired device has full access.
// The scope checks stay in place for a future per-device permission model.
pub const ALL_SCOPES: [&str; 4] = [
    "files:read",
    "agents:read",
    "agents:operate",
    "agents:admin",
];

const PAIRING_WINDOW_MS: u64 = 60 * 1000;
const PAIRING_MAX_PER_WINDOW: usize = 10;
const PAIRING_MAX_GLOBAL_PER_WINDOW: usize = 100;
pub const SESSION_TTL_MS: u64 = 30 * 24 * 60 * 60 * 1000;
pub const SESSION_TTL_SECONDS: u64 = 30 * 24 * 60 * 60;
pub const MAX_SESSIONS: usize = 20;

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionInfo {
    pub id: String,
    pub label: String,
    pub created_at: u64,
    pub last_seen_at: u64,
    pub scopes: Vec<String>,
}

#[derive(Clone)]
struct Session {
    id: String,
    hash: String,
    label: String,
    device_id: Option<String>,
    scopes: Vec<String>,
    created_at: u64,
    last_seen_at: u64,
}

pub struct AuthStore {
    sessions: Vec<Session>,
    attempts: HashMap<String, Vec<u64>>,
    global_attempts: Vec<u64>,
    path: PathBuf,
}

#[derive(Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct StoredSession {
    id: String,
    hash: String,
    label: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    device_id: Option<String>,
    scopes: Vec<String>,
    created_at: u64,
    last_seen_at: u64,
}

pub fn random_token() -> String {
    let mut bytes = [0u8; 32];
    if getrandom::fill(&mut bytes).is_err() {
        let seed = now_millis()
            .wrapping_mul(6364136223846793005)
            .wrapping_add(std::process::id() as u64);
        for (index, byte) in bytes.iter_mut().enumerate() {
            *byte = (seed >> ((index % 8) * 8)) as u8;
        }
    }
    URL_SAFE_NO_PAD.encode(bytes)
}

pub fn hash_token(token: &str) -> String {
    let digest = Sha256::digest(token.as_bytes());
    digest.iter().map(|byte| format!("{byte:02x}")).collect()
}

pub fn csrf_for(token: &str) -> String {
    hash_token(&format!("{token}:csrf"))
}

pub fn constant_time_eq(left: &str, right: &str) -> bool {
    if left.len() != right.len() {
        return false;
    }
    let mut diff = 0u8;
    for (a, b) in left.bytes().zip(right.bytes()) {
        diff |= a ^ b;
    }
    diff == 0
}

// A random id the device keeps across pairings, so re-pairing replaces its
// old session instead of adding another trusted device.
pub fn valid_device_id(value: &str) -> bool {
    (16..=128).contains(&value.len())
        && value
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || byte == b'-' || byte == b'_')
}

fn is_expired(session: &Session, now: u64) -> bool {
    now.saturating_sub(session.created_at) >= SESSION_TTL_MS
}

impl AuthStore {
    pub fn load(dir: &Path) -> Self {
        let path = dir.join("remote-sessions.json");
        let sessions: Vec<Session> = fs::read_to_string(&path)
            .ok()
            .and_then(|body| serde_json::from_str::<Vec<StoredSession>>(&body).ok())
            .unwrap_or_default()
            .into_iter()
            .map(|entry| Session {
                id: entry.id,
                hash: entry.hash,
                label: entry.label,
                device_id: entry.device_id,
                scopes: entry.scopes,
                created_at: entry.created_at,
                last_seen_at: entry.last_seen_at,
            })
            .collect();
        let mut store = Self {
            sessions,
            attempts: HashMap::new(),
            global_attempts: Vec::new(),
            path,
        };
        let before = store.sessions.len();
        let now = now_millis();
        store.sessions.retain(|session| !is_expired(session, now));
        if store.sessions.len() < before {
            store.save();
        }
        store
    }

    fn save(&self) {
        let stored: Vec<StoredSession> = self
            .sessions
            .iter()
            .map(|entry| StoredSession {
                id: entry.id.clone(),
                hash: entry.hash.clone(),
                label: entry.label.clone(),
                device_id: entry.device_id.clone(),
                scopes: entry.scopes.clone(),
                created_at: entry.created_at,
                last_seen_at: entry.last_seen_at,
            })
            .collect();
        if let Ok(body) = serde_json::to_string_pretty(&stored) {
            let _ = write_private_file(&self.path, body.as_bytes());
        }
    }

    pub fn rate_limit_ok(&mut self, client: &str) -> bool {
        self.rate_limit_ok_at(client, now_millis())
    }

    fn rate_limit_ok_at(&mut self, client: &str, now: u64) -> bool {
        self.global_attempts
            .retain(|at| now.saturating_sub(*at) < PAIRING_WINDOW_MS);
        if self.global_attempts.len() >= PAIRING_MAX_GLOBAL_PER_WINDOW {
            return false;
        }
        let attempts = self.attempts.entry(client.to_string()).or_default();
        attempts.retain(|at| now.saturating_sub(*at) < PAIRING_WINDOW_MS);
        let allowed = attempts.len() < PAIRING_MAX_PER_WINDOW;
        if allowed {
            attempts.push(now);
            self.global_attempts.push(now);
        }
        self.attempts.retain(|_, attempts| !attempts.is_empty());
        allowed
    }

    pub fn create_session(&mut self, label: &str, device_id: Option<&str>) -> String {
        let token = random_token();
        let now = now_millis();
        let device_id = device_id.filter(|id| valid_device_id(id));
        if let Some(device_id) = device_id {
            self.sessions
                .retain(|session| session.device_id.as_deref() != Some(device_id));
        }
        while self.sessions.len() >= MAX_SESSIONS {
            let Some(oldest) = self
                .sessions
                .iter()
                .enumerate()
                .min_by_key(|(_, session)| session.last_seen_at)
                .map(|(index, _)| index)
            else {
                break;
            };
            self.sessions.remove(oldest);
        }
        self.sessions.push(Session {
            id: random_token(),
            hash: hash_token(&token),
            label: label.to_string(),
            device_id: device_id.map(str::to_string),
            scopes: ALL_SCOPES.iter().map(|scope| scope.to_string()).collect(),
            created_at: now,
            last_seen_at: now,
        });
        self.save();
        token
    }

    pub fn find(&mut self, token: &str) -> Option<SessionInfo> {
        self.find_at(token, now_millis())
    }

    fn find_at(&mut self, token: &str, now: u64) -> Option<SessionInfo> {
        let hash = hash_token(token);
        let index = self
            .sessions
            .iter()
            .position(|entry| constant_time_eq(&entry.hash, &hash))?;
        if is_expired(&self.sessions[index], now) {
            self.sessions.remove(index);
            self.save();
            return None;
        }
        let should_save = now.saturating_sub(self.sessions[index].last_seen_at) > 60_000;
        self.sessions[index].last_seen_at = now;
        let session = &self.sessions[index];
        let info = SessionInfo {
            id: session.id.clone(),
            label: session.label.clone(),
            created_at: session.created_at,
            last_seen_at: session.last_seen_at,
            scopes: session.scopes.clone(),
        };
        if should_save {
            self.save();
        }
        Some(info)
    }

    pub fn revoke(&mut self, id: &str) -> bool {
        let before = self.sessions.len();
        self.sessions.retain(|entry| entry.id != id);
        let removed = self.sessions.len() < before;
        if removed {
            self.save();
        }
        removed
    }

    pub fn prune_expired(&mut self) -> bool {
        let before = self.sessions.len();
        let now = now_millis();
        self.sessions.retain(|session| !is_expired(session, now));
        let changed = self.sessions.len() < before;
        if changed {
            self.save();
        }
        changed
    }

    pub fn ids(&self) -> Vec<String> {
        self.sessions.iter().map(|entry| entry.id.clone()).collect()
    }

    pub fn revoke_all(&mut self) {
        self.sessions.clear();
        self.save();
    }

    pub fn list(&self) -> Vec<SessionInfo> {
        self.sessions
            .iter()
            .map(|entry| SessionInfo {
                id: entry.id.clone(),
                label: entry.label.clone(),
                created_at: entry.created_at,
                last_seen_at: entry.last_seen_at,
                scopes: entry.scopes.clone(),
            })
            .collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn store() -> AuthStore {
        let dir = std::env::temp_dir().join(format!("arc-remote-auth-{}", random_token()));
        AuthStore::load(&dir)
    }

    #[test]
    fn hashes_tokens_and_derives_csrf() {
        let hash = hash_token("token");
        assert_eq!(hash.len(), 64);
        assert_eq!(hash, hash_token("token"));
        assert_ne!(hash, hash_token("other"));
        assert!(constant_time_eq(&hash, &hash));
        assert!(!constant_time_eq(&hash, "short"));
        assert_ne!(csrf_for("token"), csrf_for("other"));
    }

    #[test]
    fn re_pairing_a_device_replaces_its_session() {
        let dir = std::env::temp_dir().join(format!("arc-remote-device-{}", random_token()));
        fs::create_dir_all(&dir).unwrap();
        let mut store = AuthStore::load(&dir);
        let device = "device-0123456789abcdef";
        let first = store.create_session("Phone", Some(device));
        let other = store.create_session("Laptop", None);
        let second = store.create_session("Phone", Some(device));
        assert_eq!(store.list().len(), 2);
        assert!(store.find(&first).is_none());
        assert!(store.find(&second).is_some());
        assert!(store.find(&other).is_some());
        let reloaded = AuthStore::load(&dir);
        assert_eq!(reloaded.list().len(), 2);
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn invalid_device_ids_are_ignored() {
        let mut store = store();
        store.create_session("Phone", Some("short"));
        store.create_session("Phone", Some("short"));
        assert_eq!(store.list().len(), 2);
        assert!(!valid_device_id("has spaces in it here"));
        assert!(valid_device_id("abcdefghijklmnop"));
    }

    #[test]
    fn sessions_can_be_found_and_revoked() {
        let mut store = store();
        let token = store.create_session("Test browser", None);
        let session = store.find(&token).expect("session");
        assert_eq!(session.label, "Test browser");
        assert!(store.revoke(&session.id));
        assert!(store.find(&token).is_none());
        store.revoke_all();
        assert!(store.list().is_empty());
    }

    #[test]
    fn distinguishes_expired_and_live_sessions() {
        let mut store = store();
        let token = store.create_session("Test browser", None);
        let now = now_millis();
        store.sessions[0].created_at = now - SESSION_TTL_MS - 1;
        assert!(store.find_at(&token, now).is_none());
        assert!(store.list().is_empty());

        let token = store.create_session("Second browser", None);
        store.sessions[0].created_at = now - SESSION_TTL_MS + 1000;
        assert!(store.find_at(&token, now).is_some());
        assert_eq!(store.list().len(), 1);
    }

    #[test]
    fn pruning_expired_sessions_persists_across_reload() {
        let dir = std::env::temp_dir().join(format!("arc-remote-auth-{}", random_token()));
        let mut store = AuthStore::load(&dir);
        let token = store.create_session("Test browser", None);
        store.sessions[0].created_at = now_millis() - SESSION_TTL_MS - 1;
        store.save();
        let mut reloaded = AuthStore::load(&dir);
        assert!(reloaded.find(&token).is_none());
        assert!(reloaded.list().is_empty());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn session_cap_evicts_least_recently_seen() {
        let mut store = store();
        let mut tokens = Vec::new();
        for index in 0..MAX_SESSIONS {
            tokens.push(store.create_session(&format!("Browser {index}"), None));
        }
        let now = now_millis();
        for (index, session) in store.sessions.iter_mut().enumerate() {
            session.last_seen_at = now + index as u64;
        }
        store.sessions[5].last_seen_at = now - 10_000;
        let evicted = store.sessions[5].id.clone();
        store.create_session("Newest", None);
        assert_eq!(store.list().len(), MAX_SESSIONS);
        assert!(store.list().iter().all(|session| session.id != evicted));
        assert!(store.find(&tokens[5]).is_none());
        assert!(store.find(&tokens[0]).is_some());
    }

    #[test]
    fn limits_pairing_per_client_and_globally() {
        let mut per_client = store();
        let now = now_millis();
        for _ in 0..PAIRING_MAX_PER_WINDOW {
            assert!(per_client.rate_limit_ok_at("10.0.0.1", now));
        }
        assert!(!per_client.rate_limit_ok_at("10.0.0.1", now));
        assert!(per_client.rate_limit_ok_at("10.0.0.2", now));

        let mut global_store = store();
        for index in 0..PAIRING_MAX_GLOBAL_PER_WINDOW {
            let client = format!("10.1.0.{index}");
            assert!(global_store.rate_limit_ok_at(&client, now));
        }
        assert!(!global_store.rate_limit_ok_at("10.2.0.1", now));
    }

    #[test]
    fn pairing_window_drops_old_attempts() {
        let mut store = store();
        let now = now_millis();
        for _ in 0..PAIRING_MAX_PER_WINDOW {
            assert!(store.rate_limit_ok_at("10.0.0.1", now));
        }
        assert!(!store.rate_limit_ok_at("10.0.0.1", now));
        assert!(store.rate_limit_ok_at("10.0.0.1", now + PAIRING_WINDOW_MS));
        assert!(store.attempts.values().all(|attempts| !attempts.is_empty()));
    }
}
