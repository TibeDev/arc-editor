---
status: in-progress
updated: 2026-12-07
---

# Arc Assistant robot plugin

## Goal

Ship a cute, eye-only robot assistant as a bundled Arc plugin. It floats above the editor, can be dragged anywhere, answers questions, explains or edits the current selection, accepts speech input, and can control Arc through permissioned tools. It uses the provider the user already runs in Agents, so a Claude, Codex, Cursor, Grok, or OpenCode subscription works without a second login.

User-visible behaviour:

- `Ctrl+Alt+A` summons the robot and opens a quick chat prompt. `Ctrl+Alt+S` starts a speech prompt.
- Select text, then ask the robot what it is, what it does, or how to change it. Every edit is shown as a diff before it applies.
- Ask the robot to open a file, create a folder, change the theme, run a terminal command, start an Agents chat, and similar Arc actions. Each capability has its own permission.
- When speech confirmation is on, the transcript appears in an editable box; the robot sends only after the user confirms.
- The robot remembers where the user put it. It blinks, looks around, listens, thinks, and speaks with eye animations only. No mouth.
- If a request is ambiguous, the robot asks a short question instead of guessing.

## Scope and non-goals

In scope:

- Desktop Arc main window only.
- One bundled built-in plugin at `plugins/arc-assistant/`.
- Brain: an Agents thread created and owned by the plugin, using an existing Agents provider instance. Provider authentication remains the provider CLI login the user already has.
- Provider support: every protocol provider that Arc can send to (OpenCode, Codex, Claude, Cursor, Grok, Antigravity, Muse Code, Pi). Terminal providers FreePi and Freebuff are excluded because Rust refuses programmatic sends to them.
- Arc control through an MCP tool bridge exposed by the plugin. Read-only tools work by default; write, terminal, settings, theme, and Agents tools ask first unless the user grants them.
- Speech input through the existing local speech-to-text engine.
- Settings in the Settings panel through the plugin configuration API, plus a small robot settings panel for provider and model selection.
- Persisted robot position, per-workspace assistant thread, and permission choices.

Non-goals (later):

- Direct provider API keys or token billing. V1 uses the Agents provider path only.
- Local models. The provider/model selector leaves room for a future local provider, but no local runtime is added.
- Remote SPA, arc-mobile, and the browser preview harness.
- Wake word, always-on listening, spoken replies (TTS), or a microphone permission flow beyond the existing speech settings.
- Pointing at file-tree items, terminal output, or preview pixels. V1 points at the editor: cursor, selection, and visible lines.
- Hiding assistant threads from the Agents tab. They appear there like any other chat.
- A sandbox for plugins. Arc plugins already run with broad access; this plan adds explicit permissions inside the assistant, not a security boundary against the plugin itself.

## Findings

Verified 2026-12-07 against the working tree:

