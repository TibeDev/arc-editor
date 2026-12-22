---
status: done
updated: 2026-12-22
---

# Run and debug tooling

> Archived 2026-12-22. The code is the source of truth; this plan is history.

## Goal

- Make running code one click: run the active JS/TS file or a `package.json` script in a terminal tab, with a script picker when no runnable file is open.
- Make debugging approachable for beginners: F5 debugs the active file or an npm script, breakpoints are a gutter click or F9, and one Run & Debug panel shows configs, breakpoints, call stack, and variables.
- Ship a built-in Node/TS debugger that works out of the box through Node's own inspector protocol, packaged as a built-in plugin. Other languages are supported by installed plugins that register DAP adapters.
- Debug sessions are owned by the Rust core. Plugins and UI both go through the core.

## Scope and non-goals

In scope:

- Rust debug engine in `src-tauri/src/debug/` with two protocols: `node-inspector` (Chrome DevTools Protocol over Node's inspector WebSocket) and `dap` (Debug Adapter Protocol over stdio, Content-Length framing).
- Built-in plugin `plugins/debug-node/` registering the `node` adapter (`protocol: "node-inspector"`).
- Plugin API change: `api.debug.registerAdapter(type, factory)` returns an adapter descriptor; `api.debug.start` delegates to core. `PLUGIN_API.md` updated.
- Run button in the editor footer toolbar: runs active JS/TS file first, otherwise shows the package.json script picker. Scripts appear in a menu/dropdown; every run opens a terminal tab with the command typed in.
- Internal editor tabs: `internal:run-debug` (Run & Debug panel) and `internal:debug-console` (Debug Console).
- Run & Debug panel: configurations (auto + `.arc/launch.json`), breakpoints, call stack, variables.
- Debug Console tab: program stdout/stderr, adapter messages, eval prompt at bottom.
- Draggable floating debug toolbar: continue/pause, step over, step into, step out, restart, stop. Visible only while a session is active. Position saved in app settings.
- Gutter breakpoint click + F9, persisted per workspace in app data, applied live.
- `.arc/launch.json` (own format, JSON) plus ephemeral auto-detected configs; auto configs are never written to disk; edit creates/opens `.arc/launch.json`.
- New settings: `debugAutoOpenConsole` (default `true`), `debugToolbarX` / `debugToolbarY` (defaults `-1`, meaning auto bottom-center).
- VSCode keybindings: F5 start/continue, Shift+F5 stop, Ctrl+Shift+F5 restart, F9 breakpoint, F10 step over, F11 step into, Shift+F11 step out.
- Debug targets in v1: active JS/TS file (`node --inspect-brk=127.0.0.1:0 <file>`) and npm/node project scripts (`NODE_OPTIONS=--inspect-brk=127.0.0.1:0` on the spawned package manager command).

Non-goals for v1:

- Watch expressions, conditional breakpoints, hit counts, logpoints.
- Attach to an already running process.
- Program stdin in the Debug Console (eval prompt only).
- Multiple simultaneous sessions (a new start stops the active session first).
- Remote Development or Arc Mobile UI. Debug stays desktop-only; no RPC methods.
- Source maps / transformed TypeScript. Breakpoints in `.ts` rely on Node's type stripping preserving lines; Node ≥ 22.6 required. Transformed syntax (enums, namespaces, decorators, JSX, `.tsx`) errors in the Debug Console with Node's own message.
- Bundling a DAP adapter. DAP adapters come from installed plugins.

## Findings

Verified 2026-12-22 in worktree `feature/run-debug`:

- **Terminal** (`src-tauri/src/terminal.rs`, `src/components/TerminalView.tsx`): rioterm + PTY. `terminal_spawn(id, cwd, command)` types `command` into an interactive shell after spawn (line ~170-177). `useTerminalsAndPreviews.openTerminal(command?, title?, cwd?, groupId?)` opens a terminal tab. No changes needed for Run; call `openTerminal`.
- **Panels are editor tabs** (`src/app/constants.ts`, `src/app/tabs.ts`, `src/app/EditorPane.tsx`). Internal tabs are listed in `TAB_DEFINITIONS` with label/icon/restorable and rendered in `EditorPane` from React nodes passed in from `App.tsx` (e.g. `issuesPanel`, `pluginPanel`). ThemeMaker (`src/components/ThemeMaker.css`) is a separate fixed overlay, not a panel.
- **Toolbar** (`src/App.tsx` `toolbarItems`, around lines 2122-2278): reorderable buttons rendered into `.editor-footer` by `EditorArea`, stored order in `localStorage` key `arc.toolbar-order`. `.plugin-status-bar` sits above the footer.
- **Monaco** (`src/app/EditorPane.tsx` lines ~230-330, `src/lib/monaco.ts`, `src/app/monacoOptions.ts`): single editor instance per mounted pane created with `editorOptionsFor(...)`; existing `editor.addCommand` calls for F12/F2 etc. No `glyphMargin` set, no decorations, no breakpoint code. Models keyed by workspace-relative-ish path with `modelUri`. `editorViews` ref in `useEditorLayout` maps path → group → editor.
- **Settings** (`src/lib/settings.ts`): `AppSettings`, `SETTING_RULES` (`bool` / `num(min,max)` / `oneOf` / `str` / `strArray`), `SETTINGS_LIMITS`, `DEFAULT_SETTINGS`, `APP_SETTINGS_VERSION = 15`, persisted in `localStorage`. Settings UI index near top of `src/components/SettingsPanel.tsx`. Root `AGENTS.md` and `src/lib/AGENTS.md` mention the version number and `check-docs` enforces it.
- **Plugin debug stub** (`src/lib/pluginRuntime.ts` lines ~2732-2795, `PLUGIN_API.md` lines ~819-860): `api.debug.registerAdapter(type, factory)`, `start`, `stop`, `getActiveSession`, `onSessionChanged` exist. The stub spawns a DAP process in JS, sends `initialize` + `launch`, only forwards stderr as `debug:output`, and has no core UI. `api.tasks` and `api.tests` are similar stubs.
- **Built-in plugins** (`src/lib/pluginRuntime.ts` lines 88-90, `src/lib/AGENTS.md`): loaded from repo root `plugins/*/plugin.json` + `main.js` via `import.meta.glob`; seeded into plugins dir; self-contained ES modules with no bare imports. There are no built-in plugins today; `plugins/` does not exist yet.
- **Rust process helpers** (`src-tauri/src/process.rs`): `process::prepare_command` (process group / Windows job), `process::external_command` (PATH via `toolpath`), `ProcessManager::register(label, pid)`; `plugin_process_spawn` lives in `src-tauri/src/plugin/process.rs` and uses these. Event emission pattern: `app.emit("name", payload)` (`src-tauri/src/terminal.rs`).
- **Dependencies** (`src-tauri/Cargo.toml`, `Cargo.lock`): `axum` with `ws` pulls `tokio-tungstenite 0.29.0`; add direct `tokio-tungstenite = "0.29"` (already in lockfile, plus `futures-util`, `tokio`, `sha2`, `serde_json` present). No new npm dependencies.
- **Shortcuts** (`src/lib/shortcuts.ts`, `src/app/hooks/useKeyboard.ts`): parser supports `f5`, `f9`, etc. F5/F9/F10/F11 unused today. `useKeyboard` is the global key handler; Monaco editor commands handle keys while the editor is focused.
- **Commands** (`src/app/hooks/useCommandPalette.ts`): `appCommands` list rendered with plugin commands; add run/debug entries there.

## Decisions

1. **Rust core owns debug sessions.** Protocol I/O, process lifecycle, breakpoint store, and session state live in Rust; UI and plugins call Tauri commands. Reason: toolbar, breakpoints, and stepping then work for any adapter, and child processes join `ProcessManager` shutdown. Rejected: keeping session logic in plugin JS (ties UI to each plugin).
2. **Two protocols behind one interface.** `node-inspector` for built-in Node/TS (no adapter download, Node ships the inspector); `dap` for language plugins. Adapter descriptor carries `protocol`. Rejected: DAP-only (needs bundling `js-debug`).
3. **Built-in plugin packaging.** `plugins/debug-node/` registers the `node` adapter exactly like an installed plugin. If disabled/uninstalled, Node debugging disappears and configs with `type: "node"` show "install/enable the Node Debugger plugin".
4. **Run uses terminal tabs.** No new runner engine. `openTerminal` gets the command.
5. **Debug Console and Run & Debug are editor tabs.** They can be moved between split groups like Terminal/Settings. Not restored on startup (`restorable: false`).
6. **`.arc/launch.json`, not `.vscode`.** VSCode-like shape (`version`, `configurations`) with a documented subset. Auto configs are ephemeral in the panel.
7. **Breakpoints in app data.** Not a workspace file. Per-workspace JSON in app data keyed by workspace path hash.
8. **Auto-open is a setting.** `debugAutoOpenConsole` defaults on; controls opening the Debug Console tab on session start. Run & Debug panel never opens automatically.
9. **Toolbar is a draggable overlay, session-only.** Position in `debugToolbarX`/`debugToolbarY` settings.
10. **Plugin API shape extends the existing stub names.** `registerAdapter`/`start`/`stop`/`getActiveSession`/`onSessionChanged` stay; adapters are resolved by plain `type` across enabled plugins; raw `debug_*` invokes are blocked for plugins (they use `api.debug`).

## Interfaces

### Rust (`src-tauri/src/debug/`)

Files: `mod.rs` (commands, state, events), `session.rs` (shared session model + request dispatch), `dap.rs`, `node.rs`, `breakpoints.rs`.

State: `DebugState(Mutex<DebugSessions>)`, `DebugSessions { active: HashMap<String, Arc<DebugSession>> }`, `DebugSession` holds protocol boxed trait object, stored `StartRequest` for restart, latest breakpoints per source, target pid/managed id. `Drop` kills children like `TerminalState`.

Commands (registered in `lib.rs` `generate_handler!`, documented in `src-tauri/AGENTS.md`):

- `debug_start(app, state, processes, request: DebugStartRequest) -> Result<DebugSessionInfo, String>`
- `debug_stop(state, id: String) -> Result<(), String>`
- `debug_restart(app, state, processes, id: String) -> Result<(), String>`
- `debug_request(state, id: String, request: DebugClientRequest) -> Result<DebugResponse, String>`
- `debug_breakpoints_load(app, workspace: String) -> Result<Vec<SourceBreakpoints>, String>`
- `debug_breakpoints_save(app, workspace: String, breakpoints: Vec<SourceBreakpoints>) -> Result<(), String>`

`DebugStartRequest`:

```rust
struct DebugStartRequest {
  id: String,
  adapter: DebugAdapterSpec,      // protocol: "dap" | "node-inspector", command, args, cwd, env
  configuration: serde_json::Value,
  cwd: String,                    // workspace root
  breakpoints: Vec<SourceBreakpoints>,
}
struct SourceBreakpoints { source: String, lines: Vec<u32> } // source = absolute path
```

`DebugClientRequest` (tagged `type`): `continue`, `pause`, `stepOver`, `stepInto`, `stepOut`, `evaluate { expression, frameId? }`, `setBreakpoints { source, lines }`, `scopes { frameId }`, `variables { variablesReference }`, `resolveFrame { frameId }` (used by call stack/list variables selection). Returns `DebugResponse` enum: `evaluate { result, variablesReference }`, `scopes(Vec<Scope>)`, `variables(Vec<Variable>)`, or `ok`.

Data shapes (serialized camelCase): `StackFrame { id, name, source?, line, column }`, `Scope { name, variablesReference, expensive }`, `Variable { name, value, type?, variablesReference }`, `OutputLine` sent as `{ id, category: "stdout"|"stderr"|"console"|"telemetry", text }`.

Events (`app.emit`):

- `debug:state` `{ id, status: "starting"|"running"|"paused"|"stopped", exitCode? }`
- `debug:output` `{ id, category, text }`
- `debug:paused` `{ id, reason, description?, frames: StackFrame[] }`
- `debug:resumed` `{ id }`
- `debug:breakpoints` `{ id, verified: [{ source, line, verified }] }`

**Node inspector (`node.rs`)**: launch `node --inspect-brk=127.0.0.1:0` with `runtimeArgs` + `program` + `args`, or for `script` launch the package manager command (`npm`/`pnpm`/`yarn`/`bun` `run <script>` with `args`) with env `NODE_OPTIONS=--inspect-brk=127.0.0.1:0` appended (preserve existing `NODE_OPTIONS`). Use `process::external_command` + `prepare_command`, `Stdio::piped()` for stdin/stdout/stderr, register pid with `ProcessManager` label `debug:{id}`. Tee stderr to `debug:output` (category stderr) and scan for `Debugger listening on ws://(127\.0\.0\.1|localhost):(\d+)/...`; ignore further URLs. Connect with `tokio-tungstenite` on a Tokio task. Flow: `Runtime.enable`, `Debugger.enable`, `Runtime.runIfWaitingForDebugger`; apply breakpoints with `Debugger.setBreakpointByUrl { url: file://<abs>, lineNumber: line-1, columnNumber: 0 }`; on first connect call `Debugger.resume` if paused at entry? (only when launched with `--inspect-brk` start paused at entry as "paused" reason "entry" so the toolbar shows paused and F5 continues; Node stops before first line — map that paused event to running? Decide: treat initial break-on-start pause as `paused` with reason `"entry"` so the user sees the paused frame). Methods: `Debugger.paused` → fetch `Runtime.getProperties` lazily; stack frames map `callFrameId` → numeric `frameId`; scopes map `scopeChain[].object.objectId` → variablesReference; evaluate via `Debugger.evaluateOnCallFrame` (paused) or `Runtime.evaluate`; `Debugger.resume`/`stepOver`/`stepInto`/`stepOut`/`pause`; stop kills process tree via `ProcessManager::stop`; restart reuses stored request and re-applies breakpoints. Map paused reasons to DAP-like strings (`breakpoint`, `step`, `exception`, `entry`). Preview values from `value.description`, `value.value`, `preview.overflow`, use `unserializableValue` when present.

**DAP (`dap.rs`)**: spawn adapter `adapter.command` + `adapter.args` with cwd/env, piped stdio, registered in `ProcessManager`. Writer frames `Content-Length: <bytes>\r\n\r\n<json>`; reader thread parses headers case-insensitively and JSON bodies, dispatches responses to pending map and events. Sequence: `initialize` (adapterID = type, clientID `arc`, linesStartAt1 true, columnsStartAt1 true, pathFormat `path`, supportsRunInTerminalRequest false), wait response; send `setBreakpoints` per source and `setExceptionBreakpoints { filters: [] }` after `initialized` event (or before launch if no event arrives); send `launch` with configuration; on `initialized` event send `configurationDone` after launch response. Events: `stopped` → request `stackTrace` (threadId, startFrame 0, levels 50) → emit `debug:paused`; `continued` → `debug:resumed`; `output` → `debug:output` with category mapping (`stdout` default, `stderr`, `console`, `telemetry`); `terminated`/`exited` → stop and emit `debug:state` stopped. Requests: `continue { threadId }`, `next`, `stepIn`, `stepOut`, `pause`, `evaluate { expression, frameId?, context: "repl" }`, `scopes { frameId }`, `variables { variablesReference }`, `setBreakpoints { source: { path }, breakpoints: [{ line }] }`. Unknown reverse requests get an error response (`success: false`, message `"Unsupported request"`). On stop send `disconnect` (terminateDebuggee true) best-effort then kill via `ProcessManager`.

### Frontend (`src/lib/debug/`)

- `types.ts`: mirrored request/response/event types.
- `commands.ts`: typed `invoke` wrappers for the six commands + `listen` helpers for the events returning unlisten functions. Desktop-only guard using `isTauri()`.
- `launchConfig.ts`: parse/validate `.arc/launch.json`, substitute variables (`${workspaceFolder}`, `${file}`, `${fileBasename}`, `${fileBasenameNoExtension}`, `${fileDirname}`, `${relativeFile}`), build auto configs from active file + package.json scripts, produce terminal command strings for Run. Pure + unit tested.
- `breakpoints.ts`: pure helpers: toggle, serialize/group by file, merge verified state. Unit tested.
- `run.ts`: read `package.json` scripts; choose package manager from lockfiles (`pnpm-lock.yaml`, `yarn.lock`, `bun.lock`/`bun.lockb`, else `npm`); build script discovery list; pick active-file run command (`node <relative path>` for `.js/.mjs/.cjs/.ts/.mts/.cts`). Pure helpers unit tested.
- `store.ts`: pure reducer for session state (status, frames, selected frame, scopes/variables cache, output buffer capped at 5000 lines, verified breakpoints) so App hook and tests share logic.

`App.tsx` gets a new `useDebugController` hook (`src/app/hooks/useDebugController.ts`) composed like `useTerminalsAndPreviews`: owns breakpoints map, session state via reducer, adapter list from pluginRuntime, event subscriptions, actions (`runActiveFile`, `runScript`, `debugConfig`, `stop`, `restart`, `continueOrPause`, `stepOver/Into/Out`, `evaluate`, `toggleBreakpoint`, `selectFrame`, `expandVariable`, `loadBreakpoints`/save debounce, `refreshConfigs`). Console/panel components are presentational.

### Plugin runtime and built-in plugin

- `src/lib/pluginRuntime.ts`: `PluginDebugAdapterDescriptor { protocol?: "dap" | "node-inspector"; label?: string; command?: string; args?: string[]; cwd?: string; env?: Record<string,string>; extensions?: string[] }`; `registerAdapter(type, factory)` stores descriptor under plain `type` for the plugin, validates required fields per protocol (`dap` needs `command`), and exposes the registered list via return value `debugAdapters` (state like `panels`/`commands`) for the debug hook. `api.debug.start/stop/getActiveSession/onSessionChanged` call core: `start` resolves adapter descriptor and invokes `debug_start` with generated id; `onSessionChanged` subscribes to core `debug:state` events. Remove the old in-JS spawn branch. Update `PLUGIN_API.md` (`debug` section + denylist note) and add `debug_` to `BLOCKED_PREFIXES` in `src/lib/pluginInvoke.ts` + `pluginInvoke.test.ts`.
- `plugins/debug-node/plugin.json`: `{ id: "debug-node", name: "Node Debugger", version: "1.0.0", description: "Run and debug Node.js and TypeScript files.", main: "main.js", icon: "icon.svg", tags: ["debugger", "node", "javascript", "typescript"] }`; `plugins/debug-node/icon.svg` simple bug/play glyph using `currentColor`; `plugins/debug-node/main.js` ES module `export function activate(api) { api.debug.registerAdapter("node", () => ({ protocol: "node-inspector", label: "Node.js", extensions: [".js", ".mjs", ".cjs", ".ts", ".mts", ".cts"] })); return () => {}; }`.

### UI

- `src/app/constants.ts`: add `RUN_DEBUG_TAB_KEY = "internal:run-debug"`, `DEBUG_CONSOLE_TAB_KEY = "internal:debug-console"`.
- `src/app/tabs.ts` + `src/app/TabIcon.tsx`: add entries (labels "Run & Debug", "Debug Console"; icons `run-debug` → lucide `Bug`, `debug-console` → lucide `Terminal`; `restorable: false`).
- `src/app/EditorPane.tsx`: new props `runDebugPanel: ReactNode`, `debugConsolePanel: ReactNode`; render on active key like `issuesPanel`. New props for breakpoints: `breakpointLines: number[]` (for current file) and `onToggleBreakpointAt: (path, line) => void`, `onRevealLine` trigger. Create editor with `glyphMargin: true`; add `editor.onMouseDown` handling `GUTTER_GLYPH_MARGIN` and `GUTTER_LINE_NUMBERS` single left clicks → toggle at `target.position.lineNumber`; `editor.addCommand(monaco.KeyCode.F9, ...)`; add F5/Shift+F5/Ctrl+Shift+F5/F10/F11/Shift+F11 editor commands forwarding to debug actions. Decorations collection per editor for active file lines: glyph class `arc-breakpoint-glyph`, line class `arc-breakpoint-line`; update when lines or file change; dispose on unmount. Reveal-line: App calls a new method via `editorViews` ref (`setPosition` + `revealLineInCenter`) after opening the file; implement small helper in `App.tsx` where `editorViews` is available or via a `revealRequest` prop handled in `EditorPane` effect (`{ path, line, nonce }`).
- `src/app/hooks/useKeyboard.ts`: global handlers for F5/Shift+F5/Ctrl+Shift+F5/F9/F10/F11/Shift+F11 (skip when modifier mismatch) calling debug actions; F9 toggles breakpoint on the active file's current cursor line (use active editor from `editorViews` or last known cursor line per editor pane captured through existing selection callback). Desktop-only.
- `src/components/RunDebugPanel.tsx` + `.css`: editor tab body. Sections: Configurations (rows: name, source badge, Run play button when runnable, Debug bug button; launch config rows and auto rows; footer buttons "Edit .arc/launch.json", refresh), Breakpoints (file:line rows, remove button, click opens file and reveals line), Call Stack (paused frames, selected frame highlighted, click selects), Variables (scopes with collapsible variable tree; expands call `debug_request` variables). Empty/idle hints written for beginners, e.g. "Press F5 to debug the open file." Uses `src/ui` primitives (`Button`, `IconButton`, `EmptyState`, `Badge`) and `--app-*` tokens.
- `src/components/DebugConsole.tsx` + `.css`: monospace output list (`--font-code`), category styling (`stderr` error color), clear button, input row at bottom ("Evaluate expression…") with Enter calling evaluate on selected frame (or global when running); disabled with hint when no session. Autoscroll unless scrolled up.
- `src/components/DebugToolbar.tsx` + `.css`: fixed overlay (`position: fixed`, `z-index` token above content, below dialogs), visible when session active. Drag via pointer events on whole bar except buttons; clamp within viewport; persist on pointerup. Default position bottom-center above footer. Buttons with lucide icons, `title` with shortcut, `aria-label`, disabled states (e.g. pause disabled when paused; continue shows when paused). Pause button toggles continue/pause.
- `src/App.tsx`: wire hook, toolbar items "run" and "debug" (Run: play icon; click runs active file, else opens a small menu listing active-file/script items; use `.context-menu ui-menu` pattern; right-click or dedicated caret? Simplicity: click opens menu when no active runnable file, runs directly otherwise; a secondary menu trigger is the Run & Debug toolbar button `Bug` opening the panel). Debug button opens Run & Debug panel. Add command palette entries ("Run Active File", "Run npm Script…", "Debug Active File", "Open Run & Debug", "Open Debug Console", "Toggle Breakpoint", "Stop Debugging", "Restart Debugging"). On debug start call `showTab(DEBUG_CONSOLE_TAB_KEY)` when `settings.debugAutoOpenConsole`. Breakpoint load on workspace change, debounced save on change.
- `src/lib/settings.ts`: add `debugAutoOpenConsole: boolean`, `debugToolbarX: number`, `debugToolbarY: number` to `AppSettings`, `SETTING_RULES` (`bool`, `num(-10000, 10000)` x2), `DEFAULT_SETTINGS` (`true`, `-1`, `-1`), `SETTINGS_LIMITS` for toolbar range. Bump `APP_SETTINGS_VERSION` to `16` (per root `AGENTS.md`), update version mentions in root `AGENTS.md` and `src/lib/AGENTS.md`; `loadSettings` coercion comes from `SETTING_RULES` (verify existing loop handles new fields). Add settings panel search entries and controls in `src/components/SettingsPanel.tsx`: "Auto-open Debug Console" toggle, and a "Reset debug toolbar position" button (sets X/Y to -1) in the same section. `src/lib/settings.test.ts` coverage for validation.
- CSS: breakpoint glyph CSS in a small `src/app/EditorPane.css` or existing editor CSS file; use `--app-error`/theme tokens for red dot, no hardcoded hex.

### Breakpoint storage

Path: `<app_data_dir>/debug/breakpoints/<sha256(workspace) hex>.json`, written atomically (temp file + rename in same dir). JSON `{ "version": 1, "breakpoints": { "<workspace-relative path with forward slashes>": [3, 10] } }`. Ignore unknown version/keys safely (return empty on malformed with a logged warning, no crash). Workspace path canonicalized with `dunce::canonicalize`. Saves debounced 300 ms in the hook; flush on workspace switch/unmount.

### Run & Debug configs

`.arc/launch.json` format:

```json
{
  "version": "0.1.0",
  "configurations": [
    {
      "name": "Run app",
      "type": "node",
      "request": "launch",
      "program": "${workspaceFolder}/src/app.js",
      "args": [],
      "runtimeArgs": [],
      "cwd": "${workspaceFolder}",
      "env": {}
    }
  ]
}
```

- `program` (file launch) or `script` (package.json script, started with package manager) — mutually exclusive; missing both is an invalid row with inline error.
- Unknown `type` row renders disabled with "No debugger plugin for type <type>".
- Malformed JSON shows an inline error with a button to open the file.
- Auto configs: active file (supported extension) → `{ name: "Debug <filename>", type: "node", request: "launch", program }`; each package.json script → `{ name: "Debug <pm> <script>", type: "node", request: "launch", script }`. Auto rows only appear when the `node` adapter is registered.
- "Edit .arc/launch.json": if missing, create `.arc/launch.json` with `{ "version": "0.1.0", "configurations": [] }` via plugin-fs then open it (App file-open path). Re-read on save (existing file watcher / save flow: simplest is re-read when panel becomes active or after save event; add refresh on workspace file save if trivial).

## Phases

### Phase 1 — Settings and plugin API foundation

- Add the three settings, bump settings version to 16, update version mentions and SettingsPanel controls, settings tests.
- Extend `api.debug` adapter descriptor and expose `debugAdapters` from pluginRuntime; block `debug_` raw invokes for plugins; update `PLUGIN_API.md` and pluginInvoke tests.
- Done when: settings tests pass, plugin runtime tests cover adapter registration validation, `npm run lint`/tsc clean (no UI wiring yet).

### Phase 2 — Rust debug core

- Add `tokio-tungstenite = "0.29"` to `Cargo.toml`.
- Implement `src-tauri/src/debug/{mod.rs,session.rs,dap.rs,node.rs,breakpoints.rs}` with all commands and events; register in `lib.rs`; document commands in `src-tauri/AGENTS.md`.
- Unit tests: DAP framing parser/writer, inspector ws URL parser, breakpoint store round-trip + hash path, request serde tags, node launch arg builder.
- Done when: `cargo test` passes for the new module and `cargo clippy`/fmt clean; a manual quick check with `node --inspect-brk` is not required yet.

### Phase 3 — Frontend debug library and built-in Node plugin

- Add `src/lib/debug/{types,commands,launchConfig,breakpoints,run,store}.ts` with Vitest tests for parsing, substitution, run item building, reducer, breakpoint grouping.
- Add `plugins/debug-node/{plugin.json,main.js,icon.svg}`.
- Done when: Vitest suite passes for new pure modules; plugin manifest imports via existing builtin glob (verify with a pluginRuntime test or build).

### Phase 4 — Editor integration

- Breakpoint gutter click, F9, decorations, reveal-line, Monaco keybindings, global keybindings, `useDebugController` hook wiring, workspace breakpoint load/save.
- Done when: breakpoints toggle by mouse/keyboard, persist across workspace reload, and editor keybindings do not break existing F2/F12 behavior.

### Phase 5 — UI surfaces

- `RunDebugPanel`, `DebugConsole`, `DebugToolbar` (drag + saved position), toolbar Run/Debug buttons, command palette entries, auto-open console setting behavior, `EditorPane`/`EditorArea`/`App.tsx` wiring, CSS with tokens/primitives.
- Done when: manual run/debug flow works end to end on a small Node script: F5 pauses on breakpoint, steps, variables show, evaluate works, restart/stop work, toolbar drag position persists, console tab opens per setting.

### Phase 6 — Polish, docs, verification

- Update `README.md` shortcuts section (and AGENTS/PLUGIN_API where touched), ensure `scripts/check-docs.mjs` passes, review UI copy per `docs/design/copy.md`.
- Run `npm run verify` and fix all failures.
- Done when: `npm run verify` passes and manual checks from Verification pass.

## Verification

- `npm run verify` (runs tsc, oxlint, vitest, check-ui, check-docs, both builds, bundle check, cargo fmt/clippy/test).
- Manual with a temp Node project (outside repo, e.g. `/tmp/arc-debug-fixture`):
  - `app.js` with a function and a `package.json` containing scripts: Run button runs active file in terminal; script picker runs `npm run <script>`; F5 on `app.js` pauses at breakpoint, call stack + variables populate, Debug Console shows stdout, eval prompt returns values, step over/into/out work, restart re-pauses, stop ends session and hides toolbar.
  - Toggle breakpoints with gutter click and F9, reload workspace, verify restored.
  - Drag toolbar, restart app, verify position persisted; toggle `debugAutoOpenConsole` off and verify console tab does not auto-open.
  - `.arc/launch.json` config with `program`, one with `script`, one invalid row; verify panel rows and errors.
  - Disable Node Debugger plugin and verify configs show the missing-plugin state.
- UI check (if approved): screenshot Run & Debug panel, Debug Console, floating toolbar, breakpoint gutter, settings section.

## Risks and mitigations

- **Node script inspection URL**: npm/pnpm wrappers may print prefixes or spawn multiple node processes; parse the first `Debugger listening on ws://...`, stream raw stderr untouched, ignore later URLs (documented single-process limitation).
- **Startup entry pause**: `--inspect-brk` pauses before the first line; surface as `paused` with reason `entry` so the user is never stuck wondering. If this is confusing during implementation, report as a deviation.
- **DAP adapter variance**: adapters differ on `initialized` timing; send breakpoints/`configurationDone` on the `initialized` event with a launch-response fallback; unsupported reverse requests answered with error.
- **IPC flood from stdout**: batch/debounce `debug:output` events in Rust (flush every ~50 ms or chunk threshold) and cap frontend buffer.
- **Process cleanup**: always stop through `ProcessManager` (process group / Windows job) so stopping a dev server kills children; stop session on app shutdown via `ProcessManager`.
- **Security**: inspector binds `127.0.0.1` only; never log env values; plugin adapter command comes only from enabled plugins (same trust model as the rest of the plugin runtime).
- **Monaco decorations**: stash and dispose the decorations collection on model/file change to avoid leaks.
- **Windows paths**: convert absolute paths to `file:///` URLs with forward slashes for `setBreakpointByUrl`; store workspace-relative breakpoints with forward slashes.
- **TS limitations**: plain Node runs `.ts` only by type stripping; errors surfaced in Debug Console, not swallowed.

## Assumptions

- `SETTING_RULES` loop in `src/lib/settings.ts` covers new fields automatically (arc-setting skill says to add rules; verify during Phase 1).
- `plugins/` directory at repo root is picked up by existing `import.meta.glob` in `package.json`/Vite without config changes; if the build ignores it, adjust the glob/build inclusion rather than hard-code `main.js` text.
- Existing `editorViews` ref can be used to read cursor line for F9 and to reveal lines.
- Package manager detection by lockfile is acceptable for v1 script debugging; default `npm`.

## Outcome

Shipped all six phases:

- Rust debug core in `src-tauri/src/debug/` with `node-inspector` (Chrome DevTools Protocol over Node's inspector WebSocket, batched output) and `dap` (Content-Length framing over stdio) protocols, session/restart/breakpoint storage, six commands registered in `lib.rs`, and unit tests for framing, URL parsing, launch args, serde tags, and breakpoint storage.
- Built-in `plugins/debug-node/` adapter, plugin API `api.debug` core delegation, plain-type adapter registry exposed as `debugAdapters`, and `debug_*` invoke denylist with docs/tests.
- Frontend debug library in `src/lib/debug/` (types, commands, launch config parsing/substitution, breakpoint helpers, run helpers, capped session reducer) with Vitest coverage.
- Editor integration: gutter/F9 breakpoints with decorations, reveal-line requests, Monaco and global debug keybindings, session/breakpoint persistence via `useDebugController`, and settings version `16`.
- UI surfaces: Run & Debug panel, Debug Console, draggable persisted Debug Toolbar, toolbar Run/Debug buttons with script menu, command palette entries, settings controls, and preview surfaces/fixtures.
- `npm run verify` passes; headless UI check passed for the panel, console, toolbar, breakpoint gutter, and settings section with no console errors.

Small deviations from the plan:

- Managed process ids live on each protocol (with commands stopping through the shared `ProcessManager`); `DebugResponse::Scopes`/`Variables`/`Evaluate` use struct-variant fields on the wire (`{"type":"scopes","scopes":[...]}`), matching the frontend types.
- DAP `initialize` also advertises `supportsConfigurationDoneRequest: true` so adapters accept `configurationDone`.
- Launch configurations accept optional `packageManager` for `script` targets (auto configs set it; Rust falls back to lockfile detection).
- Reveal-line uses a `revealRequest` prop handled in `EditorPane` instead of a helper in `App.tsx`.
- The Debug Console reducer keeps partial output lines and caps the buffer at 5000 lines.

Manual end-to-end verification with a real Node debug session in `tauri dev` was not run in this isolated worktree; the Rust CLI/server pieces and headless UI surfaces are verified by tests and screenshots.
