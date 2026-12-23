use crate::peer::graph::{PeerGraph, SourceCatalog};
use crate::peer::ids;
use crate::peer::protocol::*;
use crate::peer::store::{
    new_token, token_hash, PeerAuthError, PeerRecord, PeerStore, PendingIncoming, PendingOutgoing,
    PendingStore, PEER_PROTOCOL_VERSION,
};
use crate::sync::MutexExt;
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};
use tokio::sync::{mpsc, oneshot, watch};
use tokio::task::JoinHandle;

pub const EVENT_DISCOVERY_CHANGED: &str = "peer_discovery_changed";
pub const EVENT_PAIR_REQUESTED: &str = "pair_requested";
pub const EVENT_PEER_CHANGED: &str = "peer_changed";
pub const EVENT_SOURCES_CHANGED: &str = "agent://computers-changed";

const LINK_HEARTBEAT: Duration = Duration::from_secs(15);
const LINK_TIMEOUT: Duration = Duration::from_secs(45);
const RPC_TIMEOUT: Duration = Duration::from_secs(120);
const LAN_BEACON_INTERVAL: Duration = Duration::from_secs(2);
const LAN_EXPIRY_MS: u64 = 8_000;
const TAILSCALE_EXPIRY_MS: u64 = 45_000;
const TAILSCALE_PROBE_INTERVAL: Duration = Duration::from_secs(10);
const TAILSCALE_CACHE_TTL: Duration = Duration::from_secs(15);
const RETRY_INTERVAL: Duration = Duration::from_secs(3);

#[derive(Clone)]
struct NetConfig {
    port: u16,
    routes: Vec<String>,
    lan_enabled: bool,
    tailscale_enabled: bool,
}

struct LinkEntry {
    conn_id: String,
    tx: mpsc::UnboundedSender<Value>,
}

#[derive(Clone)]
struct DiscoveryEntry {
    candidate: DiscoveryCandidate,
    source_kind: String,
}

struct PendingCall {
    tx: oneshot::Sender<Result<Value, String>>,
}

pub struct PeerRuntime {
    app: AppHandle,
    pub local_env: String,
    pub local_name: String,
    boot_nonce: String,
    store: Mutex<PeerStore>,
    pending: Mutex<PendingStore>,
    graph: Mutex<PeerGraph>,
    local_catalog: Mutex<Option<SourceCatalog>>,
    links: Mutex<HashMap<String, LinkEntry>>,
    connected: Mutex<HashSet<String>>,
    pending_rpc: Mutex<HashMap<String, PendingCall>>,
    net: Mutex<Option<NetConfig>>,
    net_generation: watch::Sender<u64>,
    event_seq: AtomicU64,
    catalog_seq: AtomicU64,
    tasks: Mutex<Vec<JoinHandle<()>>>,
    retry_tasks: Mutex<HashSet<String>>,
    discovery: Mutex<HashMap<String, DiscoveryEntry>>,
    tailscale_cache: Mutex<HashMap<String, (Instant, Option<PeerIdentity>)>>,
}

pub fn computer_name() -> String {
    for key in ["ARC_COMPUTER_NAME", "COMPUTERNAME", "HOSTNAME"] {
        if let Ok(value) = std::env::var(key) {
            let trimmed = value.trim();
            if !trimmed.is_empty() {
                return trimmed.chars().take(80).collect();
            }
        }
    }
    for path in ["/etc/hostname", "/proc/sys/kernel/hostname"] {
        if let Ok(body) = std::fs::read_to_string(path) {
            let trimmed = body.trim();
            if !trimmed.is_empty() {
                return trimmed.chars().take(80).collect();
            }
        }
    }
    "Arc Computer".to_string()
}

fn now_millis() -> u64 {
    crate::agent::ids::now_millis()
}

async fn http_json(
    method: &str,
    url: &str,
    token: Option<&str>,
    body: Option<Value>,
    timeout: Duration,
) -> Result<(u16, String), String> {
    let method = method.to_string();
    let url = url.to_string();
    let token = token.map(str::to_string);
    tauri::async_runtime::spawn_blocking(move || {
        let agent = ureq::AgentBuilder::new().timeout(timeout).build();
        let mut request = if method == "GET" {
            agent.get(&url)
        } else {
            agent.post(&url)
        };
        if let Some(token) = token.as_deref() {
            request = request.set("Authorization", &format!("Bearer {token}"));
        }
        let result = match body {
            Some(body) => request
                .set("Content-Type", "application/json")
                .send_string(&body.to_string()),
            None => request.call(),
        };
        match result {
            Ok(response) => {
                let status = response.status();
                let body = response.into_string().unwrap_or_default();
                Ok((status, body))
            }
            Err(ureq::Error::Status(status, response)) => {
                let body = response.into_string().unwrap_or_default();
                Ok((status, body))
            }
            Err(error) => Err(error.to_string()),
        }
    })
    .await
    .map_err(|error| error.to_string())?
}

async fn post_ok(url: &str, token: Option<&str>, body: Value) -> Result<Value, String> {
    let timeout = Duration::from_secs(6);
    let (status, text) = http_json("POST", url, token, Some(body), timeout).await?;
    if (200..300).contains(&status) {
        Ok(serde_json::from_str(&text).unwrap_or_else(|_| json!({ "ok": true })))
    } else {
        Err(format!("HTTP {status}: {}", text.trim()))
    }
}

fn parse_beacon(
    buffer: &[u8],
    local_env: &str,
    from: std::net::SocketAddr,
    now: u64,
) -> Option<DiscoveryCandidate> {
    if buffer.len() > 2048 {
        return None;
    }
    let beacon: DiscoveryBeacon = serde_json::from_slice(buffer).ok()?;
    if beacon.arc_peer != 1
        || beacon.protocol_version != PEER_PROTOCOL_VERSION
        || beacon.environment_id == local_env
        || beacon.port == 0
    {
        return None;
    }
    let address = from.ip().to_string();
    Some(DiscoveryCandidate {
        environment_id: beacon.environment_id,
        name: beacon.name.chars().take(80).collect(),
        address: address.clone(),
        port: beacon.port,
        url: format!("http://{address}:{}", beacon.port),
        source: "lan".to_string(),
        last_seen_at: now,
    })
}

fn merge_discovery_candidate(
    existing: Option<&DiscoveryEntry>,
    candidate: DiscoveryCandidate,
) -> (DiscoveryEntry, bool) {
    let source_kind = candidate.source.clone();
    let Some(existing) = existing else {
        let entry = DiscoveryEntry {
            candidate,
            source_kind,
        };
        return (entry, true);
    };
    if existing.source_kind == "tailscale" && source_kind == "lan" {
        return (existing.clone(), false);
    }
    let changed = existing.candidate.name != candidate.name
        || existing.candidate.url != candidate.url
        || existing.candidate.address != candidate.address
        || existing.candidate.port != candidate.port
        || existing.candidate.source != candidate.source;
    (
        DiscoveryEntry {
            candidate,
            source_kind,
        },
        changed,
    )
}

impl PeerRuntime {
    pub fn new(app: AppHandle, data_dir: PathBuf, local_env: String, local_name: String) -> Self {
        let store = PeerStore::load(&data_dir);
        let (net_generation, _) = watch::channel(0u64);
        Self {
            app,
            local_env: local_env.clone(),
            local_name: local_name.clone(),
            boot_nonce: new_token(),
            store: Mutex::new(store),
            pending: Mutex::new(PendingStore::new()),
            graph: Mutex::new(PeerGraph::new(local_env, local_name)),
            local_catalog: Mutex::new(None),
            links: Mutex::new(HashMap::new()),
            connected: Mutex::new(HashSet::new()),
            pending_rpc: Mutex::new(HashMap::new()),
            net: Mutex::new(None),
            net_generation,
            event_seq: AtomicU64::new(0),
            catalog_seq: AtomicU64::new(0),
            tasks: Mutex::new(Vec::new()),
            retry_tasks: Mutex::new(HashSet::new()),
            discovery: Mutex::new(HashMap::new()),
            tailscale_cache: Mutex::new(HashMap::new()),
        }
    }

