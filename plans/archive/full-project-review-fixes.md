---
status: done
updated: 2026-12-04
---

> Archived 2026-12-04 after checking the code. The code is the source of truth; this plan is history.

# Full project review fixes

## Goal

Fix the problems found in the full project review of Arc (December 2026): data-loss bugs, Remote Development security gaps, agent transcript write amplification, cross-platform server breakage, unsafe plugin host access, blocking commands, missing CI, and duplicated remote UI code. After this work, saving and trashing files never destroys data, the remote server is not reachable in cleartext from the LAN unless the user opts in, stopping the remote server disconnects every client, transcripts grow linearly, and the project has automated checks on every push.

## Scope

In scope: every Critical (short-term mitigations), High, Medium, and Low finding listed below, plus the maintainability items (CI, `lib.rs` module split, shared agents UI, docs).

Non-goals (separate plans):

- A full plugin sandbox (iframe or worker isolation with postMessage RPC and per-plugin permissions). This plan only ships the short-term C1 mitigations.
- Major dependency upgrades: TypeScript 7, Vite 8, `@vitejs/plugin-react` 6, lucide-react 1.x. Only minor and patch bumps happen here.
- Splitting `src-tauri/src/agent/manager.rs` per provider. Only targeted fixes land in that file.
- Splitting `src/App.tsx`. It stays a monolith by project convention (AGENTS.md).

## Conventions to follow

- Read `AGENTS.md` and, for any UI change, `DESIGN_SYSTEM.md`. Use `src/ui` primitives and `--app-*` tokens.
- TypeScript is strict. Use `import type` for types.
- Frontend file IO goes through `@tauri-apps/plugin-fs` unless plugin-fs cannot do it (H5 needs a Rust command because plugin-fs cannot preserve modes or resolve symlinks atomically).
- Keep `agent_terminal_launch` and `agent_terminal_session` out of the remote RPC allowlist.
- Keep prompts, passwords, tokens, and environment values out of logs and JSON files.
- When adding a setting: `AppSettings`, `DEFAULT_SETTINGS`, the merge/migration logic, bump `APP_SETTINGS_VERSION`, and wire `SettingsPanel.tsx`.
- Run `graphify update .` after code changes.

## Findings and required changes

Each item lists the location, the defect, the fix, and the acceptance criterion.

### Phase 1: data loss

**H4. Plugin trash deletes old files immediately** (`src-tauri/src/lib.rs`, `plugin_trash_path`, `prune_plugin_trash`).
Pruning uses the entry's mtime, and `fs::rename` preserves the original mtime, so a file not modified for more than 7 days is permanently deleted on the next trash call. Trash names are `{millis}-{name}`, so two same-named items trashed in the same millisecond collide and `rename` silently overwrites the first.
Fix: name entries `{millis}-{counter}-{name}` using an `AtomicU64` counter (or random suffix) and refuse to overwrite an existing destination. Prune by parsing the millisecond prefix from the entry name; skip entries whose name does not parse. Make `copy_directory` skip symlinks instead of following them (copy the link itself on Unix with `std::os::unix::fs::symlink`, or skip and report).
Acceptance: unit tests prove (a) an item with an mtime older than 7 days survives a prune that runs immediately after it is trashed, (b) an entry whose name prefix is older than 7 days is pruned, (c) two trash calls for same-named files keep both entries, (d) `copy_directory` does not descend into a symlinked directory.

