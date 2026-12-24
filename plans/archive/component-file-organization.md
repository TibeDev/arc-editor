---
status: done
updated: 2026-12-24
---

> Archived 2026-12-24. The code is the source of truth; this plan is history.

# Component file organization

## Goal

Organize React component files by ownership using the `clean-react-file-organization` rules: keep private CSS, CSS-free helpers, hooks, tests, and child components inside their owner folder; move dependencies shared by several owners to the nearest `common/` folder. Component behavior, rendered markup, CSS selectors, and public exports stay unchanged.

## Scope and non-goals

Scope: component files under `src/components/`, `src/app/`, `src/remote/`, and `src/ui/`, including their colocated CSS, tests, and component-owned hooks/helpers.

Non-goals:

- No behavior, markup, state, API, or CSS value changes.
- No CSS Modules conversion and no CSS class renames. Plugin-facing `.arc-*`, `.action-button`, `.icon-button`, and `.arc-dialog*` classes stay public API.
- No changes to state store logic under `src/app/state/` or non-React modules under `src/lib/`.
- No edits to `/home/tibevdb/Documents/Apps/arc-mobile`; report shared-folder parity after the desktop change.
- No changes to `refactor/app-shrink`.

## Findings

Inventory and import graph checked on 2026-12-24 against `dev-branch` at `9a80006`.

- `src/components/` mixes owner files with their private dependencies at the top level. `Browser.tsx`, `Browser.css`, and `Browser.test.tsx` sit outside the private `browser/` folder. `MarketplaceDetail.tsx`, its CSS, test, and private `marketplace/` folder sit outside `PluginPanel`, the only component that renders it. `BuildWizard`, `DebugConsole`, `DebugToolbar`, `GithubPanel`, `IssuesPanel`, `PluginPanel`, `RunDebugPanel`, `ThemeMaker`, and `ProviderUsage` keep private CSS beside the flat component list.
- `ProviderUsage` is used only by `src/components/settings/ai/AgentsSettings.tsx`. `ThemeColorPicker` is shared by `ThemeMaker`, `BuildWizard`, `TerminalSettings`, and `src/lib/plugin/controls.tsx`. `ShortcutRecorder` is shared by `SpeechToTextSettings` and `plugin/controls.tsx`. `TerminalView` is shared by `EditorPane` and `AgentTerminalPane`. `ProviderIcon` is shared by Agents components, `ProviderUsage`, and `AgentsSettings`. These shared component owners do not have a common folder.
- Shared stylesheets are owned ambiguously. `ThemeMaker.css` is imported by both `ThemeMaker.tsx` and `ThemeColorPicker.tsx`. `SettingsPanel.css` is imported by `SettingsPanel.tsx`, `BuildWizard.tsx`, and `src/lib/plugin/controls.tsx`; its settings row styles are a documented plugin control contract in `src/lib/AGENTS.md`.
- `src/components/settings/shared.tsx` is imported by 11 settings files and sits loose beside the category folders. It belongs in `settings/common/`.
- `src/components/agents/` is a flat folder of 41 production TypeScript files plus loose tests. The import graph gives clear private groups: `AgentComposer` owns `agentComposerDom`, `useComposerAttachments`, `useComposerDictation`, `AgentBranchPicker`, and `AgentModePicker`; `AgentConversation` owns `AgentApprovalCard`, `AgentQuestionCard`, `AgentProjectSwitcher`, `AgentTranscript`, `AgentMarkdown`, and `OpenInEditorButton`; `AgentSidebar` owns `AgentSubagentList`; `AgentsWorkspace` owns `AddProjectDialog`, `AgentPaneSplit`, `GithubCloneDialog`, and `ProviderInstallDialog`; `DesktopAgentsWorkspace` owns `AgentTerminalPane`. `AgentStatusDot`, `AgentModelPicker`, `useMenuKeyboard`, and `usePopoverLayout` are shared inside the agents domain.
- `src/app/` keeps private component files at the root. `EditorPane.tsx`, `EditorPane.css`, `ImageView.tsx`, `TabIcon.tsx`, `TabPanels.tsx`, and `monacoOptions.ts` are private to `EditorArea` except that `state/editorStore.ts` imports the `applyingExternalModelEdit` sentinel from `EditorPane.tsx`; `SplitContainer.tsx` is also private to `EditorArea`. `ProfileBar.tsx`/`.css`, `FileExplorer.tsx`, `CommandPalette.tsx`, `ContextMenus.tsx`, `ToolbarGroupButton.tsx`, `ToolbarIconPicker.tsx`, `toolbarGroupIcons.tsx`, `UpdateBanner.tsx`, and `WelcomeScreen.tsx` are consumed only by `AppShell.tsx`. `useCommandPalette.ts`, `useKeyboard.ts`, `useMarketplaceDeepLinks.ts`, and `useProfileSync.ts` are also consumed only by `AppShell.tsx`. `TitleBar.tsx` is consumed only by `AppShell.tsx`.
- `src/app/hooks/useAsyncResource.ts` and its test are consumed only by `src/components/settings/ai/useAgentSettings.ts`.
- `src/remote/RemoteApp.tsx`, `RemoteApp.css`, and `RemoteApp.test.tsx` sit outside their private `hooks/`, `views/`, and `files/` folders. `transport.ts`, `session.ts`, `speech.ts`, and `notifications.ts` are subsystem modules shared by those private files and tests.
- `src/ui/` primitives with private CSS keep `.tsx` and `.css` as loose sibling files (`Badge`, `Button`, `Card`, `Dialog`, `EmptyState`, `Field`, `IconButton`, `Input`, `Select`, `ViewSwitch`). `Button.test.tsx` is loose too. CSS-free primitives and shared hooks need no owner folder.

