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
use super::codex::{self, CodexClient};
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

const ACTIVE_RUN_STATES: [&str; 3] = ["starting", "running", "waiting"];
const DETECT_CACHE_TTL: Duration = Duration::from_secs(2);

static RUNTIME_GENERATION: AtomicU64 = AtomicU64::new(1);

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
    reader: JoinHandle<()>,
    version: String,
    binary: String,
    managed_id: Option<u64>,
    started_at: String,
}

struct AcpRuntime {
    generation: u64,
    client: AcpClient,
    child: Child,
    reader: JoinHandle<()>,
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

fn next_runtime_generation() -> u64 {
    RUNTIME_GENERATION.fetch_add(1, Ordering::Relaxed)
}

/// Takes the runtime only when it is the one the calling reader was started for,
/// so a stale reader cannot tear down a newer runtime.
fn take_current<T>(
    slot: &mut Option<T>,
    generation: u64,
    generation_of: impl Fn(&T) -> u64,
) -> Option<T> {
    slot.take_if(|runtime| generation_of(runtime) == generation)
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

fn active_run(status: &str) -> bool {
    ACTIVE_RUN_STATES.contains(&status)
}

fn trim_items(items: &mut Vec<AgentItem>) {
    if items.len() > 2000 {
        let excess = items.len() - 2000;
        items.drain(0..excess);
    }
}

fn fold_records(state: &mut AgentState, thread_id: &str, records: Vec<AgentRecord>) {
    let mut items = state.items.remove(thread_id).unwrap_or_default();
    for record in records {
        match record {
            AgentRecord::Run { run } => {
                state.runs.insert(run.id.clone(), run);
            }
            AgentRecord::Item { item } => {
                if let Some(existing) = items.iter_mut().find(|entry| entry.id == item.id) {
                    *existing = item;
                } else {
                    items.push(item);
                }
            }
            AgentRecord::ItemPatch { id, patch } => {
                if let Some(item) = items.iter_mut().find(|entry| entry.id == id) {
                    apply_item_patch(item, &patch);
                }
            }
            AgentRecord::Approval { approval } => {
                state.approvals.insert(approval.id.clone(), approval);
            }
            AgentRecord::ApprovalResolved {
                approval_id,
                decision,
            } => {
                if let Some(approval) = state.approvals.get_mut(&approval_id) {
                    approval.decision = Some(decision);
                    approval.resolved_at = Some(iso_now());
                }
            }
            AgentRecord::Question { question } => {
                state.questions.insert(question.id.clone(), question);
            }
            AgentRecord::QuestionResolved {
                question_id,
                status,
            } => {
                if let Some(question) = state.questions.get_mut(&question_id) {
                    question.status = status;
                }
            }
            AgentRecord::Subagent { subagent } => {
                state
                    .subagent_parent
                    .insert(subagent.id.clone(), subagent.thread_id.clone());
                state.subagents.insert(subagent.id.clone(), subagent);
            }
        }
    }
    trim_items(&mut items);
    state.items.insert(thread_id.to_string(), items);
    state.loaded_threads.insert(thread_id.to_string());
}

fn thread_has_messages(state: &AgentState, thread_id: &str) -> bool {
    state
        .items
        .get(thread_id)
        .map(|items| !items.is_empty())
        .unwrap_or(false)
}

fn ensure_thread_loaded(state: &mut AgentState, thread_id: &str) {
    if state.loaded_threads.contains(thread_id) {
        return;
    }
    match state.store.read_records(thread_id) {
        Ok(records) => {
            if let Err(error) = state.store.compact_thread(thread_id, &records) {
                eprintln!("[agent] event=transcript_compaction_failed error={error}");
            }
            fold_records(state, thread_id, records)
        }
        Err(error) => {
            state.warnings.push(error);
            state.loaded_threads.insert(thread_id.to_string());
            state.items.entry(thread_id.to_string()).or_default();
        }
    }
}

struct Purged {
    worktree: Option<String>,
    native_session: Option<String>,
}

/// Drops a thread and everything keyed to it from memory. The caller saves the
/// indexes and then deletes the transcript file.
fn purge_thread(state: &mut AgentState, thread_id: &str) -> Purged {
    let thread = thread_index(state, thread_id).map(|index| state.threads.remove(index));
    state.runs.retain(|_, run| run.thread_id != thread_id);
    state.items.remove(thread_id);
    state.loaded_threads.remove(thread_id);
    state.acp_sessions.remove(thread_id);
    state.acp_segments.remove(thread_id);
    let approval_ids: Vec<String> = state
        .approvals
        .values()
        .filter(|approval| approval.thread_id == thread_id)
        .map(|approval| approval.id.clone())
        .collect();
    for id in &approval_ids {
        state.approvals.remove(id);
        state.acp_requests.remove(id);
        state.codex_requests.remove(id);
    }
    let question_ids: Vec<String> = state
        .questions
        .values()
        .filter(|question| question.thread_id == thread_id)
        .map(|question| question.id.clone())
        .collect();
    for id in &question_ids {
        state.questions.remove(id);
        state.acp_questions.remove(id);
        state.codex_questions.remove(id);
    }
    state
        .subagents
        .retain(|_, subagent| subagent.thread_id != thread_id);
    state
        .subagent_parent
        .retain(|_, parent| parent != thread_id);
    Purged {
        worktree: thread
            .as_ref()
            .and_then(|thread| thread.worktree_path.clone()),
        native_session: thread.and_then(|thread| thread.native_session_id),
    }
}

fn save_projects(state: &AgentState) -> Result<(), String> {
    state.store.write_index(
        "projects.json",
        &ProjectsIndex {
            version: INDEX_VERSION,
            projects: state.projects.clone(),
        },
    )
}

fn save_providers(state: &AgentState) -> Result<(), String> {
    state.store.write_index(
        "providers.json",
        &ProvidersIndex {
            version: INDEX_VERSION,
            providers: state.providers.clone(),
        },
    )
}

fn save_threads(state: &AgentState) -> Result<(), String> {
    state.store.write_index(
        "threads.json",
        &ThreadsIndex {
            version: INDEX_VERSION,
            threads: state.threads.clone(),
        },
    )
}

fn save_model_cache(state: &AgentState) {
    let index = ModelCacheIndex {
        version: INDEX_VERSION,
        providers: state.model_cache.clone(),
    };
    if let Err(error) = state.store.write_index(MODEL_CACHE_FILE, &index) {
        eprintln!("[agent] event=model_cache_write_failed error={error}");
    }
}

fn cache_models(
    state: &mut AgentState,
    provider_id: &str,
    version: &str,
    binary: &str,
    models: &[AgentModel],
) {
    if models.is_empty() {
        return;
    }
    if state.model_cache.get(provider_id).is_some_and(|entry| {
        entry.version == version && entry.binary == binary && entry.models == models
    }) {
        return;
    }
    state.model_cache.insert(
        provider_id.to_string(),
        ModelCacheEntry {
            version: version.to_string(),
            binary: binary.to_string(),
            fetched_at: iso_now(),
            models: models.to_vec(),
        },
    );
    save_model_cache(state);
}

fn drop_stale_model_cache(state: &mut AgentState, provider_id: &str, version: &str) {
    if state
        .model_cache
        .get(provider_id)
        .is_some_and(|entry| entry.version != version)
    {
        state.model_cache.remove(provider_id);
        save_model_cache(state);
    }
}

fn cached_models(state: &AgentState, provider_id: &str) -> Option<Vec<AgentModel>> {
    state
        .model_cache
        .get(provider_id)
        .filter(|entry| !entry.models.is_empty())
        .map(|entry| entry.models.clone())
}

fn running_version(state: &AgentState) -> (String, String) {
    if let Some(runtime) = state.acp.as_ref() {
        return (runtime.version.clone(), runtime.binary.clone());
    }
    if let Some(runtime) = state.codex.as_ref() {
        return (runtime.version.clone(), runtime.binary.clone());
    }
    if let Some(server) = state.server.as_ref() {
        return (server.version.clone(), server.binary.clone());
    }
    (String::new(), String::new())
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

fn seed_providers(providers: &mut Vec<AgentProviderInstance>) {
    for (driver, id, label) in [
        ("opencode", "opencode-default", "OpenCode"),
        ("codex", "codex-default", "Codex"),
        ("claude", "claude-default", "Claude"),
        ("cursor", "cursor-default", "Cursor"),
        ("grok", "grok-default", "Grok"),
        ("antigravity", "antigravity-default", "Antigravity"),
        ("muse-code", "muse-code-default", "Muse Code"),
        ("pi", "pi-default", "Pi"),
        ("freepi", "freepi-default", "FreePi"),
        ("freebuff", "freebuff-default", "Freebuff"),
    ] {
        if !providers.iter().any(|provider| provider.driver == driver) {
            providers.push(AgentProviderInstance {
                id: id.to_string(),
                driver: driver.to_string(),
                label: label.to_string(),
                kind: String::new(),
                binary_path: None,
                config_dir: None,
                created_at: iso_now(),
            });
        }
    }
    for provider in providers.iter_mut() {
        provider.kind = provider_kind(&provider.driver).to_string();
    }
}

pub fn provider_kind(driver: &str) -> &'static str {
    if is_terminal_driver(driver) {
        "terminal"
    } else {
        "protocol"
    }
}

fn is_terminal_driver(driver: &str) -> bool {
    matches!(driver, "freepi" | "freebuff")
}

fn terminal_binary(driver: &str) -> Option<&'static str> {
    if !is_terminal_driver(driver) {
        return None;
    }
    catalog::recipe(driver).map(|recipe| recipe.binaries[0])
}

fn detect_provider(
    recipe: &catalog::ProviderRecipe,
    binary_path: Option<&str>,
    finder: &dyn Fn(&str) -> Option<std::path::PathBuf>,
) -> catalog::Detection {
    catalog::detect(recipe, binary_path, crate::resolve_executable_path, finder)
}

fn missing_provider_error(
    label: &str,
    binary_path: Option<&str>,
    detection: &catalog::Detection,
) -> String {
    if let Some(path) = binary_path.map(str::trim).filter(|path| !path.is_empty()) {
        if detection.launch.is_none() {
            return format!("Configured {label} binary was not found: {path}");
        }
    }
    if detection.launch.is_some() {
        let binaries = detection
            .missing
            .iter()
            .map(|binary| format!("`{binary}`"))
            .collect::<Vec<_>>()
            .join(", ");
        return format!(
            "{label} needs {binaries}, which was not found. Install it, then try again."
        );
    }
    let binary = detection
        .missing
        .first()
        .map(String::as_str)
        .unwrap_or(label);
    format!(
        "{binary} was not found. Install {label}, or set its binary path in the provider instance."
    )
}

fn terminal_launch_args(driver: &str, resume: bool) -> Vec<&'static str> {
    if resume && is_terminal_driver(driver) {
        vec!["--continue"]
    } else {
        Vec::new()
    }
}

fn shell_quote_unix(value: &str) -> String {
    format!("'{}'", value.replace('\'', "'\\''"))
}

fn shell_quote(value: &str) -> String {
    if cfg!(target_os = "windows") {
        format!("\"{value}\"")
    } else {
        shell_quote_unix(value)
    }
}

fn terminal_command(binary: &str, args: &[&str]) -> String {
    let mut command = shell_quote(binary);
    for arg in args {
        command.push(' ');
        command.push_str(arg);
    }
    command
}

fn provider_for_thread<'a>(
    state: &'a AgentState,
    thread: &AgentThread,
) -> Option<&'a AgentProviderInstance> {
    state
        .providers
        .iter()
        .find(|provider| provider.id == thread.provider_instance_id)
}

fn provider_is_terminal(state: &AgentState, provider_id: &str) -> bool {
    state
        .providers
        .iter()
        .find(|provider| provider.id == provider_id)
        .map(|provider| is_terminal_driver(&provider.driver))
        .unwrap_or(false)
}

fn terminal_start_error(provider: &AgentProviderInstance) -> Option<String> {
    is_terminal_driver(&provider.driver).then(|| {
        format!(
            "{} runs in the chat terminal and has no background provider.",
            provider.label
        )
    })
}

fn terminal_switch_error(
    has_items: bool,
    from: Option<&AgentProviderInstance>,
    to: &AgentProviderInstance,
) -> Option<String> {
    if !has_items {
        return None;
    }
    let from_terminal = from
        .map(|provider| is_terminal_driver(&provider.driver))
        .unwrap_or(false);
    if !from_terminal && !is_terminal_driver(&to.driver) {
        return None;
    }
    Some(format!("Start a new chat to use {}.", to.label))
}

fn resolve_start_provider(
    state: &AgentState,
    requested: Option<&str>,
) -> Result<AgentProviderInstance, String> {
    let provider = match requested {
        Some(id) => state.providers.iter().find(|provider| provider.id == id),
        None => state
            .providers
            .iter()
            .find(|provider| !is_terminal_driver(&provider.driver)),
    }
    .cloned()
    .ok_or_else(|| "Provider instance not found.".to_string())?;
    if let Some(error) = terminal_start_error(&provider) {
        return Err(error);
    }
    Ok(provider)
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

fn simplify_stored_path(path: &str) -> String {
    dunce::simplified(Path::new(path))
        .to_string_lossy()
        .into_owned()
}

fn normalize_stored_paths(
    projects: &mut Vec<AgentProject>,
    threads: &mut [AgentThread],
    simplify: impl Fn(&str) -> String,
) -> bool {
    let mut changed = false;
    let mut merged: Vec<AgentProject> = Vec::with_capacity(projects.len());
    let mut remapped: HashMap<String, String> = HashMap::new();
    for mut project in projects.drain(..) {
        let path = simplify(&project.path);
        if path != project.path {
            if project.name == project.path {
                project.name = path.clone();
            }
            project.path = path;
            changed = true;
        }
        if let Some(kept) = merged.iter_mut().find(|kept| kept.path == project.path) {
            kept.trusted |= project.trusted;
            if project.updated_at > kept.updated_at {
                kept.updated_at = project.updated_at.clone();
            }
            remapped.insert(project.id, kept.id.clone());
            changed = true;
        } else {
            merged.push(project);
        }
    }
    *projects = merged;
    for thread in threads {
        if let Some(kept) = remapped.get(&thread.project_id) {
            thread.project_id = kept.clone();
        }
        if let Some(worktree) = thread.worktree_path.as_mut() {
            let path = simplify(worktree);
            if path != *worktree {
                *worktree = path;
                changed = true;
            }
        }
    }
    changed
}

fn repair_all(state: &mut AgentState) -> Result<(), String> {
    if normalize_stored_paths(
        &mut state.projects,
        &mut state.threads,
        simplify_stored_path,
    ) {
        save_projects(state)?;
    }
    let thread_ids: Vec<String> = state
        .threads
        .iter()
        .map(|thread| thread.id.clone())
        .collect();
    let mut records: Vec<(String, Vec<AgentRecord>)> = Vec::new();
    for thread_id in &thread_ids {
        ensure_thread_loaded(state, thread_id);
    }
    let now = iso_now();
    let stale: Vec<AgentSubagent> = state
        .subagents
        .values()
        .filter(|subagent| matches!(subagent.status.as_str(), "starting" | "running" | "waiting"))
        .cloned()
        .collect();
    for subagent in stale {
        let next = AgentSubagent {
            status: "unknown".to_string(),
            last_activity: Some("Disconnected".to_string()),
            updated_at: now.clone(),
            ..subagent
        };
        state.subagents.insert(next.id.clone(), next.clone());
        let thread_id = next.thread_id.clone();
        state
            .store
            .append_record(&thread_id, &AgentRecord::Subagent { subagent: next })?;
    }
    for thread in &mut state.threads {
        let thread_records =
            recovery::repair_thread(thread, &mut state.runs, &mut state.approvals, &iso_now());
        if !thread_records.is_empty() {
            records.push((thread.id.clone(), thread_records));
        }
    }
    for (thread_id, thread_records) in records {
        for record in thread_records {
            state.store.append_record(&thread_id, &record)?;
        }
    }
    save_threads(state)
}

fn project_path(state: &AgentState, project_id: &str) -> Option<String> {
    state
        .projects
        .iter()
        .find(|project| project.id == project_id)
        .map(|project| project.path.clone())
}

fn thread_working_path(state: &AgentState, thread: &AgentThread) -> Option<String> {
    if let Some(path) = thread.worktree_path.as_deref() {
        return Path::new(path).is_dir().then(|| path.to_string());
    }
    project_path(state, &thread.project_id)
}

fn create_worktree(project: &str, root: &Path, thread_id: &str) -> Option<String> {
    let inside = crate::git_command()
        .arg("-C")
        .arg(project)
        .args(["rev-parse", "--is-inside-work-tree"])
        .output()
        .ok()?;
    if !inside.status.success() || String::from_utf8_lossy(&inside.stdout).trim() != "true" {
        return None;
    }
    fs::create_dir_all(root).ok()?;
    let path = root.join(thread_id);
    let path_string = path.to_string_lossy().into_owned();
    let mut command = crate::git_command();
    command.arg("-C").arg(project);
    if cfg!(windows) {
        command.args(["-c", "core.longpaths=true"]);
    }
    let created = command
        .args(["worktree", "add", "--detach", &path_string, "HEAD"])
        .output()
        .ok()?;
    if !created.status.success() {
        let reason = provider_process::last_stderr_line(&String::from_utf8_lossy(&created.stderr))
            .unwrap_or_else(|| "unknown error".to_string());
        eprintln!("[agent] event=worktree_failed error={reason}");
        let _ = crate::git_command()
            .arg("-C")
            .arg(project)
            .args(["worktree", "remove", "--force", &path_string])
            .output();
        return None;
    }
    Some(path_string)
}

fn remove_worktree(project: &str, path: &str) {
    if !Path::new(path).exists() {
        return;
    }
    let _ = crate::git_command()
        .arg("-C")
        .arg(project)
        .args(["worktree", "remove", "--force", path])
        .output();
    let _ = crate::git_command()
        .arg("-C")
        .arg(project)
        .args(["worktree", "prune"])
        .output();
}

fn project_trusted(state: &AgentState, project_id: &str) -> bool {
    state
        .projects
        .iter()
        .find(|project| project.id == project_id)
        .map(|project| project.trusted)
        .unwrap_or(false)
}

fn thread_index(state: &AgentState, thread_id: &str) -> Option<usize> {
    state
        .threads
        .iter()
        .position(|thread| thread.id == thread_id)
}

fn active_run_id(state: &AgentState, thread_id: &str) -> Option<String> {
    state
        .runs
        .values()
        .filter(|run| run.thread_id == thread_id && active_run(run.status.as_str()))
        .max_by_key(|run| run.started_at.clone())
        .map(|run| run.id.clone())
}

fn provider_status(state: &AgentState) -> ProviderStatus {
    let active_id = state
        .active_provider
        .clone()
        .or_else(|| state.providers.first().map(|provider| provider.id.clone()))
        .unwrap_or_default();
    let driver = state
        .providers
        .iter()
        .find(|provider| provider.id == active_id)
        .map(|provider| provider.driver.clone())
        .unwrap_or_else(|| "opencode".to_string());
    let (running, version, binary, started_at) = if let Some(acp) = state.acp.as_ref() {
        (
            true,
            Some(acp.version.clone()),
            Some(acp.binary.clone()),
            Some(acp.started_at.clone()),
        )
    } else if let Some(codex) = state.codex.as_ref() {
        (
            true,
            Some(codex.version.clone()),
            Some(codex.binary.clone()),
            Some(codex.started_at.clone()),
        )
    } else if let Some(server) = state.server.as_ref() {
        (
            true,
            Some(server.version.clone()),
            Some(server.binary.clone()),
            Some(server.started_at.clone()),
        )
    } else {
        (false, None, None, None)
    };
    ProviderStatus {
        instance_id: active_id,
        driver,
        running,
        version,
        binary_path: binary,
        error: None,
        active_runs: state
            .runs
            .values()
            .filter(|run| active_run(run.status.as_str()))
            .count(),
        started_at,
    }
}

fn status_payload(state: &AgentState, error: Option<String>) -> ProviderStatus {
    let mut status = provider_status(state);
    status.error = error;
    status
}

#[tauri::command]
pub fn agent_project_list(state: State<'_, AgentManager>) -> Vec<AgentProject> {
    state.lock().projects.clone()
}

#[tauri::command]
pub fn agent_notification_prefs_set(state: State<'_, AgentManager>, enabled: bool) {
    state.lock().notify_enabled = enabled;
}

#[tauri::command]
pub fn agent_active_thread_set(state: State<'_, AgentManager>, thread_id: Option<String>) {
    state.lock().active_thread = thread_id;
}

#[tauri::command]
pub fn agent_notification_test(app: AppHandle) -> Result<(), String> {
    notify::show_test(&app)
}

#[tauri::command(async)]
pub async fn agent_project_pick(app: AppHandle) -> Result<Option<String>, String> {
    let dialog = app.dialog().file().set_title("Add project to Agents");
    let folder = if let Some(window) = app.get_webview_window("main") {
        dialog.set_parent(&window).blocking_pick_folder()
    } else {
        dialog.blocking_pick_folder()
    };
    folder
        .map(|folder| {
            folder
                .into_path()
                .map(|path| path.to_string_lossy().into_owned())
                .map_err(|error| error.to_string())
        })
        .transpose()
}

#[tauri::command(async)]
pub async fn agent_project_add(
    app: AppHandle,
    state: State<'_, AgentManager>,
    path: String,
) -> Result<AgentProject, String> {
    let trimmed = path.trim();
    if trimmed.is_empty() {
        return Err("A project path is required.".to_string());
    }
    let canonical = dunce::canonicalize(trimmed)
        .map_err(|error| format!("Could not resolve project path: {error}"))?;
    if !canonical.is_dir() {
        return Err("The selected path is not a directory.".to_string());
    }
    let canonical_path = canonical.to_string_lossy().into_owned();
    let mut state = state.lock();
    if let Some(existing) = state
        .projects
        .iter()
        .find(|project| project.path == canonical_path)
    {
        return Ok(existing.clone());
    }
    let name = canonical
        .file_name()
        .map(|value| value.to_string_lossy().into_owned())
        .filter(|value| !value.is_empty())
        .unwrap_or_else(|| canonical_path.clone());
    let now = iso_now();
    let project = AgentProject {
        id: new_id("project"),
        path: canonical_path,
        name,
        trusted: false,
        created_at: now.clone(),
        updated_at: now,
    };
    state.projects.push(project.clone());
    save_projects(&state)?;
    if let (Some(api), Some(stop), Some(sender)) = (
        state
            .server
            .as_ref()
            .map(|server| opencode::Api::new(server.port, &server.password, &server.version)),
        state.event_stop.clone(),
        state.event_sender.clone(),
    ) {
        spawn_project_stream(&mut state, &api, &stop, &sender, project.path.clone());
    }
    events::emit(&app, events::NOTICE, json!({ "kind": "projects" }));
    Ok(project)
}

#[tauri::command(async)]
pub async fn agent_project_remove(
    app: AppHandle,
    state: State<'_, AgentManager>,
    project_id: String,
) -> Result<(), String> {
    let mut state = state.lock();
    let project_path_value = project_path(&state, &project_id);
    let thread_ids: Vec<String> = state
        .threads
        .iter()
        .filter(|thread| thread.project_id == project_id)
        .map(|thread| thread.id.clone())
        .collect();
    let worktrees: Vec<String> = state
        .threads
        .iter()
        .filter(|thread| thread.project_id == project_id)
        .filter_map(|thread| thread.worktree_path.clone())
        .collect();
    let has_active = state
        .runs
        .values()
        .any(|run| thread_ids.contains(&run.thread_id) && active_run(run.status.as_str()));
    if has_active {
        return Err("Stop the running agent before removing this project.".to_string());
    }
    state.projects.retain(|project| project.id != project_id);
    for thread_id in &thread_ids {
        purge_thread(&mut state, thread_id);
    }
    if let Some(project) = project_path_value.as_deref() {
        stop_project_stream(&mut state, project);
        for worktree in &worktrees {
            stop_project_stream(&mut state, worktree);
        }
    }
    save_projects(&state)?;
    save_threads(&state)?;
    for thread_id in &thread_ids {
        let _ = state.store.delete_thread_file(thread_id);
    }
    drop(state);
    if let Some(project) = project_path_value {
        for worktree in worktrees {
            remove_worktree(&project, &worktree);
        }
    }
    events::emit(&app, events::NOTICE, json!({ "kind": "projects" }));
    Ok(())
}

#[tauri::command(async)]
pub async fn agent_project_set_trust(
    app: AppHandle,
    state: State<'_, AgentManager>,
    project_id: String,
    trusted: bool,
) -> Result<AgentProject, String> {
    let mut state = state.lock();
    let project = state
        .projects
        .iter_mut()
        .find(|project| project.id == project_id)
        .ok_or_else(|| "Project not found.".to_string())?;
    project.trusted = trusted;
    project.updated_at = iso_now();
    let result = project.clone();
    save_projects(&state)?;
    events::emit(&app, events::NOTICE, json!({ "kind": "projects" }));
    Ok(result)
}

#[tauri::command]
pub fn agent_provider_list(state: State<'_, AgentManager>) -> Vec<AgentProviderInstance> {
    state
        .lock()
        .providers
        .iter()
        .cloned()
        .map(|mut provider| {
            provider.kind = provider_kind(&provider.driver).to_string();
            provider
        })
        .collect()
}

#[tauri::command]
pub fn agent_thread_list(
    state: State<'_, AgentManager>,
    project_id: Option<String>,
) -> Vec<AgentThreadSummary> {
    let mut state = state.lock();
    let thread_ids: Vec<String> = state
        .threads
        .iter()
        .map(|thread| thread.id.clone())
        .collect();
    for thread_id in &thread_ids {
        ensure_thread_loaded(&mut state, thread_id);
    }
    let mut threads: Vec<AgentThreadSummary> = state
        .threads
        .iter()
        .filter(|thread| {
            project_id
                .as_ref()
                .map(|id| thread.project_id == *id)
                .unwrap_or(true)
        })
        .map(|thread| {
            let mut summary = AgentThreadSummary::from(thread);
            summary.has_messages = thread_has_messages(&state, &thread.id);
            summary.subagents = subagent_summaries(&state, &thread.id);
            summary
        })
        .collect();
    threads.sort_by(|a, b| b.updated_at.cmp(&a.updated_at));
    threads
}

#[tauri::command(async)]
pub async fn agent_thread_create(
    app: AppHandle,
    state: State<'_, AgentManager>,
    project_id: String,
    provider_instance_id: String,
    model: Option<AgentModelRef>,
) -> Result<AgentThread, String> {
    let manager = state;
    let mut state = manager.lock();
    if !project_trusted(&state, &project_id) {
        return Err("Grant trust to this project before creating a chat.".to_string());
    }
    if !state
        .providers
        .iter()
        .any(|provider| provider.id == provider_instance_id)
    {
        return Err("Provider instance not found.".to_string());
    }
    let has_empty_chat = state
        .threads
        .iter()
        .filter(|thread| thread.project_id == project_id)
        .any(|thread| !thread_has_messages(&state, &thread.id));
    if has_empty_chat {
        return Err("Send a message in your empty chat before creating a new one.".to_string());
    }
    let now = iso_now();
    let thread_id = new_id("thread");
    let existing_chats = state
        .threads
        .iter()
        .filter(|thread| thread.project_id == project_id && thread.archived_at.is_none())
        .count();
    let project = project_path(&state, &project_id);
    let worktree_root = state.store.root().join("worktrees");
    let thread = AgentThread {
        id: thread_id,
        project_id,
        provider_instance_id,
        title: "New chat".to_string(),
        model,
        permission_mode: PERMISSION_MODE_SUPERVISED.to_string(),
        native_session_id: None,
        worktree_path: None,
        handoff_pending: false,
        ui_status: "idle".to_string(),
        created_at: now.clone(),
        updated_at: now,
        last_visited_at: None,
        archived_at: None,
        pinned_at: None,
        context_usage: None,
    };
    state.threads.push(thread.clone());
    state.items.insert(thread.id.clone(), Vec::new());
    state.loaded_threads.insert(thread.id.clone());
    if let Err(error) = save_threads(&state) {
        state.threads.retain(|entry| entry.id != thread.id);
        state.items.remove(&thread.id);
        state.loaded_threads.remove(&thread.id);
        return Err(error);
    }
    drop(state);
    let Some(project) = project else {
        events::emit(&app, events::THREAD_UPDATED, &thread);
        return Ok(thread);
    };
    if existing_chats == 0 {
        events::emit(&app, events::THREAD_UPDATED, &thread);
        return Ok(thread);
    }
    let Some(worktree) = create_worktree(&project, &worktree_root, &thread.id) else {
        events::emit(&app, events::THREAD_UPDATED, &thread);
        return Ok(thread);
    };
    let mut state = manager.lock();
    let Some(index) = state.threads.iter().position(|entry| entry.id == thread.id) else {
        drop(state);
        remove_worktree(&project, &worktree);
        return Err("Chat was removed while creating its worktree.".to_string());
    };
    state.threads[index].worktree_path = Some(worktree.clone());
    let result = state.threads[index].clone();
    if let Err(error) = save_threads(&state) {
        state.threads[index].worktree_path = None;
        drop(state);
        remove_worktree(&project, &worktree);
        return Err(error);
    }
    if let (Some(api), Some(stop), Some(sender)) = (
        state
            .server
            .as_ref()
            .map(|server| opencode::Api::new(server.port, &server.password, &server.version)),
        state.event_stop.clone(),
        state.event_sender.clone(),
    ) {
        spawn_project_stream(&mut state, &api, &stop, &sender, worktree);
    }
    drop(state);
    events::emit(&app, events::THREAD_UPDATED, &result);
    Ok(result)
}

#[tauri::command(async)]
pub async fn agent_thread_open(
    app: AppHandle,
    state: State<'_, AgentManager>,
    thread_id: String,
) -> Result<AgentThreadDetail, String> {
    let (thread, index) = {
        let mut state = state.lock();
        let index =
            thread_index(&state, &thread_id).ok_or_else(|| "Chat not found.".to_string())?;
        ensure_thread_loaded(&mut state, &thread_id);
        state.threads[index].last_visited_at = Some(iso_now());
        save_threads(&state)?;
        (state.threads[index].clone(), index)
    };
    backfill_opencode_subagents(&app, &state.inner.clone(), &thread);
    let mut state = state.lock();
    ensure_thread_loaded(&mut state, &thread_id);
    if index < state.threads.len() && state.threads[index].id == thread_id {
        state.threads[index].last_visited_at = thread.last_visited_at.clone();
    }
    let thread = state
        .threads
        .iter()
        .find(|entry| entry.id == thread_id)
        .cloned()
        .unwrap_or(thread);
    let mut runs: Vec<AgentRun> = state
        .runs
        .values()
        .filter(|run| run.thread_id == thread_id)
        .cloned()
        .collect();
    runs.sort_by(|a, b| a.started_at.cmp(&b.started_at));
    let items = state.items.get(&thread_id).cloned().unwrap_or_default();
    let mut approvals: Vec<AgentApproval> = state
        .approvals
        .values()
        .filter(|approval| approval.thread_id == thread_id)
        .cloned()
        .collect();
    approvals.sort_by(|a, b| a.created_at.cmp(&b.created_at));
    let mut questions: Vec<AgentQuestion> = state
        .questions
        .values()
        .filter(|question| question.thread_id == thread_id)
        .cloned()
        .collect();
    questions.sort_by(|a, b| a.created_at.cmp(&b.created_at));
    let mut subagents: Vec<AgentSubagent> = state
        .subagents
        .values()
        .filter(|subagent| subagent.thread_id == thread_id)
        .cloned()
        .collect();
    subagents.sort_by(|a, b| a.updated_at.cmp(&b.updated_at));
    events::emit(&app, events::THREAD_UPDATED, &thread);
    Ok(AgentThreadDetail {
        thread,
        runs,
        items,
        approvals,
        questions,
        subagents,
    })
}

#[tauri::command]
pub fn agent_subagent_open(
    state: State<'_, AgentManager>,
    subagent_id: String,
) -> Result<AgentSubagentDetail, String> {
    let mut state = state.lock();
    let subagent = state
        .subagents
        .get(&subagent_id)
        .cloned()
        .ok_or_else(|| "Subagent not found.".to_string())?;
    ensure_thread_loaded(&mut state, &subagent.thread_id);
    let items = state
        .items
        .get(&subagent.thread_id)
        .map(|items| {
            items
                .iter()
                .filter(|item| item.subagent_id.as_deref() == Some(subagent.id.as_str()))
                .cloned()
                .collect()
        })
        .unwrap_or_default();
    Ok(AgentSubagentDetail { subagent, items })
}

#[tauri::command(async)]
pub async fn agent_thread_rename(
    app: AppHandle,
    state: State<'_, AgentManager>,
    thread_id: String,
    title: String,
) -> Result<(), String> {
    let title = title.trim();
    if title.is_empty() {
        return Err("A chat title is required.".to_string());
    }
    let mut state = state.lock();
    let index = thread_index(&state, &thread_id).ok_or_else(|| "Chat not found.".to_string())?;
    state.threads[index].title = title.chars().take(120).collect();
    state.threads[index].updated_at = iso_now();
    let thread = state.threads[index].clone();
    save_threads(&state)?;
    events::emit(&app, events::THREAD_UPDATED, &thread);
    Ok(())
}

#[tauri::command(async)]
pub async fn agent_thread_set_provider(
    app: AppHandle,
    state: State<'_, AgentManager>,
    thread_id: String,
    provider_instance_id: String,
) -> Result<AgentThread, String> {
    let mut state = state.lock();
    let target = state
        .providers
        .iter()
        .find(|provider| provider.id == provider_instance_id)
        .cloned()
        .ok_or_else(|| "Provider instance not found.".to_string())?;
    let index = thread_index(&state, &thread_id).ok_or_else(|| "Chat not found.".to_string())?;
    if state.threads[index].provider_instance_id == provider_instance_id {
        return Ok(state.threads[index].clone());
    }
    if active_run_id(&state, &thread_id).is_some() {
        return Err("Stop the running agent before switching providers.".to_string());
    }
    ensure_thread_loaded(&mut state, &thread_id);
    let has_items = thread_has_messages(&state, &thread_id);
    let current = provider_for_thread(&state, &state.threads[index]).cloned();
    if let Some(error) = terminal_switch_error(has_items, current.as_ref(), &target) {
        return Err(error);
    }
    state.threads[index].provider_instance_id = provider_instance_id.clone();
    state.threads[index].native_session_id = None;
    state.threads[index].model = None;
    state.threads[index].handoff_pending = true;
    state.threads[index].ui_status = "idle".to_string();
    state.threads[index].context_usage = None;
    state.threads[index].updated_at = iso_now();
    state.codex_loaded_threads.remove(&thread_id);
    state.acp_sessions.remove(&thread_id);
    let thread = state.threads[index].clone();
    save_threads(&state)?;
    events::emit(&app, events::THREAD_UPDATED, &thread);
    Ok(thread)
}

#[tauri::command(async)]
pub async fn agent_thread_set_model(
    app: AppHandle,
    state: State<'_, AgentManager>,
    thread_id: String,
    model: Option<AgentModelRef>,
) -> Result<AgentThread, String> {
    let mut state = state.lock();
    let index = thread_index(&state, &thread_id).ok_or_else(|| "Chat not found.".to_string())?;
    state.threads[index].model = model;
    state.threads[index].updated_at = iso_now();
    let thread = state.threads[index].clone();
    save_threads(&state)?;
    events::emit(&app, events::THREAD_UPDATED, &thread);
    Ok(thread)
}

#[tauri::command(async)]
pub async fn agent_thread_set_permission_mode(
    app: AppHandle,
    state: State<'_, AgentManager>,
    thread_id: String,
    mode: String,
) -> Result<AgentThread, String> {
    let mode = permissions::validate_mode(&mode)?.to_string();
    let mut state = state.lock();
    let index = thread_index(&state, &thread_id).ok_or_else(|| "Chat not found.".to_string())?;
    state.threads[index].permission_mode = mode;
    state.threads[index].updated_at = iso_now();
    let thread = state.threads[index].clone();
    save_threads(&state)?;
    events::emit(&app, events::THREAD_UPDATED, &thread);
    Ok(thread)
}

#[tauri::command(async)]
pub async fn agent_thread_archive(
    app: AppHandle,
    state: State<'_, AgentManager>,
    thread_id: String,
    archived: bool,
) -> Result<(), String> {
    let mut state = state.lock();
    let index = thread_index(&state, &thread_id).ok_or_else(|| "Chat not found.".to_string())?;
    state.threads[index].archived_at = archived.then(iso_now);
    state.threads[index].updated_at = iso_now();
    let thread = state.threads[index].clone();
    save_threads(&state)?;
    events::emit(&app, events::THREAD_UPDATED, &thread);
    Ok(())
}

#[tauri::command(async)]
pub async fn agent_thread_delete(
    app: AppHandle,
    state: State<'_, AgentManager>,
    thread_id: String,
) -> Result<(), String> {
    let mut state = state.lock();
    let index = thread_index(&state, &thread_id).ok_or_else(|| "Chat not found.".to_string())?;
    if state
        .runs
        .values()
        .any(|run| run.thread_id == thread_id && active_run(run.status.as_str()))
    {
        return Err("Stop the running agent before deleting this chat.".to_string());
    }
    let working = thread_working_path(&state, &state.threads[index]);
    let project = project_path(&state, &state.threads[index].project_id);
    let purged = purge_thread(&mut state, &thread_id);
    let remote_session = match (state.server.as_ref(), purged.native_session, working) {
        (Some(server), Some(native), Some(working)) => Some((
            opencode::Api::new(server.port, &server.password, &server.version),
            working,
            native,
        )),
        _ => None,
    };
    if let Some(worktree) = purged.worktree.as_deref() {
        stop_project_stream(&mut state, worktree);
    }
    save_threads(&state)?;
    let _ = state.store.delete_thread_file(&thread_id);
    drop(state);
    if let Some((api, working, native)) = remote_session {
        let _ = opencode::delete_session(&api, &working, &native);
    }
    if let (Some(project), Some(worktree)) = (project, purged.worktree) {
        remove_worktree(&project, &worktree);
    }
    events::emit(&app, events::NOTICE, json!({ "kind": "threads" }));
    Ok(())
}

#[derive(serde::Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct AgentTerminalLaunch {
    pub session_id: String,
    pub cwd: String,
    pub command: String,
    pub resumed: bool,
}

