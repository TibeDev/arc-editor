---
status: done
updated: 2026-12-04
---

> Archived 2026-12-04 after checking the code. The code is the source of truth; this plan is history.

# Audit fix plan

## Goal

Fix the security, data-loss, and freeze problems found in the repository audit. Keep one remote link with the full Agents workspace. Change behavior only where the current behavior is unsafe or over-broad. Track the remaining audit items for later.

## Scope

### Fix now

1. Unauthenticated path traversal in the remote static file route.
2. Updater version ordering for versions with multiple digits.
3. Remote sessions that never expire.
4. Remote config and session files written in plaintext mode with a non-atomic write.
5. Global pairing rate limit that one client can exhaust.
6. Remote project add accepting any folder under HOME.
7. Agent transcript appends that never sync to disk.
8. Git worktree add and remove while holding the global agent state lock.
9. Plugin trash accepting any path and growing without limit.
10. Terminal output eviction that becomes quadratic under flood.
11. Plugin socket write holding the global socket map lock during a blocking write.
12. Terminal spawn holding the global terminal lock while opening a PTY and starting a shell.
13. Windows agent index write deleting the old index before the rename.
14. Missing warning that a direct LAN link uses plain HTTP.

### Fix later

1. Workspace scan stops at 5,000 entries without telling the user.
2. Remote agent UI duplicates desktop agent UI.
3. Optional read-only remote link and optional loopback-only binding.
4. Full frontend test coverage for save, close, and delete flows.

### Not changing

- `src/lib/settings.ts` already handles corrupt settings JSON. The audit finding was false.
- The remote link intentionally grants the full Agents workspace. Keep the single-role scope model. Restrict project paths instead of splitting scopes.
- The remote server keeps binding `0.0.0.0`. Direct LAN access is a documented feature. Add a warning now. Change the bind policy only after a product decision.
- The 20,000 entry cap in `local_file_signature` has a `shortcut:` comment. Treat it as a decision.

## Assumptions

- One desktop user, several local child processes, and a few remote browser clients.
- Linux is the main test platform. Windows fixes must compile and be reviewed, but Windows execution may not be available.
- Rust tests run with `cargo test`. The frontend has no test runner today.
- Add Vitest only for the pure terminal output buffer. This adds one dev dependency and one test script.
- The remote link is a password. Anyone with it can operate agents as the desktop user.

## Current findings

| Item | Location | Effect |
| --- | --- | --- |
| Static traversal | `src-tauri/src/remote/server.rs:481` | A raw request such as `GET /../../../../etc/passwd` reads host files without a session. |
| Version compare | `src-tauri/src/lib.rs:3728` | String compare says `0.1.10` is not newer than `0.1.9`, so updates stop. |
| Session lifetime | `src-tauri/src/remote/auth.rs:167` | Bearer and query tokens work forever. `remote-sessions.json` grows. |
| Secret files | `src-tauri/src/remote/config.rs:43`, `auth.rs:120` | `remote.json` and `remote-sessions.json` use `fs::write`, typically mode 0644, and can truncate on crash. |
| Pair limit | `src-tauri/src/remote/auth.rs:140` | One global `Vec` holds all attempts. One LAN client can block pairing for everyone. |
| Project path | `src-tauri/src/remote/rpc.rs:75` | Any canonical path under HOME can be added as a remote project. |
| Transcript sync | `src-tauri/src/agent/store.rs:151` | Appends call `flush`, not `sync_data`. Power loss drops recent chat records. |
| Worktree lock | `src-tauri/src/agent/manager.rs:714`, `603`, `990` | `git worktree add` and `git worktree remove` run under the global `AgentState` mutex. The UI freezes on slow disks. |
| Plugin trash | `src-tauri/src/lib.rs:1664` | Any existing path is moved to `app_cache/plugin-trash`. The trash is never pruned. |
| Terminal history | `src/lib/terminalOutput.ts:20` | Each eviction uses `indexOf` and `splice`. A flood is quadratic. |
| Socket write | `src-tauri/src/lib.rs:1303` | The whole socket map mutex is held during a blocking `write_all`. One slow socket stalls all sockets. |
| Terminal spawn | `src-tauri/src/lib.rs:281` | The terminal mutex is held during `openpty`, process spawn, registration, and the initial write. |
| Windows index | `src-tauri/src/agent/store.rs:130` | The old index is deleted before the temp file is renamed. A crash leaves no index. |
| LAN warning | `README.md:68`, `src/components/SettingsPanel.tsx:595` | The link token is sent over plain HTTP on a direct LAN connection. |

