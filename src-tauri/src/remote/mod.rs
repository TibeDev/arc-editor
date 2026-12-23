pub mod auth;
pub mod config;
pub mod events;
pub mod fs;
pub mod rpc;
pub mod server;
pub mod tailscale;
pub mod ws;

use crate::agent::manager;
use crate::agent::AgentManager;
use crate::sync::MutexExt;
use crate::WorkspaceState;
use serde::Serialize;
use serde_json::json;
use std::net::{IpAddr, Ipv4Addr, SocketAddr};
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::{AppHandle, Manager, State};

pub struct Ctx {
    pub app: AppHandle,
    pub data_dir: PathBuf,
    pub config: Mutex<config::RemoteConfig>,
    pub auth: Mutex<auth::AuthStore>,
    pub events: tokio::sync::broadcast::Sender<String>,
    pub server: Mutex<Option<ServerHandle>>,
    pub generation: tokio::sync::watch::Sender<u64>,
    pub tailscale: Mutex<tailscale::TailscaleInfo>,
    peer: std::sync::OnceLock<Arc<crate::peer::PeerRuntime>>,
    lifecycle: tokio::sync::Mutex<()>,
}

pub(crate) struct ServerHandle {
    port: u16,
    tasks: Vec<tauri::async_runtime::JoinHandle<()>>,
}

const TAILSCALE_REFRESH: Duration = Duration::from_secs(5);
const SHUTDOWN_WAIT: Duration = Duration::from_secs(3);

pub struct RemoteState {
    ctx: Arc<Ctx>,
}

impl RemoteState {
    pub(crate) fn peer(&self) -> Arc<crate::peer::PeerRuntime> {
        self.ctx
            .peer
            .get()
            .cloned()
            .expect("peer runtime initialized")
    }
}

