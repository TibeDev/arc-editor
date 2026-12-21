---
status: done
updated: 2026-12-21
---

> Archived. The code is the source of truth; this plan is history.

# Discord Agents plugin

## Goal

Chat with Arc Agents from Discord DMs and switch between chats, with every chat also visible in the Agents tab.

- A bundled `discord` plugin pairs with a relay bot using a short code. The user never opens the Discord Developer Portal.
- Plain DM messages go to the active Agents chat. `/chats`, `/new`, `/status`, `/stop`, and `/unpair` control the bridge.
- Replying to a bot message continues the chat that produced it. Run completions mirror back to Discord. Approvals support Allow once and Reject; questions point back to Arc.
- Chats created from Discord are normal Agents chats (`owned: false`), persisted and shown in the Agents tab. Chats created in Arc appear in `/chats` and can be linked on selection.

## Scope and non-goals

In scope:

- Plugin API: add `api.agents.rename(threadId, title)` for reachable chats.
- Built-in plugin `plugins/discord`: panel, pairing, SSE relay client, chat switching, message routing, run mirroring, approval buttons, offline and reconnect handling.
- Relay service `services/discord-relay`: Discord Gateway and REST client using Node built-ins, pairing store, SSE stream, command and component handling, DM routing, message chunking.
- Docs: `PLUGIN_API.md` agents section.

Non-goals:

- Voice, attachments, Discord server thread mapping, question modals, self-bot/user-account tokens, remote permission modes other than `supervised`, or remote "Always allow".
- Deploying the relay or creating the Discord application. The relay URL is configurable; deployment supplies the bot token and public URL.

## Findings

Verified 2026-12-21:

- `src/lib/plugin/agents.ts` exposes owned chats by default and normal chats with `owned: false`. `create`, `threads`, `open`, `subscribe`, `send`, `interrupt`, and approval/question methods already exist. It has no rename wrapper, though `agentsApi.renameThread` and `agent_thread_rename` exist.
- `api.agents.subscribe` delivers per-chat `onItem`, `onRun`, `onThread`, `onDeleted`, approval, and question events after a chat is created or opened.
- `api.net.fetch`, `api.net.connectEventSource`, and `api.net.connectWebSocket` exist. `api.secrets` uses the OS credential store. `api.storage` is JSON localStorage.
- `plugins/*/plugin.json` and `main.js` are bundled by Vite glob in `src/lib/pluginRuntime.ts` and seeded into the plugin directory. Arc currently ships no built-in plugins. Plugin `main.js` must be a self-contained ES module with no bare imports.
- `api.ui.registerPanel` mounts raw DOM into plugin tabs. Public classes such as `action-button`, `settings-card`, and `settings-row` are available.
- `agent_thread_rename` trims titles, truncates them to 120 characters, persists, and broadcasts `agent://thread-updated`.
- There is no existing relay service or Node dependency for WebSocket serving. A relay can use HTTP + SSE with Node's built-in `fetch` and `WebSocket` client, avoiding new npm dependencies.

## Decisions

- Use normal chats with `owned: false` and `supervised` permission mode. Discord never enables `yolo` or "Always allow".
- Add only `api.agents.rename` to the plugin API. Switching, listing, approvals, and questions already fit the API.
- Communicate between plugin and relay over HTTPS plus server-sent events. The plugin posts requests with `api.net.fetch` and receives events through `api.net.connectEventSource`. This avoids a WebSocket server dependency in the relay.
- Pair with a one-time code: plugin calls `POST /pair/start`, relay returns a token and code; the user DMs `/pair CODE`; relay binds the Discord user id and DM channel to the plugin token.
- Keep `contexts: [0, 1, 2]` and `integration_types: [0, 1]` on registered commands so user and guild installs work. Default invite URL uses user install.
- Reply-to-chat mapping stores recent Discord message ids to Arc thread ids in plugin storage, capped to avoid unbounded growth.
- Relay URL is editable in the plugin panel and plugin configuration. Default points at local relay `http://127.0.0.1:8787`; production deployment changes the default or user setting.
- Relay persists only pairings and tokens in a JSON file when `DATA_FILE` is set. It logs no tokens or message bodies.
- Offline plugin: relay replies once to unmatched DMs with an offline notice; it never queues messages for later execution.