**H5. Saving a file drops permissions, replaces symlinks, and can lose edits** (`src/App.tsx`, `saveFile`, around the `.arc-tmp` temp write).
The temp-file-then-rename save creates a new inode with default mode (the exec bit is lost), replaces a symlink with a regular file, and breaks hard links. Edits typed while the save awaits `applyWillSave` or Prettier are overwritten in `fileContents` with the saved text and the tab is marked clean.
Fix: add a Rust command `workspace_save_file(path: String, content: String)`, `#[tauri::command(async)]`, registered in `generate_handler!`. It must:
1. Check the path is allowed by `app.fs_scope()`.
2. Resolve the final target with `fs::canonicalize` if it exists (follows symlinks), otherwise use the given path.
3. Read the existing target's permissions (Unix mode) if it exists.
4. Write to a uniquely named temp file in the target's directory with `create_new`, `write_all`, `sync_all`, apply the original permissions, then `rename` over the resolved target.
5. If the target has more than one hard link (`std::os::unix::fs::MetadataExt::nlink() > 1`), write in place (truncate and write) instead of renaming, so the link stays shared.
6. Remove the temp file on any failure.
In `saveFile`, call this command instead of `writeTextFile` and `rename`. Before marking clean, compare the current `fileContents.current.get(path)` with the `currentContent` snapshot taken at save start. If they differ (the user typed during the save), keep the newer text in `fileContents`, keep the tab dirty, and do not bump the revision in a way that resets the editor model.
Acceptance: Rust tests show an executable file keeps mode `0o755` after save, a symlink stays a symlink and its target gets the new content, a hard-linked file keeps `nlink == 2` with both names showing new content, and a failed write leaves no temp file. Manual check: editing during a slow save keeps the tab dirty with the newer text.

### Phase 2: Remote Development security

**H1. Remote server binds `0.0.0.0` over plain HTTP** (`src-tauri/src/remote/mod.rs`, `start_server`).
Fix: add `lan_enabled: bool` (default `false`) to `RemoteConfig` (serde default keeps old files loading). When `lan_enabled` is false, bind `127.0.0.1:{port}` plus, when Tailscale is running and `tailscale_enabled`, one extra listener on each Tailscale IPv4 address from `tailscale::info().ips`. Serve the same router on every listener (spawn one `axum::serve` per listener sharing the shutdown signal). When `lan_enabled` is true, bind `0.0.0.0` as today. `build_routes` only emits the `lan` route when `lan_enabled` is true. Add a `remote_lan_set(enabled)` command and a toggle in `src/components/RemotePanel.tsx` with warning text that LAN access is unencrypted HTTP and anyone on the network who sees the link can control agents on this computer. Set `Secure` on the session cookie when the request arrived over HTTPS (`x-forwarded-proto: https` from Tailscale Serve, as today) and document that plain LAN cookies cannot be `Secure`.
Note: Tailscale Serve proxies to `127.0.0.1:{port}`, so the loopback listener must always exist. Confirm by reading `tailscale::enable_serve`.
Acceptance: with defaults, `ss -ltn` shows the port only on 127.0.0.1 and Tailscale IPs. Unit test: `build_routes` omits the LAN route when `lan_enabled` is false. Existing remote tests pass.

**H2. Stopping the server does not disconnect live WebSockets** (`remote/mod.rs` `stop_server`, `remote/ws.rs` `run`).
Fix: add a `tokio::sync::watch::Sender<u64>` (a server generation counter) to `Ctx`. `start_server` increments it; `stop_server` increments it too. `ws::run` captures the generation at upgrade and adds a `select!` branch on `changed()` that breaks the loop when the generation differs. The heartbeat branch also breaks when `ctx.server` is `None`.
Acceptance: a Rust test (or an integration test with a local axum server and `tokio-tungstenite` as a dev-dependency) shows an open WebSocket is closed within one second after `stop_server`. If adding a dev-dependency is undesirable, test the generation logic in isolation and verify manually with `websocat`.

