---
status: in-progress
updated: 2026-12-07
---

# Arc Assistant creation tools

## Goal

The assistant creates color themes, app themes, and plugins on request, installs them through Arc's own validators, and asks short questions when the request leaves a real choice open. "Make a Dracula theme" ends with the theme installed and applied, not with a broken chat.

## Scope and non-goals

In scope: host install actions in `src/App.tsx` and `src/lib/appThemes.ts`, plugin API in `src/lib/pluginRuntime.ts`, `PLUGIN_API.md`, and tools in the marketplace copy of the assistant (`TibeDev/arc-marketplace`, `plugins/arc-assistant`).

Non-goals: marketplace publishing of created items, editing existing plugins in place, a sandbox for created plugins.

## Findings

Verified 2026-12-07:

- The assistant has no tool that writes outside the workspace. For "make a Dracula theme" it wrote `<appData>/themes/dracula/theme.json` itself (05:27 and 05:29) through the provider's own file tools. Arc loads themes only at start or on refresh, so the theme never appeared. No core dump or log entry exists for the crash; its exact cause is unconfirmed.
- Validators exist: `normalizeThemeDefinition` (`src/lib/settings.ts:531`), `normalizeAppThemeDefinition` and `validateAppThemeCss` (`src/lib/appThemes.ts:63`, `314`), and `installPluginFromFiles` with `confirmPluginInstall` (`src/lib/pluginRuntime.ts:2934`, `1042`).
- Theme writes are duplicated three times in App (`persistTheme`, `installMarketplaceTheme`, `openThemeFolder`). App themes have a loader and delete helper but no save helper.
- The format contracts live in `ARC_AGENT_KIT.md`, already bundled through `src/lib/agent/kit.ts`.

## Decisions

- One `saveThemeFile(theme)` in App replaces the duplicated writes. `saveAppTheme(theme)` joins `deleteAppTheme` in `appThemes.ts`.
- New plugin API: `api.themes.install(theme, { apply, replace })`, `api.themes.installAppTheme({ manifest, css }, { apply, replace })`, `api.plugins.install({ files }, { replace })`, and `api.app.creationGuide(kind)`. Installs validate on the host and throw readable errors, so a model can fix its output and retry. Plugin installs always show Arc's install consent dialog.
- `creationGuide` returns the matching `ARC_AGENT_KIT.md` sections, loaded lazily, so the assistant and the Build tab share one contract.
- Assistant tools: `arc_creation_guide` [read], `arc_create_theme`, `arc_create_app_theme` [arc], `arc_create_plugin` [arc, plus Arc's consent dialog].
- Instructions: for create requests, read the guide, ask at most two short questions with `arc_ask_user` only when the result depends on a missing preference (a well-known palette like Dracula needs none), then create, install, and apply.

## Phases

1. Host: `saveThemeFile`, `saveAppTheme`, install actions, `creationGuide`; wire in the runtime; docs.
2. Assistant: tools, instructions, tests; version 0.8.0; registry.

## Verification

- `npm run verify` in Arc; `node --test scripts/build-registry.test.mjs tests/` in the marketplace.
- Manual (user): "make a Dracula theme" installs and applies it; "make a compact app theme" asks a question, then installs; "make a plugin that shows the time in the status bar" shows the consent dialog and installs.

## Outcome

Implemented 2026-12-07 as planned. Arc: `saveThemeFile` replaces two of the three duplicated theme writes (`openThemeFolder` only writes a missing file and stays), `saveAppTheme` in `appThemes.ts`, host `installTheme` and `installAppTheme`, runtime `api.themes.install`, `api.themes.installAppTheme`, `api.plugins.install`, and `api.app.creationGuide` backed by `creationGuide` in `src/lib/agent/kit.ts`. Assistant 0.8.0: `arc_creation_guide`, `arc_create_theme`, `arc_create_app_theme`, `arc_create_plugin`, and creation instructions. `arc_create_plugin` skips the assistant's own approval card because Arc's install consent dialog always asks. `npm run verify` passes.