## Phases

### Phase 1 — Plugin API rename

- Add `rename(threadId, title)` to `PluginAgentsApi` and wire it through `createPluginAgentsApi` with the reachable-chat guard.
- Extend `PluginAgentsDeps` with `renameThread` and add Vitest coverage for allowed and refused chats.
- Document `rename` in `PLUGIN_API.md`.

Done when: API tests pass and reachable chats can be renamed; unreachable chats throw the existing refusal.

### Phase 2 — Discord plugin

- Add `plugins/discord/plugin.json`, `icon.svg`, and self-contained `main.js`.
- Panel: relay URL, Connect/Disconnect, pairing code and invite link, paired user, active chat, refreshable chat list with Open in Arc and active marking.
- Relay client: start pairing, persist token in secrets, reconnect SSE with backoff, reconnect on startup, handle paired/commands/messages/approval decisions/unpaired.
- Agent bridge: resolve trusted project and protocol provider, create/rename normal chats, open and subscribe linked threads, send Discord text, accumulate assistant items by run id, mirror finished runs, mirror approval requests with once/reject actions, send question notices, route replies by message id map, and clean up deleted chats.
- Commands: `/chats` select list, `/new [title]`, `/status`, `/stop`, `/unpair`.
- Safety: only one paired Discord user per token, enforce supervised mode, chunk outbound text to 2000 characters, ignore empty or bot messages.

Done when: plugin is a valid self-contained bundle and its pure logic has tests.

### Phase 3 — Relay service

- Add `services/discord-relay/server.mjs` using Node built-ins: HTTP server with CORS, JSON endpoints, SSE stream, Discord REST and Gateway client, heartbeat/resume, command registration, pairing file persistence.
- Endpoints: `/pair/start`, `/events`, `/send`, `/respond`, `/unpair`; Discord Gateway interactions and DM messages route to the plugin with request ids and short timeouts.
- Discord commands: `/pair`, `/chats`, `/new`, `/status`, `/stop`, `/unpair`; select menu switches chats; approval buttons forward decisions.
- Add `services/discord-relay/README.md` with environment variables and Discord app setup for the operator.
- Add focused Node tests for pairing, chunking, and command payload helpers using Vitest or node:test without external services.

Done when: relay starts with missing token in a clear failure or dry mode, and helper tests pass.

### Phase 4 — Verification and docs

- Run `npm run verify:fast` and targeted plugin tests; fix failures.
- Update plan Outcome and archive when complete.

## Verification

- `vitest` coverage for `api.agents.rename`.
- Plugin logic tests covering chunking, message-to-chat selection, and command handling helpers.
- Relay helper tests covering pairing expiry, 2000-character chunking, and authorization checks.
- `npm run verify:fast` for typecheck, lint, unit tests, UI ratchet, and docs drift.

## Outcome

Implemented as planned:

- `src/lib/plugin/agents.ts` now exposes `api.agents.rename(threadId, title)` with the reachable-chat guard; covered in `src/lib/plugin/agents.test.ts` and documented in `PLUGIN_API.md`.
- `plugins/discord` ships as a bundled plugin with `plugin.json`, `icon.svg`, self-contained `main.js`, and `main.test.js` (7 helper tests).
- `services/discord-relay` ships `server.mjs`, `server.test.mjs` (9 tests), and `README.md`. `/unpair` is handled by the relay and the plugin panel, not forwarded as a plugin command. Relay pairing tokens are stored only as SHA-256 hashes.
- `src/app/hooks/useMarketplaceDeepLinks.ts` lint errors and the stale `AGENTS.md` version line were fixed so `npm run verify:fast` passes.
- Verification: 25 targeted tests pass; full `vitest` run 65 files / 540 tests; typecheck, oxlint, UI ratchet, and docs drift pass.

Not done by design: no hosted relay deployment or Discord application creation. Operators must create the Discord app, run the relay with `DISCORD_BOT_TOKEN`, expose it over HTTPS, and enter that URL in the plugin panel.
