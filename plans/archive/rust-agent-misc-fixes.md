---
status: done
updated: 2026-12-22
---

> Archived 2026-12-22. The code is the source of truth; this plan is history.

# Rust agent misc and watcher fixes

## Goal

Fix three Rust backend cleanup bugs: OpenCode disconnect leaves runtime state set, OpenCode MCP server sync never removes stale servers, and the filesystem watcher drops its debouncer when the workspace root changes mid-loop.

## Scope and non-goals

In scope: `src-tauri/src/agent/manager/lifecycle.rs`, `src-tauri/src/agent/manager/mcp.rs`, related `AgentState` fields and call sites if tracking changes, and `src-tauri/src/watcher.rs`.

Non-goals: Codex runtime, permission locks, truncation, subagent item fixes (`plans/rust-agent-runtime-fixes.md`); frontend fixes.

## Findings

Verified in code on 2026-12-22:

- `src-tauri/src/agent/manager/lifecycle.rs:361-390`: `mark_provider_down` marks runs failed and emits status but leaves `state.runtime` as `Some(OpenCode)`, so `provider_status` still reports running after disconnect.
- `src-tauri/src/agent/manager/mcp.rs:199-223`: `sync_opencode_mcp` returns early when `servers.is_empty()`, so clearing a chat's MCP servers leaves previously applied servers in OpenCode; for non-empty changes it only puts new servers and never removes names dropped from the list. `opencode_mcp_applied` stores only a fingerprint, not applied names.
- `src-tauri/src/watcher.rs:386-398`: after taking `inner.watcher`, a root change hits `continue` before `inner.watcher = Some(debouncer)`, dropping the debouncer and stopping live file events for the new watcher.

## Decisions

- In `mark_provider_down`, after the port match, take the matching runtime from `state.runtime` (restoring a non-matching runtime as `mark_codex_down` does), perform the existing failure/status handling, drop the state guard, and shut down or drop the runtime the same way other provider-down paths do. Verify `provider_status` reports not running afterward.
- Track applied MCP server names per directory alongside the fingerprint, for example `opencode_mcp_applied: HashMap<String, AppliedMcp>` with `fingerprint` and `names`. On every `sync_opencode_mcp` call, compute desired servers even when empty; if the fingerprint differs, remove previously applied names not in the desired set, then put desired servers, and store the new fingerprint and names. Keep provider start clearing this tracking. Update the thread MCP clear path to use tracked names so shared-directory state remains accurate. Add unit tests for removing a server and clearing all servers.
- In `watcher.rs`, restore `inner.watcher = Some(debouncer)` before continuing when the root changed, or restructure the branch so the debouncer is always restored before the root check. Confirm the old root can still be replaced cleanly.

## Phases

1. OpenCode provider-down runtime cleanup in `lifecycle.rs`.
   - Take/clear runtime on matching port, preserve failure/status emission, shut down or drop runtime after releasing lock.
   - Done when a provider-down event leaves no stale runtime and status not running.
2. MCP applied-name tracking and removal in `mcp.rs` and callers.
   - Store applied names, remove stale names, handle empty desired list, update clear path.
   - Add tests for changed server list and clearing all servers.
   - Done when removed servers trigger `opencode_remove` and stale servers no longer remain in OpenCode after clearing.
3. Watcher debouncer restoration in `watcher.rs`.
   - Restore debouncer before the root-change continue.
   - Done when root change does not drop the watcher handle.

## Verification

- `cargo test --manifest-path src-tauri/Cargo.toml` while iterating; `npm run verify` before marking done (includes rustfmt, clippy, and tests).
- If watcher behavior needs manual check, change workspace root while editing and confirm live file updates continue for the new root.

## Outcome

Landed on `feature/rust-agent-misc-fixes` as commit `6f9472c`. `mark_provider_down` takes the matching OpenCode runtime, restores any non-matching runtime, emits failure/status without stale runtime, releases the lock, and shuts the runtime down through `ProcessManager`. `opencode_mcp_applied` tracks per-directory fingerprint and applied names; sync removes stale servers even for empty desired lists, updates tracking, and the thread MCP clear path clears tracked names. `watcher.rs` restores the watcher before continuing on workspace root changes.

Added mock-server tests for removing a stale server and clearing all servers. `npm run verify` passed. Live root-change watcher behavior was not manually exercised.
