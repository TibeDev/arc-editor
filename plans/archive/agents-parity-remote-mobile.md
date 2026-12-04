---
status: done
updated: 2026-12-04
---

> Archived 2026-12-04 after checking the code. The code is the source of truth; this plan is history.

> The remote SPA renders the shared `src/components/agents/` UI. Mobile parity work lives in the arc-mobile repository.

# Agents Parity: Remote Website and Mobile App

## Goal

Bring the remote website and the Capacitor mobile app to the same Agents experience as the desktop Agents tab: subagent tree and child transcripts, typed question prompts, context usage, provider handoff, trust and project flows, open-in-editor, narrow-sidebar behavior, and the current visual system.

The desktop Agents tab is the source of truth. The remote site and mobile app remain thin clients: the desktop process owns execution, files, worktrees, providers, and persistence. No new agent execution code is added to either client.

## Decisions

- **Desktop is the source of truth.** Port components and styles from `src/components/agents/` and `src/lib/agents/` instead of recreating features.
- **Full parity**, including subagents, question cards, context usage, handoff, open-in-editor, and current shared UI primitives.
- **Hide unsupported native controls** in browser and mobile clients. Do not add new RPC methods for OS file explorers, native file pickers, drag-and-drop, or terminal-based GitHub login.
- **Keep client-specific adaptations** where the platform differs:
  - Remote and mobile `AgentComposer` stay non-Tauri. Do not copy desktop drag-drop, `plugin-dialog`, attachment file writes, or `revealItemInDir`.
  - Remote and mobile `AgentMarkdown` keep `window.open`. Do not call the Tauri-only `open_external_url` command.
  - Remote and mobile `GithubCloneDialog` stays the non-terminal, workspace-root variant.
  - Mobile keeps its Capacitor shell (`app/src/App.tsx`, pairing, environments, native back handling). Only `app/src/lib/agents/` and `app/src/components/agents/` are synced.
- **Use shared `src/ui` primitives** in the remote site and copy them into the mobile app so buttons, inputs, dialogs, badges, and focus states match.
- **No backend or RPC work is required.** `agent_subagent_open`, `open_project_in_editor`, and the `SUBAGENT_UPDATED` event are already available through `src-tauri/src/remote/`.

## Scope

### In scope

- Remote website Agents tab.
- Mobile app Agents tab.
- Shared Agents components and types where they can be reused safely.
- Mobile copies of `src/ui` primitives and their token dependencies.
- Agents CSS and mobile token additions needed by the ported UI.
- Verification of remote and mobile flows against a running desktop instance.

### Out of scope

- Agent backend behavior, provider adapters, persistence, worktrees, or RPC methods.
- Remote terminal-based `gh auth login`.
- Native file picker, drag-and-drop attachment ingestion, OS file explorer, and local attachment storage outside desktop.
- Remote file browser, settings, pairing, or connection flows beyond the prop changes needed for Agents.
- New design system work; the desktop Agents tab design is copied as-is.
- iOS project generation.

## Current State

| Area | Desktop | Remote website | Mobile app |
| --- | --- | --- | --- |
| Subagent tree and child transcript | Yes | Yes | No |
| Typed question prompts | Yes | Yes | No |
| Context usage | Yes | No | No |
| Provider handoff | Yes | Yes | No |
| `modelsByProvider` | Yes | Yes | Partial/older |
| Open-in-editor UI | Yes | File exists, not wired | File exists, not wired |
| Open worktree action | Yes | No | No |
| Project file-explorer action | Yes | No | No |
| Narrow split sidebar | Yes | External sidebar only | External sidebar only |
| Shared `src/ui` primitives | Yes | Mixed | No |
| Agents CSS source | Current | Older fork | Much older fork |

Remote Agents already contains subagent support, question prompt logic, handoff logic, and some shared primitives. The remaining remote work is narrower than a full rewrite. Mobile needs a full sync of the Agents library and components.

## Architecture

- `src/lib/agents/{types,api,store,trust,sanitize,useAgentsStore}.ts` is shared by desktop and remote. Mobile has forked copies that must be replaced.
- Transport is already abstracted:
  - Desktop: `src/lib/transport.ts` uses Tauri `invoke`/`listen`.
  - Remote: `src/remote/transport.ts` installs a WebSocket transport.
  - Mobile: `app/src/lib/transport.ts` installs its own WebSocket transport.
