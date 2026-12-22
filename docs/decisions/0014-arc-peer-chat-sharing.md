# 0014 Arc peer chat sharing

Status: accepted

## Context

Arc computers on different devices should show each other's live Agents chats without a cloud relay, offline cache, or shared account. Browser/mobile Remote sessions already grant full agent access, but reusing `remote-sessions.json` for computer-to-computer links would let pairing link expiry, the 20-session cap, and link resets break direct peers.

## Decision

- **Separate peer credentials.** Direct peers persist in `peers.json` (mode `0600`) with a hashed inbound token and an outbound token per record. Hidden computer ids share the file as a local-only list. Peer tokens never touch `AuthStore`, access links, or Web Push; `remote_link_reset` leaves peers alone. Disconnecting removes the record, adds its inbound hash to the bounded revoked list, and rejects stale tokens with a distinct revoked error over both HTTP and WebSocket auth.
- **Paired scopes, allowlisted RPC.** Authenticated peer links receive the same Remote scopes and pass the same RPC allowlist and scope table. RPC forwarding is explicit (`agent_*` methods with qualified ids), each hop authorizes its direct peer, and path vectors reject loops with a bounded hop count.
- **Qualified owner ids.** Entities crossing a computer boundary use `peer:<environmentId>:<localId>`. Local desktop and Remote clients keep bare local ids, and owner-qualified ids strip only at the owner. Events carry `sourceId`; catalogs are cached in memory and dropped when a route disappears.
- **Transitive trust with local hidden filtering.** Discovering reachable computers propagates path-vector adverts and catalog/event floods across direct links. Hiding an indirect computer is presentation-only for the hiding computer and its local clients; routing, forwarding, and propagation continue.
- **Owner-only notifications.** Only the owner computer's `AgentManager` emits desktop notifications and Web Push. Relayed peer events update live UI state through Tauri events and Remote sockets without calling notification or push emitters.
- **Plain LAN caveat.** LAN discovery and pairing use plain HTTP; Tailscale HTTPS is recommended. No public relay or cloud account is added.

## Consequences

- Arc-to-Arc linking lives under the existing Remote Development server lifecycle; stopping Remote cancels discovery, links, timers, and in-flight requests.
- The shared frontend store keys state by globally unique ids and keeps per-source provider/status/model/catalog slices; a disappearing or hidden source clears its projects, chats, panes, details, and catalogs.
- Peer channel evolution can add more Remote surfaces without changing pairing, while the v1 UI exposes only collated Agents chats.
