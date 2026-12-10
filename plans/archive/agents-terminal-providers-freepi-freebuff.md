---
status: done
updated: 2026-12-04
---

> Archived 2026-12-04 after checking the code. The code is the source of truth; this plan is history.

# Terminal providers in Agents: FreePi and Freebuff

## Goal

Add FreePi (`free-pi-cli`, https://freepi.ai/) and Freebuff (`freebuff`, https://freebuff.com/?product=cli) as providers in the Agents tab. Picking one of them for a chat runs the real CLI in an embedded terminal inside the conversation pane, in that chat's working directory (`thread.worktreePath ?? project.path`). These chats get the same project list, chat list, worktrees, rename, archive, pin, delete, trust, and Open in behavior as every other chat.

The user chose terminal chats, not a full chat integration. The reason is below.

## Findings that shape the design

### Neither CLI has a machine protocol (verified 2026-12-01)

Every current provider talks to Arc over a structured protocol: OpenCode over HTTP, Codex over `app-server` JSON-RPC, and the rest over ACP v1 on stdio. Arc builds the transcript, approvals, questions, context usage, notifications, and remote/mobile access from that protocol.

- `free-pi-cli` 0.6.28 (`/usr/lib/node_modules/free-pi-cli`, a Node ESM bundle). It is built on `@earendil-works/pi-coding-agent`, but `parseCliArgs` in `dist/main-krzbwn3d.js` accepts only `--continue`, `--resume`, `--new`, `--device-login`, `--import`, `--session`, `--ref`, `--src`, `--redeem`, `mcp`, `logout`, `--help`, and `--version`. Any other argument returns `{ kind: "unknown" }`. Pi's `--mode rpc` is not exposed, so `pi-acp` (which our `pi` driver uses) cannot drive it. The only entry point is the interactive TUI.
- `freebuff` 0.2.38 (npm launcher at `~/.local/share/mise/installs/node/26.7.0/lib/node_modules/freebuff`, which downloads a native binary to `~/.config/manicode/freebuff`). `--help` lists only `--continue [conversation-id]`, `--cwd <directory>`, `--trust-agents`, `login`, and `doctor`. There is no headless, JSON, or ACP mode. The Codebuff SDK needs a paid Codebuff API key and does not cover the free, ad-supported Freebuff tier.

Reverse engineering either private backend is out of scope. It would be fragile and would likely break their terms, since both services are funded by ads that the TUI displays.

### What these chats lose

FreePi and Freebuff chats will not have an Arc transcript, approvals or questions, model or permission pickers, context usage, completion notifications, provider handoff, or remote/mobile access. The CLI's own TUI provides model selection, permissions, and history. The UI has to say this plainly and not imitate a chat.

### Existing code to reuse

- `terminal_spawn(id, cwd, command)` in `src-tauri/src/lib.rs:369` opens a PTY running an interactive login shell (`-i`) and types `command` followed by `\r`. A spawn for an id that is already active returns `Ok(())`, and ids passed to `terminal_close` can never be reused (the `closed` deque, `lib.rs:267`).
- `TerminalView` (`src/components/TerminalView.tsx`) takes `{ session: { id, cwd, command? }, active, theme, settings, onTitleChange }`. Unmounting does **not** close the PTY, and `lib/terminalOutput.ts` buffers output (2 MB per session). Remounting with the same id reattaches and replays the output, so a terminal survives switching chats or tabs. App.tsx lazy-loads it (`App.tsx:129`).
- Providers are seeded in `AgentState::load` (`src-tauri/src/agent/manager.rs:289`). Missing drivers are appended, so existing installs pick up new providers automatically. Settings list them from `state.providers` (`SettingsPanel.tsx:888`) and `agentEnabledProviderIds` gates them.
- New chats choose a provider through the composer's `AgentModelPicker` (`onProviderChange`). `AgentConversation.send` calls `store.setThreadProvider` and then `store.send`. `store.ensureModels` and `store.send` call `startProvider` (`src/lib/agents/store.ts:532`, `:643`).
- A chat appears in the sidebar only after `thread_has_messages` (Rust: `items` is non-empty, `manager.rs:186`) or `hasMessages` (frontend). `agent_thread_create` refuses to create a second empty chat in the same project.
- `AgentItem.kind` already includes `"info"` (`types.ts:111`), and `AgentTranscript` renders it.
- The remote SPA has its own components (`src/remote/agents/*`). It must not import terminal WASM, and its RPC allowlist lives in `src-tauri/src/remote/rpc.rs`.

## Scope

In scope:
- Two new seeded providers: `freepi-default` (driver `freepi`, label `FreePi`) and `freebuff-default` (driver `freebuff`, label `Freebuff`).
- A provider "kind" so Rust and the UI can tell terminal providers from protocol providers.
- A conversation-pane terminal for chats with a terminal provider.
- Provider icons, settings toggles, and remote/mobile fallbacks.

Non-goals:
- A parsed transcript, approvals, notifications, or context usage for these CLIs.
- Running FreePi or Freebuff from the remote or mobile UI.
- Handoff between a terminal provider and a protocol provider in either direction.
- Installing, updating, or logging in to either CLI from Arc. Users run their own login inside the terminal on first use, which both CLIs prompt for.

## Design

### Provider kind (Rust owns it)

Add `pub fn provider_kind(driver: &str) -> &'static str` in `manager.rs`, returning `"terminal"` for `freepi` and `freebuff` and `"protocol"` for everything else. Add `is_terminal_driver(driver)` next to `is_acp_driver` (`manager.rs:1243`).

Serialize the kind on the provider: add a `kind: String` field to `AgentProviderInstance` with `#[serde(default)]`. Fill it from `provider_kind(&driver)` in `AgentState::load` for every provider, so old `providers.json` files work, and in `agent_provider_list`. Keep it derived and never trust a stored value. On the frontend, add `kind: "protocol" | "terminal"` to `AgentProviderInstance` in `src/lib/agents/types.ts`, and widen `driver` from the stale `"opencode" | "codex" | "claude"` union to `string`, which matches what Rust sends.

Seed both providers in the loop at `manager.rs:289`:

```rust
("freepi", "freepi-default", "FreePi"),
("freebuff", "freebuff-default", "Freebuff"),
```

### Rust guards

- `start_provider` returns `Err("FreePi runs in the chat terminal and has no background provider.")` (with the provider's label) for terminal drivers, before it calls `stop_provider`. A misrouted call must never stop the running protocol provider.
- `agent_thread_send` rejects threads whose provider is a terminal driver.
- `agent_thread_set_provider`:
  - switching an empty chat to or from a terminal provider is allowed;
  - switching a chat that has items to or from a terminal provider returns `"Start a new chat to use <label>."`.

  This keeps handoff, which needs a stored transcript, protocol-only.
- `agent_model_list`, `agent_agent_list`, `agent_command_list`, and `agent_skill_list` return empty lists for terminal providers, not errors.

### New command: `agent_terminal_launch`

`#[tauri::command(async)] pub async fn agent_terminal_launch(app, state, thread_id) -> Result<AgentTerminalLaunch, String>`, where

```rust
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentTerminalLaunch {
    pub session_id: String, // "agent-terminal:<thread-id>"
    pub cwd: String,        // thread.worktree_path ?? project.path
    pub command: String,    // shell-quoted absolute binary + args
    pub resumed: bool,
}
```

Behavior:
1. Find the thread and fail if it is missing, archived, or the project is untrusted (`project_trusted`). The frontend still calls `ensureProjectTrusted` first, as for sends.
2. Fail unless the thread's provider is a terminal driver.
3. Resolve the binary with `provider_process::resolve_binary("free-pi-cli" | "freebuff", provider.binary_path.as_deref())`. This already falls back to a login-shell lookup, which finds mise-installed `freebuff`. When it fails, return `"<Label> CLI not found. Install it and make sure `<binary>` is on PATH."`.
4. Build arguments:
   - First launch: no arguments.
   - Relaunch (the thread already has items, which means it ran before and the PTY died with an app restart): FreePi gets `--continue`, which resumes the last session in this folder. Freebuff gets `--continue`. See the risk section.
5. Shell-quote the absolute binary path. On Unix, wrap it in single quotes and escape embedded `'` as `'\''`. On Windows, wrap it in double quotes. Arguments are fixed literals. The command never includes user text.
6. On first launch, append and persist an `info` item (`AgentRecord::Item`), for example "Started FreePi in the terminal.", with `run_id: String::new()`. Set `title` to `"<Label> session"` if it is still `"New chat"`, bump `updated_at`, `save_threads`, and emit `THREAD_UPDATED` and `ITEM_UPDATED`. This makes `thread_has_messages` true, so the chat shows in the sidebar and the empty-chat guard on `agent_thread_create` lets the user start another chat. It also means the next launch counts as a relaunch.
7. Return the launch struct.

Register it in `generate_handler!` in `lib.rs`. Do **not** add it to the remote RPC allowlist in `remote/rpc.rs`. A terminal must never be launched from a remote session.

Chat deletion: in `agent_thread_delete` (and project removal), the frontend closes `agent-terminal:<thread-id>` with `terminal_close` before deleting, so the CLI process stops before its worktree is force-removed. Do this in the store's `deleteThread`/`removeProject` paths. The Rust deletion path stays unchanged because terminals belong to `TerminalState`, not to `AgentManager`.

### Frontend (desktop)

`src/lib/agents/api.ts`: add `terminalLaunch(threadId)`.

`src/lib/agents/store.ts`:
- `ensureModels(providerId)` and `send` skip `startProvider` when the provider's `kind === "terminal"`.
- Add `launchTerminal(threadId)`, which calls the API and merges the returned thread or item updates through the existing event listeners (no extra state). It returns the launch struct to the caller.
- `deleteThread` and `removeProject` call `invoke("terminal_close", { id: "agent-terminal:" + threadId })` for affected threads and ignore errors.

`src/components/agents/AgentConversation.tsx`: when the selected provider (`providerId`, which may still be uncommitted in an empty chat) is a terminal provider, replace the transcript, pending cards, and composer with a new `AgentTerminalPane`:
- **Before launch** (empty chat): show a short panel with the provider icon and label, the working directory, one sentence ("FreePi runs in its own terminal. Arc does not record its messages or send notifications for it."), a primary **Start FreePi** button, and the provider picker so the user can switch back. On Start, run `ensureProjectTrusted`, then `store.setThreadProvider` if the selection is uncommitted, then `store.launchTerminal`, and keep the result in component state.
- **After launch, or when opening a chat that has items**: call `launchTerminal` once on mount (it returns `resumed: true` for existing chats) and render `<TerminalView session={{ id: sessionId, cwd, command }} active={visible} ... />`. Because `terminal_spawn` is idempotent for active ids, reopening a chat during the same app run reattaches to the live CLI, and the command is not typed again.
- Provide a **Restart** icon button in the pane header. It calls `terminal_close` on the current id. Closed ids cannot be reused, so restart switches to a fresh id `agent-terminal:<thread-id>:<n>`. Make `session_id` from Rust a base, and let the pane append a per-mount restart counter.
- Lazy-load `TerminalView` the same way `App.tsx` does. `AgentsWorkspace` needs `theme` and terminal settings passed down from `App.tsx` (`settings` already reaches it; add `theme`).
- Hide the model picker, mode picker, and context meter for terminal providers. In a chat that has items with a protocol provider, the provider picker hides terminal providers. Locked terminal chats show no picker at all.

`AgentModelPicker`: list terminal providers in a separate group labeled "Terminal" so the difference shows before anyone picks one.

`ProviderIcon.tsx` (both `src/components/agents` and `src/remote/agents`): add `freepi` and `freebuff` cases. Use simple monogram glyphs drawn with existing tokens, not copied brand logos.

`SettingsPanel.tsx`: the provider list already renders every provider. Add a "Terminal" tag to terminal providers, plus the description "Runs the CLI in the chat; no transcript or notifications." Add `freepi` and `freebuff` to the setting's search keywords (`SettingsPanel.tsx:193`). Neither is enabled by default, and `agentEnabledProviderIds` needs no migration, so `APP_SETTINGS_VERSION` stays at 11.

UI work follows `DESIGN_SYSTEM.md`: use `src/ui` primitives (`Button`, `IconButton`) and `--app-*` tokens only. The terminal surface uses `--font-code` (TerminalView already does).

### Remote and mobile

`src/remote/agents/AgentConversation.tsx`: for terminal-provider chats, show a read-only panel ("FreePi chats run in a terminal on the desktop. Open this chat in Arc on your computer.") with no composer. `src/remote/agents/AgentModelPicker.tsx` (or wherever remote lists providers) filters out `kind === "terminal"`. Remote `agent_thread_send` is already rejected in Rust by the guard above, which is the actual enforcement.

### Notifications

Nothing to change. Notifications fire only on finished main runs, and terminal chats never create runs.

## Implementation phases

1. **Rust model and guards.** Add `provider_kind`, `is_terminal_driver`, the `kind` field, seeding, and the guards in `start_provider`, `agent_thread_send`, `agent_thread_set_provider`, and the catalog commands.
2. **`agent_terminal_launch`.** Add the struct, command, quoting helper, first-launch item and title, and handler registration. Confirm it stays out of the remote RPC allowlist.
3. **Rust tests** in `manager.rs` tests. Cover:
   - seeding adds both providers once;
   - `provider_kind` mapping;
   - `start_provider` refuses terminal drivers without stopping the active provider (checking `active_provider` is unchanged is enough);
   - `agent_thread_set_provider` rules;
   - Unix quoting of paths with spaces and `'`;
   - launch arguments for first launch and relaunch;
   - the first launch persists an `info` item and survives reload, following `transcript_survives_reload` in `store.rs`.
   
   Extend the driver list test at `manager.rs:6616` so terminal drivers are excluded from ACP.
4. **Frontend types, API, and store.** Update `types.ts`, `api.ts`, and `store.ts` with the guards, `launchTerminal`, and terminal close on delete or remove.
5. **Desktop UI.** Build `AgentTerminalPane`, the `AgentConversation` branch, the picker grouping, icons, the settings tag and keywords, and pass `theme` from `App.tsx` to `AgentsWorkspace`.
6. **Remote UI.** Add the read-only panel, the picker filter, and icons.
7. **Docs.** Update the AGENTS.md "Agents support ..." bullet to describe terminal providers (`freepi`, `freebuff`) and `agent_terminal_launch`. Update README provider list if it has one. Run `graphify update .`.

## Risks and edge cases

- **Freebuff `--continue` scope.** Freebuff's help says only "Continue from a previous conversation". It may resume the globally latest conversation, not the latest one for this folder. Mitigation: per-chat worktrees reduce collisions, and the pane's Restart action starts fresh. If testing shows global scope, relaunch Freebuff without `--continue` and say in the pane that history lives in Freebuff's `/history`. FreePi's help says explicitly that `--continue` is scoped to the folder.
- **First chat shares the main project path.** Two FreePi chats in the same folder (the first chat, plus any chat in a non-Git project) share FreePi's "last session in this folder". This is acceptable and documented.
- **CLI exits.** The PTY runs an interactive shell, so quitting the CLI leaves a shell prompt in the pane. That is acceptable. Restart relaunches cleanly.
- **First-run login.** Both CLIs open a browser sign-in or device flow on first use. This works inside the PTY, because the CLI opens the system browser itself. FreePi also offers `--device-login`. Arc does not handle credentials.
- **Self-update.** Both CLIs update themselves at runtime (Freebuff defers updates until exit). This needs no Arc handling.
- **Command injection.** The command comes only from the resolved binary path plus fixed literals, quoted in Rust. A custom `binaryPath` on the provider instance is the user's own setting, and it gets the same quoting.
- **Deleting a chat while the CLI runs.** The store closes the terminal before deletion, so the worktree removal does not race a live process. If `terminal_close` fails, the deletion still proceeds. The worktree is force-removed and the CLI sees its cwd vanish, which matches existing behavior for open shells.
- **Windows.** `terminal_spawn` uses `cmd.exe /Q`, and double-quoting the path works there. The primary target is Linux, so verify Windows on CI build only.
- **Upstream ACP later.** If either CLI adds ACP or RPC, switch its driver to `"protocol"`, add an `acp_launch` arm, and remove the terminal pane for it. Existing terminal chats would need the "new chat" rule, because they have no transcript to hand off.

## Verification

- `(cd src-tauri && cargo test)` runs the new tests, `cargo fmt`, and `cargo clippy`.
- `npm run check:ui`, then `npm run build`, which runs the typecheck and builds both the desktop and remote bundles.
- Manual check in `npm run tauri dev`:
  1. Enable FreePi and Freebuff in Settings.
  2. In a trusted Git project, create a chat, pick FreePi, and Start. The CLI opens in the pane at the project path, and the chat shows in the sidebar as "FreePi session".
  3. Switch to another chat and back. The same CLI session is still there and the command was not re-typed.
  4. Create a second chat with Freebuff. It runs in the worktree path.
  5. Restart Arc and open the FreePi chat. `--continue` resumes it.
  6. Restart from the pane works.
  7. Delete the chat. The CLI process is gone (`pgrep free-pi-cli`) and the worktree is removed.
  8. Starting a protocol provider still works, and a FreePi chat never stops it.
  9. On the remote UI, terminal chats show the desktop-only panel, and the terminal providers do not appear in the picker.

## Acceptance criteria

- FreePi and Freebuff appear in Settings under Agent providers and in the Agents provider picker once enabled.
- An empty chat switched to either provider launches the CLI in an embedded terminal in `thread.worktreePath ?? project.path`.
- Terminal chats persist in the sidebar, reattach within a session, and resume after restart (FreePi verified; Freebuff per the risk above).
- No terminal-provider action starts, stops, or restarts the protocol provider process.
- Remote and mobile cannot launch a terminal and show a clear desktop-only message.
- All Rust tests pass, and `npm run build` and `npm run check:ui` pass.

## Assumptions

- Neither provider is enabled by default.
- Both chats default to the Supervised permission mode for storage. The value is unused because the CLI handles its own permissions.
- Icons are neutral monograms, not brand assets.