**M5. Remote auth hardening** (`remote/server.rs`, `remote/auth.rs`, `remote/fs.rs`, `push/store.rs`).
- Remove the `?session=` query-string fallback in `ws_upgrade`. Confirm first that the remote SPA does not use it (`src/remote/transport.ts` does not; check mobile wrappers for Capacitor origins and keep `Authorization: Bearer` support).
- Apply `host_allowed` and `origin_matches` to `/api/workspace/tree`, `/api/workspace/file`, and `/api/workspace/meta`, the same as `bootstrap`.
- Keep `http://localhost:5173` and `http://127.0.0.1:5173` in `APP_ORIGINS` only under `cfg(debug_assertions)`.
- Cap stored sessions (for example 20). On overflow, evict the least recently seen session.
- Add pairing-link expiry: store `access_token_created_at` in `RemoteConfig`. `/api/access` rejects tokens older than a configurable lifetime (default 7 days). `remote_link_reset` refreshes it. Show the expiry in `RemotePanel.tsx`. Existing configs without the timestamp get it set to now on load (no forced reset).
- Scopes: every session gets `ALL_SCOPES` today, so scopes restrict nothing. Keep the scope plumbing but make `push_web_unsubscribe` use `agents:read` like subscribe, and document in code that sessions are full-access. Do not invent a scope UI.
- Store the creating session id on each web push subscription. When a session is revoked (single or all) or expires, remove its subscriptions. Old subscriptions without a session id are kept until the next `remote_link_reset`, which clears all push subscriptions.
- In `remote::fs::resolve` and `list`, after canonicalizing, reject any path whose components relative to the canonical root start with `.` (blocks symlinks pointing at hidden files) and skip such entries in `list`.
Acceptance: unit tests for each: query token rejected, workspace endpoints reject a disallowed Host, dev origins absent in release `is_app_origin`, session cap evicts oldest, expired pairing token rejected, revoking a session removes its push subscription, a symlink `src/link -> ../.env` is not readable.

**M1. `git switch` option injection** (`lib.rs` `github_switch_branch`; reachable from remote RPC).
Fix: trim the branch, reject empty names and names starting with `-`, and run `git check-ref-format --branch <name>` before `git switch`, as `github_create_branch` already does. Factor the validation into one `validate_branch_name(root, name)` helper used by both commands.
Acceptance: unit test that `--orphan=x`, `-f`, and empty names are rejected before git runs.

**M4. Remote WebSocket handles RPCs serially and blocks tokio** (`remote/ws.rs`, `remote/server.rs`, `remote/rpc.rs`, `src/remote/transport.ts`).
Fix: in `ws::run`, spawn each incoming request as a task bounded by a per-connection `tokio::sync::Semaphore` (8 permits); send responses through an `mpsc` channel that the select loop drains into the sink. In `rpc::dispatch`, wrap synchronous calls that spawn processes or touch the disk (`github_status`, `github_switch_branch`, `github_cli_status`, `github_list_repos`, `github_clone_repo`, `open_project_in_editor`, `canonicalize`) in `tauri::async_runtime::spawn_blocking`. In `server.rs`, compute `host_allowed` using a cached Tailscale value without running the CLI on the request path: refresh `tailscale::info()` in a background task every 5 seconds and read the cached value in handlers. In `src/remote/transport.ts`, add a per-request timeout (60 seconds, 10 minutes for `github_clone_repo` and `agent_provider_start`) that rejects the promise and deletes the pending entry.
Acceptance: a slow RPC no longer delays events or other RPCs on the same socket (manual check with two concurrent calls); `npm run build` passes.

**Low (remote): `start_server` races.** Two concurrent `start_server` calls can both pass the "already running" check. Hold an async `tokio::sync::Mutex` around the whole start/stop sequence. In `remote_config_set`, after `stop_server`, wait for the previous listeners to close (await the serve task handles stored in `ServerHandle`) before rebinding.

### Phase 3: agent persistence and providers

**H3. Transcript write amplification** (`src-tauri/src/agent/manager.rs` `append_codex_text`, `append_codex_output`, `append_subagent_text`, `append_subagent_output`, and any other per-delta append; `agent/store.rs` `append_record`).
Every streamed delta re-appends the full accumulated item and fsyncs while holding the `AgentState` mutex. Real transcripts contain the same item dozens of times.
Fix:
1. Stop persisting on every delta. Keep the in-memory item updated and emit `ITEM_UPDATED` as today, but throttle emits per item to at most one every 50 ms (always emit the final state).
2. Track dirty streaming items in `AgentState` (`HashMap<(thread_id, item_id), Instant>`). Persist an `AgentRecord::Item` for a dirty item when it completes (item completed or run finished, failed, stopped, or interrupted), and otherwise at most once per second from a flush point in the delta path.
3. In `append_record`, drop `sync_data()` for item records. Call `sync_data()` only for run, approval, question, and subagent records, and once when a run ends.
4. Ensure provider disconnect and app shutdown flush all dirty items (hook into the existing recovery and shutdown paths).
5. Optional compaction: when a thread is opened and its JSONL has more than 3 times as many item records as unique item ids, rewrite it atomically (temp file plus rename) with only the latest record per item, preserving order of other records.
Acceptance: a test that streams 1000 deltas into one item produces at most a handful of item records in the JSONL (not 1000) and the reloaded transcript equals the in-memory one. Existing agent tests pass.

