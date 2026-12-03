# AGENTS.md

Guide for AI coding agents working on Arc. Read this before exploring the codebase; it maps the project so you don't have to.

## What this project is

**Arc** is a desktop workspace for web development: file browser, code editor (Monaco), terminal (rioterm + PTY), web preview, GitHub panel (git/gh integration), a JavaScript plugin system, and a plugin/theme Build wizard, in one Tauri window.

- Package name: `arc-ide`, version `0.1.4-beta.4`, identifier `dev.arc.ide`
- Stack: **Tauri 2** (Rust backend) + **React 19** + **TypeScript** (strict) + **Vite 6** frontend
- Editor: **Monaco**. Terminal: **rioterm** (WASM) + **portable-pty**. Formatting: **Prettier 3** embedded in the app
- Other frontend libraries: **JSZip** (plugin ZIP import), **react-markdown** + **remark-gfm** (plugin API docs), **lucide-react** icons
- Primary dev/target platform: **Linux (Omarchy/Arch)**. Release builds also target Windows and macOS via CI
- No router, no state library. Frontend unit tests use Vitest (`npm test`, `src/**/*.test.ts`). Backend tests live beside the Rust code in `#[cfg(test)]` modules

## Repository layout

```
index.html               Vite entry
src/                     Frontend (React + TS)
  App.tsx                App shell and most UI
  components/            React components with colocated CSS
  lib/                   Plugin runtime, settings, agent kit, agents workspace, terminal and updater logic
  lib/agents/            Agent store, typed IPC wrappers, event listeners, sanitization
  components/agents/     Agents editor panel UI (sidebar, transcript, composer, approvals, questions)
  styles/                Global and shared CSS
src-tauri/               Rust backend (Tauri 2)
  src/lib.rs             run(), generate_handler!, shared helpers (external_command, AppImage env, editors, tray, blur)
  src/terminal.rs        PTY terminal commands
  src/workspace.rs       Workspace gating, import, save, plugin trash
  src/github.rs          git/gh commands, run_with_timeout
  src/watcher.rs         Workspace file watcher
  src/preview.rs         Local preview server, frame check
  src/updater.rs         Updater commands
  src/http.rs            Shared HTTP request reader, response writer, connection slots, loopback Host check
  src/plugin/            process.rs (plugin processes) and net.rs (sockets, HTTP server, secrets)
  src/process.rs         Managed child-process registry (process groups / Windows job objects)
  src/agent/             Rust AgentManager, provider catalog, OpenCode/Codex/ACP adapters, persistence, recovery, permissions
  src/main.rs            Entry: NVIDIA/Wayland workaround + app-data migration
  capabilities/          Tauri permission scopes
plugins/                 Built-in plugin sources (none currently bundled)
research/                Design research notes (currently webview-panel.md)
graphify-out/            Knowledge graph output
install-appimage.sh      Linux AppImage installer + launcher entry
.github/workflows/       ci.yml (checks on every push and PR), release.yml (tag-driven release pipeline)
dist/                    Build output (gitignored)
```

### Frontend files (`src/`)

