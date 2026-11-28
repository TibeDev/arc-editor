use serde::{Deserialize, Serialize};
use std::fs;
use std::path::Path;

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct RemoteConfig {
    pub enabled: bool,
    pub port: u16,
    pub allowed_hosts: Vec<String>,
    pub public_host: Option<String>,
    pub access_token: Option<String>,
    pub firewall_allowed: bool,
}

impl Default for RemoteConfig {
    fn default() -> Self {
        Self {
            enabled: false,
            port: 4780,
            allowed_hosts: Vec::new(),
            public_host: None,
            access_token: None,
            firewall_allowed: false,
        }
    }
}

impl RemoteConfig {
    pub fn load(dir: &Path) -> Self {
        fs::read_to_string(dir.join("remote.json"))
            .ok()
            .and_then(|body| serde_json::from_str(&body).ok())
            .unwrap_or_default()
    }

    pub fn save(&self, dir: &Path) -> Result<(), String> {
        fs::create_dir_all(dir).map_err(|error| error.to_string())?;
        let body = serde_json::to_string_pretty(self).map_err(|error| error.to_string())?;
        fs::write(dir.join("remote.json"), body).map_err(|error| error.to_string())
    }
}
