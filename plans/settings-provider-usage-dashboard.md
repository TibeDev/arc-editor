---
status: draft
updated: 2026-12-10
---

# Provider Usage Dashboard in Settings

## Goal

Split the desktop Settings panel so speech-to-text moves to its own **Speech** tab, and replace the speech block in **Agents** with a provider usage dashboard.

Each provider card shows:

- remaining or used quota for the provider's current usage window
- a clean usage chart with the current period, a dashed limit line, and a forecast
- average usage per day
- projected period usage and an estimated exhaustion date

The layout follows the reference screenshot, but the visuals use Arc tokens, `src/ui` primitives, and Arc copy. It must not copy the reference styling.

## Scope and non-goals

In scope:

- New `speech` Settings category. Move `SpeechToTextSettings` out of the Agents page without changing any stored setting value.
- New Rust-backed usage service with one Tauri command and per-provider adapters.
- Live quota for OpenCode Go, Codex/ChatGPT, Claude, Grok, and Antigravity when their supported surface is available.
- Provider cards for every supported provider. Cursor, Muse, Pi, FreePi, and Freebuff show **Usage not reported**.
- Local history backfill from OpenCode and Claude logs, merged with Arc's own periodic snapshots.
- Per-provider chart, average per day, forecast, exhaustion estimate, stale/error/signed-out states.
- Search index entries for the new speech category and the usage dashboard.

Non-goals:

- Billing, plan changes, or purchasing quota.
- OAuth token refresh or storing provider credentials in Arc.
- User-defined monthly budgets for providers that do not report quota.
- Background polling while Settings is closed.
- Remote SPA or Arc Mobile parity in this plan. The usage UI is desktop Settings only.
- A new AppSettings field. `APP_SETTINGS_VERSION` stays `13`.

## Findings

Verified on 2026-12-10 in this repository and against current provider docs and local data. The working tree already has unrelated uncommitted changes in `src-tauri/src/agent/manager/golden.rs`, `src-tauri/src/agent/manager/runtime/opencode.rs`, `src/components/agents/AgentTranscript.tsx`, and `src/components/agents/AgentsWorkspace.css`. They are out of scope and must not be modified by this work.

### Settings UI

- `src/components/SettingsPanel.tsx:32` holds `settingsCategories`: `appearance`, `effects`, `editor`, `terminal`, `ai`, `remote`, `general`, `notifications`, `updates`, `plugins`. `ai` is labeled **Agents** with description `Agent providers and speech to text.`
- `src/components/SettingsPanel.tsx:45` holds `SETTINGS_NAV_GROUPS`: Personalize `[appearance, effects, editor, terminal]`, Workspace `[ai, remote]`, Application `[general, notifications, updates, plugins]`.
- The active category is persisted under `arc.settings.category`. `readSettingsCategory` maps legacy values and validates against `settingsCategories`.
- `SettingsPage`, `SettingsSection`, `SettingRow`, `SettingToggleRow`, and `SettingSlider` are local helpers. `SettingsSection` has no action slot. `SettingRow` renders `data-setting-id`.
- `SpeechToTextSettings` is at `src/components/SettingsPanel.tsx:335`. It uses `sttApi`, a consent `Dialog`, and rows `agentSpeechToTextEnabled`, `agentSpeechToTextModel`, `agentSpeechToTextModelFiles`, `agentSpeechToTextActivation`, and `agentSpeechToTextShortcut`.
- The Agents page is at `src/components/SettingsPanel.tsx:987`. It contains the provider enable/disable grid, a terminal note, and then `SpeechToTextSettings` at line 1015.
- The provider grid uses `agentsApi.listProviders()` loaded in a `useEffect` at line 538, `settings.agentEnabledProviderIds`, `ProviderIcon`, and a `Badge` for terminal providers.
- `src/lib/settingsIndex.ts` defines `SettingsCategoryId`. Speech rows currently use category `ai`, section `Speech to text`. Provider row `agentEnabledProviderIds` uses category `ai`, section `Providers`.
- `SettingsPanel` warns in development when a rendered `[data-setting-id]` is missing from the index, or an index entry has no rendered row.

### Design constraints

- `scripts/check-ui.mjs` rejects raw colors, raw sizes, raw fonts, raw z-index, and raw durations. New UI must use `--app-*`, `--font-*`, `--space-*`, `--radius-*`, `--motion-*`, and `--z-*` tokens.
- `--space-md` is a legacy alias and must not appear in new code.
- Lucide icon sizes are limited to 14, 15, 16, and 20. Reuse `src/ui` primitives; no raw `button` or `input` elements.
- Sentence case, no uppercase transforms. Charts need an accessible text summary and must not rely on color alone.