    pub fn local_name(&self) -> &str {
        &self.local_name
    }

    fn current_net(&self) -> Option<NetConfig> {
        self.net.lock_or_recover().clone()
    }

    fn next_net_generation(&self) -> u64 {
        let next = *self.net_generation.borrow() + 1;
        let _ = self.net_generation.send(next);
        next
    }

    fn track(&self, handle: JoinHandle<()>) {
        let mut tasks = self.tasks.lock_or_recover();
        tasks.retain(|task| !task.is_finished());
        tasks.push(handle);
    }

    pub fn spawn_network(
        self: &Arc<Self>,
        port: u16,
        routes: Vec<String>,
        lan_enabled: bool,
        tailscale_enabled: bool,
    ) {
        self.next_net_generation();
        let generation = *self.net_generation.borrow();
        let old: Vec<JoinHandle<()>> = self.tasks.lock_or_recover().drain(..).collect();
        for task in old {
            task.abort();
        }
        self.links.lock_or_recover().clear();
        self.connected.lock_or_recover().clear();
        self.pending_rpc.lock_or_recover().clear();
        self.discovery.lock_or_recover().clear();
        let net = NetConfig {
            port,
            routes,
            lan_enabled,
            tailscale_enabled,
        };
        *self.net.lock_or_recover() = Some(net.clone());
        self.graph.lock_or_recover().clear_network();
        self.refresh_local_catalog();
        let runtime = self.clone();
        self.track(tokio::spawn(async move {
            runtime.maintenance_loop(generation).await;
        }));
        if net.lan_enabled || net.tailscale_enabled {
            let runtime = self.clone();
            self.track(tokio::spawn(async move {
                runtime.discovery_loop(generation, net.port).await;
            }));
        }
        let peers = self.store.lock_or_recover().list();
        for peer in peers {
            self.spawn_connect_loop(peer.environment_id, generation);
        }
        self.emit_overview_changed();
        self.notify_sources_changed();
    }

    pub async fn stop_network(&self) {
        *self.net.lock_or_recover() = None;
        self.next_net_generation();
        let handles: Vec<JoinHandle<()>> = self.tasks.lock_or_recover().drain(..).collect();
        for handle in handles {
            handle.abort();
            let _ = handle.await;
        }
        self.links.lock_or_recover().clear();
        self.connected.lock_or_recover().clear();
        self.pending_rpc.lock_or_recover().clear();
        self.retry_tasks.lock_or_recover().clear();
        *self.local_catalog.lock_or_recover() = None;
        self.discovery.lock_or_recover().clear();
        self.graph.lock_or_recover().clear_network();
        self.emit_discovery_changed();
        self.emit_pair_requested();
        self.emit_overview_changed();
        self.notify_sources_changed();
    }

    pub fn local_requester(&self) -> PeerRequester {
        let net = self.current_net();
        PeerRequester {
            environment_id: self.local_env.clone(),
            name: self.local_name.clone(),
            port: net.as_ref().map(|net| net.port).unwrap_or(0),
            routes: net.map(|net| net.routes).unwrap_or_default(),
        }
    }

    pub fn identity(&self) -> PeerIdentity {
        let net = self.current_net();
        PeerIdentity {
            protocol_version: PEER_PROTOCOL_VERSION,
            environment_id: self.local_env.clone(),
            computer_name: self.local_name.clone(),
            port: net.map(|net| net.port).unwrap_or(0),
        }
    }

    pub fn auth_peer_token(&self, token: &str) -> Result<PeerRecord, PeerAuthError> {
        self.store.lock_or_recover().auth_result(token)
    }

    fn emit_overview_changed(&self) {
        let overview = self.overview();
        let _ = self.app.emit(EVENT_PEER_CHANGED, overview);
    }

    fn emit_discovery_changed(&self) {
        let candidates = self.discovery_candidates();
        let _ = self.app.emit(EVENT_DISCOVERY_CHANGED, candidates);
    }

    fn emit_pair_requested(&self) {
        let pending = self.pending_incoming_views();
        let _ = self.app.emit(EVENT_PAIR_REQUESTED, pending);
    }

    fn notify_sources_changed(&self) {
        let computers = self.computers(false);
        let _ = self
            .app
            .emit(EVENT_SOURCES_CHANGED, json!({ "computers": computers }));
    }

    pub fn computers(&self, include_hidden: bool) -> Vec<ComputerInfo> {
        let mut list = vec![ComputerInfo {
            id: self.local_env.clone(),
            name: self.local_name.clone(),
            direct: false,
            hidden: false,
            local: true,
        }];
        let hidden = self.store.lock_or_recover().hidden();
        let records = self.store.lock_or_recover().list();
        let direct: HashSet<String> = records
            .iter()
            .map(|peer| peer.environment_id.clone())
            .collect();
        let names: HashMap<String, String> = records
            .into_iter()
            .map(|peer| (peer.environment_id, peer.name))
            .collect();
        for route in self.graph.lock_or_recover().routes() {
            let is_hidden = hidden.contains(&route.source_id);
            if is_hidden && !include_hidden {
                continue;
            }
            let name = if route.name.trim().is_empty() {
                names
                    .get(&route.source_id)
                    .filter(|name| !name.trim().is_empty())
                    .cloned()
                    .unwrap_or_else(|| "Arc computer".to_string())
            } else {
                route.name.clone()
            };
            list.push(ComputerInfo {
                id: route.source_id.clone(),
                name,
                direct: direct.contains(&route.source_id),
                hidden: is_hidden,
                local: false,
            });
        }
        list
    }

    pub fn source_name(&self, environment_id: &str) -> String {
        if environment_id == self.local_env {
            return self.local_name.clone();
        }
        if let Some(peer) = self.store.lock_or_recover().get(environment_id) {
            return peer.name;
        }
        self.graph
            .lock_or_recover()
            .route(environment_id)
            .map(|route| {
                if route.name.trim().is_empty() {
                    environment_id.to_string()
                } else {
                    route.name
                }
            })
            .unwrap_or_else(|| environment_id.to_string())
    }

    pub fn visible_catalogs(&self, include_hidden: bool) -> Vec<SourceCatalog> {
        let hidden = self.store.lock_or_recover().hidden();
        self.graph
            .lock_or_recover()
            .catalogs()
            .into_iter()
            .filter(|catalog| include_hidden || !hidden.contains(&catalog.source_id))
            .collect()
    }

    pub fn overview(&self) -> PeerOverview {
        let direct_records = self.store.lock_or_recover().list();
        let connected = self.connected.lock_or_recover().clone();
        let direct_ids: HashSet<String> = direct_records
            .iter()
            .map(|peer| peer.environment_id.clone())
            .collect();
        let direct: Vec<PeerDirectView> = direct_records
            .into_iter()
            .map(|peer| PeerDirectView {
                environment_id: peer.environment_id.clone(),
                name: peer.name,
                routes: peer.routes,
                port: peer.port,
                connected: connected.contains(&peer.environment_id),
                last_seen_at: peer.last_seen_at,
            })
            .collect();
        let hidden = self.store.lock_or_recover().hidden();
        let indirect: Vec<PeerIndirectView> = self
            .graph
            .lock_or_recover()
            .routes()
            .into_iter()
            .filter(|route| !direct_ids.contains(&route.source_id))
            .map(|route| PeerIndirectView {
                hidden: hidden.contains(&route.source_id),
                environment_id: route.source_id,
                name: if route.name.trim().is_empty() {
                    "Arc computer".to_string()
                } else {
                    route.name
                },
                hops: route.path.len().saturating_sub(1),
            })
            .collect();
        PeerOverview {
            local_environment_id: self.local_env.clone(),
            local_name: self.local_name.clone(),
            direct,
            indirect,
            candidates: self.discovery_candidates(),
            pending: self.pending_incoming_views(),
        }
    }

