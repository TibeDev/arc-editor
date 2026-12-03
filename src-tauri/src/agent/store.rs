use std::collections::{HashMap, HashSet};
use std::fs::{self, OpenOptions};
use std::io::{BufRead, BufReader, Write};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard};
use std::time::{Duration, Instant};

use serde::{de::DeserializeOwned, Deserialize, Serialize};

use super::ids::now_millis;
use super::types::{
    AgentApproval, AgentItem, AgentModel, AgentProject, AgentProviderInstance, AgentQuestion,
    AgentRun, AgentSubagent, AgentThread,
};

pub const INDEX_VERSION: u32 = 1;

#[derive(Serialize, Deserialize)]
pub struct ProjectsIndex {
    pub version: u32,
    pub projects: Vec<AgentProject>,
}

#[derive(Serialize, Deserialize)]
pub struct ProvidersIndex {
    pub version: u32,
    pub providers: Vec<AgentProviderInstance>,
}

#[derive(Serialize, Deserialize)]
pub struct ThreadsIndex {
    pub version: u32,
    pub threads: Vec<AgentThread>,
}

pub const MODEL_CACHE_FILE: &str = "models.json";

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
        Ok(Self {
            root,
            threads_dir,
            streaming: Mutex::new(HashMap::new()),
        })
    }

    fn streaming(&self) -> MutexGuard<'_, HashMap<StreamKey, StreamingItem>> {
        self.streaming
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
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

    pub fn stream_tick(&self) -> Vec<AgentItem> {
        self.stream_tick_at(Instant::now())
    }

    fn stream_tick_at(&self, now: Instant) -> Vec<AgentItem> {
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
                    emits.push(entry.item.clone());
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
    }

    #[allow(dead_code)]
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
        let temp = self.root.join(format!(".{name}.tmp-{}", now_millis()));
        {
            let mut options = OpenOptions::new();
            options.write(true).create(true).truncate(true);
            #[cfg(unix)]
            {
                use std::os::unix::fs::OpenOptionsExt;
                options.mode(0o600);
            }
            let mut file = options
                .open(&temp)
                .map_err(|error| format!("Could not write {name}: {error}"))?;
            file.write_all(&serialized)
                .and_then(|_| file.sync_all())
                .map_err(|error| format!("Could not write {name}: {error}"))?;
        }
        fs::rename(&temp, &target).map_err(|error| format!("Could not replace {name}: {error}"))?;
        Ok(())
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
        Ok(())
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

    #[allow(dead_code)]
    pub fn thread_has_user_item(&self, thread_id: &str) -> bool {
        self.read_records(thread_id)
            .map(|records| {
                records.iter().any(
                    |record| matches!(record, AgentRecord::Item { item } if item.kind == "user"),
                )
            })
            .unwrap_or(false)
    }

    pub fn compact_thread(&self, thread_id: &str, records: &[AgentRecord]) -> Result<bool, String> {
        let Some(compacted) = compact_records(records) else {
            return Ok(false);
        };
        let target = self.thread_path(thread_id)?;
        let temp = self
            .threads_dir
            .join(format!(".{thread_id}.jsonl.tmp-{}", now_millis()));
        let result = (|| {
            let mut options = OpenOptions::new();
            options.write(true).create_new(true);
            #[cfg(unix)]
            {
                use std::os::unix::fs::OpenOptionsExt;
                options.mode(0o600);
            }
            let mut file = options
                .open(&temp)
                .map_err(|error| format!("Could not compact transcript: {error}"))?;
            for record in &compacted {
                let line = serde_json::to_string(record)
                    .map_err(|error| format!("Could not serialize transcript record: {error}"))?;
                file.write_all(line.as_bytes())
                    .and_then(|_| file.write_all(b"\n"))
                    .map_err(|error| format!("Could not compact transcript: {error}"))?;
            }
            file.sync_all()
                .map_err(|error| format!("Could not compact transcript: {error}"))?;
            drop(file);
            fs::rename(&temp, &target)
                .map_err(|error| format!("Could not replace transcript: {error}"))
        })();
        if result.is_err() {
            let _ = fs::remove_file(&temp);
        }
        result.map(|_| true)
    }

    pub fn delete_thread_file(&self, thread_id: &str) -> Result<(), String> {
        self.streaming()
            .retain(|(entry_thread, _), _| entry_thread != thread_id);
        let path = self.thread_path(thread_id)?;
        if path.exists() {
            fs::remove_file(&path)
                .map_err(|error| format!("Could not delete transcript: {error}"))?;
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
    fn appends_and_reads_transcript_records() {
        let root = temp_root("jsonl");
        let store = AgentStore::new(root.clone()).unwrap();
        let run = AgentRun {
            id: "run-1".into(),
            thread_id: "thread-1".into(),
            status: "running".into(),
            started_at: "2026-01-01T00:00:00.000Z".into(),
            ended_at: None,
            error: None,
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
        assert_eq!(pending[0].text.as_deref(), Some(text.as_str()));
        let run = AgentRun {
            id: "run-1".into(),
            thread_id: "thread-1".into(),
            status: "completed".into(),
            started_at: "2026-01-01T00:00:00.000Z".into(),
            ended_at: Some("2026-01-01T00:00:01.000Z".into()),
            error: None,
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
            status: "running".into(),
            started_at: "2026-01-01T00:00:00.000Z".into(),
            ended_at: None,
            error: None,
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
    fn detects_user_items_in_transcripts() {
        let root = temp_root("has-user");
        let store = AgentStore::new(root.clone()).unwrap();
        let item = AgentItem {
            id: "item-1".into(),
            run_id: "run-1".into(),
            kind: "user".into(),
            text: Some("hello".into()),
            reasoning: None,
            name: None,
            input: None,
            output: None,
            status: None,
            message: None,
            subagent_id: None,
            created_at: "2026-01-01T00:00:00.000Z".into(),
        };
        store
            .append_record("thread-1", &AgentRecord::Item { item })
            .unwrap();
        assert!(store.thread_has_user_item("thread-1"));
        assert!(!store.thread_has_user_item("thread-2"));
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
}