| File | Role |
| --- | --- |
| `App.tsx` | **Monolith.** App shell, file tree, tabs, nested editor splits (`SplitContainer`, `EditorPane`), image viewer, command palette, context menus, search, workspace/watcher state, keybindings. Most UI work happens here |
| `lib/pluginRuntime.ts` | Plugin loader + full plugin API (`api.files`, `api.editor`, `api.terminal`, `api.ui`, `api.events`, `api.storage`, `api.process`, `api.mcp`, ...). Plugin ZIP import, built-in plugin inlining via `import.meta.glob`, language/editor contributions |
| `lib/marketplace.ts` | Plugin marketplace client: fetches and validates the GitHub-hosted registry, verifies SHA-256 checksums, caches the index, compares versions, loads icons |
| `lib/settings.ts` | `AppSettings` type, `DEFAULT_SETTINGS`, `ThemeColors`/`ThemeDefinition`, `BUILTIN_THEMES`, app themes, theme CSS generation, settings persistence/migration |
| `lib/terminalOutput.ts` | Global `terminal-output` event buffer (2 MB cap/session) so terminals survive tab switches |
| `lib/updater.ts` | Shared updater types used by the Rust updater commands |
| `lib/dialog.ts` | Native-looking Arc dialog wrapper around plugin-dialog |
| `lib/agent/kit.ts`, `lib/agent/builders.ts` | Build tab prompts, agent CLI commands, plugin/theme brief generation |
| `components/SettingsPanel.tsx` | Settings UI for editor, terminal, appearance, AI agent, updates, notifications, plugins |
| `components/GithubPanel.tsx` | GitHub panel UI (calls `github_*` Tauri commands) |
| `components/PluginPanel.tsx` | Plugin manager UI (installed/marketplace tabs, ZIP import, enable/disable, uninstall, API docs) |
| `components/BuildWizard.tsx` | Plugin/theme brief wizard and AI launch/copy-prompt flow |
| `components/WebPreview.tsx` | Iframe preview for dev servers and workspace files (calls `preview_*` commands) |
| `components/ThemeMaker.tsx`, `components/ThemeColorPicker.tsx` | Custom theme editor |
| `components/TerminalView.tsx` | rioterm terminal component (lazy loaded) |
| `components/TitleBar.tsx`, `components/Select.tsx` | Custom title bar and shared select control |
| `main.tsx` | React root |
| `styles/` | Global styles, shared controls, theme CSS variables |
| `components/*.css` | Colocated styles per component (e.g. `GithubPanel.auth.css`) |

### Backend (`src-tauri/src/`)

Tauri commands live in the modules listed above and are registered in `run()` in `lib.rs` via `generate_handler!`. `lib.rs` glob-imports each module, and moved items are `pub(crate)`:

- **Terminal**: `terminal_spawn`, `terminal_write`, `terminal_resize`, `terminal_close` — portable-pty sessions, output streamed via `terminal-output` event
- **Workspace access gating**: `workspace_pick`, `workspace_access_allowed`, `workspace_grant_access`, `workspace_allow_hidden_paths`, `save_builder_prompt` — session workspace permissions and Build-tab prompt files. `workspace_grant_access` grants a folder only when `workspace_pick` returned it this session or the user accepts a native Rust confirmation dialog; it returns whether access was granted
- **Saving**: `workspace_save_file(path, content)` writes through a temp file in the target folder and renames it over the resolved target, keeping the Unix mode, symlinks, and hard links (hard-linked files are written in place). `saveFile` in `App.tsx` uses it and keeps the tab dirty when the user typed during the save
- **File watching**: `watch_project`, `unwatch_project` — notify-debouncer-full watcher, emits `fs-changed` delta events
- **GitHub**: `github_status`, `github_diff`, `github_configure_identity`, `github_auth_status`, `github_stage`, `github_stage_all`, `github_unstage_all`, `github_commit`, `github_fetch`, `github_pull`, `github_push`, `github_switch_branch`, `github_create_branch`, `github_create_repo`, `github_cli_status`, `github_list_repos`, `github_clone_repo` — shell out to `git` and `gh` CLIs (external dependencies; panel shows setup instructions when missing)
- **Editors**: `open_project_in_editor(path, editor)` opens a workspace in VS Code, Cursor, or Zed with a detached child process and reports a missing binary by editor name
- **Plugin processes**: `plugin_process_is_running`, `plugin_process_spawn`, `plugin_process_write`, `plugin_process_close_stdin`, `plugin_process_stop`, `plugin_process_exec`, `plugin_process_which` — managed by `process.rs`
- **Plugin network/secrets**: `plugin_socket_connect`, `plugin_socket_write`, `plugin_socket_close`, `plugin_http_server_start`, `plugin_http_respond`, `plugin_http_server_stop`, `plugin_secret_set`, `plugin_secret_get`, `plugin_secret_delete` (keyring)
- **Plugin files**: `plugin_trash_path` moves items to `plugin-trash` under the app cache as `{millis}-{counter}-{name}` and prunes by that name prefix after 7 days, never by mtime
- **Local servers and preview**: `plugin_local_server_start`/`stop` (live-reload injection, path-traversal protection), `preview_server_start`/`stop`, `preview_frame_check`, `open_external_url`
- **Updates**: `updater_check`, `updater_install` — signed GitHub release endpoints, Stable/Beta channels
- **Window**: `set_native_background_blur` (window-vibrancy; Linux build pins a git rev, see `Cargo.toml`)