- Components call `store` and `agentsApi` only. They do not know which transport is active.
- Client capability differences are expressed through props, not `window` checks where avoidable.
- `open_project_in_editor` works remotely for `vscode`, `cursor`, and `zed`. It validates that the target path is inside the workspace or an existing project.
- `arc` is not a valid open-in target on remote or mobile because there is no desktop workspace to open.

### Capability rules

| Feature | Desktop | Remote | Mobile | Rule |
| --- | --- | --- | --- | --- |
| Open in Arc | Yes | No | No | Pass `allowOpenInEditor={false}`. Editor list excludes `arc`. |
| Open in VS Code/Cursor/Zed | Yes | Yes | Yes | Call `agentsApi.openProjectInEditor` through transport. |
| Open worktree | Yes | Yes | Yes | Same RPC. Path comes from `thread.worktreePath`. |
| Reveal project in file explorer | Yes | No | No | Pass `onRevealProject`; omit it remotely and on mobile. |
| Native file picker / drag-drop | Yes | No | No | Keep client-specific composer. |
| GitHub terminal auth | Yes | No | No | Keep client-specific clone dialog. |
| External links | Tauri command | `window.open` | `window.open` | Keep client-specific markdown renderer. |

## Implementation Phases

### Phase 1: Make the shared desktop surface client-safe

Small desktop-only refactor so the same components can run without Tauri imports.

1. In `src/components/agents/AgentSidebar.tsx`:
   - Remove the static `import { openPath } from "@tauri-apps/plugin-opener"`.
   - Add optional prop `onRevealProject?: (path: string) => void`.
   - Render the project `FolderOpen` icon button only when `onRevealProject` is provided.
   - Keep the "Open worktree" menu item; it calls `onOpenProjectInEditor` and works through the transport.
2. In `src/components/agents/AgentsWorkspace.tsx`:
   - Accept `onRevealProject?: (path: string) => void` and pass it to `AgentSidebar`.
3. In `src/App.tsx`, pass `onRevealProject={(path) => void openPath(path)}` to `AgentsWorkspace`. `openPath` is already imported.
4. Keep the existing desktop behavior unchanged.

Phase 1 is complete when desktop still opens a project in the OS file manager and `npm run build` passes.

### Phase 2: Sync the remote website to desktop parity

Port the current desktop components into `src/remote/agents/`, keeping the remote-specific files listed under Decisions.

#### 2.1 `AgentsWorkspace`

Port from `src/components/agents/AgentsWorkspace.tsx`:

- `narrowSidebarOpen`, `hideSidebar`, and `sidebarOpen = narrow ? narrowSidebarOpen : !sidebarHidden`.
- Reset `narrowSidebarOpen` to false when the ResizeObserver switches to narrow.
- Close the local sidebar after project/chat selection and after creating a chat.
- Use `IconButton` for the dismiss-error control and `Button` for "Add a project".
- Add props:
  - `onOpenProjectInEditor: (path: string) => void`
  - `allowOpenInEditor?: boolean`
  - `openInEditor?: OpenInEditor`
  - `onOpenInEditorChange?: (editor: OpenInEditor) => void`
- Add `openInEditorPath`:
  - `editor === "arc"` calls `onOpenProjectInEditor`.
  - Other editors call `agentsApi.openProjectInEditor`.
  - Errors go to `store.setError`.
- Pass `openInEditor`, `onOpenInEditorChange`, `onOpenInEditor`, and `editors` to `AgentConversation`.
- Pass `onOpenProjectInEditor` and `openInEditor` to `AgentSidebar`.
- Keep `showSidebarToggle` for shells that own the sidebar state. When it is false, use `sidebarOpen = !sidebarHidden`; this preserves the remote and mobile bottom-navigation behavior.

Remote passes `showSidebarToggle={false}`.

#### 2.2 `AgentSidebar`

Port the desktop diff:

- Replace remaining raw buttons and the search input with `IconButton` and `Input`.
- Add `FolderPlus` "Open worktree" to the thread context menu when `thread.worktreePath` exists.
- Add the optional `onRevealProject` prop from Phase 1. Remote does not pass it, so the file-explorer action is hidden.
- Keep the existing remote trust dialog and destructive confirmations.

#### 2.3 `AgentConversation`

Port the desktop diff:

