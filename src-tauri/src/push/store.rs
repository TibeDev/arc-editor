use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use p256::elliptic_curve::sec1::ToEncodedPoint;
use p256::SecretKey;
use serde::{Deserialize, Serialize};

use crate::agent::ids::iso_now;

pub const STORE_VERSION: u32 = 1;
pub const MAX_WEB_SUBSCRIPTIONS: usize = 32;
pub const MAX_DEVICES: usize = 32;
pub const MAX_ENDPOINT_BYTES: usize = 2048;
const FCM_FILE_NAME: &str = "fcm-service-account.json";

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct WebSubscription {
    pub endpoint: String,
    pub p256dh: String,
    pub auth: String,
    #[serde(default)]
    pub created_at: String,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct PushDevice {
    pub token: String,
    pub platform: String,
    #[serde(default)]
    pub label: String,
    #[serde(default)]
    pub created_at: String,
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
    #[serde(default)]
    pub devices: Vec<PushDevice>,
    #[serde(default)]
    pub fcm_service_account: Option<String>,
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
            devices: Vec::new(),
            fcm_service_account: None,
        }
    }
}

impl PushStore {
    pub fn load(path: &Path) -> Self {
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
        if self.web.iter().any(|entry| entry.endpoint == endpoint) {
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
        });
        Ok(())
    }

    pub fn remove_web(&mut self, endpoint: &str) {
        self.web.retain(|entry| entry.endpoint != endpoint);
    }

    pub fn add_device(
        &mut self,
        token: String,
        platform: String,
        label: String,
    ) -> Result<(), String> {
        if token.is_empty() || token.len() > MAX_ENDPOINT_BYTES {
            return Err("Device token is invalid.".to_string());
        }
        if self.devices.iter().any(|entry| entry.token == token) {
            return Ok(());
        }
        if self.devices.len() >= MAX_DEVICES {
            self.devices.remove(0);
        }
        self.devices.push(PushDevice {
            token,
            platform,
            label,
            created_at: iso_now(),
        });
        Ok(())
    }

    pub fn remove_device(&mut self, token: &str) {
        self.devices.retain(|entry| entry.token != token);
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

    pub fn web_subscribe(
        &self,
        endpoint: String,
        p256dh: String,
        auth: String,
    ) -> Result<(), String> {
        let mut store = self.lock();
        store.ensure_vapid()?;
        store.add_web(endpoint, p256dh, auth)?;
        self.save(&store)
    }

    pub fn web_unsubscribe(&self, endpoint: &str) -> Result<(), String> {
        let mut store = self.lock();
        store.remove_web(endpoint);
        self.save(&store)
    }

    pub fn device_register(
        &self,
        token: String,
        platform: String,
        label: String,
    ) -> Result<(), String> {
        let mut store = self.lock();
        store.add_device(token, platform, label)?;
        self.save(&store)
    }

    pub fn device_unregister(&self, token: &str) -> Result<(), String> {
        let mut store = self.lock();
        store.remove_device(token);
        self.save(&store)
    }

    pub fn set_service_account(&self, source: &Path, data_dir: &Path) -> Result<String, String> {
        let text = fs::read_to_string(source)
            .map_err(|error| format!("Could not read the service account file: {error}"))?;
        let account: serde_json::Value = serde_json::from_str(&text)
            .map_err(|error| format!("The service account file is not valid JSON: {error}"))?;
        let project_id = account
            .get("project_id")
            .and_then(serde_json::Value::as_str)
            .filter(|value| !value.is_empty())
            .ok_or_else(|| "The service account file has no project_id.".to_string())?;
        if account
            .get("private_key")
            .and_then(serde_json::Value::as_str)
            .is_none()
            || account
                .get("client_email")
                .and_then(serde_json::Value::as_str)
                .is_none()
        {
            return Err("The service account file is missing FCM credentials.".to_string());
        }
        let destination = data_dir.join(FCM_FILE_NAME);
        {
            let mut options = OpenOptions::new();
            options.write(true).create(true).truncate(true);
            #[cfg(unix)]
            {
                use std::os::unix::fs::OpenOptionsExt;
                options.mode(0o600);
            }
            let mut file = options
                .open(&destination)
                .map_err(|error| format!("Could not copy the service account file: {error}"))?;
            file.write_all(text.as_bytes())
                .and_then(|_| file.sync_all())
                .map_err(|error| format!("Could not copy the service account file: {error}"))?;
        }
        let mut store = self.lock();
        store.fcm_service_account = Some(destination.to_string_lossy().into_owned());
        self.save(&store)?;
        Ok(project_id.to_string())
    }

    pub fn snapshot(&self) -> Snapshot {
        let store = self.lock();
        Snapshot {
            vapid_private: store.vapid_private.clone(),
            web: store.web.clone(),
            devices: store.devices.clone(),
            fcm_service_account: store.fcm_service_account.clone(),
        }
    }

    pub fn status(&self) -> PushStatus {
        let store = self.lock();
        let project_id = store
            .fcm_service_account
            .as_deref()
            .and_then(project_id_from_file);
        PushStatus {
            web_subscriptions: store.web.len(),
            devices: store.devices.len(),
            fcm_project_id: project_id.clone(),
            fcm_configured: project_id.is_some(),
        }
    }

    pub fn remove_endpoints(&self, endpoints: &[String], tokens: &[String]) {
        if endpoints.is_empty() && tokens.is_empty() {
            return;
        }
        let mut store = self.lock();
        for endpoint in endpoints {
            store.remove_web(endpoint);
        }
        for token in tokens {
            store.remove_device(token);
        }
        let _ = self.save(&store);
    }
}

#[derive(Clone)]
pub struct Snapshot {
    pub vapid_private: Option<String>,
    pub web: Vec<WebSubscription>,
    pub devices: Vec<PushDevice>,
    pub fcm_service_account: Option<String>,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct PushStatus {
    pub web_subscriptions: usize,
    pub devices: usize,
    pub fcm_project_id: Option<String>,
    pub fcm_configured: bool,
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

fn project_id_from_file(path: &str) -> Option<String> {
    let text = fs::read_to_string(path).ok()?;
    let value: serde_json::Value = serde_json::from_str(&text).ok()?;
    value
        .get("project_id")
        .and_then(serde_json::Value::as_str)
        .map(str::to_string)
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
    fn pruning_removes_endpoint_and_token() {
        let dir = temp_dir();
        let state = PushState::new(&dir).unwrap();
        state
            .web_subscribe(
                "https://fcm.googleapis.com/1".into(),
                "key".into(),
                "auth".into(),
            )
            .unwrap();
        state
            .device_register("token".into(), "android".into(), "Pixel".into())
            .unwrap();
        state.remove_endpoints(
            &["https://fcm.googleapis.com/1".to_string()],
            &["token".to_string()],
        );
        let status = state.status();
        assert_eq!(status.web_subscriptions, 0);
        assert_eq!(status.devices, 0);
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
