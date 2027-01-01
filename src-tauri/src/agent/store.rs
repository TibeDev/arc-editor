use std::collections::{HashMap, HashSet};
use std::fs::{self, OpenOptions};
use std::io::{self, BufRead, BufReader, Write};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard};
use std::time::{Duration, Instant};

use serde::{de::DeserializeOwned, Deserialize, Serialize};

use super::ids::now_millis;
use super::types::{
    AgentApproval, AgentFolder, AgentItem, AgentModel, AgentProject, AgentProviderInstance,
    AgentQuestion, AgentRun, AgentSubagent, AgentThread, AgentUsageEvent, AgentUsageRecord,
};
use super::usage::UsageLogEntry;
use crate::fsutil::{write_private_file, write_private_file_with};
use crate::sync::MutexExt;

pub const INDEX_VERSION: u32 = 1;

#[derive(Serialize, Deserialize)]
pub struct ProjectsIndex {
    pub version: u32,
    pub projects: Vec<AgentProject>,
}

#[derive(Serialize, Deserialize)]
pub struct FoldersIndex {
    pub version: u32,
    pub folders: Vec<AgentFolder>,
}

#[derive(Serialize, Deserialize)]
pub struct ProvidersIndex {
    pub version: u32,
    pub providers: Vec<AgentProviderInstance>,
}

#[derive(Deserialize)]
pub struct RawProvidersIndex {
    pub version: u32,
    pub providers: Vec<serde_json::Value>,
}

#[derive(Deserialize)]
pub struct RawThreadsIndex {
    pub version: u32,
    pub threads: Vec<serde_json::Value>,
}

#[derive(Serialize, Deserialize)]
pub struct ThreadsIndex {
    pub version: u32,
    pub threads: Vec<AgentThread>,
}

pub const MODEL_CACHE_FILE: &str = "models.json";
pub const THREAD_SUMMARIES_FILE: &str = "summaries.json";

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct ThreadMeta {
    pub has_items: bool,
    pub has_user: bool,
    pub subagents: Vec<AgentSubagent>,
}

#[derive(Serialize, Deserialize)]
pub struct ThreadSummariesIndex {
    pub version: u32,
    pub threads: HashMap<String, ThreadMeta>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ModelCacheEntry {
    pub version: String,
    pub binary: String,
    pub fetched_at: String,
    pub models: Vec<AgentModel>,
}

#[derive(Serialize, Deserialize, Default)]
pub struct ModelCacheIndex {
    pub version: u32,
    pub providers: HashMap<String, ModelCacheEntry>,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(
    rename_all = "camelCase",
    tag = "type",
    rename_all_fields = "camelCase"
)]
pub enum AgentRecord {
    Run {
        run: AgentRun,
    },
    Item {
        item: AgentItem,
    },
    ItemPatch {
        id: String,
        patch: serde_json::Value,
    },
    Approval {
        approval: AgentApproval,
    },
    ApprovalResolved {
        approval_id: String,
        decision: String,
    },
    Question {
        question: AgentQuestion,
    },
    QuestionResolved {
        question_id: String,
        status: String,
    },
    Subagent {
        subagent: AgentSubagent,
    },
}

pub const STREAM_EMIT_INTERVAL: Duration = Duration::from_millis(50);
pub const STREAM_PERSIST_INTERVAL: Duration = Duration::from_secs(1);

struct StreamingItem {
    item: AgentItem,
    persisted_at: Option<Instant>,
    unsaved: bool,
    emitted_at: Instant,
    emit_pending: bool,
}

type StreamKey = (String, String);

pub struct AgentStore {
    root: PathBuf,
    threads_dir: PathBuf,
    streaming: Mutex<HashMap<StreamKey, StreamingItem>>,
    ephemeral: Mutex<HashSet<String>>,
    summaries: Mutex<HashMap<String, ThreadMeta>>,
    summaries_dirty: Mutex<bool>,
}

impl AgentStore {
    pub fn new(root: PathBuf) -> Result<Self, String> {
        let threads_dir = root.join("threads");
        fs::create_dir_all(&threads_dir)
            .map_err(|error| format!("Could not create agent data directory: {error}"))?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let _ = fs::set_permissions(&root, fs::Permissions::from_mode(0o700));
            let _ = fs::set_permissions(&threads_dir, fs::Permissions::from_mode(0o700));
        }
        let summaries = fs::read_to_string(root.join(THREAD_SUMMARIES_FILE))
            .ok()
            .and_then(|text| serde_json::from_str::<ThreadSummariesIndex>(&text).ok())
            .filter(|index| index.version <= INDEX_VERSION)
            .map(|index| index.threads)
            .unwrap_or_default();
        Ok(Self {
            root,
            threads_dir,
            streaming: Mutex::new(HashMap::new()),
            ephemeral: Mutex::new(HashSet::new()),
            summaries: Mutex::new(summaries),
            summaries_dirty: Mutex::new(false),
        })
    }

