use serde::Serialize;
use serde_json::Value;
use std::process::Command;
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

const CACHE_TTL: Duration = Duration::from_secs(5);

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
}

static CACHE: OnceLock<Mutex<Option<(Instant, TailscaleInfo)>>> = OnceLock::new();

fn cache() -> &'static Mutex<Option<(Instant, TailscaleInfo)>> {
    CACHE.get_or_init(|| Mutex::new(None))
}

pub fn invalidate() {
    *cache().lock().unwrap_or_else(|error| error.into_inner()) = None;
}

pub fn info() -> TailscaleInfo {
    let mut guard = cache().lock().unwrap_or_else(|error| error.into_inner());
    if let Some((at, value)) = guard.as_ref() {
        if at.elapsed() < CACHE_TTL {
            return value.clone();
        }
    }
    let value = detect();
    *guard = Some((Instant::now(), value.clone()));
    value
}

fn detect() -> TailscaleInfo {
    let Some(body) = run(&["status", "--json"]) else {
        return fallback();
    };
    if body.trim().is_empty() {
        return fallback();
    }
    let mut info = parse_status(&body);
    info.installed = true;
    info.serve_active = serve_active();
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

/// Parse `tailscale status --json`. Pure so tests can drive it.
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
    TailscaleInfo {
        installed: true,
        running,
        online: online && running,
        dns_name,
        host_name,
        ips,
        serve_active: false,
    }
}

fn serve_active() -> bool {
    if let Some(body) = run(&["serve", "status", "--json"]) {
        let body = body.trim();
        return !body.is_empty() && body != "{}" && body != "null";
    }
    run(&["serve", "status"])
        .map(|body| body.contains("https://"))
        .unwrap_or(false)
}

pub fn enable_serve(port: u16) -> Result<(), String> {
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
    // `serve reset` is the current form; older CLIs only accept the https flag.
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
}
