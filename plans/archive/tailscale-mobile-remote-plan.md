---
status: done
updated: 2026-12-04
---

> Archived 2026-12-04 after checking the code. The code is the source of truth; this plan is history.

# Arc Tailscale Remote Access and Mobile Plan

Status: proposal only. No source code changes yet.

Date: 2026-11-28.

Goal: make Arc reachable outside the home network with **Tailscale only**. No relay, no Cloudflare Tunnel, no port forwarding, no public exposure.

Target experience:

1. **At home**: phone or browser opens the normal LAN link. No Tailscale needed.
2. **Away**: user enables the Tailscale app on the phone. Arc connects over the tailnet.
3. **Native app**: remembers the environment and its routes. It tries LAN first, then Tailscale. If both fail, it tells the user to enable Tailscale.
4. **Future**: a relay can be added behind the same route model. It is not part of this plan.

---

## 1. Why this fits Arc

Arc already has the right shape:

- The desktop owns execution, files, agents, and durable state.
- The remote server exposes HTTP and WebSocket RPC.
- The remote SPA is a separate client.
- A future native app can use the same RPC.

Tailscale only changes how the client reaches the desktop. It does not change ownership or execution. That is the T3 Code route model.

---

## 2. Current state

### 2.1 Remote server

- `src-tauri/src/remote/mod.rs` starts an axum server on `0.0.0.0:<port>`.
- A persistent access token lives in `remote.json`.
- The token is embedded in the link fragment: `#access=<token>`.
- The first visit exchanges the fragment token for an HttpOnly `arc_session` cookie.
- `remote_status` returns `url`, `tailscaleUrl`, `addresses`, `firewall`, and sessions.
- `lan_addresses()` returns non-loopback IPv4 addresses, excluding `100.64.0.0/10`.
- `primary_lan_address()` uses the default-route IP.
- `tailscale_address()` finds a `100.64.0.0/10` address.
- `link_host()` prefers `publicHost`, then the LAN address, then the Tailscale address.
- `status()` builds the primary URL and a second Tailscale URL using the raw `100.x` address over HTTP.

### 2.2 Remote web client

- `src/remote/RemoteApp.tsx` connects with the browser cookie and WebSocket.
- It has Files and Agents tabs.
- It uses `src/lib/transport.ts` to swap Tauri IPC for WebSocket RPC.
- The remote SPA is built by `vite.remote.config.ts` into `src-tauri/remote-dist`.

### 2.3 Native app

There is no native app yet. The existing WebSocket RPC and bootstrap endpoint are the intended base.

### 2.4 Gaps

- Tailscale uses the raw IP, not the stable MagicDNS name.
- Tailscale access is HTTP only. Browsers need HTTPS for some APIs.
- There is no route list. The client gets one primary URL and one Tailscale URL.
- The client does not probe routes or fall back.
- There is no environment ID for native pairing and route validation.
- The server host allowlist does not explicitly cover MagicDNS or `*.ts.net`.
- The remote web UI has no "outside access" flow.
- No native app shell, secure credential storage, or network-change handling exists.

---

## 3. Design

### 3.1 Route model

Introduce an explicit route list shared by the web UI and native app.

```ts
type RemoteRouteKind = "lan" | "tailscale";

type RemoteRoute = {
  kind: RemoteRouteKind;
  url: string;        // origin only, no token
  host: string;       // hostname used for Host/Origin checks
  secure: boolean;    // https
  label: string;      // "Home network" or "Tailscale"
};
```

`remote_status` and `/api/bootstrap` return routes plus `environmentId`.

Rules:

- LAN route: `http://<lan-ip>:<port>`.
- Tailscale route: `https://<magicdns-name>` when Serve is active, otherwise `http://<magicdns-name>:<port>`.
- Never report `127.0.0.1` as a shareable route.
- Sort LAN first for the default client preference.
- Keep the access token out of the route list. The client adds `#access` when opening a new device for the first time.

### 3.2 Stable environment ID

Add `environmentId` to `remote.json` once:

- random 128-bit ID, generated at first start, never rotated by link reset.
- expose in bootstrap and the pairing payload.
- native app stores it with the saved environment.
- route probes accept a route only if bootstrap returns the same environment ID.

This prevents connecting to a different Arc instance that happens to answer on a reused LAN IP.

### 3.3 Tailscale discovery

Add a small Tailscale detector in Rust. Prefer the CLI:

```sh
tailscale status --json
```

Parse:

- `BackendState` (for example `Running`).
- `Self.DNSName` (strip the trailing dot).
- `Self.TailscaleIPs`.
- `Self.HostName`.
- `MagicDNSSuffix` if present.
- `Self.Online`.

Cache the result for a few seconds.

Fallbacks:

- If the CLI is missing, keep the current `100.64.0.0/10` interface detection.
- If MagicDNS is unavailable, use the raw `100.x` address.
- Never block server start when Tailscale is missing or stopped.

Recommended route preference:

1. `https://<dns-name>` if Tailscale Serve is active.
2. `http://<dns-name>:<port>` if Serve is not active.
3. `http://<100.x>:<port>` as the last fallback.

