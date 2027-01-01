use std::collections::HashMap;

use super::store::AgentRecord;
use super::types::{AgentApproval, AgentRun, AgentThread, RunStatus, UiStatus};

pub fn repair_thread(
    thread: &mut AgentThread,
    runs: &mut HashMap<String, AgentRun>,
    approvals: &mut HashMap<String, AgentApproval>,
    now: &str,
) -> Vec<AgentRecord> {
    let mut records = Vec::new();
    let mut interrupted = false;
    let mut last_failed = false;
    let mut last_started = String::new();
    for run in runs.values().filter(|run| run.thread_id == thread.id) {
        if run.started_at >= last_started {
            last_started = run.started_at.clone();
            last_failed = run.status == RunStatus::Failed;
        }
    }
    let run_ids: Vec<String> = runs
        .values()
        .filter(|run| run.thread_id == thread.id && run.status.is_active())
        .map(|run| run.id.clone())
        .collect();
    for run_id in run_ids {
        if let Some(run) = runs.get_mut(&run_id) {
            run.status = RunStatus::Stopped;
            run.ended_at = Some(now.to_string());
            run.error = Some("Arc restarted while the agent was running.".to_string());
            interrupted = true;
            records.push(AgentRecord::Run { run: run.clone() });
        }
    }
    if matches!(thread.ui_status, UiStatus::Working | UiStatus::NeedsInput) {
        thread.ui_status = if interrupted || last_failed {
            UiStatus::Error
        } else {
            UiStatus::Idle
        };
        thread.updated_at = now.to_string();
    }
    let pending: Vec<String> = approvals
        .values()
        .filter(|approval| approval.thread_id == thread.id && approval.decision.is_none())
        .map(|approval| approval.id.clone())
        .collect();
    for approval_id in pending {
        if let Some(approval) = approvals.get_mut(&approval_id) {
            approval.decision = Some("expired".to_string());
            approval.resolved_at = Some(now.to_string());
            records.push(AgentRecord::ApprovalResolved {
                approval_id,
                decision: "expired".to_string(),
            });
        }
    }
    records
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::agent::types::{AgentApproval, RunStatus, UiStatus};

    fn thread() -> AgentThread {
        AgentThread {
            id: "thread-1".into(),
            project_id: "project-1".into(),
            provider_instance_id: "opencode-default".into(),
            title: "Chat".into(),
            model: None,
            permission_mode: "supervised".into(),
            native_session_id: Some("session-1".into()),
            worktree_path: None,
            handoff_pending: false,
            ui_status: UiStatus::Working,
            created_at: "2026-01-01T00:00:00.000Z".into(),
            updated_at: "2026-01-01T00:00:00.000Z".into(),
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
        }
    }

    fn run(status: RunStatus) -> AgentRun {
        AgentRun {
            id: "run-1".into(),
            thread_id: "thread-1".into(),
            status,
            started_at: "2026-01-01T00:00:00.000Z".into(),
            ended_at: None,
            error: None,
            hidden: false,
        }
    }

    #[test]
    fn repairs_interrupted_runs_and_pending_approvals() {
        let mut thread = thread();
        let mut runs = HashMap::from([("run-1".into(), run(RunStatus::Running))]);
        let mut approvals = HashMap::from([(
            "approval-1".into(),
            AgentApproval {
                id: "approval-1".into(),
                thread_id: "thread-1".into(),
                run_id: "run-1".into(),
                provider_request_id: "req".into(),
                title: "Approve".into(),
                detail: "detail".into(),
                action: Some("bash".into()),
                resources: None,
                decision: None,
                subagent_id: None,
                provider_session_id: None,
                source_title: None,
                created_at: "2026-01-01T00:00:00.000Z".into(),
                resolved_at: None,
            },
        )]);
        let records = repair_thread(
            &mut thread,
            &mut runs,
            &mut approvals,
            "2026-01-02T00:00:00.000Z",
        );
        assert_eq!(runs["run-1"].status, RunStatus::Stopped);
        assert_eq!(thread.ui_status, UiStatus::Error);
        assert_eq!(approvals["approval-1"].decision.as_deref(), Some("expired"));
        assert!(records
            .iter()
            .any(|record| matches!(record, AgentRecord::Run { .. })));
        assert!(records
            .iter()
            .any(|record| matches!(record, AgentRecord::ApprovalResolved { .. })));
    }
}
