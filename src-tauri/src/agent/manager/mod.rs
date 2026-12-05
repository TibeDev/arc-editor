use std::collections::{HashMap, HashSet};
use std::fs;
use std::io::{BufRead, BufReader};
use std::path::Path;
use std::process::Child;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::mpsc::{channel, RecvTimeoutError, Sender};
use std::sync::{Arc, Mutex, MutexGuard};
use std::thread::{self, JoinHandle};
use std::time::{Duration, Instant};

use serde_json::{json, Value};
use tauri::{AppHandle, Manager, State};
use tauri_plugin_dialog::DialogExt;

use crate::process::ProcessManager;

use super::acp::{self, AcpClient};
use super::catalog;
use super::codex::CodexClient;
use super::events;
use super::handoff;
use super::ids::{iso_now, new_id, random_hex};
use super::notify;
use super::opencode::{self, StreamMessage};
use super::permissions::{self, PERMISSION_MODE_SUPERVISED};
use super::provider_process::{self, ServerHandle};
use super::recovery;
use super::store::{
    apply_item_patch, AgentRecord, AgentStore, ModelCacheEntry, ModelCacheIndex, ProjectsIndex,
    ProvidersIndex, ThreadsIndex, INDEX_VERSION, MODEL_CACHE_FILE, STREAM_EMIT_INTERVAL,
};
use super::types::*;

mod commands;
mod items;
mod lifecycle;
mod models;
mod questions;
mod repair;
mod runs;
mod runtime;
mod state;
mod subagents;
mod terminal;
#[cfg(test)]
mod test_support;
mod worktree;

pub(crate) use self::{commands::*, lifecycle::*, models::*, terminal::*};
use self::{
    items::*, questions::*, repair::*, runs::*, runtime::*, state::*, subagents::*, worktree::*,
};

const ACTIVE_RUN_STATES: [&str; 3] = ["starting", "running", "waiting"];
const DETECT_CACHE_TTL: Duration = Duration::from_secs(2);

pub struct AgentManager {
    inner: Arc<Mutex<AgentState>>,
    provider_lock: Mutex<()>,
    model_probes: Mutex<HashMap<String, Arc<Mutex<()>>>>,
}

pub(crate) struct AgentState {
    store: AgentStore,
    projects: Vec<AgentProject>,
    providers: Vec<AgentProviderInstance>,
    threads: Vec<AgentThread>,
    runs: HashMap<String, AgentRun>,
    items: HashMap<String, Vec<AgentItem>>,
    approvals: HashMap<String, AgentApproval>,
    questions: HashMap<String, AgentQuestion>,
    subagents: HashMap<String, AgentSubagent>,
    subagent_parent: HashMap<String, String>,
    user_message_ids: HashSet<String>,
    loaded_threads: HashSet<String>,
    server: Option<ServerHandle>,
    codex: Option<CodexRuntime>,
    active_provider: Option<String>,
    codex_requests: HashMap<String, Value>,
    codex_questions: HashMap<String, Value>,
    codex_turns: HashMap<String, (String, String)>,
    codex_loaded_threads: HashSet<String>,
    acp: Option<AcpRuntime>,
    acp_sessions: HashMap<String, String>,
    acp_requests: HashMap<String, AcpApprovalRequest>,
    acp_questions: HashMap<String, Value>,
    event_stop: Option<Arc<AtomicBool>>,
    event_sender: Option<Sender<StreamMessage>>,
    event_streams: Vec<JoinHandle<()>>,
    event_project_stops: HashMap<String, Arc<AtomicBool>>,
    consumer_thread: Option<JoinHandle<()>>,
    restart_attempts: Vec<u64>,
    warnings: Vec<String>,
    notify_enabled: bool,
    active_thread: Option<String>,
    terminal_generations: HashMap<String, u32>,
    acp_segments: HashMap<String, (String, String)>,
    availability: Option<(Instant, Vec<catalog::Availability>)>,
    model_cache: HashMap<String, ModelCacheEntry>,
}

struct CodexRuntime {
    generation: u64,
    client: CodexClient,
    child: Child,
    version: String,
    binary: String,
    managed_id: Option<u64>,
    started_at: String,
}

struct AcpRuntime {
    generation: u64,
    client: AcpClient,
    child: Child,
    version: String,
    binary: String,
    managed_id: Option<u64>,
    started_at: String,
    models: Vec<AgentModel>,
}

struct AcpApprovalRequest {
    raw_id: Value,
    options: Vec<Value>,
}

impl AgentManager {
    fn lock(&self) -> MutexGuard<'_, AgentState> {
        self.inner
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    fn model_probe(&self, provider_id: &str) -> Arc<Mutex<()>> {
        self.model_probes
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .entry(provider_id.to_string())
            .or_default()
            .clone()
    }
}