## Implementation order

### Phase 1: Remote access and secrets

These changes are independent of the frontend work. Land them first.

#### 1.1 Confine remote static assets

Files: `src-tauri/src/remote/server.rs`.

Change `static_asset` so it does not join the raw URI to `remote-dist`.

- Extract `fn resolve_static_asset(root: &Path, uri_path: &str) -> Option<PathBuf>`.
- Return `None` for `/api/` paths.
- Trim the leading slash. Treat an empty path as `index.html`.
- Reject the request when any `Path::components()` entry is not `Component::Normal`. This rejects `..`, `.`, absolute paths, and Windows prefixes.
- Canonicalize the root once.
- Join the relative path, canonicalize the candidate, and require `candidate.starts_with(&canonical_root)`.
- Serve the candidate when it is a file. When it is not a file, serve the canonical `index.html` under the same root.
- Return a 404 when the path is rejected. Do not fall back to `index.html` for a rejected path.
- Keep the existing content type, CSP, cache, and security headers.

Tests in `server.rs`:

- `../secret.txt` returns `None`.
- `assets/../../secret.txt` returns `None`.
- An absolute path returns `None`.
- A normal asset resolves to a file under the root.
- A missing asset resolves to `index.html`.
- A symlink that leaves the root returns `None`.

Acceptance: raw `curl --path-as-is 'http://127.0.0.1:4780/../../../../etc/passwd'` returns 404. Normal remote UI assets still load.

#### 1.2 Add session expiry

Files: `src-tauri/src/remote/auth.rs`, `src-tauri/src/remote/server.rs`.

- Add `SESSION_TTL_MS` equal to 30 days. Add `SESSION_TTL_SECONDS` and use it for the cookie `Max-Age` so the cookie and the stored session agree.
- Add `fn is_expired(session, now) -> bool` using `created_at`.
- In `AuthStore::load`, drop expired sessions before storing them.
- In `AuthStore::find`, reject an expired matching session, remove it, save the store, and return `None`.
- Add `fn find_at(&mut self, token: &str, now: u64) -> Option<SessionInfo>` for tests. `find` calls it with `now_ms()`.
- Save the store after pruning on load only when a session was removed.

Tests:

- A session older than 30 days returns `None`.
- The expired session is removed from `list()`.
- A session just under 30 days still works.
- Reloading a file with an expired session prunes it.

Acceptance: a copied bearer token stops working after 30 days. The session file does not keep expired entries.

#### 1.3 Write private files atomically

Files: `src-tauri/src/remote/config.rs`, `src-tauri/src/remote/auth.rs`.

Add `pub(crate) fn write_private_file(path: &Path, body: &[u8]) -> std::io::Result<()>` in `config.rs`.

- Create the parent directory.
- Build a unique sibling temp name from `std::process::id()` and an `AtomicU64` counter.
- Write to that temp file with `OpenOptions`.
- On Unix, set mode `0o600` at create time with `OpenOptionsExt`.
- Write all bytes, call `sync_all`, close the file.
- Rename the temp file over the target.
- On error, remove the temp file.
- Use this helper in `RemoteConfig::save` and `AuthStore::save`.

Keep the access token as plaintext in `remote.json`. The desktop must rebuild the same link after restart, so a hash cannot replace it. File mode is the protection.

Tests:

- Config saves and reloads.
- On Unix, the config file mode is `0o600`.
- On Unix, an existing file with mode `0o644` is replaced with mode `0o600`.
- No `.tmp-` file remains after a successful save.
- Auth session storage uses the same helper.

Acceptance: both JSON files are mode `0600` on Unix and survive a crash without truncation.

#### 1.4 Limit pairing per client

Files: `src-tauri/src/remote/auth.rs`, `src-tauri/src/remote/server.rs`, `src-tauri/src/remote/mod.rs`.

