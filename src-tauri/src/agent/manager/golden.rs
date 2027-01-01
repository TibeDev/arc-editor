use std::path::PathBuf;

use serde_json::json;

use super::test_support::{terminal_test_state, RecordingSink};
use super::*;
use crate::agent::acp::AcpClient;
use crate::agent::codex::CodexClient;

const OPENCODE_V1: &str = include_str!("../../../fixtures/agent/opencode-v1.jsonl");
const OPENCODE_V2: &str = include_str!("../../../fixtures/agent/opencode-v2.jsonl");
const CODEX: &str = include_str!("../../../fixtures/agent/codex.jsonl");
const ACP: &str = include_str!("../../../fixtures/agent/acp.jsonl");
const BUILTIN_OPENCODE: &str = include_str!("../../../fixtures/agent/builtin-tools-opencode.jsonl");
const BUILTIN_CODEX: &str = include_str!("../../../fixtures/agent/builtin-tools-codex.jsonl");
const BUILTIN_ACP: &str = include_str!("../../../fixtures/agent/builtin-tools-acp.jsonl");

fn frames(raw: &str) -> Vec<Value> {
    raw.lines()
        .filter(|line| !line.trim().is_empty())
        .map(|line| serde_json::from_str(line).unwrap())
        .collect()
}

fn seeded(label: &str) -> (Arc<Mutex<AgentState>>, PathBuf, RecordingSink) {
    let (mut state, root) = terminal_test_state(label);
    state.threads[0].native_session_id = Some("sess-1".into());
    state.threads[0].ui_status = UiStatus::Working;
    state.runs.insert(
        "run-1".into(),
        AgentRun {
            id: "run-1".into(),
            thread_id: "thread-1".into(),
            status: RunStatus::Running,
            started_at: "now".into(),
            ended_at: None,
            error: None,
            hidden: false,
        },
    );
    (Arc::new(Mutex::new(state)), root, RecordingSink::new())
}

fn item_view(item: &AgentItem) -> Value {
    json!({
        "id": item.id,
        "kind": item.kind,
        "text": item.text,
        "reasoning": item.reasoning,
        "name": item.name,
        "input": item.input,
        "output": item.output,
        "status": item.status,
        "message": item.message,
        "subagentId": item.subagent_id,
    })
}

fn snapshot(state: &AgentState, sink: &RecordingSink) -> Value {
    let mut runs: Vec<&AgentRun> = state.runs.values().collect();
    runs.sort_by(|left, right| left.id.cmp(&right.id));
    let mut approvals: Vec<&AgentApproval> = state.approvals.values().collect();
    approvals.sort_by(|left, right| left.provider_request_id.cmp(&right.provider_request_id));
    let mut questions: Vec<&AgentQuestion> = state.questions.values().collect();
    questions.sort_by(|left, right| left.provider_request_id.cmp(&right.provider_request_id));
    let mut subagents: Vec<&AgentSubagent> = state.subagents.values().collect();
    subagents.sort_by(|left, right| left.id.cmp(&right.id));
    let items = state
        .items
        .get("thread-1")
        .map(|items| items.iter().map(item_view).collect::<Vec<_>>())
        .unwrap_or_default();
    json!({
        "events": sink.names(),
        "ui": state.threads[0].ui_status,
        "usage": state.threads[0].context_usage,
        "runs": runs
            .into_iter()
            .map(|run| json!({
                "id": run.id,
                "status": run.status,
                "ended": run.ended_at.is_some(),
                "error": run.error,
            }))
            .collect::<Vec<_>>(),
        "items": items,
        "approvals": approvals
            .into_iter()
            .map(|approval| json!({
                "threadId": approval.thread_id,
                "runId": approval.run_id,
                "providerRequestId": approval.provider_request_id,
                "title": approval.title,
                "detail": approval.detail,
                "action": approval.action,
                "resources": approval.resources,
                "decision": approval.decision,
                "subagentId": approval.subagent_id,
                "providerSessionId": approval.provider_session_id,
                "sourceTitle": approval.source_title,
            }))
            .collect::<Vec<_>>(),
        "questions": questions
            .into_iter()
            .map(|question| json!({
                "threadId": question.thread_id,
                "runId": question.run_id,
                "providerRequestId": question.provider_request_id,
                "questions": question.questions,
                "status": question.status,
                "driver": question.driver,
                "sourceSubagentId": question.source_subagent_id,
                "sourceTitle": question.source_title,
            }))
            .collect::<Vec<_>>(),
        "subagents": subagents
            .into_iter()
            .map(|subagent| json!({
                "id": subagent.id,
                "threadId": subagent.thread_id,
                "parentSubagentId": subagent.parent_subagent_id,
                "title": subagent.title,
                "agent": subagent.agent,
                "status": subagent.status,
                "lastActivity": subagent.last_activity,
            }))
            .collect::<Vec<_>>(),
    })
}

