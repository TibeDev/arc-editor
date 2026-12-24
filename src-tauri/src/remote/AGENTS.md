# Remote Development server (`src-tauri/src/remote/`)

An axum HTTP + WebSocket server inside the Arc process. Never expose the remote port directly to the internet; TLS terminates in Tailscale or a reverse proxy. Adding an RPC method: load `.claude/skills/arc-tauri-command/SKILL.md`.

## Workspace and files

- `WorkspaceState` (set by `workspace_set_current` from `App.tsx`) is the authoritative root for the read-only Files API. It is not `localStorage`.
- GitHub clone and editor launch in remote mode accept only paths inside the current workspace or an existing project. Remote clone always uses the workspace root and ignores a client-supplied parent.

## Auth and sessions

- A persistent access token in `remote.json` is embedded in the share link fragment. The first visit exchanges it for a session.
- Pairing links expire after `accessTokenTtlDays` (default 7) counted from `accessTokenCreatedAt`. `remote_link_reset` refreshes the token and clears every web push subscription.
- Sessions are stored as hashes in `remote-sessions.json` and use an HttpOnly `arc_session` cookie. The cookie is `Secure` only when `x-forwarded-proto: https`.
- Pairing may send a `deviceId` (16 to 128 URL-safe characters) that the device keeps across pairings. A new session replaces any session with the same id, so re-pairing does not add a second trusted device. The browser SPA keeps it in `localStorage`; arc-mobile keeps it in secure storage.
- `/api/logout` checks CSRF only for cookie auth. A bearer-token request (arc-mobile "forget host") revokes its session without one.
- Arc keeps at most 20 sessions and evicts the least recently seen. Every session gets all scopes; scopes are still checked per WebSocket method (`METHODS` in `rpc.rs`: `agents:read`, `agents:operate`, `agents:admin`). A method missing from that table is rejected.
- The `?session=` query token is accepted only from app origins (Capacitor, Ionic, localhost) because the mobile WebView cannot set headers.

## Binding

- By default the server binds `127.0.0.1` plus each Tailscale IPv4 address when `tailscaleEnabled` is on. Tailscale Serve proxies to loopback, so the loopback listener always exists.
- `lanEnabled` in `remote.json` (toggle `remote_lan_set`, Settings, Remote) binds `0.0.0.0` instead and is the only case that emits the `lan` route. LAN traffic is plain HTTP, so its cookie cannot be `Secure`.
- Stopping or restarting the server bumps a generation counter that closes every open WebSocket.

## RPC

- The WebSocket handles up to 8 RPCs at once per connection.
- RPC methods in `rpc.rs` call the existing `agent::manager` command functions through `AppHandle::state`. Unknown methods return an error.
- Desktop-only commands stay out of the RPC table: `agent_terminal_launch`, `agent_terminal_session`, file attachments, updater, plugin commands, and secrets.
- GitHub issue reads (`github_list_issues`, `github_issue_detail`) use `READ` scope; they do not touch local project paths.
- Agent events are forwarded from Tauri listeners to a bounded broadcast channel (`events.rs`).
- WebSocket messages and frames are capped at 12 MiB so one batch dictation clip fits in a request.

## Speech to text

- `stt_transcribe`, `stt_stream_start`, `stt_stream_audio`, `stt_stream_finish`, and `stt_stream_cancel` use `OPERATE`. They run on the host model that the desktop synced with `remote_stt_sync`; clients cannot pick a model, install, or remove one.
- `remote_bootstrap` and `/api/bootstrap` return `speechToText` (`enabled`, `modelId`, `modelName`, `activation`, `live`, `installed`). `enabled` is false when the desktop setting is off or the model is missing.
- Batch takes base64 `pcm16` with `sampleRate` (remote SPA) or `m4a` (Arc Mobile), at most 8 MiB decoded. Live takes 16-bit PCM chunks of at most 2 seconds and works only with a live model.
- One consumer uses the engine at a time: desktop dictation, one remote batch, or one live stream. Others get a busy error. A stream belongs to the session that started it, ends after 30 seconds idle or 5 minutes total, and is released when that session's socket closes.
- Transcripts go back in the RPC response only, never through the broadcast channel. Audio and transcripts are never logged or written to disk on the host.

## Push

- `src-tauri/src/push/` covers browser Web Push only (VAPID subscriptions in `push.json`, mode `0600`). Push subscriptions store the creating session id and are removed when that session is revoked or expires.
- Mobile notifications use the Android foreground service in arc-mobile, not FCM.

## Arc Mobile parity

Arc Mobile talks to this server. New or changed RPC methods, events, scopes, auth, or pairing behavior almost always need the same change in arc-mobile (`app/src/lib/agents/api.ts`, `app/src/lib/transport.ts`). Ask the user before ending the turn. Load `.claude/skills/arc-mobile-parity/SKILL.md`.

## Verify

`cd src-tauri && cargo test` (the RPC path tests live in `rpc.rs`), or `npm run verify`.

## Arc peer chat sharing (`src-tauri/src/peer/`)

- With Remote on, Arc computers pair directly over the existing server. `peers.json` (mode `0600`) stores direct peers with hashed inbound tokens, outbound tokens, last-known routes, and a local hidden list. Peer tokens are separate from `remote-sessions.json`; `remote_link_reset` must not revoke peers.
- Peer routes on the server: `GET /api/peer/identity` (minimal unauthenticated, host-checked, rate-limited), `POST /api/peer/request`, `POST /api/peer/complete`, `POST /api/peer/join` (validated access token), and `GET /api/peer/ws` (peer bearer only; 403 revoked vs 401 invalid). `POST /api/peer/request` stays pending until Allow completes the callback; rejected or revoked peers are not cached.
- `PeerRuntime` owns discovery (LAN UDP beacons and Tailscale Peer probing), direct WebSocket links, path-vector routing, in-memory source catalogs, event dedup/flood, and RPC forwarding. Starting/stopping the server starts/cancels all peer tasks through the Remote generation.
- `src-tauri/src/remote/events.rs` forwards local `agent://` events to peers with qualified ids and `sourceId`; received peer events emit the same Tauri event without calling desktop notifications or Web Push. Only the owner emits completion notifications.
- Qualified ids are `peer:<environmentId>:<localId>`. Local payloads stay bare; owner RPCs strip their own prefix. Remote RPC allowlist and scopes still apply; forwarded peer calls use `remote/rpc.rs::peer_method_allowed`.
- `src-tauri/src/peer/gateway.rs` routes desktop and remote RPC calls by source. Catalog commands accept an optional `source`; `agent_computers` returns visible sources and filters hidden peers for local clients. Remote Panel uses `peer_overview` and pairing commands.