### Backend and data

- `src-tauri/src/lib.rs` registers commands in `generate_handler!` starting at line 188, with agent commands at lines 266-271 and STT at line 302.
- App data is `app.path().app_data_dir()`, with existing subsystems writing under it. `fsutil::write_private_file` writes private app-data files atomically.
- `src-tauri/Cargo.toml` has `ureq` 2 with TLS, `serde`, `serde_json`, `tokio`, `dunce`, and `keyring`. It has no direct SQLite or date crate. `chrono` and `rusqlite` are not direct dependencies.
- Rust provider helpers already exist:
  - `src-tauri/src/agent/codex.rs` spawns `codex app-server --listen stdio://` and exposes `CodexClient::request`.
  - `src-tauri/src/agent/jsonrpc.rs` handles JSON-RPC over stdio.
  - `src-tauri/src/agent/manager/mod.rs` owns provider processes and the one-provider-at-a-time runtime.
  - `provider_process::resolve_binary` and `run_with_timeout` handle external CLIs.
- Local OpenCode data:
  - `~/.local/share/opencode/auth.json` contains an `opencode-go` key entry.
  - `~/.local/share/opencode/opencode.db` is SQLite. Its `session` table has `cost`, token columns, `model` JSON with `providerID`, and `time_created`.
- Local Claude data:
  - `~/.claude/projects/**/*.jsonl` contains `timestamp`, `message.usage`, `message.model`, and sometimes `totalCostUSD`.
  - `~/.claude/.credentials.json` contains `claudeAiOauth.accessToken`, refresh fields, scopes, and subscription metadata. On macOS the fallback is Keychain item `Claude Code-credentials`.
- Available quota surfaces:

| Provider | Surface | Window |
| --- | --- | --- |
| OpenCode Go | `GET https://opencode.ai/zen/go/v1/usage` with the `opencode-go` key from `auth.json` | rolling, weekly, monthly |
| Codex / ChatGPT | `codex app-server` -> `account/rateLimits/read` | primary, secondary, optional monthly spend |
| Claude | `GET https://api.anthropic.com/api/oauth/usage` with OAuth token, beta header `oauth-2025-04-20` | five-hour and seven-day |
| Grok | `grok usage --json` | weekly |
| Antigravity | `agy usage --json` | weekly and five-hour groups |
| Cursor | No non-interactive usage command | not reported |
| Muse, Pi, FreePi, Freebuff | No account quota surface | not reported |

- OpenCode Go usage response shape: `{ usage: { rolling, weekly, monthly } }`, each window has `status`, `percent`, and `resetsAt`.
- Codex `account/rateLimits/read` returns `rateLimits` with primary/secondary windows (`usedPercent`, `windowDurationMins`, `resetsAt`), credits, and an optional `individualLimit` with decimal used/limit strings and `remainingPercent`. Call it with `{ excludeResetCreditDetails: true }`.
- Claude usage response has `five_hour` and `seven_day` windows with utilization percent and `resets_at`, and newer `limits[]` entries for session, weekly all, and weekly scoped limits.
- Claude's endpoint is undocumented, aggressively rate limited, and must not be polled often. Do not refresh its token. A 401 means signed out; a 429 returns stale data with a timestamp.
- Cursor's `/usage` is interactive only. Grok and Antigravity are supported through their own CLI commands rather than by reading their OAuth tokens.

## Decisions

1. **Every supported provider gets a card.** Providers without a supported surface show **Usage not reported** and are not hidden. No invented limits.
2. **Speech moves to a new top-level Settings category named Speech.** It goes in the Workspace nav group between Agents and Remote. No setting value or version change.
3. **History combines local logs and Arc snapshots.** Backfill is preferred over showing an empty chart for the first days.
4. **Official surfaces only.** OpenCode, Codex, and Claude use their existing HTTP/app-server surfaces. Grok and Antigravity run their official CLI usage commands. Cursor is not reported because it has no non-interactive command.
5. **Rust owns usage data.** The frontend never reads credentials or calls provider APIs. One command returns a typed overview.
6. **Per-provider windows win over a monthly assumption.** A provider card labels the window it actually has (monthly, weekly, five-hour). The chart uses the longest available window.
7. **Backend dependencies:** add `rusqlite` with the bundled SQLite feature to read OpenCode's local database, and `chrono` for parsing RFC 3339 timestamps and computing periods. Both are already present transitively in `Cargo.lock`.
8. **History storage:** `$APPDATA/dev.arc.ide/usage/history.json`, private file mode, versioned schema, hourly snapshots, 180-day cap. Only aggregates are stored. No tokens, prompts, or credentials.
9. **Caching and rate limits:** live quota cached for at least 60 seconds. Claude gets a longer minimum interval, at least 5 minutes, plus stale data on failure. Manual refresh bypasses the short cache but not provider minimums.
10. **Forecast is honest.** Linear fit over the current period. Fewer than two points spanning at least 6 hours shows **Not enough history yet** instead of a guessed date.