## Decisions

1. Keep this a file-and-import refactor. Move files, colocated tests, and CSS together; update every static and dynamic import and doc path. Do not change component logic, public prop types, exported values, or selector text.
2. Use PascalCase owner folders for components with private dependencies, matching the owner component name: for example `src/components/GithubPanel/GithubPanel.tsx` and `GithubPanel.css`; `src/components/Browser/Browser.tsx`, `Browser.css`, `Browser.test.tsx`, and private view/helper files inside `Browser/`.
3. Put shared component dependencies under `src/components/common/`: `ProviderIcon.tsx`, `ShortcutRecorder.tsx`, `TerminalView.tsx`, and a `ThemeColorPicker/` folder with its own stylesheet. Split the color picker selectors out of `ThemeMaker.css` into `ThemeColorPicker.css`, keeping Theme Maker overrides in `ThemeMaker.css`. Keep `SettingsPanel.css` as the shared settings form stylesheet, moved to `src/components/settings/common/settings.css`; update `SettingsPanel`, `BuildWizard`, and `src/lib/plugin/controls.tsx`. Preserve the documented settings row CSS contract and all selectors.
4. Move `ProviderUsage.tsx` and `ProviderUsage.css` into `src/components/settings/ai/ProviderUsage/`, their only consumer, and import the shared `ProviderIcon` from `components/common/`.
5. Move `settings/shared.tsx` to `src/components/settings/common/shared.tsx`.
6. Nest `MarketplaceDetail` inside `src/components/PluginPanel/MarketplaceDetail/` because `PluginPanel` is its only owner. Include its private `MarketplaceReadme.tsx`, `ThemePreview.tsx`, and `useMarketplaceDetail.ts`; remove the old `src/components/marketplace/` folder.
7. Organize Agents without changing the host boundary:
   - `src/components/agents/AgentsWorkspace/` owns `AgentsWorkspace.tsx`, `AgentsWorkspace.css`, `AddProjectDialog.tsx`, `AgentPaneSplit.tsx`, `GithubCloneDialog.tsx`, `agentPanes.ts`, `ProviderInstallDialog/`, and `AgentSidebar/AgentSidebar.tsx` plus `AgentSubagentList.tsx`.
   - `src/components/agents/AgentsWorkspace/AgentConversation/` owns `AgentConversation.tsx`, `AgentApprovalCard.tsx`, `AgentProjectSwitcher.tsx`, `AgentQuestionCard.tsx`, `AgentTranscript.tsx`, `AgentMarkdown.tsx`, `OpenInEditorButton/`, and `AgentComposer/` with `AgentComposer.tsx`, `agentComposerDom.ts`, `useComposerAttachments.ts`, `useComposerDictation.ts`, `AgentBranchPicker.tsx`, `AgentModePicker.tsx`, and their tests.
   - `src/components/agents/DesktopAgentsWorkspace/` owns `DesktopAgentsWorkspace.tsx` and `AgentTerminalPane.tsx`.
   - Keep `src/components/agents/host.tsx` at the Agents root as the public adapter boundary described by `src/components/agents/AGENTS.md`.
   - Put `AgentStatusDot.tsx`, `AgentModelPicker.tsx`, `useMenuKeyboard.ts`, and `usePopoverLayout.ts` in `src/components/agents/common/`.
   - Move each colocated test with its owner: `AgentComposer.test.tsx`, `agentComposerDom.test.ts`, `AgentConversation.test.tsx`, `AgentCards.test.tsx`, `AgentSidebar.test.tsx`, and `agentPanes.test.ts` (under `AgentsWorkspace`). Keep `host.test.ts` beside `host.tsx`.
8. Organize app-owned components:
   - `src/app/EditorArea/` owns `EditorArea.tsx`, `SplitContainer.tsx`, and `EditorPane/` containing `EditorPane.tsx`, `EditorPane.css`, `ImageView.tsx`, `TabIcon.tsx`, `TabPanels.tsx`, and `monacoOptions.ts`. Update `state/editorStore.ts` to import `applyingExternalModelEdit` from the new path; do not move that sentinel.
   - `src/app/AppShell/` owns `AppShell.tsx`, `CommandPalette.tsx`, `ContextMenus.tsx`, `FileExplorer.tsx`, `TitleBar.tsx`, `ToolbarGroupButton.tsx`, `ToolbarIconPicker.tsx`, `toolbarGroupIcons.tsx`, `UpdateBanner.tsx`, `WelcomeScreen.tsx`, `ProfileBar/` with its CSS, and private hooks `useCommandPalette.ts`, `useKeyboard.ts`, `useMarketplaceDeepLinks.ts`, and `useProfileSync.ts`.
   - Leave shared app modules at `src/app/`: `brand.ts`, `constants.ts`, `helpers.ts`, `types.ts`, `tabs.ts`, `toolbarGroups.ts`, `FileIcon.tsx`, `PluginViewHost.tsx`, `editorSession.ts`, `fileOps.ts`, `fsEvents.ts`, and `state/`. Leave provider-shared hooks (`useDebugController.ts`, `usePluginHost.ts`, `useUpdater.ts`) in `src/app/hooks/` for this pass.
   - Move `src/app/hooks/useAsyncResource.ts` and `useAsyncResource.test.tsx` to `src/components/settings/ai/`, the only consumer.
