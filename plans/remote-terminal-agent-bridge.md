---
status: draft
updated: 2026-12-21
---

# Remote terminal agent chat bridge

## Goal

Terminal providers such as FreePi and FreeBuff work from the remote website and Arc Mobile as normal chat threads.

- The remote/mobile thread shows the normal chat input and transcript while typing sends text into the terminal agent running on the desktop.
- The remote/mobile thread shows a live read-only view of the terminal output.
- Desktop keeps its interactive terminal view for the same running session, so both see the same process state.

## Scope and non-goals

In scope:

- Rust-owned terminal agent sessions tied to a thread and terminal generation.
- Automatic starting of a terminal agent session from a chat send, rather than requiring a desktop terminal pane to be open first.
- Routing `agent_thread_send` for terminal providers into the managed PTY and recording the user message as a normal ledger item.
- A bounded terminal snapshot stream for remote and mobile display, with initial snapshot fetch and live updates.
- Shared Agents UI changes for terminal providers: normal composer and transcript plus a live terminal view.
- Desktop attach reuse of the same session.
- Narrow remote RPC access with trust checks, output limits, cleanup, and tests.

Non-goals:

- Exposing raw PTY commands (`terminal_spawn`, `terminal_write`, `terminal_resize`, `terminal_close`) to remote or mobile.
- Parsing terminal UIs into structured approval or question cards.
- Turning terminal providers into model-backed protocol providers or allowing provider switching with existing history.
- Installing terminal CLIs from remote clients.
- Running terminal agents when the desktop Arc process is not running.
- Remote wake-up or cloud execution.
- Full interactive terminal input from remote/mobile beyond composer messages.

## Findings

Verified 2026-12-21 against `vdb-ide` and the sibling `arc-mobile` checkout.

- `src-tauri/src/agent/manager/terminal.rs` treats `freepi` and `freebuff` as terminal providers. `agent_terminal_launch` validates trust and thread state, resolves the command (`--continue` when the thread has history), and records a first-launch info item. It returns command metadata; it does not spawn the PTY.
- Desktop `src/components/agents/AgentTerminalPane.tsx` calls `store.launchTerminal`, then renders `TerminalView`, which calls raw terminal commands. `src-tauri/src/terminal.rs` owns PTY processes, output events, write, and resize. Remote RPC excludes these commands.
- `agent_thread_send` rejects terminal providers with an error telling the user to type in the terminal. The shared composer is skipped for terminal providers in `src/components/agents/AgentConversation.tsx`; remote and mobile instead show a desktop-only message.
- `AgentTerminalPane` only exists on desktop through the host `renderTerminalPane` capability. Remote and mobile hosts do not provide it.
- Remote/mobile modules must not import the desktop terminal WASM component. The live view must be transport-safe shared UI fed by Rust events/RPC.
- `src/components/agents/AgentConversation.tsx`, `AgentsWorkspace.tsx`, and the mobile copies differ because Arc Mobile carries an older copy and has mobile-only host behavior.

## Decisions

### Rust owns one terminal session per terminal chat

Move agent terminal process ownership behind the Agent manager. A session is identified by thread id and the existing terminal generation (`agent-terminal:<thread>` or `agent-terminal:<thread>:<generation>`).

- `agent_terminal_launch` or a new backend ensure method starts a managed PTY if one is not live for that session, using the validated thread working directory, provider binary, and `--continue` rule.
- The first launch still records the existing start info item once; later attaches or automatic starts must not duplicate it.
- Desktop `AgentTerminalPane` attaches to the managed session instead of spawning a separate PTY. Raw terminal commands remain available for ordinary terminal tabs.
- Closing the terminal view detaches the UI, not the managed agent session. Restarting a terminal advances the generation, closes the old process, and starts a fresh session.
- Thread deletion, provider reset, and app shutdown terminate managed sessions and clear snapshots.

### Chat sends become terminal input

For a thread whose provider is terminal, `agent_thread_send` validates trust, resolves or starts the managed session, and writes the user text into the PTY as application input followed by the provider's normal submit key sequence. It records the user item in the thread ledger and emits item/thread events exactly like protocol providers.

