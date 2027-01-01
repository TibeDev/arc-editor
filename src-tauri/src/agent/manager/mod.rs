use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::Path;
use std::process::Child;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::mpsc::{channel, RecvTimeoutError, Sender};
use std::sync::{Arc, Mutex, MutexGuard};
use std::thread::{self, JoinHandle};
use std::time::{Duration, Instant};

use serde::de::DeserializeOwned;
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
    apply_item_patch, AgentRecord, AgentStore, FoldersIndex, ModelCacheEntry, ModelCacheIndex,
    ProjectsIndex, ProvidersIndex, RawProvidersIndex, RawThreadsIndex, ThreadsIndex, INDEX_VERSION,
    MODEL_CACHE_FILE, STREAM_EMIT_INTERVAL,
};
use super::types::*;
use crate::sync::MutexExt;

mod commands;
mod efficiency;
mod folders;
mod fresh;
#[cfg(test)]
mod golden;
mod items;
mod ledger;
mod lifecycle;
mod mcp;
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
mod tool_server;
mod usage;
mod worktree;

pub(crate) use self::{
    commands::*, efficiency::*, folders::*, fresh::*, lifecycle::*, mcp::*, models::*, terminal::*,
};
use self::{
    items::*, ledger::*, questions::*, repair::*, runs::*, runtime::*, state::*, subagents::*,
    tool_server::*, usage::*, worktree::*,
};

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
    folders: Vec<AgentFolder>,
    runs: HashMap<String, AgentRun>,
    items: HashMap<String, Vec<AgentItem>>,
    approvals: HashMap<String, AgentApproval>,
    questions: HashMap<String, AgentQuestion>,
    subagents: HashMap<String, AgentSubagent>,
    subagent_parent: HashMap<String, String>,
    user_message_ids: HashSet<String>,
    loaded_threads: HashSet<String>,
    runtime: Option<ProviderRuntime>,
    codex_requests: HashMap<String, Value>,
    codex_questions: HashMap<String, Value>,
    codex_turns: HashMap<String, (String, String)>,
    codex_loaded_threads: HashSet<String>,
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
    html_render_data: bool,
    active_thread: Option<String>,
    workspace_focus: Option<WorkspaceFocus>,
    efficiency: AgentEfficiencyPrefs,
    checklist_preflight: Option<ChecklistPreflight>,
    fresh_rollback: HashMap<String, FreshRollback>,
    terminal_generations: HashMap<String, u32>,
    acp_segments: HashMap<String, (String, String)>,
    availability: Option<(Instant, Vec<catalog::Availability>)>,
    model_cache: HashMap<String, ModelCacheEntry>,
    thread_mcp: HashMap<String, Vec<McpServerConfig>>,
    opencode_mcp_applied: HashMap<String, AppliedMcp>,
    tool_server: Option<ToolServerInfo>,
    tool_tokens: HashMap<String, ToolToken>,
    thread_tool_tokens: HashMap<String, String>,
    suppressed_tools: HashSet<String>,
}

pub(super) struct RuntimeCommon {
    provider_id: String,
    generation: u64,
    version: String,
    binary: String,
    managed_id: Option<u64>,
    started_at: String,
}

pub(super) enum ProviderRuntime {
    OpenCode(OpenCodeRuntime),
    Codex(CodexRuntime),
    Acp(AcpRuntime),
}

pub(super) struct OpenCodeRuntime {
    common: RuntimeCommon,
    server: ServerHandle,
    api: opencode::Api,
}

pub(super) struct CodexRuntime {
    common: RuntimeCommon,
    client: CodexClient,
    child: Child,
}

pub(super) struct AcpRuntime {
    common: RuntimeCommon,
    client: AcpClient,
    child: Child,
    models: Vec<AgentModel>,
}

impl ProviderRuntime {
    fn common(&self) -> &RuntimeCommon {
        match self {
            Self::OpenCode(runtime) => &runtime.common,
            Self::Codex(runtime) => &runtime.common,
            Self::Acp(runtime) => &runtime.common,
        }
    }

    pub(super) fn provider_id(&self) -> &str {
        &self.common().provider_id
    }

    pub(super) fn generation(&self) -> u64 {
        self.common().generation
    }

    pub(super) fn opencode_api(&self) -> Option<opencode::Api> {
        match self {
            Self::OpenCode(runtime) => Some(runtime.api.clone()),
            _ => None,
        }
    }

    pub(super) fn codex_client(&self) -> Option<CodexClient> {
        match self {
            Self::Codex(runtime) => Some(runtime.client.clone()),
            _ => None,
        }
    }

    pub(super) fn acp_client(&self) -> Option<AcpClient> {
        match self {
            Self::Acp(runtime) => Some(runtime.client.clone()),
            _ => None,
        }
    }

