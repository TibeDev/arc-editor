use serde::{Deserialize, Serialize};

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum RunStatus {
    Starting,
    Running,
    Waiting,
    Completed,
    Failed,
    Stopped,
}

impl RunStatus {
    pub fn is_active(self) -> bool {
        matches!(self, Self::Starting | Self::Running | Self::Waiting)
    }
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum UiStatus {
    Idle,
    Working,
    NeedsInput,
    Error,
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Driver {
    #[serde(rename = "opencode")]
    OpenCode,
    #[serde(rename = "codex")]
    Codex,
    #[serde(rename = "claude")]
    Claude,
    #[serde(rename = "cursor")]
    Cursor,
    #[serde(rename = "grok")]
    Grok,
    #[serde(rename = "antigravity")]
    Antigravity,
    #[serde(rename = "muse-code")]
    MuseCode,
    #[serde(rename = "pi")]
    Pi,
    #[serde(rename = "freepi")]
    FreePi,
    #[serde(rename = "freebuff")]
    FreeBuff,
}

impl Driver {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::OpenCode => "opencode",
            Self::Codex => "codex",
            Self::Claude => "claude",
            Self::Cursor => "cursor",
            Self::Grok => "grok",
            Self::Antigravity => "antigravity",
            Self::MuseCode => "muse-code",
            Self::Pi => "pi",
            Self::FreePi => "freepi",
            Self::FreeBuff => "freebuff",
        }
    }

    pub fn is_acp(self) -> bool {
        matches!(
            self,
            Self::Claude
                | Self::Cursor
                | Self::Grok
                | Self::Antigravity
                | Self::MuseCode
                | Self::Pi
        )
    }

    pub fn is_terminal(self) -> bool {
        matches!(self, Self::FreePi | Self::FreeBuff)
    }

    pub fn kind(self) -> &'static str {
        if self.is_terminal() {
            "terminal"
        } else {
            "protocol"
        }
    }
}

impl std::ops::Deref for Driver {
    type Target = str;

    fn deref(&self) -> &str {
        self.as_str()
    }
}

impl std::fmt::Display for Driver {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        formatter.write_str(self.as_str())
    }
}

impl RunStatus {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Starting => "starting",
            Self::Running => "running",
            Self::Waiting => "waiting",
            Self::Completed => "completed",
            Self::Failed => "failed",
            Self::Stopped => "stopped",
        }
    }
}