- Add a client key to the rate limiter. Use the TCP peer address from `ConnectInfo<SocketAddr>`.
- Change the server to `axum::serve(listener, router.into_make_service_with_connect_info::<SocketAddr>())`.
- Add `ConnectInfo(peer)` to the `access` handler.
- Store attempts in `HashMap<String, Vec<u64>>` per client and keep a global `Vec<u64>`.
- Method: `rate_limit_ok(&mut self, client: &str) -> bool`.
- Limits: 10 attempts per 60 seconds per client, 100 attempts per 60 seconds globally.
- Prune expired timestamps and empty client entries on each call.
- Keep the existing generic `429` response.
- Forwarded headers are not trusted for the key. A proxy will make all clients share one key.

Tests with injected time:

- One client cannot exceed 10 in a window.
- A second client can pair while the first is blocked.
- The global cap blocks after 100 attempts across clients.
- Old attempts are dropped after the window.

Acceptance: one LAN client cannot block pairing for another client.

#### 1.5 Restrict remote project paths

Files: `src-tauri/src/remote/rpc.rs`.

- Remove the HOME allowance from `project_path_allowed`.
- Allow a canonical path only when it is inside the current workspace or is an already-added project.
- Keep canonicalization before the check.
- Update the error message to say the path must be inside the current workspace or an existing project.
- Extract a pure helper `fn path_allowed(canonical: &Path, workspace: Option<&Path>, projects: &[String]) -> bool` for tests.

Tests:

- A path inside the workspace is allowed.
- A path outside the workspace and not in the project list is rejected.
- A path equal to an already-added project is allowed.
- A path under HOME but outside both is rejected.

Acceptance: a remote client can use the opened workspace and existing projects but cannot add an arbitrary HOME folder.

#### 1.6 Warn about plain HTTP on LAN

Files: `src/components/SettingsPanel.tsx`, `README.md`.

- In the Remote server settings section, show a warning when the server is running and Tailscale is disabled: "This link uses plain HTTP. Any device on the network can read the link token. Use Tailscale or a trusted network."
- Keep the server binding unchanged.
- Add the same warning to the Remote Development section of `README.md`.

Acceptance: the warning appears for a direct LAN setup and not for the Tailscale-only case.

### Phase 2: Data integrity

#### 2.1 Use semantic version comparison in the updater

Files: `src-tauri/Cargo.toml`, `src-tauri/src/lib.rs`.

- Add `semver = "1"` as a direct dependency. Version 1.0.28 is already in the lock file through other crates.
- Add `fn update_is_newer(current: &str, update: &str, allow_downgrade: bool) -> bool`.
- Parse both versions with `semver::Version`.
- When parsing fails, return false. Do not fall back to string ordering.
- Without downgrade, return `update > current`.
- With downgrade, return `update != current`.
- Use the helper in `version_comparator`.
- Keep prerelease ordering from the semver crate.

Tests:

- `0.1.10` is newer than `0.1.9`.
- `0.1.9` is not newer than `0.1.10`.
- `0.1.4-beta.4` is older than `0.1.4`.
- Equal versions are not newer.
- Equal versions pass with `allow_downgrade`.
- An invalid version returns false.

Acceptance: a release with `0.1.10` is offered to a `0.1.9` client.

#### 2.2 Sync transcript appends

File: `src-tauri/src/agent/store.rs`.

- After writing the record and newline, call `file.sync_data()`.
- Keep the existing `flush` call or replace it with `sync_data` because `sync_data` flushes.
- Do not change the JSONL format.
- Add a `shortcut:` comment only if batching is added later.

Tests: the existing append and read test must still pass. Add a reload test that appends two records, drops the store, and reads them back.

Acceptance: a completed `append_record` has reached the filesystem.

#### 2.3 Replace the Windows index safely

File: `src-tauri/src/agent/store.rs`.

- Remove the `#[cfg(windows)]` block that deletes the target before `fs::rename`.
- Confirm that `fs::rename` replaces the existing target on Windows. If it does not on a supported toolchain, use `ReplaceFileW` through `windows-sys` and keep the rest of the write path unchanged.
- Keep the temp file, `sync_all`, and rename order.

Tests:

- The existing round-trip test still passes.
- Add a Windows-only test that writes an index twice and reads the second value.

Acceptance: a crash between temp write and rename leaves either the old index or the new index, never no index.

#### 2.4 Confine and prune plugin trash

File: `src-tauri/src/lib.rs`.