fn terminal_session_id(state: &AgentState, thread_id: &str) -> String {
    match state.terminal_generations.get(thread_id) {
        Some(generation) if *generation > 0 => format!("agent-terminal:{thread_id}:{generation}"),
        _ => format!("agent-terminal:{thread_id}"),
    }
}

#[tauri::command]
pub fn agent_terminal_session(
    state: State<'_, AgentManager>,
    thread_id: String,
    advance: Option<bool>,
) -> String {
    let mut state = state.lock();
    if advance.unwrap_or(false) {
        *state
            .terminal_generations
            .entry(thread_id.clone())
            .or_insert(0) += 1;
    }
    terminal_session_id(&state, &thread_id)
}

fn record_terminal_start(
    state: &mut AgentState,
    thread_id: &str,
    label: &str,
) -> Result<(AgentThread, AgentItem), String> {
    let index = thread_index(state, thread_id).ok_or_else(|| "Chat not found.".to_string())?;
    let now = iso_now();
    let item = AgentItem {
        id: new_id("info"),
        run_id: String::new(),
        kind: "info".to_string(),
        text: Some(format!("Started {label} in the terminal.")),
        reasoning: None,
        name: None,
        input: None,
        output: None,
        status: None,
        message: None,
        subagent_id: None,
        created_at: now.clone(),
    };
    state
        .store
        .append_record(thread_id, &AgentRecord::Item { item: item.clone() })?;
    state
        .items
        .entry(thread_id.to_string())
        .or_default()
        .push(item.clone());
    if state.threads[index].title == "New chat" {
        state.threads[index].title = format!("{label} session");
    }
    state.threads[index].updated_at = now;
    save_threads(state)?;
    Ok((state.threads[index].clone(), item))
}

#[tauri::command(async)]
pub async fn agent_terminal_launch(
    app: AppHandle,
    state: State<'_, AgentManager>,
    thread_id: String,
    fresh: Option<bool>,
) -> Result<AgentTerminalLaunch, String> {
    let (provider, cwd, resumed, session_id) = {
        let mut state = state.lock();
        let index =
            thread_index(&state, &thread_id).ok_or_else(|| "Chat not found.".to_string())?;
        let thread = state.threads[index].clone();
        if thread.archived_at.is_some() {
            return Err("Unarchive this chat before opening its terminal.".to_string());
        }
        if !project_trusted(&state, &thread.project_id) {
            return Err("Grant trust to this project before starting a terminal.".to_string());
        }
        let provider = provider_for_thread(&state, &thread)
            .cloned()
            .ok_or_else(|| "Provider instance not found.".to_string())?;
        if !is_terminal_driver(&provider.driver) {
            return Err(format!("{} does not run in a terminal.", provider.label));
        }
        let cwd = thread_working_path(&state, &thread).ok_or_else(|| {
            if thread.worktree_path.is_some() {
                "This chat's worktree folder is missing.".to_string()
            } else {
                "Project not found.".to_string()
            }
        })?;
        ensure_thread_loaded(&mut state, &thread_id);
        let resumed = thread_has_messages(&state, &thread_id);
        let session_id = terminal_session_id(&state, &thread_id);
        (provider, cwd, resumed, session_id)
    };
    let recipe = terminal_binary(&provider.driver)
        .and_then(|_| catalog::recipe(&provider.driver))
        .ok_or_else(|| format!("{} does not run in a terminal.", provider.label))?;
    let finder = crate::executable_finder();
    let detection = detect_provider(recipe, provider.binary_path.as_deref(), &finder);
    let binary = match detection.launch.as_ref() {
        Some(launch) if detection.missing.is_empty() => catalog::launch_path(launch).to_path_buf(),
        _ => {
            return Err(missing_provider_error(
                &provider.label,
                provider.binary_path.as_deref(),
                &detection,
            ))
        }
    };
    let args = terminal_launch_args(&provider.driver, resumed && !fresh.unwrap_or(false));
    let command = terminal_command(&binary.to_string_lossy(), &args);
    if !resumed {
        let mut state = state.lock();
        if !thread_has_messages(&state, &thread_id) {
            let (thread, item) = record_terminal_start(&mut state, &thread_id, &provider.label)?;
            drop(state);
            events::emit(&app, events::THREAD_UPDATED, &thread);
            events::emit(&app, events::ITEM_UPDATED, &item);
        }
    }
    Ok(AgentTerminalLaunch {
        session_id,
        cwd,
        command,
        resumed,
    })
}

fn detect_providers(manager: &AgentManager, refresh: bool) -> Vec<catalog::Availability> {
    if refresh {
        crate::refresh_tool_path();
    } else if let Some((computed, cached)) = manager.lock().availability.clone() {
        if computed.elapsed() < DETECT_CACHE_TTL {
            return cached;
        }
    }
    let started = Instant::now();
    let providers = manager.lock().providers.clone();
    let finder = crate::executable_finder();
    let os = catalog::current_os();
    let arch_linux = catalog::is_arch_linux();
    let list: Vec<catalog::Availability> = providers
        .iter()
        .filter_map(|provider| {
            catalog::availability(
                &provider.id,
                &provider.driver,
                provider.binary_path.as_deref(),
                os,
                arch_linux,
                crate::resolve_executable_path,
                &finder,
            )
        })
        .collect();
    provider_process::log_timing("detect", "all", started);
    manager.lock().availability = Some((Instant::now(), list.clone()));
    list
}

#[tauri::command(async)]
pub async fn agent_provider_detect(
    app: AppHandle,
    refresh: Option<bool>,
) -> Result<Vec<catalog::Availability>, String> {
    let refresh = refresh.unwrap_or(false);
    tauri::async_runtime::spawn_blocking(move || {
        detect_providers(&app.state::<AgentManager>(), refresh)
    })
    .await
    .map_err(|error| error.to_string())
}

#[tauri::command]
pub fn agent_provider_status(state: State<'_, AgentManager>) -> ProviderStatus {
    provider_status(&state.lock())
}

#[tauri::command(async)]
pub async fn agent_provider_start(
    app: AppHandle,
    provider_instance_id: Option<String>,
) -> Result<ProviderStatus, String> {
    blocking(move || {
        let state = app.state::<AgentManager>();
        let processes = app.state::<ProcessManager>();
        let _guard = state
            .provider_lock
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        start_provider(&app, &state, &processes, provider_instance_id.as_deref())
    })
    .await
}

#[tauri::command(async)]
pub async fn agent_provider_stop(
    app: AppHandle,
    state: State<'_, AgentManager>,
    processes: State<'_, ProcessManager>,
) -> Result<ProviderStatus, String> {
    let _guard = state
        .provider_lock
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    stop_provider(&app, &state, &processes);
    Ok(status_payload(&state.lock(), None))
}

#[tauri::command(async)]
pub async fn agent_provider_restart(
    app: AppHandle,
    provider_instance_id: Option<String>,
) -> Result<ProviderStatus, String> {
    blocking(move || {
        let state = app.state::<AgentManager>();
        let processes = app.state::<ProcessManager>();
        let _guard = state
            .provider_lock
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        {
            let mut state = state.lock();
            let now = super::ids::now_millis();
            state
                .restart_attempts
                .retain(|stamp| now.saturating_sub(*stamp) < 60_000);
            if state.restart_attempts.len() >= 3 {
                return Err(
                    "The provider was restarted too often. Wait a minute and try again."
                        .to_string(),
                );
            }
            state.restart_attempts.push(now);
        }
        stop_provider(&app, &state, &processes);
        start_provider(&app, &state, &processes, provider_instance_id.as_deref())
    })
    .await
}

fn start_provider(
    app: &AppHandle,
    manager: &AgentManager,
    processes: &ProcessManager,
    requested: Option<&str>,
) -> Result<ProviderStatus, String> {
    let running_api = {
        let state = manager.lock();
        let provider = resolve_start_provider(&state, requested)?;
        state
            .server
            .as_ref()
            .filter(|server| server.instance_id == provider.id)
            .map(|server| opencode::Api::new(server.port, &server.password, &server.version))
    };
    if let Some(api) = running_api {
        if opencode::health(&api).is_ok() {
            let state = manager.lock();
            if state
                .server
                .as_ref()
                .is_some_and(|server| server.port == api.port)
            {
                return Ok(provider_status(&state));
            }
        }
    }
    let provider = {
        let state = manager.lock();
        let provider = resolve_start_provider(&state, requested)?;
        if state.codex.is_some() && state.active_provider.as_deref() == Some(provider.id.as_str()) {
            return Ok(provider_status(&state));
        }
        if state.acp.is_some() && state.active_provider.as_deref() == Some(provider.id.as_str()) {
            return Ok(provider_status(&state));
        }
        provider
    };
    stop_provider(app, manager, processes);
    {
        let mut state = manager.lock();
        state.active_provider = Some(provider.id.clone());
    }
    if provider.driver == "codex" {
        return start_codex_provider(app, manager, processes, &provider);
    }
    if is_acp_driver(&provider.driver) {
        return start_acp_provider(app, manager, processes, &provider);
    }
    start_opencode_provider(app, manager, processes, &provider)
}

fn is_acp_driver(driver: &str) -> bool {
    matches!(
        driver,
        "claude" | "cursor" | "grok" | "antigravity" | "muse-code" | "pi"
    )
}

fn start_opencode_provider(
    app: &AppHandle,
    manager: &AgentManager,
    processes: &ProcessManager,
    provider: &AgentProviderInstance,
) -> Result<ProviderStatus, String> {
    let instance_id = provider.id.clone();
    let binary_path = provider.binary_path.clone();
    let binary = provider_process::resolve_binary("opencode", binary_path.as_deref())?;
    let password = random_hex(32);
    let server = provider_process::spawn(&instance_id, &binary, &password, processes)?;
    let api = opencode::Api::new(server.port, &password, &server.version);
    if let Err(error) = opencode::health(&api) {
        let mut server = server;
        server.stop(processes);
        return Err(format!("OpenCode health check failed: {error}"));
    }
    let port = server.port;
    let stop = Arc::new(AtomicBool::new(false));
    let (sender, receiver) = channel();
    let consumer_stop = stop.clone();
    let inner = manager.inner.clone();
    let consumer_app = app.clone();
    let consumer_thread = thread::spawn(move || {
        consume_events(consumer_app, inner, receiver, consumer_stop, port);
    });
    let mut state = manager.lock();
    if let Some(old_stop) = state.event_stop.replace(stop.clone()) {
        old_stop.store(true, Ordering::Relaxed);
    }
    state.event_sender = Some(sender.clone());
    state.event_streams.clear();
    state.event_project_stops.clear();
    let mut directories: Vec<String> = state
        .projects
        .iter()
        .map(|project| project.path.clone())
        .collect();
    directories.sort();
    directories.dedup();
    let api_for_stream = api.clone();
    for directory in directories {
        spawn_project_stream(&mut state, &api_for_stream, &stop, &sender, directory);
    }
    drop_stale_model_cache(&mut state, &instance_id, &server.version);
    state.server = Some(server);
    state.consumer_thread = Some(consumer_thread);
    let status = provider_status(&state);
    if let Some(server) = state.server.as_ref() {
        eprintln!(
            "[agent] event=provider_started port={} pid={} version={}",
            server.port, server.pid, server.version
        );
    }
    events::emit(app, events::PROVIDER_STATUS, &status);
    Ok(status)
}

fn start_codex_provider(
    app: &AppHandle,
    manager: &AgentManager,
    processes: &ProcessManager,
    provider: &AgentProviderInstance,
) -> Result<ProviderStatus, String> {
    let binary = provider_process::resolve_binary("codex", provider.binary_path.as_deref())?;
    let codex::SpawnedCodex {
        client,
        child,
        stdout,
        version,
        binary,
        pid,
        managed_id,
        stderr,
        started_at,
    } = codex::spawn(&binary, processes)?;
    let generation = next_runtime_generation();
    let reader_client = client.clone();
    let reader_app = app.clone();
    let inner = manager.inner.clone();
    let reader = thread::spawn(move || {
        codex_reader(reader_app, inner, reader_client, stdout, generation);
    });
    let started = Instant::now();
    if let Err(error) = client.request(
        "initialize",
        json!({
            "clientInfo": { "name": "arc", "title": "Arc", "version": env!("CARGO_PKG_VERSION") },
            "capabilities": { "experimentalApi": true }
        }),
    ) {
        if let Some(managed) = managed_id {
            processes.stop(managed, Duration::from_millis(200));
        }
        let mut child = child;
        let _ = child.kill();
        let _ = child.wait();
        return Err(stderr.append_to(format!("Codex handshake failed: {error}")));
    }
    provider_process::log_timing("initialize", "codex", started);
    let _ = client.notify("initialized", json!({}));
    let mut state = manager.lock();
    state.codex = Some(CodexRuntime {
        generation,
        client,
        child,
        reader,
        version: version.clone(),
        binary: binary.clone(),
        managed_id,
        started_at,
    });
    state.active_provider = Some(provider.id.clone());
    drop_stale_model_cache(&mut state, &provider.id, &version);
    state.codex_loaded_threads.clear();
    state.codex_turns.clear();
    state.codex_requests.clear();
    state.codex_questions.clear();
    eprintln!("[agent] event=provider_started driver=codex pid={pid} version={version}");
    let status = provider_status(&state);
    events::emit(app, events::PROVIDER_STATUS, &status);
    Ok(status)
}

fn codex_reader(
    app: AppHandle,
    inner: Arc<Mutex<AgentState>>,
    client: CodexClient,
    stdout: std::process::ChildStdout,
    generation: u64,
) {
    for line in BufReader::new(stdout).lines().map_while(Result::ok) {
        let Ok(value) = serde_json::from_str::<Value>(&line) else {
            continue;
        };
        if value.get("method").and_then(Value::as_str).is_some() {
            if value.get("id").is_some() {
                handle_codex_request(&app, &inner, &client, &value);
            } else {
                handle_codex_notification(&app, &inner, &value);
            }
        } else {
            client.dispatch_response(&value);
        }
    }
    mark_codex_down(&app, &inner, generation);
}

fn mark_codex_down(app: &AppHandle, inner: &Arc<Mutex<AgentState>>, generation: u64) {
    let mut state = inner
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    let Some(mut runtime) =
        take_current(&mut state.codex, generation, |runtime| runtime.generation)
    else {
        return;
    };
    state.store.flush_streaming(None);
    state.codex_loaded_threads.clear();
    state.codex_turns.clear();
    let expired: Vec<String> = state.codex_questions.keys().cloned().collect();
    for id in expired {
        expire_question(app, &mut state, &id);
    }
    state.codex_questions.clear();
    state.codex_requests.clear();
    mark_children_unknown(app, &mut state, None);
    let now = iso_now();
    let run_ids: Vec<String> = state
        .runs
        .values()
        .filter(|run| active_run(run.status.as_str()))
        .map(|run| run.id.clone())
        .collect();
    for run_id in run_ids {
        if let Some(run) = state.runs.get_mut(&run_id) {
            run.status = "failed".to_string();
            run.ended_at = Some(now.clone());
            run.error = Some("The Codex provider disconnected.".to_string());
            let run = run.clone();
            let _ = state
                .store
                .append_record(&run.thread_id, &AgentRecord::Run { run: run.clone() });
            events::emit(app, events::RUN_UPDATED, &run);
        }
    }
    let status = status_payload(&state, Some("The Codex provider disconnected.".to_string()));
    events::emit(app, events::PROVIDER_STATUS, &status);
    drop(state);
    let _ = runtime.child.wait();
}

fn codex_thread_id(state: &AgentState, native: &str) -> Option<String> {
    thread_for_session(state, native)
}

fn handle_codex_request(
    app: &AppHandle,
    inner: &Arc<Mutex<AgentState>>,
    client: &CodexClient,
    value: &Value,
) {
    let method = value.get("method").and_then(Value::as_str).unwrap_or("");
    let params = value.get("params").cloned().unwrap_or(Value::Null);
    let raw_id = value.get("id").cloned().unwrap_or(Value::Null);
    let mut state = inner
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    let native = params
        .get("threadId")
        .and_then(Value::as_str)
        .unwrap_or_default();
    let child = state.subagents.get(native).cloned();
    let Some(thread_id) = child
        .as_ref()
        .map(|entry| entry.thread_id.clone())
        .or_else(|| codex_thread_id(&state, native))
    else {
        let _ = client.reply(
            &raw_id,
            json!({ "decision": "decline", "error": "Unknown thread." }),
        );
        return;
    };
    let turn_id = params.get("turnId").and_then(Value::as_str).unwrap_or("");
    let run_id = state
        .codex_turns
        .get(turn_id)
        .map(|(_, run)| run.clone())
        .or_else(|| active_run_id(&state, &thread_id))
        .unwrap_or_default();
    let mode = state
        .threads
        .iter()
        .find(|thread| thread.id == thread_id)
        .map(|thread| thread.permission_mode.clone())
        .unwrap_or_else(|| PERMISSION_MODE_SUPERVISED.to_string());
    match method {
        "item/commandExecution/requestApproval" => {
            let command = params
                .get("command")
                .and_then(Value::as_str)
                .unwrap_or("command")
                .to_string();
            let cwd = params.get("cwd").and_then(Value::as_str).unwrap_or("");
            if permissions::should_auto_approve(&mode, "command", &command) {
                let _ = client.reply(&raw_id, json!({ "decision": "accept" }));
                set_thread_ui(&mut state, &thread_id, "working");
                return;
            }
            let approval = AgentApproval {
                id: new_id("approval"),
                thread_id: thread_id.clone(),
                run_id,
                provider_request_id: raw_id.to_string(),
                title: "Approve command".to_string(),
                detail: if cwd.is_empty() {
                    command.clone()
                } else {
                    format!("{command}\n\ncwd: {cwd}")
                },
                action: Some("command".to_string()),
                resources: Some(vec![command]),
                decision: None,
                subagent_id: child.as_ref().map(|entry| entry.id.clone()),
                provider_session_id: Some(native.to_string()),
                source_title: child.as_ref().map(|entry| entry.title.clone()),
                created_at: iso_now(),
                resolved_at: None,
            };
            state.codex_requests.insert(approval.id.clone(), raw_id);
            state
                .approvals
                .insert(approval.id.clone(), approval.clone());
            let _ = state.store.append_record(
                &thread_id,
                &AgentRecord::Approval {
                    approval: approval.clone(),
                },
            );
            set_thread_ui(&mut state, &thread_id, "needs-input");
            let _ = save_threads(&state);
            events::emit(app, events::APPROVAL_REQUESTED, &approval);
        }
        "item/fileChange/requestApproval" | "applyPatchApproval" => {
            let reason = params
                .get("reason")
                .and_then(Value::as_str)
                .unwrap_or("Codex wants to change files.");
            if permissions::should_auto_approve(&mode, "fileChange", reason) {
                let _ = client.reply(&raw_id, json!({ "decision": "accept" }));
                set_thread_ui(&mut state, &thread_id, "working");
                return;
            }
            let approval = AgentApproval {
                id: new_id("approval"),
                thread_id: thread_id.clone(),
                run_id,
                provider_request_id: raw_id.to_string(),
                title: "Approve file changes".to_string(),
                detail: reason.to_string(),
                action: Some("fileChange".to_string()),
                resources: None,
                decision: None,
                subagent_id: child.as_ref().map(|entry| entry.id.clone()),
                provider_session_id: Some(native.to_string()),
                source_title: child.as_ref().map(|entry| entry.title.clone()),
                created_at: iso_now(),
                resolved_at: None,
            };
            state.codex_requests.insert(approval.id.clone(), raw_id);
            state
                .approvals
                .insert(approval.id.clone(), approval.clone());
            let _ = state.store.append_record(
                &thread_id,
                &AgentRecord::Approval {
                    approval: approval.clone(),
                },
            );
            set_thread_ui(&mut state, &thread_id, "needs-input");
            let _ = save_threads(&state);
            events::emit(app, events::APPROVAL_REQUESTED, &approval);
        }
        "item/tool/requestUserInput" => {
            let questions = params
                .get("questions")
                .and_then(Value::as_array)
                .cloned()
                .unwrap_or_default();
            let prompts: Vec<AgentQuestionPrompt> = questions
                .into_iter()
                .filter_map(|question| {
                    let id = question.get("id").and_then(Value::as_str)?.to_string();
                    let options: Option<Vec<AgentQuestionOption>> = question
                        .get("options")
                        .and_then(Value::as_array)
                        .map(|options| {
                            options
                                .iter()
                                .filter_map(|option| {
                                    let label = option.get("label").and_then(Value::as_str)?;
                                    Some(AgentQuestionOption {
                                        label: label.to_string(),
                                        description: option
                                            .get("description")
                                            .and_then(Value::as_str)
                                            .map(str::to_string),
                                        value: option
                                            .get("value")
                                            .and_then(Value::as_str)
                                            .map(str::to_string),
                                    })
                                })
                                .collect()
                        });
                    let kind = if options.as_ref().is_some_and(|options| !options.is_empty()) {
                        "select"
                    } else {
                        "text"
                    };
                    Some(AgentQuestionPrompt {
                        id,
                        header: question
                            .get("header")
                            .and_then(Value::as_str)
                            .unwrap_or("Question")
                            .to_string(),
                        question: question
                            .get("question")
                            .and_then(Value::as_str)
                            .unwrap_or_default()
                            .to_string(),
                        options,
                        multiple: None,
                        kind: Some(kind.to_string()),
                        required: question.get("required").and_then(Value::as_bool),
                        allow_custom: question
                            .get("isOther")
                            .or_else(|| question.get("allowCustom"))
                            .and_then(Value::as_bool),
                        secret: question.get("isSecret").and_then(Value::as_bool),
                        default_value: question.get("default").cloned(),
                        min: question.get("min").and_then(Value::as_f64),
                        max: question.get("max").and_then(Value::as_f64),
                    })
                })
                .collect();
            if prompts.is_empty() {
                let _ = client.reply(&raw_id, json!({ "answers": {} }));
                return;
            }
            let question = AgentQuestion {
                id: new_id("question"),
                thread_id: thread_id.clone(),
                run_id,
                provider_request_id: raw_id.to_string(),
                questions: prompts,
                answers: None,
                status: "pending".to_string(),
                source_subagent_id: child.as_ref().map(|entry| entry.id.clone()),
                source_title: child.as_ref().map(|entry| entry.title.clone()),
                driver: Some("codex".to_string()),
                created_at: iso_now(),
            };
            state.codex_questions.insert(question.id.clone(), raw_id);
            state
                .questions
                .insert(question.id.clone(), question.clone());
            let _ = state.store.append_record(
                &thread_id,
                &AgentRecord::Question {
                    question: question.clone(),
                },
            );
            set_thread_ui(&mut state, &thread_id, "needs-input");
            let _ = save_threads(&state);
            events::emit(app, events::QUESTION_REQUESTED, &question);
        }
        _ => {
            let _ = client.reply(
                &raw_id,
                json!({ "error": format!("Arc does not handle {method}.") }),
            );
        }
    }
}

