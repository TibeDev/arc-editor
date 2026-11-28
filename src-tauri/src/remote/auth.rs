use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

pub const ALL_SCOPES: [&str; 4] = [
    "files:read",
    "agents:read",
    "agents:operate",
    "agents:admin",
];

const PAIRING_WINDOW_MS: u64 = 60 * 1000;
const PAIRING_MAX_PER_WINDOW: usize = 10;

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
    scopes: Vec<String>,
    created_at: u64,
    last_seen_at: u64,
}

pub struct AuthStore {
    sessions: Vec<Session>,
    attempts: Vec<u64>,
    path: PathBuf,
}

#[derive(Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct StoredSession {
    id: String,
    hash: String,
    label: String,
    scopes: Vec<String>,
    created_at: u64,
    last_seen_at: u64,
}

pub fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_millis() as u64)
        .unwrap_or(0)
}

pub fn random_token() -> String {
    let mut bytes = [0u8; 32];
    if getrandom::fill(&mut bytes).is_err() {
        let seed = now_ms()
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

impl AuthStore {
    pub fn load(dir: &Path) -> Self {
        let path = dir.join("remote-sessions.json");
        let sessions = fs::read_to_string(&path)
            .ok()
            .and_then(|body| serde_json::from_str::<Vec<StoredSession>>(&body).ok())
            .unwrap_or_default()
            .into_iter()
            .map(|entry| Session {
                id: entry.id,
                hash: entry.hash,
                label: entry.label,
                scopes: entry.scopes,
                created_at: entry.created_at,
                last_seen_at: entry.last_seen_at,
            })
            .collect();
        Self {
            sessions,
            attempts: Vec::new(),
            path,
        }
    }

    fn save(&self) {
        let stored: Vec<StoredSession> = self
            .sessions
            .iter()
            .map(|entry| StoredSession {
                id: entry.id.clone(),
                hash: entry.hash.clone(),
                label: entry.label.clone(),
                scopes: entry.scopes.clone(),
                created_at: entry.created_at,
                last_seen_at: entry.last_seen_at,
            })
            .collect();
        if let Some(parent) = self.path.parent() {
            let _ = fs::create_dir_all(parent);
        }
        if let Ok(body) = serde_json::to_string_pretty(&stored) {
            let _ = fs::write(&self.path, body);
        }
    }

    pub fn rate_limit_ok(&mut self) -> bool {
        let now = now_ms();
        self.attempts
            .retain(|at| now.saturating_sub(*at) < PAIRING_WINDOW_MS);
        if self.attempts.len() >= PAIRING_MAX_PER_WINDOW {
            return false;
        }
        self.attempts.push(now);
        true
    }

    pub fn create_session(&mut self, label: &str) -> String {
        let token = random_token();
        let now = now_ms();
        self.sessions.push(Session {
            id: random_token(),
            hash: hash_token(&token),
            label: label.to_string(),
            scopes: ALL_SCOPES.iter().map(|scope| scope.to_string()).collect(),
            created_at: now,
            last_seen_at: now,
        });
        self.save();
        token
    }

    pub fn find(&mut self, token: &str) -> Option<SessionInfo> {
        let hash = hash_token(token);
        let now = now_ms();
        let session = self
            .sessions
            .iter_mut()
            .find(|entry| constant_time_eq(&entry.hash, &hash))?;
        let should_save = now.saturating_sub(session.last_seen_at) > 60_000;
        session.last_seen_at = now;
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
    fn sessions_can_be_found_and_revoked() {
        let mut store = store();
        let token = store.create_session("Test browser");
        let session = store.find(&token).expect("session");
        assert_eq!(session.label, "Test browser");
        assert!(store.revoke(&session.id));
        assert!(store.find(&token).is_none());
        store.revoke_all();
        assert!(store.list().is_empty());
    }
}
