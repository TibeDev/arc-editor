# Frontend libraries (`src/lib/`)

Plain TypeScript used by `App.tsx`, the components, and (for some files) the remote SPA. Agents client state has its own brief in `agents/AGENTS.md`.

## Files

| File | Role |
| --- | --- |
| `pluginRuntime.ts` | Plugin loader and the full plugin API (`api.files`, `api.editor`, `api.terminal`, `api.ui`, `api.events`, `api.storage`, `api.process`, `api.mcp`, ...). ZIP import, built-in plugin inlining through `import.meta.glob`, language and editor contributions |
| `pluginInvoke.ts` | Plugin `api.invoke` denylist |
| `marketplace.ts` | Marketplace client: fetches and validates the GitHub-hosted registry, verifies SHA-256 checksums, caches the index, compares versions, loads icons |
| `settings.ts` | `AppSettings`, `DEFAULT_SETTINGS`, `ThemeColors`, `ThemeDefinition`, `BUILTIN_THEMES`, app themes, `themeCss()`, persistence and migration |
| `appThemes.ts` | Custom app themes: manifest and CSS validation, `<appData>/app-themes` loader, registry wiring, persist and delete helpers |
| `transport.ts`, `tauriTransport.ts` | Transport abstraction shared by desktop and remote; `main.tsx` installs the Tauri implementation. `transport.ts` has no Tauri imports |
| `terminalOutput.ts`, `terminalBuffer.ts` | Global `terminal-output` buffer (2 MB cap per session) and bounded chunk buffer, so terminals survive tab switches |
| `monaco.ts`, `monacoTheme.ts`, `monacoPlugins.ts`, `editorCompletion.ts` | Monaco loader and model registry, theme mapping, plugin language providers, HTML and PHP completions |
| `themeGenerator.ts` | Theme generation for the Theme Maker |
| `dialog.ts` | Arc dialog (`showArcDialog`, `showArcPrompt`) |
| `updater.ts` | Updater types shared with the Rust updater commands |
| `remote.ts` | Remote Development settings client |
| `agent/kit.ts`, `agent/builders.ts` | Build tab prompts, agent CLI commands, plugin, color theme, and app theme briefs |

## Plugin rules

Changing anything plugins can call or see: load `.claude/skills/arc-plugin-api/SKILL.md`.

- ZIP import uses JSZip, accepts `plugin.json` and `main.js` at the ZIP root or inside one folder, and must reject imports missing either file. Startup loading also rejects installed plugins with no `main.js`. Preserve both checks.
- Installing, importing, or updating a non-built-in plugin shows an Arc consent dialog first.
- `pluginInvoke.ts` blocks `workspace_grant_access`, `workspace_allow_hidden_paths`, `updater_check`, `updater_install`, `agent_provider_detect`, and every `plugin_secret_*`, `remote_*`, and `push_*` command with `Command <name> is not available to plugins.` Plugins share the main window's JS realm, so this is a mitigation, not a sandbox. Keep `PLUGIN_API.md` in sync.
- Built-in plugins under `plugins/*/main.js` are self-contained ES modules with no bare package imports, read as strings at build time. No built-in plugins ship today.

## Settings and themes

Adding or changing a setting: load `.claude/skills/arc-setting/SKILL.md`.

- The settings shape is versioned: `APP_SETTINGS_VERSION` in `settings.ts`, currently `12`. A new setting goes into `AppSettings`, `DEFAULT_SETTINGS`, and the merge and migration logic, then into `components/SettingsPanel.tsx`.
- `agentEnabledProviderIds` controls which providers appear in Agents and which starts automatically.
- Themes are `ThemeDefinition` objects with 35 color slots. `appTheme` controls interface style, `selectedTheme` controls editor colors. `themeCss()` generates the `--app-*` variables; new UI colors map to theme slots, never hex.
- App themes are presentation only and never change `selectedTheme`. Custom themes load from `<appData>/app-themes/<id>/` at startup and register with `setAppThemeRegistry` so `appThemeDefinition()` resolves their fonts from terminal and font code that does not receive the theme list. CSS validation is in `appThemes.ts`.

## Tests

Colocated `*.test.ts` files run with `npm test`.
