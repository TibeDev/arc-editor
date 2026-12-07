---
status: in-progress
updated: 2026-12-07
---

# Arc Assistant editor actions

## Goal

Give the Arc Assistant direct, typed tools for every common Arc action, so it does in one tool call what now takes several reads, guesses, or is impossible. The user asks "close the agents tab", "switch to Tokyo Night", "turn off word wrap", "disable the Prettier plugin", or "start a new chat in my other project", and the assistant does it at once, with the same permission rules as today.

User-visible behaviour:

- Panels open, close, and toggle: file explorer, search, settings, Agents, GitHub, Issues, Plugins, Build, Remote, Theme Maker, preview.
- Theme changes, from the assistant or any plugin, play the theme switch animation when the setting is on.
- Files open, close, save, save all, and format; the editor splits right or down.
- Any command in the command palette, built-in or plugin, can be run by id.
- Settings can be read with their labels and descriptions, then changed.
- Plugins can be listed, enabled, and disabled.
- Agents: start a new chat (seeded or sent), add and switch projects, open a chat.
- Workspaces open by path or with the folder dialog.
- Terminals are listed, receive input, and close.
- The window minimizes, maximizes, toggles fullscreen, and zooms.

## Scope and non-goals

In scope: the plugin host in `src/App.tsx`, the plugin API in `src/lib/pluginRuntime.ts`, `PLUGIN_API.md`, and the tools and instructions in `plugins/arc-assistant/main.js`.

Non-goals:

- New permission capabilities. New tools reuse `read`, `edit`, `terminal`, `arc`, and `agents`.
- Reading terminal output. The PTY buffer is not exposed to plugins today; that is a separate change.
- Remote SPA and arc-mobile. These are desktop host actions.
- A batch tool that runs several actions in one call. Approvals are per action, so batching would hide what runs.

## Findings

Verified 2026-12-07 on `dev-branch` (`0cee784`):

- The assistant exposes 24 tools (`plugins/arc-assistant/main.js:1475-1650`). Gaps: `arc_open_panel` can only open six panels and never close one; there is no tool for closing or saving files, palette commands, plugins, Agents projects, terminals after launch, the window, or app state.
- `arc_set_theme` calls `api.themes.set`, which reaches host `setTheme` (`src/App.tsx:5072`) and calls `updateSettings` directly. Only the Settings panel wraps theme changes in `revealThemeChange` (`src/App.tsx:6414-6424`, `src/lib/themeReveal.ts`). So plugin theme changes never animate.
- Built-in palette commands live in `appCommands` (`src/App.tsx:5223`), built only while the palette is open. `api.commands.list` and `execute` see plugin commands only (`src/lib/pluginRuntime.ts:2202-2204`, `1359`).
- Internal tabs use keys `internal:github|issues|agents|plugins|remote|builder` (`src/App.tsx:161-167`); open helpers are `open*Panel` (`src/App.tsx:2553-2680`). Explorer and search are `viewerOpen` and `searchOpen` state (`src/App.tsx:1391-1392`). `closeTab(groupId, path)` closes any tab (`src/App.tsx:3570`).
- `openWorkspaceAtPath(path?)` already opens a folder without a dialog (`src/App.tsx:3145`); the plugin API only exposes the dialog form.
- Plugin enable and disable is `setEnabled(id, enabled)` in the runtime (`src/lib/pluginRuntime.ts:3009`); `api.plugins` is read-only.
- Setting labels and descriptions live in `SETTINGS_INDEX` inside the lazy `SettingsPanel.tsx:167`. The assistant sees raw keys only.
- The Agents store has `addProject`, `selectProject`, `createThreadFor`, `openThreadForProject`, and `setComposerSeed` (`src/lib/agents/store.ts:451+`). Host `openAgents` accepts only a thread target.
- `api.window` already covers minimize, maximize, fullscreen, and center. `api.terminal` already covers list, write, and close. These need tools only.

## Decisions

- **Fix theme animation at the host, not in the assistant.** One `applySettings(patch)` in App runs the reveal when a theme key changes and the setting is on. Settings panel, `setTheme`, and plugin `settings.update` all call it. Every plugin benefits.
- **Expose built-in palette commands through `api.commands`.** Hoist the app command list out of the palette render into one list that the palette and the plugin runtime both read. Built-in ids are `arc:<id>`. This gives the assistant every palette action through one generic tool, and new palette commands reach it for free.
- **Add typed host actions where arguments matter**, documented in `PLUGIN_API.md`:
  - `api.app.views()` and `api.app.setView(view, open?)` for built-in views. `open` omitted toggles.
  - `api.app.openWorkspace(path?)`.
  - `api.app.openAgents(target?)` also accepts `{ projectId?, newChat?, prompt?, providerId? }`.
  - `api.editor.close(path?)`, `api.editor.saveAll()`, `api.editor.split(direction)`.
  - `api.plugins.setEnabled(id, enabled)`.
  - `api.settings.describe()` returning label, description, section, and current value per setting, with theme options.