#[allow(clippy::too_many_arguments)]
fn upsert_codex_child(
    app: &AppHandle,
    state: &mut AgentState,
    child_id: &str,
    parent_native: &str,
    title: Option<String>,
    agent: Option<String>,
    status: &str,
    activity: Option<String>,
) {
    let parent = state.subagents.get(parent_native).cloned();
    let Some(thread_id) = parent
        .as_ref()
        .map(|entry| entry.thread_id.clone())
        .or_else(|| thread_for_session(state, parent_native))
    else {
        return;
    };
    let existing = state.subagents.get(child_id).cloned();
    let title = title
        .filter(|title| !title.trim().is_empty())
        .or_else(|| existing.as_ref().map(|entry| entry.title.clone()))
        .or_else(|| agent.clone())
        .unwrap_or_else(|| "Subagent".to_string());
    let subagent = AgentSubagent {
        id: child_id.to_string(),
        thread_id,
        parent_subagent_id: parent.map(|entry| entry.id),
        title,
        agent: agent.or_else(|| existing.as_ref().and_then(|entry| entry.agent.clone())),
        status: status.to_string(),
        last_activity: activity.or_else(|| {
            existing
                .as_ref()
                .and_then(|entry| entry.last_activity.clone())
        }),
        started_at: String::new(),
        updated_at: String::new(),
    };
    upsert_subagent(app, state, subagent);
}

fn codex_item_children(app: &AppHandle, state: &mut AgentState, params: &Value, native: &str) {
    let Some(item) = params.get("item") else {
        return;
    };
    let item_type = item.get("type").and_then(Value::as_str).unwrap_or("");
    let status = item
        .get("status")
        .and_then(Value::as_str)
        .unwrap_or("running");
    let child_status = if status.contains("fail") || status.contains("error") {
        "failed"
    } else if status.contains("complete") || status.contains("done") {
        "completed"
    } else {
        "running"
    };
    match item_type {
        "subAgentActivity" => {
            let Some(child_id) = item
                .get("agentThreadId")
                .or_else(|| item.get("threadId"))
                .and_then(Value::as_str)
            else {
                return;
            };
            let kind = item.get("kind").and_then(Value::as_str).unwrap_or("");
            let status = if kind.contains("fail") || kind.contains("error") {
                "failed"
            } else if kind.contains("complete") || kind.contains("done") {
                "completed"
            } else {
                "running"
            };
            let activity = item
                .get("message")
                .or_else(|| item.get("description"))
                .and_then(Value::as_str)
                .map(str::to_string)
                .or_else(|| Some(kind.to_string()).filter(|value| !value.is_empty()));
            upsert_codex_child(
                app,
                state,
                child_id,
                native,
                item.get("title")
                    .and_then(Value::as_str)
                    .map(str::to_string),
                item.get("agentName")
                    .or_else(|| item.get("agent"))
                    .and_then(Value::as_str)
                    .map(str::to_string),
                status,
                activity,
            );
        }
        "collabAgentToolCall" => {
            let Some(children) = item.get("receiverThreadIds").and_then(Value::as_array) else {
                return;
            };
            let title = item
                .get("title")
                .or_else(|| item.get("name"))
                .and_then(Value::as_str)
                .map(str::to_string);
            let agent = item
                .get("agent")
                .or_else(|| item.get("tool"))
                .and_then(Value::as_str)
                .map(str::to_string);
            for child in children {
                let Some(child_id) = child.as_str() else {
                    continue;
                };
                upsert_codex_child(
                    app,
                    state,
                    child_id,
                    native,
                    title.clone(),
                    agent.clone(),
                    child_status,
                    Some("Delegating".to_string()),
                );
            }
        }
        _ => {}
    }
}

fn codex_thread_started_child(
    app: &AppHandle,
    state: &mut AgentState,
    params: &Value,
    _native: &str,
) {
    let info = params.get("thread").unwrap_or(params);
    let Some(child_id) = info
        .get("id")
        .or_else(|| info.get("threadId"))
        .and_then(Value::as_str)
    else {
        return;
    };
    let Some(parent_id) = info
        .get("parentThreadId")
        .or_else(|| info.get("parentThreadID"))
        .or_else(|| params.get("parentThreadId"))
        .and_then(Value::as_str)
    else {
        return;
    };
    upsert_codex_child(
        app,
        state,
        child_id,
        parent_id,
        info.get("title")
            .or_else(|| info.get("name"))
            .and_then(Value::as_str)
            .map(str::to_string),
        info.get("agentName")
            .or_else(|| info.get("agent"))
            .and_then(Value::as_str)
            .map(str::to_string),
        "starting",
        Some("Starting".to_string()),
    );
}

fn append_subagent_output(
    app: &AppHandle,
    state: &mut AgentState,
    subagent: &AgentSubagent,
    item_id: &str,
    delta: &str,
) {
    let item_id = format!("{}:{item_id}", subagent.id);
    let items = state.items.entry(subagent.thread_id.clone()).or_default();
    let Some(item) = items.iter_mut().find(|item| item.id == item_id) else {
        return;
    };
    let mut output = item
        .output
        .as_ref()
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_string();
    output.push_str(delta);
    item.output = Some(Value::String(output));
    let stored = item.clone();
    trim_items(items);
    if state.store.stream_item(&subagent.thread_id, &stored) {
        events::emit(app, events::ITEM_UPDATED, &stored);
    }
}

fn handle_codex_child_notification(
    app: &AppHandle,
    state: &mut AgentState,
    method: &str,
    params: &Value,
    subagent: &AgentSubagent,
) {
    let run_id = active_run_id(state, &subagent.thread_id).unwrap_or_default();
    match method {
        "thread/started" => {
            codex_thread_started_child(app, state, params, &subagent.id);
        }
        "thread/status/changed" => {
            let status = params
                .get("status")
                .and_then(|status| status.get("type"))
                .and_then(Value::as_str);
            match status {
                Some("active") => set_subagent_status(
                    app,
                    state,
                    &subagent.id,
                    "running",
                    Some("Running".to_string()),
                ),
                Some("idle") => set_subagent_status(
                    app,
                    state,
                    &subagent.id,
                    "completed",
                    Some("Done".to_string()),
                ),
                Some("systemError") => set_subagent_status(
                    app,
                    state,
                    &subagent.id,
                    "failed",
                    Some("Failed".to_string()),
                ),
                _ => {}
            }
        }
        "turn/started" => set_subagent_status(
            app,
            state,
            &subagent.id,
            "running",
            Some("Running".to_string()),
        ),
        "turn/completed" => {
            let status = params
                .get("turn")
                .and_then(|turn| turn.get("status"))
                .and_then(Value::as_str)
                .unwrap_or("completed");
            let next = match status {
                "completed" => ("completed", "Done"),
                "interrupted" => ("idle", "Stopped"),
                _ => ("failed", "Failed"),
            };
            set_subagent_status(app, state, &subagent.id, next.0, Some(next.1.to_string()));
        }
        "item/agentMessage/delta" => {
            if let Some(delta) = params.get("delta").and_then(Value::as_str) {
                let item_id = params
                    .get("itemId")
                    .and_then(Value::as_str)
                    .unwrap_or("assistant");
                append_subagent_text(app, state, subagent, &run_id, item_id, delta, false);
            }
        }
        "item/reasoning/textDelta" | "item/reasoning/summaryTextDelta" => {
            if let Some(delta) = params.get("delta").and_then(Value::as_str) {
                let item_id = params
                    .get("itemId")
                    .and_then(Value::as_str)
                    .unwrap_or("reasoning");
                append_subagent_text(app, state, subagent, &run_id, item_id, delta, true);
            }
        }
        "item/commandExecution/outputDelta" | "item/fileChange/outputDelta" => {
            if let Some(delta) = params.get("delta").and_then(Value::as_str) {
                let item_id = params
                    .get("itemId")
                    .and_then(Value::as_str)
                    .unwrap_or("tool");
                append_subagent_output(app, state, subagent, item_id, delta);
            }
        }
        "item/started" | "item/completed" => {
            if let Some(item) = params.get("item") {
                if let Some(mapped) = codex_item(item, &run_id) {
                    append_subagent_item(app, state, subagent, mapped);
                }
            }
        }
        "error" => set_subagent_status(
            app,
            state,
            &subagent.id,
            "failed",
            Some("Failed".to_string()),
        ),
        _ => {}
    }
}

fn handle_codex_notification(app: &AppHandle, inner: &Arc<Mutex<AgentState>>, value: &Value) {
    let method = value.get("method").and_then(Value::as_str).unwrap_or("");
    let params = value.get("params").cloned().unwrap_or(Value::Null);
    let mut state = inner
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    let Some(native) = params
        .get("threadId")
        .and_then(Value::as_str)
        .or_else(|| {
            params
                .get("thread")
                .and_then(|thread| thread.get("id"))
                .and_then(Value::as_str)
        })
        .map(str::to_string)
    else {
        return;
    };
    if let Some(child) = subagent_for_provider_session(&state, &native) {
        handle_codex_child_notification(app, &mut state, method, &params, &child);
        return;
    }
    if method == "thread/started" {
        codex_thread_started_child(app, &mut state, &params, &native);
    }
    let Some(thread_id) = codex_thread_id(&state, &native) else {
        return;
    };
    ensure_thread_loaded(&mut state, &thread_id);
    if method == "thread/started" {
        return;
    }
    if method == "item/started" || method == "item/completed" {
        codex_item_children(app, &mut state, &params, &native);
    }
    let turn_id = params.get("turnId").and_then(Value::as_str).unwrap_or("");
    let run_id = state
        .codex_turns
        .get(turn_id)
        .map(|(_, run)| run.clone())
        .or_else(|| active_run_id(&state, &thread_id))
        .unwrap_or_default();
    match method {
        "thread/tokenUsage/updated" => {
            if let Some(usage) = params.get("tokenUsage").and_then(codex_context_usage) {
                set_thread_context_usage(app, &mut state, &thread_id, usage);
            }
        }
        "thread/status/changed" => {
            let status = params
                .get("status")
                .and_then(|status| status.get("type"))
                .and_then(Value::as_str);
            match status {
                Some("active") => set_thread_ui(&mut state, &thread_id, "working"),
                Some("idle") => {
                    if active_run_id(&state, &thread_id).is_none() {
                        set_thread_ui(&mut state, &thread_id, "idle");
                    }
                }
                Some("systemError") => set_thread_ui(&mut state, &thread_id, "error"),
                _ => {}
            }
        }
        "turn/started" => {
            if let Some(id) = params
                .get("turn")
                .and_then(|turn| turn.get("id"))
                .and_then(Value::as_str)
            {
                state
                    .codex_turns
                    .insert(id.to_string(), (thread_id.clone(), run_id.clone()));
            }
            if let Some(run) = state.runs.get_mut(&run_id) {
                run.status = "running".to_string();
                let run = run.clone();
                let _ = state
                    .store
                    .append_record(&thread_id, &AgentRecord::Run { run: run.clone() });
                events::emit(app, events::RUN_UPDATED, &run);
            }
            set_thread_ui(&mut state, &thread_id, "working");
        }
        "turn/completed" => {
            let turn = params.get("turn").cloned().unwrap_or(Value::Null);
            let status = turn
                .get("status")
                .and_then(Value::as_str)
                .unwrap_or("completed");
            let error = turn
                .get("error")
                .and_then(|error| error.get("message"))
                .and_then(Value::as_str)
                .map(str::to_string);
            let (run_status, ui) = match status {
                "completed" => ("completed", "idle"),
                "interrupted" => ("stopped", "idle"),
                _ => ("failed", "error"),
            };
            if let Some(run) = state.runs.get_mut(&run_id) {
                run.status = run_status.to_string();
                run.ended_at = Some(iso_now());
                run.error = error.clone();
                let run = run.clone();
                let _ = state
                    .store
                    .append_record(&thread_id, &AgentRecord::Run { run: run.clone() });
                events::emit(app, events::RUN_UPDATED, &run);
            }
            set_thread_ui(&mut state, &thread_id, ui);
            state.codex_turns.remove(turn_id);
            let _ = save_threads(&state);
            if let Some(index) = thread_index(&state, &thread_id) {
                let thread = state.threads[index].clone();
                events::emit(app, events::THREAD_UPDATED, &thread);
            }
        }
        "item/agentMessage/delta" => {
            if let Some(delta) = params.get("delta").and_then(Value::as_str) {
                let item_id = params
                    .get("itemId")
                    .and_then(Value::as_str)
                    .unwrap_or("assistant");
                append_codex_text(app, &mut state, &thread_id, &run_id, item_id, delta, false);
            }
        }
        "item/reasoning/textDelta" | "item/reasoning/summaryTextDelta" => {
            if let Some(delta) = params.get("delta").and_then(Value::as_str) {
                let item_id = params
                    .get("itemId")
                    .and_then(Value::as_str)
                    .unwrap_or("reasoning");
                append_codex_text(app, &mut state, &thread_id, &run_id, item_id, delta, true);
            }
        }
        "item/commandExecution/outputDelta" | "item/fileChange/outputDelta" => {
            if let Some(delta) = params.get("delta").and_then(Value::as_str) {
                let item_id = params
                    .get("itemId")
                    .and_then(Value::as_str)
                    .unwrap_or("tool");
                append_codex_output(app, &mut state, &thread_id, item_id, delta);
            }
        }
        "item/started" | "item/completed" => {
            if let Some(item) = params.get("item") {
                if let Some(mapped) = codex_item(item, &run_id) {
                    upsert_part_item(app, &mut state, &thread_id, mapped);
                }
            }
        }
        "error" => {
            let message = params
                .get("error")
                .and_then(|error| error.get("message"))
                .and_then(Value::as_str)
                .unwrap_or("Codex reported an error.")
                .to_string();
            finish_run(app, &mut state, &thread_id, "failed", Some(message));
        }
        "serverRequest/resolved" => {
            let request_id = params.get("requestId").cloned().unwrap_or(Value::Null);
            let approval_id = state
                .codex_requests
                .iter()
                .find(|(_, raw)| *raw == &request_id)
                .map(|(id, _)| id.clone());
            if let Some(approval_id) = approval_id {
                if let Some(approval) = state.approvals.get_mut(&approval_id) {
                    approval.decision = Some("expired".to_string());
                    approval.resolved_at = Some(iso_now());
                    let approval = approval.clone();
                    let _ = state.store.append_record(
                        &thread_id,
                        &AgentRecord::ApprovalResolved {
                            approval_id: approval.id.clone(),
                            decision: "expired".to_string(),
                        },
                    );
                    state.codex_requests.remove(&approval.id);
                    events::emit(app, events::APPROVAL_RESOLVED, &approval);
                }
            }
        }
        _ => {}
    }
}

fn append_codex_text(
    app: &AppHandle,
    state: &mut AgentState,
    thread_id: &str,
    run_id: &str,
    item_id: &str,
    delta: &str,
    reasoning: bool,
) {
    if let Some(item) = push_text_delta(state, thread_id, run_id, item_id, delta, reasoning) {
        events::emit(app, events::ITEM_UPDATED, &item);
    }
}

fn acp_fallback_item_id(
    state: &mut AgentState,
    scope: &str,
    run_id: &str,
    thought: bool,
) -> String {
    let segment = state
        .acp_segments
        .entry(scope.to_string())
        .or_insert_with(|| (run_id.to_string(), new_id("acp-message")));
    if segment.0 != run_id {
        *segment = (run_id.to_string(), new_id("acp-message"));
    }
    if thought {
        format!("{}-thought", segment.1)
    } else {
        segment.1.clone()
    }
}

fn end_acp_segment(state: &mut AgentState, scope: &str) {
    state.acp_segments.remove(scope);
}

fn push_text_delta(
    state: &mut AgentState,
    thread_id: &str,
    run_id: &str,
    item_id: &str,
    delta: &str,
    reasoning: bool,
) -> Option<AgentItem> {
    let items = state.items.entry(thread_id.to_string()).or_default();
    let index = match items.iter().position(|item| item.id == item_id) {
        Some(index) => index,
        None => {
            items.push(AgentItem {
                id: item_id.to_string(),
                run_id: run_id.to_string(),
                kind: "assistant".to_string(),
                text: Some(String::new()),
                reasoning: None,
                name: None,
                input: None,
                output: None,
                status: None,
                message: None,
                subagent_id: None,
                created_at: iso_now(),
            });
            items.len() - 1
        }
    };
    if reasoning {
        items[index]
            .reasoning
            .get_or_insert_with(String::new)
            .push_str(delta);
    } else {
        items[index]
            .text
            .get_or_insert_with(String::new)
            .push_str(delta);
    }
    let stored = items[index].clone();
    trim_items(items);
    state
        .store
        .stream_item(thread_id, &stored)
        .then_some(stored)
}

fn append_codex_output(
    app: &AppHandle,
    state: &mut AgentState,
    thread_id: &str,
    item_id: &str,
    delta: &str,
) {
    let items = state.items.entry(thread_id.to_string()).or_default();
    let Some(item) = items.iter_mut().find(|item| item.id == item_id) else {
        return;
    };
    let mut output = item
        .output
        .as_ref()
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_string();
    output.push_str(delta);
    item.output = Some(Value::String(output));
    let stored = item.clone();
    trim_items(items);
    if state.store.stream_item(thread_id, &stored) {
        events::emit(app, events::ITEM_UPDATED, &stored);
    }
}

fn codex_item(item: &Value, run_id: &str) -> Option<AgentItem> {
    let id = item.get("id").and_then(Value::as_str)?.to_string();
    let kind = item.get("type").and_then(Value::as_str).unwrap_or("");
    let status = match item
        .get("status")
        .and_then(Value::as_str)
        .unwrap_or("completed")
    {
        "inProgress" | "running" => "running",
        "failed" => "failed",
        _ => "success",
    };
    match kind {
        "userMessage" => None,
        "agentMessage" => Some(AgentItem {
            id,
            run_id: run_id.to_string(),
            kind: "assistant".to_string(),
            text: item.get("text").and_then(Value::as_str).map(str::to_string),
            reasoning: None,
            name: None,
            input: None,
            output: None,
            status: None,
            message: None,
            subagent_id: None,
            created_at: iso_now(),
        }),
        "reasoning" => Some(AgentItem {
            id,
            run_id: run_id.to_string(),
            kind: "assistant".to_string(),
            text: None,
            reasoning: item.get("text").and_then(Value::as_str).map(str::to_string),
            name: None,
            input: None,
            output: None,
            status: None,
            message: None,
            subagent_id: None,
            created_at: iso_now(),
        }),
        "commandExecution" => Some(AgentItem {
            id,
            run_id: run_id.to_string(),
            kind: "tool".to_string(),
            text: None,
            reasoning: None,
            name: Some("command".to_string()),
            input: Some(json!({
                "command": item.get("command").cloned().unwrap_or(Value::Null),
                "cwd": item.get("cwd").cloned().unwrap_or(Value::Null),
            })),
            output: item
                .get("aggregatedOutput")
                .cloned()
                .filter(|value| !value.is_null()),
            status: Some(status.to_string()),
            message: None,
            subagent_id: None,
            created_at: iso_now(),
        }),
        "fileChange" => Some(AgentItem {
            id,
            run_id: run_id.to_string(),
            kind: "tool".to_string(),
            text: None,
            reasoning: None,
            name: Some("fileChange".to_string()),
            input: item.get("changes").cloned(),
            output: None,
            status: Some(status.to_string()),
            message: None,
            subagent_id: None,
            created_at: iso_now(),
        }),
        "mcpToolCall" | "functionCall" | "webSearch" => Some(AgentItem {
            id,
            run_id: run_id.to_string(),
            kind: "tool".to_string(),
            text: None,
            reasoning: None,
            name: Some(kind.to_string()),
            input: item.get("arguments").cloned(),
            output: item.get("result").cloned(),
            status: Some(status.to_string()),
            message: None,
            subagent_id: None,
            created_at: iso_now(),
        }),
        _ => None,
    }
}

fn codex_send(
    app: &AppHandle,
    manager: &AgentManager,
    thread_id: String,
    text: String,
    model: Option<AgentModelRef>,
) -> Result<String, String> {
    let (run_id, thread, project, client, native, loaded, seed) = {
        let mut state = manager.lock();
        let index =
            thread_index(&state, &thread_id).ok_or_else(|| "Chat not found.".to_string())?;
        let thread = state.threads[index].clone();
        if !project_trusted(&state, &thread.project_id) {
            return Err("Grant trust to this project before sending a message.".to_string());
        }
        if active_run_id(&state, &thread_id).is_some() {
            return Err("This chat already has a running request. Stop it first.".to_string());
        }
        let provider = state
            .providers
            .iter()
            .find(|provider| provider.id == thread.provider_instance_id)
            .cloned()
            .ok_or_else(|| "Provider instance not found.".to_string())?;
        if provider.driver != "codex" {
            return Err("This chat does not use Codex.".to_string());
        }
        if state.active_provider.as_deref() != Some(provider.id.as_str()) {
            return Err("Start the Codex provider before sending.".to_string());
        }
        let client = state
            .codex
            .as_ref()
            .map(|runtime| runtime.client.clone())
            .ok_or_else(|| "Codex is not running. Start it first.".to_string())?;
        let project =
            thread_working_path(&state, &thread).ok_or_else(|| "Project not found.".to_string())?;
        if model.is_some() && model != thread.model {
            state.threads[index].model = model.clone();
        }
        let now = iso_now();
        let run = AgentRun {
            id: new_id("run"),
            thread_id: thread_id.clone(),
            status: "starting".to_string(),
            started_at: now.clone(),
            ended_at: None,
            error: None,
        };
        let run_id = run.id.clone();
        state.runs.insert(run.id.clone(), run.clone());
        state.threads[index].ui_status = "working".to_string();
        state.threads[index].updated_at = now;
        ensure_thread_loaded(&mut state, &thread_id);
        state
            .store
            .append_record(&thread_id, &AgentRecord::Run { run: run.clone() })?;
        let seed = build_pending_handoff(&state, &thread_id, &project, &provider.label);
        let user_item = AgentItem {
            id: new_id("user"),
            run_id: run_id.clone(),
            kind: "user".to_string(),
            text: Some(text.clone()),
            reasoning: None,
            name: None,
            input: None,
            output: None,
            status: None,
            message: None,
            subagent_id: None,
            created_at: iso_now(),
        };
        state
            .items
            .entry(thread_id.clone())
            .or_default()
            .push(user_item.clone());
        state.store.append_record(
            &thread_id,
            &AgentRecord::Item {
                item: user_item.clone(),
            },
        )?;
        let thread = state.threads[index].clone();
        save_threads(&state)?;
        events::emit(app, events::THREAD_UPDATED, &thread);
        events::emit(app, events::RUN_UPDATED, &run);
        events::emit(app, events::ITEM_UPDATED, &user_item);
        let loaded = state.codex_loaded_threads.contains(&thread.id);
        (
            run_id,
            thread,
            project,
            client,
            state.threads[index].native_session_id.clone(),
            loaded,
            seed,
        )
    };
    let native = match native {
        Some(native) if loaded => native,
        Some(native) => {
            if let Err(error) = client.request("thread/resume", json!({ "threadId": native })) {
                fail_run(
                    app,
                    &manager.inner,
                    &thread_id,
                    &run_id,
                    &format!("Could not resume Codex thread: {error}"),
                );
                return Err(error);
            }
            let mut state = manager.lock();
            state.codex_loaded_threads.insert(native.clone());
            native
        }
        None => {
            let mut body = json!({
                "cwd": project,
                "approvalPolicy": "on-request",
                "sandbox": "workspace-write",
            });
            if let Some(model) = thread.model.as_ref() {
                body["model"] = json!(model.model_id);
            }
            match client.request("thread/start", body) {
                Ok(response) => {
                    let id = response
                        .get("thread")
                        .and_then(|thread| thread.get("id"))
                        .and_then(Value::as_str)
                        .ok_or_else(|| "Codex did not return a thread id.".to_string())?
                        .to_string();
                    let mut state = manager.lock();
                    if let Some(index) = thread_index(&state, &thread_id) {
                        state.threads[index].native_session_id = Some(id.clone());
                        let _ = save_threads(&state);
                        let thread = state.threads[index].clone();
                        events::emit(app, events::THREAD_UPDATED, &thread);
                    }
                    state.codex_loaded_threads.insert(id.clone());
                    id
                }
                Err(error) => {
                    fail_run(app, &manager.inner, &thread_id, &run_id, &error);
                    return Err(error);
                }
            }
        }
    };
    let outgoing = handoff::compose(seed.as_ref(), &text);
    let response = match client.request(
        "turn/start",
        json!({
            "threadId": native,
            "input": [{ "type": "text", "text": outgoing }],
        }),
    ) {
        Ok(response) => response,
        Err(error) => {
            fail_run(app, &manager.inner, &thread_id, &run_id, &error);
            return Err(error);
        }
    };
    let turn_id = response
        .get("turn")
        .and_then(|turn| turn.get("id"))
        .and_then(Value::as_str)
        .unwrap_or_default()
        .to_string();
    let mut state = manager.lock();
    clear_handoff_pending(app, &mut state, &thread_id);
    if !turn_id.is_empty() {
        state
            .codex_turns
            .insert(turn_id.clone(), (thread_id.clone(), run_id.clone()));
    }
    if let Some(run) = state.runs.get_mut(&run_id) {
        run.status = "running".to_string();
        let run = run.clone();
        let _ = state
            .store
            .append_record(&thread_id, &AgentRecord::Run { run: run.clone() });
        events::emit(app, events::RUN_UPDATED, &run);
    }
    save_threads(&state)?;
    Ok(run_id)
}