    fn streaming(&self) -> MutexGuard<'_, HashMap<StreamKey, StreamingItem>> {
        self.streaming.lock_or_recover()
    }

    pub fn stream_item(&self, thread_id: &str, item: &AgentItem) -> bool {
        self.stream_item_at(thread_id, item, Instant::now())
    }

    fn stream_item_at(&self, thread_id: &str, item: &AgentItem, now: Instant) -> bool {
        let key = (thread_id.to_string(), item.id.clone());
        let mut streaming = self.streaming();
        let entry = streaming.entry(key).or_insert_with(|| StreamingItem {
            item: item.clone(),
            persisted_at: None,
            unsaved: true,
            emitted_at: now - STREAM_EMIT_INTERVAL,
            emit_pending: false,
        });
        entry.item = item.clone();
        entry.unsaved = true;
        let persist_due = entry
            .persisted_at
            .is_none_or(|at| now.duration_since(at) >= STREAM_PERSIST_INTERVAL);
        let emit_now = now.duration_since(entry.emitted_at) >= STREAM_EMIT_INTERVAL;
        if emit_now {
            entry.emitted_at = now;
            entry.emit_pending = false;
        } else {
            entry.emit_pending = true;
        }
        if persist_due {
            entry.persisted_at = Some(now);
            entry.unsaved = false;
            let record = AgentRecord::Item {
                item: entry.item.clone(),
            };
            drop(streaming);
            let _ = self.write_record(thread_id, &record, false);
        }
        emit_now
    }

    pub fn stream_tick(&self) -> Vec<(String, AgentItem)> {
        self.stream_tick_at(Instant::now())
    }

    fn stream_tick_at(&self, now: Instant) -> Vec<(String, AgentItem)> {
        let mut emits = Vec::new();
        let mut writes = Vec::new();
        {
            let mut streaming = self.streaming();
            for ((thread_id, _), entry) in streaming.iter_mut() {
                if entry.emit_pending
                    && now.duration_since(entry.emitted_at) >= STREAM_EMIT_INTERVAL
                {
                    entry.emit_pending = false;
                    entry.emitted_at = now;
                    emits.push((thread_id.clone(), entry.item.clone()));
                }
                let persist_due = entry
                    .persisted_at
                    .is_none_or(|at| now.duration_since(at) >= STREAM_PERSIST_INTERVAL);
                if entry.unsaved && persist_due {
                    entry.unsaved = false;
                    entry.persisted_at = Some(now);
                    writes.push((thread_id.clone(), entry.item.clone()));
                }
            }
            streaming.retain(|_, entry| {
                entry.unsaved
                    || entry.emit_pending
                    || entry
                        .persisted_at
                        .is_some_and(|at| now.duration_since(at) < STREAM_PERSIST_INTERVAL)
            });
        }
        for (thread_id, item) in writes {
            let _ = self.write_record(&thread_id, &AgentRecord::Item { item }, false);
        }
        emits
    }

    pub fn flush_streaming(&self, thread_id: Option<&str>) {
        let mut writes = Vec::new();
        {
            let mut streaming = self.streaming();
            streaming.retain(|(entry_thread, _), entry| {
                if thread_id.is_some_and(|thread_id| thread_id != entry_thread) {
                    return true;
                }
                if entry.unsaved {
                    entry.unsaved = false;
                    writes.push((entry_thread.clone(), entry.item.clone()));
                }
                entry.emit_pending
            });
        }
        let mut synced = HashSet::new();
        for (thread_id, item) in writes {
            let sync = synced.insert(thread_id.clone());
            let _ = self.write_record(&thread_id, &AgentRecord::Item { item }, sync);
        }
        self.save_summaries();
    }

    #[cfg(test)]
    pub fn flush_summaries(&self) {
        self.save_summaries();
    }

    pub fn set_ephemeral(&self, thread_id: &str, ephemeral: bool) {
        let mut threads = self.ephemeral.lock_or_recover();
        if ephemeral {
            threads.insert(thread_id.to_string());
        } else {
            threads.remove(thread_id);
        }
    }

    pub fn root(&self) -> &Path {
        &self.root
    }

    pub fn load_index<T: DeserializeOwned>(&self, name: &str) -> Result<Option<T>, String> {
        let path = self.root.join(name);
        if !path.exists() {
            return Ok(None);
        }
        let text =
            fs::read_to_string(&path).map_err(|error| format!("Could not read {name}: {error}"))?;
        match serde_json::from_str::<T>(&text) {
            Ok(value) => Ok(Some(value)),
            Err(error) => {
                let quarantine = path.with_extension(format!("corrupt-{}", now_millis()));
                let _ = fs::rename(&path, &quarantine);
                Err(format!(
                    "{name} was corrupt and has been preserved as {}: {error}",
                    quarantine.display()
                ))
            }
        }
    }

    pub fn write_index<T: Serialize>(&self, name: &str, value: &T) -> Result<(), String> {
        let target = self.root.join(name);
        let serialized = serde_json::to_vec_pretty(value)
            .map_err(|error| format!("Could not serialize {name}: {error}"))?;
        write_private_file(&target, &serialized)
            .map_err(|error| format!("Could not write {name}: {error}"))
    }

    pub fn thread_path(&self, thread_id: &str) -> Result<PathBuf, String> {
        if thread_id.is_empty()
            || !thread_id
                .chars()
                .all(|value| value.is_ascii_alphanumeric() || value == '-' || value == '_')
        {
            return Err("Invalid thread id.".to_string());
        }
        Ok(self.threads_dir.join(format!("{thread_id}.jsonl")))
    }

    pub fn usage_path(&self, thread_id: &str) -> Result<PathBuf, String> {
        let base = self.thread_path(thread_id)?;
        Ok(base.with_file_name(format!("{thread_id}.usage.jsonl")))
    }

    fn append_usage_entry(&self, thread_id: &str, entry: &UsageLogEntry) -> Result<(), String> {
        if self.ephemeral.lock_or_recover().contains(thread_id) {
            return Ok(());
        }
        let path = self.usage_path(thread_id)?;
        let line = serde_json::to_string(entry)
            .map_err(|error| format!("Could not serialize usage record: {error}"))?;
        let mut options = OpenOptions::new();
        options.create(true).append(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            options.mode(0o600);
        }
        let mut file = options
            .open(&path)
            .map_err(|error| format!("Could not open usage log: {error}"))?;
        file.write_all(line.as_bytes())
            .and_then(|_| file.write_all(b"\n"))
            .map_err(|error| format!("Could not append usage log: {error}"))
    }

    pub fn append_usage(&self, thread_id: &str, record: &AgentUsageRecord) -> Result<(), String> {
        self.append_usage_entry(
            thread_id,
            &UsageLogEntry::Record {
                record: record.clone(),
            },
        )
    }

    pub fn append_usage_event(
        &self,
        thread_id: &str,
        event: &AgentUsageEvent,
    ) -> Result<(), String> {
        self.append_usage_entry(
            thread_id,
            &UsageLogEntry::Event {
                event: event.clone(),
            },
        )
    }

    pub fn read_usage(
        &self,
        thread_id: &str,
    ) -> Result<(Vec<AgentUsageRecord>, Vec<AgentUsageEvent>), String> {
        let path = self.usage_path(thread_id)?;
        if !path.exists() {
            return Ok((Vec::new(), Vec::new()));
        }
        let file =
            fs::File::open(&path).map_err(|error| format!("Could not read usage log: {error}"))?;
        let mut records: Vec<AgentUsageRecord> = Vec::new();
        let mut record_index: HashMap<String, usize> = HashMap::new();
        let mut events: Vec<AgentUsageEvent> = Vec::new();
        let mut event_index: HashMap<String, usize> = HashMap::new();
        for line in BufReader::new(file).lines() {
            let Ok(line) = line else { continue };
            let line = line.trim();
            if line.is_empty() {
                continue;
            }
            match serde_json::from_str::<UsageLogEntry>(line) {
                Ok(UsageLogEntry::Record { record }) => {
                    if let Some(index) = record_index.get(&record.id).copied() {
                        records[index] = record;
                    } else {
                        record_index.insert(record.id.clone(), records.len());
                        records.push(record);
                    }
                }
                Ok(UsageLogEntry::Event { event }) => {
                    if let Some(index) = event_index.get(&event.id).copied() {
                        events[index] = event;
                    } else {
                        event_index.insert(event.id.clone(), events.len());
                        events.push(event);
                    }
                }
                Err(error) => eprintln!("[agent] event=corrupt_usage_line error={error}"),
            }
        }
        Ok((records, events))
    }

    pub fn append_record(&self, thread_id: &str, record: &AgentRecord) -> Result<(), String> {
        match record {
            AgentRecord::Item { item } => {
                self.streaming()
                    .remove(&(thread_id.to_string(), item.id.clone()));
                self.write_record(thread_id, record, false)
            }
            AgentRecord::ItemPatch { .. } => self.write_record(thread_id, record, false),
            _ => {
                self.flush_streaming(Some(thread_id));
                self.write_record(thread_id, record, true)
            }
        }
    }

    fn write_record(
        &self,
        thread_id: &str,
        record: &AgentRecord,
        sync: bool,
    ) -> Result<(), String> {
        if self.ephemeral.lock_or_recover().contains(thread_id) {
            return Ok(());
        }
        let path = self.thread_path(thread_id)?;
        let line = serde_json::to_string(record)
            .map_err(|error| format!("Could not serialize transcript record: {error}"))?;
        let mut options = OpenOptions::new();
        options.create(true).append(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            options.mode(0o600);
        }
        let mut file = options
            .open(&path)
            .map_err(|error| format!("Could not open transcript: {error}"))?;
        file.write_all(line.as_bytes())
            .and_then(|_| file.write_all(b"\n"))
            .and_then(|_| if sync { file.sync_data() } else { Ok(()) })
            .map_err(|error| format!("Could not append transcript: {error}"))?;
        self.record_summary(thread_id, record);
        if sync {
            self.save_summaries();
        }
        Ok(())
    }

    fn record_summary(&self, thread_id: &str, record: &AgentRecord) {
        {
            let mut summaries = self.summaries.lock_or_recover();
            let meta = summaries.entry(thread_id.to_string()).or_default();
            match record {
                AgentRecord::Item { item } => {
                    meta.has_items = true;
                    if item.kind == "user" {
                        meta.has_user = true;
                    }
                }
                AgentRecord::Subagent { subagent } => {
                    if let Some(existing) = meta
                        .subagents
                        .iter_mut()
                        .find(|entry| entry.id == subagent.id)
                    {
                        *existing = subagent.clone();
                    } else {
                        meta.subagents.push(subagent.clone());
                    }
                }
                _ => {}
            }
        }
        *self.summaries_dirty.lock_or_recover() = true;
    }

    fn save_summaries(&self) {
        let (dirty, threads) = {
            let summaries = self.summaries.lock_or_recover();
            let mut flag = self.summaries_dirty.lock_or_recover();
            let dirty = *flag;
            *flag = false;
            (dirty, summaries.clone())
        };
        if !dirty {
            return;
        }
        let index = ThreadSummariesIndex {
            version: INDEX_VERSION,
            threads,
        };
        if let Err(error) = write_private_file(
            &self.root.join(THREAD_SUMMARIES_FILE),
            &serde_json::to_vec_pretty(&index).unwrap_or_default(),
        ) {
            eprintln!("[agent] event=thread_summaries_write_failed error={error}");
            *self.summaries_dirty.lock_or_recover() = true;
        }
    }

    pub fn thread_meta(&self, thread_id: &str) -> ThreadMeta {
        if let Some(meta) = self.summaries.lock_or_recover().get(thread_id).cloned() {
            return meta;
        }
        let meta = self.scan_thread_meta(thread_id);
        self.summaries
            .lock_or_recover()
            .insert(thread_id.to_string(), meta.clone());
        *self.summaries_dirty.lock_or_recover() = true;
        self.save_summaries();
        meta
    }

    fn scan_thread_meta(&self, thread_id: &str) -> ThreadMeta {
        let mut meta = ThreadMeta::default();
        let Ok(path) = self.thread_path(thread_id) else {
            return meta;
        };
        let Ok(file) = fs::File::open(&path) else {
            return meta;
        };
        for line in BufReader::new(file).lines() {
            let Ok(line) = line else { continue };
            let line = line.trim();
            if line.is_empty() {
                continue;
            }
            match serde_json::from_str::<AgentRecord>(line) {
                Ok(AgentRecord::Item { item }) => {
                    meta.has_items = true;
                    if item.kind == "user" {
                        meta.has_user = true;
                    }
                }
                Ok(AgentRecord::Subagent { subagent }) => {
                    if let Some(existing) = meta
                        .subagents
                        .iter_mut()
                        .find(|entry| entry.id == subagent.id)
                    {
                        *existing = subagent;
                    } else {
                        meta.subagents.push(subagent);
                    }
                }
                Ok(_) => {}
                Err(error) => {
                    eprintln!("[agent] event=corrupt_transcript_line error={error}");
                }
            }
        }
        meta
    }

    pub fn read_records(&self, thread_id: &str) -> Result<Vec<AgentRecord>, String> {
        self.flush_streaming(Some(thread_id));
        let path = self.thread_path(thread_id)?;
        if !path.exists() {
            return Ok(Vec::new());
        }
        let file =
            fs::File::open(&path).map_err(|error| format!("Could not read transcript: {error}"))?;
        let mut records = Vec::new();
        for line in BufReader::new(file).lines() {
            let Ok(line) = line else { continue };
            let line = line.trim();
            if line.is_empty() {
                continue;
            }
            match serde_json::from_str::<AgentRecord>(line) {
                Ok(record) => records.push(record),
                Err(error) => {
                    eprintln!("[agent] event=corrupt_transcript_line error={error}");
                }
            }
        }
        Ok(records)
    }

    pub fn compact_thread(&self, thread_id: &str, records: &[AgentRecord]) -> Result<bool, String> {
        let Some(compacted) = compact_records(records) else {
            return Ok(false);
        };
        let target = self.thread_path(thread_id)?;
        write_private_file_with(&target, |file| {
            for record in &compacted {
                let line = serde_json::to_string(record).map_err(|error| {
                    io::Error::other(format!("Could not serialize transcript record: {error}"))
                })?;
                file.write_all(line.as_bytes())?;
                file.write_all(b"\n")?;
            }
            Ok(())
        })
        .map_err(|error| format!("Could not compact transcript: {error}"))?;
        Ok(true)
    }

    pub fn delete_thread_file(&self, thread_id: &str) -> Result<(), String> {
        self.streaming()
            .retain(|(entry_thread, _), _| entry_thread != thread_id);
        if self.summaries.lock_or_recover().remove(thread_id).is_some() {
            *self.summaries_dirty.lock_or_recover() = true;
            self.save_summaries();
        }
        let path = self.thread_path(thread_id)?;
        if path.exists() {
            fs::remove_file(&path)
                .map_err(|error| format!("Could not delete transcript: {error}"))?;
        }
        let usage = self.usage_path(thread_id)?;
        if usage.exists() {
            let _ = fs::remove_file(&usage);
        }
        Ok(())
    }
}

