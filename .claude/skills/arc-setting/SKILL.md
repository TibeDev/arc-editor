---
name: arc-setting
description: Recipe for adding, renaming, or changing an Arc app setting (AppSettings in src/lib/settings.ts) including validation, version bump, and Settings panel wiring. Use whenever a change adds a preference, toggle, or persisted UI option.
---

# Add or change a setting

Verified against commits `cac88cc` (`closeToTray`, `agentNotifications`) and `b302f8b` (`agentOpenInEditor`).

## Steps

1. **Type.** Add the field to `AppSettings` in `src/lib/settings.ts`.
2. **Default.** Add it to `DEFAULT_SETTINGS`.
3. **Validation.** In `loadSettings()`, coerce the stored value: `typeof` check for booleans and strings, `Number.isFinite` plus clamp for numbers, an explicit allowed-values check for unions. Invalid values fall back to the default. Never trust `localStorage`.
4. **Migration.** If the meaning of stored data changes, bump `APP_SETTINGS_VERSION` and add a `(stored.version ?? 0) < N` branch. A purely additive field with a default needs no bump. Update the "currently `N`" mention in `src/lib/AGENTS.md` and root `AGENTS.md` (check-docs enforces it).
5. **Settings UI.** Add a search index entry in the settings list near the top of `src/lib/settingsIndex.ts` and `src/components/settings/` (`id`, `label`, `description`, `category`, `section`, `keywords`) and render the control in the matching section with `src/ui` primitives. Copy rules: `docs/design/copy.md`.
6. **Consumers.** Read the setting through the `settings` state in `App.tsx` (or props passed down). Settings that Rust needs are pushed through a command (see `agent_notification_prefs_set`); do not read `localStorage` from Rust.
7. **Remote.** Settings the remote UI reads must reach it through an RPC, not `localStorage`. If the remote UI uses it, ask the arc-mobile parity question.
8. **Not a setting:** agent projects, threads, and messages live in Rust, never in settings.
9. **Tests.** Extend `src/lib/settings.test.ts` when validation or migration logic is non-trivial.
10. **Preview.** `src/dev/fixtures/settings.ts` builds on `DEFAULT_SETTINGS`, so it follows automatically.

## Proof

`npm run verify:fast`, then a Settings screenshot: `npm run screenshots -- --grep settings`.
