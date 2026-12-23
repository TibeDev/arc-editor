use serde::{Deserialize, Serialize};
use std::collections::{HashSet, VecDeque};
use std::fs;
use std::path::{Path, PathBuf};

use crate::agent::ids::now_millis;
use crate::fsutil::write_private_file;
use crate::remote::auth::{constant_time_eq, hash_token, random_token};

pub const PEER_PROTOCOL_VERSION: u32 = 1;
pub const PENDING_TTL_MS: u64 = 5 * 60 * 1000;
pub const MAX_PENDING: usize = 32;
pub const MAX_HIDDEN: usize = 256;
pub const MAX_REVOKED: usize = 512;

#[derive(Clone, Serialize, Deserialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct PeerRecord {
    pub environment_id: String,
    pub name: String,
    #[serde(default)]
    pub routes: Vec<String>,
    #[serde(default)]
    pub port: u16,
    #[serde(default)]
    pub inbound_token_hash: String,
    #[serde(default)]
    pub outbound_token: String,
    #[serde(default)]
    pub added_at: u64,
    #[serde(default)]
    pub last_seen_at: u64,
}

#[derive(Clone, Serialize, Deserialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct PendingIncoming {
    pub environment_id: String,
    pub name: String,
    pub port: u16,
    pub routes: Vec<String>,
    pub address: String,
    pub token_from_requester: String,
    pub created_at: u64,
    #[serde(default)]
    pub approved_token: Option<String>,
}

#[derive(Clone, Serialize, Deserialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct PendingOutgoing {
    pub environment_id: String,
    pub name: String,
    pub url: String,
    pub routes: Vec<String>,
    pub port: u16,
    pub inbound_token: String,
    pub created_at: u64,
}

#[derive(Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
struct StoredPeers {
    peers: Vec<PeerRecord>,
    hidden: Vec<String>,
    revoked: VecDeque<String>,
}

pub enum PeerAuth {
    Ok(PeerRecord),
    Revoked,
    Invalid,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PeerAuthError {
    Revoked,
    Invalid,
}

pub struct PeerStore {
    path: PathBuf,
    peers: Vec<PeerRecord>,
    hidden: HashSet<String>,
    revoked: VecDeque<String>,
}

impl PeerStore {
    pub fn load(dir: &Path) -> Self {
        let path = dir.join("peers.json");
        let stored: StoredPeers = fs::read_to_string(&path)
            .ok()
            .and_then(|body| serde_json::from_str(&body).ok())
            .unwrap_or_default();
        Self {
            path,
            peers: stored.peers,
            hidden: stored.hidden.into_iter().collect(),
            revoked: stored.revoked,
        }
    }

    fn save(&self) -> Result<(), String> {
        let body = serde_json::to_string_pretty(&StoredPeers {
            peers: self.peers.clone(),
            hidden: self.hidden.iter().cloned().collect(),
            revoked: self.revoked.clone(),
        })
        .map_err(|error| error.to_string())?;
        write_private_file(&self.path, body.as_bytes()).map_err(|error| error.to_string())
    }

    pub fn list(&self) -> Vec<PeerRecord> {
        self.peers.clone()
    }

    pub fn get(&self, environment_id: &str) -> Option<PeerRecord> {
        self.peers
            .iter()
            .find(|peer| peer.environment_id == environment_id)
            .cloned()
    }

    pub fn upsert(&mut self, record: PeerRecord) -> Result<(), String> {
        if let Some(existing) = self
            .peers
            .iter_mut()
            .find(|peer| peer.environment_id == record.environment_id)
        {
            *existing = record;
        } else {
            self.peers.push(record);
        }
        self.save()
    }

    pub fn remove(&mut self, environment_id: &str) -> Result<Option<PeerRecord>, String> {
        let Some(index) = self
            .peers
            .iter()
            .position(|peer| peer.environment_id == environment_id)
        else {
            return Ok(None);
        };
        let record = self.peers.remove(index);
        self.revoke_hash(&record.inbound_token_hash);
        self.save()?;
        Ok(Some(record))
    }

    pub fn update_routes(
        &mut self,
        environment_id: &str,
        routes: Vec<String>,
        port: u16,
        name: Option<String>,
    ) -> Result<(), String> {
        let Some(peer) = self
            .peers
            .iter_mut()
            .find(|peer| peer.environment_id == environment_id)
        else {
            return Ok(());
        };
        let mut changed = false;
        if !routes.is_empty() && peer.routes != routes {
            peer.routes = routes;
            changed = true;
        }
        if port != 0 && peer.port != port {
            peer.port = port;
            changed = true;
        }
        if let Some(name) = name.filter(|name| !name.is_empty() && *name != peer.name) {
            peer.name = name;
            changed = true;
        }
        if changed {
            self.save()?;
        }
        Ok(())
    }