    fn discovery_candidates(&self) -> Vec<DiscoveryCandidate> {
        let direct: HashSet<String> = self
            .store
            .lock_or_recover()
            .list()
            .into_iter()
            .map(|peer| peer.environment_id)
            .collect();
        let mut list: Vec<DiscoveryCandidate> = self
            .discovery
            .lock_or_recover()
            .values()
            .map(|entry| entry.candidate.clone())
            .filter(|candidate| !direct.contains(&candidate.environment_id))
            .collect();
        list.sort_by(|a, b| a.name.cmp(&b.name).then(a.address.cmp(&b.address)));
        list
    }

    fn pending_incoming_views(&self) -> Vec<PeerPendingView> {
        let now = now_millis();
        let mut pending = self.pending.lock_or_recover();
        pending.prune(now);
        pending
            .incoming()
            .into_iter()
            .map(|entry| PeerPendingView {
                environment_id: entry.environment_id,
                name: entry.name,
                address: entry.address,
                port: entry.port,
                routes: entry.routes,
                created_at: entry.created_at,
            })
            .collect()
    }

    pub fn receive_request(&self, body: PeerRequestBody, address: String) -> Result<(), String> {
        if body.requester.environment_id == self.local_env || body.token.is_empty() {
            return Err("Invalid pairing request.".to_string());
        }
        if body.requester.environment_id.len() > 128 || body.token.len() > 512 {
            return Err("Invalid pairing request.".to_string());
        }
        let environment_id = body.requester.environment_id.clone();
        if self.store.lock_or_recover().get(&environment_id).is_some() {
            return Ok(());
        }
        {
            let mut pending = self.pending.lock_or_recover();
            if pending.outgoing_for(&environment_id).is_some() {
                if self.local_env < environment_id {
                    return Ok(());
                }
                pending.remove_outgoing(&environment_id);
            }
        }
        let mut routes = body.requester.routes;
        if routes.is_empty() && body.requester.port != 0 {
            routes.push(format!("http://{address}:{}", body.requester.port));
        }
        let entry = PendingIncoming {
            environment_id: body.requester.environment_id,
            name: body.requester.name.chars().take(80).collect(),
            port: body.requester.port,
            routes,
            address,
            token_from_requester: body.token,
            created_at: now_millis(),
            approved_token: None,
        };
        if !self.pending.lock_or_recover().add_incoming(entry) {
            return Err("Too many pending pairing requests.".to_string());
        }
        self.emit_pair_requested();
        Ok(())
    }

    pub fn receive_complete(self: &Arc<Self>, body: PeerCompleteBody) -> Result<(), String> {
        let mut pending = self.pending.lock_or_recover();
        let Some(outgoing) = pending.outgoing_for(&body.requester.environment_id) else {
            return Err("No matching pairing request is pending.".to_string());
        };
        if !crate::remote::auth::constant_time_eq(&outgoing.inbound_token, &body.request_token) {
            return Err("The pairing response did not match the request.".to_string());
        }
        if body.token.is_empty() {
            return Err("The pairing response is missing a peer token.".to_string());
        }
        pending.remove_outgoing(&body.requester.environment_id);
        drop(pending);
        let mut routes = reachable_urls(&body.requester.routes, "", 0);
        let outgoing_base = outgoing.url.trim_end_matches('/').trim().to_string();
        if !outgoing_base.is_empty()
            && !routes
                .iter()
                .any(|route| route.eq_ignore_ascii_case(&outgoing_base))
        {
            routes.push(outgoing_base);
        }
        if self
            .store
            .lock_or_recover()
            .get(&body.requester.environment_id)
            .is_some()
        {
            let _ = self
                .store
                .lock_or_recover()
                .remove(&body.requester.environment_id);
        }
        let record = PeerRecord {
            environment_id: body.requester.environment_id.clone(),
            name: body.requester.name.chars().take(80).collect(),
            routes,
            port: body.requester.port,
            inbound_token_hash: token_hash(&body.token),
            outbound_token: outgoing.inbound_token,
            added_at: now_millis(),
            last_seen_at: now_millis(),
        };
        self.store.lock_or_recover().upsert(record)?;
        let generation = *self.net_generation.borrow();
        if self.current_net().is_some() {
            self.spawn_connect_loop(body.requester.environment_id, generation);
        }
        self.emit_overview_changed();
        Ok(())
    }

    pub async fn request_candidate(self: &Arc<Self>, environment_id: &str) -> Result<(), String> {
        if self.current_net().is_none() {
            return Err("Turn on Remote Development first.".to_string());
        }
        if self.store.lock_or_recover().get(environment_id).is_some() {
            return Err("This computer is already connected.".to_string());
        }
        if self
            .pending
            .lock_or_recover()
            .incoming_for(environment_id)
            .is_some()
        {
            return Err(
                "This computer already sent you a connection request. Allow that request instead."
                    .to_string(),
            );
        }
        let candidate = self
            .discovery
            .lock_or_recover()
            .get(environment_id)
            .map(|entry| entry.candidate.clone())
            .ok_or_else(|| "This computer is no longer nearby. Refresh the list.".to_string())?;
        let token = new_token();
        let requester = self.local_requester();
        self.pending
            .lock_or_recover()
            .add_outgoing(PendingOutgoing {
                environment_id: environment_id.to_string(),
                name: candidate.name.clone(),
                url: candidate.url.clone(),
                routes: vec![candidate.url.clone()],
                port: candidate.port,
                inbound_token: token.clone(),
                created_at: now_millis(),
            });
        let url = format!("{}/api/peer/request", candidate.url.trim_end_matches('/'));
        let body = serde_json::to_value(PeerRequestBody { requester, token })
            .map_err(|error| error.to_string())?;
        if let Err(error) = post_ok(&url, None, body).await {
            self.pending
                .lock_or_recover()
                .remove_outgoing(environment_id);
            return Err(format!("Could not send the pairing request: {error}"));
        }
        Ok(())
    }

    pub async fn approve_request(self: &Arc<Self>, environment_id: &str) -> Result<(), String> {
        let pending = self
            .pending
            .lock_or_recover()
            .incoming_for(environment_id)
            .ok_or_else(|| "This pairing request expired.".to_string())?;
        let own_token = match pending.approved_token.clone() {
            Some(token) => token,
            None => {
                let token = new_token();
                let mut store = self.pending.lock_or_recover();
                if store
                    .set_incoming_approved(environment_id, Some(token.clone()))
                    .is_none()
                {
                    return Err("This pairing request expired.".to_string());
                }
                token
            }
        };
        let result = self.send_complete(&pending, &own_token).await;
        match result {
            Ok(()) => {
                self.finish_approved(&pending, &own_token)?;
                Ok(())
            }
            Err(error) => {
                self.schedule_approval_retry(environment_id.to_string());
                Err(format!(
                    "Could not reach {} to complete pairing: {error}. Arc will keep retrying until the request expires.",
                    pending.name
                ))
            }
        }
    }

    async fn send_complete(
        &self,
        pending: &PendingIncoming,
        own_token: &str,
    ) -> Result<(), String> {
        let urls = reachable_urls(&pending.routes, &pending.address, pending.port);
        if urls.is_empty() {
            return Err("The requesting computer has no reachable route.".to_string());
        }
        let requester = self.local_requester();
        let body = serde_json::to_value(PeerCompleteBody {
            requester,
            token: own_token.to_string(),
            request_token: pending.token_from_requester.clone(),
        })
        .map_err(|error| error.to_string())?;
        let mut errors = Vec::new();
        for url in urls {
            let endpoint = format!("{}/api/peer/complete", url.trim_end_matches('/'));
            match post_ok(&endpoint, None, body.clone()).await {
                Ok(_) => return Ok(()),
                Err(error) => errors.push(format!("{url}: {error}")),
            }
        }
        Err(format!(
            "No route accepted the pairing response ({})",
            errors.join("; ")
        ))
    }

