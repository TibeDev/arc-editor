---
status: done
updated: 2026-12-04
---

> Archived 2026-12-04 after checking the code. The code is the source of truth; this plan is history.

# Arc Remote Development Plan

Status: research and proposal only. No source code has been changed.

Date: 2026-11-28.

Goal: let a browser on another device control Arc over a link, with no companion app on that device. The remote UI has two independent areas:

1. **Files** — read-only access to the project currently open in the desktop editor.
2. **Agents** — the real Agents workspace, with the same projects, threads, models, approvals, and questions as the desktop app.

The long-term target is access from anywhere. The first target is the local network with a pairing link, designed so Tailscale or a TLS tunnel can be added without changing the runtime model.

---

## 1. Current Architecture

### 1.1 Process and state ownership

Arc is a Tauri 2 application. The React renderer is not a server. It calls Rust with `invoke` and receives pushed state with `listen`.

The relevant split today:

- `src/App.tsx` owns desktop UI state: open workspace, file tree, tabs, editor groups, image viewer, watcher wiring, and the `internal:agents` tab.
- `src-tauri/src/lib.rs` owns Tauri commands for the terminal, workspace access gating, file watching, Git/GitHub, plugin processes, local HTTP servers, preview, and updates.
- `src-tauri/src/agent/manager.rs` owns the Agents domain in Rust: projects, providers, threads, runs, items, approvals, questions, provider processes, worktrees, persistence, and recovery.
- `src/lib/agents/store.ts` is a module-level client store. It calls `agentsApi` and applies events from `subscribeAgents`.
- `src/components/agents/*` renders the Agents workspace. `AgentsWorkspace.tsx` is already responsive: below 760 px it switches the sidebar to an overlay.

This is already close to the T3 Code model: execution and durable state live in one backend process, and the UI is a client of that process. Arc does not need a second server process. It needs an authenticated browser-facing entry point into the existing Rust backend.

### 1.2 How the current editor project works

The desktop workspace path is frontend state:

- `App.tsx` restores `localStorage["arc.lastWorkspace"]` and calls `refreshWorkspace` (`src/App.tsx:3353`).
- `openWorkspaceAtPath` calls `workspace_pick`, then `requestWorkspaceAccess`, then `refreshWorkspace` (`src/App.tsx:3374`).
- `refreshWorkspace` walks directories with `@tauri-apps/plugin-fs` `readDir` (`src/App.tsx:2979`). It ignores `node_modules`, `.git`, `dist`, `build`, `.next`, `target`, `__pycache__`, `.venv`, `venv`, `.cache`, and stops at 5,000 entries.
- File reads use `readFile` from `plugin-fs` (`src/App.tsx:860`).
- Images are rendered from bytes with an extension-to-MIME map (`src/App.tsx:618`, `src/App.tsx:861`).
- The backend watcher is started with `watch_project` and emits `fs-changed` (`src-tauri/src/lib.rs:3437`).
- Filesystem access is gated by Tauri capability scopes in `src-tauri/capabilities/default.json`: `$HOME`, `$DOCUMENT`, `$DOWNLOAD`, `$APPDATA`. `workspace_grant_access` extends the runtime scope for the chosen workspace (`src-tauri/src/lib.rs:612`).

Important gap: **the backend does not currently know the current editor workspace.** It only knows Tauri's allowed scopes. A remote server cannot safely read "the current project" until the current workspace is registered in Rust.

### 1.3 How the Agents workspace works

Rust owns all durable agent state:

- `AgentManager` is managed once in `run()` (`src-tauri/src/lib.rs:3881`).
- State is stored under `$APPDATA/dev.arc.ide/agent/`: `projects.json`, `providers.json`, `threads.json`, and per-thread JSONL records.
- `AgentManager` owns the active provider process, OpenCode HTTP client, Codex JSON-RPC client, ACP client, run state, approvals, and questions.
- Projects are independent of the editor workspace. An agent project is identified by an absolute `path` and a `trusted` flag (`src-tauri/src/agent/types.rs:5`).
- Threads bind to one project and one provider instance (`src-tauri/src/agent/types.rs:38`).
- The first chat in a Git project uses the project path. Later chats get a detached `git worktree` under `agent/worktrees/<thread-id>` (`src-tauri/src/agent/manager.rs:744`).
- Provider processes run as the OS user. Supervised mode maps to provider-native approvals; it is not a sandbox.

The Tauri commands are thin wrappers around this state:

- `agent_project_*`, `agent_provider_*`, `agent_thread_*`, `agent_model_list`, `agent_agent_list`, `agent_command_list`, `agent_skill_list`, `agent_approval_respond`, `agent_question_respond`, `agent_question_reject`, `agent_reconcile`.
- They are registered in `src-tauri/src/lib.rs:3815`.

State changes are pushed through named events:

- `agent://thread-updated`
- `agent://run-updated`
- `agent://item-updated`
- `agent://approval-requested`
- `agent://approval-resolved`
- `agent://question-requested`
- `agent://question-resolved`
- `agent://provider-status`
- `agent://notice`

The event constants are in `src-tauri/src/agent/events.rs`. `events::emit` wraps `AppHandle::emit`.

The frontend contract is `src/lib/agents/api.ts`: every operation is an `invoke` call, and `subscribeAgents` is a set of `listen` calls. The store in `src/lib/agents/store.ts` is UI-agnostic and can be reused by a browser client if the transport is replaced.

### 1.4 Existing network and HTTP code

There is no WebSocket server today. There are two hand-written HTTP servers:

- `plugin_http_server_start` binds a caller-supplied host and port and forwards requests to a plugin (`src-tauri/src/lib.rs:1464`).
- `create_local_http_server` binds loopback, serves a workspace folder for preview, has path traversal checks, connection limits, and live-reload injection (`src-tauri/src/lib.rs:2585`, `src-tauri/src/lib.rs:2749`).

Both are useful as references for path handling and connection limits. Neither has authentication, sessions, or WebSocket support. The remote feature should not reuse them as-is.

### 1.5 What can be reused without restructuring

