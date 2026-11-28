pub mod auth;
pub mod config;
pub mod events;
pub mod fs;
pub mod rpc;
pub mod server;
pub mod ws;

use crate::agent::manager;
use crate::agent::AgentManager;
use crate::WorkspaceState;
use serde::Serialize;
use serde_json::json;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Manager, State};

pub struct Ctx {
    pub app: AppHandle,
    pub data_dir: PathBuf,
    pub config: Mutex<config::RemoteConfig>,
    pub auth: Mutex<auth::AuthStore>,
    pub events: tokio::sync::broadcast::Sender<String>,
    pub server: Mutex<Option<ServerHandle>>,
}

pub(crate) struct ServerHandle {
    shutdown: Option<tokio::sync::oneshot::Sender<()>>,
    port: u16,
}

pub struct RemoteState {
    ctx: Arc<Ctx>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoteStatus {
    pub enabled: bool,
    pub running: bool,
    pub port: u16,
    pub allowed_hosts: Vec<String>,
    pub public_host: Option<String>,
    pub addresses: Vec<String>,
    pub url: Option<String>,
    pub tailscale_url: Option<String>,
    pub firewall: Option<String>,
    pub firewall_allowed: bool,
    pub sessions: Vec<auth::SessionInfo>,
}

impl RemoteState {
    pub fn new(app: AppHandle) -> Result<Self, String> {
        let data_dir = app
            .path()
            .app_data_dir()
            .map_err(|error| format!("Could not resolve app data: {error}"))?;
        let mut config = config::RemoteConfig::load(&data_dir);
        if config.access_token.as_deref().unwrap_or("").is_empty() {
            config.access_token = Some(auth::random_token());
            config.save(&data_dir)?;
        }
        let auth = auth::AuthStore::load(&data_dir);
        let (events, _) = tokio::sync::broadcast::channel(1024);
        let ctx = Arc::new(Ctx {
            app,
            data_dir,
            config: Mutex::new(config),
            auth: Mutex::new(auth),
            events,
            server: Mutex::new(None),
        });
        events::start(&ctx);
        Ok(Self { ctx })
    }
}

fn lock<T>(mutex: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    mutex
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
}

fn lan_addresses() -> Vec<String> {
    if_addrs::get_if_addrs()
        .map(|interfaces| {
            interfaces
                .into_iter()
                .filter(|interface| !interface.is_loopback())
                .map(|interface| interface.ip().to_string())
                .filter(|address| !address.contains(':') && !is_tailscale_address(address))
                .collect()
        })
        .unwrap_or_default()
}

fn is_private_lan_address(address: &str) -> bool {
    let Ok(ip) = address.parse::<std::net::Ipv4Addr>() else {
        return false;
    };
    let octets = ip.octets();
    !ip.is_loopback()
        && !ip.is_link_local()
        && !is_tailscale_address(address)
        && (octets[0] == 192 && octets[1] == 168
            || octets[0] == 10
            || (octets[0] == 172 && (16..=31).contains(&octets[1])))
}

fn primary_lan_address() -> Option<String> {
    let socket = std::net::UdpSocket::bind("0.0.0.0:0").ok()?;
    socket.connect("192.0.2.1:80").ok()?;
    let address = socket.local_addr().ok()?.ip().to_string();
    is_private_lan_address(&address).then_some(address)
}

fn address_rank(address: &str) -> u8 {
    if address.starts_with("192.168.") {
        0
    } else if address.starts_with("10.") {
        1
    } else if address.starts_with("172.") {
        2
    } else {
        3
    }
}

fn is_tailscale_address(address: &str) -> bool {
    let Ok(ip) = address.parse::<std::net::Ipv4Addr>() else {
        return false;
    };
    let octets = ip.octets();
    octets[0] == 100 && (64..=127).contains(&octets[1])
}

fn tailscale_address() -> Option<String> {
    if_addrs::get_if_addrs()
        .ok()?
        .into_iter()
        .map(|interface| interface.ip().to_string())
        .find(|address| is_tailscale_address(address))
}

fn base_url(host: &str) -> String {
    let host = host.trim_end_matches('/');
    if host.starts_with("http://") || host.starts_with("https://") {
        host.to_string()
    } else {
        format!("http://{host}")
    }
}

fn link_host(config: &config::RemoteConfig) -> String {
    if let Some(public) = config
        .public_host
        .as_deref()
        .filter(|value| !value.trim().is_empty())
    {
        return public.trim().to_string();
    }
    if let Some(primary) = primary_lan_address() {
        return primary;
    }
    let mut candidates = lan_addresses();
    candidates.sort_by_key(|address| address_rank(address));
    candidates
        .into_iter()
        .next()
        .or_else(tailscale_address)
        .unwrap_or_else(|| "127.0.0.1".to_string())
}

fn access_url(config: &config::RemoteConfig, port: u16) -> Option<String> {
    let token = config.access_token.as_deref()?;
    Some(format!(
        "{}:{port}/#access={token}",
        base_url(&link_host(config))
    ))
}

fn command_succeeds(program: &str, args: &[&str]) -> bool {
    std::process::Command::new(program)
        .args(args)
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .status()
        .map(|status| status.success())
        .unwrap_or(false)
}

#[cfg(target_os = "linux")]
fn active_firewall() -> Option<&'static str> {
    if command_succeeds("systemctl", &["is-active", "--quiet", "firewalld"]) {
        return Some("firewalld");
    }
    let ufw_enabled = std::fs::read_to_string("/etc/ufw/ufw.conf")
        .map(|body| {
            body.lines()
                .any(|line| line.trim().eq_ignore_ascii_case("ENABLED=yes"))
        })
        .unwrap_or(false);
    if ufw_enabled || command_succeeds("systemctl", &["is-active", "--quiet", "ufw"]) {
        return Some("ufw");
    }
    None
}

