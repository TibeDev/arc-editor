use crate::peer::graph::{CatalogDelta, PathVector, SourceCatalog};
use serde::{Deserialize, Serialize};
use serde_json::Value;

#[derive(Clone, Serialize, Deserialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct PeerIdentity {
    pub protocol_version: u32,
    pub environment_id: String,
    pub computer_name: String,
    pub port: u16,
}

#[derive(Clone, Serialize, Deserialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct PeerRequester {
    pub environment_id: String,
    pub name: String,
    pub port: u16,
    #[serde(default)]
    pub routes: Vec<String>,
}

#[derive(Clone, Serialize, Deserialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct PeerRequestBody {
    #[serde(flatten)]
    pub requester: PeerRequester,
    pub token: String,
}

#[derive(Clone, Serialize, Deserialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct PeerCompleteBody {
    #[serde(flatten)]
    pub requester: PeerRequester,
    pub token: String,
    #[serde(default)]
    pub request_token: String,
}

#[derive(Clone, Serialize, Deserialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct PeerJoinBody {
    #[serde(flatten)]
    pub requester: PeerRequester,
    pub token: String,
    pub access_token: String,
}

#[derive(Clone, Serialize, Deserialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct PeerJoinResponse {
    #[serde(flatten)]
    pub identity: PeerRequester,
    pub token: String,
}

#[derive(Clone, Serialize, Deserialize, Debug, PartialEq, Eq, Hash)]
#[serde(rename_all = "camelCase")]
pub struct EventId {
    pub source_id: String,
    pub boot_nonce: String,
    pub seq: u64,
}

#[derive(Clone, Serialize, Deserialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct PeerEvent {
    pub id: EventId,
    pub event: String,
    pub payload: Value,
}

#[derive(Clone, Serialize, Deserialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct RpcRequest {
    pub id: String,
    pub target_source: String,
    pub method: String,
    pub params: Value,
    #[serde(default)]
    pub visited: Vec<String>,
}

#[derive(Clone, Serialize, Deserialize, Debug)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum WireMessage {
    Hello {
        #[serde(flatten)]
        identity: PeerRequester,
    },
    PathVector {
        vector: PathVector,
    },
    Catalog {
        catalog: SourceCatalog,
    },
    CatalogDelta {
        source_id: String,
        #[serde(default)]
        seq: u64,
        delta: CatalogDelta,
    },
    Event {
        event: PeerEvent,
    },
    Resync,
    RpcRequest {
        request: RpcRequest,
    },
    RpcResponse {
        id: String,
        #[serde(default)]
        result: Option<Value>,
        #[serde(default)]
        error: Option<String>,
    },
    Disconnect,
    Ping,
    Pong,
}

#[derive(Clone, Serialize, Deserialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct DiscoveryBeacon {
    pub arc_peer: u32,
    pub protocol_version: u32,
    pub environment_id: String,
    pub name: String,
    pub port: u16,
}

#[derive(Clone, Serialize, Deserialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct DiscoveryCandidate {
    pub environment_id: String,
    pub name: String,
    pub address: String,
    pub port: u16,
    pub url: String,
    pub source: String,
    pub last_seen_at: u64,
}

#[derive(Clone, Serialize, Deserialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ComputerInfo {
    pub id: String,
    pub name: String,
    pub direct: bool,
    pub hidden: bool,
    pub local: bool,
}

#[derive(Clone, Serialize, Deserialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct PeerDirectView {
    pub environment_id: String,
    pub name: String,
    pub routes: Vec<String>,
    pub port: u16,
    pub connected: bool,
    pub last_seen_at: u64,
}

#[derive(Clone, Serialize, Deserialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct PeerIndirectView {
    pub environment_id: String,
    pub name: String,
    pub hidden: bool,
    pub hops: usize,
}

#[derive(Clone, Serialize, Deserialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct PeerPendingView {
    pub environment_id: String,
    pub name: String,
    pub address: String,
    pub port: u16,
    pub routes: Vec<String>,
    pub created_at: u64,
}

#[derive(Clone, Serialize, Deserialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct PeerOverview {
    pub local_environment_id: String,
    pub local_name: String,
    pub direct: Vec<PeerDirectView>,
    pub indirect: Vec<PeerIndirectView>,
    pub candidates: Vec<DiscoveryCandidate>,
    pub pending: Vec<PeerPendingView>,
}