**M6. ACP message id fallback merges messages** (`manager.rs`, both `acp-{run_id}-message` sites and the thought equivalents).
Fix: when `messageId` is absent, generate a fresh id per contiguous assistant segment: store the current fallback id per thread in `AgentState`, create a new one (`ids::new_id` or similar existing helper) when a run starts or after a tool call item interrupts the text, and never build an id from an empty `run_id`.
Acceptance: unit test that two runs without `messageId` produce two assistant items.

**M6 (cont.). OpenCode HTTP calls have no timeout** (`agent/opencode.rs` `request`, `event_stream_loop`).
Fix: use a shared `ureq::Agent` built with `timeout_connect(5s)` and `timeout_read(60s)` for `request`. For the event stream use `timeout_connect(5s)` and a read timeout of about 30 seconds so the loop re-checks the stop flags; treat a read timeout as a reconnect, not a failure. Check whether `request` is ever called while holding the `AgentState` lock; if so, move the call outside the lock.
Acceptance: `cargo test` passes; stopping the provider ends the event thread within the read timeout.

### Phase 4: cross-platform and blocking

**H6. Accepted sockets inherit non-blocking mode on macOS and BSD** (`lib.rs`, `plugin_http_server_start` accept loop and `create_local_http_server` accept loop).
Fix: call `stream.set_nonblocking(false)` immediately after `accept()` in both loops, before any read or write. Ignore errors only by closing the stream.
Acceptance: unit test that binds a non-blocking listener, accepts, and reads a request successfully after the call (passes on Linux and proves the call is in place). Note in the report that macOS behavior should be checked on a Mac.

**M2. Git network commands can hang** (`lib.rs` `git_command`, `gh_command`, and git calls in `agent/manager.rs` `create_worktree` and `remove_worktree`).
Fix: set `GIT_TERMINAL_PROMPT=0` in `git_command()` and on the manager's raw `Command::new("git")` calls (switch those to a shared helper if practical). Add a `run_with_timeout(command, Duration)` helper modeled on the deadline loop in `plugin_process_exec` and use it for `fetch`, `pull`, `push`, `clone`, `gh repo create`, and `gh repo list` with a 5 minute limit, returning a clear timeout error.
Acceptance: unit test for `run_with_timeout` using a `sleep` command; `git_command()` sets the env var.

**M3. Blocking commands run on the main thread** (`lib.rs`).
Fix: change `#[tauri::command]` to `#[tauri::command(async)]` for `plugin_process_write`, `plugin_process_close_stdin`, `plugin_socket_close`, `plugin_http_server_start`, `plugin_http_respond`, `plugin_http_server_stop`, `plugin_process_is_running`, `plugin_process_which`, and `open_project_in_editor`. In `plugin_socket_close`, call `shutdown` on a cloned stream handle stored outside the write mutex (store `try_clone()` of the stream next to the mutex) so close does not wait behind a blocked write.
Acceptance: `cargo test` and `cargo clippy` pass; the socket close no longer takes the write mutex.

### Phase 5: plugin host access (C1 short-term)

Plugins run in the main window's JS context with raw `api.invoke`. Full isolation is out of scope; these mitigations reduce the damage and make the trust explicit.