#[cfg(test)]
mod status_tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn status_enums_keep_wire_strings() {
        for (status, wire) in [
            (RunStatus::Starting, "starting"),
            (RunStatus::Running, "running"),
            (RunStatus::Waiting, "waiting"),
            (RunStatus::Completed, "completed"),
            (RunStatus::Failed, "failed"),
            (RunStatus::Stopped, "stopped"),
        ] {
            assert_eq!(serde_json::to_value(status).unwrap(), json!(wire));
            assert_eq!(status.as_str(), wire);
        }
        for (status, wire) in [
            (UiStatus::Idle, "idle"),
            (UiStatus::Working, "working"),
            (UiStatus::NeedsInput, "needs-input"),
            (UiStatus::Error, "error"),
        ] {
            assert_eq!(serde_json::to_value(status).unwrap(), json!(wire));
        }
        for driver in [
            Driver::OpenCode,
            Driver::Codex,
            Driver::Claude,
            Driver::Cursor,
            Driver::Grok,
            Driver::Antigravity,
            Driver::MuseCode,
            Driver::Pi,
            Driver::FreePi,
            Driver::FreeBuff,
        ] {
            assert_eq!(
                serde_json::to_value(driver).unwrap(),
                json!(driver.as_str())
            );
        }
    }
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct AgentProject {
    pub id: String,
    pub path: String,
    pub name: String,
    pub trusted: bool,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct AgentFolder {
    pub id: String,
    pub project_id: String,
    pub name: String,
    #[serde(default)]
    pub sort_order: f64,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct AgentSidebarEntry {
    pub kind: String,
    pub id: String,
    #[serde(default)]
    pub folder_id: Option<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct AgentProviderInstance {
    pub id: String,
    pub driver: Driver,
    pub label: String,
    #[serde(default)]
    pub kind: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub binary_path: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub config_dir: Option<String>,
    pub created_at: String,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AgentModelRef {
    #[serde(rename = "providerID")]
    pub provider_id: String,
    #[serde(rename = "modelID")]
    pub model_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub variant: Option<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AgentContextUsage {
    pub used: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub size: Option<u64>,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceFocus {
    #[serde(default)]
    pub file_path: Option<String>,
    #[serde(default)]
    pub line: Option<u32>,
    #[serde(default)]
    pub column: Option<u32>,
    #[serde(default)]
    pub selection_start: Option<u32>,
    #[serde(default)]
    pub selection_end: Option<u32>,
    #[serde(default)]
    pub selection_text: Option<String>,
    #[serde(default)]
    pub git_root: Option<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AgentEfficiencyPrefs {
    pub lean_instructions: bool,
    pub context_attachments: bool,
    pub workspace_tool: bool,
    pub token_report: bool,
    pub idle_compaction: bool,
    pub fresh_mode: String,
    pub fresh_threshold: u8,
    pub fresh_cap: u32,
    pub tools: Vec<String>,
    pub output_compressor: String,
    pub output_wrapper: bool,
    pub tool_auto_update: bool,
    pub side_task_model: String,
}

impl Default for AgentEfficiencyPrefs {
    fn default() -> Self {
        Self {
            lean_instructions: true,
            context_attachments: true,
            workspace_tool: true,
            token_report: true,
            idle_compaction: true,
            fresh_mode: "manual".to_string(),
            fresh_threshold: 80,
            fresh_cap: 5,
            tools: Vec::new(),
            output_compressor: String::new(),
            output_wrapper: false,
            tool_auto_update: true,
            side_task_model: String::new(),
        }
    }
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AgentContextAttachment {
    pub kind: String,
    pub label: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub path: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub range: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub text: Option<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct AgentUsageRecord {
    pub id: String,
    pub thread_id: String,
    pub run_id: String,
    pub step_id: String,
    pub timestamp: String,
    pub provider: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub model: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub input_tokens: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub output_tokens: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reasoning_tokens: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cache_read_tokens: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cache_write_tokens: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub total_tokens: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub context_used: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub context_size: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reported_cost_usd: Option<f64>,
    pub cost_source: String,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct AgentUsageSummary {
    pub input_tokens: Option<u64>,
    pub output_tokens: Option<u64>,
    pub reasoning_tokens: Option<u64>,
    pub cache_read_tokens: Option<u64>,
    pub cache_write_tokens: Option<u64>,
    pub total_tokens: Option<u64>,
    pub reported_cost_usd: Option<f64>,
    pub cost_reported: bool,
    pub peak_context_used: Option<u64>,
    pub context_size: Option<u64>,
    pub provider_steps: u32,
    pub compactions: u32,
    pub fresh_sessions: u32,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AgentUsageEvent {
    pub id: String,
    pub thread_id: String,
    pub run_id: String,
    pub timestamp: String,
    pub kind: String,
    pub provider: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reason: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub before_used: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub after_used: Option<u64>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AgentArchiveSegment {
    pub id: String,
    pub reason: String,
    pub native_session_id: Option<String>,
    pub started_at: String,
    pub ended_at: String,
    pub item_count: usize,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct AgentThread {
    pub id: String,
    pub project_id: String,
    pub provider_instance_id: String,
    pub title: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub model: Option<AgentModelRef>,
    pub permission_mode: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub native_session_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub worktree_path: Option<String>,
    #[serde(default)]
    pub handoff_pending: bool,
    pub ui_status: UiStatus,
    pub created_at: String,
    pub updated_at: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub last_visited_at: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub archived_at: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub closed_at: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pinned_at: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub folder_id: Option<String>,
    #[serde(default)]
    pub sort_order: f64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub context_usage: Option<AgentContextUsage>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub fresh_mode_override: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub fresh_threshold_override: Option<u8>,
    #[serde(default)]
    pub fresh_count: u32,
    #[serde(default)]
    pub fresh_session_pending: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub handoff_note: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub archive_segments: Vec<AgentArchiveSegment>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub owner: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub instructions: Option<String>,
}

#[derive(Serialize, Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentThreadSummary {
    pub id: String,
    pub project_id: String,
    pub provider_instance_id: String,
    pub title: String,
    pub model: Option<AgentModelRef>,
    pub ui_status: UiStatus,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub worktree_path: Option<String>,
    pub updated_at: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub last_visited_at: Option<String>,
    pub archived_at: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub closed_at: Option<String>,
    pub pinned_at: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub folder_id: Option<String>,
    #[serde(default)]
    pub sort_order: f64,
    pub has_messages: bool,
    #[serde(default)]
    pub subagents: Vec<AgentSubagentSummary>,
    #[serde(default)]
    pub pending_approvals: Vec<AgentApproval>,
    #[serde(default)]
    pub pending_questions: Vec<AgentQuestion>,
}

impl From<&AgentThread> for AgentThreadSummary {
    fn from(thread: &AgentThread) -> Self {
        Self {
            id: thread.id.clone(),
            project_id: thread.project_id.clone(),
            provider_instance_id: thread.provider_instance_id.clone(),
            title: thread.title.clone(),
            model: thread.model.clone(),
            ui_status: thread.ui_status,
            worktree_path: thread.worktree_path.clone(),
            updated_at: thread.updated_at.clone(),
            last_visited_at: thread.last_visited_at.clone(),
            archived_at: thread.archived_at.clone(),
            closed_at: thread.closed_at.clone(),
            pinned_at: thread.pinned_at.clone(),
            folder_id: thread.folder_id.clone(),
            sort_order: thread.sort_order,
            has_messages: false,
            subagents: Vec::new(),
            pending_approvals: Vec::new(),
            pending_questions: Vec::new(),
        }
    }
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct AgentSubagent {
    pub id: String,
    pub thread_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub parent_subagent_id: Option<String>,
    #[serde(default)]
    pub title: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub agent: Option<String>,
    #[serde(default)]
    pub status: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub last_activity: Option<String>,
    pub started_at: String,
    pub updated_at: String,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct AgentSubagentSummary {
    pub id: String,
    pub thread_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub parent_subagent_id: Option<String>,
    pub title: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub agent: Option<String>,
    pub status: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub last_activity: Option<String>,
    pub updated_at: String,
}

impl From<&AgentSubagent> for AgentSubagentSummary {
    fn from(subagent: &AgentSubagent) -> Self {
        Self {
            id: subagent.id.clone(),
            thread_id: subagent.thread_id.clone(),
            parent_subagent_id: subagent.parent_subagent_id.clone(),
            title: subagent.title.clone(),
            agent: subagent.agent.clone(),
            status: subagent.status.clone(),
            last_activity: subagent.last_activity.clone(),
            updated_at: subagent.updated_at.clone(),
        }
    }
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct AgentRun {
    pub id: String,
    pub thread_id: String,
    pub status: RunStatus,
    pub started_at: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ended_at: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub hidden: bool,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AgentAttachment {
    pub name: String,
    pub mime: String,
    pub data_url: String,
}

impl AgentAttachment {
    pub fn base64_payload(&self) -> &str {
        self.data_url
            .split_once(";base64,")
            .map(|(_, payload)| payload)
            .unwrap_or("")
    }
}

pub const MAX_ATTACHMENTS: usize = 8;
pub const MAX_ATTACHMENT_BYTES: usize = 10 * 1024 * 1024;

pub fn normalize_attachments(
    attachments: Vec<AgentAttachment>,
) -> Result<Vec<AgentAttachment>, String> {
    if attachments.len() > MAX_ATTACHMENTS {
        return Err(format!("Attach at most {MAX_ATTACHMENTS} images."));
    }
    attachments.into_iter().map(normalize_attachment).collect()
}

fn normalize_attachment(mut attachment: AgentAttachment) -> Result<AgentAttachment, String> {
    use base64::Engine as _;

    let mime = attachment.mime.trim().to_ascii_lowercase();
    let Some((kind, subtype)) = mime.split_once('/') else {
        return Err("Only images can be attached.".to_string());
    };
    if kind != "image"
        || subtype.is_empty()
        || subtype
            .chars()
            .any(|ch| !ch.is_ascii_alphanumeric() && !matches!(ch, '.' | '+' | '-'))
    {
        return Err("Only images can be attached.".to_string());
    }
    let data_url = attachment.data_url.trim();
    let Some(rest) = data_url.strip_prefix("data:") else {
        return Err("Attachment must be a data URL.".to_string());
    };
    let Some((url_mime, payload)) = rest.split_once(";base64,") else {
        return Err("Attachment must be a base64 data URL.".to_string());
    };
    if !url_mime.eq_ignore_ascii_case(&mime) {
        return Err("Attachment MIME type does not match its data URL.".to_string());
    }
    if payload.is_empty() {
        return Err("Attachment is empty.".to_string());
    }
    if payload.len() > MAX_ATTACHMENT_BYTES.div_ceil(3) * 4 {
        return Err("Each image must be 10 MB or smaller.".to_string());
    }
    let decoded = base64::engine::general_purpose::STANDARD
        .decode(payload)
        .map_err(|_| "Attachment data is not valid base64.".to_string())?;
    if decoded.is_empty() {
        return Err("Attachment is empty.".to_string());
    }
    if decoded.len() > MAX_ATTACHMENT_BYTES {
        return Err("Each image must be 10 MB or smaller.".to_string());
    }
    if base64::engine::general_purpose::STANDARD.encode(&decoded) != payload {
        return Err("Attachment data is not valid base64.".to_string());
    }
    attachment.name = match attachment.name.trim() {
        "" => "Image".to_string(),
        name => name.to_string(),
    };
    attachment.mime = mime;
    attachment.data_url = format!("data:{};base64,{}", attachment.mime, payload);
    Ok(attachment)
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct AgentItem {
    pub id: String,
    pub run_id: String,
    pub kind: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub text: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reasoning: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub input: Option<serde_json::Value>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub output: Option<serde_json::Value>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub status: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub message: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub subagent_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub attachments: Option<Vec<AgentAttachment>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub context: Option<Vec<AgentContextAttachment>>,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub hidden: bool,
    pub created_at: String,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct AgentApproval {
    pub id: String,
    pub thread_id: String,
    pub run_id: String,
    pub provider_request_id: String,
    pub title: String,
    pub detail: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub action: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub resources: Option<Vec<String>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub decision: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub subagent_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub provider_session_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub source_title: Option<String>,
    pub created_at: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub resolved_at: Option<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct AgentQuestionOption {
    pub label: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub value: Option<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct AgentQuestionPrompt {
    pub id: String,
    pub header: String,
    pub question: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub options: Option<Vec<AgentQuestionOption>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub multiple: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub kind: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub required: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub allow_custom: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub secret: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub default_value: Option<serde_json::Value>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub min: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub max: Option<f64>,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct AgentQuestion {
    pub id: String,
    pub thread_id: String,
    pub run_id: String,
    pub provider_request_id: String,
    pub questions: Vec<AgentQuestionPrompt>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub answers: Option<serde_json::Value>,
    pub status: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub source_subagent_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub source_title: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub driver: Option<String>,
    pub created_at: String,
}

#[derive(Serialize, Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentThreadDetail {
    pub thread: AgentThread,
    pub runs: Vec<AgentRun>,
    pub items: Vec<AgentItem>,
    pub approvals: Vec<AgentApproval>,
    pub questions: Vec<AgentQuestion>,
    #[serde(default)]
    pub subagents: Vec<AgentSubagent>,
    #[serde(default)]
    pub usage: Vec<AgentUsageRecord>,
    #[serde(default)]
    pub usage_summary: AgentUsageSummary,
    #[serde(default)]
    pub usage_events: Vec<AgentUsageEvent>,
}

#[derive(Serialize, Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentSubagentDetail {
    pub subagent: AgentSubagent,
    pub items: Vec<AgentItem>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AgentModel {
    #[serde(rename = "providerID")]
    pub provider_id: String,
    #[serde(rename = "modelID")]
    pub model_id: String,
    pub name: String,
    pub provider_name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub context_window: Option<u64>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub variants: Vec<String>,
}

#[derive(Serialize, Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentOption {
    pub id: String,
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
}

#[derive(Serialize, Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProviderCommand {
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
}

#[derive(Serialize, Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProviderSkill {
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
}

#[derive(Serialize, Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProviderStatus {
    pub instance_id: String,
    pub driver: String,
    pub running: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub version: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub binary_path: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
    pub active_runs: usize,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub started_at: Option<String>,
}

#[cfg(test)]
mod attachment_tests {
    use super::*;
    use base64::Engine as _;
    use serde_json::json;

    fn image(mime: &str, payload: &str) -> AgentAttachment {
        AgentAttachment {
            name: " photo.png ".to_string(),
            mime: mime.to_string(),
            data_url: format!("data:{mime};base64,{payload}"),
        }
    }

    #[test]
    fn normalizes_valid_attachment() {
        let normalized = normalize_attachments(vec![AgentAttachment {
            name: "  ".to_string(),
            mime: " IMAGE/PNG ".to_string(),
            data_url: "data:image/png;base64,QUJD".to_string(),
        }])
        .unwrap();
        assert_eq!(
            normalized,
            vec![AgentAttachment {
                name: "Image".to_string(),
                mime: "image/png".to_string(),
                data_url: "data:image/png;base64,QUJD".to_string(),
            }]
        );
        assert_eq!(normalized[0].base64_payload(), "QUJD");
        let single = normalize_attachments(vec![image("image/jpeg", "QUJD")]).unwrap();
        assert_eq!(single[0].name, "photo.png");
    }

    #[test]
    fn rejects_invalid_attachments() {
        assert!(
            normalize_attachments(vec![image("image/png", "QUJD"); MAX_ATTACHMENTS + 1]).is_err()
        );
        for attachment in [
            image("application/pdf", "QUJD"),
            image("image/", "QUJD"),
            image("image/png", ""),
            image("image/png", "not base64!"),
            image("image/png", "QUE"),
            AgentAttachment {
                name: "x".to_string(),
                mime: "image/png".to_string(),
                data_url: "data:image/jpeg;base64,QUJD".to_string(),
            },
            AgentAttachment {
                name: "x".to_string(),
                mime: "image/png".to_string(),
                data_url: "https://example.com/x.png".to_string(),
            },
        ] {
            assert!(normalize_attachments(vec![attachment]).is_err());
        }
    }

    #[test]
    fn rejects_oversized_attachment() {
        let payload = "A".repeat(MAX_ATTACHMENT_BYTES.div_ceil(3) * 4 + 4);
        assert!(normalize_attachments(vec![image("image/png", &payload)]).is_err());
        let payload =
            base64::engine::general_purpose::STANDARD.encode(vec![0u8; MAX_ATTACHMENT_BYTES + 1]);
        assert!(normalize_attachments(vec![image("image/png", &payload)]).is_err());
    }

    #[test]
    fn attachment_wire_shape_is_camel_case() {
        let value = serde_json::to_value(AgentAttachment {
            name: "a.png".to_string(),
            mime: "image/png".to_string(),
            data_url: "data:image/png;base64,QUJD".to_string(),
        })
        .unwrap();
        assert_eq!(
            value,
            json!({
                "name": "a.png",
                "mime": "image/png",
                "dataUrl": "data:image/png;base64,QUJD"
            })
        );
        assert!(serde_json::from_value::<AgentAttachment>(value).is_ok());
    }
}