- Read the current workspace from `WorkspaceState`.
- Canonicalize the source path and the workspace root.
- Reject the call when the workspace is missing or the canonical source is not under the workspace.
- Reject a source that is the workspace root itself.
- Keep the existing move, copy and remove fallback for cross-device moves.
- Add a constant for trash age, 7 days.
- After a successful move, scan `plugin-trash` and remove entries older than the constant. Ignore cleanup errors.
- Keep the frontend `api.files.trash` path resolution unchanged.

Tests:

- Extract `workspace_trash_source(workspace: &Path, source: &Path)` and test inside, outside, workspace root, and missing workspace.
- Test pruning with a temp trash directory and an old modified time.
- Keep the existing workspace-trash tests.

Acceptance: a direct invoke of `plugin_trash_path` cannot delete a file outside the open workspace. Trash size is bounded by age.

### Phase 3: Concurrency and responsiveness

#### 3.1 Move Git worktree work outside the agent lock

File: `src-tauri/src/agent/manager.rs`.

For `agent_thread_create`:

1. Lock the state.
2. Validate trust, provider, and the empty-chat rule.
3. Compute `needs_worktree` from the existing chat count.
4. Compute the worktree path from the store root and new thread id. Do not run Git.
5. Push the thread with that path, insert its items and loaded state, and save the thread index.
6. On save failure, remove the thread and return the error. No worktree exists yet.
7. Drop the lock.
8. When `needs_worktree` is true, call `create_worktree` outside the lock.
9. When Git fails, lock the state, set `worktree_path` to `None`, and save again. The chat then uses the project path.
10. Lock once more to start the project stream and emit the thread event.

This preserves the first-chat rule because the first thread is inserted before the Git call. A concurrent create sees it and gets a worktree.

For `agent_thread_delete` and `agent_project_remove`:

1. Lock the state.
2. Remove the metadata, stop the project streams, and collect the project path and worktree paths.
3. Save the indexes.
4. Drop the lock.
5. Call `remove_worktree` for each collected path.
6. Emit the notice after the removals.

If a removal fails, log it and keep the UI result. The worktree is already detached from state.

Tests:

- Add a temp Git repository test for `create_worktree` and `remove_worktree`.
- Manual test with a large repository: create a second chat and remove a project while another agent command runs. The UI must stay responsive.

Acceptance: no `git` process runs while the global agent mutex is held.

#### 3.2 Move terminal spawn work outside the terminal lock

File: `src-tauri/src/lib.rs`.

- Add `starting: HashSet<String>` to `TerminalSessions`.
- Lock, reject closed ids, return early for active ids, and reserve the id in `starting`.
- Drop the lock.
- Open the PTY, spawn the shell, register the process, clone the reader and writer, and build `TerminalProcess` outside the lock.
- On any error, remove the id from `starting`.
- Lock again, remove the id from `starting`, and check `closed` and `active`.
- If the id is closed or already active, stop and unregister the new process, kill and wait for the child, and return without inserting.
- Insert the process into `active`, drop the lock.
- Write the initial command after the lock is dropped. On write failure, close the new session and return the error.
- Start the reader thread after the insert.
- Use a small guard or one cleanup path so every error removes the `starting` marker.

Tests: manual. Open two terminals at once, close one during spawn, and run a command passed to `terminal_spawn`. No session may leak and no id may duplicate.

Acceptance: `terminal_write`, `terminal_resize`, and `terminal_close` are not blocked by a terminal starting.

#### 3.3 Serialize plugin socket writes per socket

File: `src-tauri/src/lib.rs`.

- Change the socket map value to `Arc<Mutex<PluginSocketConnection>>`.
- Insert a new `Arc<Mutex<...>>` in `plugin_socket_connect`.
- In `plugin_socket_write`, clone the `Arc` under the map lock, drop the map lock, then lock the per-socket mutex and call `write_all`.
- In `plugin_socket_close`, remove the `Arc` under the map lock and drop it.
- The read thread keeps its cloned reader and does not use the map.

Tests: manual. Connect one slow socket and one fast socket. A write to the slow socket must not block a write to the fast socket. Writes to the same socket stay ordered.

Acceptance: a blocked socket write does not stall other sockets.

#### 3.4 Make terminal history eviction linear

Files: `src/lib/terminalOutput.ts`, new `src/lib/terminalBuffer.ts`, `package.json`.

Split the pure buffer from the Tauri event listener.