impl AgentState {
    fn new(
        store: AgentStore,
        projects: Vec<AgentProject>,
        providers: Vec<AgentProviderInstance>,
        threads: Vec<AgentThread>,
        warnings: Vec<String>,
    ) -> Self {
        Self {
            store,
            projects,
            providers,
            threads,
            runs: HashMap::new(),
            items: HashMap::new(),
            approvals: HashMap::new(),
            questions: HashMap::new(),
            subagents: HashMap::new(),
            subagent_parent: HashMap::new(),
            user_message_ids: HashSet::new(),
            loaded_threads: HashSet::new(),
            server: None,
            codex: None,
            active_provider: None,
            codex_requests: HashMap::new(),
            codex_questions: HashMap::new(),
            codex_turns: HashMap::new(),
            codex_loaded_threads: HashSet::new(),
            acp: None,
            acp_sessions: HashMap::new(),
            acp_requests: HashMap::new(),
            acp_questions: HashMap::new(),
            event_stop: None,
            event_sender: None,
            event_streams: Vec::new(),
            event_project_stops: HashMap::new(),
            consumer_thread: None,
            restart_attempts: Vec::new(),
            warnings,
            notify_enabled: true,
            active_thread: None,
            terminal_generations: HashMap::new(),
            acp_segments: HashMap::new(),
            availability: None,
            model_cache: HashMap::new(),
        }
    }
}

impl AgentManager {
    pub fn new(app: &AppHandle) -> Result<Self, String> {
        let data_dir = app
            .path()
            .app_data_dir()
            .map_err(|error| format!("Could not resolve app data directory: {error}"))?;
        let store = AgentStore::new(data_dir.join("agent"))?;
        let mut warnings = Vec::new();

        let projects = match store.load_index::<ProjectsIndex>("projects.json") {
            Ok(Some(index)) if index.version <= INDEX_VERSION => index.projects,
            Ok(Some(index)) => {
                return Err(format!(
                    "Agent project index uses unsupported version {}.",
                    index.version
                ))
            }
            Ok(None) => Vec::new(),
            Err(error) => {
                warnings.push(error);
                Vec::new()
            }
        };
        let mut providers = match store.load_index::<ProvidersIndex>("providers.json") {
            Ok(Some(index)) if index.version <= INDEX_VERSION => index.providers,
            Ok(Some(index)) => {
                return Err(format!(
                    "Agent provider index uses unsupported version {}.",
                    index.version
                ))
            }
            Ok(None) => Vec::new(),
            Err(error) => {
                warnings.push(error);
                Vec::new()
            }
        };
        let threads = match store.load_index::<ThreadsIndex>("threads.json") {
            Ok(Some(index)) if index.version <= INDEX_VERSION => index.threads,
            Ok(Some(index)) => {
                return Err(format!(
                    "Agent thread index uses unsupported version {}.",
                    index.version
                ))
            }
            Ok(None) => Vec::new(),
            Err(error) => {
                warnings.push(error);
                Vec::new()
            }
        };

        let model_cache = match store.load_index::<ModelCacheIndex>(MODEL_CACHE_FILE) {
            Ok(Some(index)) if index.version <= INDEX_VERSION => index.providers,
            Ok(_) => HashMap::new(),
            Err(error) => {
                warnings.push(error);
                HashMap::new()
            }
        };

        seed_providers(&mut providers);

        let mut state = AgentState::new(store, projects, providers, threads, warnings);
        state.model_cache = model_cache;
        if let Err(error) = save_providers(&state) {
            state.warnings.push(error);
        }
        let mut pins_cleared = false;
        for thread in &mut state.threads {
            if thread.pinned_at.take().is_some() {
                pins_cleared = true;
            }
        }
        if pins_cleared {
            save_threads(&state)?;
        }
        repair_all(&mut state)?;
        for warning in &state.warnings {
            eprintln!("[agent] warning={warning}");
        }
        let inner = Arc::new(Mutex::new(state));
        spawn_stream_ticker(app.clone(), Arc::downgrade(&inner));
        Ok(Self {
            inner,
            provider_lock: Mutex::new(()),
            model_probes: Mutex::new(HashMap::new()),
        })
    }

    pub fn flush_transcripts(&self) {
        self.lock().store.flush_streaming(None);
    }
}

fn spawn_stream_ticker(app: AppHandle, inner: std::sync::Weak<Mutex<AgentState>>) {
    let _ = std::thread::Builder::new()
        .name("arc-agent-stream".to_string())
        .spawn(move || loop {
            std::thread::sleep(STREAM_EMIT_INTERVAL);
            let Some(inner) = inner.upgrade() else {
                return;
            };
            let state = inner
                .lock()
                .unwrap_or_else(|poisoned| poisoned.into_inner());
            for item in state.store.stream_tick() {
                events::emit(&app, events::ITEM_UPDATED, &item);
            }
        });
}

async fn blocking<T, F>(task: F) -> Result<T, String>
where
    T: Send + 'static,
    F: FnOnce() -> Result<T, String> + Send + 'static,
{
    tauri::async_runtime::spawn_blocking(task)
        .await
        .map_err(|error| error.to_string())?
}