- The entire `AgentManager` domain and persistence layer.
- Existing Tauri command bodies. They can be called from a remote dispatcher because the remote server has an `AppHandle` and can obtain `State<AgentManager>` and `State<ProcessManager>` with `app.state::<T>()`.
- Existing agent event payloads.
- `src/lib/agents/store.ts`, `useAgentsStore.ts`, and most of `src/components/agents/*`.
- The CodeMirror editor component for read-only code viewing.
- The existing image MIME map and image viewer behavior.
- Existing path traversal and connection-limit patterns from the local preview server.

### 1.6 What needs structural work

1. **Transport abstraction in the frontend.** `agentsApi` imports `invoke` and `listen` directly. A browser client needs the same API over HTTP/WebSocket.
2. **Backend current-workspace state.** The remote Files area needs an authoritative workspace path in Rust, not `localStorage`.
3. **Remote server lifecycle and authentication.** Nothing exists for pairing, sessions, scopes, or WebSocket.
4. **Remote frontend entry point.** The desktop bundle depends on Tauri IPC and plugin runtime. A separate browser entry is needed.
5. **Provider lifecycle semantics for multiple clients.** `AgentsWorkspace` stops the provider on unmount (`AgentsWorkspace.tsx:125`). If a remote tab closes, it must not stop the provider for the desktop and other clients.
6. **Project picker behavior.** `agent_project_pick` opens a native dialog on the host. A remote client cannot use it; remote project creation needs a path input instead.

---

## 2. Reference Analysis: T3 Code

T3 Code is a useful model because it has the same product shape: agents execute on one machine and several clients observe and control them.

### 2.1 T3 Code architecture

From the public internals docs:

- One **environment** is one running server plus the machine, filesystem, provider credentials, and state it owns.
- The server owns provider processes, terminals, Git, checkpoints, durable state, and project files.
- Web, desktop, and mobile are clients. A remote client must never substitute its own filesystem, provider credentials, or machine state.
- Clients connect over HTTP and WebSocket. Direct LAN, Tailscale, SSH, and the managed T3 Connect relay only change how the client reaches the server; they do not create a second execution model.
- A shared client runtime owns connection management and domain state across web, desktop, and mobile. Views differ by screen size; state machinery does not.
- The wire contract is typed and independently versioned. Subscriptions send only the state a client needs.
- Authentication is scoped per session. A pairing token creates a client session. The client exchanges it for short-lived WebSocket tickets. Each RPC checks its own required scope; a successful socket handshake grants no blanket authority.
- Sessions can be revoked. Raw pairing credentials are returned only once.
- The hosted web client stores its connection catalog in the browser and connects directly to each environment. It does not proxy traffic or hold server-side session state.
- Reconnection is owned by one supervisor with jittered backoff. Cached projections stay readable offline but never imply a live connection. Mutations are not auto-replayed on reconnect.
- The server advertises capabilities; clients do not assume version parity.
- Tailscale supplies a route. Authentication remains the environment's responsibility.

### 2.2 Lessons that apply to Arc

Adopt:

- One backend owns execution and files; browser clients never touch the host filesystem directly.
- HTTP for assets, auth, file reads, and bootstrap; WebSocket for commands and live events.
- Pairing token → session → short-lived socket authorization. Do not put a long-lived token in a WebSocket URL.
- Session scopes and revocation.
- A single client transport abstraction so desktop and remote share the Agents store and UI.
- Reconnect by refetching durable state, not by replaying user mutations.
- Network route and authentication are separate concerns.

Do not copy yet:

- Multi-environment client catalogs. Arc has one local environment for now.
- A hosted web app and managed relay. These add operational and trust complexity before the local feature works.
- DPoP, guest links, peer links, and MCP OAuth. Useful later; unnecessary for the first release.
- SQLite orchestration and effect workers. Arc's JSON/JSONL store and mutex-protected manager already work.

Differences from T3 Code:

- Arc's backend is Rust/Tauri, not Node. It already has a managed server-like state object.
- Arc has a real desktop editor project and a separate Agents project list. T3 Code's project model is centered on the agent workspace. Arc must preserve the separation explicitly.
- Arc's remote requirement is browser-only. T3 Code also ships native mobile clients. Arc can use the existing responsive Agents CSS instead.

---

## 3. Proposed Architecture

### 3.1 Core decision: embed an authenticated HTTP + WebSocket server in the Tauri Rust backend

The remote server lives in `src-tauri/src/remote/` and runs inside the Arc process.

It exposes:

- A browser SPA for the remote UI.
- Pairing, session, and CSRF endpoints.
- Read-only workspace file endpoints.
- One WebSocket RPC connection for Agents commands and events.
- A small bootstrap endpoint for initial state.

Why embed it:

- It can call the existing `AgentManager` and `ProcessManager` directly through `AppHandle::state`.
- It uses the same provider processes, worktrees, approvals, and persistence as the desktop. There is no second source of truth.
- It avoids a sidecar process, a second lifecycle, and a second IPC protocol.
- It makes multi-client synchronization natural: desktop and remote are both observers of the same Rust state and the same Tauri events.

Alternatives considered:

| Option | Why not now |
| --- | --- |
| Separate Node/Go server that shells out to Arc | Duplicates agent state, process ownership, and persistence. Requires a new IPC bridge. |
| Expose the existing Tauri webview over HTTP | The Tauri renderer requires Tauri IPC and capability injection. It cannot run in a plain browser. |
| SSH port forwarding only | Not a browser link, and still needs a shell/SSH client on the phone. Useful later as a transport route, not the product. |
| WebRTC | Adds signaling, NAT traversal, and a second media/data stack for no benefit over WebSocket. |
| Desktop app on the remote device | Explicitly rejected by the requirements. |

### 3.2 Transport split

Use two transports for different jobs:

- **HTTP** for static assets, pairing, session management, bootstrap, workspace directory listing, and file/image bytes.
- **WebSocket** for agent commands, agent events, workspace-change events, and connection health.

Why not WebSocket for everything:

- Browser image loading and file downloads are simplest as HTTP with cookies and correct MIME types.
- Static assets should be cacheable and range-capable.
- Keeping file bytes out of the command socket avoids blocking the event stream with large payloads.

Why not REST + SSE:

- SSE is one-way. Agent commands would still need POST endpoints, doubling the surface.
- WebSocket matches the existing `invoke` + `listen` model: one request/response channel plus pushed events.

### 3.3 Backend module layout