- **Move `SETTINGS_INDEX` to `src/lib/settingsIndex.ts`** so the runtime can describe settings without loading the Settings panel.
- **Assistant tools** (capability in brackets):
  - `arc_app_state` [read]: workspace, active file, open files, open views, terminals, theme. Lets the model skip several lookups.
  - `arc_list_commands` [read], `arc_run_command` [arc].
  - `arc_panel` [read] replaces `arc_open_panel`: `{ panel, action: open|close|toggle }`. Pure navigation runs without approval, like `arc_open_file`.
  - `arc_set_theme` [arc] gains `appTheme`; animation comes from the host.
  - `arc_get_settings` [read]: described settings, sensitive keys removed.
  - `arc_list_plugins` [read], `arc_set_plugin_enabled` [arc]. Refuses to disable the assistant itself.
  - `arc_close_file`, `arc_save_file` (one or all), `arc_format_file`, `arc_split_editor` [read for close and split, edit for save and format].
  - `arc_open_workspace` [arc].
  - `arc_agents_new_chat`, `arc_agents_add_project`, `arc_agents_open_project` [agents].
  - `arc_list_terminals` [read], `arc_terminal_send`, `arc_terminal_close` [terminal].
  - `arc_window` [read]: minimize, maximize, fullscreen, exit fullscreen, center. Zoom goes through `zoomLevel` in `arc_update_settings`.
- **Instructions** list the tool families so the model picks a direct tool before reading files or guessing.
- `api.plugins.setEnabled` is open to every plugin. Plugins already run with full access, so this adds no new boundary; it mirrors the Plugins panel toggle.

## Phases

### Phase 1 — Host and API

1. Add `applySettings` in App; route the Settings panel, host `setTheme`, and host `updateSettings` through it.
2. Move `SETTINGS_INDEX` to `src/lib/settingsIndex.ts`; import it in `SettingsPanel.tsx`.
3. Hoist the app command list; feed it to the palette and to the runtime under `arc:` ids.
4. Add host actions `getViews`, `setView`, `openWorkspace(path?)`, extended `openAgents`, `closeEditor`, `saveAll`, `splitEditor`, `setPluginEnabled`, `describeSettings`; wire them in `pluginRuntime.ts`.
5. Update `PLUGIN_API.md`.

### Phase 2 — Assistant tools

1. Add the tools above; replace `arc_open_panel` with `arc_panel`.
2. Update `INSTRUCTIONS` with the tool families.
3. Extend `src/lib/plugin/arcAssistant.test.ts` for new pure helpers (view and window argument validation).

## Verification

- `npm run verify`.
- Vitest: `api.commands.list` includes `arc:` commands; settings describe omits nothing in `AppSettings` it should cover; assistant tool helpers.
- Manual (user): ask the assistant to toggle the explorer, close Agents, switch theme with animation on and off, disable and re-enable a plugin, start a seeded Agents chat in another project, and send `npm test` to an open terminal.

## Outcome

Implemented on `feature/assistant-editor-actions` (2026-12-07), uncommitted, not yet checked by hand.

- Host: `applySettings` in `src/App.tsx` runs the theme reveal for the Settings panel and for every plugin theme or settings change. App palette commands are always built and reach plugins as `arc:<id>`; new palette commands: Save All Files, Close Active Tab, Toggle Search, Split Editor Right, Split Editor Down, Open Theme Maker.
- API: `api.app.views`, `api.app.setView`, `api.app.openWorkspace(path?)`, `api.app.openAgents(target)` with `{ projectId, newChat, prompt, send, providerId }`, `api.editor.saveAll`, `close`, `split`, `api.settings.describe`, `api.plugins.setEnabled`, `api.agents.projects`. `SETTINGS_INDEX` moved to `src/lib/settingsIndex.ts`.
- Assistant (0.7.0): 20 new or changed tools: `arc_app_state`, `arc_get_settings`, `arc_list_commands`, `arc_run_command`, `arc_list_plugins`, `arc_set_plugin_enabled`, `arc_list_agent_projects`, `arc_agents_new_chat`, `arc_agents_add_project`, `arc_agents_open_project`, `arc_list_terminals`, `arc_terminal_send`, `arc_terminal_close`, `arc_panel`, `arc_close_file`, `arc_save_file`, `arc_format_file`, `arc_split_editor`, `arc_open_workspace`, `arc_window`; `arc_set_theme` also takes `appTheme`.

Changed from the plan:

- No host action for adding Agents projects: `api.agents.project(path)` already adds and trusts a folder, and `openAgents({ projectId })` shows it.
- `arc_close_file` refuses files with unsaved changes, because closing a dirty tab saves it.
- `npm run verify` passes.


Follow-up (2026-12-07): Arc Assistant moved out of the Arc bundle into the marketplace repo, renamed from `TibeDev/arc-plugins` to `TibeDev/arc-marketplace`. Arc now reads the registry from the new name; older builds reach it through GitHub's rename redirect. Existing installs keep their on-disk copy as a normal plugin that the marketplace can update.