- Do not use shell interpolation. Write bytes to the existing PTY input.
- Clamp input size and reject control sequences that are not normal text input; support multi-line text safely for the terminal application.
- Do not block concurrent sends beyond a short queue; preserve order.
- Do not invent structured approvals/questions from terminal output. Users can answer terminal prompts by sending text from the composer.

### Live read-only terminal view

Parse raw PTY output in Rust into a bounded terminal screen and recent scrollback using a small VT parser dependency (for example the `vt100` crate, subject to license and Cargo review). Emit coalesced screen updates on the existing event broadcast, throttled and byte-limited so noisy output cannot flood remote sockets or mobile.

- Add a narrow snapshot RPC for initial attach/resync, scoped to the authenticated remote session and trusted thread.
- Remote/mobile render a read-only terminal screen component using plain React markup and existing `--font-code`/theme tokens; no WASM or Tauri imports.
- Desktop continues using its interactive terminal component attached to the same session.
- Throttle screen updates (for example 10-20 fps) and cap rows, columns, scrollback, and per-update payload. Coalesce on the Rust side, not per client.
- Clear or reset the view on generation change and show a clear not-running/starting/error state. Show provider install/trust errors from launch in the normal conversation error area.

### Remote RPC stays narrow

Existing `agent_thread_send` remains the only write path for chat text. Add only a read snapshot method to `src-tauri/src/remote/rpc.rs` with the existing Agents scopes. Keep all raw PTY commands desktop-only and keep environment binary path validation in Rust.

## Phases

1. Backend managed terminal sessions
   - Extract PTY launch/output/writer management usable by both ordinary terminal tabs and agent sessions.
   - Associate managed sessions with thread id and generation; start on chat send or explicit attach; reuse for desktop attach; stop on restart/delete/shutdown.
   - Keep existing first-start info item and ledger behavior idempotent.
   - Done when Rust tests can start, write, snapshot, restart, and clean up a fake terminal process without requiring the desktop UI.

2. Chat send and transcript integration
   - Route terminal provider `agent_thread_send` to managed PTY input and record user items and thread updates.
   - Remove the terminal-provider send rejection and update mobile/remote/shared composer state so terminal chat sends use the normal composer.
   - Done when a message sent via RPC appears in the transcript and reaches the running terminal process.

3. Snapshot stream and shared live view
   - Add bounded VT screen state, coalesced events, and the snapshot RPC.
   - Build a shared read-only terminal view component for remote/mobile and wire host/capability rendering.
   - Attach desktop terminal pane to the managed session.
   - Done when desktop, remote browser, and mobile show the same live output for one terminal chat and reconnect restores the current screen.

4. Security, limits, and tests
   - Validate thread/provider/trust/cwd on every send, snapshot, and attach path.
   - Add tests for unknown methods remaining denied, untrusted projects rejected, raw terminal RPCs excluded, output/input limits, generation cleanup, and snapshot reconnect.
   - Mirror shared Agents files into Arc Mobile without overwriting mobile host/navigation adaptations.
   - Done when remote RPC and Rust tests pass and payload limits are covered.

## Verification

- `npm run verify` in `vdb-ide`.
- Mobile: `npm run build` in `/home/tibevdb/Documents/Apps/arc-mobile` and a device check against a desktop running FreePi or FreeBuff.
- Manual: start a terminal chat from desktop and from remote/mobile without opening the desktop terminal first; send messages from each; confirm live output, transcript user messages, reconnect snapshot, restart behavior, and cleanup after delete.
- Manual security: confirm remote cannot invoke raw terminal commands and untrusted projects cannot launch.

## Assumptions and unresolved decisions

- FreePi and FreeBuff accept typed chat text in their interactive terminal after launch; no provider-specific automation protocol is assumed.
- If a provider requires a special submit or paste sequence, add it behind the terminal provider catalog recipe rather than in the shared UI.
- Output parsing is display-only; no completion detection is promised beyond live terminal output and chat send state.

## Outcome

Pending implementation.