fn assert_opencode_v1(snapshot: &Value) {
    assert_eq!(
        snapshot["events"],
        json!([
            "agent://item-updated",
            "agent://item-updated",
            "agent://item-updated",
            "agent://approval-requested",
            "agent://question-requested",
            "agent://run-updated",
            "agent://thread-updated",
        ])
    );
    assert_eq!(snapshot["ui"], "error");
    assert_eq!(
        snapshot["items"],
        json!([
            {
                "id": "part-1",
                "kind": "assistant",
                "text": "Hello",
                "reasoning": null,
                "name": null,
                "input": null,
                "output": null,
                "status": null,
                "message": null,
                "subagentId": null,
            },
            {
                "id": "call-1",
                "kind": "tool",
                "text": null,
                "reasoning": null,
                "name": "shell",
                "input": { "command": "ls" },
                "output": "ok",
                "status": "success",
                "message": null,
                "subagentId": null,
            },
        ])
    );
    assert_eq!(
        snapshot["runs"],
        json!([
            { "id": "run-1", "status": "failed", "ended": true, "error": "Provider failed." }
        ])
    );
    assert_eq!(snapshot["approvals"][0]["providerRequestId"], "per-1");
    assert_eq!(snapshot["approvals"][0]["action"], "shell");
    assert_eq!(snapshot["approvals"][0]["resources"], json!(["*"]));
    assert_eq!(snapshot["questions"][0]["providerRequestId"], "que-1");
    assert_eq!(snapshot["questions"][0]["driver"], "opencode");
    assert_eq!(snapshot["questions"][0]["questions"][0]["id"], "q1");
}

fn assert_opencode_v2(snapshot: &Value) {
    assert_eq!(
        snapshot["events"],
        json!([
            "agent://item-updated",
            "agent://item-updated",
            "agent://item-updated",
            "agent://item-updated",
            "agent://approval-requested",
            "agent://question-requested",
            "agent://run-updated",
            "agent://thread-updated",
        ])
    );
    assert_eq!(snapshot["ui"], "error");
    assert_eq!(snapshot["items"][0]["id"], "text:msg-1:0");
    assert_eq!(snapshot["items"][0]["text"], "Hello");
    assert_eq!(snapshot["items"][1]["id"], "call-1");
    assert_eq!(snapshot["items"][1]["name"], "shell");
    assert_eq!(snapshot["items"][1]["status"], "success");
    assert_eq!(snapshot["items"].as_array().unwrap().len(), 2);
    assert_eq!(snapshot["approvals"][0]["providerRequestId"], "per-1");
    assert_eq!(snapshot["approvals"][0]["action"], "shell");
    assert_eq!(snapshot["questions"][0]["providerRequestId"], "frm-1");
    assert_eq!(snapshot["questions"][0]["questions"][0]["id"], "choice");
    assert_eq!(snapshot["runs"][0]["status"], "failed");
    assert_eq!(snapshot["runs"][0]["error"], "Provider failed.");
}