Unit tests live in a `#[cfg(test)] mod tests` at the bottom of each module, with shared helpers in `lib.rs` `test_support` (git status parsing, GitHub remote URLs, local server serving/traversal/reload, URL encoding, frame headers, connection limits, watcher event mapping/ignore rules, updater channels/events, AppImage env handling).

`main.rs` sets `__NV_DISABLE_EXPLICIT_SYNC=1` on NVIDIA/Wayland and migrates app data dir `dev.glasswing.ide` → `dev.arc.ide`.

## Commands

Run from repo root:

```sh
npm install                 # frontend deps
npm run tauri dev           # dev app (Vite on :1420, hot reload)
npm run build               # typecheck (tsc -b) + production frontend build
npm run tauri build         # full release build (installers)
npm test                    # Vitest frontend unit tests
npm run dev:lan             # Vite on 0.0.0.0:1420 for testing from other devices
(cd src-tauri && cargo test)             # Rust unit tests
(cd src-tauri && cargo fmt --check && cargo clippy --all-targets -- -D warnings) # Rust lint/format
```

`npm run dev` binds Vite to `127.0.0.1` only. Verify frontend changes with `npm run build` and `npm test`, plus manual testing via `npm run tauri dev`. Verify Rust changes with `cargo test` in `src-tauri/`. `.github/workflows/ci.yml` runs the typecheck, Vitest, `check:ui`, both builds, `npm audit --omit=dev`, `cargo fmt --check`, `cargo clippy --all-targets -D warnings`, `cargo test`, and `cargo audit` on every push and pull request, plus clippy and `cargo test` on Windows and macOS runners. Actions in both workflows are pinned to commit SHAs. The `@tauri-apps/*` JS packages use `~` ranges so they stay on the same minor as the Rust crates.

## Conventions and gotchas

