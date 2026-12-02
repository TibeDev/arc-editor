use serde::{Deserialize, Serialize};
use std::fs::{self, OpenOptions};
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};

static PRIVATE_FILE_COUNTER: AtomicU64 = AtomicU64::new(0);

fn temp_path(path: &Path) -> PathBuf {
    let parent = path.parent().unwrap_or_else(|| Path::new("."));
    let name = path
        .file_name()
        .and_then(|name| name.to_str())
        .unwrap_or("file");
    parent.join(format!(
        ".{name}.tmp-{}-{}",
        std::process::id(),
        PRIVATE_FILE_COUNTER.fetch_add(1, Ordering::Relaxed)
    ))
}

pub(crate) fn write_private_file(path: &Path, body: &[u8]) -> io::Result<()> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    let temp = temp_path(path);
    let result = (|| {
        let mut options = OpenOptions::new();
        options.write(true).create_new(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            options.mode(0o600);
        }
        let mut file = options.open(&temp)?;
        file.write_all(body)?;
        file.sync_all()?;
        drop(file);
        fs::rename(&temp, path)
    })();
    if result.is_err() {
        let _ = fs::remove_file(&temp);
    }
    result
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct RemoteConfig {
    pub enabled: bool,
    pub auto_start: bool,
    pub port: u16,
    pub allowed_hosts: Vec<String>,
    pub public_host: Option<String>,
    pub access_token: Option<String>,
    pub environment_id: Option<String>,
    pub tailscale_enabled: bool,
    pub firewall_allowed: bool,
    pub lan_enabled: bool,
    pub access_token_created_at: Option<u64>,
    pub access_token_ttl_days: u64,
}

pub const DEFAULT_ACCESS_TOKEN_TTL_DAYS: u64 = 7;

impl Default for RemoteConfig {
    fn default() -> Self {
        Self {
            enabled: false,
            auto_start: false,
            port: 4780,
            allowed_hosts: Vec::new(),
            public_host: None,
            access_token: None,
            environment_id: None,
            tailscale_enabled: false,
            firewall_allowed: false,
            lan_enabled: false,
            access_token_created_at: None,
            access_token_ttl_days: DEFAULT_ACCESS_TOKEN_TTL_DAYS,
        }
    }
}

impl RemoteConfig {
    pub fn access_token_expires_at(&self) -> Option<u64> {
        let ttl = self.access_token_ttl_days.max(1) * 24 * 60 * 60 * 1000;
        self.access_token_created_at
            .map(|created| created.saturating_add(ttl))
    }

    pub fn access_token_expired(&self, now: u64) -> bool {
        self.access_token_expires_at()
            .is_none_or(|expires| now >= expires)
    }

    pub fn load(dir: &Path) -> Self {
        fs::read_to_string(dir.join("remote.json"))
            .ok()
            .and_then(|body| serde_json::from_str(&body).ok())
            .unwrap_or_default()
    }

    pub fn save(&self, dir: &Path) -> Result<(), String> {
        let body = serde_json::to_string_pretty(self).map_err(|error| error.to_string())?;
        write_private_file(&dir.join("remote.json"), body.as_bytes())
            .map_err(|error| error.to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn environment_id_survives_reload() {
        let dir = std::env::temp_dir().join(format!("arc-remote-config-{}", std::process::id()));
        let config = RemoteConfig {
            environment_id: Some("env-123".to_string()),
            ..RemoteConfig::default()
        };
        config.save(&dir).unwrap();
        let loaded = RemoteConfig::load(&dir);
        assert_eq!(loaded.environment_id.as_deref(), Some("env-123"));
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn old_configs_load_with_lan_off_and_expiring_tokens() {
        let config: RemoteConfig =
            serde_json::from_str(r#"{"enabled":true,"port":4780,"accessToken":"abc"}"#).unwrap();
        assert!(!config.lan_enabled);
        assert_eq!(config.access_token_ttl_days, DEFAULT_ACCESS_TOKEN_TTL_DAYS);
        assert!(config.access_token_expired(0));
        let config = RemoteConfig {
            access_token_created_at: Some(1_000),
            ..RemoteConfig::default()
        };
        let ttl = DEFAULT_ACCESS_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000;
        assert!(!config.access_token_expired(1_000 + ttl - 1));
        assert!(config.access_token_expired(1_000 + ttl));
    }

    #[cfg(unix)]
    #[test]
    fn writes_config_with_private_permissions() {
        use std::os::unix::fs::PermissionsExt;
        let dir =
            std::env::temp_dir().join(format!("arc-remote-config-mode-{}", std::process::id()));
        let path = dir.join("remote.json");
        fs::create_dir_all(&dir).unwrap();
        fs::write(&path, "{}").unwrap();
        fs::set_permissions(&path, fs::Permissions::from_mode(0o644)).unwrap();
        RemoteConfig::default().save(&dir).unwrap();
        let mode = fs::metadata(&path).unwrap().permissions().mode() & 0o777;
        assert_eq!(mode, 0o600);
        let leftovers: Vec<_> = fs::read_dir(&dir)
            .unwrap()
            .filter_map(Result::ok)
            .filter(|entry| entry.file_name().to_string_lossy().contains(".tmp-"))
            .collect();
        assert!(leftovers.is_empty());
        let _ = fs::remove_dir_all(&dir);
    }
}
