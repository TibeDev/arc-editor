# 0007 Agent transcript writes go through one ledger

Status: accepted

## Context

Agents from OpenCode, Codex and ACP all write runs, items, approvals and questions. The writes, persistence calls and emitted events were repeated in each provider path, so approval and question lifecycle behavior drifted.

## Decision

`src-tauri/src/agent/manager/ledger.rs` owns transcript persistence and update events. Providers call ledger operations such as `open_run`, `append_item`, `stream_item`, `request_approval`, `request_question`, `resolve_approval`, `resolve_question` and `finish_run` instead of touching `AgentRecord` or `events::*` directly.

## Consequences

- Approval and question resolution has one lifecycle for every provider, including `updated_at` and `THREAD_UPDATED`.
- Transcript persistence failures are logged without prompt content.
- New provider paths add a ledger operation rather than another copy of the write sequence.
- `AgentStore::stream_item` throttling and event order stay behind the ledger.