    pub fn touch(&mut self, environment_id: &str) {
        let now = now_millis();
        let Some(peer) = self
            .peers
            .iter_mut()
            .find(|peer| peer.environment_id == environment_id)
        else {
            return;
        };
        if now.saturating_sub(peer.last_seen_at) > 30_000 {
            peer.last_seen_at = now;
            let _ = self.save();
        }
    }

    pub fn revoke_hash(&mut self, hash: &str) {
        if hash.is_empty() || self.revoked.iter().any(|entry| entry == hash) {
            return;
        }
        self.revoked.push_back(hash.to_string());
        while self.revoked.len() > MAX_REVOKED {
            self.revoked.pop_front();
        }
    }

    pub fn auth_result(&self, token: &str) -> Result<PeerRecord, PeerAuthError> {
        match self.auth(token) {
            PeerAuth::Ok(record) => Ok(record),
            PeerAuth::Revoked => Err(PeerAuthError::Revoked),
            PeerAuth::Invalid => Err(PeerAuthError::Invalid),
        }
    }

    pub fn auth(&self, token: &str) -> PeerAuth {
        if token.is_empty() {
            return PeerAuth::Invalid;
        }
        let hash = hash_token(token);
        if let Some(peer) = self
            .peers
            .iter()
            .find(|peer| constant_time_eq(&peer.inbound_token_hash, &hash))
        {
            return PeerAuth::Ok(peer.clone());
        }
        if self
            .revoked
            .iter()
            .any(|entry| constant_time_eq(entry, &hash))
        {
            return PeerAuth::Revoked;
        }
        PeerAuth::Invalid
    }

    pub fn hidden(&self) -> HashSet<String> {
        self.hidden.clone()
    }

    #[cfg(test)]
    pub fn is_hidden(&self, environment_id: &str) -> bool {
        self.hidden.contains(environment_id)
    }

    pub fn set_hidden(&mut self, environment_id: &str, hidden: bool) -> Result<(), String> {
        if environment_id.is_empty() {
            return Ok(());
        }
        if hidden {
            if !self.hidden.contains(environment_id) && self.hidden.len() < MAX_HIDDEN {
                self.hidden.insert(environment_id.to_string());
            }
        } else {
            self.hidden.remove(environment_id);
        }
        self.save()
    }
}

pub fn new_token() -> String {
    random_token()
}

pub fn token_hash(token: &str) -> String {
    hash_token(token)
}

pub struct PendingStore {
    incoming: Vec<PendingIncoming>,
    outgoing: Vec<PendingOutgoing>,
}

impl PendingStore {
    pub fn new() -> Self {
        Self {
            incoming: Vec::new(),
            outgoing: Vec::new(),
        }
    }

    pub fn prune(&mut self, now: u64) -> bool {
        let before = self.incoming.len() + self.outgoing.len();
        self.incoming
            .retain(|entry| now.saturating_sub(entry.created_at) < PENDING_TTL_MS);
        self.outgoing
            .retain(|entry| now.saturating_sub(entry.created_at) < PENDING_TTL_MS);
        before != self.incoming.len() + self.outgoing.len()
    }

    pub fn add_incoming(&mut self, entry: PendingIncoming) -> bool {
        let now = now_millis();
        self.prune(now);
        self.incoming
            .retain(|current| current.environment_id != entry.environment_id);
        if self.incoming.len() >= MAX_PENDING {
            return false;
        }
        self.incoming.push(entry);
        true
    }

    pub fn incoming(&self) -> Vec<PendingIncoming> {
        self.incoming.clone()
    }

    pub fn incoming_for(&self, environment_id: &str) -> Option<PendingIncoming> {
        self.incoming
            .iter()
            .find(|entry| entry.environment_id == environment_id)
            .cloned()
    }

    pub fn set_incoming_approved(
        &mut self,
        environment_id: &str,
        token: Option<String>,
    ) -> Option<PendingIncoming> {
        let entry = self
            .incoming
            .iter_mut()
            .find(|entry| entry.environment_id == environment_id)?;
        entry.approved_token = token;
        Some(entry.clone())
    }

    pub fn remove_incoming(&mut self, environment_id: &str) -> Option<PendingIncoming> {
        let index = self
            .incoming
            .iter()
            .position(|entry| entry.environment_id == environment_id)?;
        Some(self.incoming.remove(index))
    }