#[cfg(not(target_os = "linux"))]
fn active_firewall() -> Option<&'static str> {
    None
}

#[cfg(target_os = "linux")]
fn allow_firewall(port: u16) -> Result<String, String> {
    let tool = active_firewall()
        .ok_or_else(|| "No active ufw or firewalld firewall was detected.".to_string())?;
    let status = match tool {
        "firewalld" => std::process::Command::new("pkexec")
            .args([
                "sh",
                "-c",
                &format!("firewall-cmd --add-port={port}/tcp --permanent; firewall-cmd --reload"),
            ])
            .status(),
        _ => std::process::Command::new("pkexec")
            .args(["ufw", "allow", &format!("{port}/tcp")])
            .status(),
    };
    match status {
        Ok(status) if status.success() => Ok(format!("Allowed TCP {port} through {tool}.")),
        Ok(status) => Err(format!("Firewall change was not applied ({status}).")),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Err(
            "pkexec is not installed. Install polkit, or run the firewall command once manually."
                .to_string(),
        ),
        Err(error) => Err(error.to_string()),
    }
}

#[cfg(target_os = "windows")]
fn allow_firewall(port: u16) -> Result<String, String> {
    let script = format!(
        "Start-Process -Verb RunAs -FilePath netsh -ArgumentList 'advfirewall firewall add rule name="Arc Remote {port}" dir=in action=allow protocol=TCP localport={port}'"
    );
    let status = std::process::Command::new("powershell")
        .args(["-NoProfile", "-Command", &script])
        .status()
        .map_err(|error| error.to_string())?;
    if status.success() {
        Ok(format!("Allowed TCP {port} through Windows Firewall."))
    } else {
        Err("Windows Firewall rule was not added.".to_string())
    }
}

#[cfg(not(any(target_os = "linux", target_os = "windows")))]
fn allow_firewall(_port: u16) -> Result<String, String> {
    Err("Automatic firewall rules are not supported on this platform.".to_string())
}

fn status(ctx: &Arc<Ctx>) -> RemoteStatus {
    let config = lock(&ctx.config).clone();
    let (running, port) = {
        let server = lock(&ctx.server);
        (
            server.is_some(),
            server
                .as_ref()
                .map(|handle| handle.port)
                .unwrap_or(config.port),
        )
    };
    let mut addresses = if running { lan_addresses() } else { Vec::new() };
    if running {
        if let Some(tailscale) = tailscale_address() {
            addresses.push(tailscale);
        }
    }
    let url = if running {
        access_url(&config, port)
    } else {
        None
    };
    let tailscale_ip = tailscale_address();
    let primary_host = link_host(&config);
    let tailscale_url = if running {
        tailscale_ip.and_then(|ip| {
            let token = config.access_token.as_deref()?;
            let candidate = format!("http://{ip}:{port}/#access={token}");
            (Some(&ip) != Some(&primary_host)).then_some(candidate)
        })
    } else {
        None
    };
    RemoteStatus {
        enabled: config.enabled,
        running,
        port,
        allowed_hosts: config.allowed_hosts,
        public_host: config.public_host,
        addresses,
        url,
        tailscale_url,
        firewall: active_firewall().map(str::to_string),
        firewall_allowed: config.firewall_allowed,
        sessions: lock(&ctx.auth).list(),
    }
}