fn assert_codex(snapshot: &Value) {
    assert_eq!(
        snapshot["events"],
        json!([
            "agent://approval-requested",
            "agent://run-updated",
            "agent://item-updated",
            "agent://item-updated",
            "agent://item-updated",
            "agent://subagent-updated",
            "agent://subagent-updated",
            "agent://item-updated",
            "agent://subagent-updated",
            "agent://question-requested",
            "agent://thread-updated",
            "agent://thread-usage",
            "agent://run-updated",
            "agent://thread-updated",
        ])
    );
    assert_eq!(snapshot["ui"], "idle");
    assert_eq!(snapshot["usage"], json!({ "used": 42, "size": 1000 }));
    assert_eq!(
        snapshot["items"],
        json!([
            {
                "id": "msg-1",
                "kind": "assistant",
                "text": "Hello",
                "reasoning": null,
                "name": null,
                "input": null,
                "output": null,
                "status": null,
                "message": null,
                "subagentId": null,
            },
            {
                "id": "tool-1",
                "kind": "tool",
                "text": null,
                "reasoning": null,
                "name": "command",
                "input": { "command": "ls", "cwd": "/tmp" },
                "output": "ok",
                "status": "success",
                "message": null,
                "subagentId": null,
            },
            {
                "id": "child-1:cmsg-1",
                "kind": "assistant",
                "text": "Helping",
                "reasoning": null,
                "name": null,
                "input": null,
                "output": null,
                "status": null,
                "message": null,
                "subagentId": "child-1",
            },
        ])
    );
    assert_eq!(snapshot["approvals"][0]["providerRequestId"], "1");
    assert_eq!(snapshot["approvals"][0]["action"], "command");
    assert_eq!(
        snapshot["approvals"][0]["resources"],
        json!(["rm -rf build"])
    );
    assert_eq!(snapshot["questions"][0]["providerRequestId"], "2");
    assert_eq!(snapshot["questions"][0]["driver"], "codex");
    assert_eq!(snapshot["questions"][0]["questions"][0]["id"], "q1");
    assert_eq!(snapshot["subagents"][0]["id"], "child-1");
    assert_eq!(snapshot["subagents"][0]["status"], "completed");
    assert_eq!(snapshot["runs"][0]["status"], "completed");
}

fn assert_acp(snapshot: &Value) {
    assert_eq!(
        snapshot["events"],
        json!([
            "agent://item-updated",
            "agent://item-updated",
            "agent://item-updated",
            "agent://thread-updated",
            "agent://thread-usage",
            "agent://subagent-updated",
            "agent://item-updated",
            "agent://subagent-updated",
            "agent://thread-updated",
            "agent://approval-requested",
            "agent://question-requested",
        ])
    );
    assert_eq!(snapshot["ui"], "needs-input");
    assert_eq!(snapshot["usage"], json!({ "used": 42, "size": 1000 }));
    assert_eq!(snapshot["items"][0]["id"], "acp-msg-1");
    assert_eq!(snapshot["items"][0]["text"], "Hello");
    assert_eq!(snapshot["items"][1]["id"], "tool-1");
    assert_eq!(snapshot["items"][1]["name"], "Run tests");
    assert_eq!(snapshot["items"][1]["status"], "success");
    assert_eq!(snapshot["items"][1]["output"], "ok");
    assert_eq!(snapshot["items"][2]["id"], "child-1:acp-cmsg-1");
    assert_eq!(snapshot["items"][2]["text"], "Helping");
    assert_eq!(snapshot["items"][2]["subagentId"], "child-1");
    assert_eq!(snapshot["items"].as_array().unwrap().len(), 3);
    assert_eq!(
        snapshot["approvals"][0]["providerRequestId"],
        json!("\"req-1\"")
    );
    assert_eq!(snapshot["approvals"][0]["title"], "Run tests");
    assert_eq!(snapshot["approvals"][0]["resources"], json!(["/tmp"]));
    assert_eq!(
        snapshot["questions"][0]["providerRequestId"],
        json!("\"req-2\"")
    );
    assert_eq!(snapshot["questions"][0]["driver"], "grok");
    assert_eq!(snapshot["subagents"][0]["id"], "child-1");
    assert_eq!(snapshot["subagents"][0]["status"], "running");
    assert_eq!(snapshot["runs"][0]["status"], "running");
}

#[test]
fn opencode_v1_transcript() {
    let (inner, root, sink) = seeded("golden-opencode-v1");
    for event in frames(OPENCODE_V1) {
        apply_event(&sink, &inner, &event);
    }
    let state = inner.lock_or_recover();
    assert_opencode_v1(&snapshot(&state, &sink));
    let _ = std::fs::remove_dir_all(root);
}

#[test]
fn opencode_v2_transcript() {
    let (inner, root, sink) = seeded("golden-opencode-v2");
    let mut adapter = ProviderAdapter::default();
    for frame in frames(OPENCODE_V2) {
        if let Some(event) = adapter.v2(&frame) {
            reduce(&sink, &inner, event);
        }
    }
    let state = inner.lock_or_recover();
    assert_opencode_v2(&snapshot(&state, &sink));
    let _ = std::fs::remove_dir_all(root);
}