- Import `IconButton` and `OpenInEditorButton`.
- Add props `openInEditor`, `onOpenInEditorChange`, `onOpenInEditor`, and `editors`.
- Render `OpenInEditorButton` in `.agents-chat-topbar` with `targetPath={thread.worktreePath ?? projectPath}`.
- Use `IconButton` for the sidebar toggle.
- Compute `conversationModels` from `modelsByProvider[thread.providerInstanceId]`.
- Resolve `conversationModelEntry` from `thread.model`.
- Pass `contextUsage={thread.contextUsage}` and `contextWindow={thread.contextUsage?.size ?? conversationModelEntry?.contextWindow}` to `AgentComposer`.
- Keep the existing subagent breadcrumb and child transcript behavior.

#### 2.4 `AgentComposer`

Do not copy the desktop file. It imports Tauri modules.

In `src/remote/agents/AgentComposer.tsx`:

- Add `AgentContextUsage` to the type import.
- Add `contextUsage?: AgentContextUsage` and `contextWindow?: number` props.
- Add `formatCompactTokens`.
- Add the desktop context size, percent, text, and title computation.
- Render the desktop `.agents-context-usage` block in the same position as desktop.
- Keep the existing non-Tauri attachment behavior.
- Optionally restore `aria-placeholder`, `enterKeyHint="send"`, and the `event.defaultPrevented` guard from desktop; these are accessibility and input-behavior parity, not native features.

#### 2.5 Remaining component ports

- `AgentApprovalCard.tsx`: copy the desktop version. Use `Button`, focus the first action with `useEffect`, and show the subagent source line. Do not restore the old "Allow always?" confirm dialog.
- `AddProjectDialog.tsx`: copy the desktop `Dialog` + `Button` version.
- `AgentTranscript.tsx`: set `aria-live="polite"` and use the desktop `Button` import.
- `OpenInEditorButton.tsx`: copy the desktop version with `Button` and `IconButton`.
- `GithubCloneDialog.tsx`: keep the remote clone logic. Replace the portal/raw-button shell with `Dialog`, `Input`, `Button`, and `Badge` where they fit. Do not add terminal auth or a parent picker.
- `AgentMarkdown.tsx`: keep `window.open`.
- `AgentQuestionCard.tsx`, `AgentStatusDot.tsx`, `EditorIcon.tsx`, `ProviderIcon.tsx`, `usePopoverMaxHeight.ts`, `trust.ts`: already match desktop; no port needed unless a later diff appears.

#### 2.6 Agents CSS

- Replace `src/remote/agents/AgentsWorkspace.css` with `src/components/agents/AgentsWorkspace.css`.
- Confirm `.agents-context-usage`, `.agents-open-in`, `.agents-show-sidebar`, `.agents-subagent-*`, and `.agents-chat-topbar-*` rules are present.
- Do not add a remote-only palette.

#### 2.7 Remote integration

In `src/remote/RemoteApp.tsx`:

- Add `openInEditor` state:
  - Default `"vscode"`.
  - Persist in `localStorage` under a single key such as `arc.remote.agentOpenInEditor`.
  - Validate the stored value against `"vscode" | "cursor" | "zed"`; ignore `"arc"`.
- Pass to `AgentsWorkspace`:
  - `allowOpenInEditor={false}`
  - `openInEditor`
  - `onOpenInEditorChange`
  - `onOpenProjectInEditor={() => undefined}` because the Arc workspace target does not exist in the browser
  - Existing `showSidebarToggle={false}`, `stopProviderOnUnmount={false}`, `addProjectMode="path"`
- Do not pass `onRevealProject`.

#### 2.8 Remote Tauri-import audit

Before building, run:

```sh
rg "@tauri-apps" src/remote src/components/agents
```

`src/remote` must have no direct Tauri imports. Shared components that are imported by remote must not import Tauri at module scope.

### Phase 3: Sync the mobile Agents library

Mobile has forked copies under `app/src/lib/agents/`. Replace them with the desktop versions.

1. Copy `src/lib/agents/types.ts` to `app/src/lib/agents/types.ts`.
2. Copy `src/lib/agents/api.ts` to `app/src/lib/agents/api.ts`.
   - This adds `openSubagent`, `onSubagent`, and the newer API surface.
3. Copy `src/lib/agents/store.ts` to `app/src/lib/agents/store.ts`.
   - Re-add the mobile-only `reset()` method immediately after `getSnapshot()`:
     ```ts
     reset() {
       listenersStarted = null;
       state = initialState;
       for (const subscriber of subscribers) subscriber();
     },
     ```
   - `reset()` is still called from `app/src/App.tsx` at lines 70, 193, and 246. Do not remove those calls.