```text
src-tauri/src/remote/
  mod.rs          start/stop/status commands and managed state
  config.rs       persisted remote config (bind mode, port, allowed hosts)
  auth.rs         pairing tokens, sessions, cookies, scopes, CSRF
  server.rs       axum router, static assets, middleware, lifecycle
  fs.rs           current workspace resolution and safe read-only file access
  ws.rs           WebSocket upgrade, connection loop, heartbeat
  rpc.rs          method dispatcher that calls existing Tauri commands
  events.rs       Tauri event → broadcast forwarding
  audit.rs        optional metadata audit log
```

Add the module in `src-tauri/src/lib.rs` with `mod remote;` and manage `RemoteServerState` in `run()`.

Recommended dependencies:

```toml
axum = { version = "0.8", features = ["ws", "macros"] }
tokio = { version = "1", features = ["net", "sync", "time", "rt"] }
rust-embed = "8"          # release: embed the remote SPA
if-addrs = "0.13"         # LAN address discovery for the pairing link
sha2 = "0.10"             # token hashes
base64 = "0.22"           # pairing/session token encoding
tower-http = { version = "0.6", features = ["fs", "limit", "trace"] } # optional
```

`getrandom` is already a dependency and can generate tokens. `serde` and `serde_json` are already present.

Do not add TLS inside Arc for v1. TLS termination belongs to Tailscale Serve, Caddy, or another reverse proxy. This keeps certificate management out of the app and avoids shipping a private key store.

### 3.4 Remote frontend build

Add a second Vite entry:

```text
remote.html
src/remote/main.tsx
src/remote/RemoteApp.tsx
src/remote/transport.ts
src/remote/files/
```

Build output goes to `dist-remote/`. `rust-embed` embeds it in release builds. In debug builds, serve `dist-remote/` from disk so frontend changes only need `npm run build:remote`.

Add npm scripts:

```json
"build:remote": "vite build --config vite.remote.config.ts",
"build": "tsc -b && vite build && npm run build:remote"
```

The remote SPA must not import the plugin runtime, terminal WASM, updater, or Tauri-only modules. It imports only:

- React.
- The shared agents store, API, types, and components.
- A read-only code viewer and image viewer.
- Remote transport and file API modules.
- Shared theme CSS variables.

Why a separate entry instead of one bundle with a runtime flag:

- The desktop bundle assumes `window.__TAURI_INTERNALS__`.
- The plugin runtime is broad and security-sensitive. It should not be reachable from a remote page.
- The remote page needs a stricter CSP and a smaller dependency graph.

### 3.5 Shared frontend transport abstraction

Create `src/lib/transport.ts`:

```ts
export type Transport = {
  invoke<T>(command: string, args?: Record<string, unknown>): Promise<T>;
  listen<T>(event: string, handler: (payload: T) => void): Promise<() => void>;
};

export function setTransport(next: Transport): void;
export function invoke<T>(command: string, args?: Record<string, unknown>): Promise<T>;
export function listen<T>(event: string, handler: (payload: T) => void): Promise<() => void>;
```

Desktop keeps the current behavior by defaulting to a Tauri adapter that calls `@tauri-apps/api/core` and `@tauri-apps/api/event`.

Remote calls `setTransport(createWebSocketTransport())` before rendering.

Then change `src/lib/agents/api.ts`:

- Replace the direct `invoke` import with the transport `invoke`.
- Replace the direct `listen` import with the transport `listen`.

This is the smallest change that lets the existing `agentsApi`, `subscribeAgents`, `store.ts`, and all Agents components run unchanged over WebSocket.

### 3.6 Reusing Tauri command bodies

Do not reimplement agent logic in the remote server.

The remote dispatcher can call the existing command functions directly:

```rust
let agent = app.state::<AgentManager>();
let processes = app.state::<ProcessManager>();
let status = agent::manager::agent_provider_start(
    app.clone(),
    agent,
    processes,
    provider_instance_id,
).await?;
```

This works because Tauri commands are ordinary Rust functions. `AppHandle::state::<T>()` returns the same `State<T>` the command wrapper receives from Tauri.

The remote dispatcher should support these methods first:

```text
agent_project_list
agent_project_add
agent_project_remove
agent_project_set_trust
agent_provider_list
agent_provider_status
agent_provider_start
agent_provider_stop
agent_provider_restart
agent_thread_list
agent_thread_create
agent_thread_open
agent_thread_rename
agent_thread_set_model
agent_thread_set_permission_mode
agent_thread_set_provider
agent_thread_archive
agent_thread_delete
agent_thread_send
agent_thread_interrupt
agent_model_list
agent_agent_list
agent_command_list
agent_skill_list
agent_approval_respond
agent_question_respond
agent_question_reject
agent_reconcile
```

Do not expose `agent_project_pick` remotely. It opens a native host dialog and would block a browser request. The remote UI uses a path input that calls `agent_project_add`.

This approach has one consequence: remote commands bypass the desktop capability scope for agent project paths, exactly as the desktop Agents tab already does. That is acceptable only because a paired remote session is defined as full control. The Files API must still be strictly scoped to the current editor workspace.

### 3.7 Backend current-workspace state

Add `WorkspaceState`:

```rust
pub struct WorkspaceState {
    current: Mutex<Option<PathBuf>>,
}
```

Add commands:

- `workspace_set_current(root: String) -> Result<String, String>` — canonicalize, verify directory, store, emit `workspace://changed`.
- `workspace_current() -> Option<String>` — return the canonical path.

Call `workspace_set_current` from `App.tsx`:

- After a successful `requestWorkspaceAccess` and `refreshWorkspace` in `openWorkspaceAtPath`.
- After the startup restore path succeeds.

The backend watcher already starts from the same workspace path. The remote Files area reads from `WorkspaceState`, not from a remote-supplied root. A remote request may supply a relative subpath only.

This is the authoritative link between the desktop editor and the remote Files area. If the desktop switches from Project A to Project B, `workspace://changed` is broadcast and remote Files clients refresh automatically.

Do not store the workspace only in `localStorage`. Remote clients would then need to trust a client-supplied path, which would turn the Files API into an arbitrary filesystem read endpoint.

### 3.8 Agent event forwarding

In `remote/events.rs`, register global Tauri listeners for:

