use serde::Serialize;
use serde_json::Value;
use std::process::Command;
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

use crate::sync::MutexExt;

const CACHE_TTL: Duration = Duration::from_secs(5);

#[derive(Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TailscalePeer {
    pub dns_name: Option<String>,
    pub host_name: Option<String>,
    pub ips: Vec<String>,
    pub online: bool,
}

#[derive(Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TailscaleInfo {
    pub installed: bool,
    pub running: bool,
    pub online: bool,
    pub dns_name: Option<String>,
    pub host_name: Option<String>,
    pub ips: Vec<String>,
    pub serve_active: bool,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub peers: Vec<TailscalePeer>,
}

static CACHE: OnceLock<Mutex<Option<(Instant, u16, TailscaleInfo)>>> = OnceLock::new();

fn cache() -> &'static Mutex<Option<(Instant, u16, TailscaleInfo)>> {
    CACHE.get_or_init(|| Mutex::new(None))
}

pub fn invalidate() {
    *cache().lock_or_recover() = None;
}

pub fn info(port: u16) -> TailscaleInfo {
    let mut guard = cache().lock_or_recover();
    if let Some((at, cached_port, value)) = guard.as_ref() {
        if *cached_port == port && at.elapsed() < CACHE_TTL {
            return value.clone();
        }
    }
    let value = detect(port);
    *guard = Some((Instant::now(), port, value.clone()));
    value
}

fn detect(port: u16) -> TailscaleInfo {
    let Some(body) = run(&["status", "--json"]) else {
        return fallback();
    };
    if body.trim().is_empty() {
        return fallback();
    }
    let mut info = parse_status(&body);
    info.installed = true;
    info.serve_active = serve_active(port);
    info
}

fn fallback() -> TailscaleInfo {
    let ips = if_addrs::get_if_addrs()
        .map(|interfaces| {
            interfaces
                .into_iter()
                .map(|interface| interface.ip().to_string())
                .filter(|address| is_tailscale_address(address))
                .collect::<Vec<_>>()
        })
        .unwrap_or_default();
    TailscaleInfo {
        installed: false,
        running: !ips.is_empty(),
        online: !ips.is_empty(),
        ips,
        ..TailscaleInfo::default()
    }
}

pub fn parse_status(body: &str) -> TailscaleInfo {
    let value: Value = serde_json::from_str(body).unwrap_or(Value::Null);
    let backend = value
        .get("BackendState")
        .and_then(Value::as_str)
        .unwrap_or("");
    let node = value.get("Self");
    let dns_name = node
        .and_then(|node| node.get("DNSName"))
        .and_then(Value::as_str)
        .map(|name| name.trim_end_matches('.').to_string())
        .filter(|name| !name.is_empty());
    let host_name = node
        .and_then(|node| node.get("HostName"))
        .and_then(Value::as_str)
        .filter(|name| !name.is_empty())
        .map(str::to_string);
    let ips = node
        .and_then(|node| node.get("TailscaleIPs"))
        .and_then(Value::as_array)
        .map(|ips| {
            ips.iter()
                .filter_map(Value::as_str)
                .map(str::to_string)
                .filter(|address| is_tailscale_address(address))
                .collect::<Vec<_>>()
        })
        .unwrap_or_default();
    let online = node
        .and_then(|node| node.get("Online"))
        .and_then(Value::as_bool)
        .unwrap_or(false);
    let running = backend.eq_ignore_ascii_case("Running");
    let peers = parse_peers_from(&value);
    TailscaleInfo {
        installed: true,
        running,
        online: online && running,
        dns_name,
        host_name,
        ips,
        serve_active: false,
        peers,
    }
}

#[cfg(test)]
pub fn parse_peers(body: &str) -> Vec<TailscalePeer> {
    let value: Value = serde_json::from_str(body).unwrap_or(Value::Null);
    parse_peers_from(&value)
}