- **TypeScript is strict** with `noUnusedLocals`, `noUnusedParameters`, `noFallthroughCasesInSwitch`, `verbatimModuleSyntax` (use `import type` for types).
- **`App.tsx` is deliberately a monolith.** Follow the existing pattern; don't split it or introduce a state library unless asked.
- **Frontend reads/writes files directly via `@tauri-apps/plugin-fs`**, not custom commands. Custom Rust commands exist only for what plugin-fs can't do (PTY, git/gh, HTTP servers, watcher, child processes, secrets, blur, gating).
- **Tauri capability scopes are security-relevant.** `src-tauri/capabilities/default.json` restricts fs access to `$HOME`, `$DOCUMENT`, `$DOWNLOAD`, `$APPDATA` and allows opening URLs only for `http://127.0.0.1:*`, `github.com`, `cli.github.com`, `git-scm.com`. Update scopes deliberately; don't widen them casually. CSP is `null` (plugin system needs broad JS).
- **Built-in plugins are bundled raw**: files under `plugins/*/main.js` are self-contained ES modules (no bare package imports), read as strings at build time and executed in the plugin runtime. Keep them dependency-free.
- **Plugin ZIP import lives in `lib/pluginRuntime.ts`.** It uses JSZip, accepts `plugin.json`/`main.js` at the ZIP root or inside one folder, and must reject imports missing either file. Startup loading also rejects installed plugins with no `main.js`. Preserve both checks. Installing, importing, or updating a non-built-in plugin shows an Arc consent dialog first.
- **Plugin `api.invoke` has a denylist** (`src/lib/pluginInvoke.ts`): `workspace_grant_access`, `workspace_allow_hidden_paths`, `updater_check`, `updater_install`, `agent_provider_detect`, `agent_provider_install_command`, and every `plugin_secret_*`, `remote_*`, and `push_*` command throw `Command <name> is not available to plugins.` Plugins still share the main window's JS realm, so this is a mitigation, not a sandbox. Keep `PLUGIN_API.md` in sync.
- **Agents state lives in Rust, not React.** `AgentManager` owns projects, threads, runs, transcripts, approvals, and the OpenCode provider process. App data lives under `$APPDATA/dev.arc.ide/agent/` as JSON indexes plus per-thread JSONL. Do not put agent projects, threads, or messages in settings or `localStorage`. Streamed deltas update the in-memory item and go through `AgentStore::stream_item`: emits are throttled to one per 50 ms per item (a ticker thread sends the final state), and an item record is written at most once per second plus on run end, provider disconnect, and app exit. Item records skip `fsync`; run, approval, question, and subagent records sync. Transcripts with more than 3 item records per unique item are compacted on load. `App.tsx` opens Agents as an editor tab (`internal:agents`) from the footer toolbar, the command palette, or Ctrl+Shift+A. Provider switching requires a new thread.
- **Agents support OpenCode, Codex, Claude, Cursor, Grok, Antigravity, Muse Code, and Pi behind one manager.** `src/agent/opencode.rs` speaks the OpenCode 1.x legacy `/session` surface and the 2.x `/api` surface (`provider_process.rs` accepts `>=1.19.5, <3.0.0`, loopback, Basic auth). `src/agent/codex.rs` speaks the Codex `app-server` JSON-RPC protocol over stdio. `src/agent/acp.rs` speaks ACP v1 JSON-RPC over stdio; `acp_launch` in `manager.rs` resolves each ACP driver through the static catalog in `src/agent/catalog.rs` (`claude-agent-acp`, `cursor-agent acp`, `grok agent stdio`, `agy acp`, `muse acp` with `MUSE_EXPERIMENTAL_ACP=on`, `pi-acp`, which also requires `pi`). Global binaries win; Claude, Grok, and Pi fall back to `npx --yes --prefer-offline <package>`. ACP providers need each provider's own CLI login (the `npx` fallbacks also need Node). `acp::spawn` does not run `--version`; the ACP version comes from `agentInfo.version` in the `initialize` response. OpenCode and Codex `--version` probes time out after 5 s. One provider process runs at a time. Provider binaries resolve through `find_executable` in `lib.rs` (pure core `find_in_dirs`). On Windows it tries only `PATHEXT` extensions for a bare name and never returns the extensionless npm `sh` shim, then searches the process `PATH`, the registry user and machine `Path`, and known install directories (`%APPDATA%\npm`, `%LOCALAPPDATA%\pnpm`, `~\.bun\bin`, `~\.opencode\bin`, `~\scoop\shims`, `%LOCALAPPDATA%\Microsoft\WinGet\Links`). A configured binary path without an extension gets the same `PATHEXT` resolution. On Unix the search adds the login-shell `PATH` (captured once at startup with `$SHELL -ilc`, then `-lc`, 5 s timeout, parsed between markers, never logged) and known user tool dirs that exist (`~/.local/bin`, `~/.bun/bin`, `~/.npm-global/bin`, mise shims, `/opt/homebrew/bin`, ...). `tool_path()` in `lib.rs` joins the same dirs with the process `PATH` first, and `external_command` and the PTY shell set it as the child `PATH`, so npm shims find `node` when Arc starts from Finder or with a stale Windows `PATH`. `refresh_tool_path()` re-captures it. macOS terminals start the shell with `-il`. Provider steps log `[agent] event=timing step=<resolve|version|spawn|initialize|session_new|models|detect> driver=<d> ms=<n>` without arguments, prompts, or env values. `process::prepare_command` sets `CREATE_NO_WINDOW` on Windows, and `.cmd` shims must receive only simple arguments because Rust std rejects batch arguments it cannot escape. Startup and handshake errors for OpenCode, Codex, and ACP append the provider's last redacted stderr line (`StderrTail`); never log the buffer. FreePi (`freepi`, `free-pi-cli`) and Freebuff (`freebuff`) are terminal providers: `provider_kind` in `manager.rs` returns `"terminal"` for them, `AgentProviderInstance.kind` carries it to the UI, and Rust refuses to start, send to, or hand off to them. `agent_terminal_launch` returns the session id (`agent-terminal:<thread-id>`, plus `:<n>` after a restart; `agent_terminal_session` reads or advances that generation in Rust because closed terminal ids cannot be reused), cwd, and shell-quoted command (`--continue` once the chat has items), and records a first-launch `info` item so the chat shows in the sidebar. `AgentTerminalPane` runs it in an embedded `TerminalView`; the store closes the terminal before deleting a chat or project. `agent_terminal_launch` and `agent_terminal_session` are desktop-only and must stay out of the remote RPC allowlist; the remote UI shows a desktop-only panel for these chats. Supervised mode maps to native provider approvals; it is not a sandbox. Keep prompts, passwords, and environment values out of logs and JSON files.
- **Provider detection and installs:** `src/agent/catalog.rs` is the one table of provider binaries, npx packages, required helper binaries, ACP args/env, docs links, login hints, and per-OS install commands (`recipe_for(driver, os)`). `agent_provider_detect(refresh)` runs on the blocking pool, does file lookups only, and reports `installed`, `npx`, `missing`, or `missingDependency` per provider, plus the install step and the Node.js step when npm is missing; `refresh` re-captures the tool `PATH` first. `agent_provider_install_command(providerInstanceId, target)` returns `{ sessionId: "agent-install:<driver>:<n>", cwd: home, command }` with the command taken only from the static table (the frontend never supplies command text) and `; exit` / `& exit` appended so the terminal exits when done. `ProviderInstallDialog` runs it through `AgentsHost.renderInstallTerminal` (desktop only) and re-detects on `terminal-exit`. Antigravity and Muse Code are manual (docs link only). The remote RPC exposes `agent_provider_detect` read-only (no shell refresh) and never the install command. Both commands are in the plugin `api.invoke` denylist.
- **Agent model cache:** `models.json` under the agent data dir (mode `0600`) stores each provider's last model list with its version and binary. It is written whenever a running provider returns models, dropped when the provider starts with a different version, and served by `agent_model_list` for a provider that isn't running (at most one probe spawn per provider when no entry exists). `agent_model_cache` prefills the UI. OpenCode 2.x returns its first model list at once and emits `agent://models-updated` when the list settles. Model, catalog, and provider start/restart commands run in `spawn_blocking`.
- **One agents UI:** `src/components/agents/` is used by both the desktop app and the remote SPA. Desktop-only behavior (terminal panes, file attachments, drag and drop, GitHub device sign-in, folder-picked clones, external links through Rust) comes from the `AgentsHost` adapter in `host.tsx`; `DesktopAgentsWorkspace.tsx` builds the desktop host and is the only agents module that imports Tauri. `lib/transport.ts` has no Tauri imports; `main.tsx` installs the Tauri transport through `lib/tauriTransport.ts`.
- **Agent questions:** pending approvals and questions dock above the composer, not inside the transcript. Questions are `AgentQuestion` cards with typed prompts (`text`, `number`, `boolean`, `select`, `multiselect`), optional `Other`, required validation, and source labels for subagents. OpenCode, Codex, and ACP form elicitation all answer through `agent_question_respond`; ACP advertises form elicitation only. Secret prompts accept answers but never persist or emit them; history shows "Answer hidden". Answered and rejected questions stay in transcript history by `createdAt`.
- **Agent subagents:** Rust owns subagent rows in `AgentState` and persists `AgentRecord::Subagent` plus child items with `AgentItem.subagentId`. `agent_subagent_open` (and the remote `agent_subagent_open` RPC) returns a read-only child transcript. Child events update subagent state and items only: they must not finish the parent run, change parent context usage, or clear parent tool state. Provider disconnect marks running children `unknown`. The sidebar nests rows under chats; local and remote Agents UI share the same store state.
- **Chat worktrees:** after the first chat in a Git project, new chats get a detached `git worktree` under `$APPDATA/dev.arc.ide/agent/worktrees/<thread-id>`. Provider `cwd` uses that worktree when it exists. Deleting the chat or removing the project force-removes the worktree, so the UI confirms that worktree changes are discarded. Keep the main project path for the first chat so the workspace opens normally. On Windows `git worktree add` runs with `-c core.longpaths=true`, and a failure logs only the redacted last stderr line. When a Windows job object could not be created, stopping a managed process runs `taskkill /T /F /PID` before the ToolHelp descendant walk.
- **Agents project list:** the sidebar shows every project with its chats nested beneath it. Selecting a project opens its most recent unarchived chat (`lastVisitedAt`, then `updatedAt`). Each project has its own new-chat action. Unstarted chats stay out of the list; the first message titles the chat and adds it. `createThreadFor(projectId)` is the project-scoped store call; `createThread` only wraps the active project.
- **Agents trust:** `src/lib/agents/trust.ts` owns the trust confirmation. Call `ensureProjectTrusted` after adding or cloning a project, before creating a chat, and before sending. Never auto-trust. The sidebar shows a non-blocking `Untrusted` pill.
- **Agents Open in:** the conversation top bar opens `thread.worktreePath ?? project.path` in the editor stored in `agentOpenInEditor` (Arc on desktop; VS Code, Cursor, or Zed on remote). Project and chat menus reuse the same helper.
- **Settings shape is versioned** (`APP_SETTINGS_VERSION` in `lib/settings.ts`, currently `11`). When adding a setting, add it to `AppSettings`, `DEFAULT_SETTINGS`, and the settings merge/migration logic, then wire UI in `components/SettingsPanel.tsx`. `agentEnabledProviderIds` controls which providers appear in Agents and which starts automatically.
- **Themes** are `ThemeDefinition` objects (35 color slots). `appTheme` controls interface style, `selectedTheme` controls editor colors. Themes apply by generating CSS (`themeCss`). New UI colors should map to theme slots, not hardcoded hex.
- **Window close hides to the tray.** `src-tauri/src/tray.rs` owns the tray icon and menu, and `app_hide_to_tray`/`app_quit` are explicit commands. The close handler in `App.tsx` runs the unsaved-files guard first, then hides when `closeToTray` is on and quits when it is off. `tauri-plugin-single-instance` is registered first so a second launch focuses the running window instead of writing the same agent data twice. Do not replace this with a normal window close or remove the single-instance plugin.
- **Agent completion notifications are Rust-side.** `src-tauri/src/agent/notify.rs` gates one notification per finished main run: `completed` or `failed`, never `stopped` or subagents, and silent while the focused window shows that chat. Desktop delivery uses `tauri-plugin-notification`. `src-tauri/src/push/` covers browser Web Push only (VAPID subscriptions in `push.json`, mode `0600`). Mobile notifications use the Android foreground service and no FCM. Network delivery runs off the `AgentState` mutex. The remote service worker is `src/remote/public/sw.js` and is served at `/sw.js`.
- **Remote Development lives in `src-tauri/src/remote/`** and runs an axum HTTP + WebSocket server inside the Arc process. `WorkspaceState` (set by `workspace_set_current` from `App.tsx`) is the authoritative root for the read-only Files API; it is not `localStorage`. A persistent access token in `remote.json` is embedded in the share link fragment; first visit exchanges it for a session. Sessions are stored as hashes in `remote-sessions.json`, use an HttpOnly `arc_session` cookie, and are checked per WebSocket method scope. By default the server binds `127.0.0.1` plus each Tailscale IPv4 address when `tailscaleEnabled` is on (Tailscale Serve proxies to loopback, so the loopback listener always exists). `lanEnabled` in `remote.json` (toggle `remote_lan_set`, Settings → Remote) binds `0.0.0.0` instead and is the only case that emits the `lan` route; LAN traffic is plain HTTP, so its session cookie cannot be `Secure` (the cookie is `Secure` only when `x-forwarded-proto: https`). Pairing links expire after `accessTokenTtlDays` (default 7) counted from `accessTokenCreatedAt`; `remote_link_reset` refreshes it and clears every web push subscription. Arc keeps at most 20 sessions and evicts the least recently seen. Every session gets all scopes. Push subscriptions store the creating session id and are removed when that session is revoked or expires. Stopping or restarting the server bumps a generation counter that closes every open WebSocket. The WebSocket handles up to 8 RPCs at once per connection, and the `?session=` query token is accepted only from app origins (Capacitor/Ionic/localhost) because the mobile WebView cannot set headers. RPC methods call the existing `agent::manager` command functions through `AppHandle::state`. GitHub clone and editor launch in remote mode accept only paths inside the current workspace or an existing project; remote clone always uses the workspace root and ignores a client-supplied parent. Agent events are forwarded from Tauri listeners to a bounded broadcast channel. The remote SPA is a separate Vite build (`vite.remote.config.ts`, `src/remote/index.html`) emitted to `src-tauri/remote-dist/` and bundled as a Tauri resource; it must not import the plugin runtime, terminal WASM, updater, or Tauri-only modules. `npm run build` builds both bundles. Never expose the remote port directly to the internet; TLS terminates in Tailscale or a reverse proxy.
- **Versions must stay in sync** across `package.json`, `src-tauri/tauri.conf.json`, and `src-tauri/Cargo.toml` — the release workflow enforces this on tags.
- **The updater** uses signed GitHub releases. Stable tags point at `releases/latest`; hyphenated pre-release tags publish to a `beta` release pointer. Do not change endpoints without updating `tauri.conf.json` and the release workflow.
- **Canonical paths use `dunce::canonicalize`**, never `std::fs::canonicalize` or `Path::canonicalize`, so Windows paths stay in the plain `C:\...` form instead of `\\?\C:\...` and compare equal to frontend paths. `repair_all` strips the verbatim prefix from stored agent project and worktree paths and merges projects that become duplicates.
- `dist/`, `src-tauri/remote-dist/`, `src-tauri/target/`, `src-tauri/gen/` are build artifacts (gitignored). Don't edit.
- Linux-only features (`plugin_process_is_running`, native background blur) are gated at runtime; don't assume cross-platform.

