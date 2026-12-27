---
name: arc-plugin-api
description: Recipe for changing anything Arc plugins can call or see - the plugin API in src/lib/pluginRuntime.ts, api.invoke denylist, plugin-facing CSS classes, plugin ZIP import, marketplace, or the Build tab plugin and theme formats.
---

# Change the plugin API

Plugins share the main window's JS realm. Treat every plugin-visible name as public API.

## Steps

1. **Runtime.** Change the API in `src/lib/pluginRuntime.ts`. Keep existing names and signatures working; add, do not rename. New capabilities that reach Rust go through `api.invoke` or a dedicated wrapper.
2. **Denylist.** New commands that grant access, read secrets, update the app, or reach remote or push belong in `src/lib/pluginInvoke.ts` (`BLOCKED_COMMANDS` or `BLOCKED_PREFIXES`). Extend `src/lib/pluginInvoke.test.ts`.
3. **Docs.** Update `docs/PLUGIN_API.md` (reference and denylist). If plugin or theme file formats change, update `docs/ARC_AGENT_KIT.md` and the Build tab prompts in `src/lib/agent/kit.ts` and `src/lib/agent/builders.ts`.
4. **Import checks.** ZIP import must still reject archives missing `plugin.json` or `main.js` (root or one folder deep). Startup loading still rejects installed plugins without `main.js`. Installing, importing, or updating a non-built-in plugin still shows the Arc consent dialog first.
5. **CSS classes.** Never rename `.action-button`, `.icon-button`, `.arc-plugin-*`, `.arc-dialog*`, `.arc-select*`, `.context-menu`. Add modifiers instead. Plugin chrome styles live in `src/styles/pluginExtensions.css`.
6. **Marketplace.** Registry fetch, SHA-256 verification, and version comparison live in `src/lib/marketplace.ts`. Do not skip checksum verification.
7. **Built-in plugins.** `plugins/<id>/main.js` must be a self-contained ES module with no bare imports.
8. **Tests.** Add Vitest coverage for pure logic (`monacoPlugins.test.ts` is the pattern for language contributions).

## Proof

`npm run verify`, plus a Plugins screenshot when the panel changed: `npm run screenshots -- --grep plugins`.