    fn finish_approved(
        self: &Arc<Self>,
        pending: &PendingIncoming,
        own_token: &str,
    ) -> Result<(), String> {
        let routes = reachable_urls(&pending.routes, &pending.address, pending.port);
        let record = approved_record(pending, own_token, routes);
        self.store.lock_or_recover().upsert(record)?;
        self.pending
            .lock_or_recover()
            .remove_incoming(&pending.environment_id);
        self.retry_tasks
            .lock_or_recover()
            .remove(&pending.environment_id);
        let generation = *self.net_generation.borrow();
        if self.current_net().is_some() {
            self.spawn_connect_loop(pending.environment_id.clone(), generation);
        }
        self.emit_pair_requested();
        self.emit_overview_changed();
        Ok(())
    }

    fn schedule_approval_retry(self: &Arc<Self>, environment_id: String) {
        if !self
            .retry_tasks
            .lock_or_recover()
            .insert(environment_id.clone())
        {
            return;
        }
        let runtime = self.clone();
        let generation = *self.net_generation.borrow();
        self.track(tokio::spawn(async move {
            let mut watch = runtime.net_generation.subscribe();
            loop {
                tokio::time::sleep(RETRY_INTERVAL).await;
                if *watch.borrow_and_update() != generation {
                    break;
                }
                let Some(pending) = runtime
                    .pending
                    .lock_or_recover()
                    .incoming_for(&environment_id)
                else {
                    break;
                };
                let Some(token) = pending.approved_token.clone() else {
                    break;
                };
                if runtime.send_complete(&pending, &token).await.is_ok() {
                    let _ = runtime.finish_approved(&pending, &token);
                    break;
                }
            }
            runtime
                .retry_tasks
                .lock_or_recover()
                .remove(&environment_id);
        }));
    }

    pub fn reject_request(&self, environment_id: &str) {
        self.pending
            .lock_or_recover()
            .remove_incoming(environment_id);
        self.emit_pair_requested();
        self.emit_overview_changed();
    }

    pub async fn join_link(self: &Arc<Self>, link: &str) -> Result<(), String> {
        let (base, access_token) = parse_link(link)?;
        if self.current_net().is_none() {
            return Err("Turn on Remote Development before connecting Arc computers.".to_string());
        }
        let token = new_token();
        let requester = self.local_requester();
        let body = serde_json::to_value(PeerJoinBody {
            requester,
            token: token.clone(),
            access_token,
        })
        .map_err(|error| error.to_string())?;
        let url = format!("{}/api/peer/join", base.trim_end_matches('/'));
        let (status, text) =
            http_json("POST", &url, None, Some(body), Duration::from_secs(6)).await?;
        if !(200..300).contains(&status) {
            return Err(format!("Could not connect: HTTP {status}: {}", text.trim()));
        }
        let response: PeerJoinResponse = serde_json::from_str(&text)
            .map_err(|_| "The other computer returned an invalid pairing response.".to_string())?;
        if response.identity.environment_id == self.local_env || response.token.is_empty() {
            return Err("The other computer returned an invalid pairing response.".to_string());
        }
        let mut routes = response.identity.routes;
        if routes.is_empty() {
            routes.push(base);
        }
        let record = PeerRecord {
            environment_id: response.identity.environment_id.clone(),
            name: response.identity.name.chars().take(80).collect(),
            routes,
            port: response.identity.port,
            inbound_token_hash: token_hash(&token),
            outbound_token: response.token,
            added_at: now_millis(),
            last_seen_at: now_millis(),
        };
        if self
            .store
            .lock_or_recover()
            .get(&record.environment_id)
            .is_some()
        {
            let _ = self.store.lock_or_recover().remove(&record.environment_id);
        }
        self.store.lock_or_recover().upsert(record)?;
        let generation = *self.net_generation.borrow();
        self.spawn_connect_loop(response.identity.environment_id, generation);
        self.emit_overview_changed();
        Ok(())
    }

    pub fn receive_join(
        self: &Arc<Self>,
        body: PeerJoinBody,
        address: String,
    ) -> Result<PeerJoinResponse, String> {
        if body.requester.environment_id == self.local_env || body.token.is_empty() {
            return Err("Invalid pairing request.".to_string());
        }
        let own_token = new_token();
        let mut routes = body.requester.routes;
        if routes.is_empty() && body.requester.port != 0 {
            routes.push(format!("http://{address}:{}", body.requester.port));
        }
        let record = PeerRecord {
            environment_id: body.requester.environment_id.clone(),
            name: body.requester.name.chars().take(80).collect(),
            routes,
            port: body.requester.port,
            inbound_token_hash: token_hash(&own_token),
            outbound_token: body.token,
            added_at: now_millis(),
            last_seen_at: now_millis(),
        };
        self.store.lock_or_recover().upsert(record)?;
        if self.current_net().is_some() {
            let generation = *self.net_generation.borrow();
            self.spawn_connect_loop(body.requester.environment_id, generation);
        }
        self.emit_overview_changed();
        Ok(PeerJoinResponse {
            identity: self.local_requester(),
            token: own_token,
        })
    }

    pub async fn disconnect(self: &Arc<Self>, environment_id: &str) {
        let removed = self
            .store
            .lock_or_recover()
            .remove(environment_id)
            .unwrap_or(None);
        self.pending
            .lock_or_recover()
            .remove_incoming(environment_id);
        self.pending
            .lock_or_recover()
            .remove_outgoing(environment_id);
        self.retry_tasks.lock_or_recover().remove(environment_id);
        self.connected.lock_or_recover().remove(environment_id);
        if let Some(link) = self.links.lock_or_recover().remove(environment_id) {
            let value = serde_json::to_value(WireMessage::Disconnect).unwrap_or(Value::Null);
            let _ = link.tx.send(value);
        }
        self.drop_neighbor(environment_id);
        if removed.is_some() {
            self.emit_overview_changed();
        }
        self.notify_sources_changed();
    }

    fn receive_disconnect(&self, from: &str) {
        let _ = self.store.lock_or_recover().remove(from);
        self.pending.lock_or_recover().remove_incoming(from);
        self.pending.lock_or_recover().remove_outgoing(from);
        self.retry_tasks.lock_or_recover().remove(from);
        self.connected.lock_or_recover().remove(from);
        if let Some(link) = self.links.lock_or_recover().remove(from) {
            let _ = link.tx.send(Value::Null);
        }
        self.drop_neighbor(from);
        self.emit_overview_changed();
        self.notify_sources_changed();
    }

    pub fn set_hidden(&self, environment_id: &str, hidden: bool) -> Result<(), String> {
        self.store
            .lock_or_recover()
            .set_hidden(environment_id, hidden)?;
        self.notify_sources_changed();
        self.emit_overview_changed();
        Ok(())
    }

    fn drop_neighbor(&self, neighbor: &str) -> bool {
        let change = self.graph.lock_or_recover().remove_neighbor(neighbor);
        self.after_graph_change(change)
    }

    fn after_graph_change(&self, change: crate::peer::graph::GraphChange) -> bool {
        if !change.changed {
            return false;
        }
        self.broadcast_path_vectors();
        if !change.removed.is_empty() || !change.added.is_empty() {
            self.notify_sources_changed();
        }
        true
    }

    pub fn refresh_local_catalog(&self) -> Option<SourceCatalog> {
        let mut catalog = crate::peer::gateway::local_catalog(&self.app, &self.local_env);
        let seq = self.catalog_seq.fetch_add(1, Ordering::SeqCst) + 1;
        catalog.seq = seq;
        *self.local_catalog.lock_or_recover() = Some(catalog.clone());
        Some(catalog)
    }

    pub fn publish_local_catalog(&self) {
        if let Some(catalog) = self.refresh_local_catalog() {
            if self.current_net().is_some() {
                self.broadcast(WireMessage::Catalog { catalog }, None);
            }
        }
    }

    pub fn on_local_event(self: &Arc<Self>, event: &str, payload: Value) {
        if event == EVENT_SOURCES_CHANGED || event.starts_with("remote://") {
            return;
        }
        if payload
            .get("sourceId")
            .and_then(Value::as_str)
            .is_some_and(|source| source != self.local_env)
        {
            return;
        }
        if let Some(source) = payload.get("sourceId").and_then(Value::as_str) {
            if source == self.local_env {
                return;
            }
        }
        if self.current_net().is_none() {
            return;
        }
        let runtime = self.clone();
        let event_name = event.to_string();
        tauri::async_runtime::spawn(async move {
            runtime
                .publish_local_event_async(&event_name, payload)
                .await;
        });
    }

