# 0006 The remote server is never exposed to the internet directly

Status: accepted

## Context

The remote server can start agents that run commands on the desktop. It speaks plain HTTP on loopback, Tailscale, or (opt-in) the LAN.

## Decision

Arc binds loopback plus Tailscale addresses by default and `0.0.0.0` only when LAN mode is on. TLS terminates in Tailscale Serve or a reverse proxy. Arc never offers port forwarding, tunnels, or a public relay.

## Consequences

- Do not add options that bind a public interface or open a tunnel.
- Pairing links expire, sessions are capped and revocable, and every RPC checks its scope.