    pub(super) fn acp(&self) -> Option<&AcpRuntime> {
        match self {
            Self::Acp(runtime) => Some(runtime),
            _ => None,
        }
    }

    pub(super) fn acp_mut(&mut self) -> Option<&mut AcpRuntime> {
        match self {
            Self::Acp(runtime) => Some(runtime),
            _ => None,
        }
    }

    fn shutdown(self, processes: &ProcessManager) {
        match self {
            Self::OpenCode(mut runtime) => runtime.server.stop(processes),
            Self::Codex(mut runtime) => {
                if let Some(managed) = runtime.common.managed_id {
                    processes.stop(managed, Duration::from_millis(500));
                } else {
                    let _ = runtime.child.kill();
                }
                let _ = runtime.child.wait();
            }
            Self::Acp(mut runtime) => {
                runtime.client.fail_pending();
                if let Some(managed) = runtime.common.managed_id {
                    processes.stop(managed, Duration::from_millis(500));
                } else {
                    let _ = runtime.child.kill();
                }
                let _ = runtime.child.wait();
            }
        }
    }
}

struct AcpApprovalRequest {
    raw_id: Value,
    options: Vec<Value>,
}

impl AgentManager {
    fn lock(&self) -> MutexGuard<'_, AgentState> {
        self.inner.lock_or_recover()
    }

    fn model_probe(&self, provider_id: &str) -> Arc<Mutex<()>> {
        self.model_probes
            .lock_or_recover()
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
            folders: Vec::new(),
            runs: HashMap::new(),
            items: HashMap::new(),
            approvals: HashMap::new(),
            questions: HashMap::new(),
            subagents: HashMap::new(),
            subagent_parent: HashMap::new(),
            user_message_ids: HashSet::new(),
            loaded_threads: HashSet::new(),
            runtime: None,
            codex_requests: HashMap::new(),
            codex_questions: HashMap::new(),
            codex_turns: HashMap::new(),
            codex_loaded_threads: HashSet::new(),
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
            html_render_data: false,
            active_thread: None,
            workspace_focus: None,
            efficiency: AgentEfficiencyPrefs::default(),
            checklist_preflight: None,
            fresh_rollback: HashMap::new(),
            terminal_generations: HashMap::new(),
            acp_segments: HashMap::new(),
            availability: None,
            model_cache: HashMap::new(),
            thread_mcp: HashMap::new(),
            opencode_mcp_applied: HashMap::new(),
            tool_server: None,
            tool_tokens: HashMap::new(),
            thread_tool_tokens: HashMap::new(),
            suppressed_tools: HashSet::new(),
        }
    }
}