    pub fn add_outgoing(&mut self, entry: PendingOutgoing) {
        let now = now_millis();
        self.prune(now);
        self.outgoing
            .retain(|current| current.environment_id != entry.environment_id);
        while self.outgoing.len() >= MAX_PENDING {
            self.outgoing.remove(0);
        }
        self.outgoing.push(entry);
    }

    pub fn outgoing_for(&self, environment_id: &str) -> Option<PendingOutgoing> {
        self.outgoing
            .iter()
            .find(|entry| entry.environment_id == environment_id)
            .cloned()
    }

    pub fn remove_outgoing(&mut self, environment_id: &str) -> Option<PendingOutgoing> {
        let index = self
            .outgoing
            .iter()
            .position(|entry| entry.environment_id == environment_id)?;
        Some(self.outgoing.remove(index))
    }
}

impl Default for PendingStore {
    fn default() -> Self {
        Self::new()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir(label: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "arc-peer-{label}-{}-{}",
            std::process::id(),
            now_millis()
        ));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn stores_hashed_tokens_and_revokes_removed_peers() {
        let dir = temp_dir("store");
        let mut store = PeerStore::load(&dir);
        let inbound = new_token();
        let outbound = new_token();
        let record = PeerRecord {
            environment_id: "env-b".into(),
            name: "B".into(),
            routes: vec!["http://127.0.0.1:4781".into()],
            port: 4781,
            inbound_token_hash: token_hash(&inbound),
            outbound_token: outbound.clone(),
            added_at: 1,
            last_seen_at: 1,
        };
        store.upsert(record).unwrap();
        assert!(matches!(store.auth(&inbound), PeerAuth::Ok(_)));
        assert!(matches!(store.auth("wrong"), PeerAuth::Invalid));
        let body = fs::read_to_string(dir.join("peers.json")).unwrap();
        assert!(!body.contains(&inbound));
        assert!(body.contains(&outbound));
        assert_eq!(store.list().len(), 1);
        store.remove("env-b").unwrap();
        assert!(matches!(store.auth(&inbound), PeerAuth::Revoked));
        let reloaded = PeerStore::load(&dir);
        assert!(reloaded.list().is_empty());
        assert!(matches!(reloaded.auth(&inbound), PeerAuth::Revoked));
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn hides_indirect_computers_locally() {
        let dir = temp_dir("hidden");
        let mut store = PeerStore::load(&dir);
        store.set_hidden("env-c", true).unwrap();
        assert!(store.is_hidden("env-c"));
        let reloaded = PeerStore::load(&dir);
        assert!(reloaded.is_hidden("env-c"));
        store.set_hidden("env-c", false).unwrap();
        assert!(!PeerStore::load(&dir).is_hidden("env-c"));
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn pending_requests_are_bounded_and_expire() {
        let mut pending = PendingStore::new();
        for index in 0..MAX_PENDING {
            assert!(pending.add_incoming(PendingIncoming {
                environment_id: format!("env-{index}"),
                name: "Arc".into(),
                port: 4780,
                routes: vec![],
                address: "127.0.0.1".into(),
                token_from_requester: "t".into(),
                created_at: now_millis(),
                approved_token: None,
            }));
        }
        assert!(!pending.add_incoming(PendingIncoming {
            environment_id: "extra".into(),
            name: "Arc".into(),
            port: 4780,
            routes: vec![],
            address: "127.0.0.1".into(),
            token_from_requester: "t".into(),
            created_at: now_millis(),
            approved_token: None,
        }));
        assert!(pending.prune(now_millis() + PENDING_TTL_MS + 1));
        assert!(pending.incoming().is_empty());
    }

    #[cfg(unix)]
    #[test]
    fn writes_store_privately() {
        use std::os::unix::fs::PermissionsExt;
        let dir = temp_dir("mode");
        let mut store = PeerStore::load(&dir);
        store
            .upsert(PeerRecord {
                environment_id: "env-a".into(),
                name: "A".into(),
                routes: vec![],
                port: 0,
                inbound_token_hash: token_hash("t"),
                outbound_token: "o".into(),
                added_at: 0,
                last_seen_at: 0,
            })
            .unwrap();
        let mode = fs::metadata(dir.join("peers.json"))
            .unwrap()
            .permissions()
            .mode()
            & 0o777;
        assert_eq!(mode, 0o600);
        let _ = fs::remove_dir_all(dir);
    }
}