4. Copy `src/lib/agents/useAgentsStore.ts`, `sanitize.ts`, and `trust.ts` if diffs exist.
5. Confirm mobile imports still resolve:
   - `../transport` for `invoke` and `listen`.
   - No Tauri imports.

Phase 3 is complete when mobile typecheck passes with the new types and store, even before the components are replaced.

### Phase 4: Sync the mobile Agents components and shared UI

#### 4.1 Shared UI primitives

Copy the whole `src/ui/` directory to `app/src/ui/`:

- `Button.tsx/css`, `IconButton.tsx/css`, `Input.tsx/css`, `Field.tsx/css`
- `Select.tsx/css`, `Dialog.tsx/css`, `Badge.tsx/css`
- `Card.tsx/css`, `EmptyState.tsx/css`
- `index.ts`, `ui.css`, gallery files if they do not break the mobile build

Mobile components import them as `../../ui`, matching the existing directory depth.

#### 4.2 Mobile tokens

`src/ui` and the Agents CSS rely on tokens that the mobile root does not define. Add the missing values to `app/src/remote/RemoteApp.css` without replacing the mobile palette:

- `--font-ui`, `--font-code` (alias to `--editor-font`)
- `--font-2xl`, `--font-xl`
- `--space-xl`, `--space-2xl`, `--space-3xl`
- `--radius-pill`, `--radius-circle`
- `--control-height-sm`, `--control-height-md`
- `--motion-fast`, `--ease-standard`
- `--leading-tight`, `--leading-normal`
- `--z-dialog`, `--z-select`
- `--app-focus-ring`, `--app-overlay`, `--app-shadow-sm`, `--app-shadow-md`, `--app-success`
- `--glass-surface-filter`, `--editor-glass-blur`
- `--titlebar-height`

Keep the existing Arc Modern mobile colors. The goal is structural and component parity, not replacing the mobile palette or forcing the Allo font onto a bundle that uses Inter.

#### 4.3 Agents components

Copy the client-safe synced components into `app/src/components/agents/`:

- From `src/remote/agents/` after Phase 2:
  - `AgentsWorkspace.tsx`
  - `AgentSidebar.tsx`
  - `AgentConversation.tsx`
  - `AgentComposer.tsx`
  - `AgentTranscript.tsx`
  - `AgentApprovalCard.tsx`
  - `AgentQuestionCard.tsx`
  - `OpenInEditorButton.tsx`
  - `AddProjectDialog.tsx`
  - `GithubCloneDialog.tsx`
  - `AgentMarkdown.tsx`
  - `AgentBranchPicker.tsx`, `AgentModePicker.tsx`, `AgentModelPicker.tsx`, `AgentStatusDot.tsx`, `EditorIcon.tsx`, `ProviderIcon.tsx`, `usePopoverMaxHeight.ts`
- Replace `AgentsWorkspace.css` with the desktop file.
- Remove `import "../../styles/controls.css"` from `AgentsWorkspace.tsx`; mobile already imports controls globally in `main.tsx`.

The remote-synced files are safer than desktop files because they have no Tauri module imports. Keep the remote `window.open` markdown behavior and the remote non-terminal clone dialog.

#### 4.4 Mobile shell integration

In `app/src/remote/RemoteApp.tsx`:

- Add `openInEditor` state with the same validation and `localStorage` behavior as remote, defaulting to `"vscode"`.
- Pass to `AgentsWorkspace`:
  - `allowOpenInEditor={false}`
  - `openInEditor`
  - `onOpenInEditorChange`
  - `onOpenProjectInEditor={() => undefined}`
  - Existing `showSidebarToggle={false}`, `stopProviderOnUnmount={false}`, `addProjectMode="path"`
- Do not pass `onRevealProject`.

Do not change pairing, environment switching, or native back handling.

#### 4.5 Mobile touch and safe-area pass

The desktop CSS uses smaller controls than the current mobile fork. After copying it:

- Keep primary touch targets at least 44px on phone.
- Add a short mobile-only override block at the end of `AgentsWorkspace.css` for:
  - sidebar row buttons
  - project/chat action buttons
  - context menu rows
  - composer action buttons
- Keep existing safe-area behavior from the mobile shell; do not remove `--sat`/`--sab` handling.

This is the only intentional visual divergence from desktop: touch sizing, not layout or feature set.

### Phase 5: Verification

#### Desktop

```sh
npm run build
(cd src-tauri && cargo test)
```