## UI work

1. Read `DESIGN_SYSTEM.md` before creating or changing UI.
2. Interface text uses the bundled Allo stack (`--font-ui`, declared in `src/styles/fonts.css` from `src/assets/fonts/AlloVariable.woff2`). Monaco, the terminal, diffs, logs, code blocks, and keycaps use `--font-code`. Do not put Allo on code surfaces or mono on interface text.
3. Search `src/ui` for a primitive. Use it, or extend it when a state or variant is genuinely missing.
4. Read colors, type, spacing, radius, motion, and z-index from `--app-*` and global scale tokens. Never add `--settings-*`, `--macos-*`, `--bw-*`, or local `--theme-*` palettes.
5. Keep plugin-facing classes: `.action-button`, `.icon-button`, `.arc-plugin-*`, `.arc-dialog*`, `.arc-select*`.
6. Run `npm run check:ui`, then `npm run build`. Open `http://localhost:1420/?ui` with `npm run dev` to see every primitive and state.

## Docs in the repo

| File | Purpose |
| --- | --- |
| `README.md` | User-facing overview, shortcuts, install, plugin import |
| `PLUGIN_API.md` | Full plugin API reference (keep in sync when changing the plugin API) |
| `DESIGN_SYSTEM.md` | Token contract, primitive catalog, patterns, gallery URL, and UI checklist |
| `ARC_AGENT_KIT.md` | Agent-facing contract for the Build tab wizard (plugin + theme generation, install handshake). Keep in sync with plugin and theme formats |
| `research/webview-panel.md` | Research notes for the web preview feature, including Linux child-webview limits |
| `graphify-out/GRAPH_REPORT.md` | Generated knowledge graph report; see the graphify section below |