    async fn publish_local_event_async(&self, event: &str, payload: Value) {
        if self.current_net().is_none() {
            return;
        }
        let qualified = ids::qualify_event(event, payload, &self.local_env);
        let seq = self.event_seq.fetch_add(1, Ordering::SeqCst) + 1;
        self.broadcast(
            WireMessage::Event {
                event: PeerEvent {
                    id: EventId {
                        source_id: self.local_env.clone(),
                        boot_nonce: self.boot_nonce.clone(),
                        seq,
                    },
                    event: event.to_string(),
                    payload: qualified,
                },
            },
            None,
        );
        if matches!(
            event,
            "agent://thread-updated"
                | "agent://thread-deleted"
                | "agent://notice"
                | "agent://provider-status"
                | "agent://models-updated"
        ) {
            self.publish_local_catalog();
        }
    }

    fn broadcast(&self, message: WireMessage, except: Option<&str>) {
        let Ok(value) = serde_json::to_value(message) else {
            return;
        };
        let links: Vec<(String, mpsc::UnboundedSender<Value>)> = self
            .links
            .lock_or_recover()
            .iter()
            .filter(|(env, _)| Some(env.as_str()) != except)
            .map(|(env, link)| (env.clone(), link.tx.clone()))
            .collect();
        for (_, tx) in links {
            let _ = tx.send(value.clone());
        }
    }

    fn send_to(&self, environment_id: &str, message: WireMessage) -> Result<(), String> {
        let value = serde_json::to_value(message).map_err(|error| error.to_string())?;
        let tx = self
            .links
            .lock_or_recover()
            .get(environment_id)
            .map(|link| link.tx.clone())
            .ok_or_else(|| format!("{} is offline.", self.source_name(environment_id)))?;
        tx.send(value)
            .map_err(|_| format!("{} is offline.", self.source_name(environment_id)))
    }

    fn broadcast_path_vectors(&self) {
        let neighbors: Vec<String> = self.links.lock_or_recover().keys().cloned().collect();
        for neighbor in neighbors {
            let vector = self.graph.lock_or_recover().path_vector_for(&neighbor);
            let _ = self.send_to(&neighbor, WireMessage::PathVector { vector });
        }
    }

    fn register_link(
        &self,
        peer_env: &str,
        conn_id: &str,
        _outbound: bool,
        tx: mpsc::UnboundedSender<Value>,
    ) -> bool {
        let mut links = self.links.lock_or_recover();
        if links.contains_key(peer_env) {
            return false;
        }
        links.insert(
            peer_env.to_string(),
            LinkEntry {
                conn_id: conn_id.to_string(),
                tx,
            },
        );
        self.connected
            .lock_or_recover()
            .insert(peer_env.to_string());
        drop(links);
        self.store.lock_or_recover().touch(peer_env);
        let vector = self.graph.lock_or_recover().path_vector_for(peer_env);
        let _ = self.send_to(
            peer_env,
            WireMessage::Hello {
                identity: self.local_requester(),
            },
        );
        let _ = self.send_to(peer_env, WireMessage::PathVector { vector });
        let catalogs = self.catalogs_to_share();
        for catalog in catalogs {
            let _ = self.send_to(peer_env, WireMessage::Catalog { catalog });
        }
        let _ = self.send_to(peer_env, WireMessage::Resync);
        self.emit_overview_changed();
        true
    }

    fn catalogs_to_share(&self) -> Vec<SourceCatalog> {
        let mut catalogs = Vec::new();
        if let Some(local) = self.local_catalog.lock_or_recover().clone() {
            catalogs.push(local);
        }
        catalogs.extend(self.graph.lock_or_recover().catalogs());
        catalogs
    }

    fn unregister_link(&self, peer_env: &str, conn_id: &str) {
        let removed = {
            let mut links = self.links.lock_or_recover();
            if links
                .get(peer_env)
                .is_some_and(|entry| entry.conn_id == conn_id)
            {
                links.remove(peer_env);
                true
            } else {
                false
            }
        };
        if removed {
            self.connected.lock_or_recover().remove(peer_env);
            self.drop_neighbor(peer_env);
            self.emit_overview_changed();
        }
    }

    fn handle_wire(self: &Arc<Self>, from: &str, message: WireMessage) {
        match message {
            WireMessage::Hello { identity } => {
                let _ = self.store.lock_or_recover().update_routes(
                    from,
                    identity.routes,
                    identity.port,
                    Some(identity.name),
                );
            }
            WireMessage::Ping | WireMessage::Pong => {}
            WireMessage::PathVector { vector } => {
                let change = self
                    .graph
                    .lock_or_recover()
                    .set_neighbor_routes(from, vector.routes);
                if change.changed {
                    let removed = !change.removed.is_empty();
                    let added = !change.added.is_empty();
                    self.broadcast_path_vectors();
                    if removed || added {
                        self.notify_sources_changed();
                    }
                    if removed {
                        self.emit_overview_changed();
                    }
                }
            }
            WireMessage::Catalog { catalog } => {
                let changed = self.graph.lock_or_recover().store_catalog(catalog.clone());
                if changed {
                    self.broadcast(WireMessage::Catalog { catalog }, Some(from));
                    self.notify_sources_changed();
                }
            }
            WireMessage::CatalogDelta {
                source_id,
                seq,
                delta,
            } => {
                let changed = self
                    .graph
                    .lock_or_recover()
                    .apply_catalog_delta(&source_id, seq, &delta);
                if changed {
                    self.broadcast(
                        WireMessage::CatalogDelta {
                            source_id,
                            seq,
                            delta,
                        },
                        Some(from),
                    );
                    self.notify_sources_changed();
                }
            }
            WireMessage::Event { event } => {
                let fresh = self.graph.lock_or_recover().events.first_time(
                    &event.id.source_id,
                    &event.id.boot_nonce,
                    event.id.seq,
                );
                if !fresh {
                    return;
                }
                self.broadcast(
                    WireMessage::Event {
                        event: event.clone(),
                    },
                    Some(from),
                );
                let event_name = event.event;
                let mut payload = event.payload;
                if let Value::Object(object) = &mut payload {
                    object
                        .entry("sourceId".to_string())
                        .or_insert_with(|| Value::String(event.id.source_id.clone()));
                }
                let _ = self.app.emit(&event_name, payload);
            }
            WireMessage::Resync => {
                let catalogs = self.catalogs_to_share();
                for catalog in catalogs {
                    let _ = self.send_to(from, WireMessage::Catalog { catalog });
                }
                let vector = self.graph.lock_or_recover().path_vector_for(from);
                let _ = self.send_to(from, WireMessage::PathVector { vector });
            }
            WireMessage::RpcRequest { request } => {
                let runtime = self.clone();
                let from = from.to_string();
                tokio::spawn(async move {
                    runtime.handle_rpc_request(&from, request).await;
                });
            }
            WireMessage::RpcResponse { id, result, error } => {
                if let Some(call) = self.pending_rpc.lock_or_recover().remove(&id) {
                    let outcome = match (result, error) {
                        (_, Some(error)) => Err(error),
                        (Some(result), None) => Ok(result),
                        (None, None) => Ok(Value::Null),
                    };
                    let _ = call.tx.send(outcome);
                }
            }
            WireMessage::Disconnect => {
                self.receive_disconnect(from);
            }
        }
    }