```text
agent://thread-updated
agent://run-updated
agent://item-updated
agent://approval-requested
agent://approval-resolved
agent://question-requested
agent://question-resolved
agent://provider-status
agent://notice
fs-changed
workspace://changed
```

Each listener serializes an envelope:

```json
{ "event": "agent://item-updated", "payload": { "...": "..." } }
```

and sends it to a `tokio::sync::broadcast` channel.

Each WebSocket connection subscribes to that channel and writes envelopes to its socket. Use a bounded channel (for example 1,024 messages). If a client falls behind, close its socket with a "resync required" reason; the client reconnects and refetches durable state. This prevents one slow phone from growing memory without bound.

No new agent event types are needed. The desktop and remote clients receive identical payloads.

### 3.9 Bootstrap and reconnect

Add a remote bootstrap payload:

```json
{
  "workspace": "/home/user/project",
  "projects": [],
  "providers": [],
  "threads": [],
  "providerStatus": {},
  "version": "0.1.4-beta.4"
}
```

The client sequence on load or reconnect:

1. Open the WebSocket and start buffering incoming events.
2. Send `remote_bootstrap`.
3. Apply the bootstrap snapshot.
4. Drain buffered events.
5. If a thread was open, call `agent_thread_open` to refetch its full detail.
6. Refetch the current directory listing if the Files area is visible.

Why refetch instead of replaying a long event log:

- Agent items, runs, approvals, and questions are already persisted in the manager and in per-thread JSONL.
- `agent_thread_open` returns the full thread detail.
- The remote client does not need a durable event cursor for correctness.
- Missing events during a disconnect are recovered by the refetch.

Do not queue and replay user mutations after a reconnect. A `send` that failed because the socket dropped must be retried explicitly by the user, or it could duplicate a message.

### 3.10 Multiple clients

All connected clients share one `AgentManager` and one workspace. Each client keeps its own UI selection (active project, active thread, open file), so two devices can view different threads at once. State changes are broadcast to all of them.

Consequences to handle:

- `AgentsWorkspace` currently calls `store.stopProvider()` on unmount. Add a `stopProviderOnUnmount` prop, default `true` for desktop and `false` for remote. Otherwise closing a remote tab kills the provider for the desktop and every other device.
- Provider start is idempotent enough for multiple mounts; keep the existing auto-start effect.
- `agent_thread_open` updates `last_visited_at` globally. This is harmless but means "last visited" is shared across devices. Acceptable for v1.
- Pending approvals and questions are global. Whichever client answers first resolves them for all clients; the resolution event updates every UI.
- There is no per-client presence or "who is viewing" indicator in v1. Add later if needed.

### 3.11 Performance and resource use

- File tree: list one directory per request. Do not send a full 5,000-entry tree to a phone.
- File reads: cap text reads (for example 2 MB) and stream images. Reject unsupported binary previews with a clear message.
- Agent events: broadcast only; no per-client database queries. A slow client is disconnected, not buffered forever.
- Provider processes: unchanged. Remote control does not spawn a second provider.
- Static assets: cache with content hashes from Vite; embed in release.
- Heartbeat: ping every 20–30 seconds; close dead sockets after two missed pongs.

---

## 4. Connection Strategy

### 4.1 Phase 1: local network with a pairing link

Default behavior:

- The server binds `127.0.0.1` and is disabled until the user enables Remote Development.
- Enabling LAN access binds `0.0.0.0` (or a selected interface) on a configured port, default `4780`.
- The desktop shows a link:

```text
http://192.168.1.42:4780/#pair=<one-time-token>
```

- The fragment is not sent in the HTTP request. The remote page reads it with JavaScript, posts it to `/api/pair`, then removes it from the URL with `history.replaceState`.
- The pairing token is single-use and expires after 10 minutes.
- The response sets an HttpOnly session cookie and returns a CSRF token.

Why a fragment instead of a query parameter:

- Fragments are not sent to the server or to any hosting origin.
- The token does not appear in server access logs.
- The page can exchange it immediately and strip it from history.

### 4.2 Pairing and session flow

```text
Desktop                         Browser
  |                                |
  | create one-time pairing token  |
  |-------------------------------→|
  |   GET /#pair=<token>           |
  |                                | read fragment
  |   POST /api/pair {token}       |
  |←-------------------------------|
  |   Set-Cookie: arc_session=...  |
  |   { csrfToken }                |
  |-------------------------------→|
  |   GET /api/bootstrap           |
  |   GET /api/ws (upgrade)        |
```

Session rules:

- Session token: 32 random bytes, base64url.
- Store only `SHA-256(sessionToken)` on disk.
- Cookie: `HttpOnly; SameSite=Strict; Path=/; Max-Age=2592000` (30 days).
- Add `Secure` when the request arrived over HTTPS or a trusted loopback proxy reports `X-Forwarded-Proto: https`.
- CSRF: require `X-Arc-CSRF: <token>` on all state-changing HTTP requests. WebSocket upgrades require a same-origin `Origin` check.
- Revocation deletes the session hash. Existing WebSocket connections are closed on revoke.
- Sessions list shows label, created, last seen, and scopes; never the raw token.

Why not a permanent static password:

- A static password is easy to leak and hard to rotate per device.
- A one-time pairing link can be revoked by revoking its session.
- A pairing link is still sensitive. The UI must say "treat this link like a password."

Why not put the session token in the WebSocket URL:

- URLs leak into logs, history, and proxy telemetry.
- The cookie is HttpOnly and never readable by page JavaScript.
- If a short-lived socket ticket is added later, keep the cookie for HTTP and mint a ticket for the socket.

### 4.3 Phase 2: internet access

Do not port-forward the Arc server directly to the public internet.

Recommended routes, in order:

1. **Tailscale Serve** on the host:

   ```sh
   tailscale serve https / http://127.0.0.1:4780
   ```

   Tailscale provides the route and TLS; Arc still enforces its own sessions. Devices on the tailnet do not need Arc installed, but they do need Tailscale. This is the safest option when the user owns all devices.

2. **Tailscale Funnel** for a public HTTPS URL with no client app:

   ```sh
   tailscale funnel 4780
   ```

   Funnel exposes the service to the public internet. Arc pairing and session auth still apply, but the attack surface is now the public internet. Make this an explicit opt-in with a warning.

3. **Cloudflare Tunnel or another reverse proxy with TLS** for users who do not want Tailscale. The Arc server stays bound to loopback; the tunnel provides HTTPS.

