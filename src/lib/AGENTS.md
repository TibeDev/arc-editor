# Frontend libraries (`src/lib/`)

Plain TypeScript used by `App.tsx`, the components, and (for some files) the remote SPA. Agents client state has its own brief in `agents/AGENTS.md`.

## Files

| File | Role |
| --- | --- |
| `pluginRuntime.ts` | Plugin loader and the full plugin API (`api.files`, `api.editor`, `api.terminal`, `api.ui`, `api.events`, `api.storage`, `api.process`, `api.mcp`, ...). ZIP import, built-in plugin inlining through `import.meta.glob`, language and editor contributions |
| `plugin/api.ts` | Shared plugin host bridge: `track`, `isLive`, and `subscribeHostHandler` |
| `plugin/controls.tsx` | `api.ui.controls`: mounts Arc's `Select`, `ThemeColorPicker`, and `ShortcutRecorder` into plugin DOM and loads the settings row CSS contract (`src/components/settings/common/settings-contract.css`) for plugin panels |
| `plugin/agents.ts`, `plugin/speech.ts` | `api.agents` (chats a plugin created or opened, events filtered by chat, MCP servers cleared on disable) and `api.speech` (one dictation session at a time on the user's speech settings) |
| `files.ts` | Shared file-tree, formatting, fingerprint, and nested-entry helpers used by the editor shell |
| `paths.ts` | One path helper set: `extensionOf`, `basename`, `parentPath`, `matchGlob`, `uriToPath`, `pathToUri`, Windows detection |
| `splitLayout.ts` | Split layout helpers and types extracted from `App.tsx` |
| `shortcuts.ts` | Keyboard shortcut parsing, matching, recording, and labels (plugin keybindings, speech shortcut) |
| `githubAuth.ts` | Shared GitHub device-code sign-in flow, device-code parser, and ANSI strip |
| `errors.ts` | `errorMessage` for caught unknown values |
| `pluginInvoke.ts` | Plugin `api.invoke` denylist |
| `marketplace.ts` | Marketplace client: fetches and validates the GitHub-hosted registry, verifies SHA-256 checksums, caches the index, compares versions, loads icons |
| `settings.ts` | `AppSettings`, `DEFAULT_SETTINGS`, `ThemeColors`, `ThemeDefinition`, `BUILTIN_THEMES`, app themes, `themeCss()`, persistence and migration |
| `machinePreferences.ts` | Machine-local startup screen and last screen in `arc.machine-preferences`; kept out of `AppSettings` and profile sync |
| `appThemes.ts` | Custom app themes: manifest and CSS validation, `<appData>/app-themes` loader, registry wiring, persist and delete helpers |
| `transport.ts`, `tauriTransport.ts` | Transport abstraction shared by desktop and remote; `main.tsx` installs the Tauri implementation. `transport.ts` has no Tauri imports |
| `terminalOutput.ts`, `terminalBuffer.ts` | Global `terminal-output` buffer (2 MB cap per session) and bounded chunk buffer, so terminals survive tab switches |
| `monaco.ts`, `monacoTheme.ts`, `monacoPlugins.ts`, `editorCompletion.ts` | Monaco loader and model registry, theme mapping, plugin language providers, HTML and PHP completions |
| `themeGenerator.ts` | Theme generation for the Theme Maker |
| `dialog.ts` | Arc dialog (`showArcDialog`, `showArcPrompt`) |
| `updater.ts` | Updater types shared with the Rust updater commands |
| `remote.ts` | Remote Development status hook (`useRemoteStatus`) and settings client |
| `stt.ts`, `sttCommands.ts` | Speech to text types, the dictation controller and `useSpeechToText` hook (no Tauri imports), and the desktop-only `stt_*` command wrappers |
| `debug/` | Debug controller types and commands, `.arc/launch.json` parsing and variable substitution, breakpoint grouping, run command helpers, and the debug session reducer |
| `agent/kit.ts`, `agent/builders.ts` | Build tab prompts, agent CLI commands, plugin, color theme, and app theme briefs |

## Plugin rules

Changing anything plugins can call or see: load `.claude/skills/arc-plugin-api/SKILL.md`.

- ZIP import uses JSZip, accepts `plugin.json` and `main.js` at the ZIP root or inside one folder, and must reject imports missing either file. Startup loading also rejects installed plugins with no `main.js`. Preserve both checks.
- Installing, importing, or updating a non-built-in plugin shows an Arc consent dialog first.
- `pluginInvoke.ts` blocks `workspace_grant_access`, `workspace_allow_hidden_paths`, `updater_check`, `updater_install`, `agent_provider_detect`, the owned-chat and chat MCP commands, `github_account_get`, `github_oauth_start`, `github_oauth_poll`, `github_oauth_cancel`, `github_oauth_logout`, `github_profile_gist_get`, `github_profile_gist_save`, and every `plugin_secret_*`, `preview_webview_*`, `remote_*`, `push_*`, `stt_*`, and `debug_*` command with `Command <name> is not available to plugins.` Plugins share the main window's JS realm, so this is a mitigation, not a sandbox. Keep `docs/PLUGIN_API.md` in sync.
- Built-in plugins under `plugins/*/main.js` are self-contained ES modules with no bare package imports, read as strings at build time. `plugins/debug-node/` registers the built-in Node debugger (`type: "node"`). Other Arc Assistant and Discord Agents plugins live in the marketplace repo, github.com/TibeDev/arc-marketplace, with their helper tests in that repo. Installed marketplace plugins can import relative `.js`, `.mjs`, and `.css` files from their plugin folder through `pluginModules.ts` (CSS modules auto-register styles for the activation). A built-in removed from Arc stays installed on disk as a normal plugin, so the marketplace can update it.
- The Arc MCP server serves `/mcp/plugin/<id>` with only that plugin's entries and unprefixed names, and allows 15-minute replies so tool handlers can wait for the user.

## Settings and themes

Adding or changing a setting: load `.claude/skills/arc-setting/SKILL.md`.

- The settings shape is versioned: `APP_SETTINGS_VERSION` in `settings.ts`, currently `19`. `SETTING_RULES` is the one validation table (`bool`, `num`, `oneOf`, `str`, `strArray`), with an explicit `migrateSettings` step before the loop. A new setting goes into `AppSettings`, `DEFAULT_SETTINGS`, `SETTING_RULES`, and `components/settings/SettingsPanel.tsx`; UI limits come from `SETTINGS_LIMITS`.
- `agentEnabledProviderIds` controls which providers appear in Agents and which starts automatically.
- Themes are `ThemeDefinition` objects with 35 color slots. `appTheme` controls interface style, `selectedTheme` controls editor colors. `themeCss()` generates the `--app-*` variables; new UI colors map to theme slots, never hex.
- App themes are presentation only and never change `selectedTheme`. Custom themes load from `<appData>/app-themes/<id>/` at startup and register with `setAppThemeRegistry` so `appThemeDefinition()` resolves their fonts from terminal and font code that does not receive the theme list. CSS validation is in `appThemes.ts`.

## Tests

Colocated `*.test.ts` files run with `npm test`.