Use the MagicDNS name because it survives address changes.

### 3.4 Tailscale Serve for HTTPS

Tailscale Serve gives a trusted HTTPS origin on the tailnet without Cloudflare or certificates managed by Arc.

Recommended command, verified against the installed Tailscale version:

```sh
tailscale serve --bg http://127.0.0.1:4780
```

Expected result: `https://<machine>.<tailnet>.ts.net` proxies to the local Arc server.

Implementation choice:

- Arc should not run Serve silently on first start.
- Show a **Enable Tailscale HTTPS** action in the Remote panel.
- Run or guide the command, then show the HTTPS route.
- Keep `0.0.0.0` binding for LAN access. Serve connects over loopback.
- Add a disable action: `tailscale serve --https=443 off` or the version-appropriate equivalent.

If Serve is unavailable:

- Keep the tailnet HTTP route.
- Tailnet traffic is still encrypted by WireGuard.
- Warn that some browser APIs need HTTPS.

### 3.5 Host and Origin checks

Extend `host_allowed` in `src-tauri/src/remote/server.rs`:

- Keep configured `allowedHosts`.
- Keep `publicHost`.
- Allow `localhost`, loopback, and IP literals.
- Allow the detected MagicDNS name.
- Allow hostnames ending in `.ts.net` only when they match the detected tailnet DNS name. Do not allow arbitrary DNS names.
- Allow the Tailscale interface addresses.
- Require `Origin` to match the request host when present.

Add tests for:

- MagicDNS host allowed.
- Other `*.ts.net` host rejected.
- Tailnet IP allowed.
- Public DNS name rejected unless configured.

### 3.6 Access link and sessions

Current token and session model stays.

Changes:

- Link generation uses the selected route.
- The Remote panel shows the LAN link and the Tailscale link.
- Each link contains the same access token.
- Sessions remain shared across routes because they are keyed by token hash, not by origin.
- Keep `Reset link` to rotate the token and revoke all devices.
- Native app pairing uses the same token once, then stores a long-lived device session or token in Keychain/Keystore.

Do not add a second auth system for Tailscale. Tailscale identity is network access, not Arc authorization.

### 3.7 Native app route manager

Future app stack is out of scope, but the behavior is fixed:

1. Load saved environment: `environmentId`, token/device credential, routes.
2. Start with the last working route.
3. Probe with `GET /api/bootstrap` and a short timeout, for example 2 seconds.
4. Validate `environmentId`.
5. On failure, try the next route in order.
6. Save the route that worked.
7. Re-probe on app foreground and on network change.
8. When every route fails:
   - If a Tailscale route exists, show "Enable Tailscale" with install/open instructions.
   - If no Tailscale route exists, show "Open Arc on the desktop" or "Connect to home Wi-Fi".

Mobile platform notes:

- Arc cannot turn Tailscale on or off. It is a system VPN.
- iOS and Android users install the official Tailscale app.
- iOS on-demand rules can auto-connect Tailscale away from home Wi-Fi. That is a Tailscale setting.
- Arc can deep-link to the Tailscale app or store page, but must work when that fails.
- Store the Arc token in Keychain/Keystore, never in plain AsyncStorage.

### 3.8 Pairing flow for native

1. Desktop Remote panel shows a QR code.
2. QR payload contains:
   - `environmentId`
   - route list
   - one-time pairing token
   - protocol version
3. Native app exchanges the one-time token for a device session.
4. Desktop stores the device name, public key, scopes, and last seen.
5. App stores the environment and device credential.
6. Next launch auto-connects. No QR needed.

The existing link fragment is the web version of this flow. The native flow can reuse the token exchange or add a device key exchange later. Do not block v1 on public-key crypto.

### 3.9 Network and lifecycle behavior

- Desktop keeps the server running while Arc is open.
- Tailscale reconnects on its own. Arc should not depend on a specific tailnet IP.
- If the LAN IP changes, the next `remote_status` reports the new LAN route.
- MagicDNS keeps the Tailscale route stable.
- If the desktop sleeps, clients show offline and reconnect when it wakes.
- Add heartbeat and exponential backoff on the client.
- Do not cache a dead route as preferred forever.

---

## 4. UX

### 4.1 Desktop Remote panel

Add or change:

- **LAN link**: click to copy. Shown when a LAN address exists.
- **Tailscale link**: click to copy. Shown when Tailscale is running.
- **Enable Tailscale HTTPS** action when Serve is not active.
- Status line: "Tailscale running" or "Tailscale not detected".
- Keep the persistent link warning and Reset link.
- Do not add relay or Cloudflare controls.

### 4.2 Remote web UI

- On load, use the route that served the page.
- If the connection fails, show "Reconnecting" and retry.
- Optional: a route switcher showing LAN and Tailscale when both are known.
- When opened over HTTP on the tailnet, show a small note that HTTPS is recommended for full browser features.

### 4.3 Native app onboarding

