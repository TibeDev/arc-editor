---
status: done
updated: 2026-12-04
---

> Archived 2026-12-04 after checking the code. The code is the source of truth; this plan is history.

# Windows support for Agents providers

## Goal

On Windows, Arc should find and start every protocol provider (OpenCode, Codex, Claude, Cursor, Grok, Antigravity, Muse Code, Pi) and both terminal providers (FreePi, Freebuff) wherever they were installed through the usual channels: npm, bun, pnpm, scoop, winget, or the vendor install scripts. Model lists should load. When something still fails, the user should see an error that names the cause rather than an empty model picker.

User report: on Windows, "models not loading" and "Arc does not detect opencode".

## Scope

In scope:

- Executable discovery on Windows (`find_executable`, `provider_process::resolve_binary`).
- Spawning providers on Windows: npm `.cmd` shims, console windows, killing the process tree.
- Path normalization for project and worktree paths (`\\?\` verbatim prefix).
- Showing model and catalog load errors in the Agents UI.
- Tests for each item.

Non-goals:

- WSL providers (an OpenCode installed only inside WSL). These could be added later as a configured binary path that wraps `wsl.exe`.
- macOS PATH problems. GUI apps there also miss the shell PATH, but that is a separate issue. The login-shell fallback already covers part of it.
- Changes to the terminal (PTY) shell choice. It stays `COMSPEC` (`cmd.exe`).

## Findings in the current code

All references are to the current branch.

### 1. npm shim lookup picks a file Windows cannot run (most likely root cause)

`find_executable` in `src-tauri/src/lib.rs:120` first checks `directory.join(executable)`, with no extension, and only then tries the `PATHEXT` extensions. npm (and pnpm and bun) install three files per global binary in `%APPDATA%\npm`: `opencode` (a POSIX `sh` script with no extension), `opencode.cmd`, and `opencode.ps1`. The extensionless script passes the `is_file()` check, so the lookup returns `...\npm\opencode`. `CreateProcess` cannot run it. `read_version` then fails with `Could not run provider binary: %1 is not a valid Win32 application. (os error 193)`, and OpenCode looks "not detected". The same applies to `codex`, `claude-agent-acp`, `npx`, `cursor-agent`, `free-pi-cli`, `freebuff`, and to `git`/`gh` lookups in `github.rs` when those come from npm (rare).

The fix on Windows: when the name has no extension, try only the `PATHEXT` extensions, in `PATHEXT` order, and never the bare name. A name that already carries an extension (`foo.exe`) is checked as is.

### 2. The fallback lookup is Unix-only

`login_shell_lookup` in `provider_process.rs:47` runs `$SHELL -lc "command -v …"` and falls back to `/bin/sh`. On Windows, `SHELL` is unset and `/bin/sh` does not exist, so the fallback never finds anything. Windows GUI apps also keep the `PATH` they had at launch. If the user installs OpenCode while Arc is running, or the installer only updated the registry, Arc never sees it until it is restarted, and sometimes not until the user logs out and back in.

### 3. Every spawned provider can open a console window

`process::prepare_command` (`src-tauri/src/process.rs:29`) sets only `CREATE_NEW_PROCESS_GROUP` on Windows. The release build uses `windows_subsystem = "windows"` (`main.rs:1`). With no console to inherit, a console child (`cmd.exe` running a `.cmd` shim, `node`, `opencode.exe`) gets its own visible console window. That window stays open for the provider's lifetime and flashes for `--version` probes and model-list previews. `CREATE_NO_WINDOW` (`0x08000000`) is missing. Piped stdio still works with it.

### 4. Killing the process tree has a race when a `.cmd` shim is spawned

`ProcessManager::register` assigns the child to a Job Object after `spawn()` returns (`process.rs:242`). For `opencode.cmd`, the tree is `cmd.exe` → `node` → `opencode.exe`. If `cmd.exe` starts `node` before the assignment, that grandchild is outside the job. Stopping the provider then leaves an orphaned `opencode serve` holding a port. This is low probability but real, and it gets worse with the repeated preview spawns in `opencode_models_for_provider`.

### 5. Canonical paths carry the `\\?\` prefix

`agent_project_add` stores `fs::canonicalize(path)` (`manager.rs:763`). On Windows that returns `\\?\C:\Users\me\proj`. The stored path then flows into:

- OpenCode `?directory=` queries and event streams (`opencode.rs` `url`, `spawn_project_stream`). OpenCode (Bun/Node) treats `\\?\C:\…` as a different directory from `C:\…`, so per-project config, sessions, and possibly provider and model resolution do not match.
- The ACP `session/new` `cwd` and the Codex thread `cwd`.
- `git worktree add` and `git -C`.
- The terminal provider cwd. `cmd.exe` refuses a UNC current directory ("CMD does not support UNC paths as current directories") and falls back to `C:\Windows`.
- The project equality check `project.path == canonical_path`. Adding `C:\proj` and `\\?\C:\proj` would create duplicate projects if older data or the remote API supplies the other form.

The crate `dunce` 1.0.5 is already in `Cargo.lock` through a dependency. `dunce::canonicalize` returns the plain `C:\…` form whenever the path can be represented without the prefix, and is a no-op wrapper on Unix. There are 43 other `canonicalize` call sites across `workspace.rs`, `lib.rs`, `preview.rs`, `watcher.rs`, `github.rs`, and `remote/*`. Several of them compare against paths that came from the frontend (`C:\…`), so the workspace gating and remote path checks have the same mismatch.

### 6. Model load failures are silent

`loadCatalog` in `src/lib/agents/store.ts:289` runs `models`, `agents`, `commands`, and `skills` with `Promise.all` and catches every error into empty lists without reporting anything. A failure in any one call, such as skills, also wipes the models. On Windows that shows up as an empty picker with no explanation. `loadProviderModels` does call `fail(error)`, so the inconsistency is local to `loadCatalog`.

### 7. A configured binary path must include its extension

`resolve_binary` with a configured path requires `candidate.is_file()`. A user who types `C:\Users\me\AppData\Roaming\npm\opencode` hits the same `sh` script as in finding 1, or gets "not found" when no such file exists. On Windows, apply the same `PATHEXT` resolution to a configured path that has no extension.

### 8. Terminal command quoting is fine for `cmd.exe`

`shell_quote` wraps the path in double quotes on Windows, and the PTY shell is `cmd.exe /Q`, so `"C:\…\free-pi-cli.cmd" --continue` runs. No change is needed once finding 1 resolves the `.cmd` path and finding 5 fixes the cwd.

## Design

### Executable discovery: one owner in `lib.rs`

Keep `find_executable` as the single lookup. Split it into a pure function that is testable on every OS:

```rust
fn find_in_dirs(executable: &str, dirs: &[PathBuf], exts: Option<&[String]>) -> Option<PathBuf>
```

When `exts` is `Some` (Windows), and the name has no extension, check `dir/name{ext}` for each extension in order and never the bare name. When the name has an extension, check it as is. When `exts` is `None` (Unix), keep the current behavior.

`find_executable` builds the directory list from:

1. The process `PATH`.
2. Windows only: the current user and machine `Path` read from the registry (`HKCU\Environment\Path`, `HKLM\SYSTEM\CurrentControlSet\Control\Session Manager\Environment\Path`), expanded with `ExpandEnvironmentStringsW`. This picks up installs made after Arc launched. Use the `windows-sys` features `Win32_System_Registry` and `Win32_System_Environment`; no new crate is needed.
3. Windows only: known install directories that are often missing from `PATH`, appended last and skipped when missing:
   - `%APPDATA%\npm`
   - `%LOCALAPPDATA%\pnpm`
   - `%USERPROFILE%\.bun\bin`
   - `%USERPROFILE%\.opencode\bin`
   - `%USERPROFILE%\scoop\shims`
   - `%LOCALAPPDATA%\Microsoft\WinGet\Links`
   - `%LOCALAPPDATA%\Programs\<name>` is not scanned (too broad).

Deduplicate directories case-insensitively on Windows. `login_shell_lookup` becomes `#[cfg(unix)]`. On Windows, `resolve_binary` relies on the extended `find_executable`.

### Prefer the real `.exe` over a node shim when the package ships one

Optional. Implement only if phase 2 testing still shows a console window or orphaned processes. For `opencode`, the npm package `opencode-ai` installs a native binary under `%APPDATA%\npm\node_modules\opencode-ai\node_modules\opencode-windows-x64\bin\opencode.exe`. Resolving the `.cmd` to that `.exe` would remove the `cmd.exe` → `node` hops and the job race entirely. This depends on the package layout, so it is a fallback, not the primary fix.

### Spawning: `CREATE_NO_WINDOW` and the job race

- `process::prepare_command` adds `CREATE_NO_WINDOW` beside `CREATE_NEW_PROCESS_GROUP` on Windows. It is used by every `external_command` (providers, `git`, `gh`, editors, plugin processes). Editors (`code.cmd`, `cursor.cmd`, `zed`) open their own GUI windows, so hiding the console is correct for them too. The PTY path does not use `prepare_command` and is unaffected.
- Job race: after `register` assigns the job, enumerate descendants of `pid` with `CreateToolhelp32Snapshot` (feature `Win32_System_Diagnostics_ToolHelp`) and assign any that are not yet in the job. Also, in `ManagedProcess::terminate` on Windows, when the job is missing, terminate the descendants found the same way before terminating `pid`. This keeps one owner (`process.rs`) and needs no change in the callers.

### Path normalization

- Add `dunce = "1"` as a direct dependency (already locked at 1.0.5, so no new code enters the build).
- Replace `std::fs::canonicalize` and `Path::canonicalize` with `dunce::canonicalize` at every non-test call site in `src-tauri/src` (43 sites). Equality and `starts_with` checks then compare like with like on Windows. On Unix it delegates to `std::fs::canonicalize`, so behavior there is unchanged.
- Migration: on `AgentManager::new` (in `repair_all`), strip a leading `\\?\` from stored `project.path` and `thread.worktree_path` values using `dunce::simplified`, merge duplicate projects that become equal, and save when anything changed. Linux and macOS data are untouched. Also run the stored workspace path through the same function in `WorkspaceState` if it is persisted.

### Model and catalog errors

In `loadCatalog`, use `Promise.allSettled`. Keep each successful result. Set lists for failed calls to `[]`. When the `models` call failed, report it through the existing `fail(error)` path so the composer shows the error banner that `loadProviderModels` already uses. Errors from `agents`, `commands`, and `skills` stay silent, because those are optional on non-OpenCode providers.

On the Rust side, include the provider's stderr tail in startup errors. Today stderr is read into a sink and dropped (`provider_process.rs` `spawn`, `acp.rs`, `codex.rs`). Keep the last 4 KB in a ring buffer, and when the handshake or listening-port wait fails, append its last non-empty line to the error, for example `OpenCode did not report a listening address within 15 seconds: <last stderr line>`. Strip anything that looks like a credential: reuse the env-key list from `is_foreign_credential` only as a hint, and never log the buffer. Only the last line goes into the error.

## Implementation phases

### Phase 1: discovery (fixes "not detected")

1. Refactor `find_executable` in `lib.rs` into `find_in_dirs` plus a directory-list builder as described above.
2. Windows: never return the bare extensionless name when no extension was given.
3. Windows: add the registry `Path` read and the known install directories. Add the `windows-sys` features `Win32_System_Registry` and `Win32_System_Environment`.
4. `provider_process::resolve_binary`: apply `PATHEXT` resolution to a configured path that has no extension (Windows only). Make `login_shell_lookup` `#[cfg(unix)]`.
5. Unit tests (run on every OS against temp directories, with the extension list passed in):
   - An npm-style directory with `opencode`, `opencode.cmd`, and `opencode.ps1` resolves to `opencode.cmd` under the Windows extension list `[".COM", ".EXE", ".BAT", ".CMD"]`, and to `opencode` under the Unix rules.
   - `.EXE` wins over `.CMD` in the same directory when `PATHEXT` lists it first.
   - A name with an explicit extension is checked as is.
   - Duplicate directories are visited once.

### Phase 2: spawning

1. `prepare_command`: add `CREATE_NO_WINDOW` on Windows.
2. `process.rs`: assign descendants to the job after registration, and terminate descendants when there is no job. Add the `windows-sys` feature `Win32_System_Diagnostics_ToolHelp`.
3. Verify that Rust std's `.cmd` argument escaping (Rust 1.77+) accepts every argument Arc passes. The current arguments are static words plus `127.0.0.1`, `0`, and package names, so they do. Add a comment where `.cmd` paths can be produced noting that std rejects batch arguments containing characters it cannot escape safely, so future arguments must stay simple or go through a config file or environment variable.
4. Startup errors carry the provider's last stderr line (OpenCode, Codex, ACP).

### Phase 3: paths

1. Add `dunce` to `Cargo.toml` and swap every non-test `canonicalize` call.
2. Run the `repair_all` migration for stored agent project and worktree paths.
3. Unit test: the migration turns `\\?\C:\x` into `C:\x` and merges duplicates. Use `dunce::simplified` directly; it is pure and testable on Linux with the literal string.

### Phase 4: UI error surfacing

1. `loadCatalog` uses `Promise.allSettled` and reports `models` failures through `fail`.
2. Vitest test: a failing `skills` call keeps the models, and a failing `models` call sets the store error.

### Phase 5: documentation

1. `AGENTS.md`: update the Agents provider bullet with the Windows discovery rules (`PATHEXT` only, registry `Path`, known install directories) and the `dunce` canonical path rule under conventions.
2. `README.md`: add a short Windows note saying providers installed with npm, bun, scoop, or winget are found automatically, and that the binary path can be set per provider instance.

## Risks and mitigations

- Reading the registry `Path` could surface directories that the user deliberately removed from Arc's environment. This is unlikely to matter. The registry directories are appended after the process `PATH`, so the process `PATH` still wins.
- `CREATE_NO_WINDOW` on a program that needs a console for user input: Arc never uses `external_command` for interactive console programs. Terminals go through the PTY. Plugin `process.spawn` children also lose their console window, which is the desired behavior.
- `dunce::canonicalize` keeps the `\\?\` prefix for paths longer than 260 characters or with reserved names. Those paths still work for Rust file IO. Equality then compares two prefixed values, because both sides go through `dunce`. Paths from the frontend are compared after canonicalizing them too, so this stays consistent.
- Changing canonical paths might invalidate existing remote sessions or grants that stored a prefixed path. Remote grants are in-memory per session, and the agent data is migrated in phase 3.
- Without a Windows machine in the loop, Windows-specific code can only be compiled, not run. Mitigation: CI already builds Windows in `release.yml`. Add `cargo check --target x86_64-pc-windows-msvc` for `src-tauri`, or a `windows-latest` job running `cargo test`, to `ci.yml` so the Windows paths at least compile and the pure tests run on every push.

## Verification

- `(cd src-tauri && cargo fmt --check && cargo clippy --all-targets -- -D warnings && cargo test)` on Linux.
- A `windows-latest` CI job running `cargo test` covers the Windows `cfg` branches and the `find_in_dirs` tests with the real `PATHEXT`.
- `npm run build` and `npm test`.
- Manual check on a Windows 11 machine, done by the user or a tester:
  1. `npm i -g opencode-ai`, start Arc, open Agents. OpenCode starts, no console window appears, and the model picker lists models.
  2. Install OpenCode while Arc is running. Restarting the provider, not Arc, finds it.
  3. Add a project from `C:\Users\…`. The project path shows without `\\?\`, a second chat creates a worktree, and FreePi or Freebuff opens in the right cwd.
  4. Stop the provider. Task Manager shows no leftover `opencode.exe` or `node.exe`.
  5. Rename `opencode.cmd` temporarily. The UI shows a clear "not found" error rather than an empty model list.

## Acceptance criteria

- On Windows, every npm-installed provider CLI is found and started without the user setting a binary path.
- No console windows appear when providers start, list models, or stop.
- Stopping a provider leaves no orphaned child processes.
- Stored project and worktree paths have no `\\?\` prefix when a plain form exists.
- A model-list failure shows an error in the UI.
- Linux behavior is unchanged, and all existing tests pass.

## Assumptions

- The user's Windows OpenCode was installed through npm. That matches finding 1 exactly. A scoop or winget `.exe` install would instead point to findings 2 and 5.
- No Windows test machine is available to the implementing agent, so the Windows proof comes from CI plus the user's manual check.
