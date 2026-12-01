use std::fs;

use jsonwebtoken::{encode, Algorithm, EncodingKey, Header};
use serde::{Deserialize, Serialize};

use super::store::PushDevice;

pub const FCM_SCOPE: &str = "https://www.googleapis.com/auth/firebase.messaging";
const DEFAULT_TOKEN_URI: &str = "https://oauth2.googleapis.com/token";
const REQUEST_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(15);

#[derive(Deserialize)]
struct ServiceAccount {
    project_id: String,
    client_email: String,
    private_key: String,
    #[serde(default)]
    private_key_id: Option<String>,
    #[serde(default)]
    token_uri: Option<String>,
}

#[derive(Serialize)]
struct Claims {
    iss: String,
    scope: String,
    aud: String,
    iat: u64,
    exp: u64,
}

pub enum Delivery {
    Sent,
    Unregistered,
    Failed(u16),
}

pub struct Sender {
    project_id: String,
    access_token: String,
}

impl Sender {
    pub fn prepare(service_account_path: &str) -> Option<Self> {
        let text = fs::read_to_string(service_account_path).ok()?;
        let account = serde_json::from_str::<ServiceAccount>(&text).ok()?;
        let token_uri = account.token_uri.as_deref().unwrap_or(DEFAULT_TOKEN_URI);
        let access_token = access_token(&account, token_uri)?;
        Some(Self {
            project_id: account.project_id,
            access_token,
        })
    }

    pub fn send(&self, device: &PushDevice, thread_id: &str, title: &str, body: &str) -> Delivery {
        let url = format!(
            "https://fcm.googleapis.com/v1/projects/{}/messages:send",
            self.project_id
        );
        let message = serde_json::json!({
            "message": {
                "token": device.token,
                "notification": { "title": title, "body": body },
                "data": { "threadId": thread_id },
                "android": {
                    "priority": "high",
                    "notification": { "channel_id": "arc_agents" }
                }
            }
        });
        match ureq::post(&url)
            .timeout(REQUEST_TIMEOUT)
            .set("Authorization", &format!("Bearer {}", self.access_token))
            .set("Content-Type", "application/json")
            .send_string(&message.to_string())
        {
            Ok(_) => Delivery::Sent,
            Err(ureq::Error::Status(code, response)) => {
                let body = response.into_string().unwrap_or_default();
                if body.contains("UNREGISTERED") {
                    Delivery::Unregistered
                } else {
                    Delivery::Failed(code)
                }
            }
            Err(ureq::Error::Transport(_)) => Delivery::Failed(0),
        }
    }
}

fn access_token(account: &ServiceAccount, token_uri: &str) -> Option<String> {
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .ok()?
        .as_secs();
    let claims = claims(&account.client_email, token_uri, now);
    let mut header = Header::new(Algorithm::RS256);
    header.kid = account.private_key_id.clone();
    let key = EncodingKey::from_rsa_pem(account.private_key.as_bytes()).ok()?;
    let assertion = encode(&header, &claims, &key).ok()?;
    let response = ureq::post(token_uri)
        .timeout(REQUEST_TIMEOUT)
        .send_form(&[
            ("grant_type", "urn:ietf:params:oauth:grant-type:jwt-bearer"),
            ("assertion", &assertion),
        ])
        .ok()?;
    let text = response.into_string().ok()?;
    let value = serde_json::from_str::<serde_json::Value>(&text).ok()?;
    value
        .get("access_token")
        .and_then(serde_json::Value::as_str)
        .map(str::to_string)
}

fn claims(client_email: &str, token_uri: &str, now: u64) -> Claims {
    Claims {
        iss: client_email.to_string(),
        scope: FCM_SCOPE.to_string(),
        aud: token_uri.to_string(),
        iat: now,
        exp: now + 3600,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn jwt_claims_use_firebase_scope_and_one_hour_expiry() {
        let claims = claims(
            "sender@example.iam.gserviceaccount.com",
            DEFAULT_TOKEN_URI,
            1000,
        );
        assert_eq!(claims.scope, FCM_SCOPE);
        assert_eq!(claims.aud, DEFAULT_TOKEN_URI);
        assert_eq!(claims.iat, 1000);
        assert_eq!(claims.exp, 4600);
    }
}
