# 0001 Agents state lives in Rust

Status: accepted

## Context

Agents runs long provider processes, streams transcripts, and must survive window close (tray mode), app restarts, and remote clients on other devices. React state is per window and disappears with it.

## Decision

`AgentManager` in `src-tauri/src/agent/` owns projects, threads, runs, transcripts, approvals, questions, subagents, and the provider process. Data persists under the app data dir as JSON indexes plus per-thread JSONL. The frontend store in `src/lib/agents/` mirrors Rust through commands and `agent://` events.

## Consequences

- Never keep agent projects, threads, or messages in settings or `localStorage`.
- Desktop, the remote SPA, and arc-mobile see the same state.
- New agent features need a Rust change, a command or event, and the client mirror.