    async fn handle_rpc_request(self: &Arc<Self>, from: &str, request: RpcRequest) {
        if request.visited.iter().any(|hop| hop == &self.local_env) {
            let _ = self.send_to(
                from,
                WireMessage::RpcResponse {
                    id: request.id,
                    result: None,
                    error: Some("Routing loop detected.".to_string()),
                },
            );
            return;
        }
        if request.target_source == self.local_env {
            let outcome = crate::peer::gateway::handle_peer_rpc(
                &self.app,
                &self.local_env,
                &request.method,
                request.params,
            )
            .await;
            let message = match outcome {
                Ok(result) => WireMessage::RpcResponse {
                    id: request.id,
                    result: Some(result),
                    error: None,
                },
                Err(error) => WireMessage::RpcResponse {
                    id: request.id,
                    result: None,
                    error: Some(error),
                },
            };
            let _ = self.send_to(from, message);
            return;
        }
        let next_hop = self
            .graph
            .lock_or_recover()
            .route(&request.target_source)
            .map(|route| (route.next_hop, route.name));
        let Some((next_hop, name)) = next_hop else {
            let _ = self.send_to(
                from,
                WireMessage::RpcResponse {
                    id: request.id,
                    result: None,
                    error: Some(format!(
                        "{} is offline or no longer reachable.",
                        self.source_name(&request.target_source)
                    )),
                },
            );
            return;
        };
        if next_hop == from {
            let _ = self.send_to(
                from,
                WireMessage::RpcResponse {
                    id: request.id,
                    result: None,
                    error: Some(format!("{name} is no longer reachable without a loop.")),
                },
            );
            return;
        }
        let forward_id = crate::agent::ids::random_hex(12);
        let (tx, rx) = oneshot::channel();
        self.pending_rpc
            .lock_or_recover()
            .insert(forward_id.clone(), PendingCall { tx });
        let mut visited = request.visited;
        visited.push(self.local_env.clone());
        let forwarded = RpcRequest {
            id: forward_id.clone(),
            target_source: request.target_source.clone(),
            method: request.method.clone(),
            params: request.params,
            visited,
        };
        if let Err(error) = self.send_to(&next_hop, WireMessage::RpcRequest { request: forwarded })
        {
            self.pending_rpc.lock_or_recover().remove(&forward_id);
            let _ = self.send_to(
                from,
                WireMessage::RpcResponse {
                    id: request.id,
                    result: None,
                    error: Some(error),
                },
            );
            return;
        }
        let outcome = match tokio::time::timeout(RPC_TIMEOUT, rx).await {
            Ok(Ok(outcome)) => outcome,
            Ok(Err(_)) => Err("The connection closed before the computer replied.".to_string()),
            Err(_) => {
                self.pending_rpc.lock_or_recover().remove(&forward_id);
                Err("The other computer did not answer in time.".to_string())
            }
        };
        let message = match outcome {
            Ok(result) => WireMessage::RpcResponse {
                id: request.id,
                result: Some(result),
                error: None,
            },
            Err(error) => WireMessage::RpcResponse {
                id: request.id,
                result: None,
                error: Some(error),
            },
        };
        let _ = self.send_to(from, message);
    }

    pub async fn call_peer(
        &self,
        target_source: &str,
        method: &str,
        params: Value,
    ) -> Result<Value, String> {
        if target_source == self.local_env {
            return Err("Local calls do not use the peer channel.".to_string());
        }
        if self.current_net().is_none() {
            return Err("Remote Development is off on this computer.".to_string());
        }
        let next_hop = self
            .graph
            .lock_or_recover()
            .route(target_source)
            .map(|route| route.next_hop)
            .ok_or_else(|| {
                format!(
                    "{} is offline or no longer reachable.",
                    self.source_name(target_source)
                )
            })?;
        let id = crate::agent::ids::random_hex(12);
        let (tx, rx) = oneshot::channel();
        self.pending_rpc
            .lock_or_recover()
            .insert(id.clone(), PendingCall { tx });
        let request = RpcRequest {
            id: id.clone(),
            target_source: target_source.to_string(),
            method: method.to_string(),
            params,
            visited: vec![self.local_env.clone()],
        };
        if let Err(error) = self.send_to(&next_hop, WireMessage::RpcRequest { request }) {
            self.pending_rpc.lock_or_recover().remove(&id);
            return Err(error);
        }
        match tokio::time::timeout(RPC_TIMEOUT, rx).await {
            Ok(Ok(outcome)) => outcome,
            Ok(Err(_)) => Err("The connection closed before the computer replied.".to_string()),
            Err(_) => {
                self.pending_rpc.lock_or_recover().remove(&id);
                Err("The other computer did not answer in time.".to_string())
            }
        }
    }

    fn spawn_connect_loop(self: &Arc<Self>, environment_id: String, generation: u64) {
        if self.store.lock_or_recover().get(&environment_id).is_none() {
            return;
        }
        let runtime = self.clone();
        let handle = tokio::spawn(async move {
            runtime.connect_loop(environment_id, generation).await;
        });
        self.track(handle);
    }

    async fn connect_loop(self: Arc<Self>, environment_id: String, generation: u64) {
        let mut watch = self.net_generation.subscribe();
        let mut attempt = 0u32;
        loop {
            if *watch.borrow_and_update() != generation {
                break;
            }
            let Some(peer) = self.store.lock_or_recover().get(&environment_id) else {
                break;
            };
            if self.links.lock_or_recover().contains_key(&environment_id) {
                tokio::time::sleep(Duration::from_millis(500)).await;
                continue;
            }
            match self.dial_peer(&peer, generation).await {
                DialOutcome::Connected => {
                    attempt = 0;
                }
                DialOutcome::Revoked => {
                    let _ = self.store.lock_or_recover().remove(&environment_id);
                    self.drop_neighbor(&environment_id);
                    self.emit_overview_changed();
                    self.notify_sources_changed();
                    break;
                }
                DialOutcome::Failed | DialOutcome::Stopped => {
                    attempt = attempt.saturating_add(1);
                }
            }
            if *watch.borrow_and_update() != generation {
                break;
            }
            let delay = (400u64.saturating_mul(1 << attempt.min(5))).min(8000);
            let sleep = tokio::time::sleep(Duration::from_millis(delay));
            tokio::pin!(sleep);
            tokio::select! {
                _ = &mut sleep => {}
                _ = watch.changed() => { if *watch.borrow() != generation { break; } }
            }
        }
    }

    async fn dial_peer(self: &Arc<Self>, peer: &PeerRecord, generation: u64) -> DialOutcome {
        let routes = if peer.routes.is_empty() {
            vec![format!("http://127.0.0.1:{}", peer.port)]
        } else {
            peer.routes.clone()
        };
        let mut rejected = false;
        for route in routes {
            let base = route.trim_end_matches('/');
            let ws_base = if let Some(rest) = base.strip_prefix("https://") {
                format!("wss://{rest}")
            } else if let Some(rest) = base.strip_prefix("http://") {
                format!("ws://{rest}")
            } else {
                base.to_string()
            };
            let url = format!("{ws_base}/api/peer/ws");
            let mut request =
                match tokio_tungstenite::tungstenite::client::IntoClientRequest::into_client_request(
                    url.as_str(),
                ) {
                    Ok(request) => request,
                    Err(_) => continue,
                };
            let auth = format!("Bearer {}", peer.outbound_token);
            if let Ok(value) = tokio_tungstenite::tungstenite::http::HeaderValue::from_str(&auth) {
                request.headers_mut().insert(
                    tokio_tungstenite::tungstenite::http::header::AUTHORIZATION,
                    value,
                );
            }
            let result = tokio::time::timeout(
                Duration::from_secs(5),
                tokio_tungstenite::connect_async(request),
            )
            .await;
            match result {
                Ok(Ok((stream, _))) => {
                    let conn_id = crate::agent::ids::random_hex(12);
                    self.clone()
                        .run_tungstenite(
                            stream,
                            peer.environment_id.clone(),
                            conn_id,
                            generation,
                            true,
                        )
                        .await;
                    return DialOutcome::Connected;
                }
                Ok(Err(tokio_tungstenite::tungstenite::Error::Http(response))) => {
                    let status = response.status().as_u16();
                    let body = response
                        .body()
                        .as_ref()
                        .map(|bytes| String::from_utf8_lossy(bytes).to_string())
                        .unwrap_or_default();
                    if auth_rejection(status, &body) {
                        rejected = true;
                    }
                }
                Err(_) => {}
                _ => {}
            }
        }
        if rejected {
            DialOutcome::Revoked
        } else if self.current_net().is_some() {
            DialOutcome::Failed
        } else {
            DialOutcome::Stopped
        }
    }