9. Organize Remote: create `src/remote/RemoteApp/` containing `RemoteApp.tsx`, `RemoteApp.css`, `RemoteApp.test.tsx`, and move the existing private `hooks/`, `views/`, and `files/` folders inside it. Leave `transport.ts`, `session.ts`, `speech.ts`, `notifications.ts`, `speech.test.ts`, and `main.tsx` at `src/remote/`. Update `src/remote/AGENTS.md` for the moved `files/FileBrowser.tsx` path.
10. Organize UI primitives: create `src/ui/<Primitive>/` for `Badge`, `Button`, `Card`, `Dialog`, `EmptyState`, `Field`, `IconButton`, `Input`, `Select`, and `ViewSwitch`, each containing its `.tsx`, private `.css`, and colocated test where present. Keep CSS-free primitives (`IconSwap`, `Skeleton`, `Spinner`), shared hooks, `ui.css`, `index.ts`, and `gallery/` in `src/ui/`. Update `src/ui/index.ts` imports and internal cross-primitive imports.
11. Update path references in project docs and skills touched by moves: `src/components/agents/AGENTS.md`, `src/remote/AGENTS.md`, `.claude/skills/arc-agent-provider/SKILL.md`, `.claude/agents/arc-invariants-reviewer.md`, `docs/design/icons.md`, `docs/design/surfaces.md`, and any other references found by `rg`. Do not rewrite prose beyond path corrections.

## Phases

1. Move shared component owners into `src/components/common/` and split ThemeColorPicker CSS.
2. Move root component owner folders (`BuildWizard`, `DebugConsole`, `DebugToolbar`, `GithubPanel`, `IssuesPanel`, `PluginPanel` with MarketplaceDetail, `RunDebugPanel`, `ThemeMaker`, `Browser`) and update imports/tests.
3. Organize settings (`common/`, `ProviderUsage`, shared stylesheet) and move `useAsyncResource` into `settings/ai/`.
4. Organize Agents folders and tests; update `AGENTS.md` path references and plugin/provider icon docs.
5. Organize app (`AppShell/`, `EditorArea/`) and update root/TabPanels/dev imports; move `TitleBar`.
6. Organize Remote (`RemoteApp/` and private folders) and update `src/remote/AGENTS.md`.
7. Organize `src/ui` primitive folders and update `index.ts`, tests, docs, and gallery imports.
8. Run a final `rg` for old paths, verify no stale imports remain, and update docs path references.
9. Run the verification command and fix only regressions caused by the moves.

## Verification

- `npm run verify:fast` after each phase or group of moves.
- `npm run verify` before completion if approved by the user; report exact results.
- `node scripts/check-docs.mjs`.
- `npm run check:unused` after moving files; distinguish existing reports from new ones.
- `rg` checks for old paths and broken imports.
- No visual UI check unless requested; behavior and styles are unchanged.
- Report Arc Mobile parity follow-up because `src/components/agents`, `src/lib/agents` consumers, `src/remote`, and `src/ui` paths changed.

## Outcome

## Outcome

All moves landed. Shared components live in `src/components/common/` (`ProviderIcon`, `ShortcutRecorder`, `TerminalView`, and `ThemeColorPicker/` with its split `ThemeColorPicker.css`). Root panels, settings files, Agents groups, app shell/editor areas, Remote private folders, and UI primitives use owner folders as planned.

Deviations from the plan:
- `EditorIcon.tsx` moved into `OpenInEditorButton/` as its private dependency.
- Path updates also covered `scripts/check-ui.mjs` structural allowlist, `oxlint.config.ts` exclude path, and the moved keys in `scripts/ui-baseline.json` and `scripts/lint-baseline.json`.
- All moves and import rewrites were applied together before verification rather than phase-by-phase.

Verification: `npm run verify:fast` passed; `npm run verify` passed (typecheck, oxlint 34 baselined warnings, 92 test files / 681 tests, UI ratchet, docs drift, Vite build, remote build, bundle check, cargo fmt/clippy/test 310 passed). `npm run check:unused` reports no unresolved imports; remaining unused-export/type/duplicate-export reports are pre-existing (moved entries: `ProfileBar` default and `useAsyncResource` `AsyncState`).

Arc Mobile parity follow-up: the copied `app/src/components/agents/`, `app/src/remote/`, and `app/src/ui/` folders need the same path/import reorganization.