- There is no `plugins/` directory yet, but `src/lib/pluginRuntime.ts:75-77` eagerly globs `../../plugins/*/plugin.json`, `main.js`, and `icon.svg`. Built-ins are seeded from those files, so a new folder is enough to ship the assistant.
- The plugin API already covers app control (`api.app`), workspace files (`api.files`), editor context and edits (`api.editor`), terminals (`api.terminal`), settings and themes (`api.settings`, `api.themes`), dialogs, window control, commands, keybindings, panels, context menus, storage, Monaco, and MCP exposure. `PLUGIN_API.md` documents all of it.
- Plugins mount panels as editor tabs (`api.ui.registerPanel`), but they share the main window's DOM. The runtime itself appends fixed elements to the document for its own dialogs (`arc-plugin-overlay`, z-index `var(--z-plugin-overlay, 120)` in `src/styles/pluginExtensions.css:34`). A fixed, body-level overlay is therefore possible without new UI API; it only needs cleanup on deactivate.
- The plugin API has no Agents namespace. `PLUGIN_API.md` lists no `api.agents`. An assistant cannot create, send to, or subscribe to an Agents thread today.
- The plugin API has no speech namespace. `PLUGIN_API.md:322` blocks every `stt_` command in `api.invoke` because speech uses the microphone. The engine and settings exist in `src/lib/stt.ts`, `src/lib/sttCommands.ts`, and `src-tauri/src/stt/`, with `APP_SETTINGS_VERSION = 13` and `agentSpeechToText*` settings.
- Agents commands are registered in `src-tauri/src/lib.rs:261-297`. `src/lib/agents/api.ts` wraps them, and `subscribeAgents` already listens to `agent://item-updated`, `agent://run-updated`, approvals, questions, and related events. A plugin wrapper can reuse this code directly.
- `agent_thread_create` requires a trusted project and refuses a new thread while the project already has an empty chat (`src-tauri/src/agent/manager/commands.rs:210-236`). `agent_thread_send` requires the provider runtime to be running (`src-tauri/src/agent/manager/commands.rs:575-647`).
- Each protocol provider starts its own chat session. ACP passes an empty MCP list today: `client.request("session/new", json!({ "cwd": project, "mcpServers": [] }))` at `src-tauri/src/agent/manager/runtime/acp.rs:732`. Codex builds a `thread/start` body at `src-tauri/src/agent/manager/runtime/codex.rs:790-797`. OpenCode creates a session with a body at `src-tauri/src/agent/opencode.rs:172-211` and runs one server process per provider (`src-tauri/src/agent/provider_process.rs`).
- Arc already hosts an MCP streamable-HTTP server in the frontend when a plugin exposes a tool (`src/lib/pluginRuntime.ts:4451-4593`). `api.mcp.getExposure()` returns `serverUrl` and an `authorization` header. Exposed tool names are namespaced as `<pluginId>:<name>`.
- `api.editor.getContext()` returns path, language, cursor, selection, selections, dirty, focused, and visible ranges. `api.editor.applyEdits`, `applyWorkspaceEdit`, `openDiff`, and `revealRange` exist. A selection-edit flow can capture the selection and apply an edit with an expected version.
- The editor has no plugin-facing context menu. The only plugin context menu is the file-tree menu in `src/App.tsx:6199-6318`. "Ask about selection" can ship as a keyboard command first; a Monaco action needs a small new API.
- Settings can render plugin configuration automatically. `PluginConfigurationSchema` supports booleans, strings, numbers, enums, and JSON, rendered by `SettingsPanel.tsx:1216-1219`. Provider ids are dynamic, so provider and model selection belong in a custom plugin panel, not in a static enum.
- `openAgentsPanel` exists at `src/App.tsx:2571`, and `AgentsWorkspace` renders at `src/App.tsx:5326`. There is no plugin API to open it on a specific thread.
- Provider approvals are already modelled as `AgentApproval`, and questions as `AgentQuestion`, in `src/lib/agents/types.ts`. A supervised thread surfaces exactly the confirmations the assistant needs.
- Body depth options (layered CSS fake vs WebGL vs sprite turntable) are researched in `research/arc-assistant-3d.md`.

## Decisions

- **Brain.** Use an Agents thread with an existing provider instance. Reuse provider login, streaming, model list, approvals, questions, and persistence. Reject direct API keys in v1: they cannot use a subscription, and they duplicate the provider clients Rust already owns.
- **Packaging.** Bundled built-in plugin under `plugins/arc-assistant/`. It is seeded like other built-ins, can register a floating overlay, and needs no marketplace install.
- **Core API additions instead of raw `api.invoke`.** Add `api.agents` and `api.speech` wrappers in `src/lib/pluginRuntime.ts`. Wrappers filter events to the plugin's own thread and keep the microphone and Agents surfaces explicit. Do not unblock `stt_*` or expose every Agents command through `api.invoke`.
- **Thread ownership.** The plugin creates one assistant thread per project and stores only the thread id. It subscribes only to that thread. If the user deletes it, the plugin creates a new one on the next prompt.
- **Instructions.** Store a short assistant instruction block on the thread and prepend it to outgoing provider text, not to the visible transcript. This avoids a fake first user message in the Agents tab. The field is plain text, never a secret.
- **Tools.** Expose Arc actions as MCP tools through the existing Arc MCP server. ACP receives the server per session through `session/new`. Codex and OpenCode receive it through provider-process configuration because their APIs do not expose a reliable per-session MCP list in the current code. That means Arc tools are visible to other chats on the same running provider while the assistant is active; permission checks still gate every action, and the limitation is documented.
- **No secrets in JSON.** The MCP bearer token stays in frontend memory and in the agent manager's memory only. Thread records store the instruction text, not the URL token or headers. The plugin re-registers its exposure and re-applies the server after every app start or provider restart.
- **Speech.** Add `api.speech` that reuses `sttApi` and the user's existing speech settings. The assistant does not download models or choose a model; it reports when speech is disabled or the model is missing and links to Settings. The "confirm speech before sending" toggle lives in plugin configuration.
- **Selection edits.** Always show a diff card with Apply and Cancel. Apply with `expectedVersion` so an edit made after the request is rejected instead of overwritten.
- **Permissions.** Capability-based, default read-only:
  - `read` — editor context, file reads, searches. Allowed.
  - `edit` — file writes, creates, renames, deletes, editor replacements. Ask first by default.
  - `terminal` — run commands in the integrated terminal. Ask first by default.
  - `arc` — themes, settings, panels, previews, notifications. Ask first by default.
  - `agents` — create chats, send messages, open Agents. Ask first by default.
  - `speech` — microphone. Disabled until the user turns on speech and grants the assistant use.
  Each permission has "ask every time" and "always allow"; no permission defaults to always allow except read.