pub fn apply_item_patch(item: &mut AgentItem, patch: &serde_json::Value) {
    let (Ok(mut value), serde_json::Value::Object(patch)) = (serde_json::to_value(&*item), patch)
    else {
        return;
    };
    if let serde_json::Value::Object(map) = &mut value {
        for (key, entry) in patch {
            map.insert(key.clone(), entry.clone());
        }
    }
    if let Ok(updated) = serde_json::from_value(value) {
        *item = updated;
    }
}

pub fn compact_records(records: &[AgentRecord]) -> Option<Vec<AgentRecord>> {
    let mut item_records = 0usize;
    let mut latest: HashMap<&str, AgentItem> = HashMap::new();
    for record in records {
        match record {
            AgentRecord::Item { item } => {
                item_records += 1;
                latest.insert(item.id.as_str(), item.clone());
            }
            AgentRecord::ItemPatch { id, patch } => {
                item_records += 1;
                if let Some(item) = latest.get_mut(id.as_str()) {
                    apply_item_patch(item, patch);
                }
            }
            _ => {}
        }
    }
    if latest.is_empty() || item_records <= latest.len() * 3 {
        return None;
    }
    let mut written = HashSet::new();
    let mut compacted = Vec::with_capacity(records.len());
    for record in records {
        match record {
            AgentRecord::Item { item } => {
                if written.insert(item.id.clone()) {
                    if let Some(latest) = latest.get(item.id.as_str()) {
                        compacted.push(AgentRecord::Item {
                            item: latest.clone(),
                        });
                    }
                }
            }
            AgentRecord::ItemPatch { .. } => {}
            other => compacted.push(other.clone()),
        }
    }
    Some(compacted)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::agent::types::RunStatus;

    fn temp_root(label: &str) -> PathBuf {
        let suffix = now_millis();
        let root = std::env::temp_dir().join(format!("arc-agent-{label}-{suffix}"));
        let _ = fs::remove_dir_all(&root);
        root
    }

    fn sample_project() -> AgentProject {
        AgentProject {
            id: "project-1".into(),
            path: "/tmp/project".into(),
            name: "project".into(),
            trusted: true,
            created_at: "2026-01-01T00:00:00.000Z".into(),
            updated_at: "2026-01-01T00:00:00.000Z".into(),
        }
    }

    #[test]
    fn writes_and_reloads_an_index_atomically() {
        let root = temp_root("index");
        let store = AgentStore::new(root.clone()).unwrap();
        let index = ProjectsIndex {
            version: INDEX_VERSION,
            projects: vec![sample_project()],
        };
        store.write_index("projects.json", &index).unwrap();
        let loaded: ProjectsIndex = store.load_index("projects.json").unwrap().unwrap();
        assert_eq!(loaded.projects.len(), 1);
        assert_eq!(loaded.projects[0].path, "/tmp/project");

        let leftovers: Vec<_> = fs::read_dir(&root)
            .unwrap()
            .filter_map(Result::ok)
            .filter(|entry| entry.file_name().to_string_lossy().contains(".tmp-"))
            .collect();
        assert!(leftovers.is_empty());
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn folder_index_round_trips() {
        let root = temp_root("folders");
        let store = AgentStore::new(root.clone()).unwrap();
        let index = FoldersIndex {
            version: INDEX_VERSION,
            folders: vec![AgentFolder {
                id: "folder-1".into(),
                project_id: "project-1".into(),
                name: "Docs".into(),
                sort_order: 1024.0,
                created_at: "2026-01-01T00:00:00.000Z".into(),
                updated_at: "2026-01-01T00:00:00.000Z".into(),
            }],
        };
        store.write_index("folders.json", &index).unwrap();
        let loaded: FoldersIndex = store.load_index("folders.json").unwrap().unwrap();
        assert_eq!(loaded.folders.len(), 1);
        assert_eq!(loaded.folders[0].name, "Docs");
        assert_eq!(loaded.folders[0].sort_order, 1024.0);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn appends_and_reads_transcript_records() {
        let root = temp_root("jsonl");
        let store = AgentStore::new(root.clone()).unwrap();
        let run = AgentRun {
            id: "run-1".into(),
            thread_id: "thread-1".into(),
            status: RunStatus::Running,
            started_at: "2026-01-01T00:00:00.000Z".into(),
            ended_at: None,
            error: None,
            hidden: false,
        };
        store
            .append_record("thread-1", &AgentRecord::Run { run: run.clone() })
            .unwrap();
        store
            .append_record(
                "thread-1",
                &AgentRecord::ItemPatch {
                    id: "item-1".into(),
                    patch: serde_json::json!({ "text": "hello" }),
                },
            )
            .unwrap();
        let records = store.read_records("thread-1").unwrap();
        assert_eq!(records.len(), 2);
        assert!(matches!(records[0], AgentRecord::Run { .. }));
        assert!(store.thread_path("../evil").is_err());
        fs::remove_dir_all(root).unwrap();
    }

    fn assistant(text: &str) -> AgentItem {
        AgentItem {
            id: "item-1".into(),
            run_id: "run-1".into(),
            kind: "assistant".into(),
            text: Some(text.into()),
            reasoning: None,
            name: None,
            input: None,
            output: None,
            status: None,
            message: None,
            subagent_id: None,
            attachments: None,
            context: None,
            hidden: false,
            created_at: "2026-01-01T00:00:00.000Z".into(),
        }
    }

    fn item_records(records: &[AgentRecord]) -> Vec<&AgentItem> {
        records
            .iter()
            .filter_map(|record| match record {
                AgentRecord::Item { item } => Some(item),
                _ => None,
            })
            .collect()
    }

    #[test]
    fn streaming_deltas_write_a_handful_of_records() {
        let root = temp_root("stream");
        let store = AgentStore::new(root.clone()).unwrap();
        let start = Instant::now();
        let mut text = String::new();
        let mut emitted = 0;
        for index in 0..1000u64 {
            text.push('x');
            let now = start + Duration::from_micros(index * 500);
            if store.stream_item_at("thread-1", &assistant(&text), now) {
                emitted += 1;
            }
        }
        assert!(emitted <= 11, "emitted {emitted}");
        let pending = store.stream_tick_at(start + Duration::from_millis(600));
        assert_eq!(pending.len(), 1);
        assert_eq!(pending[0].0, "thread-1");
        assert_eq!(pending[0].1.text.as_deref(), Some(text.as_str()));
        let run = AgentRun {
            id: "run-1".into(),
            thread_id: "thread-1".into(),
            status: RunStatus::Completed,
            started_at: "2026-01-01T00:00:00.000Z".into(),
            ended_at: Some("2026-01-01T00:00:01.000Z".into()),
            error: None,
            hidden: false,
        };
        store
            .append_record("thread-1", &AgentRecord::Run { run })
            .unwrap();
        let records = store.read_records("thread-1").unwrap();
        let items = item_records(&records);
        assert!(items.len() <= 3, "wrote {} item records", items.len());
        assert_eq!(items.last().unwrap().text.as_deref(), Some(text.as_str()));
        assert!(matches!(records.last(), Some(AgentRecord::Run { .. })));
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn streaming_items_persist_once_per_interval_and_on_flush() {
        let root = temp_root("stream-tick");
        let store = AgentStore::new(root.clone()).unwrap();
        let start = Instant::now();
        store.stream_item_at("thread-1", &assistant("a"), start);
        store.stream_item_at(
            "thread-1",
            &assistant("ab"),
            start + Duration::from_millis(10),
        );
        store.stream_tick_at(start + Duration::from_millis(500));
        assert_eq!(item_records(&records_without_flush(&store)).len(), 1);
        store.stream_tick_at(start + Duration::from_millis(1100));
        let records = records_without_flush(&store);
        assert_eq!(item_records(&records).len(), 2);
        assert_eq!(item_records(&records)[1].text.as_deref(), Some("ab"));
        store.stream_item_at(
            "thread-1",
            &assistant("abc"),
            start + Duration::from_millis(1200),
        );
        store.flush_streaming(None);
        let records = records_without_flush(&store);
        assert_eq!(
            item_records(&records).last().unwrap().text.as_deref(),
            Some("abc")
        );
        store.stream_item_at(
            "thread-1",
            &assistant("abcd"),
            start + Duration::from_millis(3000),
        );
        store
            .append_record(
                "thread-1",
                &AgentRecord::Item {
                    item: assistant("final"),
                },
            )
            .unwrap();
        assert!(store
            .stream_tick_at(start + Duration::from_millis(5000))
            .is_empty());
        let records = records_without_flush(&store);
        assert_eq!(
            item_records(&records).last().unwrap().text.as_deref(),
            Some("final")
        );
        fs::remove_dir_all(root).unwrap();
    }

    fn records_without_flush(store: &AgentStore) -> Vec<AgentRecord> {
        let body = fs::read_to_string(store.thread_path("thread-1").unwrap()).unwrap();
        body.lines()
            .map(|line| serde_json::from_str(line).unwrap())
            .collect()
    }

    #[test]
    fn compaction_keeps_latest_item_at_first_position() {
        let root = temp_root("compact");
        let store = AgentStore::new(root.clone()).unwrap();
        let run = AgentRun {
            id: "run-1".into(),
            thread_id: "thread-1".into(),
            status: RunStatus::Running,
            started_at: "2026-01-01T00:00:00.000Z".into(),
            ended_at: None,
            error: None,
            hidden: false,
        };
        let mut records = vec![AgentRecord::Run { run }];
        for index in 0..10 {
            records.push(AgentRecord::Item {
                item: assistant(&"y".repeat(index + 1)),
            });
        }
        records.push(AgentRecord::ItemPatch {
            id: "item-1".into(),
            patch: serde_json::json!({ "text": "patched" }),
        });
        let mut other = assistant("other");
        other.id = "item-2".into();
        records.push(AgentRecord::Item { item: other });
        for record in &records {
            store.write_record("thread-1", record, false).unwrap();
        }
        assert!(store.compact_thread("thread-1", &records).unwrap());
        let compacted = store.read_records("thread-1").unwrap();
        assert_eq!(compacted.len(), 3);
        assert!(matches!(compacted[0], AgentRecord::Run { .. }));
        let items = item_records(&compacted);
        assert_eq!(items[0].text.as_deref(), Some("patched"));
        assert_eq!(items[1].id, "item-2");
        assert!(!store.compact_thread("thread-1", &compacted).unwrap());
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn appends_and_reads_subagent_records() {
        let root = temp_root("subagent");
        let store = AgentStore::new(root.clone()).unwrap();
        let subagent = AgentSubagent {
            id: "child-1".into(),
            thread_id: "thread-1".into(),
            parent_subagent_id: Some("child-0".into()),
            title: "Explore".into(),
            agent: Some("explore".into()),
            status: "running".into(),
            last_activity: Some("Running tool".into()),
            started_at: "2026-01-01T00:00:00.000Z".into(),
            updated_at: "2026-01-01T00:00:01.000Z".into(),
        };
        store
            .append_record(
                "thread-1",
                &AgentRecord::Subagent {
                    subagent: subagent.clone(),
                },
            )
            .unwrap();
        let records = store.read_records("thread-1").unwrap();
        match &records[0] {
            AgentRecord::Subagent { subagent } => {
                assert_eq!(subagent.id, "child-1");
                assert_eq!(subagent.parent_subagent_id.as_deref(), Some("child-0"));
            }
            _ => panic!("expected subagent record"),
        }
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn loads_old_items_without_subagent_id() {
        let root = temp_root("old-item");
        let store = AgentStore::new(root.clone()).unwrap();
        let path = store.thread_path("thread-1").unwrap();
        fs::write(
            &path,
            "{\"type\":\"item\",\"item\":{\"id\":\"item-1\",\"runId\":\"run-1\",\"kind\":\"user\",\"text\":\"hello\",\"createdAt\":\"2026-01-01T00:00:00.000Z\"}}\n",
        )
        .unwrap();
        let records = store.read_records("thread-1").unwrap();
        match &records[0] {
            AgentRecord::Item { item } => assert_eq!(item.subagent_id, None),
            _ => panic!("expected item record"),
        }
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn overwrites_an_index_without_predelete() {
        let root = temp_root("overwrite");
        let store = AgentStore::new(root.clone()).unwrap();
        let first = ProjectsIndex {
            version: INDEX_VERSION,
            projects: vec![sample_project()],
        };
        store.write_index("projects.json", &first).unwrap();
        let second = ProjectsIndex {
            version: INDEX_VERSION,
            projects: Vec::new(),
        };
        store.write_index("projects.json", &second).unwrap();
        let loaded: ProjectsIndex = store.load_index("projects.json").unwrap().unwrap();
        assert!(loaded.projects.is_empty());
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn transcript_survives_reload() {
        let root = temp_root("reload");
        let store = AgentStore::new(root.clone()).unwrap();
        store
            .append_record(
                "thread-1",
                &AgentRecord::ItemPatch {
                    id: "item-1".into(),
                    patch: serde_json::json!({ "text": "durable" }),
                },
            )
            .unwrap();
        drop(store);
        let reloaded = AgentStore::new(root.clone()).unwrap();
        let records = reloaded.read_records("thread-1").unwrap();
        assert_eq!(records.len(), 1);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn quarantines_a_corrupt_index() {
        let root = temp_root("corrupt");
        let store = AgentStore::new(root.clone()).unwrap();
        fs::write(root.join("projects.json"), "{ not json").unwrap();
        assert!(store.load_index::<ProjectsIndex>("projects.json").is_err());
        assert!(!root.join("projects.json").exists());
        let quarantined = fs::read_dir(&root)
            .unwrap()
            .filter_map(Result::ok)
            .find(|entry| {
                entry
                    .file_name()
                    .to_string_lossy()
                    .starts_with("projects.corrupt-")
            });
        assert!(quarantined.is_some());
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn model_cache_round_trips() {
        let root = temp_root("models");
        let store = AgentStore::new(root.clone()).unwrap();
        let mut index = ModelCacheIndex {
            version: INDEX_VERSION,
            providers: HashMap::new(),
        };
        index.providers.insert(
            "claude-default".into(),
            ModelCacheEntry {
                version: "0.31.2".into(),
                binary: "claude-agent-acp".into(),
                fetched_at: "2026-01-01T00:00:00.000Z".into(),
                models: vec![AgentModel {
                    provider_id: "claude-default".into(),
                    model_id: "sonnet".into(),
                    name: "Sonnet".into(),
                    provider_name: "Claude".into(),
                    context_window: None,
                    variants: Vec::new(),
                }],
            },
        );
        store.write_index(MODEL_CACHE_FILE, &index).unwrap();
        let loaded: ModelCacheIndex = store.load_index(MODEL_CACHE_FILE).unwrap().unwrap();
        assert_eq!(loaded.providers, index.providers);
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mode = fs::metadata(root.join(MODEL_CACHE_FILE))
                .unwrap()
                .permissions()
                .mode();
            assert_eq!(mode & 0o777, 0o600);
        }
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn keeps_store_under_its_root() {
        let root = temp_root("root");
        let store = AgentStore::new(root.clone()).unwrap();
        assert!(store.root().starts_with(std::env::temp_dir()));
        assert_eq!(store.root(), root.as_path());
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn thread_summaries_track_messages_and_subagents_across_reload() {
        let root = temp_root("summaries");
        let store = AgentStore::new(root.clone()).unwrap();
        let assistant_only = assistant("reply");
        assert!(!store.thread_meta("thread-1").has_user);
        store
            .append_record(
                "thread-1",
                &AgentRecord::Item {
                    item: assistant_only,
                },
            )
            .unwrap();
        assert!(store.thread_meta("thread-1").has_items);
        assert!(!store.thread_meta("thread-1").has_user);
        let mut user = assistant("question");
        user.id = "user-1".into();
        user.kind = "user".into();
        store
            .append_record("thread-1", &AgentRecord::Item { item: user })
            .unwrap();
        let subagent = AgentSubagent {
            id: "child-1".into(),
            thread_id: "thread-1".into(),
            parent_subagent_id: None,
            title: "Explore".into(),
            agent: Some("explore".into()),
            status: "running".into(),
            last_activity: Some("Reading".into()),
            started_at: "2026-01-01T00:00:00.000Z".into(),
            updated_at: "2026-01-01T00:00:01.000Z".into(),
        };
        store
            .append_record(
                "thread-1",
                &AgentRecord::Subagent {
                    subagent: subagent.clone(),
                },
            )
            .unwrap();
        store.flush_summaries();
        let reloaded = AgentStore::new(root.clone()).unwrap();
        let meta = reloaded.thread_meta("thread-1");
        assert!(meta.has_items && meta.has_user);
        assert_eq!(meta.subagents.len(), 1);
        assert_eq!(meta.subagents[0].status, "running");
        fs::remove_dir_all(root).unwrap();
    }
}
