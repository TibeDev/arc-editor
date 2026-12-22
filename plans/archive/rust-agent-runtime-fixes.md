---
status: done
updated: 2026-12-22
---

> Archived 2026-12-22. The code is the source of truth; this plan is history.

# Rust agent runtime fixes

## Goal

Fix seven Rust agent runtime bugs: UTF-8 truncation panic, Codex loaded-thread tracking and missing-id failure handling, stale Codex loaded ids on provider switch/purge, OpenCode reply-permission calls under the state mutex, and subagent tool updates double-prefixing item ids.

## Scope and non-goals

In scope: `src-tauri/src/agent/opencode.rs`, `src-tauri/src/agent/manager/runtime/codex.rs`, `src-tauri/src/agent/manager/runtime/provider.rs`, `src-tauri/src/agent/manager/runtime/opencode.rs`, `src-tauri/src/agent/manager/commands.rs`, and `src-tauri/src/agent/manager/state.rs`.

Non-goals: provider lifecycle disconnect handling, MCP server cleanup, and watcher behavior (`plans/rust-agent-misc-fixes.md`); frontend fixes.

## Findings

Verified in code on 2026-12-22:

- `src-tauri/src/agent/opencode.rs:159-166`: `truncate` slices `&value[..limit]` at a byte offset, which panics on non-ASCII error text.
- `src-tauri/src/agent/manager/runtime/codex.rs:792`: `loaded` checks `codex_loaded_threads.contains(&opened.thread.id)` but the set stores native session ids (`834`, `870`), so it is always false and every send calls `thread/resume`.
- `src-tauri/src/agent/manager/runtime/codex.rs:856-861`: missing `thread.id` in the `thread/start` response returns with `?` before calling `fail_run`, leaving the run in Starting and the thread UI Working.
- `src-tauri/src/agent/manager/commands.rs:498`: provider switch removes `&thread_id` from `codex_loaded_threads` after clearing `native_session_id`, instead of removing the old native session id.
- `src-tauri/src/agent/manager/state.rs:130`: `purge_thread` returns the removed thread's native session id but never removes it from `codex_loaded_threads`.
- `src-tauri/src/agent/manager/runtime/provider.rs:584` and `src-tauri/src/agent/manager/runtime/opencode.rs:754`: `reply_permission` HTTP calls run while holding the `AgentState` mutex.
- `src-tauri/src/agent/manager/runtime/provider.rs:874`: subagent `ToolUpdate` finds an existing item id `sub.id:tool.id`, then passes the item with that id to `append_subagent_item`, which prefixes `sub.id` again to `sub.id:sub.id:tool.id`; updates duplicate items and never match existing ones.

## Decisions

- Make `truncate` take up to `limit` chars on a char boundary and append `…`; add a non-ASCII unit test.
- Capture the thread's native session id in the send setup and test that against `codex_loaded_threads`; keep inserting the native id on resume/start.
- On missing `thread/start` id, call `fail_run` with an error message and return `Err`, matching other failure paths.
- Remove the old native session id from `codex_loaded_threads` when switching providers and in `purge_thread`.
- For auto-approved permission handling in `provider.rs` and `opencode.rs`, clone the API, project, and session under the lock, drop the guard for the HTTP call, then reacquire to update thread UI on success. Fall through to normal approval creation on failure. `commands.rs:930` already drops the guard before the call.
- In subagent `ToolUpdate`, reset `item.id = tool.id.clone()` before calling `append_subagent_item` so the existing stored key is `sub.id:tool.id`. Add or extend a unit test covering a subagent tool update matches the initial item rather than duplicating it.

## Phases

1. Truncation safety in `opencode.rs`, with a non-ASCII test.
2. Codex loaded state and failure handling in `codex.rs`, `commands.rs`, `state.rs`, with tests for loaded lookup, provider switch, and purge if existing state tests cover them.
3. Lock release around permission replies in `provider.rs` and `opencode.rs`, keeping behavior identical on success and failure.
4. Subagent tool update id handling in `provider.rs`, with a test for no duplicate item.

## Verification

- `cargo test --manifest-path src-tauri/Cargo.toml` while iterating; `npm run verify` before marking done (includes rustfmt, clippy, and tests).

## Outcome

Landed on `feature/rust-agent-runtime-fixes` as commit `034bd23`. `truncate` now counts chars and slices safely, with a non-ASCII test. Codex loaded checks use the native session id; missing `thread/start` ids call `fail_run` and return `Err`. Provider switch and `purge_thread` remove the old native session id from `codex_loaded_threads`. Auto-approved permission reply HTTP calls run after dropping the `AgentState` guard, then reacquire for UI updates or fall through on failure. Subagent `ToolUpdate` resets `item.id` before `append_subagent_item`, avoiding duplicate prefixes.

Extracted private helpers `switch_thread_provider` and `codex_thread_loaded` for testability and added regression coverage for non-ASCII truncation, loaded lookup, provider switch, purge, and duplicate subagent items. `npm run verify` passed. Live runtime permission-reply behavior was not manually exercised.