pub(crate) fn load_initial_state(store: AgentStore) -> Result<AgentState, String> {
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
    let mut providers = match store.load_index::<RawProvidersIndex>("providers.json") {
        Ok(Some(index)) if index.version <= INDEX_VERSION => {
            parse_index_entries("providers.json", index.providers, &mut warnings)
        }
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
    let threads = match store.load_index::<RawThreadsIndex>("threads.json") {
        Ok(Some(index)) if index.version <= INDEX_VERSION => {
            parse_index_entries("threads.json", index.threads, &mut warnings)
        }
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
    let folders = match store.load_index::<FoldersIndex>("folders.json") {
        Ok(Some(index)) if index.version <= INDEX_VERSION => index.folders,
        Ok(Some(index)) => {
            return Err(format!(
                "Agent folder index uses unsupported version {}.",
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
    let seed_changed = seed_providers(&mut providers);
    let mut state = AgentState::new(store, projects, providers, threads, warnings);
    state.model_cache = model_cache;
    state.folders = folders;
    if let Err(error) = save_providers(&state, seed_changed) {
        state.warnings.push(error);
    }
    repair_indexes(&mut state)?;
    Ok(state)
}

fn parse_index_entries<T: DeserializeOwned>(
    name: &str,
    values: Vec<Value>,
    warnings: &mut Vec<String>,
) -> Vec<T> {
    values
        .into_iter()
        .enumerate()
        .filter_map(|(index, value)| match serde_json::from_value(value) {
            Ok(entry) => Some(entry),
            Err(error) => {
                warnings.push(format!("{name} entry {index} was skipped: {error}"));
                None
            }
        })
        .collect()
}

impl AgentManager {
    pub fn new(app: &AppHandle) -> Result<Self, String> {
        let data_dir = app
            .path()
            .app_data_dir()
            .map_err(|error| format!("Could not resolve app data directory: {error}"))?;
        Self::new_at(app, data_dir)
    }

    fn new_at(app: &AppHandle, data_dir: std::path::PathBuf) -> Result<Self, String> {
        let store = AgentStore::new(data_dir.join("agent"))?;
        let mut state = load_initial_state(store)?;
        for warning in &state.warnings {
            eprintln!("[agent] warning={warning}");
        }
        let (listener, port, secret) = tool_server::bind()?;
        state.tool_server = Some(ToolServerInfo {
            port,
            secret: secret.clone(),
        });
        let inner = Arc::new(Mutex::new(state));
        let sink: Arc<dyn events::EventSink> = Arc::new(app.clone());
        tool_server::spawn(sink, Arc::downgrade(&inner), listener, secret);
        spawn_stream_ticker(app.clone(), Arc::downgrade(&inner));
        Ok(Self {
            inner,
            provider_lock: Mutex::new(()),
            model_probes: Mutex::new(HashMap::new()),
        })
    }

    #[cfg(all(feature = "agent-bench", debug_assertions))]
    pub(crate) fn lock_prefs_for_bench(&self) -> AgentEfficiencyPrefs {
        self.lock().efficiency.clone()
    }

    pub fn flush_transcripts(&self) {
        let state = self.lock();
        state.store.flush_streaming(None);
    }

    #[cfg(all(feature = "agent-bench", debug_assertions))]
    pub fn new_for_bench(app: &AppHandle, data_dir: std::path::PathBuf) -> Result<Self, String> {
        Self::new_at(app, data_dir)
    }

    #[cfg(all(feature = "agent-bench", debug_assertions))]
    pub(crate) fn bench_disable_notifications(&self) {
        self.lock().notify_enabled = false;
    }

    pub(crate) fn providers_snapshot(&self) -> Vec<AgentProviderInstance> {
        self.lock().providers.clone()
    }

    pub(crate) fn codex_client(&self) -> Option<CodexClient> {
        self.lock()
            .runtime
            .as_ref()
            .and_then(ProviderRuntime::codex_client)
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
            let state = inner.lock_or_recover();
            for (thread_id, item) in state.store.stream_tick() {
                events::emit_item(&app, &thread_id, &item);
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

#[cfg(test)]
mod index_tests {
    use super::*;

    #[test]
    fn skips_only_entries_that_do_not_deserialize() {
        let mut warnings = Vec::new();
        let statuses = parse_index_entries::<UiStatus>(
            "threads.json",
            vec![json!("idle"), json!("not-a-status"), json!("working")],
            &mut warnings,
        );
        assert_eq!(statuses, vec![UiStatus::Idle, UiStatus::Working]);
        assert_eq!(warnings.len(), 1);
        assert!(warnings[0].contains("threads.json entry 1"));
    }

    #[test]
    #[ignore = "perf benchmark"]
    fn perf_agent_long_transcript_open() {
        let root = std::env::var("ARC_PERF_AGENT_ROOT")
            .expect("ARC_PERF_AGENT_ROOT must point to the agent fixture");
        let mut samples = crate::perf::PerfSamples::new();
        for _ in 0..9 {
            let store = AgentStore::new(std::path::PathBuf::from(&root)).unwrap();
            let mut state = load_initial_state(store).unwrap();
            let thread_id = state
                .threads
                .iter()
                .max_by_key(|thread| {
                    std::fs::metadata(
                        std::path::PathBuf::from(&root)
                            .join("threads")
                            .join(format!("{}.jsonl", thread.id)),
                    )
                    .map(|metadata| metadata.len())
                    .unwrap_or(0)
                })
                .map(|thread| thread.id.clone())
                .unwrap();
            samples.time(|| {
                ensure_thread_loaded(&mut state, &thread_id);
                std::hint::black_box(state.items.get(&thread_id).map(Vec::len));
            });
        }
        samples.report(
            "agents",
            "open large transcript",
            "src-tauri/src/agent/manager/state.rs ensure_thread_loaded + fold_records (hash index)",
            2,
            7,
        );
    }

    #[test]
    #[ignore = "perf benchmark"]
    fn perf_agent_startup_and_thread_list() {
        let root = std::env::var("ARC_PERF_AGENT_ROOT")
            .expect("ARC_PERF_AGENT_ROOT must point to the agent fixture");
        let mut samples = crate::perf::PerfSamples::new();
        for _ in 0..9 {
            let store = AgentStore::new(std::path::PathBuf::from(&root)).unwrap();
            samples.time(|| {
                let state = load_initial_state(store).unwrap();
                let manager = AgentManager {
                    inner: Arc::new(Mutex::new(state)),
                    provider_lock: Mutex::new(()),
                    model_probes: Mutex::new(HashMap::new()),
                };
                std::hint::black_box(local_agent_thread_list(&manager, None));
            });
        }
        samples.report(
            "agents",
            "startup + thread list",
            "src-tauri/src/agent/manager/mod.rs load_initial_state + local_agent_thread_list",
            2,
            7,
        );
    }
}
