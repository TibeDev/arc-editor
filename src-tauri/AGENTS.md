# Rust backend (`src-tauri/`)

Tauri 2 backend. Commands live in the modules below and are registered in `run()` in `src/lib.rs` through `generate_handler!`. `lib.rs` glob-imports each module; moved items are `pub(crate)`. Adding, renaming, or removing a command: load `.claude/skills/arc-tauri-command/SKILL.md`.

Subsystem detail: `src/agent/AGENTS.md` (Agents) and `src/remote/AGENTS.md` (Remote Development and push).

## Commands by module

- Terminal (`terminal.rs`): `terminal_spawn`, `terminal_write`, `terminal_resize`, `terminal_close`. portable-pty sessions; output streams through the `terminal-output` event.
- Debug (`debug/`): `debug_start`, `debug_stop`, `debug_restart`, `debug_request`, `debug_breakpoints_load`, `debug_breakpoints_save`. Sessions run a `node-inspector` (Chrome DevTools Protocol over Node's inspector WebSocket) or `dap` (Debug Adapter Protocol over stdio) adapter, emit `debug:state`, `debug:output`, `debug:paused`, `debug:resumed`, and `debug:breakpoints`, and store workspace breakpoints in `<app_data>/debug/breakpoints/<sha256>.json`. Managed processes use label `debug:{id}`.
- Workspace gating (`workspace.rs`): `workspace_pick`, `workspace_access_allowed`, `workspace_grant_access`, `workspace_allow_hidden_paths`, `workspace_scan_files`, `workspace_set_current`, `workspace_import_paths`, `save_builder_prompt`. `workspace_grant_access` grants a folder only when `workspace_pick` returned it this session or the user accepts a native Rust confirmation dialog, and returns whether access was granted. `workspace_scan_files(root, includeHidden)` uses the shared `traversal.rs` walk (ignore names, hidden policy, 5,000-entry cap) and returns file records plus hidden-path grants; `workspaceStore` falls back to its JS walk outside Tauri.
- Reading: `workspace_read_file(path)` returns `{ size, content }` for an allowed file, resolving the path with `dunce::canonicalize`.
- Saving: `workspace_save_file(path, content)` writes through a temp file in the target folder and renames it over the resolved target, keeping the Unix mode, symlinks, and hard links (hard-linked files are written in place). `saveFile` in `App.tsx` keeps the tab dirty when the user typed during the save.
- Plugin files: `plugin_trash_path` moves items to `plugin-trash` under the app cache as `{millis}-{counter}-{name}` and prunes by that prefix after 7 days, never by mtime.
- Watcher (`watcher.rs`): `watch_project`, `unwatch_project`. notify-debouncer-full; emits `fs-changed` delta events.
- GitHub (`github.rs`): `github_status`, `github_diff`, `github_configure_identity`, `github_auth_status`, `github_stage`, `github_stage_all`, `github_unstage_all`, `github_commit`, `github_fetch`, `github_pull`, `github_push`, `github_switch_branch`, `github_create_branch`, `github_create_repo`, `github_cli_status`, `github_list_repos`, `github_clone_repo`, `github_list_issues`, `github_issue_detail`, `github_account_get`, `github_profile_gist_get`, `github_profile_gist_save`. Shell out to `git` and `gh` through `process::run_with_timeout`; the panel shows setup instructions when they are missing. Other GitHub commands read the signed-in account through `gh`.
- GitHub OAuth (`github_oauth.rs`): `github_oauth_start`, `github_oauth_poll`, `github_oauth_cancel`, `github_oauth_logout`. Device flow for the Arc GitHub OAuth App (`gist read:user offline_access`); calls the GitHub REST API with `ureq`; tokens live only in the OS keyring (`dev.arc.ide.github` / `oauth`) and never return to the frontend. Profile sync reads one secret Gist named `arc-profile.json` with description `Arc profile` using this OAuth session.
- Editors and folders (`lib.rs`): `open_project_in_editor(path, editor)` opens VS Code, Cursor, or Zed as a detached child and reports a missing binary by editor name. `open_folder(path)` opens a folder in the system file manager through `external_command` (AppImage-clean env; `xdg-open` on Linux, `open` on macOS, `explorer` on Windows).
- Plugin processes (`plugin/process.rs`, registry in `process.rs`): `plugin_process_is_running`, `plugin_process_spawn`, `plugin_process_write`, `plugin_process_close_stdin`, `plugin_process_stop`, `plugin_process_exec`, `plugin_process_which`. Managed children use process groups on Unix and job objects on Windows.
- Plugin network and secrets (`plugin/net.rs`): `plugin_socket_connect`, `plugin_socket_write`, `plugin_socket_close`, `plugin_http_server_start` (optional `replyTimeoutSecs`, default 30, max 900), `plugin_http_respond`, `plugin_http_server_stop`, `plugin_secret_set`, `plugin_secret_get`, `plugin_secret_delete` (keyring).
- Local servers and preview (`preview.rs`, `http.rs`): `plugin_local_server_start`, `plugin_local_server_stop` (live reload, path-traversal protection), `preview_server_start`, `open_external_url`. The preview panel renders in an iframe. `http.rs` holds the shared request reader, response writer, connection slots, and loopback Host check.
- Updates (`updater.rs`): `updater_check`, `updater_install`. Signed GitHub releases, Stable and Nightly channels. Do not change endpoints without updating `tauri.conf.json` and `.github/workflows/release.yml`.
- Speech to text (`stt/`): `stt_status`, `stt_models`, `stt_model_install`, `stt_model_remove`, `stt_start`, `stt_stop`, `stt_cancel`, `remote_stt_sync`. `remote_stt_sync` pushes the desktop dictation settings (enabled, model, activation) to Rust for Remote; `remote.rs` holds that snapshot and the remote batch and live jobs, and `audio.rs` decodes remote PCM16 and AAC (m4a) clips with Symphonia. `models.rs` pins the catalog (Hugging Face revision, size, and SHA-256 per file); `download.rs` verifies each file before renaming it into `<app_data>/stt/<model-id>/`; `capture.rs` records the default microphone with cpal on its own thread as 16 kHz mono; the worker sends a `level` event (0..1 loudness, about every 60 ms) beside partial and final text; `engine.rs` wraps the sherpa-onnx online (live) and offline (Whisper) recognizers. Audio and transcripts are never written to disk or logged. Linux builds need `libasound2-dev` and `pkg-config`; `Info.plist` holds the macOS microphone prompt. The real-model smoke test is `#[ignore]` (see `engine.rs`).
- Provider usage (`usage/`): `usage_overview(refresh)` returns per-provider quota windows, local OpenCode and Claude history, and forecasts. Live adapters use OpenCode Go, Codex app-server, Claude OAuth usage, `grok usage --json`, and `agy usage --json`; other providers report `not_reported`. Snapshots live in `<app_data>/usage/history.json` with private permissions.
- Startup (`startup.rs`): `startup_screen_check`, `startup_screen_confirm`. Detects fresh installs and same-version reinstalls from a private baseline in app data (version + executable fingerprint, using `$APPIMAGE` on Linux and file metadata on Unix). `startup_screen_check` asks only for fresh or reinstall launches and writes the baseline for normal, update, and legacy-data adoption launches; `startup_screen_confirm` persists the baseline after the user chooses. Debug builds bypass the gate without writing. A reinstall that also changes version is indistinguishable from an update and skips the chooser.
- Window and tray: `app_hide_to_tray`, `app_quit` (`tray.rs`).
- Agents and remote: see the nested files.

## Shared helpers

- `toolpath.rs`: executable lookup and the tool `PATH` (see `src/agent/AGENTS.md`, Binary resolution).
- `process.rs`: the managed-process registry, `external_command` (AppImage-clean env plus tool `PATH`), `run_with_timeout`/`run_with_deadline` (reads both pipes while waiting), and `kill_tree`.
- `fsutil.rs`: `write_private_file` and the streaming `write_private_file_with` (temp file in the target folder, `0600` on Unix, sync, rename, temp removed on error). Use them for app data files.
- `sync.rs`: `MutexExt::lock_or_recover`. Locks recover from poisoning instead of panicking.
- `http.rs`: `mime_type` for the preview and remote static servers.
- `linux_webview.rs`: WebKit compositing tweak and pinch-zoom events, installed from `setup`.

## Invariants

- Canonical paths use `dunce::canonicalize`, never `std::fs::canonicalize` or `Path::canonicalize`, so Windows paths stay `C:\...` and compare equal to frontend paths.
- `tauri-plugin-single-instance` is registered first so a second launch focuses the running window instead of writing agent data twice. Window close hides to the tray (`tray.rs`); the close handler in `App.tsx` runs the unsaved-files guard, then hides when `closeToTray` is on and quits when it is off. Do not replace this with a normal close.
- `capabilities/default.json` restricts fs access to `$HOME`, `$DOCUMENT`, `$DOWNLOAD`, `$APPDATA` and opening URLs to `http://127.0.0.1:*`, `github.com`, `cli.github.com`, `git-scm.com`. Widen scopes only deliberately. CSP is `null` because the plugin system needs broad JS. The capability stays scoped to the `"main"` window.
- Linux-only features (`plugin_process_is_running`) are gated at runtime.
- `src/main.rs` sets `__NV_DISABLE_EXPLICIT_SYNC=1` on NVIDIA/Wayland and migrates the app data dir `dev.glasswing.ide` to `dev.arc.ide`.
- Never log prompts, passwords, tokens, or environment values.

## Tests

Unit tests live in a `#[cfg(test)] mod tests` at the bottom of each module. Shared helpers are in `lib.rs` `test_support`. Run `cargo fmt --check`, `cargo clippy --all-targets -- -D warnings`, and `cargo test` here, or `npm run verify` from the repo root. CI also runs clippy and tests on Windows and macOS.