## Phases

### Phase 1: Split Settings categories

- Add `speech` to `SettingsCategoryId` in `src/lib/settingsIndex.ts`.
- Add a Speech category to `settingsCategories` with label `Speech` and description `Dictation for the Agents composer.`
- Add `speech` to `SETTINGS_NAV_GROUPS` Workspace group, order `[ai, speech, remote]`.
- Add a `SettingsPage` with `title="Speech"`, `hidden={activeCategory !== "speech"}`.
- Move `SpeechToTextSettings` into that page unchanged.
- Remove the speech render from the Agents page.
- Update the speech entries in `SETTINGS_INDEX` from category `ai` to `speech`.
- Keep the Agents page provider grid and terminal note.

Done when: the Speech tab renders all existing speech controls, the Agents tab no longer shows them, search finds speech settings under Speech, and `tsc` / `check-ui` pass.

### Phase 2: Usage types, state, and command

- Add `src-tauri/src/usage/` with `mod.rs`, type definitions, adapter dispatch, and history persistence.
- Add `mod usage;` to `src-tauri/src/lib.rs`.
- Define `UsageOverview`, `ProviderUsage`, `UsageWindow`, `UsageHistoryPoint`, and a `UsageStatus` enum covering `ok`, `not_reported`, `signed_out`, `unavailable`, and `error`.
- Add a managed `UsageState` with an in-memory cache, per-provider refresh timestamps, and the app-data usage directory.
- Add `#[tauri::command(async)] async fn usage_overview(refresh: bool)` using `spawn_blocking`.
- Register the command in `generate_handler!`.
- On first implementation, return every provider from `agent_provider_list` with `not_reported` and no windows.

Done when: the command compiles, is callable from the frontend, and returns a stable shape for every provider.

### Phase 3: Live adapters for OpenCode, Codex, and Claude

- **OpenCode:** read `opencode-go` from `~/.local/share/opencode/auth.json`, call the usage endpoint with a short timeout, map rolling/weekly/monthly windows. Missing key or binary means `not_reported` or `unavailable`.
- **Codex:** reuse the running Codex client when available; otherwise spawn an ephemeral `codex app-server`, initialize, call `account/rateLimits/read` with `{ excludeResetCreditDetails: true }`, then stop it. Map primary/secondary windows and `individualLimit` into usage windows. Missing CLI means `not_reported`.
- **Claude:** read the OAuth token from `$CLAUDE_CONFIG_DIR/.credentials.json` or `~/.claude/.credentials.json`, fall back to macOS Keychain, call the usage endpoint with the required headers, and respect the minimum refresh interval. 401 => `signed_out`; 429 or transport failure => stale cached data or `error`. Never refresh the token.
- Normalize all windows to `usedPercent`, `remainingPercent`, `resetAt`, `periodStart`, `periodEnd`, and a label.
- Adapters run concurrently with a per-adapter timeout, approximately 8 seconds.

Done when: each of the three providers returns live windows on a machine where it is signed in, and each failure state is distinguishable.

### Phase 4: CLI adapters for Grok and Antigravity

- Resolve `grok` and `agy` through the existing toolpath helpers. Missing binaries or services mean `not_reported` / `unavailable`, not an error banner.
- Run `grok usage --json` and `agy usage --json` with `run_with_timeout`.
- Parse defensively: if the JSON shape differs, return `error` with a short message and keep the card.
- Map Grok's weekly pool and Antigravity's per-limit rows into one primary window plus secondary chips. Groups may share windows; pick the longest and show the rest as secondary.

Done when: the commands are executed only when the CLI exists, output is mapped, and unsupported output does not break the dashboard.

### Phase 5: Local backfill, history, and forecast

- Add `rusqlite` with `bundled` and `chrono` to `src-tauri/Cargo.toml`.
- **OpenCode backfill:** read `session.cost`, token columns, `model`, and `time_created` from the local SQLite database, filtering sessions whose model `providerID` is `opencode-go`. Aggregate per day.
- **Claude backfill:** scan `~/.claude/projects/**/*.jsonl`, keep records with a real `timestamp` and `message.usage`, aggregate tokens and cost per day.
- Persist snapshots to `$APPDATA/dev.arc.ide/usage/history.json` using `fsutil::write_private_file`. Cap at one snapshot per hour per provider/window and 180 days of points.
- Merge snapshot percentages with local history:
  - Live percent snapshots are measured points.
  - Local spend/token points become estimated percent only when the current live used percent and the period's local spend give a defensible rate. Mark them `estimated: true`.
  - If only tokens or cost exist, keep them as history metadata rather than inventing a percentage.