- **Provider defaults.** Use the provider selected in the assistant settings; if none is selected, use the active Agents provider. Use the provider's default model unless the user picks one. Keep the thread in supervised mode unless the user changes it.
- **Shortcuts.** Defaults are `Ctrl+Alt+A` for chat and `Ctrl+Alt+S` for speech. No Arc shortcut currently uses `Ctrl+Alt`. Both are registered as plugin commands, so they appear in the command palette and can be changed later.
- **Character.** Eye-only robot, inspired by the reference images but not copied: a rounded, softly asymmetric body, a dark glass face panel, two expressive rounded-rectangle eyes. No mouth. Eyes convey idle, listen, think, speak, error, and sleep. Use theme accent colors and CSS transforms; respect `prefers-reduced-motion`.
- **Overlay.** Append one fixed root to `document.body`; root uses `pointer-events: none`, the robot and chat use `pointer-events: auto`. Z-index below Arc's plugin dialogs but above editor chrome. Drag with pointer capture, clamp to the window, persist in `api.storage`, recenter on double-click. Hide the robot while the plugin is disabled.
- **Workspace requirement.** An Agents thread needs a trusted project. The assistant requires an open workspace. Without one, the robot shows "Open a folder to chat" with an Open Folder action. This keeps v1 honest rather than inventing a workspace.
- **No local models in v1.** Provider selection is an id plus model id, so a local provider can be added later without changing the assistant UI.

## Architecture

```
user shortcut / selection / speech
            |
            v
plugins/arc-assistant/main.js  (overlay, robot, chat)
   |         |             |
   |         |             +--> api.speech  ---> src/lib/stt.ts / Rust STT
   |         +--> api.agents (new) ---> src/lib/agents/api.ts ---> Rust AgentManager
   |                                                                 |
   |                                                    Agents thread (provider CLI)
   |                                                                 |
   +--> api.mcp.exposeTool (new tools) <---- MCP HTTP ---- provider MCP client
                     |
                     v
              api.files / api.editor / api.themes / api.settings / api.terminal
```

### New plugin API: `api.agents`

```js
const providers = await api.agents.providers();
const models = await api.agents.models(providerId);
const thread = await api.agents.create({
  projectId,              // current Agents project; the plugin resolves or asks
  providerInstanceId,
  model,
  instructions,           // assistant role text, stored on the thread
  permissionMode: "supervised",
});
await api.agents.send(thread.id, text);
await api.agents.interrupt(thread.id);
const detail = await api.agents.detail(thread.id);
const stop = api.agents.subscribe(thread.id, {
  onItem, onRun, onApproval, onQuestion, onThread,
});
await api.agents.setMcpServers(thread.id, [{ name, url, headers }]); // memory only
await api.agents.startProvider(providerInstanceId);
api.app.openAgents(thread.id);
```

Rules:

- `subscribe` filters every Agents event by thread id. A plugin never sees another chat's items, approvals, questions, or runs unless it created or explicitly opened that thread.
- `setMcpServers` stores config in `AgentManager` memory keyed by thread. It is not written to thread JSON.
- Approvals and questions are answered through `api.agents.respondApproval` and `respondQuestion`, so the robot can show them in its own chat instead of forcing the user into the Agents tab.
- `api.agents` is available to every plugin, not only the assistant. The existing install consent and the plugin invoke denylist still apply. `agent_provider_detect` stays blocked.

### New plugin API: `api.speech`

```js
const status = await api.speech.status();     // enabled, model, installed, recording
const session = await api.speech.start({
  onPartial: (text) => {},
  onFinal: (text) => {},
  onError: (message) => {},
});
await session.stop();
await session.cancel();
```

The wrapper uses the `agentSpeechToText*` settings. It refuses when speech is disabled or no model is installed and returns a reason the robot can show.

### Thread additions

`AgentThread` gains two optional, persisted, non-secret fields:

- `instructions?: string` — prepended to provider payloads, not shown in transcript.
- `mcpServers?: McpServerRef[]` — persisted only if token-free; prefer the memory map for anything with headers.

`AgentManager` gains a memory map `thread_mcp_servers: HashMap<String, Vec<McpServerConfig>>`.

`McpServerConfig` shape:

```ts
{ name: string; type: "http"; url: string; headers?: Record<string, string> }
```

Accept at most 8 servers per thread, validate `http`/`https` and non-empty names, and never log headers.

### Provider injection

- **ACP** (`acp.rs`): build `session/new` with the thread's memory servers instead of `[]`. This is the primary, per-chat path.
- **Codex** (`codex.rs`): add the assistant server through `thread/start` config when the protocol accepts it. If the installed app-server rejects it, fall back to provider-process config and record the limitation.
- **OpenCode** (`opencode.rs`): add the Arc MCP entry to the provider process configuration and restart the provider when the entry changes. There is no per-session MCP list in the current code.
- **Terminal providers**: excluded; they never receive a thread.
- **Lifecycle**: when the plugin disables, clear the memory entries and restart the provider if it was carrying Arc tools.

### Arc MCP tools

Exposed names are namespaced by the plugin, for example `arc-assistant:arc_set_theme`. Each tool has a JSON input schema and returns text or structured JSON. The tool handler checks the matching permission, asks for approval when required, then calls the existing plugin API.

Read:

- `arc_context` — active file, language, cursor, selection text and range, visible ranges.
- `arc_read_file`, `arc_list_files`, `arc_search_text`, `arc_stat`.
- `arc_git_status`, `arc_git_diff`.
- `arc_list_themes`, `arc_list_agents`, `arc_list_agent_threads`.

Act:

- `arc_open_file`, `arc_open_at`, `arc_reveal_range`.
- `arc_apply_edit` — path, range or full text, expected version.
- `arc_create_file`, `arc_create_directory`, `arc_rename_file`, `arc_delete_file`.
- `arc_set_theme`, `arc_update_settings`.
- `arc_open_panel`, `arc_open_preview`, `arc_notify`.
- `arc_run_terminal` — command, cwd.
- `arc_ask_user` — question plus optional options; blocks the tool until the user answers.
- `arc_start_chat`, `arc_send_chat`, `arc_open_agents`.

Prompt rules:

- Use `arc_*` tools for Arc actions rather than guessing at UI state.
- Read before writing. Show the planned edit through the tool result, not by editing silently.
- Ask a short question when the target file, selection, or intent is ambiguous.
- Do not claim an action succeeded unless the tool result says it did.

## Phases

### Phase 0 — Protocol spike

- Build a throwaway plugin that appends a fixed element, exposes one test MCP tool, and prints its `serverUrl` and authorization.
- Prove one ACP provider (Claude) can call the tool through a manually configured `session/new` payload.
- Repeat for Codex and OpenCode, or record the exact protocol limitation and the fallback.
- Confirm the tool name with the plugin namespace is accepted by each provider.

Done when: each protocol provider either calls the test tool, or the plan records a verified fallback. Do not build the robot before this passes.

### Phase 0 results (2026-12-07)

Run headless against a dummy streamable-HTTP MCP server, without model turns:

