---
name: arc-agent-provider
description: Recipe for adding or changing an Agents provider in Arc (OpenCode, Codex, ACP drivers like Claude, Cursor, Grok, Pi, or terminal providers like FreePi and Freebuff) - catalog entry, install recipes, detection, launch args, provider kind, icon, and docs.
---

# Add or change an Agents provider

Read `src-tauri/src/agent/AGENTS.md` first. Verified against commit `1c0afcf` (FreePi and Freebuff terminal providers).

## Steps

1. **Catalog.** Add a `ProviderRecipe` to `RECIPES` in `src-tauri/src/agent/catalog.rs`: `driver`, `binaries`, `npx_package`, `requires` (helper binaries), ACP `args` and `env`, `install` (`Install::Npm(package)`, `Install::Script { unix, windows }`, or the manual variant), `docs_url`, `login_hint`. `every_driver_has_a_recipe` fails until this exists.
2. **Seed.** Add `(driver, "<driver>-default", "Label")` to `seed_providers` in `src-tauri/src/agent/manager/state.rs`.
3. **Kind.** Protocol providers speak ACP (`acp.rs`), OpenCode (`opencode.rs`), or Codex (`codex.rs`). For ACP, `acp_launch` resolves through the catalog; no new adapter is needed if the CLI speaks ACP v1. Terminal providers go into `is_terminal_driver` and `terminal_binary` in `src-tauri/src/agent/manager/terminal.rs`; Rust then refuses start, send, and handoff.
4. **Detection.** `catalog::detect` and `availability` report `installed`, `npx`, `missing`, or `missingDependency`. Add a test beside the existing detection tests when the provider has helpers or npx fallback.
5. **Logging.** Only `[agent] event=timing step=... driver=... ms=...` lines. No args, prompts, or env values. Errors append the redacted `StderrTail`.
6. **Frontend.** Add the icon in `src/components/common/ProviderIcon.tsx`. Add the driver to the `agentEnabledProviderIds` keywords in `src/components/settings/ai/AgentsSettings.tsx`. Terminal providers render through `src/components/agents/DesktopAgentsWorkspace/AgentTerminalPane.tsx` automatically when `kind` is `"terminal"`.
7. **Preview fixture.** Add the provider to `src/dev/fixtures/agents.ts` if it changes what the sidebar or picker shows.
8. **Docs.** Update the provider list in `src-tauri/src/agent/AGENTS.md` and the Agents paragraph in `README.md`.
9. **Parity.** Provider lists reach arc-mobile through `agent_provider_list`; ask the arc-mobile parity question when the UI changes.

## Proof

`npm run verify` (catalog tests run in `cargo test`).