#[test]
fn codex_transcript() {
    let (inner, root, sink) = seeded("golden-codex");
    let (client, _) = CodexClient::test_client();
    for frame in frames(CODEX) {
        if frame.get("id").is_some() {
            handle_codex_request(&sink, &inner, &client, &frame);
        } else {
            handle_codex_notification(&sink, &inner, &frame);
        }
    }
    let state = inner.lock_or_recover();
    assert_codex(&snapshot(&state, &sink));
    let _ = std::fs::remove_dir_all(root);
}

#[test]
fn acp_transcript() {
    let (inner, root, sink) = seeded("golden-acp");
    {
        let mut state = inner.lock_or_recover();
        state.threads[0].provider_instance_id = "grok-default".into();
        state
            .acp_sessions
            .insert("thread-1".into(), "sess-1".into());
    }
    let (client, _) = AcpClient::test_client();
    for frame in frames(ACP) {
        if frame.get("id").is_some() {
            handle_acp_request(&sink, &inner, &client, &frame);
        } else {
            handle_acp_notification(&sink, &inner, &frame);
        }
    }
    let state = inner.lock_or_recover();
    assert_acp(&snapshot(&state, &sink));
    let _ = std::fs::remove_dir_all(root);
}

#[test]
fn opencode_hides_builtin_html_tools() {
    let (inner, root, sink) = seeded("golden-builtin-opencode");
    let mut adapter = ProviderAdapter::default();
    for frame in frames(BUILTIN_OPENCODE) {
        if let Some(event) = adapter.v2(&frame) {
            reduce(&sink, &inner, event);
        }
    }
    let state = inner.lock_or_recover();
    let items = state.items.get("thread-1").cloned().unwrap_or_default();
    assert!(items.iter().all(|item| item.kind != "tool"));
    assert!(items
        .iter()
        .any(|item| item.text.as_deref() == Some("Done")));
    let _ = std::fs::remove_dir_all(root);
}

#[test]
fn codex_hides_builtin_html_tools() {
    let (inner, root, sink) = seeded("golden-builtin-codex");
    for frame in frames(BUILTIN_CODEX) {
        handle_codex_notification(&sink, &inner, &frame);
    }
    let state = inner.lock_or_recover();
    let items = state.items.get("thread-1").cloned().unwrap_or_default();
    assert!(items.iter().all(|item| item.kind != "tool"));
    assert!(items
        .iter()
        .any(|item| item.text.as_deref() == Some("Done")));
    let _ = std::fs::remove_dir_all(root);
}

#[test]
fn acp_hides_builtin_html_tools() {
    let (inner, root, sink) = seeded("golden-builtin-acp");
    {
        let mut state = inner.lock_or_recover();
        state.threads[0].provider_instance_id = "grok-default".into();
        state
            .acp_sessions
            .insert("thread-1".into(), "sess-1".into());
    }
    for frame in frames(BUILTIN_ACP) {
        handle_acp_notification(&sink, &inner, &frame);
    }
    let state = inner.lock_or_recover();
    let items = state.items.get("thread-1").cloned().unwrap_or_default();
    assert!(items.iter().all(|item| item.kind != "tool"));
    assert!(items
        .iter()
        .any(|item| item.text.as_deref() == Some("Done")));
    let _ = std::fs::remove_dir_all(root);
}

#[test]
fn opencode_v1_reasoning_delta_stays_out_of_text() {
    let (inner, root, sink) = seeded("golden-opencode-v1-reasoning");
    let part = |text: &str| {
        json!({
            "type": "message.part.updated",
            "properties": {
                "sessionID": "sess-1",
                "part": {
                    "id": "part-r",
                    "messageID": "msg-1",
                    "type": "reasoning",
                    "text": text,
                },
            },
        })
    };
    apply_event(&sink, &inner, &part(""));
    let delta = json!({
        "type": "message.part.delta",
        "properties": {
            "sessionID": "sess-1",
            "messageID": "msg-1",
            "partID": "part-r",
            "field": "text",
            "delta": "Thinking hard",
        },
    });
    let mut pending = std::collections::HashMap::new();
    if let Some((key, entry)) = delta_parts(&inner, &delta) {
        pending.insert(key, entry);
    }
    flush_pending(&sink, &inner, &mut pending);
    apply_event(&sink, &inner, &part("Thinking hard"));
    let state = inner.lock_or_recover();
    let item = state
        .items
        .get("thread-1")
        .and_then(|items| items.iter().find(|item| item.id == "part-r"))
        .unwrap();
    assert_eq!(item.reasoning.as_deref(), Some("Thinking hard"));
    assert_eq!(item.text, None);
    let _ = std::fs::remove_dir_all(root);
}