fn parse_peers_from(value: &Value) -> Vec<TailscalePeer> {
    let Some(peers) = value.get("Peer").and_then(Value::as_object) else {
        return Vec::new();
    };
    peers
        .values()
        .filter_map(|peer| {
            let online = peer.get("Online").and_then(Value::as_bool).unwrap_or(false);
            if !online {
                return None;
            }
            let dns_name = peer
                .get("DNSName")
                .and_then(Value::as_str)
                .map(|name| name.trim_end_matches('.').to_string())
                .filter(|name| !name.is_empty());
            let host_name = peer
                .get("HostName")
                .and_then(Value::as_str)
                .filter(|name| !name.is_empty())
                .map(str::to_string);
            let ips = peer
                .get("TailscaleIPs")
                .and_then(Value::as_array)
                .map(|ips| {
                    ips.iter()
                        .filter_map(Value::as_str)
                        .map(str::to_string)
                        .filter(|address| is_tailscale_address(address))
                        .collect::<Vec<_>>()
                })
                .unwrap_or_default();
            if dns_name.is_none() && ips.is_empty() {
                return None;
            }
            Some(TailscalePeer {
                dns_name,
                host_name,
                ips,
                online,
            })
        })
        .collect()
}

fn proxy_targets_port(proxy: &str, port: u16) -> bool {
    let proxy = proxy.trim().trim_end_matches('/');
    let rest = proxy
        .strip_prefix("http://")
        .or_else(|| proxy.strip_prefix("https://"))
        .unwrap_or(proxy);
    let authority = rest.split('/').next().unwrap_or(rest);
    let Some((host, raw_port)) = authority.rsplit_once(':') else {
        return false;
    };
    let host = host.trim_matches(['[', ']']);
    raw_port.parse::<u16>().ok() == Some(port)
        && (host.eq_ignore_ascii_case("localhost") || host == "127.0.0.1" || host == "::1")
}

fn root_proxy_for_443(body: &str) -> Option<String> {
    let value: Value = serde_json::from_str(body).ok()?;
    let web = value.get("Web")?.as_object()?;
    web.iter().find_map(|(key, entry)| {
        if !key.ends_with(":443") {
            return None;
        }
        entry
            .get("Handlers")?
            .get("/")?
            .get("Proxy")?
            .as_str()
            .map(str::to_string)
    })
}

fn serve_targets_port(body: &str, port: u16) -> bool {
    root_proxy_for_443(body).is_some_and(|proxy| proxy_targets_port(&proxy, port))
}

fn serve_active(port: u16) -> bool {
    if let Some(body) = run(&["serve", "status", "--json"]) {
        return serve_targets_port(&body, port);
    }
    run(&["serve", "status"])
        .map(|body| {
            body.lines()
                .any(|line| line.contains(&format!("http://127.0.0.1:{port}")))
        })
        .unwrap_or(false)
}

pub fn enable_serve(port: u16) -> Result<(), String> {
    if let Some(body) = run(&["serve", "status", "--json"]) {
        if let Some(proxy) = root_proxy_for_443(&body) {
            if !proxy_targets_port(&proxy, port) {
                return Err(format!(
                    "Tailscale HTTPS is already serving another app ({proxy}). Disable it before enabling Arc HTTPS."
                ));
            }
        }
    }
    let target = format!("http://127.0.0.1:{port}");
    let output = Command::new("tailscale")
        .args(["serve", "--bg", &target])
        .output()
        .map_err(cli_error)?;
    if output.status.success() {
        invalidate();
        Ok(())
    } else {
        Err(output_error(&output))
    }
}

pub fn disable_serve() -> Result<(), String> {
    let mut last = String::new();
    for args in [
        &["serve", "reset"][..],
        &["serve", "--https=443", "off"][..],
    ] {
        let output = match Command::new("tailscale").args(args).output() {
            Ok(output) => output,
            Err(error) => return Err(cli_error(error)),
        };
        if output.status.success() {
            invalidate();
            return Ok(());
        }
        last = output_error(&output);
    }
    Err(last)
}

fn cli_error(error: std::io::Error) -> String {
    if error.kind() == std::io::ErrorKind::NotFound {
        "Tailscale CLI was not found. Install Tailscale to use HTTPS.".to_string()
    } else {
        error.to_string()
    }
}

fn output_error(output: &std::process::Output) -> String {
    let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
    if stderr.is_empty() {
        format!("Tailscale exited with {}.", output.status)
    } else {
        stderr
    }
}

fn run(args: &[&str]) -> Option<String> {
    let output = Command::new("tailscale").args(args).output().ok()?;
    if !output.status.success() {
        return None;
    }
    Some(String::from_utf8_lossy(&output.stdout).to_string())
}