fn codex_interrupt(app: &AppHandle, manager: &AgentManager, thread_id: &str) -> Result<(), String> {
    let (client, native, turn_id, run_id) = {
        let state = manager.lock();
        let thread = state
            .threads
            .iter()
            .find(|thread| thread.id == thread_id)
            .ok_or_else(|| "Chat not found.".to_string())?;
        let client = state
            .codex
            .as_ref()
            .map(|runtime| runtime.client.clone())
            .ok_or_else(|| "Codex is not running.".to_string())?;
        let native = thread
            .native_session_id
            .clone()
            .ok_or_else(|| "Codex thread not found.".to_string())?;
        let run_id = active_run_id(&state, thread_id).unwrap_or_default();
        let turn_id = state
            .codex_turns
            .iter()
            .find(|(_, (thread, run))| thread == thread_id && run == &run_id)
            .map(|(turn, _)| turn.clone())
            .unwrap_or_default();
        (client, native, turn_id, run_id)
    };
    if !turn_id.is_empty() {
        let _ = client.request(
            "turn/interrupt",
            json!({ "threadId": native, "turnId": turn_id }),
        );
    }
    let mut state = manager.lock();
    if let Some(run) = state.runs.get_mut(&run_id) {
        run.status = "stopped".to_string();
        run.ended_at = Some(iso_now());
        let run = run.clone();
        let _ = state
            .store
            .append_record(thread_id, &AgentRecord::Run { run: run.clone() });
        events::emit(app, events::RUN_UPDATED, &run);
    }
    state.codex_turns.remove(&turn_id);
    set_thread_ui(&mut state, thread_id, "idle");
    let _ = save_threads(&state);
    Ok(())
}

fn codex_models(client: &CodexClient) -> Result<Vec<AgentModel>, String> {
    let response = client.request("model/list", json!({ "limit": 100 }))?;
    let models = response
        .get("data")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();
    Ok(models
        .into_iter()
        .filter(|model| {
            !model
                .get("hidden")
                .and_then(Value::as_bool)
                .unwrap_or(false)
        })
        .filter_map(|model| {
            let id = model
                .get("id")
                .and_then(Value::as_str)
                .or_else(|| model.get("model").and_then(Value::as_str))?
                .to_string();
            let name = model
                .get("displayName")
                .and_then(Value::as_str)
                .unwrap_or(&id)
                .to_string();
            Some(AgentModel {
                provider_id: "codex".to_string(),
                model_id: id,
                name,
                provider_name: "Codex".to_string(),
                context_window: None,
            })
        })
        .collect())
}

fn acp_models(provider_id: &str, provider_name: &str, response: &Value) -> Vec<AgentModel> {
    let available = response
        .pointer("/models/availableModels")
        .and_then(Value::as_array)
        .cloned()
        .or_else(|| {
            response
                .get("configOptions")
                .and_then(Value::as_array)
                .and_then(|options| {
                    options
                        .iter()
                        .find(|option| option.get("id").and_then(Value::as_str) == Some("model"))
                })
                .and_then(|option| option.get("options"))
                .and_then(Value::as_array)
                .cloned()
        })
        .unwrap_or_default();
    available
        .into_iter()
        .filter_map(|model| {
            let id = model
                .get("modelId")
                .or_else(|| model.get("value"))
                .and_then(Value::as_str)?
                .to_string();
            let name = model
                .get("name")
                .and_then(Value::as_str)
                .unwrap_or(&id)
                .to_string();
            Some(AgentModel {
                provider_id: provider_id.to_string(),
                model_id: id,
                name,
                provider_name: provider_name.to_string(),
                context_window: None,
            })
        })
        .collect()
}

fn cache_acp_models(state: &mut AgentState, provider_id: &str, response: &Value) {
    let provider_name = state
        .providers
        .iter()
        .find(|provider| provider.id == provider_id)
        .map(|provider| provider.label.clone())
        .unwrap_or_else(|| "ACP".to_string());
    let models = acp_models(provider_id, &provider_name, response);
    if models.is_empty() {
        return;
    }
    let Some(runtime) = state.acp.as_mut() else {
        return;
    };
    runtime.models = models.clone();
    let (version, binary) = (runtime.version.clone(), runtime.binary.clone());
    cache_models(state, provider_id, &version, &binary, &models);
}

fn opencode_models_for_provider(
    provider: &AgentProviderInstance,
    processes: &ProcessManager,
) -> Result<(String, String, Vec<AgentModel>), String> {
    let binary = provider_process::resolve_binary("opencode", provider.binary_path.as_deref())?;
    let password = random_hex(32);
    let preview_id = format!("{}-preview-{}", provider.id, random_hex(8));
    let mut server = provider_process::spawn(&preview_id, &binary, &password, processes)?;
    let api = opencode::Api::new(server.port, &password, &server.version);
    let result = opencode::health(&api).and_then(|_| opencode::models_settled(&api));
    server.stop(processes);
    result.map(|models| (server.version.clone(), server.binary.clone(), models))
}

fn acp_models_for_provider(
    provider: &AgentProviderInstance,
    processes: &ProcessManager,
) -> Result<(String, Vec<AgentModel>), String> {
    let started = Instant::now();
    let (binary, args, env, _) = acp_launch(
        &provider.driver,
        &provider.label,
        provider.binary_path.as_deref(),
    )?;
    provider_process::log_timing("resolve", &provider.driver, started);
    let acp::SpawnedAcp {
        client,
        mut child,
        stdout,
        managed_id,
        stderr,
        ..
    } = acp::spawn(&provider.driver, &binary, &args, &env, processes)?;
    let reader_client = client.clone();
    let reader = thread::spawn(move || {
        for line in BufReader::new(stdout).lines().map_while(Result::ok) {
            let Ok(value) = serde_json::from_str::<Value>(&line) else {
                continue;
            };
            if value.get("method").is_none() {
                reader_client.dispatch_response(&value);
            }
        }
        reader_client.fail_pending();
    });
    let started = Instant::now();
    let result = client.initialize().and_then(|initialize| {
        provider_process::log_timing("initialize", &provider.driver, started);
        let started = Instant::now();
        let response = client.request(
            "session/new",
            json!({
                "cwd": std::env::temp_dir().to_string_lossy(),
                "mcpServers": [],
            }),
        )?;
        provider_process::log_timing("session_new", &provider.driver, started);
        if let Some(session) = response.get("sessionId").and_then(Value::as_str) {
            let _ = client.notify("session/close", json!({ "sessionId": session }));
        }
        Ok((
            acp::agent_version(&initialize),
            acp_models(&provider.id, &provider.label, &response),
        ))
    });
    client.fail_pending();
    if let Some(managed) = managed_id {
        processes.stop(managed, Duration::from_millis(200));
    }
    let _ = child.kill();
    let _ = child.wait();
    let _ = reader.join();
    result.map_err(|error| stderr.append_to(error))
}

type AcpLaunch = (
    std::path::PathBuf,
    Vec<String>,
    Vec<(String, String)>,
    String,
);

fn acp_launch(driver: &str, label: &str, binary_path: Option<&str>) -> Result<AcpLaunch, String> {
    let recipe = catalog::recipe(driver)
        .filter(|_| is_acp_driver(driver))
        .ok_or_else(|| format!("{label} is not an ACP provider."))?;
    let finder = crate::executable_finder();
    let detection = detect_provider(recipe, binary_path, &finder);
    let launch = match detection.launch.as_ref() {
        Some(launch) if detection.missing.is_empty() => launch,
        _ => return Err(missing_provider_error(label, binary_path, &detection)),
    };
    Ok((
        catalog::launch_path(launch).to_path_buf(),
        catalog::launch_args(recipe, launch),
        recipe
            .env
            .iter()
            .map(|(key, value)| (key.to_string(), value.to_string()))
            .collect(),
        catalog::launch_display(recipe, launch),
    ))
}

fn start_acp_provider(
    app: &AppHandle,
    manager: &AgentManager,
    processes: &ProcessManager,
    provider: &AgentProviderInstance,
) -> Result<ProviderStatus, String> {
    let started = Instant::now();
    let (binary, args, env, display) = acp_launch(
        &provider.driver,
        &provider.label,
        provider.binary_path.as_deref(),
    )?;
    provider_process::log_timing("resolve", &provider.driver, started);
    let acp::SpawnedAcp {
        client,
        child,
        stdout,
        managed_id,
        stderr,
        started_at,
    } = acp::spawn(&provider.driver, &binary, &args, &env, processes)?;
    let generation = next_runtime_generation();
    let reader_app = app.clone();
    let inner = manager.inner.clone();
    let reader_client = client.clone();
    let reader = thread::spawn(move || {
        acp_reader(reader_app, inner, reader_client, stdout, generation);
    });
    let started = Instant::now();
    let version = match client.initialize() {
        Ok(response) => acp::agent_version(&response),
        Err(error) => {
            client.fail_pending();
            if let Some(managed) = managed_id {
                processes.stop(managed, Duration::from_millis(200));
            }
            let mut child = child;
            let _ = child.kill();
            let _ = child.wait();
            return Err(
                stderr.append_to(format!("{} ACP handshake failed: {error}", provider.label))
            );
        }
    };
    provider_process::log_timing("initialize", &provider.driver, started);
    let mut state = manager.lock();
    state.acp = Some(AcpRuntime {
        generation,
        client,
        child,
        reader,
        version: version.clone(),
        binary: display.clone(),
        managed_id,
        started_at,
        models: Vec::new(),
    });
    state.active_provider = Some(provider.id.clone());
    drop_stale_model_cache(&mut state, &provider.id, &version);
    state.acp_sessions.clear();
    state.acp_requests.clear();
    state.acp_questions.clear();
    let status = provider_status(&state);
    events::emit(app, events::PROVIDER_STATUS, &status);
    Ok(status)
}

fn acp_reader(
    app: AppHandle,
    inner: Arc<Mutex<AgentState>>,
    client: AcpClient,
    stdout: std::process::ChildStdout,
    generation: u64,
) {
    for line in BufReader::new(stdout).lines().map_while(Result::ok) {
        let Ok(value) = serde_json::from_str::<Value>(&line) else {
            continue;
        };
        if value.get("method").and_then(Value::as_str).is_some() {
            if value.get("id").is_some() {
                handle_acp_request(&app, &inner, &client, &value);
            } else {
                handle_acp_notification(&app, &inner, &value);
            }
        } else {
            client.dispatch_response(&value);
        }
    }
    client.fail_pending();
    mark_acp_down(&app, &inner, generation);
}

fn mark_acp_down(app: &AppHandle, inner: &Arc<Mutex<AgentState>>, generation: u64) {
    let mut state = inner
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    let Some(mut runtime) = take_current(&mut state.acp, generation, |runtime| runtime.generation)
    else {
        return;
    };
    state.store.flush_streaming(None);
    state.acp_sessions.clear();
    state.acp_requests.clear();
    let expired: Vec<String> = state.acp_questions.keys().cloned().collect();
    for id in expired {
        expire_question(app, &mut state, &id);
    }
    state.acp_questions.clear();
    mark_children_unknown(app, &mut state, None);
    let now = iso_now();
    let run_ids: Vec<String> = state
        .runs
        .values()
        .filter(|run| active_run(run.status.as_str()))
        .map(|run| run.id.clone())
        .collect();
    for run_id in run_ids {
        if let Some(run) = state.runs.get_mut(&run_id) {
            run.status = "failed".to_string();
            run.ended_at = Some(now.clone());
            run.error = Some("The ACP provider disconnected.".to_string());
            let run = run.clone();
            let _ = state
                .store
                .append_record(&run.thread_id, &AgentRecord::Run { run: run.clone() });
            events::emit(app, events::RUN_UPDATED, &run);
        }
    }
    let status = status_payload(&state, Some("The ACP provider disconnected.".to_string()));
    events::emit(app, events::PROVIDER_STATUS, &status);
    drop(state);
    let _ = runtime.child.wait();
}

fn active_driver(state: &AgentState) -> Option<String> {
    state.active_provider.as_ref().and_then(|id| {
        state
            .providers
            .iter()
            .find(|provider| provider.id == *id)
            .map(|provider| provider.driver.clone())
    })
}

fn acp_options(schema: &Value) -> Option<Vec<AgentQuestionOption>> {
    let mut options = Vec::new();
    if let Some(values) = schema.get("enum").and_then(Value::as_array) {
        for value in values {
            let label = value
                .as_str()
                .map(str::to_string)
                .unwrap_or_else(|| value.to_string());
            options.push(AgentQuestionOption {
                label,
                description: None,
                value: None,
            });
        }
    }
    for key in ["oneOf", "anyOf"] {
        let Some(entries) = schema.get(key).and_then(Value::as_array) else {
            continue;
        };
        for entry in entries {
            let label = entry
                .get("const")
                .or_else(|| entry.get("value"))
                .and_then(Value::as_str)
                .or_else(|| entry.get("title").and_then(Value::as_str));
            let Some(label) = label else {
                continue;
            };
            options.push(AgentQuestionOption {
                label: label.to_string(),
                description: entry
                    .get("description")
                    .and_then(Value::as_str)
                    .map(str::to_string),
                value: None,
            });
        }
    }
    (!options.is_empty()).then_some(options)
}

fn parse_acp_elicitation(params: &Value) -> Vec<AgentQuestionPrompt> {
    let Some(properties) = params
        .get("requestedSchema")
        .and_then(|schema| schema.get("properties"))
        .and_then(Value::as_object)
    else {
        return Vec::new();
    };
    let required = params
        .get("requestedSchema")
        .and_then(|schema| schema.get("required"))
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();
    properties
        .iter()
        .map(|(key, schema)| {
            let schema_type = schema
                .get("type")
                .and_then(Value::as_str)
                .unwrap_or("string");
            let options = acp_options(schema);
            let kind = if schema_type == "array" {
                "multiselect"
            } else if schema_type == "boolean" {
                "boolean"
            } else if schema_type == "number" || schema_type == "integer" {
                "number"
            } else if options.is_some() {
                "select"
            } else {
                "text"
            };
            let title = schema.get("title").and_then(Value::as_str).unwrap_or(key);
            AgentQuestionPrompt {
                id: key.clone(),
                header: title.to_string(),
                question: schema
                    .get("description")
                    .and_then(Value::as_str)
                    .unwrap_or(title)
                    .to_string(),
                options,
                multiple: (kind == "multiselect").then_some(true),
                kind: Some(kind.to_string()),
                required: Some(
                    required
                        .iter()
                        .any(|value| value.as_str() == Some(key.as_str())),
                ),
                allow_custom: schema
                    .get("allowOther")
                    .and_then(Value::as_bool)
                    .or(Some(false)),
                secret: Some(
                    schema.get("format").and_then(Value::as_str) == Some("password")
                        || schema
                            .get("secret")
                            .and_then(Value::as_bool)
                            .unwrap_or(false),
                ),
                default_value: schema.get("default").cloned(),
                min: schema
                    .get("minimum")
                    .or_else(|| schema.get("min"))
                    .and_then(Value::as_f64),
                max: schema
                    .get("maximum")
                    .or_else(|| schema.get("max"))
                    .and_then(Value::as_f64),
            }
        })
        .collect()
}

fn acp_custom_question(value: &Value) -> Option<&Value> {
    if value.get("kind").and_then(Value::as_str) == Some("ask_user_question") {
        value.get("id")
    } else {
        None
    }
}

fn parse_grok_questions(params: &Value) -> Vec<AgentQuestionPrompt> {
    let Some(questions) = params.get("questions").and_then(Value::as_array) else {
        return Vec::new();
    };
    questions
        .iter()
        .filter_map(|value| {
            let text = value.get("question").and_then(Value::as_str)?.to_string();
            let options: Option<Vec<AgentQuestionOption>> = value
                .get("options")
                .and_then(Value::as_array)
                .map(|options| {
                    options
                        .iter()
                        .filter_map(|option| {
                            let label = option.get("label").and_then(Value::as_str)?;
                            Some(AgentQuestionOption {
                                label: label.to_string(),
                                description: option
                                    .get("description")
                                    .and_then(Value::as_str)
                                    .map(str::to_string),
                                value: None,
                            })
                        })
                        .collect()
                });
            let multiple = value
                .get("multiSelect")
                .and_then(Value::as_bool)
                .unwrap_or(false);
            let kind = if multiple {
                "multiselect"
            } else if options.is_some() {
                "select"
            } else {
                "text"
            };
            Some(AgentQuestionPrompt {
                id: text.clone(),
                header: "Question".to_string(),
                question: text,
                options,
                multiple: multiple.then_some(true),
                kind: Some(kind.to_string()),
                required: Some(true),
                allow_custom: Some(false),
                secret: Some(false),
                default_value: None,
                min: None,
                max: None,
            })
        })
        .collect()
}

fn register_acp_question(
    app: &AppHandle,
    state: &mut AgentState,
    thread_id: String,
    child: Option<AgentSubagent>,
    raw_id: Value,
    prompts: Vec<AgentQuestionPrompt>,
    custom: bool,
) {
    let run_id = active_run_id(state, &thread_id).unwrap_or_default();
    let driver = active_driver(state);
    let question = AgentQuestion {
        id: new_id("question"),
        thread_id: thread_id.clone(),
        run_id,
        provider_request_id: raw_id.to_string(),
        questions: prompts,
        answers: None,
        status: "pending".to_string(),
        source_subagent_id: child.as_ref().map(|entry| entry.id.clone()),
        source_title: child.as_ref().map(|entry| entry.title.clone()),
        driver,
        created_at: iso_now(),
    };
    let stored = if custom {
        json!({ "id": raw_id, "kind": "ask_user_question" })
    } else {
        raw_id
    };
    state.acp_questions.insert(question.id.clone(), stored);
    state
        .questions
        .insert(question.id.clone(), question.clone());
    let _ = state.store.append_record(
        &thread_id,
        &AgentRecord::Question {
            question: question.clone(),
        },
    );
    set_thread_ui(state, &thread_id, "needs-input");
    let _ = save_threads(state);
    events::emit(app, events::QUESTION_REQUESTED, &question);
}

fn handle_acp_custom_question(
    app: &AppHandle,
    inner: &Arc<Mutex<AgentState>>,
    client: &AcpClient,
    raw_id: Value,
    params: &Value,
) {
    let session_id = params
        .get("sessionId")
        .and_then(Value::as_str)
        .unwrap_or_default();
    let prompts = parse_grok_questions(params);
    let mut state = inner
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    let child = state.subagents.get(session_id).cloned();
    let Some(thread_id) = child
        .as_ref()
        .map(|entry| entry.thread_id.clone())
        .or_else(|| acp_thread_for_session(&state, session_id))
    else {
        let _ = client.reply_error(&raw_id, -32600, "Unknown ACP session.");
        return;
    };
    if prompts.is_empty() {
        let _ = client.reply(&raw_id, json!({ "outcome": "skip_interview" }));
        return;
    }
    register_acp_question(app, &mut state, thread_id, child, raw_id, prompts, true);
}

fn handle_acp_elicitation(
    app: &AppHandle,
    inner: &Arc<Mutex<AgentState>>,
    client: &AcpClient,
    raw_id: Value,
    params: &Value,
) {
    if params.get("mode").and_then(Value::as_str).unwrap_or("form") != "form" {
        let _ = client.reply_error(&raw_id, -32602, "Arc supports form elicitation only.");
        return;
    }
    let session_id = params
        .get("sessionId")
        .and_then(Value::as_str)
        .unwrap_or_default();
    let prompts = parse_acp_elicitation(params);
    let mut state = inner
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    let child = state.subagents.get(session_id).cloned();
    let Some(thread_id) = child
        .as_ref()
        .map(|entry| entry.thread_id.clone())
        .or_else(|| acp_thread_for_session(&state, session_id))
    else {
        let _ = client.reply_error(&raw_id, -32600, "Unknown ACP session.");
        return;
    };
    if prompts.is_empty() {
        let _ = client.reply(
            &raw_id,
            json!({ "action": "decline", "content": Value::Null }),
        );
        return;
    }
    register_acp_question(app, &mut state, thread_id, child, raw_id, prompts, false);
}

fn handle_acp_request(
    app: &AppHandle,
    inner: &Arc<Mutex<AgentState>>,
    client: &AcpClient,
    value: &Value,
) {
    let method = value.get("method").and_then(Value::as_str).unwrap_or("");
    let Some(raw_id) = value.get("id").cloned() else {
        return;
    };
    let params = value.get("params").cloned().unwrap_or(Value::Null);
    if method == "elicitation/create" {
        handle_acp_elicitation(app, inner, client, raw_id, &params);
        return;
    }
    if method == "_x.ai/ask_user_question" {
        handle_acp_custom_question(app, inner, client, raw_id, &params);
        return;
    }
    if method != "session/request_permission" {
        let _ = client.reply_error(&raw_id, -32601, "Method not supported by Arc.");
        return;
    }
    let session_id = params
        .get("sessionId")
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_string();
    let mut state = inner
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    let child = state.subagents.get(&session_id).cloned();
    let Some(thread_id) = acp_thread_for_session(&state, &session_id) else {
        let _ = client.reply(&raw_id, json!({ "outcome": { "outcome": "cancelled" } }));
        return;
    };
    let tool = params.get("toolCall").cloned().unwrap_or(Value::Null);
    let title = tool
        .get("title")
        .and_then(Value::as_str)
        .filter(|title| !title.is_empty())
        .unwrap_or("Permission required")
        .to_string();
    let detail = tool
        .get("name")
        .and_then(Value::as_str)
        .or_else(|| tool.get("kind").and_then(Value::as_str))
        .unwrap_or("Tool call")
        .to_string();
    let options = params
        .get("options")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();
    let mode = state
        .threads
        .iter()
        .find(|thread| thread.id == thread_id)
        .map(|thread| thread.permission_mode.clone())
        .unwrap_or_else(|| PERMISSION_MODE_SUPERVISED.to_string());
    if permissions::should_auto_approve(&mode, &detail, &title) {
        let chosen = options
            .iter()
            .find(|option| option.get("kind").and_then(Value::as_str) == Some("allow_once"))
            .or_else(|| {
                options.iter().find(|option| {
                    option.get("kind").and_then(Value::as_str) == Some("allow_always")
                })
            })
            .and_then(|option| option.get("optionId").and_then(Value::as_str));
        if let Some(option_id) = chosen {
            let _ = client.reply(
                &raw_id,
                json!({ "outcome": { "outcome": "selected", "optionId": option_id } }),
            );
            set_thread_ui(&mut state, &thread_id, "working");
            return;
        }
    }
    let approval = AgentApproval {
        id: new_id("approval"),
        thread_id: thread_id.clone(),
        run_id: active_run_id(&state, &thread_id).unwrap_or_default(),
        provider_request_id: raw_id.to_string(),
        title,
        detail,
        action: tool.get("name").and_then(Value::as_str).map(str::to_string),
        resources: tool
            .get("locations")
            .and_then(Value::as_array)
            .map(|locations| {
                locations
                    .iter()
                    .filter_map(|location| {
                        location
                            .get("path")
                            .and_then(Value::as_str)
                            .map(str::to_string)
                    })
                    .collect()
            }),
        decision: None,
        subagent_id: child.as_ref().map(|entry| entry.id.clone()),
        provider_session_id: Some(session_id.clone()),
        source_title: child.as_ref().map(|entry| entry.title.clone()),
        created_at: iso_now(),
        resolved_at: None,
    };
    state
        .approvals
        .insert(approval.id.clone(), approval.clone());
    state
        .acp_requests
        .insert(approval.id.clone(), AcpApprovalRequest { raw_id, options });
    let _ = state.store.append_record(
        &thread_id,
        &AgentRecord::Approval {
            approval: approval.clone(),
        },
    );
    if let Some(index) = thread_index(&state, &thread_id) {
        state.threads[index].ui_status = "needs-input".to_string();
        let thread = state.threads[index].clone();
        let _ = save_threads(&state);
        events::emit(app, events::THREAD_UPDATED, &thread);
    }
    events::emit(app, events::APPROVAL_REQUESTED, &approval);
}

fn acp_thread_for_session(state: &AgentState, session_id: &str) -> Option<String> {
    acp_session_thread(&state.acp_sessions, session_id).or_else(|| {
        state
            .subagents
            .get(session_id)
            .map(|child| child.thread_id.clone())
    })
}

fn acp_session_thread(sessions: &HashMap<String, String>, session_id: &str) -> Option<String> {
    sessions
        .iter()
        .find_map(|(thread_id, session)| (session == session_id).then(|| thread_id.clone()))
}

fn append_subagent_text(
    app: &AppHandle,
    state: &mut AgentState,
    subagent: &AgentSubagent,
    run_id: &str,
    item_id: &str,
    delta: &str,
    reasoning: bool,
) {
    let item_id = format!("{}:{}", subagent.id, item_id);
    let items = state.items.entry(subagent.thread_id.clone()).or_default();
    let index = match items.iter().position(|item| item.id == item_id) {
        Some(index) => index,
        None => {
            items.push(AgentItem {
                id: item_id,
                run_id: run_id.to_string(),
                kind: "assistant".to_string(),
                text: Some(String::new()),
                reasoning: None,
                name: None,
                input: None,
                output: None,
                status: None,
                message: None,
                subagent_id: Some(subagent.id.clone()),
                created_at: iso_now(),
            });
            items.len() - 1
        }
    };
    if reasoning {
        items[index]
            .reasoning
            .get_or_insert_with(String::new)
            .push_str(delta);
    } else {
        items[index]
            .text
            .get_or_insert_with(String::new)
            .push_str(delta);
    }
    let stored = items[index].clone();
    trim_items(items);
    if state.store.stream_item(&subagent.thread_id, &stored) {
        events::emit(app, events::ITEM_UPDATED, &stored);
    }
}

fn apply_acp_subagent_update(
    app: &AppHandle,
    state: &mut AgentState,
    update: &Value,
    kind: &str,
    subagent: &AgentSubagent,
) {
    let run_id = active_run_id(state, &subagent.thread_id).unwrap_or_default();
    match kind {
        "agent_message_chunk" => {
            if let Some(text) = update
                .get("content")
                .filter(|content| content.get("type").and_then(Value::as_str) == Some("text"))
                .and_then(|content| content.get("text"))
                .and_then(Value::as_str)
            {
                let item_id = match update.get("messageId").and_then(Value::as_str) {
                    Some(id) => format!("acp-{id}"),
                    None => acp_fallback_item_id(state, &subagent.id, &run_id, false),
                };
                append_subagent_text(app, state, subagent, &run_id, &item_id, text, false);
                set_subagent_status(
                    app,
                    state,
                    &subagent.id,
                    "running",
                    Some("Writing".to_string()),
                );
            }
        }
        "agent_thought_chunk" => {
            if let Some(text) = update
                .get("content")
                .filter(|content| content.get("type").and_then(Value::as_str) == Some("text"))
                .and_then(|content| content.get("text"))
                .and_then(Value::as_str)
            {
                let item_id = match update.get("messageId").and_then(Value::as_str) {
                    Some(id) => format!("acp-{id}-thought"),
                    None => acp_fallback_item_id(state, &subagent.id, &run_id, true),
                };
                append_subagent_text(app, state, subagent, &run_id, &item_id, text, true);
            }
        }
        "tool_call" => {
            end_acp_segment(state, &subagent.id);
            if let Some(item) = acp_tool_item(update, &run_id) {
                set_subagent_status(
                    app,
                    state,
                    &subagent.id,
                    "running",
                    Some("Running tool".to_string()),
                );
                append_subagent_item(app, state, subagent, item);
            }
        }
        "tool_call_update" => {
            let Some(tool_id) = update.get("toolCallId").and_then(Value::as_str) else {
                return;
            };
            let item_id = format!("{}:{tool_id}", subagent.id);
            let existing = state
                .items
                .get(&subagent.thread_id)
                .and_then(|items| items.iter().find(|item| item.id == item_id))
                .cloned();
            let mut item = existing.unwrap_or_else(|| AgentItem {
                id: tool_id.to_string(),
                run_id: run_id.clone(),
                kind: "tool".to_string(),
                text: None,
                reasoning: None,
                name: Some("tool".to_string()),
                input: None,
                output: None,
                status: Some("running".to_string()),
                message: None,
                subagent_id: None,
                created_at: iso_now(),
            });
            if let Some(title) = update.get("title").and_then(Value::as_str) {
                item.name = Some(title.to_string());
            } else if let Some(name) = update.get("name").and_then(Value::as_str) {
                item.name = Some(name.to_string());
            }
            if let Some(status) = update.get("status").and_then(Value::as_str) {
                item.status = Some(acp_tool_status(status).to_string());
            }
            if let Some(raw_input) = update.get("rawInput").filter(|value| !value.is_null()) {
                item.input = Some(raw_input.clone());
            }
            if let Some(raw_output) = update.get("rawOutput").filter(|value| !value.is_null()) {
                item.output = Some(raw_output.clone());
            }
            if let Some(text) = update.get("content").and_then(acp_content_text) {
                item.output = Some(Value::String(text));
            }
            let status = item.status.clone().unwrap_or_else(|| "running".to_string());
            append_subagent_item(app, state, subagent, item);
            if status == "running" {
                set_subagent_status(
                    app,
                    state,
                    &subagent.id,
                    "running",
                    Some("Running tool".to_string()),
                );
            }
        }
        "plan" => {
            let text = update
                .get("entries")
                .and_then(Value::as_array)
                .map(|entries| {
                    entries
                        .iter()
                        .filter_map(|entry| {
                            entry.get("content").and_then(Value::as_str).map(|content| {
                                let status = entry
                                    .get("status")
                                    .and_then(Value::as_str)
                                    .unwrap_or("pending");
                                format!("[{status}] {content}")
                            })
                        })
                        .collect::<Vec<_>>()
                        .join("\n")
                })
                .unwrap_or_default();
            if !text.is_empty() {
                append_subagent_item(
                    app,
                    state,
                    subagent,
                    AgentItem {
                        id: format!("acp-{run_id}-plan"),
                        run_id,
                        kind: "info".to_string(),
                        text: Some(text),
                        reasoning: None,
                        name: None,
                        input: None,
                        output: None,
                        status: None,
                        message: None,
                        subagent_id: None,
                        created_at: iso_now(),
                    },
                );
            }
        }
        _ => {}
    }
}