1. **Install consent.** In `src/components/PluginPanel.tsx` and the ZIP import and marketplace install paths in `src/lib/pluginRuntime.ts` and `src/lib/marketplace.ts`, show an Arc dialog (`src/lib/dialog.ts` or the `src/ui` Dialog primitive) before installing any plugin: "Plugins run with full access to your computer, including your files, terminals, and agents. Only install plugins you trust." Require confirmation. Built-in plugins skip the dialog.
2. **Workspace grants only from user choice.** `workspace_grant_access` currently adds any folder to the fs scope. Change it so Rust only grants a path that was returned by `workspace_pick` in this session, or that is already persisted as granted (find how grants persist today before changing it), or that the user confirms through a native dialog shown by Rust (`tauri_plugin_dialog` message dialog with the folder path). Record picked paths in a `Mutex<HashSet<PathBuf>>` state. Check every frontend call site of `workspace_grant_access` (`requestWorkspaceAccess` in `App.tsx`, the agents add-project and clone flows) still works.
3. **Secret namespacing.** `plugin_secret_*` trusts the caller's `pluginId`. Since plugins share one JS realm this cannot be fully enforced, but remove the easy path: stop exposing `plugin_secret_*`, `workspace_grant_access`, `workspace_allow_hidden_paths`, `updater_check`, `updater_install`, `remote_*`, and `push_*` through `api.invoke`. Implement a denylist check in the `invoke` wrapper at `pluginRuntime.ts` (the line that returns `invoke(command, args)`) that throws `Command <name> is not available to plugins.` Document this in `PLUGIN_API.md`.
4. **Updater downgrade.** `updater_check(allow_downgrade)` stays callable by the app UI only (covered by the denylist).
Acceptance: installing a plugin shows the consent dialog; `api.invoke("workspace_grant_access", ...)` from a plugin throws; opening a workspace through the picker still works; reopening the last workspace on startup still works.

### Phase 6: shared agents UI (M8)

`src/remote/agents/` duplicates `src/components/agents/` (19 files, about 3.5k lines; 9 identical, others drifted).
Fix: make `src/components/agents/` the single implementation. Components that differ only in how they call the backend take the `Transport` from `src/lib/transport.ts` (or the existing store abstraction in `src/lib/agents/`) instead of importing Tauri modules directly. Where desktop and remote behavior genuinely differ (for example `AgentModelPicker`, `GithubCloneDialog`, `AgentComposer`, `AgentConversation`, `AgentsWorkspace`, `AgentMarkdown` external-link handling), pass the difference in as a prop or a small adapter object, not a copy. Delete the duplicated files under `src/remote/agents/` and import from the shared location. Merge `AgentsWorkspace.css` into one stylesheet, keeping remote-only rules scoped under a remote root class.
Constraint: the remote bundle must not import the plugin runtime, terminal WASM, updater, or Tauri-only modules. Verify by building the remote bundle (`npm run build:remote`) and grepping `src-tauri/remote-dist/` for `@tauri-apps` and `rioterm`. Any shared component that needs Tauri (`AgentTerminalPane`, `invoke` calls) must receive that behavior through props or the transport, or stay desktop-only.
Acceptance: `npm run build` passes, both bundles build, no file under `src/remote/agents/` is a duplicate of a shared component, and the remote bundle contains no Tauri-only imports. Manual check of the desktop Agents tab and the remote UI.

### Phase 7: CI, dependencies, docs, cleanup

**M7. No CI.** Add `.github/workflows/ci.yml` triggered on `push` and `pull_request`. Jobs: Linux frontend (`npm ci`, `npx tsc -b`, `npm test`, `npm run check:ui`, `npm run build`) and Linux Rust (install the same apt packages as `release.yml`, `cargo fmt --check`, `cargo clippy --all-targets -- -D warnings`, `cargo test`), plus `npm audit --omit=dev` and `cargo audit` (install with `cargo install cargo-audit --locked` or use `rustsec/audit-check` pinned by SHA). Pin all actions in `ci.yml` and `release.yml` to full commit SHAs with a version comment. Look up the SHAs for the exact tags already used (`actions/checkout@v7`, `actions/setup-node@v7`, `dtolnay/rust-toolchain@stable`, `Swatinem/rust-cache@v2`, `tauri-apps/tauri-action@v1`) with `gh api repos/<owner>/<repo>/git/ref/tags/<tag>`.
`npm run build` needs `src-tauri/remote-dist` output for `tauri build` but not for `cargo test`; check whether `cargo test` needs `remote-dist` to exist (the `dist_root` fallback uses `CARGO_MANIFEST_DIR`) and create an empty folder in CI if needed.