- Move the per-session chunk storage and global eviction queue into `terminalBuffer.ts`.
- Use `BufferedOutput { chunks, head, size }`. `head` is the first live chunk.
- On eviction, assert or check that `chunks[head]` is the oldest chunk for that session.
- Advance `head` instead of calling `indexOf` and `splice`.
- Subtract the chunk size from the session and global totals.
- Delete the session entry when `head` reaches `chunks.length`.
- Compact a session array when `head > 1024 && head * 2 >= chunks.length`.
- Replay live chunks from `head`, not from zero.
- In `forgetTerminalOutput`, rebuild `historyOrder` from live entries or preserve the logical head. Do not reset `historyHead` to zero over an array that still contains evicted entries.
- Keep the global 2 MB and 8,000 chunk limits.
- Add `vitest` to `devDependencies` and `"test": "vitest run"` to `package.json`.

Tests in `src/lib/terminalBuffer.test.ts`:

- Evicting 50,000 chunks keeps the size cap.
- Eviction does not call array search or splice.
- A session with many old chunks keeps the newest chunks in order.
- Forgetting one session leaves other sessions replayable in order.
- The chunk count limit is enforced.

Acceptance: a terminal output flood stays linear and replay order is correct after eviction and forgotten sessions.

## Verification

Run these commands:

```sh
npm install
npm test
npm run build
cd src-tauri
cargo fmt
cargo clippy --all-targets
cargo test
```

Manual checks:

1. Start the remote server. Run the raw traversal request and confirm 404.
2. Load the remote UI, bootstrap, send an agent message, and refresh. The cookie and CSRF flow must still work.
3. Edit `remote.json` and `remote-sessions.json` permissions on Linux and confirm new saves use `0600`.
4. Use a large Git repository. Create a second chat and remove a project while the Agents UI is open. The UI must stay responsive.
5. Open and close terminals during spawn. Open a slow plugin socket and a fast one. A slow socket must not block the fast one.
6. Flood a terminal tab, switch away, and switch back. Replayed output must be complete and ordered.
7. Enable remote access on a LAN address without Tailscale. Confirm the plain HTTP warning appears.
8. Run the updater check against a fixture with `0.1.10` and current `0.1.9`.

## Risks and mitigations

- The worktree refactor can change the first-chat rule. Keep thread insertion under the lock and test the first and second chat cases.
- The session expiry can invalidate an old browser cookie. The cookie lifetime and stored session lifetime must use the same 30-day value.
- The per-client rate limit sees the proxy address when a reverse proxy is used. Document the limitation. Do not trust forwarded headers.
- Adding Vitest changes the frontend toolchain. Keep it to one test file and one script.
- The plugin trash restriction changes behavior for plugins that trash outside the workspace. The frontend already resolves workspace paths, so the supported API is unchanged.
- The Windows rename fix cannot be verified on Linux. Review the `std::fs::rename` behavior and run the Windows test in CI or on a Windows machine.
- Moving the initial terminal write outside the lock adds a small window before the command runs. The session id is already active, so writes and closes behave normally.

## Deferred work

1. Show a notice when the workspace scan hits 5,000 entries, and add on-demand folder expansion.
2. Move `ProviderIcon` into a shared folder and import it from both desktop and remote bundles. Do not merge `AgentComposer` until the Tauri-only attachment code is separated.
3. Decide whether to add a read-only remote link. That requires a second link type, separate scopes, and UI changes. Current links stay full-access.
4. Decide whether to bind to loopback by default, bind to the Tailscale address only, or add TLS. Current default remains `0.0.0.0` with a warning.
5. Add frontend tests for save, close, delete, and workspace switching. This needs a test runner and refactoring of `App.tsx`.

## Acceptance

- The raw remote traversal request cannot read a file outside `remote-dist`.
- The updater offers multi-digit version increases.
- Remote sessions expire after 30 days.
- Remote secret files are private and written atomically.
- One remote client cannot exhaust pairing for another client.
- A remote client cannot add an arbitrary HOME folder.
- Transcript appends are synced.
- No Git worktree command holds the global agent lock.
- Plugin trash is limited to the workspace and pruned.
- Terminal output trimming is linear.
- A slow plugin socket write does not block other sockets.
- Terminal spawn does not block other terminal commands.
- A Windows index write never removes the old index before the new one exists.
- The LAN plain HTTP warning is visible.
- `npm test`, `npm run build`, and `cargo test` pass.