fn handle_acp_notification(app: &AppHandle, inner: &Arc<Mutex<AgentState>>, value: &Value) {
    let method = value.get("method").and_then(Value::as_str).unwrap_or("");
    if method != "session/update" {
        return;
    }
    let params = value.get("params").cloned().unwrap_or(Value::Null);
    let Some(session_id) = params.get("sessionId").and_then(Value::as_str) else {
        return;
    };
    let Some(update) = params.get("update") else {
        return;
    };
    let kind = update
        .get("sessionUpdate")
        .and_then(Value::as_str)
        .unwrap_or("");
    let mut state = inner
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    if kind == "subagent_update" {
        let Some(child_id) = update.get("sessionId").and_then(Value::as_str) else {
            return;
        };
        let parent = state.subagents.get(session_id).cloned();
        let Some(thread_id) = parent
            .as_ref()
            .map(|entry| entry.thread_id.clone())
            .or_else(|| acp_session_thread(&state.acp_sessions, session_id))
        else {
            return;
        };
        let state_value = update.get("state").cloned().unwrap_or(Value::Null);
        let stop_reason = state_value.get("stopReason").and_then(Value::as_str);
        let status = match stop_reason {
            Some("error") => "failed",
            Some("cancelled") => "idle",
            _ => match state_value.get("state").and_then(Value::as_str) {
                Some("running") => "running",
                Some("requires_action") => "waiting",
                Some("idle") => "idle",
                Some("completed") => "completed",
                Some("unknown") => "unknown",
                _ => "starting",
            },
        };
        let agent = update
            .get("agent")
            .and_then(Value::as_str)
            .map(str::to_string)
            .or_else(|| {
                update
                    .get("capabilities")
                    .and_then(|capabilities| capabilities.get("agent"))
                    .and_then(Value::as_str)
                    .map(str::to_string)
            });
        let title = update
            .get("title")
            .and_then(Value::as_str)
            .filter(|title| !title.trim().is_empty())
            .map(str::to_string)
            .or_else(|| agent.clone())
            .unwrap_or_else(|| "Subagent".to_string());
        let subagent = AgentSubagent {
            id: child_id.to_string(),
            thread_id,
            parent_subagent_id: parent.map(|entry| entry.id),
            title,
            agent,
            status: status.to_string(),
            last_activity: update
                .get("description")
                .and_then(Value::as_str)
                .map(str::to_string)
                .or_else(|| {
                    state_value
                        .get("message")
                        .and_then(Value::as_str)
                        .map(str::to_string)
                }),
            started_at: String::new(),
            updated_at: String::new(),
        };
        upsert_subagent(app, &mut state, subagent);
        return;
    }
    if let Some(subagent) = state.subagents.get(session_id).cloned() {
        apply_acp_subagent_update(app, &mut state, update, kind, &subagent);
        return;
    }
    let Some(thread_id) = acp_thread_for_session(&state, session_id) else {
        return;
    };
    let run_id = active_run_id(&state, &thread_id).unwrap_or_default();
    match kind {
        "usage_update" => {
            if let Some(usage) = acp_context_usage(update) {
                set_thread_context_usage(app, &mut state, &thread_id, usage);
            }
        }
        "agent_message_chunk" => {
            if let Some(text) = update
                .get("content")
                .filter(|content| content.get("type").and_then(Value::as_str) == Some("text"))
                .and_then(|content| content.get("text"))
                .and_then(Value::as_str)
            {
                let item_id = match update.get("messageId").and_then(Value::as_str) {
                    Some(id) => format!("acp-{id}"),
                    None => acp_fallback_item_id(&mut state, &thread_id, &run_id, false),
                };
                append_codex_text(app, &mut state, &thread_id, &run_id, &item_id, text, false);
            }
        }
        "agent_thought_chunk" => {
            if let Some(text) = update
                .get("content")
                .filter(|content| content.get("type").and_then(Value::as_str) == Some("text"))
                .and_then(|content| content.get("text"))
                .and_then(Value::as_str)
            {
                let item_id = match update.get("messageId").and_then(Value::as_str) {
                    Some(id) => format!("acp-{id}-thought"),
                    None => acp_fallback_item_id(&mut state, &thread_id, &run_id, true),
                };
                append_codex_text(app, &mut state, &thread_id, &run_id, &item_id, text, true);
            }
        }
        "tool_call" => {
            end_acp_segment(&mut state, &thread_id);
            if let Some(item) = acp_tool_item(update, &run_id) {
                upsert_part_item(app, &mut state, &thread_id, item);
            }
        }
        "tool_call_update" => {
            let Some(tool_id) = update.get("toolCallId").and_then(Value::as_str) else {
                return;
            };
            let item_id = tool_id.to_string();
            let existing = state
                .items
                .get(&thread_id)
                .and_then(|items| items.iter().find(|item| item.id == item_id))
                .cloned();
            let mut item = existing.unwrap_or_else(|| AgentItem {
                id: item_id.clone(),
                run_id: run_id.clone(),
                kind: "tool".to_string(),
                text: None,
                reasoning: None,
                name: Some("tool".to_string()),
                input: None,
                output: None,
                status: Some("running".to_string()),
                message: None,
                subagent_id: None,
                created_at: iso_now(),
            });
            if let Some(title) = update.get("title").and_then(Value::as_str) {
                item.name = Some(title.to_string());
            } else if let Some(name) = update.get("name").and_then(Value::as_str) {
                item.name = Some(name.to_string());
            }
            if let Some(status) = update.get("status").and_then(Value::as_str) {
                item.status = Some(acp_tool_status(status).to_string());
            }
            if let Some(raw_input) = update.get("rawInput").filter(|value| !value.is_null()) {
                item.input = Some(raw_input.clone());
            }
            if let Some(raw_output) = update.get("rawOutput").filter(|value| !value.is_null()) {
                item.output = Some(raw_output.clone());
            }
            if let Some(text) = update.get("content").and_then(acp_content_text) {
                item.output = Some(Value::String(text));
            }
            upsert_part_item(app, &mut state, &thread_id, item);
        }
        "plan" => {
            let text = update
                .get("entries")
                .and_then(Value::as_array)
                .map(|entries| {
                    entries
                        .iter()
                        .filter_map(|entry| {
                            entry.get("content").and_then(Value::as_str).map(|content| {
                                let status = entry
                                    .get("status")
                                    .and_then(Value::as_str)
                                    .unwrap_or("pending");
                                format!("[{status}] {content}")
                            })
                        })
                        .collect::<Vec<_>>()
                        .join("\n")
                })
                .unwrap_or_default();
            if !text.is_empty() {
                upsert_part_item(
                    app,
                    &mut state,
                    &thread_id,
                    AgentItem {
                        id: format!("acp-{run_id}-plan"),
                        run_id: run_id.clone(),
                        kind: "info".to_string(),
                        text: Some(text),
                        reasoning: None,
                        name: None,
                        input: None,
                        output: None,
                        status: None,
                        message: None,
                        subagent_id: None,
                        created_at: iso_now(),
                    },
                );
            }
        }
        _ => {}
    }
}

fn acp_tool_status(status: &str) -> &'static str {
    match status {
        "pending" | "in_progress" => "running",
        "failed" => "failed",
        _ => "success",
    }
}

fn acp_content_text(content: &Value) -> Option<String> {
    let entries = content.as_array()?;
    let text = entries
        .iter()
        .filter_map(|entry| {
            entry
                .get("content")
                .or_else(|| entry.get("text").map(|_| entry))
                .and_then(|inner| {
                    if inner.get("type").and_then(Value::as_str) == Some("text") {
                        inner.get("text").and_then(Value::as_str)
                    } else {
                        None
                    }
                })
        })
        .collect::<Vec<_>>()
        .join("\n");
    (!text.is_empty()).then_some(text)
}

fn acp_tool_item(item: &Value, run_id: &str) -> Option<AgentItem> {
    let id = item.get("toolCallId").and_then(Value::as_str)?.to_string();
    let name = item
        .get("title")
        .and_then(Value::as_str)
        .or_else(|| item.get("name").and_then(Value::as_str))
        .unwrap_or("tool")
        .to_string();
    Some(AgentItem {
        id,
        run_id: run_id.to_string(),
        kind: "tool".to_string(),
        text: None,
        reasoning: None,
        name: Some(name),
        input: item
            .get("rawInput")
            .cloned()
            .filter(|value| !value.is_null()),
        output: item
            .get("rawOutput")
            .cloned()
            .filter(|value| !value.is_null()),
        status: Some(
            acp_tool_status(
                item.get("status")
                    .and_then(Value::as_str)
                    .unwrap_or("pending"),
            )
            .to_string(),
        ),
        message: None,
        subagent_id: None,
        created_at: iso_now(),
    })
}

fn acp_send(
    app: &AppHandle,
    manager: &AgentManager,
    thread_id: String,
    text: String,
    model: Option<AgentModelRef>,
) -> Result<String, String> {
    let (run_id, thread, project, client, session, seed) = {
        let mut state = manager.lock();
        let index =
            thread_index(&state, &thread_id).ok_or_else(|| "Chat not found.".to_string())?;
        let thread = state.threads[index].clone();
        if !project_trusted(&state, &thread.project_id) {
            return Err("Grant trust to this project before sending a message.".to_string());
        }
        if active_run_id(&state, &thread_id).is_some() {
            return Err("This chat already has a running request. Stop it first.".to_string());
        }
        let provider = state
            .providers
            .iter()
            .find(|provider| provider.id == thread.provider_instance_id)
            .cloned()
            .ok_or_else(|| "Provider instance not found.".to_string())?;
        if !is_acp_driver(&provider.driver) {
            return Err("This chat does not use an ACP provider.".to_string());
        }
        if state.active_provider.as_deref() != Some(provider.id.as_str()) {
            return Err(format!(
                "Start the {} provider before sending.",
                provider.label
            ));
        }
        let client = state
            .acp
            .as_ref()
            .map(|runtime| runtime.client.clone())
            .ok_or_else(|| "The ACP provider is not running. Start it first.".to_string())?;
        let project =
            thread_working_path(&state, &thread).ok_or_else(|| "Project not found.".to_string())?;
        if model.is_some() && model != thread.model {
            state.threads[index].model = model.clone();
        }
        let now = iso_now();
        let run = AgentRun {
            id: new_id("run"),
            thread_id: thread_id.clone(),
            status: "starting".to_string(),
            started_at: now.clone(),
            ended_at: None,
            error: None,
        };
        let run_id = run.id.clone();
        state.runs.insert(run.id.clone(), run.clone());
        state.acp_segments.remove(&thread_id);
        state.threads[index].ui_status = "working".to_string();
        state.threads[index].updated_at = now;
        ensure_thread_loaded(&mut state, &thread_id);
        state
            .store
            .append_record(&thread_id, &AgentRecord::Run { run: run.clone() })?;
        let seed = build_pending_handoff(&state, &thread_id, &project, &provider.label);
        let user_item = AgentItem {
            id: new_id("user"),
            run_id: run_id.clone(),
            kind: "user".to_string(),
            text: Some(text.clone()),
            reasoning: None,
            name: None,
            input: None,
            output: None,
            status: None,
            message: None,
            subagent_id: None,
            created_at: iso_now(),
        };
        state
            .items
            .entry(thread_id.clone())
            .or_default()
            .push(user_item.clone());
        state.store.append_record(
            &thread_id,
            &AgentRecord::Item {
                item: user_item.clone(),
            },
        )?;
        let thread = state.threads[index].clone();
        save_threads(&state)?;
        events::emit(app, events::THREAD_UPDATED, &thread);
        events::emit(app, events::RUN_UPDATED, &run);
        events::emit(app, events::ITEM_UPDATED, &user_item);
        let session = state.acp_sessions.get(&thread_id).cloned();
        (run_id, thread, project, client, session, seed)
    };
    let session = match session {
        Some(session) => session,
        None => {
            let response =
                match client.request("session/new", json!({ "cwd": project, "mcpServers": [] })) {
                    Ok(response) => response,
                    Err(error) => {
                        fail_run(app, &manager.inner, &thread_id, &run_id, &error);
                        return Err(error);
                    }
                };
            let Some(session) = response
                .get("sessionId")
                .and_then(Value::as_str)
                .map(str::to_string)
            else {
                let error = "The ACP provider did not return a session id.".to_string();
                fail_run(app, &manager.inner, &thread_id, &run_id, &error);
                return Err(error);
            };
            let mut state = manager.lock();
            state
                .acp_sessions
                .insert(thread_id.clone(), session.clone());
            cache_acp_models(&mut state, &thread.provider_instance_id, &response);
            if let Some(index) = thread_index(&state, &thread_id) {
                state.threads[index].native_session_id = Some(session.clone());
                let _ = save_threads(&state);
                let thread = state.threads[index].clone();
                events::emit(app, events::THREAD_UPDATED, &thread);
            }
            session
        }
    };
    if let Some(model) = thread.model.as_ref() {
        if model.model_id != "default" {
            let _ = client.request(
                "session/set_config_option",
                json!({
                    "sessionId": session,
                    "configId": "model",
                    "value": model.model_id,
                }),
            );
        }
    }
    let inner = manager.inner.clone();
    let prompt_app = app.clone();
    let prompt_client = client.clone();
    let prompt_thread = thread_id.clone();
    let prompt_run = run_id.clone();
    let prompt_session = session.clone();
    let outgoing = handoff::compose(seed.as_ref(), &text);
    thread::spawn(move || {
        let result = prompt_client.request_wait(
            "session/prompt",
            json!({
                "sessionId": prompt_session,
                "prompt": [{ "type": "text", "text": outgoing }],
            }),
        );
        match result {
            Ok(response) => {
                let stopped =
                    response.get("stopReason").and_then(Value::as_str) == Some("cancelled");
                let mut state = inner
                    .lock()
                    .unwrap_or_else(|poisoned| poisoned.into_inner());
                clear_handoff_pending(&prompt_app, &mut state, &prompt_thread);
                if stopped {
                    finish_run(&prompt_app, &mut state, &prompt_thread, "stopped", None);
                } else {
                    finish_run(&prompt_app, &mut state, &prompt_thread, "completed", None);
                }
            }
            Err(error) => {
                fail_run(&prompt_app, &inner, &prompt_thread, &prompt_run, &error);
            }
        }
    });
    Ok(run_id)
}

fn acp_interrupt(manager: &AgentManager, thread_id: &str) -> Result<(), String> {
    let (client, session) = {
        let state = manager.lock();
        let client = state
            .acp
            .as_ref()
            .map(|runtime| runtime.client.clone())
            .ok_or_else(|| "The ACP provider is not running.".to_string())?;
        let session = state
            .acp_sessions
            .get(thread_id)
            .cloned()
            .ok_or_else(|| "The ACP session was not found.".to_string())?;
        (client, session)
    };
    client.notify("session/cancel", json!({ "sessionId": session }))
}

fn stop_provider(app: &AppHandle, manager: &AgentManager, processes: &ProcessManager) {
    let mut state = manager.lock();
    stop_event_threads(&mut state);
    state.store.flush_streaming(None);
    let now = iso_now();
    let run_ids: Vec<String> = state
        .runs
        .values()
        .filter(|run| active_run(run.status.as_str()))
        .map(|run| run.id.clone())
        .collect();
    let mut thread_ids = HashSet::new();
    for run_id in run_ids {
        if let Some(run) = state.runs.get_mut(&run_id) {
            run.status = "stopped".to_string();
            run.ended_at = Some(now.clone());
            run.error = Some("The provider was stopped while the chat was running.".to_string());
            thread_ids.insert(run.thread_id.clone());
            let run = run.clone();
            let _ = state
                .store
                .append_record(&run.thread_id, &AgentRecord::Run { run: run.clone() });
            events::emit(app, events::RUN_UPDATED, &run);
        }
    }
    let changed = !thread_ids.is_empty();
    for thread_id in thread_ids {
        if let Some(index) = thread_index(&state, &thread_id) {
            state.threads[index].ui_status = "idle".to_string();
            state.threads[index].updated_at = now.clone();
            let thread = state.threads[index].clone();
            events::emit(app, events::THREAD_UPDATED, &thread);
        }
    }
    if changed {
        let _ = save_threads(&state);
    }
    if let Some(server) = state.server.as_ref() {
        let api = opencode::Api::new(server.port, &server.password, &server.version);
        if !api.v2() {
            let _ = opencode::request(&api, "POST", "/instance/dispose", None, Some(json!({})));
        }
    }
    if let Some(mut server) = state.server.take() {
        server.stop(processes);
    }
    if let Some(mut runtime) = state.codex.take() {
        if let Some(managed) = runtime.managed_id {
            processes.stop(managed, Duration::from_millis(500));
        } else {
            let _ = runtime.child.kill();
        }
        let _ = runtime.child.wait();
        let _ = runtime.reader;
    }
    state.codex_loaded_threads.clear();
    state.codex_turns.clear();
    if let Some(runtime) = state.acp.as_ref() {
        for stored in state.acp_questions.values() {
            if let Some(raw_id) = acp_custom_question(stored) {
                let _ = runtime
                    .client
                    .reply(raw_id, json!({ "outcome": "skip_interview" }));
            } else {
                let _ = runtime.client.reply(stored, json!({ "action": "cancel" }));
            }
        }
    }
    let expired: Vec<String> = state
        .codex_questions
        .keys()
        .chain(state.acp_questions.keys())
        .cloned()
        .collect();
    for id in expired {
        expire_question(app, &mut state, &id);
    }
    state.codex_requests.clear();
    state.codex_questions.clear();
    if let Some(mut runtime) = state.acp.take() {
        runtime.client.fail_pending();
        if let Some(managed) = runtime.managed_id {
            processes.stop(managed, Duration::from_millis(500));
        } else {
            let _ = runtime.child.kill();
        }
        let _ = runtime.child.wait();
        let _ = runtime.reader;
    }
    state.acp_sessions.clear();
    state.acp_requests.clear();
    state.acp_questions.clear();
    mark_children_unknown(app, &mut state, None);
    for run in state.runs.values_mut() {
        if active_run(run.status.as_str()) {
            run.status = "stopped".to_string();
            run.ended_at = Some(iso_now());
            run.error = Some("The provider was stopped.".to_string());
        }
    }
    let status = status_payload(&state, None);
    events::emit(app, events::PROVIDER_STATUS, &status);
}

fn stop_event_threads(state: &mut AgentState) {
    if let Some(stop) = state.event_stop.take() {
        stop.store(true, Ordering::Relaxed);
    }
    state.event_sender = None;
    state.event_streams.clear();
    state.event_project_stops.clear();
    state.consumer_thread.take();
}

fn stop_project_stream(state: &mut AgentState, directory: &str) {
    if let Some(stop) = state.event_project_stops.remove(directory) {
        stop.store(true, Ordering::Relaxed);
    }
}

fn spawn_project_stream(
    state: &mut AgentState,
    api: &opencode::Api,
    stop: &Arc<AtomicBool>,
    sender: &Sender<StreamMessage>,
    directory: String,
) {
    let api = api.clone();
    let stop = stop.clone();
    let project_stop = Arc::new(AtomicBool::new(false));
    state
        .event_project_stops
        .insert(directory.clone(), project_stop.clone());
    let sender = sender.clone();
    let handle = thread::spawn(move || {
        opencode::event_stream_loop(&api, &stop, &project_stop, sender, Some(&directory));
    });
    state.event_streams.push(handle);
}

