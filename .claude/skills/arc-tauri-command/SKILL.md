---
name: arc-tauri-command
description: Recipe for adding, renaming, or removing a Tauri command or remote RPC method in Arc. Use whenever a change touches generate_handler!, a #[tauri::command] function, src-tauri/src/remote/rpc.rs, or a frontend invoke("...") call.
---

# Add, rename, or remove a Tauri command

Covers every file a command touches. Verified against commit `1c0afcf` (`agent_terminal_launch`, `agent_terminal_session`) and `bfd142b` (`remote_lan_set`).

## Steps

1. **Rust function.** Put it in the module that owns the area (see `src-tauri/AGENTS.md`), as `pub(crate)` with `#[tauri::command]`. Slow or blocking work runs in `tauri::async_runtime::spawn_blocking`. Canonicalize paths with `dunce::canonicalize`. Return `Result<T, String>` with a user-readable message and no secrets.
2. **Register.** Add it to `generate_handler!` in `src-tauri/src/lib.rs` (agent commands as `agent::manager::name`, remote as `remote::name`). Removing a command: delete it here and every caller.
3. **Capabilities.** Custom commands need no entry, but a new plugin permission (fs, opener, dialog) goes into `src-tauri/capabilities/default.json`. Widen scopes only deliberately.
4. **Plugin denylist decision.** Should plugins be able to call it? If it grants access, touches secrets, updates, remote, push, or provider detection, add it to `BLOCKED_COMMANDS` or a prefix in `src/lib/pluginInvoke.ts`, extend `src/lib/pluginInvoke.test.ts`, and update the denylist in `docs/PLUGIN_API.md`.
5. **Remote RPC decision.** Should the remote UI and arc-mobile call it? If yes, add a match arm in `src-tauri/src/remote/rpc.rs` that calls the same function, and add it to `METHOD_SCOPES` with `agents:read`, `agents:operate`, or `agents:admin`; unlisted methods are rejected and the `rpc.rs` tests fail. Desktop-only commands (terminals, file attachments, updater, plugin, secrets, workspace gating) stay out.
6. **Frontend wrapper.** Agents commands go through `src/lib/agents/api.ts` (it uses `src/lib/transport.ts`, so the same call works on desktop and remote). Other commands use `invoke` from `@tauri-apps/api/core` in the owning component, never inside `src/components/agents/` except `src/components/agents/DesktopAgentsWorkspace/DesktopAgentsWorkspace.tsx`.
7. **Types.** Mirror new serde structs in TypeScript (`src/lib/agents/types.ts` for Agents) with the same `camelCase` field names.
8. **Preview fixture.** If the UI calls it on load, add a fixture in `src/dev/fixtures/` so `?preview=` surfaces keep rendering.
9. **Tests.** Add a Rust unit test in the module's `#[cfg(test)] mod tests` for pure logic, and an RPC path test in `rpc.rs` for remote methods.
10. **Docs.** Add the command to the module list in `src-tauri/AGENTS.md` (or the nested agent or remote file). `scripts/check-docs.mjs` fails when a documented command does not exist or a registered command has no caller.

## Proof

`npm run verify`. For remote methods, also ask the arc-mobile parity question (`.claude/skills/arc-mobile-parity/SKILL.md`).