## Release process

1. Bump version in all three files (`package.json`, `tauri.conf.json`, `Cargo.toml`) to match.
2. Stable release: tag on `main` as `vX.Y.Z`. Pre-release: use a hyphenated tag such as `vX.Y.Z-beta.1`; the workflow requires it on the `pre-release` branch.
3. `.github/workflows/release.yml` builds Linux (deb/rpm/AppImage), Windows (msi/nsis), macOS (universal dmg) and publishes a GitHub Release with generated notes.
4. Hyphenated releases also update the `beta` release pointer used by the Beta update channel.

## graphify

This project has a knowledge graph at graphify-out/ with god nodes, community structure, and cross-file relationships.

When the user types `/graphify`, use the installed graphify skill or instructions before doing anything else.

Rules:
- When graphify-out/graph.json exists, run `graphify query "<question>"` before your first grep, search or source-file read for a codebase question, and put this rule in every subagent prompt that explores code. Read raw files only for lines the graph or an earlier read already located. Use `graphify path "<A>" "<B>"` for relationships and `graphify explain "<concept>"` for focused concepts. When the answer is under a Markdown heading, `graphify section "<heading>"` prints that section's text, so the .md need not be opened. These return a scoped subgraph, usually much smaller than GRAPH_REPORT.md or raw grep output.
- Dirty graphify-out/ files are expected after hooks or incremental updates; dirty graph files are not a reason to skip graphify. Only skip graphify if the task is about stale or incorrect graph output, or the user explicitly says not to use it.
- If graphify-out/wiki/index.md exists, use it for broad navigation instead of raw source browsing.
- Read graphify-out/GRAPH_REPORT.md only for broad architecture review or when query/path/explain do not surface enough context.
- After modifying code, run `graphify update .` to keep the graph current (AST-only, no API cost).
- A committed graphify-out/graph.json is rewritten whole on every build, so a large diff to it in a pull request is expected. Do not flag it as churn or suggest skipping the graph rebuild or its hooks.