pub fn parse_link(link: &str) -> Result<(String, String), String> {
    let trimmed = link.trim();
    let base = trimmed.split('#').next().unwrap_or(trimmed);
    let fragment = trimmed
        .split_once('#')
        .map(|(_, value)| value)
        .unwrap_or("");
    let token = fragment
        .split('&')
        .find_map(|part| part.strip_prefix("access="))
        .unwrap_or("");
    if token.is_empty() {
        return Err("The link is missing its access token.".to_string());
    }
    let url = url::parse_base(base)?;
    Ok((url, token.to_string()))
}

mod url {
    pub fn parse_base(value: &str) -> Result<String, String> {
        let trimmed = value.trim().trim_end_matches('/');
        let rest = trimmed
            .strip_prefix("http://")
            .or_else(|| trimmed.strip_prefix("https://"))
            .ok_or_else(|| "The link must start with http:// or https://.".to_string())?;
        let authority = rest.split('/').next().unwrap_or(rest);
        if authority.is_empty() || authority.contains(char::is_whitespace) {
            return Err("The link host is invalid.".to_string());
        }
        let scheme = if trimmed.starts_with("https://") {
            "https"
        } else {
            "http"
        };
        Ok(format!("{scheme}://{authority}"))
    }
}

pub fn reachable_urls(routes: &[String], address: &str, port: u16) -> Vec<String> {
    let prefix = format!("http://{address}");
    let fallback = (!address.is_empty() && port != 0).then(|| format!("{prefix}:{port}"));
    let normalized: Vec<String> = routes
        .iter()
        .map(|route| route.trim_end_matches('/').to_string())
        .filter(|route| !route.is_empty())
        .collect();
    let mut urls = Vec::new();
    if let Some(fallback) = fallback.clone() {
        if let Some(route) = normalized
            .iter()
            .find(|route| route.eq_ignore_ascii_case(&fallback))
        {
            urls.push(route.clone());
        }
    }
    for route in normalized {
        if !urls.iter().any(|url| url.eq_ignore_ascii_case(&route)) {
            urls.push(route);
        }
    }
    if let Some(fallback) = fallback {
        if !urls.iter().any(|url| url.eq_ignore_ascii_case(&fallback)) {
            urls.push(fallback);
        }
    }
    urls
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_pasted_remote_links() {
        assert_eq!(
            parse_link("http://192.168.1.5:4780/#access=abc").unwrap(),
            ("http://192.168.1.5:4780".to_string(), "abc".to_string())
        );
        assert_eq!(
            parse_link("https://arc.tailnet.ts.net/#access=tok").unwrap(),
            ("https://arc.tailnet.ts.net".to_string(), "tok".to_string())
        );
        assert!(parse_link("http://host:4780/").is_err());
        assert!(parse_link("ftp://host/#access=x").is_err());
    }

    #[test]
    fn reachable_urls_orders_routes_and_fallback() {
        let routes = vec![
            "https://arc.tailnet.ts.net/".to_string(),
            "http://10.0.0.5:4780".to_string(),
            "https://ARC.tailnet.ts.net".to_string(),
        ];
        assert_eq!(
            reachable_urls(&routes, "10.0.0.5", 4780),
            vec![
                "http://10.0.0.5:4780".to_string(),
                "https://arc.tailnet.ts.net".to_string()
            ]
        );
        assert_eq!(
            reachable_urls(&[], "192.168.1.5", 4780),
            vec!["http://192.168.1.5:4780".to_string()]
        );
        assert!(reachable_urls(&[], "", 0).is_empty());
    }

    #[test]
    fn wire_messages_round_trip() {
        let message = WireMessage::RpcRequest {
            request: RpcRequest {
                id: "1".into(),
                target_source: "env-b".into(),
                method: "agent_thread_send".into(),
                params: serde_json::json!({ "threadId": "peer:env-b:t1" }),
                visited: vec!["env-a".into()],
            },
        };
        let body = serde_json::to_string(&message).unwrap();
        let parsed: WireMessage = serde_json::from_str(&body).unwrap();
        assert!(matches!(parsed, WireMessage::RpcRequest { .. }));
    }
}