- **Scan QR** or **Enter link**.
- Detect LAN route. If it works, save and connect.
- If LAN fails, try Tailscale route.
- If Tailscale fails, show:
  - "Install Tailscale" if not installed.
  - "Open Tailscale and enable the VPN" if installed but off.
  - "Make sure Arc is running on your desktop" if Tailscale is on but the host is offline.
- Show the environment name and last connected route.

---

## 5. Security

- Tailscale ACLs limit which devices can reach the host.
- Arc access token and sessions are still required.
- Keep scoped sessions, revocation, and idle expiry.
- Keep rate limits on access attempts.
- Do not enable Tailscale Funnel. Funnel makes the route public.
- Do not expose the Arc port on the public internet.
- Reset link must invalidate old links and sessions.
- Native credentials go in Keychain/Keystore.
- Log route failures without logging tokens.

---

## 6. Implementation phases

### Phase 0: Tailscale detection

Files:

- `src-tauri/src/remote/mod.rs`

Tasks:

- Add `tailscale status --json` detection.
- Return MagicDNS name and tailnet IPs in `remote_status`.
- Prefer MagicDNS over raw IP.
- Keep the interface fallback.
- Cache detection briefly.

### Phase 1: Route list in the backend

Files:

- `src-tauri/src/remote/mod.rs`
- `src-tauri/src/remote/config.rs`
- `src/lib/remote.ts`

Tasks:

- Add `environmentId` to `remote.json`.
- Add `routes: RemoteRoute[]` and `environmentId` to status and bootstrap.
- Keep `url` and `tailscaleUrl` as compatibility aliases for now.
- Add route host to the allowlist.

### Phase 2: HTTPS via Tailscale Serve

Files:

- `src-tauri/src/remote/mod.rs`
- `src-tauri/src/remote/server.rs`
- `src/components/RemotePanel.tsx`
- `src/components/RemotePanel.css`

Tasks:

- Detect whether Serve is active.
- Add enable and disable actions.
- Add the HTTPS route when active.
- Update allowlist for `*.ts.net`.
- Show clear errors when the Tailscale CLI or permission is missing.

### Phase 3: Remote web route support

Files:

- `src/remote/RemoteApp.tsx`
- `src/remote/session.ts`
- `src/lib/transport.ts`

Tasks:

- Consume the route list.
- Retry connection on the same origin.
- Show route state.
- Keep token and session behavior unchanged.

### Phase 4: Native app foundation

Tasks:

- Create the app shell.
- Store environment ID, credential, and routes securely.
- Implement route probing and fallback.
- Implement QR pairing.
- Implement reconnect and network-change handling.
- Reuse `/api/bootstrap` and `/api/ws`.

Do not fork the RPC. Use the same methods as the remote SPA.

### Phase 5: Polish

- On-demand Tailscale guidance per platform.
- Last-route memory.
- Clear offline states.
- Session and device management.
- Optional direct P2P later, with relay as a separate future plan.

---

## 7. Testing

### Rust unit tests

- Tailscale JSON parsing: DNS name, IPs, offline state, missing fields.
- Route ordering: HTTPS MAGICDNS, HTTP MagicDNS, raw IP.
- Host allowlist: MagicDNS allowed, other `*.ts.net` rejected, tailnet IP allowed.
- Environment ID persists and survives link reset.

### Manual matrix

1. Same Wi-Fi, Tailscale off: LAN link works.
2. Same Wi-Fi, Tailscale on: LAN route preferred.
3. Outside, Tailscale on: MagicDNS route works.
4. Outside, Tailscale off: clear "enable Tailscale" state.
5. Tailscale Serve on: HTTPS link works and is trusted.
6. Tailscale Serve off: HTTP tailnet route still works.
7. Desktop sleep and wake: client reconnects.
8. LAN IP change: new LAN route appears, tailnet route still works.
9. Link reset: all clients lose access and must re-pair.
10. Native app cold start at home and away.

---

## 8. Non-goals

- Relay service.
- Cloudflare Tunnel.
- Port forwarding.
- Tailscale Funnel or public exposure.
- Public-key device pairing in v1.
- P2P hole punching.
- Background push notifications.

Those can be added later behind the route model. Relay is the future no-Tailscale option. This plan deliberately avoids it.

---

## 9. Open questions

1. Which native stack: React Native/Expo, Swift/Kotlin, or Tauri Mobile?
2. Should Arc run `tailscale serve` itself or only show the command?
3. Which Tailscale Serve command form does the minimum supported version accept?
4. Should the native app keep a long-lived token or a short-lived session with refresh?
5. Do we need an environment name separate from the workspace path for the app list?
6. How much Tailscale status should be shown when the CLI is missing but the interface exists?

---

## 10. Recommendation

Build Phase 0 and Phase 1 first. They are small, testable, and make both the web UI and the future native app route-aware.

Then add Tailscale Serve for HTTPS. Then build the native app on the same routes and RPC.

This gives you:

- LAN at home.
- Tailscale away from home.
- Persistent phone pairing.
- No relay, no Cloudflare, no port forwarding.
- A clean path to add relay later without changing clients.
