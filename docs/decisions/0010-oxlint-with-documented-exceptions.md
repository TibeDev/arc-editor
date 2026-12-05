# 0010 Oxlint replaces ESLint with a documented exception list

Status: accepted

## Context

The project used ESLint with a warnings ratchet. The quality overhaul moved the lint rules to `@cloudflare/oxlint-config` on Oxlint. A passing baseline first kept the existing refactors reviewable, then each rule was enabled and its findings fixed or explicitly kept off.

## Decision

`oxlint.config.ts` is the only lint configuration. Rules stay off only for a stated reason: style churn the project rejects, or dynamic Tauri, plugin and provider payloads that are validated where they are consumed. Temporary offs are not used.

## Consequences

- `scripts/check-lint.mjs` keeps the warnings ratchet on top of Oxlint.
- The remaining off rules are visible in one block with their finding counts and the boundary reason.
- Enabling a new rule starts by removing its off line and fixing the reported findings, not by adding a new off line.
- Folder-scoped overrides still carry the agent and remote import restrictions, and the JS plugin still runs `arc/icon-button-name`.