4. **Arc-managed relay** much later, only if the simpler routes are insufficient. A relay is a product and an operational burden. It is not needed for v1.

Design constraints that keep these routes possible:

- Bind address is configurable; default loopback.
- The server works correctly behind a reverse proxy: validate `Host`, accept a configured public hostname, and honor `X-Forwarded-Proto` only from a trusted loopback peer.
- No absolute URLs are baked into the SPA. Use relative `/api/...` paths.
- TLS is terminated outside Arc.
- Session cookies can be marked `Secure` when TLS is present.
- The pairing link generator can produce a Tailscale hostname instead of a LAN IP.

Why not build TLS into Arc:

- Certificate issuance and renewal, private key storage, and platform differences add significant complexity.
- Tailscale and reverse proxies already solve this well.
- A self-signed certificate creates browser warnings and a worse phone experience.

---

## 5. Remote Interface Structure

The remote UI is not a simplified dashboard. It is the real Agents experience plus a read-only project browser, adapted to screen size.

### 5.1 Top-level navigation

```text
┌──────────────────────────────────────────────┐
│ Arc Remote        [Files] [Agents]   status  │
├──────────────────────────────────────────────┤
│                                              │
│   Files area or Agents area                  │
│                                              │
└──────────────────────────────────────────────┘
```

On narrow screens, use a bottom tab bar or a compact top switcher. The two areas keep separate navigation state:

- Files: current path, selected file, image zoom.
- Agents: active project, active thread, sidebar open/closed, composer draft.

Switching tabs must not reset the other area.

### 5.2 Files area

Purpose: inspect the project currently open in the desktop editor.

Components:

- Directory tree or breadcrumb + list. A lazy list is better on phones than a deep tree.
- File preview:
  - Code and text: read-only CodeMirror with the existing theme and language mapping.
  - Images: `<img>` from an authenticated file endpoint.
  - Unsupported binary: metadata and a download link.
- Project header: workspace name and path, read-only indicator.
- Refresh button and live updates from `fs-changed`.
- Error states for access denied, file too large, deleted file, and workspace changed.

Required endpoints:

```text
GET /api/workspace/tree?path=<relative>
GET /api/workspace/file?path=<relative>
GET /api/workspace/meta?path=<relative>
```

Rules:

- The root is always `WorkspaceState.current`. A request cannot specify a different root.
- `path` is relative. Reject absolute paths, `..`, NUL bytes, and Windows drive prefixes.
- Canonicalize the resolved path and require `resolved.starts_with(canonical_root)` using `Path::starts_with`, not string prefixes.
- Deny symlinks whose canonical target escapes the root.
- Apply the same ignore list as the desktop tree for directory listings.
- Hide dotfiles by default. Add an explicit remote setting later if needed.
- Serve code as `text/plain; charset=utf-8`, never as `text/html`.
- Serve only safe image types: PNG, JPEG, GIF, WebP, BMP, ICO, AVIF. Do not serve SVG as active content.
- Set `X-Content-Type-Options: nosniff`, `Cross-Origin-Resource-Policy: same-origin`, and a restrictive CSP on raw file responses.
- Cap text responses and return a clear "file too large" error.
- No writes in v1.

Why not reuse the desktop's full-tree scan:

- The desktop scans up to 5,000 entries for local rendering. Sending that to a phone is wasteful and slow.
- Lazy directory listing is simpler to keep correct under file changes.
- The backend can enforce path rules once, in one place.

### 5.3 Agents area

Purpose: feature parity with the desktop Agents tab.

Reuse:

- `AgentsWorkspace`
- `AgentSidebar`
- `AgentConversation`
- `AgentComposer`
- `AgentTranscript`
- `AgentModelPicker`
- `AgentModePicker`
- `AgentBranchPicker`
- `AgentApprovalCard`
- `AgentQuestionCard`
- `ProviderIcon`
- `store.ts` and `useAgentsStore.ts`

Remote-specific changes:

- Add `stopProviderOnUnmount?: boolean` to `AgentsWorkspace`; pass `false` remotely.
- Add `allowOpenInEditor?: boolean`; pass `false` remotely, or map the action to the Files area without changing the desktop workspace. The safest v1 behavior is to hide "Open project in editor" remotely.
- `editorWorkspace` can be the current workspace path for display, but dirty-file confirmation and save-all are desktop-only. Pass empty dirty paths and a no-op save function.
- Project creation uses a path input instead of `agent_project_pick`.
- The sidebar's narrow-screen overlay already works; keep it.
- Add a connection banner when the WebSocket is reconnecting.
- Add a tab title or badge for pending approvals/questions, because a phone user may not see the conversation.

Feature parity checklist:

- [ ] List projects and threads.
- [ ] Add a project by path.
- [ ] Remove a project.
- [ ] Set project trust.
- [ ] List providers and status.
- [ ] Start, stop, and restart a provider.
- [ ] Create, open, rename, archive, and delete a thread.
- [ ] Switch provider for a thread.
- [ ] Switch model.
- [ ] Switch permission mode.
- [ ] Send a message.
- [ ] Interrupt a run.
- [ ] View transcript items, reasoning, tool calls, and errors.
- [ ] Approve or reject an approval.
- [ ] Answer or reject a question.
- [ ] List models, agents, commands, and skills.
- [ ] Reconcile after reconnect.

### 5.4 Separation of project contexts

The two areas must never share a project root:

- Files area root = `WorkspaceState.current`, controlled by the desktop editor.
- Agents area projects = `AgentManager.projects`, controlled by the Agents tab.

The remote UI must not:

- Change the desktop workspace when an agent project is selected.
- Browse an agent project through the Files API.
- Treat an agent project as the editor project.

The remote UI may:

- Show the desktop workspace path in the Files header.
- Show agent project paths in the Agents sidebar.
- Offer a future explicit "open this agent project on the desktop" action, which would call a desktop command after confirmation. Not in v1.

---

## 6. Agent Integration Details

### 6.1 RPC contract

WebSocket messages:

```json
{ "id": 7, "method": "agent_thread_send", "params": { "threadId": "thread_...", "text": "..." } }
```

Response:

```json
{ "id": 7, "result": "run_..." }
```

Error:

```json
{ "id": 7, "error": "Stop the running agent before deleting this chat." }
```

Event:

```json
{ "event": "agent://item-updated", "payload": { "id": "item_...", "kind": "assistant" } }
```

The method names and parameter names mirror the existing Tauri commands and `agentsApi` calls. This keeps the frontend adapter trivial.

### 6.2 Dispatcher implementation

`remote/rpc.rs` should:

1. Parse the envelope and method name.
2. Deserialize `params` into a per-method argument struct with `#[serde(rename_all = "camelCase")]`.
3. Check the session scope for the method.
4. Obtain `AppHandle`, `State<AgentManager>`, and `State<ProcessManager>`.
5. Call the existing command function.
6. Serialize the result or error.

Scopes:

| Scope | Methods |
| --- | --- |
| `agents:read` | list projects, providers, threads, models, agents, commands, skills, thread open |
| `agents:operate` | send, interrupt, approvals, questions, create/rename/archive/delete thread, set model/mode/provider |
| `agents:admin` | add/remove project, set trust, start/stop/restart provider, reconcile |
| `files:read` | workspace tree, file, meta |

Default pairing for the owner grants all four. The scope model exists so a future read-only link or guest link is possible without redesign.

### 6.3 Provider lifecycle

- Remote mount should ensure the selected provider is running, as the desktop does.
- Remote unmount must not stop the provider.
- Provider stop/restart remains an explicit user action, available to all paired clients.
- If two clients race to start a provider, the existing `provider_lock` serializes them.

### 6.4 Approvals and questions

These are the most important remote interactions.

- Approval and question events are broadcast like any other agent event.
- The remote UI shows pending cards in the conversation and a badge in the tab bar.
- A response from any client resolves the request for all clients.
- The resolution event updates every client.
- If a client reconnects, `agent_thread_open` returns pending approvals and questions.
- Do not auto-approve anything remotely. The user must see the request and decide.

### 6.5 Messages and runs

- `agent_thread_send` returns a run id after the message is accepted.
- The transcript is updated by `agent://item-updated` and `agent://run-updated`.
- The remote composer should disable send while disconnected and show a retry path on failure.
- Do not optimistically append a user message unless the existing store already does; the authoritative user item arrives through events and persistence.

### 6.6 Agent project creation

Remote "Add project" flow:

1. User enters an absolute path.
2. Client calls `agent_project_add`.
3. Server validates the path is a directory and canonicalizes it.
4. Project appears in the sidebar and is broadcast through `agent://notice`.

Recommended server policy for remote project paths:

- Default allow paths under the OS user's home directory.
- Allow the current editor workspace.
- Allow paths of already-registered agent projects.
- Reject other paths unless a future "full remote control" setting is enabled.

Why add this restriction:

- A paired session is powerful, but an accidental `/` or `/etc` project add is not useful and increases blast radius.
- The desktop app can still add any path locally.
- The restriction is a small validation layer, not a sandbox.

This policy must be enforced in the remote dispatcher, not only in the UI.

### 6.7 Worktrees

Worktree creation already runs inside `agent_thread_create`. Remote use does not change it.

- The first chat uses the main project path.
- Later chats get a detached worktree under app data.
- Deleting a thread or project removes its worktree.
- The remote UI must show the same confirmation text as desktop for worktree deletion, because remote changes are discarded.

---

## 7. Security

### 7.1 Threat model

A paired remote session can:

- Read files in the current editor workspace.
- Control AI agents that run commands as the Arc OS user.
- Start, stop, and reconfigure provider processes.
- Add projects, which agents can then modify.
- Approve commands and answer agent questions.

This is effectively remote code execution as the desktop user. The design must make that explicit and make accidental exposure difficult.

### 7.2 Network exposure

Defaults:

- Remote server disabled.
- When enabled, bind `127.0.0.1` first.
- LAN binding requires an explicit toggle.
- Public internet binding is never a direct option. Use Tailscale Funnel or a reverse proxy.

Rules:

- Never port-forward the Arc port on a router.
- Never expose plain HTTP to the public internet.
- Tailscale is a route, not authentication. Arc still checks its own sessions.
- If a public URL is enabled, show a persistent warning in Settings and in the remote UI.

### 7.3 Authentication and authorization

- One-time pairing token, 10-minute expiry, single use.
- Store only token hashes.
- 30-day session cookie, HttpOnly, SameSite=Strict.
- CSRF header on state-changing requests.
- Origin check on WebSocket upgrade and POST.
- Host allowlist to prevent DNS rebinding.
- Per-method scopes.
- Revoke individual sessions and "revoke all."
- Rate-limit pairing attempts (for example 10 per minute per IP).
- Constant-time comparison for token hashes.
- No tokens in URLs after pairing, logs, or error messages.

Why not Basic auth:

- Browsers cache credentials and the UX is poor on phones.
- It does not provide revocation or per-device sessions.

Why not OAuth:

- Arc has no account system.
- A local pairing flow is simpler and does not require an external identity provider.

### 7.4 File access

- Root is fixed to the current editor workspace.
- Canonicalize and prefix-check every path.
- Reject traversal and symlink escapes.
- Read-only.
- No HTML execution from file responses.
- No SVG as active content.
- Size limits and MIME allowlists.
- Hidden files off by default.
- No access to agent worktrees through the Files API unless the editor workspace is that worktree.

### 7.5 WebSocket

- Require a valid session cookie at upgrade.
- Require a same-origin `Origin` header.
- Check the Host header against the configured allowlist.
- Bound message size (for example 1 MB for commands).
- Bound broadcast buffering; drop slow clients with a resync reason.
- Heartbeat and idle timeout.
- Close sockets on session revoke.

### 7.6 Agent-specific risks

- Agents can run arbitrary commands. Remote approval is a real security decision, not a UI convenience.
- Supervised mode is not a sandbox. Say this in the remote UI.
- Remote clients can change permission modes. Keep the existing mode picker, but show a warning when switching to a permissive mode.
- Remote project add can expose new directories to agents. Apply the path policy in Section 6.6.
- Do not expose the terminal in v1. Agents already execute commands; adding a remote shell increases risk without being required by the current goal.
- Do not expose plugins or the Build wizard in v1.

### 7.7 Audit and recovery

Recommended metadata audit log in app data:

```json
{"ts":"...","session":"...","method":"agent_thread_send","threadId":"...","result":"ok"}
```

- Do not log message text, file contents, or secrets.
- Rotate or cap the file.
- Show recent remote sessions in Settings.
- Provide "revoke all sessions" and "stop remote server."

### 7.8 Residual risks to document

- A stolen pairing link grants full control until the session is revoked.
- A browser on a compromised device can control Arc while the session is valid.
- Plain HTTP on a LAN can be observed by other devices on that LAN. Pairing links and cookies should be treated as sensitive. Prefer Tailscale or TLS for untrusted networks.
- File reads are protected against traversal, but canonicalize-then-open has a small symlink race window. Read-only access and workspace-only roots limit the impact. A later hardening step can use `openat`/`O_NOFOLLOW` or a capability-based filesystem crate.
- Remote control is OS-user-level control. There is no per-agent OS sandbox.

---

## 8. Implementation Roadmap

### Phase 0 — Foundations

Goal: make the existing frontend transport-agnostic and give Rust an authoritative workspace.

Tasks:

1. Add `src/lib/transport.ts` with Tauri and remote adapters.
2. Change `src/lib/agents/api.ts` to use the transport.
3. Add `WorkspaceState` and `workspace_set_current` / `workspace_current` in Rust.
4. Emit `workspace://changed` when the current workspace changes.
5. Call `workspace_set_current` from `App.tsx` on open and restore.
6. Add `stopProviderOnUnmount` and `allowOpenInEditor` props to `AgentsWorkspace`.
7. Verify desktop behavior is unchanged: `npm run build`, `cargo test`.

Exit criteria:

- Desktop Agents still works.
- Rust knows the current workspace.
- No remote server exists yet.

### Phase 1 — Remote server skeleton and pairing

Goal: a browser can open the remote SPA and establish an authenticated session.

Tasks:

1. Add dependencies and `src-tauri/src/remote/`.
2. Add persisted remote config under app data (`remote.json`), with `enabled`, `port`, `bindMode`, `allowedHosts`.
3. Add `remote_start`, `remote_stop`, `remote_status`, `remote_pair_create`, `remote_sessions_list`, `remote_session_revoke`, `remote_config_get`, `remote_config_set`.
4. Bind loopback by default.
5. Serve the remote SPA with a strict CSP.
6. Implement pairing token creation, hashing, expiry, single use, and cookie sessions.
7. Implement CSRF, Origin, and Host checks.
8. Add a minimal Settings UI in `SettingsPanel.tsx`: enable, bind mode, port, status, copy pairing link, revoke sessions.
9. Add tests for token hashing, expiry, single use, cookie parsing, and Host/Origin rejection.

Exit criteria:

- A phone on the same LAN can open a pairing link and load the shell.
- An unpaired request gets 401.
- A revoked session gets 401.
- No agent or file access is exposed yet.

### Phase 2 — Files area

Goal: browse and view the current editor project from the browser.

Tasks:

1. Implement `remote/fs.rs` with root resolution, path validation, ignore rules, and MIME handling.
2. Add `/api/workspace/tree`, `/api/workspace/file`, `/api/workspace/meta`.
3. Add file size limits and safe response headers.
4. Build the remote Files UI: directory list, breadcrumbs, code viewer, image viewer, error states.
5. Subscribe to `workspace://changed` and `fs-changed`.
6. Add tests for traversal, symlink escape, hidden files, MIME allowlist, and workspace switching.

Exit criteria:

- Remote Files always follows the desktop workspace.
- Switching the desktop workspace updates remote Files.
- Agent project paths are not browsable through Files.
- Images render; code is read-only.

### Phase 3 — Agents area

Goal: feature parity with the desktop Agents tab.

Tasks:

1. Implement WebSocket upgrade and the RPC dispatcher.
2. Forward all agent events and `agent://notice`.
3. Implement `remote_bootstrap`.
4. Reuse the agents store and components in `src/remote/`.
5. Add the path-based project add flow.
6. Disable provider stop on remote unmount.
7. Hide desktop-only actions.
8. Add reconnect, resync, and connection status UI.
9. Add pending-approval/question badges.
10. Add tests for RPC argument parsing, scope checks, and event envelope serialization.

Exit criteria:

- A remote client can do everything in the parity checklist.
- Desktop and remote see the same threads, runs, approvals, and questions.
- Closing a remote tab does not stop the provider.
- Reconnecting restores the open thread and pending requests.

### Phase 4 — Hardening and multi-device

Goal: make the feature safe enough to leave running.

Tasks:

1. Session list, revoke one, revoke all.
2. Pairing rate limits and audit log.
3. WebSocket message limits, heartbeat, slow-client handling.
4. File response hardening: nosniff, CORP, CSP, no SVG active content.
5. Remote project path policy.
6. Browser tab title and badge for pending approvals.
7. Load test with multiple clients and a long transcript.
8. Manual security review of every remote method and file path.

Exit criteria:

- Two devices can use Arc at once without breaking each other.
- A revoked device is disconnected.
- A slow or dead device does not grow server memory.
- The remote UI clearly warns that agents run with the desktop user's permissions.

### Phase 5 — Internet access

Goal: optional secure access from outside the LAN without installing an Arc app on the client.

Tasks:

1. Add a "Network access" section that explains LAN, Tailscale, and reverse proxy options.
2. Detect a Tailscale IP or hostname and offer a Tailscale pairing link.
3. Document `tailscale serve` and `tailscale funnel` commands.
4. Support a configured public hostname and `X-Forwarded-Proto` from a trusted loopback proxy.
5. Mark cookies `Secure` when TLS is present.
6. Show a persistent public-exposure warning when Funnel or a public proxy is configured.
7. Do not add an Arc-managed relay in this phase.

Exit criteria:

- A user can pair over Tailscale without port forwarding.
- A public HTTPS URL works through a reverse proxy with TLS.
- The app never silently binds to the public internet.

### Phase 6 — Future work

- Read-only guest links.
- File editing with optimistic concurrency and conflict detection.
- Remote terminal.
- Per-client presence and active-thread indicators.
- Push notifications for approvals and questions.
- PWA install and offline shell.
- Multiple environments and saved connections.
- An Arc-managed relay only if Tailscale and reverse proxies are insufficient.
- Optional per-agent OS sandboxing, which is a separate security project.