fn backfill_opencode_subagents(
    app: &AppHandle,
    inner: &Arc<Mutex<AgentState>>,
    thread: &AgentThread,
) {
    let Some(root_session) = thread.native_session_id.clone() else {
        return;
    };
    let (api, project) = {
        let state = inner
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        let is_opencode = state
            .providers
            .iter()
            .find(|provider| provider.id == thread.provider_instance_id)
            .map(|provider| provider.driver == "opencode")
            .unwrap_or(false);
        if !is_opencode {
            return;
        }
        let Some(server) = state.server.as_ref() else {
            return;
        };
        let api = opencode::Api::new(server.port, &server.password, &server.version);
        let Some(project) = thread_working_path(&state, thread) else {
            return;
        };
        (api, project)
    };
    let mut visited = HashSet::new();
    let mut queue = vec![(root_session, None::<String>)];
    while let Some((parent_id, parent_subagent_id)) = queue.pop() {
        if !visited.insert(parent_id.clone()) || visited.len() > 200 {
            continue;
        }
        let Ok(children) = opencode::session_children(&api, &project, &parent_id) else {
            continue;
        };
        for child in children {
            let title = child
                .title
                .clone()
                .or_else(|| child.agent.clone())
                .unwrap_or_else(|| "Subagent".to_string());
            let mut state = inner
                .lock()
                .unwrap_or_else(|poisoned| poisoned.into_inner());
            let status = state
                .subagents
                .get(&child.id)
                .map(|entry| entry.status.clone())
                .unwrap_or_else(|| "idle".to_string());
            let subagent = AgentSubagent {
                id: child.id.clone(),
                thread_id: thread.id.clone(),
                parent_subagent_id: parent_subagent_id.clone(),
                title,
                agent: child.agent.clone(),
                status,
                last_activity: None,
                started_at: String::new(),
                updated_at: String::new(),
            };
            upsert_subagent(app, &mut state, subagent);
            queue.push((child.id.clone(), Some(child.id)));
        }
    }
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

#[tauri::command]
pub fn agent_model_cache(state: State<'_, AgentManager>) -> HashMap<String, Vec<AgentModel>> {
    state
        .lock()
        .model_cache
        .iter()
        .filter(|(_, entry)| !entry.models.is_empty())
        .map(|(id, entry)| (id.clone(), entry.models.clone()))
        .collect()
}

#[tauri::command(async)]
pub async fn agent_model_list(
    app: AppHandle,
    provider_instance_id: String,
) -> Result<Vec<AgentModel>, String> {
    blocking(move || model_list(&app, &provider_instance_id)).await
}

fn model_list(app: &AppHandle, provider_instance_id: &str) -> Result<Vec<AgentModel>, String> {
    let manager = app.state::<AgentManager>();
    let processes = app.state::<ProcessManager>();
    let started = Instant::now();
    let (active, running, codex_client, acp, provider) = {
        let state = manager.lock();
        let provider = state
            .providers
            .iter()
            .find(|provider| provider.id == provider_instance_id)
            .cloned()
            .ok_or_else(|| "Provider instance not found.".to_string())?;
        let acp = state.acp.as_ref().map(|runtime| {
            (
                runtime.client.clone(),
                runtime.models.clone(),
                runtime.version.clone(),
                runtime.binary.clone(),
            )
        });
        (
            state.active_provider.as_deref() == Some(provider.id.as_str()),
            state.acp.is_some() || state.codex.is_some() || state.server.is_some(),
            state.codex.as_ref().map(|runtime| runtime.client.clone()),
            acp,
            provider,
        )
    };
    if is_terminal_driver(&provider.driver) {
        return Ok(Vec::new());
    }
    if !active || !running {
        let models = probe_models(&manager, &processes, &provider)?;
        provider_process::log_timing("models", &provider.driver, started);
        return Ok(models);
    }
    let models = if let Some((client, models, version, binary)) = acp {
        if !models.is_empty() {
            return Ok(models);
        }
        let session_started = Instant::now();
        let response = client.request(
            "session/new",
            json!({
                "cwd": std::env::temp_dir().to_string_lossy(),
                "mcpServers": [],
            }),
        )?;
        provider_process::log_timing("session_new", &provider.driver, session_started);
        let models = acp_models(&provider.id, &provider.label, &response);
        if let Some(session) = response.get("sessionId").and_then(Value::as_str) {
            let _ = client.notify("session/close", json!({ "sessionId": session }));
        }
        if !models.is_empty() {
            let mut state = manager.lock();
            if state.active_provider.as_deref() == Some(provider.id.as_str()) {
                if let Some(runtime) = state.acp.as_mut() {
                    runtime.models = models.clone();
                }
                cache_models(&mut state, &provider.id, &version, &binary, &models);
            }
        }
        models
    } else if let Some(client) = codex_client {
        let models = codex_models(&client)?;
        let mut state = manager.lock();
        let (version, binary) = running_version(&state);
        cache_models(&mut state, &provider.id, &version, &binary, &models);
        models
    } else {
        let api = opencode_api(&manager)?;
        let models = opencode::models(&api)?;
        {
            let mut state = manager.lock();
            let (version, binary) = running_version(&state);
            cache_models(&mut state, &provider.id, &version, &binary, &models);
        }
        if api.v2() {
            spawn_model_settle(app.clone(), api, provider.id.clone(), models.clone());
        }
        models
    };
    provider_process::log_timing("models", &provider.driver, started);
    Ok(models)
}

fn probe_models(
    manager: &AgentManager,
    processes: &ProcessManager,
    provider: &AgentProviderInstance,
) -> Result<Vec<AgentModel>, String> {
    if let Some(models) = cached_models(&manager.lock(), &provider.id) {
        return Ok(models);
    }
    let probe = manager.model_probe(&provider.id);
    let _guard = probe
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    if let Some(models) = cached_models(&manager.lock(), &provider.id) {
        return Ok(models);
    }
    let (version, binary, models) = if is_acp_driver(&provider.driver) {
        let (version, models) = acp_models_for_provider(provider, processes)?;
        let binary = acp_launch(
            &provider.driver,
            &provider.label,
            provider.binary_path.as_deref(),
        )
        .map(|(_, _, _, display)| display)
        .unwrap_or_default();
        (version, binary, models)
    } else if provider.driver == "opencode" {
        opencode_models_for_provider(provider, processes)?
    } else {
        return Ok(Vec::new());
    };
    cache_models(
        &mut manager.lock(),
        &provider.id,
        &version,
        &binary,
        &models,
    );
    Ok(models)
}

fn spawn_model_settle(
    app: AppHandle,
    api: opencode::Api,
    provider_id: String,
    initial: Vec<AgentModel>,
) {
    let _ = thread::Builder::new()
        .name("arc-opencode-models".to_string())
        .spawn(move || {
            let Ok(models) = opencode::models_settled(&api) else {
                return;
            };
            if models.is_empty() || models == initial {
                return;
            }
            let manager = app.state::<AgentManager>();
            {
                let mut state = manager.lock();
                if state.active_provider.as_deref() != Some(provider_id.as_str()) {
                    return;
                }
                let (version, binary) = running_version(&state);
                cache_models(&mut state, &provider_id, &version, &binary, &models);
            }
            events::emit(
                &app,
                events::MODELS_UPDATED,
                json!({ "providerInstanceId": provider_id, "models": models }),
            );
        });
}

fn catalog_unavailable(manager: &AgentManager, provider_instance_id: &str) -> bool {
    let state = manager.lock();
    provider_is_terminal(&state, provider_instance_id)
        || state.codex.is_some()
        || state.acp.is_some()
}

#[tauri::command(async)]
pub async fn agent_agent_list(
    app: AppHandle,
    provider_instance_id: String,
) -> Result<Vec<AgentOption>, String> {
    blocking(move || {
        let manager = app.state::<AgentManager>();
        if catalog_unavailable(&manager, &provider_instance_id) {
            return Ok(Vec::new());
        }
        opencode::agents(&opencode_api(&manager)?)
    })
    .await
}

#[tauri::command(async)]
pub async fn agent_command_list(
    app: AppHandle,
    provider_instance_id: String,
) -> Result<Vec<ProviderCommand>, String> {
    blocking(move || {
        let manager = app.state::<AgentManager>();
        if catalog_unavailable(&manager, &provider_instance_id) {
            return Ok(Vec::new());
        }
        opencode::commands(&opencode_api(&manager)?)
    })
    .await
}

#[tauri::command(async)]
pub async fn agent_skill_list(
    app: AppHandle,
    provider_instance_id: String,
) -> Result<Vec<ProviderSkill>, String> {
    blocking(move || {
        let manager = app.state::<AgentManager>();
        if catalog_unavailable(&manager, &provider_instance_id) {
            return Ok(Vec::new());
        }
        opencode::skills(&opencode_api(&manager)?)
    })
    .await
}

fn opencode_api(state: &AgentManager) -> Result<opencode::Api, String> {
    let state = state.lock();
    let server = state
        .server
        .as_ref()
        .ok_or_else(|| "OpenCode is not running. Start it first.".to_string())?;
    Ok(opencode::Api::new(
        server.port,
        &server.password,
        &server.version,
    ))
}

#[tauri::command(async)]
pub async fn agent_thread_send(
    app: AppHandle,
    state: State<'_, AgentManager>,
    thread_id: String,
    text: String,
    model: Option<AgentModelRef>,
) -> Result<String, String> {
    if text.trim().is_empty() {
        return Err("A message is required.".to_string());
    }
    {
        let mut state = state.lock();
        if let Some(index) = thread_index(&state, &thread_id) {
            if let Some(provider) = provider_for_thread(&state, &state.threads[index]) {
                if is_terminal_driver(&provider.driver) {
                    return Err(format!(
                        "{} runs in the chat terminal. Type in the terminal instead.",
                        provider.label
                    ));
                }
            }
            ensure_thread_loaded(&mut state, &thread_id);
            if !thread_has_messages(&state, &thread_id) {
                let title: String = text.trim().chars().take(120).collect();
                state.threads[index].title = title;
                save_threads(&state)?;
                let thread = state.threads[index].clone();
                events::emit(&app, events::THREAD_UPDATED, &thread);
            }
        }
    }
    let driver = {
        let state = state.lock();
        state
            .threads
            .iter()
            .find(|thread| thread.id == thread_id)
            .and_then(|thread| {
                state
                    .providers
                    .iter()
                    .find(|provider| provider.id == thread.provider_instance_id)
            })
            .map(|provider| provider.driver.clone())
            .ok_or_else(|| "Chat not found.".to_string())?
    };
    if driver == "codex" {
        return codex_send(&app, &state, thread_id, text, model);
    }
    if is_acp_driver(&driver) {
        return acp_send(&app, &state, thread_id, text, model);
    }
    let (run_id, thread, project, api, seed) = {
        let mut state = state.lock();
        let index =
            thread_index(&state, &thread_id).ok_or_else(|| "Chat not found.".to_string())?;
        let thread = state.threads[index].clone();
        if !project_trusted(&state, &thread.project_id) {
            return Err("Grant trust to this project before sending a message.".to_string());
        }
        if active_run_id(&state, &thread_id).is_some() {
            return Err("This chat already has a running request. Stop it first.".to_string());
        }
        let project =
            thread_working_path(&state, &thread).ok_or_else(|| "Project not found.".to_string())?;
        let api = {
            let server = state
                .server
                .as_ref()
                .ok_or_else(|| "OpenCode is not running. Start it first.".to_string())?;
            opencode::Api::new(server.port, &server.password, &server.version)
        };
        if model.is_some() && model != thread.model {
            state.threads[index].model = model.clone();
        }
        let now = iso_now();
        let run = AgentRun {
            id: new_id("run"),
            thread_id: thread_id.clone(),
            status: "starting".to_string(),
            started_at: now.clone(),
            ended_at: None,
            error: None,
        };
        let run_id = run.id.clone();
        state.runs.insert(run.id.clone(), run.clone());
        state.threads[index].ui_status = "working".to_string();
        state.threads[index].updated_at = now;
        ensure_thread_loaded(&mut state, &thread_id);
        if let Err(error) = state
            .store
            .append_record(&thread_id, &AgentRecord::Run { run: run.clone() })
        {
            state.runs.remove(&run_id);
            state.threads[index].ui_status = "error".to_string();
            return Err(error);
        }
        let seed = {
            let label = state
                .providers
                .iter()
                .find(|provider| provider.id == thread.provider_instance_id)
                .map(|provider| provider.label.clone())
                .unwrap_or_default();
            build_pending_handoff(&state, &thread_id, &project, &label)
        };
        save_threads(&state)?;
        let thread = state.threads[index].clone();
        let local_user = AgentItem {
            id: new_id("local"),
            run_id: run_id.clone(),
            kind: "user".to_string(),
            text: Some(text.clone()),
            reasoning: None,
            name: None,
            input: None,
            output: None,
            status: None,
            message: None,
            subagent_id: None,
            created_at: iso_now(),
        };
        state
            .items
            .entry(thread_id.clone())
            .or_default()
            .push(local_user.clone());
        state.store.append_record(
            &thread_id,
            &AgentRecord::Item {
                item: local_user.clone(),
            },
        )?;
        events::emit(&app, events::THREAD_UPDATED, &thread);
        events::emit(&app, events::RUN_UPDATED, &run);
        events::emit(&app, events::ITEM_UPDATED, &local_user);
        (run_id, thread, project, api, seed)
    };
    if let Err(error) = opencode::health(&api) {
        fail_run(
            &app,
            &state.inner,
            &thread_id,
            &run_id,
            &format!("OpenCode is unavailable: {error}"),
        );
        return Err(error);
    }
    let mut native = thread.native_session_id.clone();
    if native.is_none() {
        match opencode::create_session(&api, &project, &thread.title, thread.model.as_ref()) {
            Ok(session) => {
                native = Some(session.clone());
                let mut state = state.lock();
                if let Some(index) = thread_index(&state, &thread_id) {
                    state.threads[index].native_session_id = Some(session);
                    save_threads(&state)?;
                    let thread = state.threads[index].clone();
                    events::emit(&app, events::THREAD_UPDATED, &thread);
                }
            }
            Err(error) => {
                fail_run(&app, &state.inner, &thread_id, &run_id, &error);
                return Err(error);
            }
        }
    }
    let native = native.unwrap_or_default();
    if let Err(error) = opencode::switch_model(&api, &project, &native, thread.model.as_ref()) {
        fail_run(&app, &state.inner, &thread_id, &run_id, &error);
        return Err(error);
    }
    let outgoing = handoff::compose(seed.as_ref(), &text);
    let message_id =
        match opencode::send_prompt(&api, &project, &native, &outgoing, thread.model.as_ref()) {
            Ok(id) => id,
            Err(error) => {
                fail_run(&app, &state.inner, &thread_id, &run_id, &error);
                return Err(error);
            }
        };
    let mut state = state.lock();
    clear_handoff_pending(&app, &mut state, &thread_id);
    if let Some(run) = state.runs.get_mut(&run_id) {
        run.status = "running".to_string();
    }
    let _ = message_id;
    if let Some(run) = state.runs.get(&run_id).cloned() {
        state
            .store
            .append_record(&thread_id, &AgentRecord::Run { run: run.clone() })?;
        events::emit(&app, events::RUN_UPDATED, &run);
    }
    save_threads(&state)?;
    Ok(run_id)
}

fn build_pending_handoff(
    state: &AgentState,
    thread_id: &str,
    project: &str,
    provider_label: &str,
) -> Option<handoff::Handoff> {
    if !state
        .threads
        .iter()
        .any(|thread| thread.id == thread_id && thread.handoff_pending)
    {
        return None;
    }
    let items = state.items.get(thread_id)?;
    let log_path = state
        .store
        .thread_path(thread_id)
        .ok()
        .map(|path| path.to_string_lossy().into_owned());
    handoff::build(items, project, provider_label, log_path.as_deref())
}

fn clear_handoff_pending(app: &AppHandle, state: &mut AgentState, thread_id: &str) {
    let Some(index) = thread_index(state, thread_id) else {
        return;
    };
    if !state.threads[index].handoff_pending {
        return;
    }
    state.threads[index].handoff_pending = false;
    let _ = save_threads(state);
    let thread = state.threads[index].clone();
    events::emit(app, events::THREAD_UPDATED, &thread);
}

fn fail_run(
    app: &AppHandle,
    inner: &Arc<Mutex<AgentState>>,
    thread_id: &str,
    run_id: &str,
    error: &str,
) {
    let mut state = inner
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    if let Some(run) = state.runs.get_mut(run_id) {
        run.status = "failed".to_string();
        run.ended_at = Some(iso_now());
        run.error = Some(error.to_string());
        let run = run.clone();
        let _ = state
            .store
            .append_record(thread_id, &AgentRecord::Run { run: run.clone() });
        events::emit(app, events::RUN_UPDATED, &run);
    }
    if let Some(index) = thread_index(&state, thread_id) {
        state.threads[index].ui_status = "error".to_string();
        state.threads[index].updated_at = iso_now();
        let thread = state.threads[index].clone();
        let _ = save_threads(&state);
        events::emit(app, events::THREAD_UPDATED, &thread);
    }
    let item = AgentItem {
        id: new_id("error"),
        run_id: run_id.to_string(),
        kind: "error".to_string(),
        text: None,
        reasoning: None,
        name: None,
        input: None,
        output: None,
        status: None,
        message: Some(error.to_string()),
        subagent_id: None,
        created_at: iso_now(),
    };
    state
        .items
        .entry(thread_id.to_string())
        .or_default()
        .push(item.clone());
    let _ = state
        .store
        .append_record(thread_id, &AgentRecord::Item { item: item.clone() });
    events::emit(app, events::ITEM_UPDATED, &item);
}

#[tauri::command(async)]
pub async fn agent_thread_interrupt(
    app: AppHandle,
    state: State<'_, AgentManager>,
    thread_id: String,
) -> Result<(), String> {
    {
        let manager = state.lock();
        let driver = manager
            .threads
            .iter()
            .find(|thread| thread.id == thread_id)
            .and_then(|thread| {
                manager
                    .providers
                    .iter()
                    .find(|provider| provider.id == thread.provider_instance_id)
            })
            .map(|provider| provider.driver.clone());
        drop(manager);
        if driver.as_deref() == Some("codex") {
            return codex_interrupt(&app, &state, &thread_id);
        }
        if driver.as_deref().is_some_and(is_acp_driver) {
            return acp_interrupt(&state, &thread_id);
        }
    }
    let (thread, project, run_id, api) = {
        let state = state.lock();
        let index =
            thread_index(&state, &thread_id).ok_or_else(|| "Chat not found.".to_string())?;
        let thread = state.threads[index].clone();
        let project =
            thread_working_path(&state, &thread).ok_or_else(|| "Project not found.".to_string())?;
        let run_id = active_run_id(&state, &thread_id).unwrap_or_default();
        let api = state
            .server
            .as_ref()
            .map(|server| opencode::Api::new(server.port, &server.password, &server.version))
            .ok_or_else(|| "OpenCode is not running.".to_string())?;
        (thread, project, run_id, api)
    };
    if let Some(native) = thread.native_session_id.as_deref() {
        let _ = opencode::abort(&api, &project, native);
    }
    if !run_id.is_empty() {
        let mut state = state.lock();
        if let Some(run) = state.runs.get_mut(&run_id) {
            run.status = "stopped".to_string();
            run.ended_at = Some(iso_now());
            let run = run.clone();
            let _ = state
                .store
                .append_record(&thread_id, &AgentRecord::Run { run: run.clone() });
            events::emit(&app, events::RUN_UPDATED, &run);
        }
        if let Some(index) = thread_index(&state, &thread_id) {
            state.threads[index].ui_status = "idle".to_string();
            state.threads[index].updated_at = iso_now();
            let thread = state.threads[index].clone();
            let _ = save_threads(&state);
            events::emit(&app, events::THREAD_UPDATED, &thread);
        }
    }
    Ok(())
}

fn mark_approval_resolved(
    app: &AppHandle,
    manager: &AgentManager,
    approval_id: &str,
    decision: &str,
) -> Result<(), String> {
    let mut state = manager.lock();
    state.acp_requests.remove(approval_id);
    let Some(approval) = state.approvals.get_mut(approval_id) else {
        return Ok(());
    };
    approval.decision = Some(decision.to_string());
    approval.resolved_at = Some(iso_now());
    let approval = approval.clone();
    state.store.append_record(
        &approval.thread_id,
        &AgentRecord::ApprovalResolved {
            approval_id: approval.id.clone(),
            decision: decision.to_string(),
        },
    )?;
    if let Some(index) = thread_index(&state, &approval.thread_id) {
        state.threads[index].ui_status = "working".to_string();
        let thread = state.threads[index].clone();
        let _ = save_threads(&state);
        events::emit(app, events::THREAD_UPDATED, &thread);
    }
    events::emit(app, events::APPROVAL_RESOLVED, &approval);
    Ok(())
}

#[tauri::command(async)]
pub async fn agent_approval_respond(
    app: AppHandle,
    state: State<'_, AgentManager>,
    approval_id: String,
    decision: String,
    feedback: Option<String>,
) -> Result<(), String> {
    let decision_value = permissions::validate_decision(&decision)?;
    let codex_reply = {
        let state = state.lock();
        state.codex.as_ref().and_then(|runtime| {
            state
                .codex_requests
                .get(&approval_id)
                .map(|raw| (runtime.client.clone(), raw.clone()))
        })
    };
    if let Some((client, raw_id)) = codex_reply {
        let mapped = match decision_value {
            "once" => "accept",
            "always" => "acceptForSession",
            _ => "decline",
        };
        client.reply(&raw_id, json!({ "decision": mapped }))?;
        let mut state = state.lock();
        state.codex_requests.remove(&approval_id);
        if let Some(approval) = state.approvals.get_mut(&approval_id) {
            approval.decision = Some(decision_value.to_string());
            approval.resolved_at = Some(iso_now());
            let approval = approval.clone();
            state.store.append_record(
                &approval.thread_id,
                &AgentRecord::ApprovalResolved {
                    approval_id: approval.id.clone(),
                    decision: decision_value.to_string(),
                },
            )?;
            events::emit(&app, events::APPROVAL_RESOLVED, &approval);
        }
        return Ok(());
    }
    let acp_reply = {
        let state = state.lock();
        state.acp.as_ref().and_then(|runtime| {
            state.acp_requests.get(&approval_id).map(|request| {
                (
                    runtime.client.clone(),
                    request.raw_id.clone(),
                    request.options.clone(),
                )
            })
        })
    };
    if let Some((client, raw_id, options)) = acp_reply {
        let wanted = match decision_value {
            "once" => "allow_once",
            "always" => "allow_always",
            _ => "reject_once",
        };
        let chosen = options
            .iter()
            .find(|option| option.get("kind").and_then(Value::as_str) == Some(wanted))
            .or_else(|| {
                if decision_value == "reject" {
                    options.iter().find(|option| {
                        option
                            .get("kind")
                            .and_then(Value::as_str)
                            .is_some_and(|kind| kind.starts_with("reject"))
                    })
                } else {
                    None
                }
            })
            .and_then(|option| option.get("optionId").and_then(Value::as_str));
        let outcome = match chosen {
            Some(option_id) => json!({
                "outcome": { "outcome": "selected", "optionId": option_id }
            }),
            None => json!({ "outcome": { "outcome": "cancelled" } }),
        };
        client.reply(&raw_id, outcome)?;
        mark_approval_resolved(&app, &state, &approval_id, decision_value)?;
        return Ok(());
    }
    let (approval, project, session, api) = {
        let state = state.lock();
        let approval = state
            .approvals
            .get(&approval_id)
            .cloned()
            .ok_or_else(|| "Approval not found.".to_string())?;
        let thread = state
            .threads
            .iter()
            .find(|thread| thread.id == approval.thread_id)
            .ok_or_else(|| "Chat not found.".to_string())?;
        let project =
            thread_working_path(&state, thread).ok_or_else(|| "Project not found.".to_string())?;
        let session = approval
            .provider_session_id
            .clone()
            .or_else(|| thread.native_session_id.clone())
            .ok_or_else(|| "Provider session not found.".to_string())?;
        let api = state
            .server
            .as_ref()
            .map(|server| opencode::Api::new(server.port, &server.password, &server.version))
            .ok_or_else(|| "OpenCode is not running.".to_string())?;
        (approval, project, session, api)
    };
    opencode::reply_permission(
        &api,
        &project,
        &session,
        &approval.provider_request_id,
        decision_value,
        feedback.as_deref(),
    )?;
    let mut state = state.lock();
    if let Some(approval) = state.approvals.get_mut(&approval_id) {
        approval.decision = Some(decision_value.to_string());
        approval.resolved_at = Some(iso_now());
        let approval = approval.clone();
        state.store.append_record(
            &approval.thread_id,
            &AgentRecord::ApprovalResolved {
                approval_id: approval.id.clone(),
                decision: decision_value.to_string(),
            },
        )?;
        events::emit(&app, events::APPROVAL_RESOLVED, &approval);
    }
    Ok(())
}

fn resolve_question(
    app: &AppHandle,
    state: &mut AgentState,
    question_id: &str,
    status: &str,
    answers: Option<Value>,
) -> Result<(), String> {
    let Some(question) = state.questions.get(question_id) else {
        return Err("Question not found.".to_string());
    };
    let secret = question_has_secret(question);
    let answers = if secret { None } else { answers };
    let Some(stored) = state.questions.get_mut(question_id) else {
        return Err("Question not found.".to_string());
    };
    stored.status = status.to_string();
    stored.answers = answers.clone();
    let stored = stored.clone();
    if answers.is_some() {
        state.store.append_record(
            &stored.thread_id,
            &AgentRecord::Question {
                question: stored.clone(),
            },
        )?;
    }
    state.store.append_record(
        &stored.thread_id,
        &AgentRecord::QuestionResolved {
            question_id: stored.id.clone(),
            status: status.to_string(),
        },
    )?;
    events::emit(app, events::QUESTION_RESOLVED, &stored);
    Ok(())
}

#[tauri::command(async)]
pub async fn agent_question_respond(
    app: AppHandle,
    state: State<'_, AgentManager>,
    question_id: String,
    answers: Value,
) -> Result<(), String> {
    let (question, codex, acp, api, session, directory) = {
        let state = state.lock();
        let question = state
            .questions
            .get(&question_id)
            .cloned()
            .ok_or_else(|| "Question not found.".to_string())?;
        let normalized = validate_question_answers(&question, &answers)?;
        let codex = state
            .codex
            .as_ref()
            .zip(state.codex_questions.get(&question_id))
            .map(|(runtime, raw)| (runtime.client.clone(), raw.clone()));
        let acp = state
            .acp
            .as_ref()
            .zip(state.acp_questions.get(&question_id))
            .map(|(runtime, raw)| (runtime.client.clone(), raw.clone()));
        let thread = state
            .threads
            .iter()
            .find(|thread| thread.id == question.thread_id)
            .cloned();
        let session = question.source_subagent_id.clone().or_else(|| {
            thread
                .as_ref()
                .and_then(|thread| thread.native_session_id.clone())
        });
        let directory = thread
            .as_ref()
            .and_then(|thread| thread_working_path(&state, thread));
        let api = state
            .server
            .as_ref()
            .map(|server| opencode::Api::new(server.port, &server.password, &server.version));
        (normalized, codex, acp, api, session, directory)
    };
    if let Some((client, raw_id)) = codex {
        let mut mapped = serde_json::Map::new();
        let answer_text = |value: &Value| {
            value
                .as_str()
                .map(str::to_string)
                .unwrap_or_else(|| value.to_string())
        };
        if let Value::Object(values) = &question {
            for (key, value) in values {
                let list = match value {
                    Value::Array(values) => values.iter().map(answer_text).collect::<Vec<_>>(),
                    other => vec![answer_text(other)],
                };
                mapped.insert(key.clone(), json!({ "answers": list }));
            }
        }
        client.reply(&raw_id, json!({ "answers": mapped }))?;
        let mut state = state.lock();
        state.codex_questions.remove(&question_id);
        resolve_question(&app, &mut state, &question_id, "answered", Some(question))?;
        return Ok(());
    }
    if let Some((client, stored)) = acp {
        if let Some(raw_id) = acp_custom_question(&stored) {
            client.reply(
                raw_id,
                json!({ "outcome": "accepted", "answers": question }),
            )?;
        } else {
            client.reply(&stored, json!({ "action": "accept", "content": question }))?;
        }
        let mut state = state.lock();
        state.acp_questions.remove(&question_id);
        resolve_question(&app, &mut state, &question_id, "answered", Some(question))?;
        return Ok(());
    }
    {
        let mut state = state.lock();
        let stored = state
            .questions
            .get(&question_id)
            .cloned()
            .ok_or_else(|| "Question not found.".to_string())?;
        let api = match api {
            Some(api) => api,
            None => {
                let server = state
                    .server
                    .as_ref()
                    .ok_or_else(|| "OpenCode is not running.".to_string())?;
                opencode::Api::new(server.port, &server.password, &server.version)
            }
        };
        let session = session.ok_or_else(|| "Provider session not found.".to_string())?;
        let answers = if api.v2() {
            opencode_question_answers_v2(&stored, &question)
        } else {
            json!(opencode_question_answers(&stored, &question))
        };
        opencode::reply_question(
            &api,
            directory.as_deref(),
            &session,
            &stored.provider_request_id,
            answers,
        )?;
        resolve_question(&app, &mut state, &question_id, "answered", Some(question))?;
    }
    Ok(())
}

#[tauri::command(async)]
pub async fn agent_question_reject(
    app: AppHandle,
    state: State<'_, AgentManager>,
    question_id: String,
) -> Result<(), String> {
    let (codex, acp, api, session, request_id, directory) = {
        let state = state.lock();
        let question = state
            .questions
            .get(&question_id)
            .cloned()
            .ok_or_else(|| "Question not found.".to_string())?;
        let codex = state
            .codex
            .as_ref()
            .zip(state.codex_questions.get(&question_id))
            .map(|(runtime, raw)| (runtime.client.clone(), raw.clone()));
        let acp = state
            .acp
            .as_ref()
            .zip(state.acp_questions.get(&question_id))
            .map(|(runtime, raw)| (runtime.client.clone(), raw.clone()));
        let thread = state
            .threads
            .iter()
            .find(|thread| thread.id == question.thread_id)
            .cloned();
        let session = question.source_subagent_id.clone().or_else(|| {
            thread
                .as_ref()
                .and_then(|thread| thread.native_session_id.clone())
        });
        let directory = thread
            .as_ref()
            .and_then(|thread| thread_working_path(&state, thread));
        let api = state
            .server
            .as_ref()
            .map(|server| opencode::Api::new(server.port, &server.password, &server.version));
        (
            codex,
            acp,
            api,
            session,
            question.provider_request_id,
            directory,
        )
    };
    if let Some((client, raw_id)) = codex {
        client.reply(&raw_id, json!({ "answers": {} }))?;
        let mut state = state.lock();
        state.codex_questions.remove(&question_id);
        resolve_question(&app, &mut state, &question_id, "rejected", None)?;
        return Ok(());
    }
    if let Some((client, stored)) = acp {
        if let Some(raw_id) = acp_custom_question(&stored) {
            client.reply(raw_id, json!({ "outcome": "skip_interview" }))?;
        } else {
            client.reply(&stored, json!({ "action": "decline" }))?;
        }
        let mut state = state.lock();
        state.acp_questions.remove(&question_id);
        resolve_question(&app, &mut state, &question_id, "rejected", None)?;
        return Ok(());
    }
    {
        let mut state = state.lock();
        let api = match api {
            Some(api) => api,
            None => {
                let server = state
                    .server
                    .as_ref()
                    .ok_or_else(|| "OpenCode is not running.".to_string())?;
                opencode::Api::new(server.port, &server.password, &server.version)
            }
        };
        let session = session.ok_or_else(|| "Provider session not found.".to_string())?;
        opencode::reject_question(&api, directory.as_deref(), &session, &request_id)?;
        resolve_question(&app, &mut state, &question_id, "rejected", None)?;
    }
    Ok(())
}

/// Re-emits the current thread list after a remote client reconnects or the
/// window regains focus. Never repairs runs: repair is only valid at process
/// start, and doing it here would mark live runs as stopped.
#[tauri::command(async)]
pub async fn agent_reconcile(app: AppHandle, state: State<'_, AgentManager>) -> Result<(), String> {
    let threads = state.lock().threads.clone();
    for thread in threads {
        events::emit(&app, events::THREAD_UPDATED, &thread);
    }
    Ok(())
}

// ---- Event pipeline -------------------------------------------------------

fn consume_events(
    app: AppHandle,
    inner: Arc<Mutex<AgentState>>,
    receiver: std::sync::mpsc::Receiver<StreamMessage>,
    stop: Arc<AtomicBool>,
    port: u16,
) {
    let mut pending: HashMap<String, PendingDelta> = HashMap::new();
    loop {
        match receiver.recv_timeout(Duration::from_millis(32)) {
            Ok(StreamMessage::Event(event)) => {
                let kind = event.get("type").and_then(Value::as_str).unwrap_or("");
                if kind == "message.part.delta" {
                    if let Some((key, (thread_id, subagent_id, item_id, delta))) =
                        delta_parts(&inner, &event)
                    {
                        let entry = pending
                            .entry(key)
                            .or_insert_with(|| (thread_id, subagent_id, item_id, String::new()));
                        entry.3.push_str(&delta);
                        if entry.3.len() >= 8 * 1024 {
                            flush_pending(&app, &inner, &mut pending);
                        }
                    }
                } else {
                    flush_pending(&app, &inner, &mut pending);
                    apply_event(&app, &inner, &event);
                }
            }
            Ok(StreamMessage::Disconnected) => {
                flush_pending(&app, &inner, &mut pending);
                if !stop.load(Ordering::Relaxed) {
                    mark_provider_down(&app, &inner, port);
                }
            }
            Err(RecvTimeoutError::Timeout) => flush_pending(&app, &inner, &mut pending),
            Err(RecvTimeoutError::Disconnected) => {
                flush_pending(&app, &inner, &mut pending);
                return;
            }
        }
    }
}

fn thread_for_session(state: &AgentState, session_id: &str) -> Option<String> {
    state
        .threads
        .iter()
        .find(|thread| thread.native_session_id.as_deref() == Some(session_id))
        .map(|thread| thread.id.clone())
}

fn subagent_for_provider_session(state: &AgentState, session_id: &str) -> Option<AgentSubagent> {
    state.subagents.get(session_id).cloned()
}

fn root_thread_for_provider_session(state: &AgentState, session_id: &str) -> Option<String> {
    thread_for_session(state, session_id).or_else(|| {
        state
            .subagents
            .get(session_id)
            .map(|child| child.thread_id.clone())
    })
}

fn subagent_summaries(state: &AgentState, thread_id: &str) -> Vec<AgentSubagentSummary> {
    let mut subagents: Vec<AgentSubagentSummary> = state
        .subagents
        .values()
        .filter(|subagent| subagent.thread_id == thread_id)
        .map(AgentSubagentSummary::from)
        .collect();
    subagents.sort_by(|a, b| a.updated_at.cmp(&b.updated_at));
    subagents
}

fn upsert_subagent(app: &AppHandle, state: &mut AgentState, subagent: AgentSubagent) {
    let now = iso_now();
    let existing = state.subagents.get(&subagent.id).cloned();
    let next = AgentSubagent {
        started_at: existing
            .as_ref()
            .map(|entry| entry.started_at.clone())
            .filter(|value| !value.is_empty())
            .unwrap_or_else(|| {
                if subagent.started_at.is_empty() {
                    now.clone()
                } else {
                    subagent.started_at.clone()
                }
            }),
        status: if subagent.status.is_empty() {
            existing
                .as_ref()
                .map(|entry| entry.status.clone())
                .unwrap_or_else(|| "starting".to_string())
        } else {
            subagent.status.clone()
        },
        last_activity: subagent.last_activity.clone().or_else(|| {
            existing
                .as_ref()
                .and_then(|entry| entry.last_activity.clone())
        }),
        title: if subagent.title.is_empty() {
            existing
                .as_ref()
                .map(|entry| entry.title.clone())
                .unwrap_or_default()
        } else {
            subagent.title.clone()
        },
        agent: subagent
            .agent
            .clone()
            .or_else(|| existing.as_ref().and_then(|entry| entry.agent.clone())),
        updated_at: now,
        id: subagent.id,
        thread_id: subagent.thread_id,
        parent_subagent_id: subagent.parent_subagent_id.or_else(|| {
            existing
                .as_ref()
                .and_then(|entry| entry.parent_subagent_id.clone())
        }),
    };
    ensure_thread_loaded(state, &next.thread_id);
    state
        .subagent_parent
        .insert(next.id.clone(), next.thread_id.clone());
    state.subagents.insert(next.id.clone(), next.clone());
    let _ = state.store.append_record(
        &next.thread_id,
        &AgentRecord::Subagent {
            subagent: next.clone(),
        },
    );
    events::emit(app, events::SUBAGENT_UPDATED, &next);
}

fn set_subagent_status(
    app: &AppHandle,
    state: &mut AgentState,
    id: &str,
    status: &str,
    activity: Option<String>,
) {
    let Some(existing) = state.subagents.get(id).cloned() else {
        return;
    };
    if existing.status == status && existing.last_activity == activity {
        return;
    }
    let next = AgentSubagent {
        status: status.to_string(),
        last_activity: activity,
        updated_at: iso_now(),
        ..existing
    };
    upsert_subagent(app, state, next);
}

fn mark_children_unknown(app: &AppHandle, state: &mut AgentState, thread_id: Option<&str>) {
    let ids: Vec<String> = state
        .subagents
        .values()
        .filter(|subagent| thread_id.is_none_or(|id| subagent.thread_id == id))
        .filter(|subagent| matches!(subagent.status.as_str(), "starting" | "running" | "waiting"))
        .map(|subagent| subagent.id.clone())
        .collect();
    for id in ids {
        set_subagent_status(app, state, &id, "unknown", Some("Disconnected".to_string()));
    }
}

fn append_subagent_item(
    app: &AppHandle,
    state: &mut AgentState,
    subagent: &AgentSubagent,
    mut item: AgentItem,
) {
    item.subagent_id = Some(subagent.id.clone());
    item.id = format!("{}:{}", subagent.id, item.id);
    upsert_part_item(app, state, &subagent.thread_id, item);
}

fn event_session(value: &Value) -> Option<&str> {
    let props = value.get("properties")?;
    props
        .get("sessionID")
        .and_then(Value::as_str)
        .or_else(|| props.get("sessionId").and_then(Value::as_str))
        .or_else(|| props.get("session_id").and_then(Value::as_str))
        .or_else(|| {
            props
                .get("info")
                .and_then(|info| info.get("sessionID"))
                .and_then(Value::as_str)
        })
        .or_else(|| {
            props
                .get("part")
                .and_then(|part| part.get("sessionID"))
                .and_then(Value::as_str)
        })
        .or_else(|| props.get("session").and_then(Value::as_str))
}

type PendingDelta = (String, Option<String>, String, String);

fn delta_parts(inner: &Arc<Mutex<AgentState>>, event: &Value) -> Option<(String, PendingDelta)> {
    let props = event.get("properties")?;
    let session = event_session(event)?;
    let delta = props
        .get("delta")
        .and_then(Value::as_str)
        .or_else(|| props.get("text").and_then(Value::as_str))?;
    let item_id = props
        .get("partID")
        .and_then(Value::as_str)
        .or_else(|| props.get("partId").and_then(Value::as_str))?
        .to_string();
    let state = inner
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    let subagent = subagent_for_provider_session(&state, session);
    let thread_id = root_thread_for_provider_session(&state, session)?;
    let subagent_id = subagent.as_ref().map(|entry| entry.id.clone());
    let stored_id = match &subagent_id {
        Some(id) => format!("{id}:{item_id}"),
        None => item_id,
    };
    let key = format!("{session}:{stored_id}");
    Some((key, (thread_id, subagent_id, stored_id, delta.to_string())))
}

fn flush_pending(
    app: &AppHandle,
    inner: &Arc<Mutex<AgentState>>,
    pending: &mut HashMap<String, PendingDelta>,
) {
    if pending.is_empty() {
        return;
    }
    let entries: Vec<PendingDelta> = pending.drain().map(|(_, entry)| entry).collect();
    let mut state = inner
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    for (thread_id, subagent_id, item_id, delta) in entries {
        ensure_thread_loaded(&mut state, &thread_id);
        let run_id = active_run_id(&state, &thread_id).unwrap_or_default();
        let items = state.items.entry(thread_id.clone()).or_default();
        let index = items
            .iter()
            .position(|item| item.id == item_id)
            .unwrap_or_else(|| {
                items.push(AgentItem {
                    id: item_id.clone(),
                    run_id,
                    kind: "assistant".to_string(),
                    text: Some(String::new()),
                    reasoning: None,
                    name: None,
                    input: None,
                    output: None,
                    status: None,
                    message: None,
                    subagent_id,
                    created_at: iso_now(),
                });
                items.len() - 1
            });
        let text = items[index].text.get_or_insert_with(String::new);
        text.push_str(&delta);
        let item = items[index].clone();
        trim_items(items);
        if state.store.stream_item(&thread_id, &item) {
            events::emit(app, events::ITEM_UPDATED, &item);
        }
    }
}

fn mark_provider_down(app: &AppHandle, inner: &Arc<Mutex<AgentState>>, port: u16) {
    let mut state = inner
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    if state.server.as_ref().map(|server| server.port) != Some(port) {
        return;
    }
    state.store.flush_streaming(None);
    let now = iso_now();
    let run_ids: Vec<String> = state
        .runs
        .values()
        .filter(|run| active_run(run.status.as_str()))
        .map(|run| run.id.clone())
        .collect();
    let mut thread_ids = HashSet::new();
    for run_id in run_ids {
        if let Some(run) = state.runs.get_mut(&run_id) {
            run.status = "failed".to_string();
            run.ended_at = Some(now.clone());
            run.error = Some("The OpenCode provider disconnected.".to_string());
            thread_ids.insert(run.thread_id.clone());
            let run = run.clone();
            let _ = state
                .store
                .append_record(&run.thread_id, &AgentRecord::Run { run: run.clone() });
            events::emit(app, events::RUN_UPDATED, &run);
        }
    }
    for thread_id in thread_ids {
        if let Some(index) = thread_index(&state, &thread_id) {
            state.threads[index].ui_status = "error".to_string();
            state.threads[index].updated_at = now.clone();
            let thread = state.threads[index].clone();
            events::emit(app, events::THREAD_UPDATED, &thread);
        }
    }
    mark_children_unknown(app, &mut state, None);
    let _ = save_threads(&state);
    let status = status_payload(
        &state,
        Some("The OpenCode provider disconnected.".to_string()),
    );
    events::emit(app, events::PROVIDER_STATUS, &status);
}

fn set_thread_context_usage(
    app: &AppHandle,
    state: &mut AgentState,
    thread_id: &str,
    usage: AgentContextUsage,
) {
    if usage.used == 0 {
        return;
    }
    let usage = AgentContextUsage {
        used: usage.used,
        size: usage.size.filter(|size| *size > 0),
    };
    let Some(index) = thread_index(state, thread_id) else {
        return;
    };
    if state.threads[index].context_usage.as_ref() == Some(&usage) {
        return;
    }
    state.threads[index].context_usage = Some(usage);
    let thread = state.threads[index].clone();
    let _ = save_threads(state);
    events::emit(app, events::THREAD_UPDATED, &thread);
}

fn opencode_context_usage(tokens: &Value) -> Option<AgentContextUsage> {
    let mut used = tokens
        .get("total")
        .and_then(Value::as_u64)
        .unwrap_or_default();
    if used == 0 {
        for key in ["input", "output", "reasoning"] {
            used = used.saturating_add(tokens.get(key).and_then(Value::as_u64).unwrap_or_default());
        }
        if let Some(cache) = tokens.get("cache") {
            for key in ["read", "write"] {
                used =
                    used.saturating_add(cache.get(key).and_then(Value::as_u64).unwrap_or_default());
            }
        }
    }
    (used > 0).then_some(AgentContextUsage { used, size: None })
}

fn codex_context_usage(token_usage: &Value) -> Option<AgentContextUsage> {
    let used = token_usage
        .get("last")
        .and_then(|last| last.get("totalTokens"))
        .and_then(Value::as_u64)
        .unwrap_or_default();
    if used == 0 {
        return None;
    }
    Some(AgentContextUsage {
        used,
        size: token_usage
            .get("modelContextWindow")
            .and_then(Value::as_u64)
            .filter(|size| *size > 0),
    })
}

fn acp_context_usage(update: &Value) -> Option<AgentContextUsage> {
    let used = update
        .get("used")
        .and_then(Value::as_u64)
        .unwrap_or_default();
    if used == 0 {
        return None;
    }
    Some(AgentContextUsage {
        used,
        size: update
            .get("size")
            .and_then(Value::as_u64)
            .filter(|size| *size > 0),
    })
}

fn set_thread_ui(state: &mut AgentState, thread_id: &str, status: &str) {
    if let Some(index) = thread_index(state, thread_id) {
        state.threads[index].ui_status = status.to_string();
        state.threads[index].updated_at = iso_now();
    }
}

fn finish_run(
    app: &AppHandle,
    state: &mut AgentState,
    thread_id: &str,
    status: &str,
    error: Option<String>,
) {
    let now = iso_now();
    let run_ids: Vec<String> = state
        .runs
        .values()
        .filter(|run| run.thread_id == thread_id && active_run(run.status.as_str()))
        .map(|run| run.id.clone())
        .collect();
    let ended = !run_ids.is_empty();
    let title = thread_index(state, thread_id)
        .map(|index| state.threads[index].title.clone())
        .unwrap_or_default();
    let notify_enabled = state.notify_enabled;
    let active_thread = state.active_thread.clone();
    for run_id in run_ids {
        if let Some(run) = state.runs.get_mut(&run_id) {
            run.status = status.to_string();
            run.ended_at = Some(now.clone());
            run.error = error.clone();
            let run = run.clone();
            let _ = state
                .store
                .append_record(thread_id, &AgentRecord::Run { run: run.clone() });
            events::emit(app, events::RUN_UPDATED, &run);
        }
    }
    set_thread_ui(
        state,
        thread_id,
        if status == "completed" || status == "stopped" {
            "idle"
        } else {
            "error"
        },
    );
    if let Some(index) = thread_index(state, thread_id) {
        let thread = state.threads[index].clone();
        let _ = save_threads(state);
        events::emit(app, events::THREAD_UPDATED, &thread);
    }
    if ended && (status == "completed" || status == "failed") {
        let title = if title.trim().is_empty() {
            "Agent chat".to_string()
        } else {
            title
        };
        notify::run_finished(
            app,
            notify_enabled,
            active_thread.as_deref(),
            notify::CompletionNotification {
                thread_id,
                thread_title: &title,
                status,
                error: error.as_deref(),
            },
        );
    }
}

fn upsert_part_item(app: &AppHandle, state: &mut AgentState, thread_id: &str, item: AgentItem) {
    let items = state.items.entry(thread_id.to_string()).or_default();
    let index = match items.iter().position(|existing| existing.id == item.id) {
        Some(index) => {
            let text = items[index].text.clone();
            let created = items[index].created_at.clone();
            items[index] = item;
            if items[index].text.is_none() {
                items[index].text = text;
            }
            items[index].created_at = created;
            index
        }
        None => {
            items.push(item);
            items.len() - 1
        }
    };
    let stored = items[index].clone();
    trim_items(items);
    let _ = state.store.append_record(
        thread_id,
        &AgentRecord::Item {
            item: stored.clone(),
        },
    );
    events::emit(app, events::ITEM_UPDATED, &stored);
}

fn part_item(part: &Value, run_id: &str) -> Option<AgentItem> {
    let id = part.get("id").and_then(Value::as_str)?.to_string();
    let part_type = part.get("type").and_then(Value::as_str).unwrap_or("text");
    match part_type {
        "text" => Some(AgentItem {
            id,
            run_id: run_id.to_string(),
            kind: "assistant".to_string(),
            text: part.get("text").and_then(Value::as_str).map(str::to_string),
            reasoning: None,
            name: None,
            input: None,
            output: None,
            status: None,
            message: None,
            subagent_id: None,
            created_at: iso_now(),
        }),
        "reasoning" => Some(AgentItem {
            id,
            run_id: run_id.to_string(),
            kind: "assistant".to_string(),
            text: None,
            reasoning: part.get("text").and_then(Value::as_str).map(str::to_string),
            name: None,
            input: None,
            output: None,
            status: None,
            message: None,
            subagent_id: None,
            created_at: iso_now(),
        }),
        "tool" => {
            let state_value = part.get("state").cloned().unwrap_or(Value::Null);
            let status = match state_value.get("status").and_then(Value::as_str) {
                Some("completed") => "success",
                Some("error") => "failed",
                _ => "running",
            };
            Some(AgentItem {
                id: part
                    .get("callID")
                    .and_then(Value::as_str)
                    .unwrap_or(id.as_str())
                    .to_string(),
                run_id: run_id.to_string(),
                kind: "tool".to_string(),
                text: None,
                reasoning: None,
                name: part.get("tool").and_then(Value::as_str).map(str::to_string),
                input: state_value.get("input").cloned(),
                output: state_value
                    .get("output")
                    .cloned()
                    .filter(|value| !value.is_null()),
                status: Some(status.to_string()),
                message: None,
                subagent_id: None,
                created_at: iso_now(),
            })
        }
        _ => None,
    }
}

fn event_session_info_id(event: &Value) -> Option<&str> {
    let props = event.get("properties")?;
    props
        .get("info")
        .and_then(|info| info.get("id"))
        .and_then(Value::as_str)
}

fn create_subagent_from_session_event(app: &AppHandle, state: &mut AgentState, event: &Value) {
    let Some(props) = event.get("properties") else {
        return;
    };
    let info = props.get("info").unwrap_or(props);
    let Some(id) = info.get("id").and_then(Value::as_str) else {
        return;
    };
    let Some(parent_id) = info
        .get("parentID")
        .or_else(|| info.get("parentId"))
        .and_then(Value::as_str)
    else {
        return;
    };
    let parent = state.subagents.get(parent_id).cloned();
    let Some(thread_id) = parent
        .as_ref()
        .map(|entry| entry.thread_id.clone())
        .or_else(|| thread_for_session(state, parent_id))
    else {
        return;
    };
    let existing = state.subagents.get(id).cloned();
    let agent = info.get("agent").and_then(|agent| {
        agent.as_str().map(str::to_string).or_else(|| {
            agent
                .get("name")
                .and_then(Value::as_str)
                .map(str::to_string)
        })
    });
    let title = info
        .get("title")
        .and_then(Value::as_str)
        .filter(|title| !title.trim().is_empty())
        .map(str::to_string)
        .or_else(|| agent.clone())
        .unwrap_or_else(|| "Subagent".to_string());
    let subagent = AgentSubagent {
        id: id.to_string(),
        thread_id,
        parent_subagent_id: parent.map(|entry| entry.id),
        title,
        agent,
        status: existing
            .as_ref()
            .map(|entry| entry.status.clone())
            .unwrap_or_else(|| "starting".to_string()),
        last_activity: existing
            .as_ref()
            .and_then(|entry| entry.last_activity.clone()),
        started_at: String::new(),
        updated_at: String::new(),
    };
    upsert_subagent(app, state, subagent);
}

fn apply_subagent_event(
    app: &AppHandle,
    state: &mut AgentState,
    event: &Value,
    subagent: &AgentSubagent,
) {
    let kind = event.get("type").and_then(Value::as_str).unwrap_or("");
    let props = event.get("properties").cloned().unwrap_or(Value::Null);
    let run_id = active_run_id(state, &subagent.thread_id).unwrap_or_default();
    match kind {
        "session.idle" => {
            set_subagent_status(
                app,
                state,
                &subagent.id,
                "completed",
                Some("Done".to_string()),
            );
        }
        "session.execution.succeeded" | "session.execution.interrupted" => {
            set_subagent_status(
                app,
                state,
                &subagent.id,
                "completed",
                Some("Done".to_string()),
            );
        }
        "session.execution.failed" | "session.error" => {
            set_subagent_status(
                app,
                state,
                &subagent.id,
                "failed",
                Some("Failed".to_string()),
            );
        }
        "session.execution.started" => {
            set_subagent_status(
                app,
                state,
                &subagent.id,
                "running",
                Some("Running".to_string()),
            );
        }
        "session.status" => {
            let status = props
                .get("status")
                .and_then(|status| status.get("type"))
                .and_then(Value::as_str)
                .or_else(|| props.get("status").and_then(Value::as_str));
            match status {
                Some("busy" | "running" | "working") => set_subagent_status(
                    app,
                    state,
                    &subagent.id,
                    "running",
                    Some("Running".to_string()),
                ),
                Some("idle") => set_subagent_status(
                    app,
                    state,
                    &subagent.id,
                    "completed",
                    Some("Done".to_string()),
                ),
                _ => {}
            }
        }
        "message.part.updated" => {
            let Some(part) = props.get("part") else {
                return;
            };
            if let Some(item) = part_item(part, &run_id) {
                append_subagent_item(app, state, subagent, item);
            }
        }
        "session.compacted" => {
            append_subagent_item(
                app,
                state,
                subagent,
                AgentItem {
                    id: new_id("info"),
                    run_id,
                    kind: "info".to_string(),
                    text: Some("Session compacted.".to_string()),
                    reasoning: None,
                    name: None,
                    input: None,
                    output: None,
                    status: None,
                    message: None,
                    subagent_id: None,
                    created_at: iso_now(),
                },
            );
        }
        "file.edited" => {
            let path = props
                .get("file")
                .and_then(Value::as_str)
                .or_else(|| props.get("path").and_then(Value::as_str))
                .unwrap_or("file");
            append_subagent_item(
                app,
                state,
                subagent,
                AgentItem {
                    id: new_id("info"),
                    run_id,
                    kind: "info".to_string(),
                    text: Some(format!("Edited {path}")),
                    reasoning: None,
                    name: None,
                    input: None,
                    output: None,
                    status: None,
                    message: None,
                    subagent_id: None,
                    created_at: iso_now(),
                },
            );
        }
        _ => {}
    }
}

fn apply_event(app: &AppHandle, inner: &Arc<Mutex<AgentState>>, event: &Value) {
    let kind = event.get("type").and_then(Value::as_str).unwrap_or("");
    let session = event_session(event).or_else(|| event_session_info_id(event));
    let Some(session) = session else {
        return;
    };
    let mut state = inner
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    if let Some(subagent) = subagent_for_provider_session(&state, session) {
        if matches!(
            kind,
            "session.idle"
                | "session.status"
                | "session.error"
                | "session.execution.started"
                | "session.execution.succeeded"
                | "session.execution.failed"
                | "session.execution.interrupted"
                | "message.updated"
                | "message.part.updated"
                | "session.compacted"
                | "file.edited"
        ) {
            apply_subagent_event(app, &mut state, event, &subagent);
            return;
        }
    }
    if matches!(
        kind,
        "session.created" | "session.updated" | "session.forked"
    ) {
        create_subagent_from_session_event(app, &mut state, event);
        return;
    }
    let Some(thread_id) = root_thread_for_provider_session(&state, session) else {
        return;
    };
    let child = subagent_for_provider_session(&state, session);
    ensure_thread_loaded(&mut state, &thread_id);
    let run_id = active_run_id(&state, &thread_id).unwrap_or_default();
    let props = event.get("properties").cloned().unwrap_or(Value::Null);
    match kind {
        "session.idle" => finish_run(app, &mut state, &thread_id, "completed", None),
        "session.error" => {
            let message = props
                .get("error")
                .map(|error| {
                    error
                        .get("message")
                        .and_then(Value::as_str)
                        .map(str::to_string)
                        .unwrap_or_else(|| error.to_string())
                })
                .unwrap_or_else(|| "The provider reported an error.".to_string());
            finish_run(app, &mut state, &thread_id, "failed", Some(message));
        }
        "session.status" => {
            let status = props
                .get("status")
                .and_then(|status| status.get("type"))
                .and_then(Value::as_str)
                .or_else(|| props.get("status").and_then(Value::as_str));
            match status {
                Some("busy" | "running" | "working") => {
                    set_thread_ui(&mut state, &thread_id, "working");
                }
                Some("idle") if active_run_id(&state, &thread_id).is_none() => {
                    set_thread_ui(&mut state, &thread_id, "idle");
                }
                _ => {}
            }
        }
        "message.updated" => {
            let info = props.get("info").unwrap_or(&props);
            let role = info.get("role").and_then(Value::as_str).unwrap_or("");
            let Some(message_id) = info.get("id").and_then(Value::as_str) else {
                return;
            };
            if role == "user" {
                state.user_message_ids.insert(message_id.to_string());
            }
            if role == "assistant" {
                if let Some(tokens) = info.get("tokens") {
                    if let Some(usage) = opencode_context_usage(tokens) {
                        set_thread_context_usage(app, &mut state, &thread_id, usage);
                    }
                }
            }
        }
        "message.part.updated" => {
            let Some(part) = props.get("part") else {
                return;
            };
            if part
                .get("messageID")
                .and_then(Value::as_str)
                .map(|message_id| {
                    state.user_message_ids.contains(message_id)
                        || state
                            .items
                            .get(&thread_id)
                            .map(|items| {
                                items
                                    .iter()
                                    .any(|item| item.id == message_id && item.kind == "user")
                            })
                            .unwrap_or(false)
                })
                .unwrap_or(false)
            {
                return;
            }
            if let Some(item) = part_item(part, &run_id) {
                upsert_part_item(app, &mut state, &thread_id, item);
            }
        }
        "permission.asked" => {
            let request_id = props
                .get("id")
                .and_then(Value::as_str)
                .unwrap_or_default()
                .to_string();
            let action = props
                .get("permission")
                .and_then(Value::as_str)
                .unwrap_or("permission")
                .to_string();
            let resources: Vec<String> = props
                .get("patterns")
                .and_then(Value::as_array)
                .map(|values| {
                    values
                        .iter()
                        .filter_map(Value::as_str)
                        .map(str::to_string)
                        .collect()
                })
                .unwrap_or_default();
            let detail = if resources.is_empty() {
                props
                    .get("title")
                    .and_then(Value::as_str)
                    .unwrap_or("OpenCode requested approval.")
                    .to_string()
            } else {
                resources.join("\n")
            };
            let mode = state
                .threads
                .iter()
                .find(|thread| thread.id == thread_id)
                .map(|thread| thread.permission_mode.clone())
                .unwrap_or_else(|| PERMISSION_MODE_SUPERVISED.to_string());
            if permissions::should_auto_approve(&mode, &action, &detail) {
                let thread = state
                    .threads
                    .iter()
                    .find(|thread| thread.id == thread_id)
                    .cloned();
                if let Some(thread) = thread {
                    let session = Some(session.to_string());
                    let project = thread_working_path(&state, &thread);
                    let api = state.server.as_ref().map(|server| {
                        opencode::Api::new(server.port, &server.password, &server.version)
                    });
                    if let (Some(session), Some(project), Some(api)) = (session, project, api) {
                        if opencode::reply_permission(
                            &api,
                            &project,
                            &session,
                            &request_id,
                            "once",
                            None,
                        )
                        .is_ok()
                        {
                            set_thread_ui(&mut state, &thread_id, "working");
                            return;
                        }
                    }
                }
            }
            let approval = AgentApproval {
                id: new_id("approval"),
                thread_id: thread_id.clone(),
                run_id: run_id.clone(),
                provider_request_id: request_id,
                title: format!("Approve {action}"),
                detail,
                action: Some(action),
                resources: (!resources.is_empty()).then_some(resources),
                decision: None,
                subagent_id: child.as_ref().map(|entry| entry.id.clone()),
                provider_session_id: Some(session.to_string()),
                source_title: child.as_ref().map(|entry| entry.title.clone()),
                created_at: iso_now(),
                resolved_at: None,
            };
            state
                .approvals
                .insert(approval.id.clone(), approval.clone());
            let _ = state.store.append_record(
                &thread_id,
                &AgentRecord::Approval {
                    approval: approval.clone(),
                },
            );
            set_thread_ui(&mut state, &thread_id, "needs-input");
            let _ = save_threads(&state);
            events::emit(app, events::APPROVAL_REQUESTED, &approval);
        }
        "permission.replied" => {
            let request_id = props
                .get("id")
                .and_then(Value::as_str)
                .or_else(|| props.get("requestID").and_then(Value::as_str))
                .unwrap_or_default();
            let decision = props
                .get("response")
                .and_then(Value::as_str)
                .unwrap_or("once")
                .to_string();
            let approval = state
                .approvals
                .values_mut()
                .find(|approval| approval.provider_request_id == request_id);
            if let Some(approval) = approval {
                approval.decision = Some(decision.clone());
                approval.resolved_at = Some(iso_now());
                let approval = approval.clone();
                let _ = state.store.append_record(
                    &thread_id,
                    &AgentRecord::ApprovalResolved {
                        approval_id: approval.id.clone(),
                        decision,
                    },
                );
                events::emit(app, events::APPROVAL_RESOLVED, &approval);
            }
        }
        "question.asked" => {
            let request_id = props
                .get("id")
                .and_then(Value::as_str)
                .unwrap_or_default()
                .to_string();
            let questions = parse_questions(&props);
            if questions.is_empty() {
                return;
            }
            let question = AgentQuestion {
                id: new_id("question"),
                thread_id: thread_id.clone(),
                run_id: run_id.clone(),
                provider_request_id: request_id,
                questions,
                answers: None,
                status: "pending".to_string(),
                source_subagent_id: child.as_ref().map(|entry| entry.id.clone()),
                source_title: child.as_ref().map(|entry| entry.title.clone()),
                driver: Some("opencode".to_string()),
                created_at: iso_now(),
            };
            state
                .questions
                .insert(question.id.clone(), question.clone());
            let _ = state.store.append_record(
                &thread_id,
                &AgentRecord::Question {
                    question: question.clone(),
                },
            );
            set_thread_ui(&mut state, &thread_id, "needs-input");
            let _ = save_threads(&state);
            events::emit(app, events::QUESTION_REQUESTED, &question);
        }
        "question.replied" | "question.rejected" => {
            let request_id = props
                .get("id")
                .and_then(Value::as_str)
                .or_else(|| props.get("requestID").and_then(Value::as_str))
                .unwrap_or_default();
            let status = if kind == "question.replied" {
                "answered"
            } else {
                "rejected"
            };
            let question = state
                .questions
                .values_mut()
                .find(|question| question.provider_request_id == request_id);
            if let Some(question) = question {
                question.status = status.to_string();
                let question = question.clone();
                let _ = state.store.append_record(
                    &thread_id,
                    &AgentRecord::QuestionResolved {
                        question_id: question.id.clone(),
                        status: status.to_string(),
                    },
                );
                events::emit(app, events::QUESTION_RESOLVED, &question);
            }
        }
        "session.compacted" => {
            let item = AgentItem {
                id: new_id("info"),
                run_id,
                kind: "info".to_string(),
                text: Some("Session compacted.".to_string()),
                reasoning: None,
                name: None,
                input: None,
                output: None,
                status: None,
                message: None,
                subagent_id: None,
                created_at: iso_now(),
            };
            state
                .items
                .entry(thread_id.clone())
                .or_default()
                .push(item.clone());
            let _ = state
                .store
                .append_record(&thread_id, &AgentRecord::Item { item: item.clone() });
            events::emit(app, events::ITEM_UPDATED, &item);
        }
        "file.edited" => {
            let path = props
                .get("file")
                .and_then(Value::as_str)
                .or_else(|| props.get("path").and_then(Value::as_str))
                .unwrap_or("file");
            let item = AgentItem {
                id: new_id("info"),
                run_id,
                kind: "info".to_string(),
                text: Some(format!("Edited {path}")),
                reasoning: None,
                name: None,
                input: None,
                output: None,
                status: None,
                message: None,
                subagent_id: None,
                created_at: iso_now(),
            };
            state
                .items
                .entry(thread_id.clone())
                .or_default()
                .push(item.clone());
            let _ = state
                .store
                .append_record(&thread_id, &AgentRecord::Item { item: item.clone() });
            events::emit(app, events::ITEM_UPDATED, &item);
        }
        _ => {}
    }
}

fn question_kind(value: &Value) -> Option<String> {
    value
        .get("kind")
        .and_then(Value::as_str)
        .or_else(|| value.get("type").and_then(Value::as_str))
        .map(|kind| match kind {
            "multiselect" => "multiselect",
            "select" | "enum" => "select",
            "number" | "integer" => "number",
            "boolean" | "bool" => "boolean",
            _ => "text",
        })
        .map(str::to_string)
}

fn parse_questions(props: &Value) -> Vec<AgentQuestionPrompt> {
    let list = props
        .get("questions")
        .and_then(Value::as_array)
        .cloned()
        .or_else(|| props.as_array().cloned())
        .unwrap_or_default();
    list.into_iter()
        .filter_map(|value| {
            let question = value
                .get("question")
                .and_then(Value::as_str)
                .or_else(|| value.get("prompt").and_then(Value::as_str))?
                .to_string();
            let options = value
                .get("options")
                .and_then(Value::as_array)
                .map(|options| {
                    options
                        .iter()
                        .filter_map(|option| {
                            let label = option
                                .get("label")
                                .and_then(Value::as_str)
                                .or_else(|| option.get("value").and_then(Value::as_str))?;
                            Some(AgentQuestionOption {
                                label: label.to_string(),
                                description: option
                                    .get("description")
                                    .and_then(Value::as_str)
                                    .map(str::to_string),
                                value: option
                                    .get("value")
                                    .and_then(Value::as_str)
                                    .map(str::to_string),
                            })
                        })
                        .collect()
                });
            let kind = question_kind(&value);
            Some(AgentQuestionPrompt {
                id: value
                    .get("id")
                    .and_then(Value::as_str)
                    .map(str::to_string)
                    .unwrap_or_else(|| new_id("q")),
                header: value
                    .get("header")
                    .and_then(Value::as_str)
                    .unwrap_or("Question")
                    .to_string(),
                question,
                options,
                multiple: value.get("multiple").and_then(Value::as_bool),
                kind,
                required: value.get("required").and_then(Value::as_bool),
                allow_custom: value
                    .get("custom")
                    .or_else(|| value.get("allowCustom"))
                    .or_else(|| value.get("allow_custom"))
                    .or_else(|| value.get("isOther"))
                    .and_then(Value::as_bool)
                    .or(Some(true)),
                secret: value
                    .get("secret")
                    .or_else(|| value.get("isSecret"))
                    .and_then(Value::as_bool),
                default_value: value
                    .get("default")
                    .or_else(|| value.get("defaultValue"))
                    .cloned(),
                min: value
                    .get("min")
                    .or_else(|| value.get("minimum"))
                    .and_then(Value::as_f64),
                max: value
                    .get("max")
                    .or_else(|| value.get("maximum"))
                    .and_then(Value::as_f64),
            })
        })
        .collect()
}

fn expire_question(app: &AppHandle, state: &mut AgentState, question_id: &str) {
    let Some(question) = state.questions.get_mut(question_id) else {
        return;
    };
    if question.status != "pending" {
        return;
    }
    question.status = "expired".to_string();
    let question = question.clone();
    let _ = state.store.append_record(
        &question.thread_id,
        &AgentRecord::QuestionResolved {
            question_id: question.id.clone(),
            status: "expired".to_string(),
        },
    );
    events::emit(app, events::QUESTION_RESOLVED, &question);
}

fn question_has_secret(question: &AgentQuestion) -> bool {
    question
        .questions
        .iter()
        .any(|prompt| prompt.secret.unwrap_or(false))
}

fn opencode_question_answers(question: &AgentQuestion, answers: &Value) -> Vec<Vec<String>> {
    question
        .questions
        .iter()
        .map(|prompt| match answers.get(prompt.id.as_str()) {
            Some(Value::Array(items)) => items.iter().map(answer_label).collect(),
            Some(Value::Null) | None => Vec::new(),
            Some(value) => vec![answer_label(value)],
        })
        .collect()
}

fn answer_label(value: &Value) -> String {
    value
        .as_str()
        .map(str::to_string)
        .unwrap_or_else(|| value.to_string())
}

fn opencode_question_answers_v2(question: &AgentQuestion, answers: &Value) -> Value {
    let mut values = serde_json::Map::new();
    for prompt in &question.questions {
        let Some(value) = answers.get(&prompt.id) else {
            continue;
        };
        let map_value = |value: &Value| match value.as_str() {
            Some(text) => prompt
                .options
                .as_ref()
                .and_then(|options| options.iter().find(|option| option.label == text))
                .and_then(|option| option.value.clone())
                .map(|value| json!(value))
                .unwrap_or_else(|| json!(text)),
            None => value.clone(),
        };
        let mapped = match value {
            Value::Array(items) => Value::Array(items.iter().map(map_value).collect()),
            other => map_value(other),
        };
        values.insert(prompt.id.clone(), mapped);
    }
    Value::Object(values)
}

fn validate_question_answers(question: &AgentQuestion, answers: &Value) -> Result<Value, String> {
    let values = answers
        .as_object()
        .ok_or_else(|| "Answers must be an object.".to_string())?;
    let mut normalized = serde_json::Map::new();
    for prompt in &question.questions {
        let kind = prompt
            .kind
            .as_deref()
            .unwrap_or(if prompt.options.is_some() {
                if prompt.multiple.unwrap_or(false) {
                    "multiselect"
                } else {
                    "select"
                }
            } else {
                "text"
            });
        let value = values.get(&prompt.id);
        let empty = match value {
            None | Some(Value::Null) => true,
            Some(Value::String(text)) => text.trim().is_empty(),
            Some(Value::Array(items)) => items.is_empty(),
            _ => false,
        };
        if empty {
            if prompt.required.unwrap_or(false) {
                return Err(format!("Answer required: {}.", prompt.header));
            }
            continue;
        }
        let value = value.unwrap();
        match kind {
            "number" => {
                let number = value
                    .as_f64()
                    .or_else(|| value.as_str().and_then(|text| text.parse::<f64>().ok()))
                    .ok_or_else(|| format!("Enter a number for {}.", prompt.header))?;
                if prompt.min.is_some_and(|min| number < min) {
                    return Err(format!("{} is below the minimum.", prompt.header));
                }
                if prompt.max.is_some_and(|max| number > max) {
                    return Err(format!("{} is above the maximum.", prompt.header));
                }
                normalized.insert(prompt.id.clone(), json!(number));
            }
            "boolean" => {
                let flag = value
                    .as_bool()
                    .ok_or_else(|| format!("Choose true or false for {}.", prompt.header))?;
                normalized.insert(prompt.id.clone(), json!(flag));
            }
            "select" => {
                let text = value
                    .as_str()
                    .ok_or_else(|| format!("Choose an option for {}.", prompt.header))?;
                if let Some(options) = prompt.options.as_ref() {
                    if !prompt.allow_custom.unwrap_or(false)
                        && !options.iter().any(|option| option.label == text)
                    {
                        return Err(format!("Unknown answer for {}.", prompt.header));
                    }
                }
                normalized.insert(prompt.id.clone(), json!(text));
            }
            "multiselect" => {
                let list = value
                    .as_array()
                    .ok_or_else(|| format!("Choose one or more options for {}.", prompt.header))?;
                if let Some(options) = prompt.options.as_ref() {
                    for entry in list {
                        let text = entry
                            .as_str()
                            .ok_or_else(|| format!("Unknown answer for {}.", prompt.header))?;
                        if !prompt.allow_custom.unwrap_or(false)
                            && !options.iter().any(|option| option.label == text)
                        {
                            return Err(format!("Unknown answer for {}.", prompt.header));
                        }
                    }
                }
                normalized.insert(prompt.id.clone(), value.clone());
            }
            _ => {
                let text = value
                    .as_str()
                    .ok_or_else(|| format!("Enter text for {}.", prompt.header))?;
                normalized.insert(prompt.id.clone(), json!(text));
            }
        }
    }
    Ok(Value::Object(normalized))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::process::Command;

    #[test]
    fn acp_runs_without_message_ids_get_separate_items() {
        let (mut state, root) = terminal_test_state("acp-fallback");
        let first = acp_fallback_item_id(&mut state, "thread-1", "run-1", false);
        push_text_delta(&mut state, "thread-1", "run-1", &first, "one", false);
        let again = acp_fallback_item_id(&mut state, "thread-1", "run-1", false);
        assert_eq!(first, again);
        push_text_delta(&mut state, "thread-1", "run-1", &again, " more", false);
        let second = acp_fallback_item_id(&mut state, "thread-1", "run-2", false);
        assert_ne!(first, second);
        push_text_delta(&mut state, "thread-1", "run-2", &second, "two", false);
        end_acp_segment(&mut state, "thread-1");
        let third = acp_fallback_item_id(&mut state, "thread-1", "run-2", false);
        assert_ne!(second, third);
        assert!(!first.contains("run-"));
        let thought = acp_fallback_item_id(&mut state, "thread-1", "run-2", true);
        assert_eq!(thought, format!("{third}-thought"));
        let items = &state.items["thread-1"];
        let assistants: Vec<_> = items
            .iter()
            .filter(|item| item.kind == "assistant")
            .collect();
        assert_eq!(assistants.len(), 2);
        assert_eq!(assistants[0].text.as_deref(), Some("one more"));
        assert_eq!(assistants[1].text.as_deref(), Some("two"));
        let _ = std::fs::remove_dir_all(root);
    }

    fn test_approval(id: &str, thread_id: &str) -> AgentApproval {
        AgentApproval {
            id: id.into(),
            thread_id: thread_id.into(),
            run_id: "run-1".into(),
            provider_request_id: "request-1".into(),
            title: "Run command".into(),
            detail: String::new(),
            action: None,
            resources: None,
            decision: None,
            subagent_id: None,
            provider_session_id: None,
            source_title: None,
            created_at: "now".into(),
            resolved_at: None,
        }
    }

    #[test]
    fn stale_reader_cannot_take_newer_runtime() {
        let mut slot = Some(7_u64);
        assert_eq!(take_current(&mut slot, 6, |generation| *generation), None);
        assert_eq!(slot, Some(7));
        assert_eq!(
            take_current(&mut slot, 7, |generation| *generation),
            Some(7)
        );
        assert_eq!(slot, None);
        assert_eq!(take_current(&mut slot, 7, |generation| *generation), None);
    }

    #[test]
    fn purge_thread_drops_pending_provider_requests() {
        let (mut state, root) = terminal_test_state("purge-thread");
        state.threads[0].worktree_path = Some("/tmp/worktree".into());
        state.threads[0].native_session_id = Some("native-1".into());
        for (approval, thread) in [("approval-1", "thread-1"), ("approval-2", "thread-2")] {
            state
                .approvals
                .insert(approval.into(), test_approval(approval, thread));
            state.acp_requests.insert(
                approval.into(),
                AcpApprovalRequest {
                    raw_id: json!(1),
                    options: Vec::new(),
                },
            );
        }
        state
            .codex_requests
            .insert("approval-1".into(), json!("codex-1"));
        state
            .subagent_parent
            .insert("child-1".into(), "thread-1".into());
        let purged = purge_thread(&mut state, "thread-1");
        assert_eq!(purged.worktree.as_deref(), Some("/tmp/worktree"));
        assert_eq!(purged.native_session.as_deref(), Some("native-1"));
        assert!(state.threads.is_empty());
        assert_eq!(
            state.acp_requests.keys().collect::<Vec<_>>(),
            vec!["approval-2"]
        );
        assert!(state.codex_requests.is_empty());
        assert!(state.subagent_parent.is_empty());
        let _ = std::fs::remove_dir_all(root);
    }

    fn terminal_test_state(label: &str) -> (AgentState, std::path::PathBuf) {
        let root = std::env::temp_dir().join(format!("arc-terminal-{label}-{}", random_hex(6)));
        let store = AgentStore::new(root.clone()).unwrap();
        let mut providers = Vec::new();
        seed_providers(&mut providers);
        let project = AgentProject {
            id: "project-1".into(),
            path: root.to_string_lossy().into_owned(),
            name: "project".into(),
            trusted: true,
            created_at: "now".into(),
            updated_at: "now".into(),
        };
        let thread = AgentThread {
            id: "thread-1".into(),
            project_id: "project-1".into(),
            provider_instance_id: "freepi-default".into(),
            title: "New chat".into(),
            model: None,
            permission_mode: PERMISSION_MODE_SUPERVISED.into(),
            native_session_id: None,
            worktree_path: None,
            handoff_pending: false,
            ui_status: "idle".into(),
            created_at: "now".into(),
            updated_at: "now".into(),
            last_visited_at: None,
            archived_at: None,
            pinned_at: None,
            context_usage: None,
        };
        let state = AgentState::new(store, vec![project], providers, vec![thread], Vec::new());
        (state, root)
    }

    fn provider(state: &AgentState, id: &str) -> AgentProviderInstance {
        state
            .providers
            .iter()
            .find(|provider| provider.id == id)
            .cloned()
            .unwrap()
    }

    fn strip_verbatim(path: &str) -> String {
        path.strip_prefix(r"\\?\").unwrap_or(path).to_string()
    }

    fn stored_project(id: &str, path: &str, trusted: bool, updated_at: &str) -> AgentProject {
        AgentProject {
            id: id.into(),
            path: path.into(),
            name: "proj".into(),
            trusted,
            created_at: "now".into(),
            updated_at: updated_at.into(),
        }
    }

    #[test]
    fn normalizes_verbatim_paths_and_merges_duplicate_projects() {
        let (state, root) = terminal_test_state("normalize-paths");
        let mut projects = vec![
            stored_project("project-a", r"C:\x", false, "2026-01-01"),
            stored_project("project-b", r"\\?\C:\x", true, "2026-02-01"),
            stored_project("project-c", "/home/me/other", false, "2026-01-01"),
        ];
        let mut threads = state.threads.clone();
        threads[0].project_id = "project-b".into();
        threads[0].worktree_path = Some(r"\\?\C:\worktrees\thread-1".into());
        assert!(normalize_stored_paths(
            &mut projects,
            &mut threads,
            strip_verbatim
        ));
        assert_eq!(projects.len(), 2);
        assert_eq!(projects[0].id, "project-a");
        assert_eq!(projects[0].path, r"C:\x");
        assert!(projects[0].trusted);
        assert_eq!(projects[0].updated_at, "2026-02-01");
        assert_eq!(projects[1].path, "/home/me/other");
        assert_eq!(threads[0].project_id, "project-a");
        assert_eq!(
            threads[0].worktree_path.as_deref(),
            Some(r"C:\worktrees\thread-1")
        );
        assert!(!normalize_stored_paths(
            &mut projects,
            &mut threads,
            strip_verbatim
        ));
        let _ = std::fs::remove_dir_all(root);
    }

    #[test]
    fn stored_unix_paths_are_untouched() {
        assert_eq!(simplify_stored_path("/home/me/proj"), "/home/me/proj");
    }

    #[cfg(windows)]
    #[test]
    fn simplifies_verbatim_disk_paths_on_windows() {
        assert_eq!(simplify_stored_path(r"\\?\C:\x"), r"C:\x");
        assert_eq!(simplify_stored_path(r"C:\x"), r"C:\x");
    }

    #[test]
    fn seeds_terminal_providers_once() {
        let mut providers = Vec::new();
        seed_providers(&mut providers);
        seed_providers(&mut providers);
        for driver in ["freepi", "freebuff"] {
            let matches: Vec<_> = providers
                .iter()
                .filter(|provider| provider.driver == driver)
                .collect();
            assert_eq!(matches.len(), 1, "{driver}");
            assert_eq!(matches[0].kind, "terminal");
        }
        assert_eq!(
            providers
                .iter()
                .find(|provider| provider.driver == "codex")
                .unwrap()
                .kind,
            "protocol"
        );
        let mut stale = vec![AgentProviderInstance {
            kind: "terminal".into(),
            ..providers[0].clone()
        }];
        seed_providers(&mut stale);
        assert_eq!(stale[0].kind, "protocol");
    }

    #[test]
    fn maps_provider_kinds() {
        assert_eq!(provider_kind("freepi"), "terminal");
        assert_eq!(provider_kind("freebuff"), "terminal");
        for driver in ["opencode", "codex", "claude", "pi"] {
            assert_eq!(provider_kind(driver), "protocol", "{driver}");
        }
        assert_eq!(terminal_binary("freepi"), Some("free-pi-cli"));
        assert_eq!(terminal_binary("freebuff"), Some("freebuff"));
        assert_eq!(terminal_binary("pi"), None);
    }

    #[test]
    fn refuses_to_start_terminal_providers() {
        let (mut state, root) = terminal_test_state("start");
        state.active_provider = Some("codex-default".into());
        let error = resolve_start_provider(&state, Some("freepi-default")).unwrap_err();
        assert!(
            error.starts_with("FreePi runs in the chat terminal"),
            "{error}"
        );
        assert!(resolve_start_provider(&state, Some("freebuff-default")).is_err());
        assert_eq!(state.active_provider.as_deref(), Some("codex-default"));
        assert_eq!(
            resolve_start_provider(&state, None).unwrap().driver,
            "opencode"
        );
        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn limits_terminal_provider_switches() {
        let (state, root) = terminal_test_state("switch");
        let freepi = provider(&state, "freepi-default");
        let freebuff = provider(&state, "freebuff-default");
        let codex = provider(&state, "codex-default");
        let claude = provider(&state, "claude-default");
        assert!(terminal_switch_error(false, Some(&codex), &freepi).is_none());
        assert!(terminal_switch_error(false, Some(&freepi), &codex).is_none());
        assert_eq!(
            terminal_switch_error(true, Some(&codex), &freepi).as_deref(),
            Some("Start a new chat to use FreePi.")
        );
        assert_eq!(
            terminal_switch_error(true, Some(&freepi), &codex).as_deref(),
            Some("Start a new chat to use Codex.")
        );
        assert!(terminal_switch_error(true, Some(&freepi), &freebuff).is_some());
        assert!(terminal_switch_error(true, Some(&codex), &claude).is_none());
        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn quotes_terminal_binaries_for_unix_shells() {
        assert_eq!(
            shell_quote_unix("/usr/bin/free-pi-cli"),
            "'/usr/bin/free-pi-cli'"
        );
        assert_eq!(
            shell_quote_unix("/home/me/my tools/it's/freebuff"),
            "'/home/me/my tools/it'\\''s/freebuff'"
        );
    }

    #[test]
    fn advances_terminal_session_ids() {
        let (mut state, root) = terminal_test_state("session");
        assert_eq!(
            terminal_session_id(&state, "thread-1"),
            "agent-terminal:thread-1"
        );
        state.terminal_generations.insert("thread-1".into(), 2);
        assert_eq!(
            terminal_session_id(&state, "thread-1"),
            "agent-terminal:thread-1:2"
        );
        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn builds_terminal_launch_arguments() {
        for driver in ["freepi", "freebuff"] {
            assert!(terminal_launch_args(driver, false).is_empty(), "{driver}");
            assert_eq!(terminal_launch_args(driver, true), vec!["--continue"]);
        }
        assert!(terminal_launch_args("codex", true).is_empty());
        if !cfg!(target_os = "windows") {
            assert_eq!(
                terminal_command("/opt/free pi", &["--continue"]),
                "'/opt/free pi' --continue"
            );
        }
    }

    #[test]
    fn terminal_start_survives_reload() {
        let (mut state, root) = terminal_test_state("reload");
        state.items.insert("thread-1".into(), Vec::new());
        state.loaded_threads.insert("thread-1".into());
        let (thread, item) = record_terminal_start(&mut state, "thread-1", "FreePi").unwrap();
        assert_eq!(thread.title, "FreePi session");
        assert_eq!(item.kind, "info");
        assert!(thread_has_messages(&state, "thread-1"));

        let store = AgentStore::new(root.clone()).unwrap();
        let threads = store
            .load_index::<ThreadsIndex>("threads.json")
            .unwrap()
            .unwrap()
            .threads;
        assert_eq!(threads[0].title, "FreePi session");
        let mut reloaded = AgentState::new(store, Vec::new(), Vec::new(), threads, Vec::new());
        ensure_thread_loaded(&mut reloaded, "thread-1");
        assert!(thread_has_messages(&reloaded, "thread-1"));
        assert_eq!(reloaded.items["thread-1"][0].id, item.id);
        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn derives_thread_summaries() {
        let thread = AgentThread {
            id: "thread-1".into(),
            project_id: "project-1".into(),
            provider_instance_id: "opencode-default".into(),
            title: "Chat".into(),
            model: None,
            permission_mode: "supervised".into(),
            native_session_id: None,
            worktree_path: None,
            handoff_pending: false,
            ui_status: "idle".into(),
            created_at: "now".into(),
            updated_at: "now".into(),
            last_visited_at: None,
            archived_at: None,
            pinned_at: None,
            context_usage: None,
        };
        let summary = AgentThreadSummary::from(&thread);
        assert_eq!(summary.id, "thread-1");
        assert_eq!(summary.provider_instance_id, "opencode-default");
    }

    #[test]
    fn maps_acp_session_to_thread() {
        let sessions = HashMap::from([("thread-1".to_string(), "session-1".to_string())]);
        assert_eq!(
            acp_session_thread(&sessions, "session-1"),
            Some("thread-1".to_string())
        );
        assert_eq!(acp_session_thread(&sessions, "missing"), None);
    }

    #[test]
    fn routes_acp_drivers() {
        for driver in ["claude", "cursor", "grok", "antigravity", "muse-code", "pi"] {
            assert!(is_acp_driver(driver), "{driver}");
        }
        for driver in ["opencode", "codex", "freepi", "freebuff"] {
            assert!(!is_acp_driver(driver), "{driver}");
        }
    }

    #[test]
    fn recognizes_active_run_states() {
        assert!(active_run("running"));
        assert!(active_run("waiting"));
        assert!(!active_run("completed"));
        assert!(!active_run("stopped"));
    }

    #[test]
    fn creates_a_git_worktree_for_a_thread() {
        let git = |repo: &Path, args: &[&str]| {
            Command::new("git")
                .arg("-C")
                .arg(repo)
                .args(args)
                .output()
                .expect("run git")
        };
        if Command::new("git").arg("--version").output().is_err() {
            return;
        }
        let root = std::env::temp_dir().join(format!("arc-worktree-{}", random_hex(6)));
        let repo = root.join("repo");
        fs::create_dir_all(&repo).unwrap();
        assert!(git(&repo, &["init"]).status.success());
        assert!(git(&repo, &["config", "user.email", "test@example.com"])
            .status
            .success());
        assert!(git(&repo, &["config", "user.name", "Test"])
            .status
            .success());
        assert!(git(&repo, &["commit", "--allow-empty", "-m", "init"])
            .status
            .success());
        let worktree = create_worktree(repo.to_str().unwrap(), &root.join("worktrees"), "thread-1")
            .expect("worktree");
        assert!(Path::new(&worktree).is_dir());
        remove_worktree(repo.to_str().unwrap(), &worktree);
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn parses_acp_models_from_session() {
        let response = json!({
            "models": {
                "availableModels": [
                    { "modelId": "gemini-4-hydrogen-high", "name": "Gemini 4 Hydrogen (High)" }
                ]
            }
        });
        let models = acp_models("antigravity-default", "Antigravity", &response);
        assert_eq!(models.len(), 1);
        assert_eq!(models[0].provider_id, "antigravity-default");
        assert_eq!(models[0].model_id, "gemini-4-hydrogen-high");
        assert_eq!(models[0].provider_name, "Antigravity");
    }

    #[test]
    fn parses_question_payloads() {
        let props = json!({
            "questions": [{
                "id": "q1",
                "header": "Pick",
                "question": "Which one?",
                "options": [{ "label": "A", "description": "first" }],
                "multiple": false,
                "type": "number",
                "required": true,
                "custom": true,
                "isSecret": true,
                "default": 2,
                "min": 1,
                "max": 4
            }]
        });
        let questions = parse_questions(&props);
        assert_eq!(questions.len(), 1);
        assert_eq!(questions[0].options.as_ref().unwrap().len(), 1);
        assert_eq!(questions[0].kind.as_deref(), Some("number"));
        assert_eq!(questions[0].required, Some(true));
        assert_eq!(questions[0].allow_custom, Some(true));
        assert_eq!(questions[0].secret, Some(true));
        assert_eq!(questions[0].min, Some(1.0));
        assert_eq!(questions[0].max, Some(4.0));
        let defaults = parse_questions(&json!({
            "questions": [{ "id": "q2", "question": "Free text?" }]
        }));
        assert_eq!(defaults[0].allow_custom, Some(true));
    }

    #[test]
    fn maps_opencode_answers_in_question_order() {
        let prompt = |id: &str, kind: &str, multiple: Option<bool>| AgentQuestionPrompt {
            id: id.into(),
            header: id.into(),
            question: id.into(),
            options: None,
            multiple,
            kind: Some(kind.into()),
            required: None,
            allow_custom: Some(true),
            secret: None,
            default_value: None,
            min: None,
            max: None,
        };
        let question = AgentQuestion {
            id: "question-1".into(),
            thread_id: "thread-1".into(),
            run_id: "run-1".into(),
            provider_request_id: "req-1".into(),
            questions: vec![
                prompt("pick", "multiselect", Some(true)),
                prompt("other", "select", None),
                prompt("free", "text", None),
            ],
            answers: None,
            status: "pending".into(),
            source_subagent_id: None,
            source_title: None,
            driver: None,
            created_at: "now".into(),
        };
        let answers = json!({ "pick": ["A", "B"], "other": "Sample one" });
        assert_eq!(
            opencode_question_answers(&question, &answers),
            vec![
                vec!["A".to_string(), "B".to_string()],
                vec!["Sample one".to_string()],
                Vec::new(),
            ]
        );
    }

    #[test]
    fn maps_opencode_v2_answers_to_option_values() {
        let prompt =
            |id: &str, kind: &str, options: Option<Vec<AgentQuestionOption>>| AgentQuestionPrompt {
                id: id.into(),
                header: id.into(),
                question: id.into(),
                options,
                multiple: None,
                kind: Some(kind.into()),
                required: None,
                allow_custom: Some(false),
                secret: None,
                default_value: None,
                min: None,
                max: None,
            };
        let question = AgentQuestion {
            id: "question-1".into(),
            thread_id: "thread-1".into(),
            run_id: "run-1".into(),
            provider_request_id: "req-1".into(),
            questions: vec![
                prompt(
                    "size",
                    "select",
                    Some(vec![AgentQuestionOption {
                        label: "Small".into(),
                        description: None,
                        value: Some("s".into()),
                    }]),
                ),
                prompt("count", "number", None),
            ],
            answers: None,
            status: "pending".into(),
            source_subagent_id: None,
            source_title: None,
            driver: None,
            created_at: "now".into(),
        };
        let answers = json!({ "size": "Small", "count": 3.0 });
        assert_eq!(
            opencode_question_answers_v2(&question, &answers),
            json!({ "size": "s", "count": 3.0 })
        );
    }

    #[test]
    fn maps_grok_questions_by_text() {
        let params = json!({
            "questions": [
                { "question": "Pick", "options": [{ "label": "A" }], "multiSelect": null },
                { "question": "Tags", "multiSelect": true }
            ]
        });
        let prompts = parse_grok_questions(&params);
        assert_eq!(prompts[0].id, "Pick");
        assert_eq!(prompts[0].kind.as_deref(), Some("select"));
        assert_eq!(prompts[1].id, "Tags");
        assert_eq!(prompts[1].kind.as_deref(), Some("multiselect"));
        assert_eq!(prompts[1].multiple, Some(true));
    }

    #[test]
    fn maps_acp_form_fields() {
        let params = json!({
            "mode": "form",
            "sessionId": "session-1",
            "requestedSchema": {
                "type": "object",
                "required": ["choice"],
                "properties": {
                    "choice": {
                        "type": "string",
                        "title": "Choice",
                        "description": "Pick one",
                        "enum": ["a", "b"]
                    },
                    "tags": {
                        "type": "array",
                        "items": { "type": "string" },
                        "title": "Tags"
                    },
                    "count": {
                        "type": "number",
                        "minimum": 1,
                        "maximum": 3
                    },
                    "enabled": {
                        "type": "boolean"
                    }
                }
            }
        });
        let prompts = parse_acp_elicitation(&params);
        assert_eq!(prompts.len(), 4);
        let choice = prompts.iter().find(|prompt| prompt.id == "choice").unwrap();
        assert_eq!(choice.kind.as_deref(), Some("select"));
        assert_eq!(choice.options.as_ref().unwrap().len(), 2);
        assert_eq!(choice.required, Some(true));
        let tags = prompts.iter().find(|prompt| prompt.id == "tags").unwrap();
        assert_eq!(tags.kind.as_deref(), Some("multiselect"));
        let count = prompts.iter().find(|prompt| prompt.id == "count").unwrap();
        assert_eq!(count.kind.as_deref(), Some("number"));
        assert_eq!(count.min, Some(1.0));
        assert_eq!(count.max, Some(3.0));
    }

    #[test]
    fn validates_question_answers() {
        let question = AgentQuestion {
            id: "question-1".into(),
            thread_id: "thread-1".into(),
            run_id: "run-1".into(),
            provider_request_id: "req-1".into(),
            questions: vec![
                AgentQuestionPrompt {
                    id: "name".into(),
                    header: "Name".into(),
                    question: "Name?".into(),
                    options: None,
                    multiple: None,
                    kind: Some("text".into()),
                    required: Some(true),
                    allow_custom: None,
                    secret: None,
                    default_value: None,
                    min: None,
                    max: None,
                },
                AgentQuestionPrompt {
                    id: "count".into(),
                    header: "Count".into(),
                    question: "Count?".into(),
                    options: None,
                    multiple: None,
                    kind: Some("number".into()),
                    required: Some(true),
                    allow_custom: None,
                    secret: None,
                    default_value: None,
                    min: Some(2.0),
                    max: Some(4.0),
                },
            ],
            answers: None,
            status: "pending".into(),
            source_subagent_id: None,
            source_title: None,
            driver: None,
            created_at: "now".into(),
        };
        assert!(validate_question_answers(&question, &json!({})).is_err());
        assert!(
            validate_question_answers(&question, &json!({ "name": "Arc", "count": 1 })).is_err()
        );
        assert!(
            validate_question_answers(&question, &json!({ "name": "Arc", "count": 3 })).is_ok()
        );
    }

    #[test]
    fn parses_opencode_context_usage_total() {
        let tokens = json!({ "total": 12436, "input": 1, "output": 2 });
        assert_eq!(
            opencode_context_usage(&tokens),
            Some(AgentContextUsage {
                used: 12436,
                size: None
            })
        );
    }

    #[test]
    fn parses_opencode_context_usage_fields() {
        let tokens = json!({
            "input": 1000,
            "output": 200,
            "reasoning": 30,
            "cache": { "read": 40, "write": 6 }
        });
        assert_eq!(
            opencode_context_usage(&tokens),
            Some(AgentContextUsage {
                used: 1276,
                size: None
            })
        );
    }

    #[test]
    fn ignores_empty_opencode_context_usage() {
        assert_eq!(opencode_context_usage(&json!({})), None);
        assert_eq!(opencode_context_usage(&json!({ "total": 0 })), None);
    }

    #[test]
    fn parses_codex_context_usage() {
        let usage = json!({
            "total": 999999,
            "last": { "totalTokens": 12436 },
            "modelContextWindow": 258000
        });
        assert_eq!(
            codex_context_usage(&usage),
            Some(AgentContextUsage {
                used: 12436,
                size: Some(258000)
            })
        );
    }

    #[test]
    fn parses_acp_context_usage() {
        let update = json!({ "used": 12436, "size": 258000 });
        assert_eq!(
            acp_context_usage(&update),
            Some(AgentContextUsage {
                used: 12436,
                size: Some(258000)
            })
        );
        assert_eq!(acp_context_usage(&json!({ "used": 0, "size": 1 })), None);
    }
}