- Compute `averagePerDay`, `projectedPercent`, and `projectedExhaustionAt` from a linear fit over the current period. Require two points spanning at least 6 hours. A non-positive slope shows a flat forecast.

Done when: OpenCode and Claude histories appear for a machine with local data, the history file is private and capped, and forecasts either produce a date or the insufficient-history state.

### Phase 6: Dashboard UI

- Add `src/lib/usage.ts` with shared types and `usageApi.overview(refresh)` using the existing transport invoke.
- Add `src/components/ProviderUsage.tsx` and `src/components/ProviderUsage.css`.
- Render the component in the Agents page under a `SettingsSection` titled `Usage`.
- Add `data-setting-id="providerUsage"` to the section wrapper and a matching `SETTINGS_INDEX` entry with category `ai`, section `Usage`.
- Change the Agents page description to `Providers, remaining usage, and forecasts.`
- Provider card contents:
  - Provider icon, label, plan or window label
  - Big used or remaining percentage
  - Reset date, on-pace estimate, last updated, stale marker
  - Inline SVG chart: 0/50/100/150 grid when relevant, dashed limit line, solid usage, dashed forecast, end marker, date axis, legend `Usage`, `Forecast`, `Monthly limit`
  - Footer `Averaging X% a day`
- States: loading skeleton, not reported, signed out, unavailable, error with Retry, insufficient history, stale data.
- Add a Refresh button. Fetch when the Agents category becomes active and throttle automatic refresh. Do not poll while the panel is closed.
- Use only tokens and `src/ui` primitives. Provide an accessible text summary and `aria-label` for every chart. Do not rely on color alone.

Done when: every provider renders a card, the three live providers show charts, no-quota providers show a clear message, and all states are reachable without layout breakage.

### Phase 7: Verification and cleanup

- Run `npm run verify`.
- Run `npm run tauri dev` and inspect the Agents and Speech tabs.
- Check signed-in and signed-out behavior for OpenCode, Codex, and Claude where possible.
- Check missing CLI behavior for Grok and Antigravity.
- Check the dashboard on a fresh app-data directory (no history) and after history exists.
- Confirm search finds the Speech settings and the usage dashboard.
- Confirm no secrets appear in logs, the history file, or UI copy.
- Run `npm run screenshots` if a visual baseline is needed. Do not update baselines without review.

Done when: `npm run verify` passes, the manual checks pass, and no unrelated working-tree file changed.

## Verification

- `npm run verify` must pass. This covers `tsc`, oxlint, Vitest, `check-ui`, `check-docs`, both builds, bundle check, and Rust format/clippy/tests.
- Unit tests for usage parsing and forecast math in Rust:
  - window normalization from each adapter's fixture
  - stale and signed-out status mapping
  - linear forecast with enough points
  - insufficient history with zero or one point
  - private history file path and cap behavior
- Frontend tests only where a pure helper exists, for example date/percent formatting. The chart is checked visually.
- Manual checks:
  - Speech settings still work: enable, model selection, install/remove, activation, shortcut.
  - Agents page shows the provider grid and usage dashboard, not speech.
  - Provider with no quota is visible and clearly labeled.
  - Refresh updates the `updatedAt` timestamp and respects the cache.
  - The layout holds with zero, one, and many providers, and at narrow Settings width.
- Never print or inspect real tokens, keys, or prompts during verification.

## Risks and edge cases

- Provider usage endpoints are not all documented and may change. Keep parsing defensive and isolate each adapter.
- Claude's endpoint is aggressively rate limited. A minimum interval and stale cache are required.
- Local logs are not quota. Estimated percentages must be labeled and never presented as exact remaining quota.
- Codex may already have a running app-server. Reusing the active client is preferred; spawning a second process is a fallback.
- Missing binaries, missing credentials, expired sessions, offline mode, and empty local data must not produce crashes or scary errors.
- Adding `rusqlite` increases build time. The bundled feature avoids system SQLite differences across Linux, Windows, and macOS.
- Date and reset formatting must respect the user's local timezone while provider reset times are usually UTC.
- Moving speech settings must not change stored values. No settings migration is needed.
- Pre-existing uncommitted files in the working tree are unrelated and must remain untouched.

## Open questions

None blocking. The remaining implementation choice is whether to reuse the active Codex runtime or always spawn an ephemeral process; prefer reuse and fall back to spawning.

## Outcome

_Pending._