- Claude (`@agentclientprotocol/claude-agent-acp` via npx), Cursor (`cursor-agent acp`), and Grok (`grok agent stdio`) report `mcpCapabilities.http: true`, accept `session/new` with `{ type: "http", name, url, headers: [{ name, value }] }`, connect with the bearer header, and call `initialize` and (Claude, Grok) `tools/list` at session start. Per-session injection is the primary path for every ACP driver.
- OpenCode 2.4.3 ignores a `mcp.<name>` entry in `OPENCODE_CONFIG_CONTENT` (2.x expects `mcp.servers`). It accepts a runtime add instead: `PUT /api/experimental/mcp/{name}?location[directory]=<project>` with `{ config: { type: "remote", url, headers } }` connects immediately and lists tools. This is per server process and directory, not per session, and needs no restart. 1.x uses the documented `POST /mcp` with `{ name, config }` (not verified locally).
- Codex is not installed on this machine. `thread/start` and `thread/resume` get a `config` override (`mcp_servers.<name>` with `url`, `http_headers`, `tool_timeout_sec`). If the app-server rejects it, Arc retries without it and records an info item, so the chat still works without Arc tools. Unverified.
- Tool names with `:` are invalid for the Anthropic and OpenAI tool-name pattern, so providers get a per-plugin endpoint `/mcp/plugin/<pluginId>` that lists only that plugin's tools with the `<pluginId>:` prefix removed. Providers then namespace by server name (`arc`).
- Not proven: an actual `tools/call` from a model turn (it spends the user's subscription). Manual check 8 in Verification covers it.
- The plugin HTTP bridge times out a reply after 30 s. Approval cards wait for the user, so the Arc MCP server opts into a longer reply timeout.

### Phase 1 — Plugin API bridges

- Add `api.agents` to `pluginRuntime.ts`: providers, models, create, send, interrupt, detail, subscribe, approvals, questions, provider start, MCP-server set, open Agents.
- Add `api.speech` using `sttApi` and the existing settings.
- Add `api.app.openAgents(threadId?)`.
- Add `api.editor.registerContextMenuItem` if the spike shows a Monaco action is needed; otherwise ship the keyboard command first.
- Keep the invoke denylist: add tests that `agent_provider_detect` and `stt_*` stay blocked through raw `api.invoke`.
- Track every listener and exposure so disabling the plugin removes it.

Done when: a test plugin can create an assistant thread, send a message, receive only that thread's items, answer a question, and start speech; `npm run verify` passes.

### Phase 2 — Rust thread fields and MCP injection

- Add `instructions` to the thread record with a serde default; include it in the provider payload for all runtimes.
- Add `agent_thread_mcp_set`, `agent_thread_mcp_clear`, and `agent_thread_set_instructions` commands. Register them in `lib.rs` and the remote RPC allowlist only if they are read/write-safe; default to desktop-only.
- Add the memory map and validation. Never persist headers or tokens.
- Inject servers into ACP `session/new`.
- Add Codex injection and the verified fallback.
- Add OpenCode config injection and provider restart when the entry changes.
- Clear the entries on plugin disable through the plugin lifecycle cleanup path.

Done when: Rust tests cover validation, memory-only storage, and payload building for all three protocols; no token appears in any JSON file or log.

### Phase 3 — Robot plugin shell

- Create `plugins/arc-assistant/plugin.json`, `main.js`, `icon.svg`, and any CSS asset. Keep `main.js` self-contained.
- Append the overlay root to `document.body`; fixed position, pointer-events split, theme tokens, cleanup on deactivate.
- Build the robot: body, glass face, two eyes, eye state machine, blink, look-at-cursor, listening pulse, thinking, speaking, error, sleep.
- Drag with pointer capture, window clamping, edge snap, persisted position, double-click recenter.
- Chat panel with header, transcript, tool activity rows, approval cards, question cards, composer, mic, send, stop, close.
- Use `api.themes.getColors()` and `api.themes.onChanged`; fall back to `--app-*` tokens.
- Add `prefers-reduced-motion` variants and an accessible name for the robot.

Done when: the robot floats above the editor, survives a reload in the same position, can be dragged and keyboard-opened, and does not block editing outside its own bounds.

### Phase 4 — Ask and selection flows

- Register `Ctrl+Alt+A` and `Ctrl+Alt+S` commands plus palette entries.
- Open the quick prompt with editor context attached: active file, language, cursor line, selection text, and line numbers.
- Add commands "Ask assistant about selection" and "Change selection with assistant".
- Capture the last active editor before focus moves to the overlay.
- Render assistant text with code blocks; keep tool calls visible but compact.
- For edits, show a diff card with Apply and Cancel; apply with `expectedVersion`.
- Ask a short clarifying question when no file is open or the selection is empty and the request implies one.

Done when: selecting a function and asking "what does this do" answers with that context; selecting code and asking "rename this to X" shows a diff and applies it once.

### Phase 5 — Speech flow

- Show the mic button only when speech is enabled and the model is installed; otherwise show a Settings link.
- Use push-to-talk or toggle from the existing app setting.
- Show partial text in a live strip; insert the final transcript into the composer.
- When "confirm speech before sending" is on, stop at an editable draft with Send and Cancel. When off, send the final transcript immediately.
- Handle no microphone, permission denied, missing model, engine failure, and cancel.
- Never write audio or transcript to disk.

Done when: both confirmation modes work, partial text is visible, cancel discards, and a failure shows a clear message instead of a stuck state.

### Phase 6 — Arc tools and permissions

- Expose the read tools first and wire them to `api.*`.
- Add act tools behind permission checks and approval cards.
- Add `arc_ask_user` mapped to a robot question card.
- Add Agents tools: start a chat, send a prompt, open the Agents tab on a thread.
- Add the permission matrix to plugin configuration: one row per capability with `ask` and `always` choices.
- Add an audit row in the chat for every tool call: name, target, outcome.
- Add system instructions that require reading before writing and asking when unsure.
- Validate paths against the workspace; reject traversal and absolute paths outside it.

Done when: the assistant can change the theme, create a file, start an Agents chat, and run a terminal command, each with the configured approval; denying an action returns a tool error and leaves Arc unchanged.

### Phase 7 — Settings, polish, docs, verification

- Add the assistant settings panel: provider, model, permission matrix, confirm-speech toggle, shortcut display, recenter button, reset chat.
- Add onboarding text on first open: pick a provider, explain that login happens in Agents, show the two shortcuts.
- Add the plugin configuration schema for booleans and permission enums.
- Update `PLUGIN_API.md` with `api.agents`, `api.speech`, `api.app.openAgents`, and the thread MCP limitation.
- Add a code comment for the provider-level MCP fallback with the `shortcut:` format.
- Run `npm run verify`; run the desktop UI check; update screenshots if any existing surface changed.
- Decide the arc-mobile parity question after the shared `src/lib/agents/types.ts` change.

Done when: verify passes, the manual checklist passes on Linux, and the docs match the shipped API.

## Verification

Automated:

- `npm run verify` (tsc, oxlint, vitest, check-ui, check-docs, both builds, bundle check, cargo fmt/clippy/test).
- Rust unit tests: MCP config validation, memory-only storage, ACP/Codex/OpenCode payload builders, instructions injection, plugin disable cleanup.
- Vitest: `api.agents` event filtering by thread, speech wrapper state transitions, permission matrix decisions, path validation, diff application with a stale version.
- A test that `api.invoke("stt_start")`, `api.invoke("stt_stop")`, and `api.invoke("agent_provider_detect")` still throw for plugins.
- A test that no MCP header value reaches thread JSON.

Manual desktop checks:

1. Install/seed the built-in plugin, open Arc, and see the robot without opening a panel.
2. Drag it to all four edges, reload, confirm the position persists, double-click to recenter.
3. `Ctrl+Alt+A` from the editor, ask a general question, get a streamed answer.
4. Select a function, ask what it does, confirm the answer uses that selection.
5. Select code, ask for a rename, confirm the diff, apply, and verify the editor is clean and saved only after the user saves.
6. `Ctrl+Alt+S`, speak with confirmation on; edit the draft before sending. Repeat with confirmation off.
7. Disable speech or remove the model; confirm the robot shows a Settings link and does not get stuck.
8. Ask the robot to change the theme; deny once, verify no change; allow, verify the theme changes.
9. Ask it to create a file, then delete it; verify each action is logged and permissioned.
10. Ask it to start an Agents chat; confirm the chat appears in the Agents tab and is not duplicated by the robot.
11. Open a second workspace; confirm the robot uses a separate thread and keeps its position.
12. Close the workspace; confirm the robot says to open a folder.
13. Disable the plugin; confirm the overlay, timers, listeners, and MCP tools are gone.
14. Keyboard-only: open, focus composer, send, close with Escape; screen reader announces new assistant text.
15. Reduced motion: blink and pulses settle to static states.

Security checks:

- Attempt `../` and absolute-path reads/writes through the tools; both must fail.
- Attempt a terminal command that leaves the workspace; the approval card must show the command and the working directory before it runs.
- Inspect thread JSON and app data for MCP headers or tokens; none may appear.
- Revoke a permission mid-run; the next tool call must ask or fail.

## Risks and mitigations

- **Provider MCP support differs and may change.** Phase 0 proves each protocol before UI work. If Codex or OpenCode cannot take a per-session server, the fallback is provider-level config, documented in the tool list and the plan.
- **Arc tools leak to other chats on the same provider.** The endpoint is process-wide for Codex and OpenCode. Mitigation: permission checks, approval cards, read-only defaults, and clearing the config on disable. Document it in the assistant settings.
- **MCP token persistence.** Never write headers or bearer values to thread JSON. Keep them in memory; re-apply after restart. Add a test that scans saved agent files.
- **Provider process restart disrupts other chats.** Restart only when the Arc tool entry actually changes, and warn if another run is active.
- **Assistant thread appears in Agents.** Accept it; the thread is a normal chat. Use clear titles and instructions so the user understands it. Do not hide state.
- **Provider approvals and questions have two possible UIs.** The plugin and the Agents tab can both show them. Filter by thread and resolve once; a resolved card must disappear from both.
- **Selection edits overwrite newer edits.** Always pass `expectedVersion`; show a stale-edit error and re-read the file instead of forcing the edit.
- **No workspace means no brain.** Be explicit in the robot UI and offer the folder picker. Do not create hidden projects.
- **Speech model sizes and missing native deps.** Reuse the existing Settings install flow and error states; do not duplicate model management.
- **Overlay blocks clicks or traps focus.** Pointer-events split, focus trap only while the chat is open, Escape closes, and the robot never covers the whole window.
- **Plugin disable leaves timers or MCP entries.** Use `track`, `api.disposables`, and the lifecycle cleanup path. Test disable explicitly.
- **Shared types affect Arc Mobile.** `AgentThread` gains optional fields and remote RPC may need the same shape. Ask about mobile parity after the shared change lands.

## Open questions

- Should the assistant thread be hidden from the Agents chat list by default, or always visible? The plan chooses visible.
- Should the default provider be the active Agents provider or a dedicated assistant provider setting? The plan chooses a setting with fallback to active.
- Should `Ctrl+Alt+A` and `Ctrl+Alt+S` be user-recordable in the robot settings panel, or left as fixed defaults for v1? The plan leaves them fixed in v1 and records the follow-up.
- Should the robot be able to speak replies aloud later? Out of scope; the eye animation covers "speaking" state for now.
- Which local model runtime to target later: an OpenAI-compatible server, Ollama, or a new Agents provider driver. Decide when local models are actually built.

## Session handoff at 95% usage

If the implementing session reaches roughly 95% of its usage limit, stop implementation and write `plans/arc-assistant-robot-handoff.md` before the session ends. Keep it short and factual:

- Implementation branch and plan path.
- Phases completed, and the exact phase or task in progress.
- Files changed and whether they are committed.
- Verification already run and its result; checks still owed.
- The next concrete step, plus any blocker, failed spike, or deviation from this plan.
- Any decision the next agent must confirm with the user.

Never put tokens, headers, prompts, or private user data in the handoff file. The next agent reads this plan first, then the handoff file, then `git status` and the branch diff.

## Outcome

Implemented on `feature/arc-assistant-robot` (2026-12-07), not yet committed or manually checked.

Shipped:

- Rust: `AgentThread.owner` and `instructions`; `manager/mcp.rs` with `agent_thread_create_owned`, `agent_thread_set_instructions`, `agent_thread_mcp_set`, `agent_thread_mcp_clear` (desktop-only, plugin-denylisted); memory-only per-chat MCP servers injected into ACP `session/new`, Codex `thread/start`/`thread/resume` config, and OpenCode's runtime MCP endpoint; instructions prepended in all three runtimes; optional `replyTimeoutSecs` on `plugin_http_server_start`.
- Frontend: `api.agents`, `api.speech`, `api.app.openAgents`, `api.editor.getContext(path?)`, `pluginServerUrl` in `api.mcp.getExposure()`, and the per-plugin MCP endpoint `/mcp/plugin/<id>`.
- `plugins/arc-assistant/`: overlay robot (eyes, moods, blink, look-at-cursor, drag, snap, persisted position, recenter), chat with streaming transcript, provider approvals and questions, Arc tool approval and diff cards, audit rows, speech with confirm mode, 24 Arc tools, commands with `Ctrl+Alt+A` and `Ctrl+Alt+S`, configuration schema, and a settings panel.
- `plugins/arc-assistant/` marketplace v0.8.12 (2026-12-08): the body reads as a 3D character. A `.arc-assistant-tilt` wrapper rotates the whole shape toward the pointer, six depth layers inherit the live shape and shade the extruded side, the body gradient keeps its light fixed in world space, and a contact shadow follows the yaw. Approach and limits: `research/arc-assistant-3d.md`.

Changed from the plan:

- Owned chats skip the empty-chat rule and the worktree, so the assistant acts on the open project instead of a detached copy.
- Providers reach a per-plugin MCP endpoint with unprefixed tool names, because `:` is invalid in provider tool names.
- OpenCode uses its runtime MCP add instead of process config plus restart, so no provider restart is needed.
- No Monaco context-menu API: selection flows ship as commands.
- Two pre-existing failures fixed so `npm run verify` passes on Rust 1.99: two clippy lints in `stt/audio.rs` and a wrong sample count in its `prepares_stereo_48k_as_mono_16k` test (9600 frames at 48 kHz are 3200 samples at 16 kHz).

Revision after user review (2026-12-07):

- The assistant keeps its own chats (per workspace, in plugin storage) and never shows them in the Agents tab. Provider chats behind it are hidden and memory-only: not listed, not broadcast, not written to disk, no notifications. A chat continued after a restart replays a short recap of earlier messages.
- New chats are created and chats deleted ("memory") only in the Assistant tab, opened from a toolbar icon. The tab follows the editor-tab panel and settings-row patterns and uses Arc's `action-button` and `icon-button` markup.
- `Ctrl+Alt+A` opens a plain chat box at the mouse with the active file and selection attached (shown in the placeholder). `Ctrl+Alt+S` is push-to-talk: hold to talk while the robot listens, release to send; the reply appears in the chat box beside the robot.
- The robot is redrawn in a simpler style inspired by Grok Bot's "simple shapes and expressive eyes": a monochrome rounded square with two rounded-square eyes that morphs shape per state (listen, think, speak, happy, error, sleep).

Second revision (2026-12-07): Arc's own Select, color picker, and shortcut recorder are mounted into the plugin through `api.ui.controls`, and the Assistant tab uses Settings row classes. The robot has a shape (rounded square, round, blob, capsule) and a color (match theme, theme accent, or custom from the color picker). The chat history shows only when the robot is clicked; sending (typed or spoken) closes the box and the reply appears in a speech bubble beside the robot. Optional follow-selection makes the robot glide after the mouse while selecting text. Both shortcuts are recordable. Auto mode allows every action without asking, applies edits without a diff, sets the provider chat to `yolo`, and approves provider requests.

Third revision (2026-12-07): no stop button on the bubble (a palette command stops an answer); bubble and chat box redrawn in the robot's colors with round shapes and spring motion; dragging eases the robot after the pointer with a tilt; a size slider (60–200%); robot colors come from the selected editor color theme and update when it changes; the color picker is no longer clipped by the settings card.

Follow-ups:

- Manual desktop checks 1-15 and the security checks are still owed, including one real `tools/call` per provider and a live Codex check of the config override.
- Arc Mobile parity for the new optional `AgentThread` fields (display only; no new remote RPC).
- Recordable shortcuts in the robot settings (v1 keeps them fixed).
