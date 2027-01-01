use super::*;

pub(super) struct RecordingSink {
    events: Mutex<Vec<(String, Value)>>,
}

impl RecordingSink {
    pub(super) fn new() -> Self {
        Self {
            events: Mutex::new(Vec::new()),
        }
    }

    pub(super) fn names(&self) -> Vec<String> {
        self.events
            .lock_or_recover()
            .iter()
            .map(|(name, _)| name.clone())
            .collect()
    }

    pub(super) fn payloads(&self, event: &str) -> Vec<Value> {
        self.events
            .lock_or_recover()
            .iter()
            .filter(|(name, _)| name == event)
            .map(|(_, payload)| payload.clone())
            .collect()
    }
}

impl events::EventSink for RecordingSink {
    fn emit(&self, event: &str, payload: Value) {
        self.events
            .lock_or_recover()
            .push((event.to_string(), payload));
    }
}

pub(super) fn terminal_test_state(label: &str) -> (AgentState, std::path::PathBuf) {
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
        ui_status: UiStatus::Idle,
        created_at: "now".into(),
        updated_at: "now".into(),
        last_visited_at: None,
        archived_at: None,
        closed_at: None,
        pinned_at: None,
        folder_id: None,
        sort_order: 0.0,
        context_usage: None,
        owner: None,
        instructions: None,
        fresh_mode_override: None,
        fresh_threshold_override: None,
        fresh_count: 0,
        fresh_session_pending: false,
        handoff_note: None,
        archive_segments: Vec::new(),
    };
    let state = AgentState::new(store, vec![project], providers, vec![thread], Vec::new());
    (state, root)
}

pub(super) fn provider(state: &AgentState, id: &str) -> AgentProviderInstance {
    state
        .providers
        .iter()
        .find(|provider| provider.id == id)
        .cloned()
        .unwrap()
}