impl Ctx {
    pub(crate) fn peer(&self) -> Arc<crate::peer::PeerRuntime> {
        self.peer.get().cloned().expect("peer runtime initialized")
    }
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct RemoteRoute {
    pub kind: String,
    pub url: String,
    pub host: String,
    pub secure: bool,
    pub label: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoteStatus {
    pub enabled: bool,
    pub auto_start: bool,
    pub running: bool,
    pub port: u16,
    pub environment_id: String,
    pub tailscale_enabled: bool,
    pub allowed_hosts: Vec<String>,
    pub public_host: Option<String>,
    pub addresses: Vec<String>,
    pub routes: Vec<RemoteRoute>,
    pub url: Option<String>,
    pub tailscale_url: Option<String>,
    pub tailscale: tailscale::TailscaleInfo,
    pub firewall: Option<String>,
    pub firewall_allowed: bool,
    pub lan_enabled: bool,
    pub access_token_expires_at: Option<u64>,
    pub access_token_ttl_days: u64,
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
        if config.environment_id.as_deref().unwrap_or("").is_empty() {
            config.environment_id = Some(auth::random_token());
            config.save(&data_dir)?;
        }
        if config.access_token_created_at.is_none() {
            config.access_token_created_at = Some(crate::agent::ids::now_millis());
            config.save(&data_dir)?;
        }
        let auth = auth::AuthStore::load(&data_dir);
        let environment_id = config.environment_id.clone().unwrap_or_default();
        let peer = Arc::new(crate::peer::PeerRuntime::new(
            app.clone(),
            data_dir.clone(),
            environment_id,
            crate::peer::computer_name(),
        ));
        let (events, _) = tokio::sync::broadcast::channel(1024);
        let (generation, _) = tokio::sync::watch::channel(0);
        let ctx = Arc::new(Ctx {
            app,
            data_dir,
            config: Mutex::new(config),
            auth: Mutex::new(auth),
            events,
            server: Mutex::new(None),
            generation,
            tailscale: Mutex::new(tailscale::TailscaleInfo::default()),
            peer: std::sync::OnceLock::new(),
            lifecycle: tokio::sync::Mutex::new(()),
        });
        let _ = ctx.peer.set(peer);
        sync_push_sessions(&ctx);
        events::start(&ctx);
        Ok(Self { ctx })
    }

    pub fn start_if_auto(&self) {
        if !self.ctx.config.lock_or_recover().auto_start {
            return;
        }
        let ctx = self.ctx.clone();
        tauri::async_runtime::spawn(async move {
            {
                let mut config = ctx.config.lock_or_recover();
                config.enabled = true;
                let _ = config.save(&ctx.data_dir);
            }
            let _ = start_server(&ctx).await;
        });
    }
}

pub(crate) fn sync_push_sessions(ctx: &Ctx) {
    let live = ctx.auth.lock_or_recover().ids();
    if let Some(push) = ctx.app.try_state::<crate::push::PushState>() {
        push.retain_sessions(&live);
    }
}

pub(crate) fn cached_tailscale(ctx: &Ctx) -> tailscale::TailscaleInfo {
    ctx.tailscale.lock_or_recover().clone()
}

pub(crate) async fn generation_changed(
    mut receiver: tokio::sync::watch::Receiver<u64>,
    generation: u64,
) {
    while *receiver.borrow_and_update() == generation {
        if receiver.changed().await.is_err() {
            return;
        }
    }
}

fn next_generation(ctx: &Ctx) -> u64 {
    ctx.generation.send_modify(|value| *value += 1);
    *ctx.generation.borrow()
}

fn bind_addresses(config: &config::RemoteConfig, info: &tailscale::TailscaleInfo) -> Vec<IpAddr> {
    if config.lan_enabled {
        return vec![IpAddr::V4(Ipv4Addr::UNSPECIFIED)];
    }
    let mut addresses = vec![IpAddr::V4(Ipv4Addr::LOCALHOST)];
    if info.running && config.tailscale_enabled {
        for ip in &info.ips {
            if let Ok(address) = ip.parse::<Ipv4Addr>() {
                let address = IpAddr::V4(address);
                if !addresses.contains(&address) {
                    addresses.push(address);
                }
            }
        }
    }
    addresses
}

fn lan_addresses() -> Vec<String> {
    if_addrs::get_if_addrs()
        .map(|interfaces| {
            interfaces
                .into_iter()
                .filter(|interface| !interface.is_loopback())
                .map(|interface| interface.ip().to_string())
                .filter(|address| {
                    !address.contains(':') && !tailscale::is_tailscale_address(address)
                })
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
        && !tailscale::is_tailscale_address(address)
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

fn base_url(host: &str) -> String {
    let host = host.trim_end_matches('/');
    if host.starts_with("http://") || host.starts_with("https://") {
        host.to_string()
    } else {
        format!("http://{host}")
    }
}

fn host_of(url: &str) -> String {
    let rest = url
        .strip_prefix("http://")
        .or_else(|| url.strip_prefix("https://"))
        .unwrap_or(url);
    let authority = rest.split('/').next().unwrap_or(rest);
    if let Some(bracketed) = authority.strip_prefix('[') {
        return bracketed.split(']').next().unwrap_or(bracketed).to_string();
    }
    authority.split(':').next().unwrap_or(authority).to_string()
}

fn lan_route_host(config: &config::RemoteConfig) -> Option<String> {
    if let Some(public) = config
        .public_host
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
    {
        return Some(public.to_string());
    }
    if let Some(primary) = primary_lan_address() {
        return Some(primary);
    }
    let mut candidates = lan_addresses();
    candidates.sort_by_key(|address| address_rank(address));
    candidates.into_iter().next()
}

fn origin_url(host: &str, port: u16) -> String {
    format!("{}:{port}", base_url(host))
}

fn build_routes(
    config: &config::RemoteConfig,
    port: u16,
    info: &tailscale::TailscaleInfo,
) -> Vec<RemoteRoute> {
    let mut routes = Vec::new();
    if let Some(host) = config.lan_enabled.then(|| lan_route_host(config)).flatten() {
        let url = origin_url(&host, port);
        routes.push(RemoteRoute {
            kind: "lan".to_string(),
            secure: url.starts_with("https://"),
            host: host_of(&url),
            url,
            label: "Home network".to_string(),
        });
    }
    if info.running && config.tailscale_enabled {
        let tailscale = if info.serve_active {
            info.dns_name
                .as_ref()
                .map(|dns| (format!("https://{dns}"), dns.clone(), true))
        } else {
            None
        }
        .or_else(|| {
            info.dns_name
                .as_ref()
                .map(|dns| (format!("http://{dns}:{port}"), dns.clone(), false))
        })
        .or_else(|| {
            info.ips
                .first()
                .map(|ip| (format!("http://{ip}:{port}"), ip.clone(), false))
        });
        if let Some((url, host, secure)) = tailscale {
            if routes
                .iter()
                .all(|route| !route.url.eq_ignore_ascii_case(&url))
            {
                routes.push(RemoteRoute {
                    kind: "tailscale".to_string(),
                    url,
                    host,
                    secure,
                    label: "Tailscale".to_string(),
                });
            }
        }
    }
    routes
}

fn route_link(route: &RemoteRoute, token: &str) -> String {
    format!("{}/#access={token}", route.url.trim_end_matches('/'))
}

#[cfg(target_os = "linux")]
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
        "Start-Process -Verb RunAs -FilePath netsh -ArgumentList 'advfirewall firewall add rule name=\"Arc Remote {port}\" dir=in action=allow protocol=TCP localport={port}'"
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

fn server_port(ctx: &Ctx, config: &config::RemoteConfig) -> (bool, u16) {
    let server = ctx.server.lock_or_recover();
    (
        server.is_some(),
        server
            .as_ref()
            .map(|handle| handle.port)
            .unwrap_or(config.port),
    )
}

fn status(ctx: &Arc<Ctx>) -> RemoteStatus {
    let config = ctx.config.lock_or_recover().clone();
    let (running, port) = server_port(ctx, &config);
    let info = tailscale::info(port);
    let mut addresses = if running && config.lan_enabled {
        lan_addresses()
    } else {
        Vec::new()
    };
    if running {
        addresses.extend(info.ips.iter().cloned());
    }
    let routes = if running {
        build_routes(&config, port, &info)
    } else {
        Vec::new()
    };
    let access_token_expires_at = config.access_token_expires_at();
    let token = config.access_token.as_deref();
    let url = token
        .filter(|_| running)
        .and_then(|token| routes.first().map(|route| route_link(route, token)));
    let tailscale_url = token.filter(|_| running).and_then(|token| {
        routes
            .iter()
            .find(|route| route.kind == "tailscale")
            .map(|route| route_link(route, token))
    });
    RemoteStatus {
        enabled: config.enabled,
        auto_start: config.auto_start,
        running,
        port,
        environment_id: config.environment_id.unwrap_or_default(),
        tailscale_enabled: config.tailscale_enabled,
        allowed_hosts: config.allowed_hosts,
        public_host: config.public_host,
        addresses,
        routes,
        url,
        tailscale_url,
        tailscale: info,
        firewall: active_firewall().map(str::to_string),
        firewall_allowed: config.firewall_allowed,
        lan_enabled: config.lan_enabled,
        access_token_expires_at,
        access_token_ttl_days: config.access_token_ttl_days,
        sessions: ctx.auth.lock_or_recover().list(),
    }
}

async fn start_server(ctx: &Arc<Ctx>) -> Result<u16, String> {
    let _guard = ctx.lifecycle.lock().await;
    start_locked(ctx).await
}

async fn start_locked(ctx: &Arc<Ctx>) -> Result<u16, String> {
    if let Some(handle) = ctx.server.lock_or_recover().as_ref() {
        return Ok(handle.port);
    }
    let config = ctx.config.lock_or_recover().clone();
    let configured_port = config.port;
    let info = tauri::async_runtime::spawn_blocking(move || tailscale::info(configured_port))
        .await
        .unwrap_or_default();
    *ctx.tailscale.lock_or_recover() = info.clone();
    let addresses = bind_addresses(&config, &info);
    let mut listeners = Vec::new();
    let mut port = config.port;
    for (index, address) in addresses.iter().enumerate() {
        let bind = SocketAddr::new(*address, port);
        match tokio::net::TcpListener::bind(bind).await {
            Ok(listener) => {
                if index == 0 {
                    port = listener
                        .local_addr()
                        .map_err(|error| error.to_string())?
                        .port();
                }
                listeners.push(listener);
            }
            Err(error) if index == 0 => {
                return Err(format!("Could not bind remote server on {bind}: {error}"));
            }
            Err(error) => {
                eprintln!("arc: remote server could not listen on {bind}: {error}");
            }
        }
    }
    let generation = next_generation(ctx);
    let routes: Vec<String> = build_routes(&config, port, &info)
        .into_iter()
        .map(|route| route.url)
        .collect();
    let router = server::router(ctx.clone());
    let mut tasks = Vec::new();
    for listener in listeners {
        let router = router.clone();
        let stopped = generation_changed(ctx.generation.subscribe(), generation);
        tasks.push(tauri::async_runtime::spawn(async move {
            let _ = axum::serve(
                listener,
                router.into_make_service_with_connect_info::<SocketAddr>(),
            )
            .with_graceful_shutdown(stopped)
            .await;
        }));
    }
    let refresher = ctx.clone();
    let refresh_port = port;
    let stopped = generation_changed(ctx.generation.subscribe(), generation);
    tasks.push(tauri::async_runtime::spawn(async move {
        tokio::pin!(stopped);
        let mut interval = tokio::time::interval(TAILSCALE_REFRESH);
        interval.tick().await;
        loop {
            tokio::select! {
                _ = &mut stopped => break,
                _ = interval.tick() => {
                    if let Ok(info) = tauri::async_runtime::spawn_blocking(move || tailscale::info(refresh_port)).await {
                        *refresher.tailscale.lock_or_recover() = info;
                    }
                    refresher.auth.lock_or_recover().prune_expired();
                    sync_push_sessions(&refresher);
                }
            }
        }
    }));
    if let Some(peer) = ctx.peer.get() {
        peer.spawn_network(port, routes, config.lan_enabled, config.tailscale_enabled);
    }
    *ctx.server.lock_or_recover() = Some(ServerHandle { port, tasks });
    Ok(port)
}

async fn stop_server(ctx: &Arc<Ctx>) {
    let _guard = ctx.lifecycle.lock().await;
    stop_locked(ctx).await;
}

async fn stop_locked(ctx: &Arc<Ctx>) {
    let Some(handle) = ctx.server.lock_or_recover().take() else {
        return;
    };
    next_generation(ctx);
    if let Some(peer) = ctx.peer.get() {
        peer.stop_network().await;
    }
    let wait = async {
        for task in handle.tasks {
            let _ = task.await;
        }
    };
    let _ = tokio::time::timeout(SHUTDOWN_WAIT, wait).await;
}

async fn restart_if_running(ctx: &Arc<Ctx>) -> Result<(), String> {
    let _guard = ctx.lifecycle.lock().await;
    if ctx.server.lock_or_recover().is_none() {
        return Ok(());
    }
    stop_locked(ctx).await;
    start_locked(ctx).await.map(|_| ())
}

pub fn bootstrap(ctx: &Ctx) -> serde_json::Value {
    let workspace = ctx
        .app
        .state::<WorkspaceState>()
        .0
        .lock_or_recover()
        .as_ref()
        .map(|path| path.to_string_lossy().into_owned());
    let projects = manager::agent_project_list(ctx.app.state::<AgentManager>());
    let providers = manager::agent_provider_list(ctx.app.state::<AgentManager>());
    let threads = manager::agent_thread_list(ctx.app.state::<AgentManager>(), None);
    let provider_status = manager::agent_provider_status(ctx.app.state::<AgentManager>());
    let config = ctx.config.lock_or_recover().clone();
    let (running, port) = server_port(ctx, &config);
    let info = cached_tailscale(ctx);
    let routes = if running {
        build_routes(&config, port, &info)
    } else {
        Vec::new()
    };
    json!({
        "workspace": workspace,
        "projects": projects,
        "providers": providers,
        "threads": threads,
        "providerStatus": provider_status,
        "version": env!("CARGO_PKG_VERSION"),
        "platform": std::env::consts::OS,
        "protocolVersion": 1,
        "environmentId": config.environment_id.unwrap_or_default(),
        "routes": routes,
        "computers": ctx.peer().computers(false),
        "tailscale": info,
        "speechToText": crate::stt::remote::snapshot(&ctx.app),
    })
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
        let mut config = ctx.config.lock_or_recover();
        if config.port != port {
            config.firewall_allowed = false;
        }
        config.enabled = enabled;
        config.port = port;
        config.allowed_hosts = allowed_hosts;
        config.public_host = public_host;
        config.save(&ctx.data_dir)?;
    }
    {
        let _guard = ctx.lifecycle.lock().await;
        stop_locked(&ctx).await;
        if enabled {
            start_locked(&ctx).await?;
        }
    }
    Ok(status(&ctx))
}

#[tauri::command]
pub async fn remote_start(state: State<'_, RemoteState>) -> Result<RemoteStatus, String> {
    let ctx = state.ctx.clone();
    {
        let mut config = ctx.config.lock_or_recover();
        config.enabled = true;
        config.save(&ctx.data_dir)?;
    }
    start_server(&ctx).await?;
    Ok(status(&ctx))
}

#[tauri::command]
pub async fn remote_stop(state: State<'_, RemoteState>) -> Result<RemoteStatus, String> {
    let ctx = state.ctx.clone();
    {
        let mut config = ctx.config.lock_or_recover();
        config.enabled = false;
        config.save(&ctx.data_dir)?;
    }
    stop_server(&ctx).await;
    Ok(status(&ctx))
}

#[tauri::command]
pub async fn remote_lan_set(
    state: State<'_, RemoteState>,
    enabled: bool,
) -> Result<RemoteStatus, String> {
    let ctx = state.ctx.clone();
    {
        let mut config = ctx.config.lock_or_recover();
        config.lan_enabled = enabled;
        if enabled {
            config.enabled = true;
        }
        config.save(&ctx.data_dir)?;
    }
    if enabled {
        let _guard = ctx.lifecycle.lock().await;
        stop_locked(&ctx).await;
        start_locked(&ctx).await?;
    } else {
        restart_if_running(&ctx).await?;
    }
    Ok(status(&ctx))
}

#[tauri::command]
pub async fn remote_auto_start_set(
    state: State<'_, RemoteState>,
    enabled: bool,
) -> Result<RemoteStatus, String> {
    let ctx = state.ctx.clone();
    {
        let mut config = ctx.config.lock_or_recover();
        config.auto_start = enabled;
        if enabled {
            config.enabled = true;
        }
        config.save(&ctx.data_dir)?;
    }
    if enabled {
        let _guard = ctx.lifecycle.lock().await;
        start_locked(&ctx).await?;
    }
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
        let mut config = ctx.config.lock_or_recover();
        config.access_token = Some(auth::random_token());
        config.access_token_created_at = Some(crate::agent::ids::now_millis());
        config.save(&ctx.data_dir)?;
    }
    ctx.auth.lock_or_recover().revoke_all();
    if let Some(push) = ctx.app.try_state::<crate::push::PushState>() {
        push.clear_web()?;
    }
    Ok(status(&ctx))
}

#[tauri::command]
pub fn remote_tailscale_enable_https(
    state: State<'_, RemoteState>,
) -> Result<RemoteStatus, String> {
    let ctx = state.ctx.clone();
    let config = ctx.config.lock_or_recover().clone();
    let (running, port) = server_port(&ctx, &config);
    if !running {
        return Err("Start the remote server first.".to_string());
    }
    tailscale::enable_serve(port)?;
    Ok(status(&ctx))
}

#[tauri::command]
pub fn remote_tailscale_disable_https(
    state: State<'_, RemoteState>,
) -> Result<RemoteStatus, String> {
    let ctx = state.ctx.clone();
    tailscale::disable_serve()?;
    Ok(status(&ctx))
}

#[tauri::command]
pub async fn remote_tailscale_set(
    state: State<'_, RemoteState>,
    enabled: bool,
) -> Result<RemoteStatus, String> {
    let ctx = state.ctx.clone();
    {
        let mut config = ctx.config.lock_or_recover();
        config.tailscale_enabled = enabled;
        if enabled {
            config.enabled = true;
        }
        config.save(&ctx.data_dir)?;
    }
    if enabled {
        let _guard = ctx.lifecycle.lock().await;
        stop_locked(&ctx).await;
        start_locked(&ctx).await?;
    } else {
        restart_if_running(&ctx).await?;
    }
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
        let mut config = ctx.config.lock_or_recover();
        config.firewall_allowed = true;
        config.save(&ctx.data_dir)?;
    }
    Ok(message)
}

#[tauri::command]
pub fn remote_session_revoke(state: State<'_, RemoteState>, id: String) -> bool {
    let revoked = state.ctx.auth.lock_or_recover().revoke(&id);
    sync_push_sessions(&state.ctx);
    revoked
}

#[tauri::command]
pub fn remote_session_revoke_all(state: State<'_, RemoteState>) {
    state.ctx.auth.lock_or_recover().revoke_all();
    sync_push_sessions(&state.ctx);
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ts_config() -> config::RemoteConfig {
        config::RemoteConfig {
            tailscale_enabled: true,
            lan_enabled: true,
            ..config::RemoteConfig::default()
        }
    }

    fn info(serve_active: bool) -> tailscale::TailscaleInfo {
        tailscale::TailscaleInfo {
            running: true,
            dns_name: Some("arc-box.tailnet.ts.net".to_string()),
            ips: vec!["100.64.1.2".to_string()],
            serve_active,
            ..tailscale::TailscaleInfo::default()
        }
    }

    #[test]
    fn prefer_https_magic_dns_when_serve_active() {
        let routes = build_routes(&ts_config(), 4780, &info(true));
        let tailscale = routes
            .iter()
            .find(|route| route.kind == "tailscale")
            .expect("tailscale route");
        assert_eq!(tailscale.url, "https://arc-box.tailnet.ts.net");
        assert!(tailscale.secure);
        assert_eq!(tailscale.host, "arc-box.tailnet.ts.net");
    }

    #[test]
    fn use_http_magic_dns_without_serve() {
        let routes = build_routes(&ts_config(), 4780, &info(false));
        let tailscale = routes
            .iter()
            .find(|route| route.kind == "tailscale")
            .expect("tailscale route");
        assert_eq!(tailscale.url, "http://arc-box.tailnet.ts.net:4780");
        assert!(!tailscale.secure);
    }

    #[test]
    fn lan_comes_before_tailscale() {
        let routes = build_routes(&ts_config(), 4780, &info(false));
        if routes.iter().any(|route| route.kind == "lan") {
            assert_eq!(routes[0].kind, "lan");
        }
        assert!(routes
            .iter()
            .all(|route| route.url != "http://127.0.0.1:4780"));
    }

    #[test]
    fn omits_lan_route_unless_enabled() {
        let config = config::RemoteConfig {
            tailscale_enabled: true,
            public_host: Some("192.168.1.20".to_string()),
            ..config::RemoteConfig::default()
        };
        let routes = build_routes(&config, 4780, &info(false));
        assert!(routes.iter().all(|route| route.kind != "lan"));
        let lan = config::RemoteConfig {
            lan_enabled: true,
            ..config
        };
        let routes = build_routes(&lan, 4780, &info(false));
        assert_eq!(routes[0].kind, "lan");
    }

    #[test]
    fn binds_loopback_and_tailscale_unless_lan_enabled() {
        let addresses = bind_addresses(&ts_config(), &info(false));
        assert_eq!(addresses, vec![IpAddr::V4(Ipv4Addr::UNSPECIFIED)]);
        let config = config::RemoteConfig {
            tailscale_enabled: true,
            ..config::RemoteConfig::default()
        };
        let mut tailnet = info(false);
        tailnet.ips.push("fd7a:115c:a1e0::1".to_string());
        assert_eq!(
            bind_addresses(&config, &tailnet),
            vec![
                IpAddr::V4(Ipv4Addr::LOCALHOST),
                "100.64.1.2".parse::<IpAddr>().unwrap()
            ]
        );
        assert_eq!(
            bind_addresses(&config::RemoteConfig::default(), &tailnet),
            vec![IpAddr::V4(Ipv4Addr::LOCALHOST)]
        );
    }

    #[tokio::test]
    async fn generation_change_wakes_waiters() {
        let (sender, _) = tokio::sync::watch::channel(1u64);
        let waiter = tokio::spawn(generation_changed(sender.subscribe(), 1));
        sender.send_modify(|value| *value += 1);
        tokio::time::timeout(Duration::from_secs(1), waiter)
            .await
            .expect("waiter finished")
            .unwrap();
        let (sender, _) = tokio::sync::watch::channel(5u64);
        tokio::time::timeout(
            Duration::from_millis(50),
            generation_changed(sender.subscribe(), 4),
        )
        .await
        .expect("already changed");
    }

    #[test]
    fn hides_tailscale_when_disabled() {
        let routes = build_routes(&config::RemoteConfig::default(), 4780, &info(true));
        assert!(routes.iter().all(|route| route.kind != "tailscale"));
    }
}