    pub fn run_inbound_socket(
        self: Arc<Self>,
        socket: axum::extract::ws::WebSocket,
        peer_env: String,
    ) {
        let generation = *self.net_generation.borrow();
        let conn_id = crate::agent::ids::random_hex(12);
        let runtime = self.clone();
        let handle = tokio::spawn(async move {
            runtime
                .run_axum(socket, peer_env, conn_id, generation)
                .await;
        });
        self.track(handle);
    }

    async fn run_tungstenite(
        self: Arc<Self>,
        socket: tokio_tungstenite::WebSocketStream<
            tokio_tungstenite::MaybeTlsStream<tokio::net::TcpStream>,
        >,
        peer_env: String,
        conn_id: String,
        generation: u64,
        outbound: bool,
    ) {
        use futures_util::{SinkExt, StreamExt};
        use tokio_tungstenite::tungstenite::Message;
        let (mut sink, mut stream) = socket.split();
        let (tx, mut rx) = mpsc::unbounded_channel::<Value>();
        if !self.register_link(&peer_env, &conn_id, outbound, tx) {
            return;
        }
        let mut watch = self.net_generation.subscribe();
        let mut heartbeat = tokio::time::interval(LINK_HEARTBEAT);
        let mut last_seen = Instant::now();
        loop {
            tokio::select! {
                changed = watch.changed() => {
                    if changed.is_err() || *watch.borrow() != generation {
                        break;
                    }
                }
                message = rx.recv() => {
                    let Some(value) = message else { break; };
                    if value.is_null() { break; }
                    if sink.send(Message::Text(value.to_string().into())).await.is_err() {
                        break;
                    }
                }
                incoming = stream.next() => {
                    match incoming {
                        Some(Ok(Message::Text(text))) => {
                            last_seen = Instant::now();
                            self.handle_wire_text(&peer_env, text.as_str());
                        }
                        Some(Ok(Message::Ping(payload))) => {
                            last_seen = Instant::now();
                            let _ = sink.send(Message::Pong(payload)).await;
                        }
                        Some(Ok(Message::Pong(_))) => last_seen = Instant::now(),
                        Some(Ok(Message::Close(_))) | None | Some(Err(_)) => break,
                        _ => {}
                    }
                }
                _ = heartbeat.tick() => {
                    if last_seen.elapsed() > LINK_TIMEOUT {
                        break;
                    }
                    if sink.send(Message::Text(serde_json::to_string(&WireMessage::Ping).unwrap_or_default().into())).await.is_err() {
                        break;
                    }
                }
            }
        }
        self.unregister_link(&peer_env, &conn_id);
    }

    async fn run_axum(
        self: Arc<Self>,
        socket: axum::extract::ws::WebSocket,
        peer_env: String,
        conn_id: String,
        generation: u64,
    ) {
        use axum::extract::ws::Message;
        use futures_util::{SinkExt, StreamExt};
        let (mut sink, mut stream) = socket.split();
        let (tx, mut rx) = mpsc::unbounded_channel::<Value>();
        if !self.register_link(&peer_env, &conn_id, false, tx) {
            return;
        }
        let mut watch = self.net_generation.subscribe();
        let mut heartbeat = tokio::time::interval(LINK_HEARTBEAT);
        let mut last_seen = Instant::now();
        loop {
            tokio::select! {
                changed = watch.changed() => {
                    if changed.is_err() || *watch.borrow() != generation {
                        break;
                    }
                }
                message = rx.recv() => {
                    let Some(value) = message else { break; };
                    if value.is_null() { break; }
                    if sink.send(Message::Text(value.to_string().into())).await.is_err() {
                        break;
                    }
                }
                incoming = stream.next() => {
                    match incoming {
                        Some(Ok(Message::Text(text))) => {
                            last_seen = Instant::now();
                            self.handle_wire_text(&peer_env, text.as_str());
                        }
                        Some(Ok(Message::Ping(payload))) => {
                            last_seen = Instant::now();
                            let _ = sink.send(Message::Pong(payload)).await;
                        }
                        Some(Ok(Message::Pong(_))) => last_seen = Instant::now(),
                        Some(Ok(Message::Close(_))) | None | Some(Err(_)) => break,
                        _ => {}
                    }
                }
                _ = heartbeat.tick() => {
                    if last_seen.elapsed() > LINK_TIMEOUT {
                        break;
                    }
                    if sink.send(Message::Text(serde_json::to_string(&WireMessage::Ping).unwrap_or_default().into())).await.is_err() {
                        break;
                    }
                }
            }
        }
        self.unregister_link(&peer_env, &conn_id);
    }

    fn handle_wire_text(self: &Arc<Self>, from: &str, text: &str) {
        let Ok(message) = serde_json::from_str::<WireMessage>(text) else {
            return;
        };
        self.handle_wire(from, message);
    }

    async fn maintenance_loop(self: Arc<Self>, generation: u64) {
        let mut watch = self.net_generation.subscribe();
        let mut interval = tokio::time::interval(Duration::from_secs(2));
        interval.tick().await;
        loop {
            tokio::select! {
                changed = watch.changed() => {
                    if changed.is_err() || *watch.borrow() != generation {
                        break;
                    }
                }
                _ = interval.tick() => {
                    let now = now_millis();
                    let expired_pending = self.pending.lock_or_recover().prune(now);
                    let removed_candidates = self.prune_discovery(now);
                    if expired_pending {
                        self.emit_pair_requested();
                    }
                    if removed_candidates {
                        self.emit_discovery_changed();
                    }
                }
            }
        }
    }

    fn prune_discovery(&self, now: u64) -> bool {
        let mut discovery = self.discovery.lock_or_recover();
        let before = discovery.len();
        discovery.retain(|_, entry| {
            let ttl = match entry.source_kind.as_str() {
                "lan" => LAN_EXPIRY_MS,
                _ => TAILSCALE_EXPIRY_MS,
            };
            now.saturating_sub(entry.candidate.last_seen_at) <= ttl
        });
        discovery.len() != before
    }

    fn upsert_discovery(&self, candidate: DiscoveryCandidate) -> bool {
        let mut discovery = self.discovery.lock_or_recover();
        let existing = discovery.get(&candidate.environment_id);
        let (entry, changed) = merge_discovery_candidate(existing, candidate);
        discovery.insert(entry.candidate.environment_id.clone(), entry);
        changed
    }

    async fn discovery_loop(self: Arc<Self>, generation: u64, port: u16) {
        let mut watch = self.net_generation.subscribe();
        let net = self.current_net();
        let lan = net.as_ref().is_some_and(|net| net.lan_enabled);
        let tailscale = net.as_ref().is_some_and(|net| net.tailscale_enabled);
        let mut beacon_interval = tokio::time::interval(LAN_BEACON_INTERVAL);
        beacon_interval.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
        let mut probe_interval = tokio::time::interval(TAILSCALE_PROBE_INTERVAL);
        probe_interval.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
        let udp = if lan {
            match tokio::net::UdpSocket::bind(format!("0.0.0.0:{port}")).await {
                Ok(socket) => {
                    let _ = socket.set_broadcast(true);
                    Some(socket)
                }
                Err(_) => None,
            }
        } else {
            None
        };
        loop {
            if *watch.borrow_and_update() != generation {
                break;
            }
            let lan_tick = async {
                if udp.is_some() {
                    beacon_interval.tick().await;
                } else {
                    std::future::pending::<()>().await;
                }
            };
            let probe_tick = async {
                if tailscale {
                    probe_interval.tick().await;
                } else {
                    std::future::pending::<()>().await;
                }
            };
            tokio::select! {
                changed = watch.changed() => {
                    if changed.is_err() || *watch.borrow() != generation {
                        break;
                    }
                }
                _ = lan_tick => {
                    let Some(socket) = udp.as_ref() else { continue; };
                    let beacon = DiscoveryBeacon {
                        arc_peer: 1,
                        protocol_version: PEER_PROTOCOL_VERSION,
                        environment_id: self.local_env.clone(),
                        name: self.local_name.clone(),
                        port,
                    };
                    if let Ok(body) = serde_json::to_string(&beacon) {
                        let _ = socket.send_to(body.as_bytes(), format!("255.255.255.255:{port}")).await;
                    }
                    let deadline = Instant::now() + Duration::from_millis(120);
                    let mut changed = false;
                    while Instant::now() < deadline {
                        let mut buffer = [0u8; 2048];
                        let next = tokio::time::timeout(
                            Duration::from_millis(20),
                            socket.recv_from(&mut buffer),
                        ).await;
                        let Ok(Ok((size, from))) = next else { break; };
                        let Some(candidate) = parse_beacon(
                            &buffer[..size],
                            &self.local_env,
                            from,
                            now_millis(),
                        ) else {
                            continue;
                        };
                        if self.upsert_discovery(candidate) {
                            changed = true;
                        }
                    }
                    if changed {
                        self.emit_discovery_changed();
                    }
                }
                _ = probe_tick => {
                    let runtime = self.clone();
                    let changed = tauri::async_runtime::spawn_blocking(move || runtime.probe_tailscale(port)).await.unwrap_or(false);
                    if changed {
                        self.emit_discovery_changed();
                    }
                }
            }
        }
    }

