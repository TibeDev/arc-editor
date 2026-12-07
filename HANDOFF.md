# Handoff: editor fixes batch

Branch: `task/editor-fixes-batch` (from `dev-branch`). One commit per item.

## Done

1. **Zoom % centered** in settings slider heading (`src/components/SettingsPanel.css`, `.settings-slider-*`).
2. **Arc Assistant chat: no horizontal scroll** (`plugins/arc-assistant/main.js` CSS: messages `overflow-x: hidden`, `min-width: 0` on messages/cards/input).
3. **Terminal keys** (`src/components/TerminalView.tsx`, capture `keydown` listener on host):
   - Ctrl+Shift+V reads the system clipboard via `@tauri-apps/plugin-clipboard-manager` `readText()` (rioterm used `navigator.clipboard`, which only saw Arc-internal copies).
   - Shift+Enter is re-dispatched as Ctrl+Enter, so TUIs insert a newline. Assumption: the user wrote "SHIFT+SPACE" but meant Shift+Enter. Confirm with the user.
4. **Settings header border** drawn with `::after` at `bottom: -1px` above the scroll area (`SettingsPanel.css`).
5. **Refresh button for installed plugins**: `reloadPlugins` + `pluginsLoading` in `src/lib/pluginRuntime.ts` (reload token re-runs the loader effect), button in `PluginPanel.tsx`, wired in `App.tsx` and `src/dev/preview.tsx`.
6. **Build tab launch opens an Agents chat** (`launchBuilderAgent` in `App.tsx`): writes brief/kit to `~/Arc Builds/<target>-<id>`, adds it as an Agents project, queues a chat seed with `autoSend: false` so the prompt sits in the composer until the user picks provider/model and sends. Note shown on the review step (`.bw-note`) and as a status message. Removed the dead `agentCli`/`agentCommand` settings, `AGENT_LABELS`, `agentCommand()`; tests updated.
7. **Terminal button in Agents top bar** (left of Open in): `AgentsHost.openTerminal` (desktop only) → `openProjectTerminal` in `App.tsx` creates a horizontal (stacked) editor split under the Agents group and opens a terminal at the chat's working path.
8. **Settings regrouped**: new Effects tab (transparency + background), General tab (explorer + tray, replaces Files), AI renamed Agents (Providers section). Old saved `files` category migrates to `general`.

## Not done

- **Split views in the Agents tab** (multiple chats side by side, per project, drag and drop). See status below.
- `npm run verify` not run yet. `tsc -b` passes; settings tests pass.
- Arc Mobile parity question not asked yet (items 7 and the chat splits touch `src/components/agents/`; item 7 is desktop-only).