Manual smoke test:

- Open Agents tab.
- Open a chat with a subagent and confirm the child transcript still works.
- Confirm the project folder action still opens the OS file manager.

#### Remote website

```sh
npm run build
```

The `build` script runs `tsc -b`, `check-ui`, the desktop Vite build, and `build:remote`.

Manual checklist against a running desktop:

1. Open the remote link in a browser.
2. Confirm the Agents tab renders without console errors.
3. Open a project with existing chats.
4. Open a chat with subagents; expand and open a subagent; return to the parent.
5. Trigger or load a question prompt with text, number, boolean, select, and multiselect prompts.
6. Confirm context usage appears in the composer.
7. Switch provider and confirm the handoff state appears.
8. Use "Open in VS Code" and "Open worktree"; confirm the desktop opens the correct path or shows an inline error when the editor is missing.
9. Confirm the project file-explorer action is absent.
10. Confirm GitHub clone still uses the workspace-root, non-terminal flow.
11. Confirm the remote bottom navigation still opens and closes the sidebar.
12. Confirm external links open in a new tab.

#### Mobile

```sh
cd app
npm run build
npm run sync
```

Manual checklist on Android:

1. Pair with the desktop.
2. Open Agents.
3. Verify subagent expansion and child transcript.
4. Verify typed question prompts and secret-answer handling.
5. Verify context usage and provider handoff.
6. Verify "Open in editor" calls the desktop RPC.
7. Verify the project file-explorer action is absent.
8. Verify the bottom navigation and native back button still work.
9. Verify touch targets and safe areas.
10. Verify reconnect after backgrounding the app.

## Risks and Mitigations

- **Remote bundle accidentally imports Tauri.** Keep the Phase 1 prop refactor and the `rg "@tauri-apps" src/remote` audit. Do not copy desktop `AgentComposer`, `AgentSidebar`, `GithubCloneDialog`, or `AgentMarkdown` verbatim.
- **Mobile store loses `reset()`.** Re-add it after copying `store.ts`. Mobile `App.tsx` depends on it for environment switching and disconnect cleanup.
- **Sidebar state regression in remote/mobile shells.** Preserve `showSidebarToggle`; when false, use the external `sidebarHidden` state. Only desktop uses the local `narrowSidebarOpen`.
- **Open-in target missing on the desktop host.** Surface the RPC error through `store.setError`; do not silently ignore it.
- **Worktree path no longer exists.** The existing RPC validates and returns an error; show it inline.
- **Context window unknown.** Render used tokens only, matching desktop.
- **Remote/mobile CSS shrink touch targets.** Apply the Phase 4.5 mobile override block and test on a device, not only a desktop browser viewport.
- **Question prompt secrets.** Preserve the existing rule: secret answers are accepted but never persisted or emitted, and history shows "Answer hidden". Do not log payloads.
- **GitHub clone divergence.** The browser and phone cannot run terminal auth. Keep the current message and workspace-root clone behavior; only restyle the dialog.
- **Shared library drift.** Remote shares the desktop library automatically. Mobile remains a copy. Document in the mobile commit that `app/src/lib/agents/*` is a synced fork.

## Acceptance Criteria

- Remote and mobile show the same Agents feature set as desktop, except for the explicitly hidden native controls.
- Subagent rows, nested subagent rows, child transcripts, breadcrumbs, and parent return work in all three clients.
- Typed question prompts work in all three clients, including required validation, custom answers, and secret answers.
- Context usage appears when the provider reports it.
- Provider switching shows the handoff state.
- Open-in-editor and open-worktree work over the remote transport.
- The project file-explorer action is desktop-only.
- Remote and mobile use the shared UI primitives and the ported Agents CSS.
- Mobile keeps `reset()`, pairing, environment switching, native back handling, and safe areas.
- `npm run build` passes in the desktop repo.
- `cd app && npm run build` passes in the mobile repo.
- No direct Tauri imports exist in `src/remote` or `app/src`.

## Assumptions

- No new frontend dependencies are required.
- The desktop backend already emits all subagent and question events needed by both clients.
- Remote and mobile are always used against the same Arc version that built their bundle; no cross-version compatibility layer is added.
- The remote site and mobile app may keep their own shell chrome and navigation; parity applies to the Agents workspace, not the entire application frame.
- Mobile keeps Inter instead of the desktop Allo font. Layout, controls, and interactions match; typography follows the mobile bundle.