---

## 9. File-Level Change Map

### Frontend

| File | Change |
| --- | --- |
| `src/lib/transport.ts` | New. Tauri and WebSocket transports. |
| `src/lib/agents/api.ts` | Use transport `invoke`/`listen`. |
| `src/lib/agents/store.ts` | Minor: reconnect/resync hooks if needed; keep domain logic. |
| `src/components/agents/AgentsWorkspace.tsx` | Add `stopProviderOnUnmount`, `allowOpenInEditor`; remote-safe behavior. |
| `src/components/agents/AgentSidebar.tsx` | Optional: path-based add-project flow for remote. |
| `src/App.tsx` | Call `workspace_set_current` on open and restore. |
| `src/components/SettingsPanel.tsx` | Remote Development settings section. |
| `remote.html` | New Vite entry. |
| `src/remote/main.tsx` | New. Sets transport and renders. |
| `src/remote/RemoteApp.tsx` | New. Files/Agents shell. |
| `src/remote/files/*` | New. Tree, code viewer, image viewer. |
| `vite.remote.config.ts` | New. Separate build output. |
| `package.json` | Add `build:remote`; update `build`. |

### Backend

| File | Change |
| --- | --- |
| `src-tauri/Cargo.toml` | Add axum, tokio, rust-embed, if-addrs, sha2, base64. |
| `src-tauri/src/lib.rs` | Add `mod remote;`, manage remote state, register commands. |
| `src-tauri/src/remote/mod.rs` | New. Lifecycle and managed state. |
| `src-tauri/src/remote/config.rs` | New. Persisted config. |
| `src-tauri/src/remote/auth.rs` | New. Pairing, sessions, cookies, scopes. |
| `src-tauri/src/remote/server.rs` | New. Router, static assets, middleware. |
| `src-tauri/src/remote/fs.rs` | New. Workspace file access. |
| `src-tauri/src/remote/ws.rs` | New. WebSocket loop. |
| `src-tauri/src/remote/rpc.rs` | New. Command dispatcher. |
| `src-tauri/src/remote/events.rs` | New. Event forwarding. |
| `src-tauri/src/remote/audit.rs` | New. Optional audit log. |
| `src-tauri/src/agent/manager.rs` | No domain rewrite. Possibly small visibility changes if a command is not callable. |

### Docs

| File | Change |
| --- | --- |
| `AGENTS.md` | Add remote architecture and security notes after implementation. |
| `README.md` | Add remote setup and the "treat the link like a password" warning. |
| `plans/remote-development-plan.md` | This document. |

---

## 10. Verification Plan

### Automated

- `cargo test` in `src-tauri/`.
- Add Rust tests for:
  - Pairing token hash, expiry, single use.
  - Session cookie parsing and revocation.
  - Host and Origin rejection.
  - CSRF rejection.
  - Path traversal and symlink escape.
  - MIME allowlist and size caps.
  - RPC argument parsing and scope checks.
  - Event envelope serialization.
  - Slow-client disconnect behavior.
- `npm run build` (typecheck plus desktop build).
- `npm run build:remote` (remote typecheck/build).
- `cargo fmt` and `cargo clippy`.

### Manual

1. Desktop only: open a workspace, use Agents, confirm no behavior change.
2. Enable remote on loopback; open the pairing link in a browser on the same machine.
3. Pair a phone over LAN; browse folders, open code, open images.
4. Switch the desktop workspace; confirm remote Files follows.
5. Create an agent thread remotely; send a message; approve a tool call.
6. Answer an agent question remotely.
7. Open a second browser; confirm both see the same thread updates.
8. Close one browser; confirm the provider keeps running.
9. Kill Wi-Fi on the phone; reconnect; confirm the thread and pending approvals restore.
10. Revoke the session; confirm the browser is disconnected and cannot reconnect.
11. Attempt traversal, absolute paths, and a symlink outside the workspace; confirm denial.
12. Run behind Tailscale Serve; confirm HTTPS and `Secure` cookies.

---

## 11. Decisions Summary

| Decision | Choice | Main reason | Alternative rejected |
| --- | --- | --- | --- |
| Server location | Embed in Tauri Rust backend | Reuses AgentManager and event model | Separate sidecar duplicates state |
| Browser transport | HTTP + WebSocket | Files over HTTP, commands/events over WS | REST+SSE doubles command surface |
| Frontend reuse | Transport abstraction over existing agents API | Reuses store and UI; low duplication | Rewrite remote Agents UI |
| Agent command reuse | Call existing Tauri command functions via `AppHandle::state` | No domain rewrite | New parallel agent API |
| Workspace source of truth | Rust `WorkspaceState` | Remote must not trust client paths | `localStorage` path |
| File access | Read-only, current workspace only | Matches requirement and limits risk | Browse all agent projects |
| Auth | One-time pairing token → HttpOnly session cookie | Revocable, no token in URLs | Static password; bearer in localStorage |
| Socket auth | Session cookie + Origin/Host checks | No long-lived token in WS URL | Token in query string |
| Network | Loopback default; LAN opt-in; Tailscale/proxy for internet | Avoids public exposure | Direct port forwarding |
| TLS | Terminate outside Arc | Avoid certificate/key management | Built-in TLS |
| Remote UI | Real Agents workspace + Files tab | Requirement: not a simplified dashboard | Mobile-only dashboard |
| Terminal | Not in v1 | Agents already execute; reduce risk | Full terminal remotely |
| Plugins | Not in v1 | Broad JS surface; not required | Remote plugin runtime |

---

## 12. Open Questions

1. Should remote project add be limited to `$HOME` by default, or should it mirror desktop full control immediately?
2. Should the pairing link default to LAN IP, Tailscale hostname, or both when available?
3. Should the desktop show a confirmation when a remote client starts or stops a provider?
4. Should remote sessions be limited to one active device at a time, or allow many?
5. Should the Files area show hidden files when the desktop setting is enabled, or always hide them remotely?
6. Is a read-only guest link needed before file editing?
7. Should remote approvals require a desktop confirmation for "always" decisions, or is full parity required?

Recommended defaults: home-scoped project add, show both links when available, no extra desktop confirmation, many devices, hide hidden files remotely, no guest links in v1, full parity for approvals with clear warnings.