**Clippy.** Fix the existing 17 warnings so `-D warnings` passes.

**Dependencies.** Minor and patch bumps only: `@tauri-apps/api`, `@tauri-apps/cli`, `@tauri-apps/plugin-dialog`, `@tauri-apps/plugin-fs`, `@tauri-apps/plugin-opener`, `prettier`, `@types/react`, `vite` 6.x patch. Keep Rust crate versions aligned with the JS Tauri plugin versions (`cargo update -p` for the matching tauri plugins). Move `@vitejs/plugin-react` to `devDependencies`. Do not remove `react-icons` or `lucide-react` in this plan; note it in the report as a follow-up.

**Low items.**
- `ProcessManager` PID reuse: in `plugin_process_spawn`'s exit thread, call `processes.unregister(managed)` before or atomically with reaping where possible; at minimum, in `ProcessManager::stop`, skip signaling if the process is already known to have exited. Document the remaining race if it cannot be closed.
- Plugin HTTP server: add a `Host` header check option. Simplest: when the server is bound to a loopback host, reject requests whose `Host` is not `127.0.0.1`, `localhost`, or `[::1]` with optional port (reuse `allowed_local_host`). Document in `PLUGIN_API.md`.
- `plugin-socket-data` payload: emit `data` as a base64 string instead of a JSON number array; update the consumer in `pluginRuntime.ts` to decode it into a `Uint8Array`. Keep the plugin-facing API shape unchanged.
- `vite --host 0.0.0.0` in `package.json` `dev` and `preview` scripts: change to `--host 127.0.0.1`, and add a `dev:lan` script with `--host 0.0.0.0` for remote testing. Check `tauri.conf.json` `devUrl` and any docs that rely on LAN access first.

**Docs.** Update `AGENTS.md`: version, line counts (or remove the counts), the vitest test runner (`npm test`), the new CI workflow, the new `lib.rs` modules, the LAN opt-in, pairing-link expiry, the plugin invoke denylist, `workspace_save_file`. Update `PLUGIN_API.md` for the denylist, consent, socket data, and HTTP Host check. Update `README.md` if it describes remote LAN access.

### Phase 8: split `lib.rs`

`src-tauri/src/lib.rs` is about 5100 lines. Move code into modules without changing behavior: `terminal.rs`, `workspace.rs` (gating, import, save, trash), `plugin/process.rs`, `plugin/net.rs` (sockets, HTTP server, secrets), `github.rs`, `preview.rs` (local server, frame check), `watcher.rs`, `updater.rs`. Share one HTTP request reader and response writer between the plugin HTTP server and the local preview server. Keep `run()` and `generate_handler!` in `lib.rs`. Move each module's tests with it. Do this phase last so earlier fixes are not tangled with file moves; keep it a separate commit.
Acceptance: `cargo test` passes with the same test count or more, `cargo clippy -D warnings` passes, no behavior change.

## Order and commits

Implement phases in order. Commit after each phase with a conventional commit message so the history is reviewable. Phase 8 is a pure move and gets its own commit.

## Risks

- H1 changes who can reach the remote server. Users who relied on LAN access must turn on the new toggle; mention it in release notes.
- M5 pairing-link expiry can break saved links on phones; existing sessions keep working until they expire, only new pairing needs a fresh link.
- H3 changes persistence timing; a crash mid-stream loses at most about one second of streamed text. Shutdown and disconnect paths must flush.
- Phase 6 touches both UIs heavily; regressions are likely without manual checks of both.
- C1 denylist can break third-party plugins that call those commands directly; that is intended, document it.
- H6 cannot be verified on Linux.

## Verification

- `npm run build` (includes `tsc -b`, `check:ui`, and both bundles).
- `npm test`.
- `(cd src-tauri && cargo fmt --check && cargo clippy --all-targets -- -D warnings && cargo test)`.
- Manual: save an executable file and a symlinked file; trash a file and confirm it stays in `plugin-trash`; start remote with defaults and check listeners with `ss -ltn`; connect a remote client, stop the server, and confirm disconnection; stream a long agent reply and check the transcript size; install a plugin and see the consent dialog.
