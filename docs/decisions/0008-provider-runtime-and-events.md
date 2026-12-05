# 0008 One provider runtime and typed provider events

Status: accepted

## Context

`AgentState` held a separate OpenCode server, Codex client and ACP client, plus an active provider id. Each provider decoded its wire frames straight into state mutations, so the same concept had three implementations.

## Decision

`AgentState.runtime` holds at most one `ProviderRuntime`: `OpenCode`, `Codex` or `Acp`. Its `RuntimeCommon` carries the provider id, generation, version, binary and start metadata. Providers decode their frames into `ProviderEvent` values, and one reducer applies them to the transcript ledger.

## Consequences

- Starting a provider replaces the single runtime; provider-specific maps stay with the running provider.
- Network calls stay outside the `AgentState` mutex, guarded by `provider_lock`.
- Golden transcript tests compare decoded events and transcript state per provider.
- Adding a provider means adding a runtime variant and an event adapter, not another state field.