async fn start_server(ctx: &Arc<Ctx>) -> Result<u16, String> {
    {
        let server = lock(&ctx.server);
        if let Some(handle) = server.as_ref() {
            return Ok(handle.port);
        }
    }
    let config = lock(&ctx.config).clone();
    let bind = format!("0.0.0.0:{}", config.port);
    let listener = tokio::net::TcpListener::bind(&bind)
        .await
        .map_err(|error| format!("Could not bind remote server on {bind}: {error}"))?;
    let port = listener
        .local_addr()
        .map_err(|error| error.to_string())?
        .port();
    let (shutdown_tx, shutdown_rx) = tokio::sync::oneshot::channel();
    let router = server::router(ctx.clone());
    tokio::spawn(async move {
        let _ = axum::serve(listener, router)
            .with_graceful_shutdown(async {
                let _ = shutdown_rx.await;
            })
            .await;
    });
    *lock(&ctx.server) = Some(ServerHandle {
        shutdown: Some(shutdown_tx),
        port,
    });
    Ok(port)
}

fn stop_server(ctx: &Arc<Ctx>) {
    if let Some(mut handle) = lock(&ctx.server).take() {
        if let Some(shutdown) = handle.shutdown.take() {
            let _ = shutdown.send(());
        }
    }
}

pub fn bootstrap(ctx: &Ctx) -> serde_json::Value {
    let workspace = ctx
        .app
        .state::<WorkspaceState>()
        .0
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .as_ref()
        .map(|path| path.to_string_lossy().into_owned());
    let projects = manager::agent_project_list(ctx.app.state::<AgentManager>());
    let providers = manager::agent_provider_list(ctx.app.state::<AgentManager>());
    let threads = manager::agent_thread_list(ctx.app.state::<AgentManager>(), None);
    let provider_status = manager::agent_provider_status(ctx.app.state::<AgentManager>());
    json!({
        "workspace": workspace,
        "projects": projects,
        "providers": providers,
        "threads": threads,
        "providerStatus": provider_status,
        "version": env!("CARGO_PKG_VERSION"),
    })
}

#[tauri::command]
pub fn remote_config_get(state: State<'_, RemoteState>) -> config::RemoteConfig {
    lock(&state.ctx.config).clone()
}

#[tauri::command]
pub async fn remote_config_set(
    state: State<'_, RemoteState>,
    enabled: bool,
    port: u16,
    allowed_hosts: Vec<String>,
    public_host: Option<String>,
) -> Result<RemoteStatus, String> {
    let ctx = state.ctx.clone();
    {
        let mut config = lock(&ctx.config);
        if config.port != port {
            config.firewall_allowed = false;
        }
        config.enabled = enabled;
        config.port = port;
        config.allowed_hosts = allowed_hosts;
        config.public_host = public_host;
        config.save(&ctx.data_dir)?;
    }
    stop_server(&ctx);
    if enabled {
        start_server(&ctx).await?;
    }
    Ok(status(&ctx))
}

#[tauri::command]
pub async fn remote_start(state: State<'_, RemoteState>) -> Result<RemoteStatus, String> {
    let ctx = state.ctx.clone();
    {
        let mut config = lock(&ctx.config);
        config.enabled = true;
        config.save(&ctx.data_dir)?;
    }
    start_server(&ctx).await?;
    Ok(status(&ctx))
}

#[tauri::command]
pub fn remote_stop(state: State<'_, RemoteState>) -> Result<RemoteStatus, String> {
    let ctx = state.ctx.clone();
    {
        let mut config = lock(&ctx.config);
        config.enabled = false;
        config.save(&ctx.data_dir)?;
    }
    stop_server(&ctx);
    Ok(status(&ctx))
}

#[tauri::command]
pub fn remote_status(state: State<'_, RemoteState>) -> RemoteStatus {
    status(&state.ctx)
}

#[tauri::command]
pub fn remote_link_reset(state: State<'_, RemoteState>) -> Result<RemoteStatus, String> {
    let ctx = state.ctx.clone();
    {
        let mut config = lock(&ctx.config);
        config.access_token = Some(auth::random_token());
        config.save(&ctx.data_dir)?;
    }
    lock(&ctx.auth).revoke_all();
    Ok(status(&ctx))
}

#[tauri::command]
pub async fn remote_firewall_allow(
    state: State<'_, RemoteState>,
    port: u16,
) -> Result<String, String> {
    let ctx = state.ctx.clone();
    let message = tauri::async_runtime::spawn_blocking(move || allow_firewall(port))
        .await
        .map_err(|error| error.to_string())??;
    {
        let mut config = lock(&ctx.config);
        config.firewall_allowed = true;
        config.save(&ctx.data_dir)?;
    }
    Ok(message)
}

#[tauri::command]
pub fn remote_sessions_list(state: State<'_, RemoteState>) -> Vec<auth::SessionInfo> {
    lock(&state.ctx.auth).list()
}

#[tauri::command]
pub fn remote_session_revoke(state: State<'_, RemoteState>, id: String) -> bool {
    lock(&state.ctx.auth).revoke(&id)
}

#[tauri::command]
pub fn remote_session_revoke_all(state: State<'_, RemoteState>) {
    lock(&state.ctx.auth).revoke_all();
}