    fn probe_tailscale(&self, port: u16) -> bool {
        let info = crate::remote::tailscale::info(port);
        if !info.running || !info.online {
            return false;
        }
        let mut changed = false;
        for peer in info.peers.iter().filter(|peer| peer.online) {
            let mut targets: Vec<(String, String)> = Vec::new();
            if let Some(dns) = peer.dns_name.as_deref() {
                targets.push((format!("https://{dns}"), dns.to_string()));
                targets.push((format!("http://{dns}:{port}"), dns.to_string()));
            }
            for ip in &peer.ips {
                targets.push((format!("http://{ip}:{port}"), ip.clone()));
            }
            for (base, address) in targets {
                let probe = format!("{base}/api/peer/identity");
                let cached = {
                    let cache = self.tailscale_cache.lock_or_recover();
                    cache.get(&probe).and_then(|(at, identity)| {
                        (at.elapsed() < TAILSCALE_CACHE_TTL).then(|| identity.clone())
                    })
                };
                let identity = match cached {
                    Some(identity) => identity,
                    None => {
                        let checked = probe_identity(&probe);
                        self.tailscale_cache
                            .lock_or_recover()
                            .insert(probe.clone(), (Instant::now(), checked.clone()));
                        checked
                    }
                };
                let Some(identity) = identity else {
                    continue;
                };
                if identity.protocol_version != PEER_PROTOCOL_VERSION
                    || identity.environment_id == self.local_env
                {
                    continue;
                }
                let candidate = DiscoveryCandidate {
                    environment_id: identity.environment_id,
                    name: identity.computer_name.chars().take(80).collect(),
                    address,
                    port: if identity.port != 0 {
                        identity.port
                    } else {
                        port
                    },
                    url: base,
                    source: "tailscale".to_string(),
                    last_seen_at: now_millis(),
                };
                if self.upsert_discovery(candidate) {
                    changed = true;
                }
                break;
            }
        }
        changed
    }
}

enum DialOutcome {
    Connected,
    Failed,
    Revoked,
    Stopped,
}

fn approved_record(pending: &PendingIncoming, own_token: &str, routes: Vec<String>) -> PeerRecord {
    PeerRecord {
        environment_id: pending.environment_id.clone(),
        name: pending.name.clone(),
        routes,
        port: pending.port,
        inbound_token_hash: token_hash(&pending.token_from_requester),
        outbound_token: own_token.to_string(),
        added_at: now_millis(),
        last_seen_at: now_millis(),
    }
}

fn auth_rejection(status: u16, body: &str) -> bool {
    let body = body.to_ascii_lowercase();
    status == 401
        || status == 403
        || body.contains("revoked")
        || body.contains("invalid peer token")
        || body.contains("peer token is required")
        || body.contains("not paired")
}

fn probe_identity(url: &str) -> Option<PeerIdentity> {
    let agent = ureq::AgentBuilder::new()
        .timeout(Duration::from_secs(2))
        .build();
    let response = agent.get(url).call().ok()?;
    if !(200..300).contains(&response.status()) {
        return None;
    }
    let body = response.into_string().ok()?;
    serde_json::from_str(&body).ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_beacons_and_ignores_self_and_bad_versions() {
        let beacon = serde_json::to_vec(&DiscoveryBeacon {
            arc_peer: 1,
            protocol_version: PEER_PROTOCOL_VERSION,
            environment_id: "env-b".into(),
            name: "Laptop".into(),
            port: 4780,
        })
        .unwrap();
        let from: std::net::SocketAddr = "192.168.1.20:4780".parse().unwrap();
        let candidate = parse_beacon(&beacon, "env-a", from, 10).unwrap();
        assert_eq!(candidate.environment_id, "env-b");
        assert_eq!(candidate.url, "http://192.168.1.20:4780");
        assert!(parse_beacon(&beacon, "env-b", from, 10).is_none());

        let old = serde_json::to_vec(&DiscoveryBeacon {
            arc_peer: 1,
            protocol_version: PEER_PROTOCOL_VERSION + 1,
            environment_id: "env-c".into(),
            name: "Old".into(),
            port: 4780,
        })
        .unwrap();
        assert!(parse_beacon(&old, "env-a", from, 10).is_none());
        assert!(parse_beacon(b"not json", "env-a", from, 10).is_none());
        assert!(parse_beacon(&vec![b'x'; 4096], "env-a", from, 10).is_none());
    }

    #[test]
    fn keeps_one_candidate_per_computer_and_prefers_tailscale_route() {
        let lan = DiscoveryCandidate {
            environment_id: "env-c".into(),
            name: "C".into(),
            address: "192.168.1.3".into(),
            port: 4780,
            url: "http://192.168.1.3:4780".into(),
            source: "lan".into(),
            last_seen_at: 1,
        };
        let (entry, changed) = merge_discovery_candidate(None, lan.clone());
        assert!(changed);
        assert_eq!(entry.candidate.source, "lan");
        let (entry, changed) = merge_discovery_candidate(Some(&entry), lan.clone());
        assert!(!changed);
        let tailscale = DiscoveryCandidate {
            environment_id: "env-c".into(),
            name: "C".into(),
            address: "c.tailnet.ts.net".into(),
            port: 4780,
            url: "https://c.tailnet.ts.net".into(),
            source: "tailscale".into(),
            last_seen_at: 2,
        };
        let (entry, changed) = merge_discovery_candidate(Some(&entry), tailscale);
        assert!(changed);
        assert_eq!(entry.candidate.source, "tailscale");
        let (entry, changed) = merge_discovery_candidate(Some(&entry), lan.clone());
        assert!(!changed);
        assert_eq!(entry.candidate.source, "tailscale");
        assert_eq!(entry.candidate.last_seen_at, 2);
    }

    #[test]
    fn approved_record_accepts_requester_token_and_dials_with_own_token() {
        let pending = PendingIncoming {
            environment_id: "env-b".into(),
            name: "Laptop".into(),
            port: 4780,
            routes: vec!["http://192.168.1.2:4780".into()],
            address: "192.168.1.2".into(),
            token_from_requester: "requester-token".into(),
            created_at: 1,
            approved_token: None,
        };
        let record = approved_record(&pending, "own-token", pending.routes.clone());
        assert_eq!(record.inbound_token_hash, token_hash("requester-token"));
        assert_eq!(record.outbound_token, "own-token");
    }

    #[test]
    fn treats_invalid_peer_tokens_as_auth_rejections() {
        assert!(auth_rejection(401, "Invalid peer token."));
        assert!(auth_rejection(403, "Peer access was revoked."));
        assert!(auth_rejection(400, "Peer access was revoked."));
        assert!(auth_rejection(400, "Peer token is required."));
        assert!(!auth_rejection(500, "Internal Server Error"));
        assert!(!auth_rejection(404, "not found"));
    }
}
