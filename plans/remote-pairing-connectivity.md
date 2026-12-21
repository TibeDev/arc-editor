---
status: draft
updated: 2026-12-21
---

# Remote pairing connectivity on laptops

## Goal

Pairing links and QR codes work from phones to Arc running on a laptop as reliably as on a desktop, with Home network and Tailscale enabled together.

- The panel offers the correct reachable route instead of hiding working routes behind a default.
- The desktop reports why a route is unavailable: firewall, wrong network interface, stale public host, Tailscale offline, or Tailscale Serve conflict.
- Arc Mobile falls back across every saved and newly returned route and recovers after network changes.

## Scope and non-goals

In scope:

- LAN address discovery and route ordering in `src-tauri/src/remote/mod.rs`.
- Stale `public_host` handling and per-interface route candidates.
- Remote status diagnostics for firewall, LAN, Tailscale, and route reachability readiness.
- Remote panel and settings pairing UI for selecting per-route QR codes and links, refreshing status, and firewall action visibility.
- Mobile route persistence, multi-route fallback, reconnect across routes, and clearer connection errors.
- Tests for route discovery and client route fallback.

Non-goals:

- Cloud relay or port forwarding over the internet without Tailscale/LAN.
- Replacing access-token pairing or session authentication.
- Changing the remote server port or protocol.
- Fixing mobile cleartext/native TLS policy unless diagnostics prove it is the failing layer.

## Findings

Verified 2026-12-21 against `vdb-ide` and the sibling `arc-mobile` checkout.

### Desktop routes and binding

- `src-tauri/src/remote/mod.rs` binds `0.0.0.0` when `lan_enabled`, otherwise `127.0.0.1` plus Tailscale IPv4 addresses when enabled and running.
- `lan_addresses()` collects private non-loopback IPv4 addresses from all interfaces without excluding virtual, VPN, container, or bridge interfaces.
- `lan_route_host()` prefers configured `public_host`, then a UDP default-route probe, then a ranked list of all LAN addresses. A stale `public_host` or a VPN/container primary address can make the single generated Home network link unreachable from a phone even while another interface works.
- `build_routes()` emits at most one `lan` route and one `tailscale` route. The LAN route is listed first. `RemotePanel.tsx` defaults its QR code to `status.url`, which is the first route with the access token, so by default only the first LAN link is shown as a QR code.
- Tailscale route selection prefers `https://<dns>` only when Serve is detected for the right port; otherwise it uses HTTP with MagicDNS or the first Tailscale IP. Diagnostics for Serve conflict, offline tailnet, or missing route are limited.
- `RemotePanel.tsx` auto-allows the firewall only after clicking Start. Auto-start at launch does not run that flow, and `firewallAllowed` is a stored flag rather than a fresh verification against the active firewall.
- `useRemoteStatus` fetches status on mount and a local change event, not on focus or reconnect, so route changes can remain stale in the panel.

### Mobile connection

- `arc-mobile/app/src/connection.ts` `resolveEnvironment` tries saved routes sequentially with a 2500 ms bootstrap timeout and updates the route. A stale first route can fail before a valid saved route is tried.
- Pairing merges the scanned route into the bootstrap routes. It should persist all routes returned by bootstrap and use the successful one as active.
- `websocketUrl` uses the active route base. On connection loss the app resolves the environment again, but a failed route may remain selected until another full resolve succeeds.
- Network/foreground handlers reconnect by remounting `RemoteApp`; listener lifetime is handled in `plans/agents-sync-and-prompt-delivery.md`.

## Decisions

### Discover usable interfaces, not every address

Build LAN candidates from IPv4 private addresses on active interfaces, excluding loopback, link-local, Tailscale, and known virtual interfaces (`docker`, `veth`, `br-`, `virbr`, `tun`, `tap`, `wg`, `utun`, `vmnet`, `vboxnet`, ZeroTier, and similar names). Rank the default-route interface first, then physical Ethernet/Wi-Fi private networks with existing private-address ranking.

Treat `public_host` as an explicit custom override only when configured and valid; show when it does not match a detected local address instead of silently preferring it over a working LAN address.

Return all usable LAN hosts as route candidates, not only one. Give routes stable identities separate from `kind` so two LAN candidates or a custom route can coexist; keep labels clear such as `Home network (192.168.x.x)` or the interface name if available. Keep Tailscale as its own route.

### Make the right route visible in pairing UI

Generate links and QR codes per route and show every available route, with QR selection explicit. Choose a sensible default: prefer an online Tailscale HTTPS route when Serve is healthy, otherwise the best ranked LAN route. Never hide another available route only behind a small per-route toggle.

Show route diagnostics near the links:

- LAN disabled or no usable LAN address.
- Active firewall with port not confirmed allowed, with an Allow firewall action visible whenever needed.
- Stored `public_host` not matching a local address.
- Tailscale installed but stopped/offline, disabled in settings, Serve serving another app, or HTTPS/VPN not ready.
- Refresh status on panel focus and after start/network changes.

Improve firewall handling: allow firewall on explicit Start, expose the action for auto-started servers, and verify the active firewall rule when possible instead of trusting only the stored flag.

### Mobile route fallback

Persist every bootstrap route and re-resolve across all saved routes in parallel with a short timeout, selecting the first successful bootstrap response that matches `environmentId`. Prefer Tailscale HTTPS when present and healthy, but always fall back to every LAN/Tailscale candidate.

- Update the saved active route and route list after successful bootstrap.
- On WebSocket disconnect, re-resolve routes and reconnect to a reachable one rather than retrying a dead host forever.
- Distinguish auth expiry/revoked session from network failure in the error shown to the user, and offer re-scanning the desktop QR when auth fails.
- Keep route probes authenticated with the stored credential and do not log tokens.

## Phases

1. LAN route discovery and candidate routes
   - Filter and rank usable interfaces, validate custom `public_host`, and emit multiple route candidates with stable ids and labels.
   - Update route link generation and mobile route parsing to accept the expanded route array without breaking existing saved routes.
   - Add Rust unit tests with mocked interfaces for VPN/Docker primary interfaces, stale `public_host`, multiple LAN networks, and Tailscale precedence.
   - Done when the laptop exposes all usable routes and chooses a reachable default.

2. Desktop pairing and diagnostics
   - Update `RemotePanel` and settings to show every route with its own QR and copy action, default intelligently, refresh status on focus, and display actionable diagnostics.
   - Surface firewall allow when running/auto-started with an active firewall.
   - Done when a laptop user can see and pick Tailscale or Home network links and diagnose a blocked firewall or stale host without logs.

3. Mobile route fallback and recovery
   - Persist all bootstrap routes, probe candidates in parallel, activate the working route, and re-resolve on connection loss.
   - Improve auth-versus-network errors and preserve pairing after route changes.
   - Done when a phone paired through either laptop route reconnects through the other route after Wi-Fi or Tailscale changes.

4. Verification
   - `npm run verify` in `vdb-ide`.
   - Mobile: `npm run build` in `/home/tibevdb/Documents/Apps/arc-mobile` and device tests on Wi-Fi and Tailscale.
   - Manual laptop scenario with both Home network and Tailscale enabled, including a VPN interface present, firewall enabled, stale public host set, and Tailscale offline then restored.

## Assumptions and unresolved decisions

- The laptop and phone are on the same home LAN or the same Tailscale tailnet; no relay is added.
- Interface-name filtering differs on Linux, macOS, and Windows; tests cover the rules and platform builds compile.

## Outcome

Pending implementation.