pub(crate) fn is_tailscale_address(address: &str) -> bool {
    let Ok(ip) = address.parse::<std::net::Ipv4Addr>() else {
        return false;
    };
    let octets = ip.octets();
    octets[0] == 100 && (64..=127).contains(&octets[1])
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_running_node() {
        let info = parse_status(
            r#"{
                "BackendState": "Running",
                "MagicDNSSuffix": "tailnet.ts.net",
                "Self": {
                    "HostName": "arc-box",
                    "DNSName": "arc-box.tailnet.ts.net.",
                    "TailscaleIPs": ["100.64.1.2", "fd7a:115c::2"],
                    "Online": true
                }
            }"#,
        );
        assert!(info.running);
        assert!(info.online);
        assert_eq!(info.dns_name.as_deref(), Some("arc-box.tailnet.ts.net"));
        assert_eq!(info.host_name.as_deref(), Some("arc-box"));
        assert_eq!(info.ips, vec!["100.64.1.2"]);
    }

    #[test]
    fn parses_stopped_node_without_dns() {
        let info = parse_status(
            r#"{"BackendState":"Stopped","Self":{"TailscaleIPs":["100.64.1.9"],"Online":false}}"#,
        );
        assert!(!info.running);
        assert!(!info.online);
        assert!(info.dns_name.is_none());
        assert_eq!(info.ips, vec!["100.64.1.9"]);
    }

    #[test]
    fn tolerates_missing_and_invalid_json() {
        let info = parse_status("not json");
        assert!(!info.running);
        assert!(info.ips.is_empty());
        assert!(info.dns_name.is_none());
    }

    #[test]
    fn range_check() {
        assert!(is_tailscale_address("100.64.0.1"));
        assert!(is_tailscale_address("100.127.255.254"));
        assert!(!is_tailscale_address("100.63.0.1"));
        assert!(!is_tailscale_address("100.128.0.1"));
        assert!(!is_tailscale_address("192.168.1.2"));
    }

    #[test]
    fn detects_only_arc_proxy_as_active_serve() {
        let body = r#"{
            "TCP": {"443": {"HTTPS": true}},
            "Web": {
                "arc-box.tailnet.ts.net:443": {
                    "Handlers": {"/": {"Proxy": "http://127.0.0.1:4848"}}
                }
            }
        }"#;
        assert!(!serve_targets_port(body, 4780));
        assert!(serve_targets_port(body, 4848));
        assert!(!serve_targets_port("{}", 4780));
        assert!(!serve_targets_port("not json", 4780));
    }

    #[test]
    fn requires_root_handler_on_https_port() {
        let other_path = r#"{
            "Web": {
                "arc-box.tailnet.ts.net:443": {
                    "Handlers": {"/api": {"Proxy": "http://127.0.0.1:4780"}}
                }
            }
        }"#;
        assert!(!serve_targets_port(other_path, 4780));
        let other_port = r#"{
            "Web": {
                "arc-box.tailnet.ts.net:8443": {
                    "Handlers": {"/": {"Proxy": "http://127.0.0.1:4780"}}
                }
            }
        }"#;
        assert!(!serve_targets_port(other_port, 4780));
    }

    #[test]
    fn parses_online_peer_entries_for_discovery() {
        let peers = parse_peers(
            r#"{
                "Self": {"DNSName": "arc-a.tailnet.ts.net."},
                "Peer": {
                    "node1": {
                        "DNSName": "arc-b.tailnet.ts.net.",
                        "HostName": "arc-b",
                        "TailscaleIPs": ["100.64.1.3", "fd7a::3"],
                        "Online": true
                    },
                    "node2": {
                        "DNSName": "arc-off.tailnet.ts.net.",
                        "TailscaleIPs": ["100.64.1.4"],
                        "Online": false
                    }
                }
            }"#,
        );
        assert_eq!(peers.len(), 1);
        assert_eq!(peers[0].host_name.as_deref(), Some("arc-b"));
        assert_eq!(peers[0].dns_name.as_deref(), Some("arc-b.tailnet.ts.net"));
        assert_eq!(peers[0].ips, vec!["100.64.1.3"]);
        assert!(parse_peers("not json").is_empty());
    }

    #[test]
    fn accepts_local_proxy_hosts() {
        assert!(proxy_targets_port("http://127.0.0.1:4780", 4780));
        assert!(proxy_targets_port("http://localhost:4780/", 4780));
        assert!(proxy_targets_port("http://[::1]:4780", 4780));
        assert!(!proxy_targets_port("http://127.0.0.1:4781", 4780));
        assert!(!proxy_targets_port("http://192.168.1.2:4780", 4780));
        assert!(!proxy_targets_port("http://127.0.0.1", 4780));
    }
}
