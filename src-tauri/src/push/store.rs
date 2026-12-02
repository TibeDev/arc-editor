use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use p256::elliptic_curve::sec1::ToEncodedPoint;
use p256::SecretKey;
use serde::{Deserialize, Serialize};

use crate::agent::ids::iso_now;

pub const STORE_VERSION: u32 = 2;
pub const MAX_WEB_SUBSCRIPTIONS: usize = 32;
pub const MAX_ENDPOINT_BYTES: usize = 2048;
const LEGACY_FCM_FILE_NAME: &str = "fcm-service-account.json";

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct WebSubscription {
    pub endpoint: String,
    pub p256dh: String,
    pub auth: String,
    #[serde(default)]
    pub created_at: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub session_id: Option<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct PushStore {
    #[serde(default = "default_version")]
    pub version: u32,
    #[serde(default)]
    pub vapid_private: Option<String>,
    #[serde(default)]
    pub vapid_public: Option<String>,
    #[serde(default)]
    pub web: Vec<WebSubscription>,
}

fn default_version() -> u32 {
    STORE_VERSION
}

impl Default for PushStore {
    fn default() -> Self {
        Self {
            version: STORE_VERSION,
            vapid_private: None,
            vapid_public: None,
            web: Vec::new(),
        }
    }
}

impl PushStore {
    pub fn load(path: &Path) -> Self {
        if let Some(dir) = path.parent() {
            match fs::remove_file(dir.join(LEGACY_FCM_FILE_NAME)) {
                Ok(()) => {}
                Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
                Err(error) => {
                    eprintln!("arc: could not remove the legacy FCM credential file: {error}");
                }
            }
        }
        let Ok(text) = fs::read_to_string(path) else {
            return Self::default();
        };
        serde_json::from_str::<Self>(&text).unwrap_or_default()
    }

    pub fn ensure_vapid(&mut self) -> Result<(), String> {
        if self.vapid_private.is_some() && self.vapid_public.is_some() {
            return Ok(());
        }
        let secret = SecretKey::random(&mut p256::elliptic_curve::rand_core::OsRng);
        let public = secret.public_key().to_encoded_point(false);
        self.vapid_private = Some(URL_SAFE_NO_PAD.encode(secret.to_bytes()));
        self.vapid_public = Some(URL_SAFE_NO_PAD.encode(public.as_bytes()));
        Ok(())
    }

    pub fn add_web(
        &mut self,
        endpoint: String,
        p256dh: String,
        auth: String,
        session_id: Option<String>,
    ) -> Result<(), String> {
        if endpoint.is_empty() || endpoint.len() > MAX_ENDPOINT_BYTES {
            return Err("Push endpoint is invalid.".to_string());
        }
        if !endpoint.starts_with("https://") {
            return Err("Push endpoints must use HTTPS.".to_string());
        }
        if !is_allowed_push_endpoint(&endpoint) {
            return Err("Push endpoint host is not a supported push service.".to_string());
        }
        if p256dh.is_empty() || auth.is_empty() {
            return Err("Push subscription keys are missing.".to_string());
        }
        if let Some(entry) = self.web.iter_mut().find(|entry| entry.endpoint == endpoint) {
            if session_id.is_some() {
                entry.session_id = session_id;
            }
            return Ok(());
        }
        if self.web.len() >= MAX_WEB_SUBSCRIPTIONS {
            self.web.remove(0);
        }
        self.web.push(WebSubscription {
            endpoint,
            p256dh,
            auth,
            created_at: iso_now(),
            session_id,
        });
        Ok(())
    }

    pub fn remove_web(&mut self, endpoint: &str) {
        self.web.retain(|entry| entry.endpoint != endpoint);
    }
}

#[derive(Clone)]
pub struct PushState {
    inner: Arc<Mutex<PushStore>>,
    path: Arc<PathBuf>,
}

impl PushState {
    pub fn new(data_dir: &Path) -> Result<Self, String> {
        fs::create_dir_all(data_dir)
            .map_err(|error| format!("Could not create Arc data directory: {error}"))?;
        let path = data_dir.join("push.json");
        Ok(Self {
            inner: Arc::new(Mutex::new(PushStore::load(&path))),
            path: Arc::new(path),
        })
    }

    fn lock(&self) -> std::sync::MutexGuard<'_, PushStore> {
        self.inner
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    pub fn save(&self, store: &PushStore) -> Result<(), String> {
        let serialized = serde_json::to_vec_pretty(store)
            .map_err(|error| format!("Could not serialize push settings: {error}"))?;
        let target = self.path.as_path();
        let temp = target.with_extension("json.tmp");
        {
            let mut options = OpenOptions::new();
            options.write(true).create(true).truncate(true);
            #[cfg(unix)]
            {
                use std::os::unix::fs::OpenOptionsExt;
                options.mode(0o600);
            }
            let mut file = options
                .open(&temp)
                .map_err(|error| format!("Could not write push settings: {error}"))?;
            file.write_all(&serialized)
                .and_then(|_| file.sync_all())
                .map_err(|error| format!("Could not write push settings: {error}"))?;
        }
        fs::rename(&temp, target)
            .map_err(|error| format!("Could not replace push settings: {error}"))?;
        Ok(())
    }

    pub fn vapid_public(&self) -> Result<String, String> {
        let mut store = self.lock();
        store.ensure_vapid()?;
        let public = store.vapid_public.clone().unwrap_or_default();
        self.save(&store)?;
        Ok(public)
    }

    #[cfg(test)]
    pub fn web_subscribe(
        &self,
        endpoint: String,
        p256dh: String,
        auth: String,
    ) -> Result<(), String> {
        self.web_subscribe_for_session(endpoint, p256dh, auth, None)
    }

    pub fn web_subscribe_for_session(
        &self,
        endpoint: String,
        p256dh: String,
        auth: String,
        session_id: Option<String>,
    ) -> Result<(), String> {
        let mut store = self.lock();
        store.ensure_vapid()?;
        store.add_web(endpoint, p256dh, auth, session_id)?;
        self.save(&store)
    }

    pub fn retain_sessions(&self, live: &[String]) {
        let mut store = self.lock();
        let before = store.web.len();
        store.web.retain(|entry| {
            entry
                .session_id
                .as_ref()
                .is_none_or(|id| live.iter().any(|live| live == id))
        });
        if store.web.len() != before {
            let _ = self.save(&store);
        }
    }

    pub fn clear_web(&self) -> Result<(), String> {
        let mut store = self.lock();
        if store.web.is_empty() {
            return Ok(());
        }
        store.web.clear();
        self.save(&store)
    }

    pub fn web_unsubscribe(&self, endpoint: &str) -> Result<(), String> {
        let mut store = self.lock();
        store.remove_web(endpoint);
        self.save(&store)
    }

    pub fn snapshot(&self) -> Snapshot {
        let store = self.lock();
        Snapshot {
            vapid_private: store.vapid_private.clone(),
            web: store.web.clone(),
        }
    }

    pub fn status(&self) -> PushStatus {
        let store = self.lock();
        PushStatus {
            web_subscriptions: store.web.len(),
        }
    }

    pub fn remove_endpoints(&self, endpoints: &[String]) {
        if endpoints.is_empty() {
            return;
        }
        let mut store = self.lock();
        for endpoint in endpoints {
            store.remove_web(endpoint);
        }
        let _ = self.save(&store);
    }
}

#[derive(Clone)]
pub struct Snapshot {
    pub vapid_private: Option<String>,
    pub web: Vec<WebSubscription>,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct PushStatus {
    pub web_subscriptions: usize,
}

fn is_allowed_push_endpoint(endpoint: &str) -> bool {
    let Some(rest) = endpoint.strip_prefix("https://") else {
        return false;
    };
    if rest
        .chars()
        .any(|value| value.is_whitespace() || matches!(value, '@' | '\\' | '#'))
    {
        return false;
    }
    let host = rest
        .split('/')
        .next()
        .unwrap_or_default()
        .split(':')
        .next()
        .unwrap_or_default()
        .to_ascii_lowercase();
    matches!(
        host.as_str(),
        "fcm.googleapis.com"
            | "updates.push.services.mozilla.com"
            | "web.push.apple.com"
            | "notify.windows.com"
    ) || host.ends_with(".notify.windows.com")
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir() -> PathBuf {
        std::env::temp_dir().join(format!(
            "arc-push-{}-{}",
            std::process::id(),
            crate::agent::ids::random_hex(8)
        ))
    }

    #[test]
    fn store_round_trips_and_keeps_vapid_keys() {
        let dir = temp_dir();
        let state = PushState::new(&dir).unwrap();
        let first = state.vapid_public().unwrap();
        let reloaded = PushState::new(&dir).unwrap();
        let second = reloaded.vapid_public().unwrap();
        assert_eq!(first, second);
        assert!(!first.is_empty());
        assert_eq!(reloaded.status().web_subscriptions, 0);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn pruning_removes_endpoint() {
        let dir = temp_dir();
        let state = PushState::new(&dir).unwrap();
        state
            .web_subscribe(
                "https://fcm.googleapis.com/1".into(),
                "key".into(),
                "auth".into(),
            )
            .unwrap();
        state.remove_endpoints(&["https://fcm.googleapis.com/1".to_string()]);
        assert_eq!(state.status().web_subscriptions, 0);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn loads_v1_store_and_removes_legacy_secret() {
        let dir = temp_dir();
        fs::create_dir_all(&dir).unwrap();
        let secret = dir.join(LEGACY_FCM_FILE_NAME);
        fs::write(&secret, "{\"project_id\":\"legacy\"}").unwrap();
        fs::write(
            dir.join("push.json"),
            serde_json::json!({
                "version": 1,
                "web": [{
                    "endpoint": "https://fcm.googleapis.com/1",
                    "p256dh": "key",
                    "auth": "auth"
                }],
                "devices": [{ "token": "old", "platform": "android" }],
                "fcmServiceAccount": secret.to_string_lossy()
            })
            .to_string(),
        )
        .unwrap();
        let state = PushState::new(&dir).unwrap();
        assert_eq!(state.status().web_subscriptions, 1);
        assert!(!secret.exists());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn rejects_non_https_web_endpoints() {
        let dir = temp_dir();
        let state = PushState::new(&dir).unwrap();
        assert!(state
            .web_subscribe(
                "http://fcm.googleapis.com/1".into(),
                "key".into(),
                "auth".into()
            )
            .is_err());
        assert!(state
            .web_subscribe(
                "https://internal.example/1".into(),
                "key".into(),
                "auth".into()
            )
            .is_err());
        assert!(is_allowed_push_endpoint(
            "https://wns2-par02p.notify.windows.com/w/?token=x"
        ));
        assert!(is_allowed_push_endpoint(
            "https://updates.push.services.mozilla.com/wpush/v2/x"
        ));
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn revoked_sessions_lose_their_subscriptions() {
        let dir = temp_dir();
        let state = PushState::new(&dir).unwrap();
        for (index, session) in [Some("a"), Some("b"), None].into_iter().enumerate() {
            state
                .web_subscribe_for_session(
                    format!("https://fcm.googleapis.com/{index}"),
                    "key".into(),
                    "auth".into(),
                    session.map(str::to_string),
                )
                .unwrap();
        }
        state.retain_sessions(&["b".to_string()]);
        let endpoints: Vec<String> = state
            .snapshot()
            .web
            .into_iter()
            .map(|entry| entry.endpoint)
            .collect();
        assert_eq!(
            endpoints,
            vec![
                "https://fcm.googleapis.com/1".to_string(),
                "https://fcm.googleapis.com/2".to_string()
            ]
        );
        state.clear_web().unwrap();
        assert_eq!(state.status().web_subscriptions, 0);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn caps_web_subscriptions() {
        let dir = temp_dir();
        let state = PushState::new(&dir).unwrap();
        for index in 0..(MAX_WEB_SUBSCRIPTIONS + 2) {
            state
                .web_subscribe(
                    format!("https://fcm.googleapis.com/{index}"),
                    "key".into(),
                    "auth".into(),
                )
                .unwrap();
        }
        assert_eq!(state.status().web_subscriptions, MAX_WEB_SUBSCRIPTIONS);
        let _ = fs::remove_dir_all(&dir);
    }
}
