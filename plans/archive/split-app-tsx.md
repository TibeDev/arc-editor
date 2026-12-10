---
status: done
updated: 2026-12-09
---

# Split App.tsx into app modules

## Goal

Reduce `src/App.tsx` from 6,696 lines to a composition root that is practical to edit, by moving App-specific types, constants, helpers, components, render blocks, and domain logic into a new `src/app/` folder. Behavior stays identical.

Concrete outcomes:

- `src/App.tsx` becomes the composition root: state wiring plus a small render tree.
- No new dependency, state library, router, or context provider is introduced.
- `src/main.tsx` remains the only file that imports `App`.
- Plugin-facing class names, UI tokens, keyboard shortcuts, and the public plugin API stay unchanged.
- The documented "App.tsx stays a monolith" invariant in `AGENTS.md` is replaced with the new architecture.

Target sizes:

- After phase 3 (mechanical split): `App.tsx` about 2,500-3,500 lines.
- After phase 4 (domain hooks): `App.tsx` about 1,200-2,000 lines, no hook file over about 800 lines.

## Scope and non-goals

In scope:

- Move `src/App.tsx` module-scope declarations into `src/app/` files.
- Move self-contained components (`PluginViewHost`, `FileIcon`, `ImageView`, `EditorPane`, `SplitContainer`) into `src/app/`.
- Move large render-only subtrees into `src/app/` components.
- Extract independent state and handlers into custom hooks in `src/app/hooks/`.
- Update `AGENTS.md` repo map, invariant, and `#region` navigation notes.
- Add focused tests only for pure helpers newly exported (for example `pathRemap`, `isImageName`), if not already covered.

Non-goals:

- No behavior change, redesign, or UI copy change.
- No state library, context rewrite, router, or global store.
- No changes to `src-tauri/`, Rust commands, remote RPC, or the remote SPA.
- No arc-mobile change. This work is desktop-only; the parity check does not apply.
- No reformatting, comment changes, or unrelated cleanup inside move commits.
- No split of unrelated shared components under `src/components/` or `src/lib/`.

## Findings

Verified in the repository on 2026-12-09:

- `src/App.tsx` is 6,696 lines. It has a single default export at line 6696. `rg "from .*App"` finds only `src/main.tsx`.
- The file has 19 `#region` blocks. Six are module scope before `App()` (lines 196-1,355); the rest are inside `App()` (lines 1,387-6,693).
- Module scope contains:
  - Types and constants: lines 196-252. Types `ImportResult`, `FsEvent`, `OpenFile`, `EditorFile`, `TerminalSession`, `EditorGroup`, `NewItemKind`, `ContextMenuState`, `FileClipboard`, `DeletedEntry`, `UndoBatch`; constants `GITHUB_TAB_KEY`, `ISSUES_TAB_KEY`, `AGENTS_TAB_KEY`, `PLUGIN_TAB_KEY`, `REMOTE_TAB_KEY`, `PLUGIN_VIEW_PREFIX`, `BUILDER_TAB_KEY`, `PREVIEW_PREFIX`, `THEME_RULES`, `VIEW_TABS`, `MIN_VIEWER_WIDTH`; lazy imports of `TerminalView`, `SettingsPanel`, `GithubPanel`, `IssuesPanel`, `PluginPanel`, `RemotePanel`, `ThemeMaker`, `BuildWizard`, `AgentsWorkspace`, `WebPreview`.
  - `PluginViewHost` and `requestWorkspaceAccess`: lines 254-285.
  - File and format helpers (`IMAGE_MIME`, `isImageName`, `askDirtyChoice`, `confirmDialog`): lines 287-337.
  - `FileIcon`, `PluginToolbarIcon`, `ImageView`: lines 339-571.
  - `EditorPane`, plus `applyingExternalModelEdit` and `editorOptionsFor`: lines 573-1,213 (about 640 lines).
  - `SplitContainer`: lines 1,215-1,355.
  - `parentDirectory`, `pathRemap`, `toolbarDropTarget`: lines 1,357-1,384.
- `App()` starts at line 1,386. The app-state region alone holds roughly 80 `useState`/`useRef` values (lines 1,388-1,558), plus derived `useMemo` data.
- Inside `App()` these regions remain large: Themes and updates (1,599-1,866), Settings/viewer/theme files (1,995-2,275), Workspace watcher (2,326-2,647), Open/save/close (3,202-3,689), File tree create/rename/delete (3,691-4,130), Tabs and keybindings (4,132-4,430), Plugin host (4,942-5,367).
- The single return starts at line 5,914 and runs to 6,693. It contains the update banner, welcome screen, sidebar/file tree, editor area, context menus, command palette, and dialogs.
- `AGENTS.md` currently states: "`App.tsx` stays a monolith... Do not split it or add a state library." The user explicitly asked to split it, so this plan overrides that invariant. The same file documents `#region` as the navigation mechanism.
- Project constraints: TypeScript strict with `verbatimModuleSyntax` (`import type` required), no router, no state library, Vitest for `src/**/*.test.ts`, `npm run verify` as the full check. Plugin class names (`.action-button`, `.icon-button`, `.arc-plugin-*`, `.arc-dialog*`, `.arc-select*`) are public API.
- The working tree is currently dirty across about 58 files from earlier optimization and comment-removal work. That work must be committed or otherwise preserved before branch creation. It is not part of this split.

## Decisions

1. Use a new `src/app/` folder for App-specific code. Keep `src/lib/` generic and `src/components/` for shared panels. This keeps the split obvious and avoids growing the existing shared folders with shell internals.
2. Enforce one dependency direction: `types.ts`/`constants.ts` -> `helpers.ts`/`monacoOptions.ts` -> leaf components -> composite render components -> hooks -> `App.tsx`. No new module imports from `App.tsx`. No cycles.
3. Move code verbatim in phases 1-3. Change only imports, exports, and prop names at the boundary. No opportunistic refactors inside a move.
4. Use custom hooks, not context or a state library, for phase 4. Each hook owns one domain and receives dependencies explicitly. It returns `{ state, actions }`. Cross-domain orchestration stays in `App.tsx`.
5. Keep lazy panel imports and `Suspense` boundaries in `App.tsx` so loading behavior and chunking do not change.
6. Keep global CSS imports (`pluginExtensions.css`, `layout-overrides.css`, `app-themes.css`) in `App.tsx`.
7. Treat phase 4 as the higher-risk phase. It may land as several commits and may stop at a documented intermediate point, because workspace, editor, and file-tree state are mutually dependent.
8. Verification: `npx tsc -b`, `npm run lint`, and `npx vitest run` after every phase; full `npm run verify` at the end. No visual check unless the user asks.
9. Update `AGENTS.md` in the same change: replace the monolith invariant, add `src/app/` to the repository map, and keep the `#region` list accurate for the remaining `App.tsx` regions.

## Phases

### Phase 0: Baseline and branch

- Confirm how to preserve the existing 58-file uncommitted work (commit it, or keep it and branch from the current tree with user approval). Do not discard it.
- Create a working branch for this split from the agreed development branch once the tree state is decided.
- Record baselines: `wc -l src/App.tsx`, `git status`, `npm run verify:fast`.
- Done when the baseline is green and the work location is agreed.

### Phase 1: Types, constants, and helpers

Create:

- `src/app/types.ts`: the 11 type aliases currently at lines 196-231.
- `src/app/constants.ts`: tab keys, prefixes, `THEME_RULES`, `VIEW_TABS`, `MIN_VIEWER_WIDTH`.
- `src/app/helpers.ts`: `focusOnMount`, `parentDirectory`, `pathRemap`, `toolbarDropTarget`, `IMAGE_MIME`, `isImageName`, `askDirtyChoice`, `confirmDialog`.
- `src/app/monacoOptions.ts`: `editorOptionsFor`. It imports `AppSettings` and `monaco-editor` types.

Update `App.tsx` imports. Use `import type` for all type-only imports.

Done when `npx tsc -b` and `npm run lint` pass, and `App.tsx` drops about 200 lines.

### Phase 2: Leaf components

Create, in this order:

1. `src/app/PluginViewHost.tsx` with `PluginViewHost` and `requestWorkspaceAccess`.
2. `src/app/FileIcon.tsx` with `FileIcon` and `PluginToolbarIcon`.
3. `src/app/ImageView.tsx`.
4. `src/app/SplitContainer.tsx` with `SplitContainer`, importing `pathRemap` and `parentDirectory` from `helpers`.
5. `src/app/EditorPane.tsx` with `EditorPane`, `applyingExternalModelEdit`, and the `editorOptionsFor` import.

Each file exports named components. `App.tsx` imports them. Keep props identical.

Done when `npx tsc -b`, `npm run lint`, and `npx vitest run` pass, and `App.tsx` drops about 1,000 lines.

### Phase 3: Render blocks

Extract render-only subtrees, passing explicit props. No component reaches back into `App` scope.

Suggested order, least coupled first:

1. `src/app/UpdateBanner.tsx`: update banner state and actions.
2. `src/app/WelcomeScreen.tsx`: empty-workspace shell and launch actions.
3. `src/app/Toolbar.tsx`: toolbar rendering, drag state, button classes, plugin actions.
4. `src/app/CommandPalette.tsx`: palette shell, query, command list, run handler.
5. `src/app/ContextMenus.tsx`: file and editor context menus.
6. `src/app/FileDialogs.tsx`: new item, rename, and delete/conflict dialogs. Split this file further if it grows past about 400 lines.
7. `src/app/FileExplorer.tsx`: tree and search rendering. Move `renderTree`, `renderSearchResults`, `renderRenameInput`, and `renderCreateInput` with it. This is the most prop-heavy block; do it last.
8. `src/app/EditorArea.tsx`: move `renderEditorGroup`, `renderLayout`, and the `<section className="editor-root">` subtree.

If `App`'s return is still large after these, add `src/app/AppView.tsx` for the shell composition and leave `App.tsx` to call `AppView` with the assembled props.

Done when `App.tsx`'s return block is under about 400 lines and `npx tsc -b`, `npm run lint`, and `npx vitest run` pass.

### Phase 4: Domain hooks

Extract only cohesive domains. Suggested files and order:

1. `src/app/hooks/useSettings.ts`: `settings`, `settingsRef`, `updateSettings`, `applySettings`.
2. `src/app/hooks/useThemes.ts`: theme and app-theme state, theme file operations, `handleThemePreview`, generated CSS.
3. `src/app/hooks/useUpdater.ts`: update state, progress, `checkForUpdates`, `installUpdate`.
4. `src/app/hooks/useTerminalsAndPreviews.ts`: terminals, previews, counters, open/update actions.
5. `src/app/hooks/useEditorLayout.ts`: `groups`, `layout`, `activeGroupId`, splits, `setActiveTab`, `editorViews`.
6. `src/app/hooks/useWorkspaceFiles.ts`: `workspace`, `files`, tree memo, watcher, refresh. It receives the editor API explicitly.
7. `src/app/hooks/useFileTreeActions.ts`: create, rename, delete, copy, move, undo, drag and drop, selection.
8. `src/app/hooks/usePluginHost.ts`: plugin runtime wiring, commands, toolbar and status actions, editor snapshots.
9. `src/app/hooks/useKeyboard.ts`: keybindings, receiving the actions it needs.
10. `src/app/hooks/useCommandPalette.ts`: palette state and command list.

Rules:

- Each hook receives only the state, refs, setters, and callbacks it needs. Do not pass the whole `App` object.
- Keep effect dependency arrays identical to the current code. If a dependency changes because a value moved, review it explicitly.
- Avoid import cycles by constructing hooks in dependency order in `App`. If two domains need each other, expose a stable callback from the earlier hook and pass it into the later one.
- Do not move cross-domain orchestration into a hook if it would require passing most of `App`'s state. That code stays in `App` behind a `#region`.

Done when `App.tsx` is about 1,200-2,000 lines, hooks are under about 800 lines each, and `npx tsc -b`, `npm run lint`, and `npx vitest run` pass.

If phase 4 stalls on workspace/editor coupling, stop after the clean hooks (`useSettings`, `useThemes`, `useUpdater`, `useTerminalsAndPreviews`, `useEditorLayout`) and record the rest as a follow-up in the Outcome.

## Verification

Per phase:

```sh
npx tsc -b
npm run lint
npx vitest run
```

Final:

```sh
npm run verify
```

`npm run verify` covers TypeScript, oxlint, Vitest, UI and docs checks, both frontend builds, the bundle check, and Rust fmt, clippy, and tests. It takes several minutes.

Manual smoke test if the user requests a UI check:

- Open a workspace; expand folders; open, edit, save, format, and close files.
- Split the editor, drag the split ratio, and move a tab between groups.
- Open and close a terminal and a web preview.
- Open GitHub, Issues, Agents, Plugins, Remote, Build, and Settings panels.
- Use the command palette and custom keyboard shortcuts.
- Reorder toolbar items and restart to confirm persistence.
- Switch themes and confirm editor background and app theme CSS.

Acceptance criteria:

- No behavior change in the flows above.
- `src/main.tsx` remains the only importer of `App`.
- No new dependency and no state library.
- No new import cycle; `npx tsc -b` is clean.
- `App.tsx` and each new module meet their line targets.
- `AGENTS.md` reflects the new architecture.

## Risks and mitigations

- Monaco lifecycle breaks when `EditorPane` moves: move the component verbatim, keep the module-level `applyingExternalModelEdit` flag beside it, and smoke-test open, save, switch, and split.
- Split drag and pointer capture break when `SplitContainer` moves: move verbatim and test ratio dragging and cursor behavior.
- Watcher and filesystem events break when state moves: keep refs and effect dependencies identical, and test external file changes and disk conflicts.
- Prop drilling explodes in phase 3: extract leaf blocks first, accept explicit props, and do not introduce context just to shorten prop lists.
- Import cycles appear: enforce the dependency direction and run `npx tsc -b` after each file group.
- Behavior drifts during a move: forbid refactors in move commits; isolate prop and import rewiring only.
- The existing 58-file uncommitted work gets mixed in: decide and commit it before branch creation.
- Documentation rots: update `AGENTS.md` and keep `#region` markers accurate in the remaining `App.tsx`.

## Open questions

- Stop point: phase 1-3 only (about 2,500-3,500 lines) or continue into phase 4 hooks (about 1,200-2,000 lines)? Recommendation: do phases 1-3 first, then decide phase 4 with the diff in hand.
- Branch and commit strategy for the existing uncommitted work: commit it first on the current branch, or keep it and create the split branch with user approval?
- Run a UI smoke check after implementation? This opens the app and takes focus.

## Outcome

Landed on `feature/split-app-tsx` in five commits (phases 1-4 plus a UI baseline refresh).

- Phase 1: `src/app/types.ts`, `constants.ts`, `helpers.ts`, `monacoOptions.ts`.
- Phase 2: `PluginViewHost`, `FileIcon`, `ImageView`, `SplitContainer`, `EditorPane` under `src/app/`.
- Phase 3: `UpdateBanner`, `WelcomeScreen`, `CommandPalette`, `ContextMenus`, `FileExplorer`, `EditorArea`. The rendered `#region` is about 225 lines.
- Phase 4: `useSettings`, `useThemes`, `useUpdater`, `useEditorLayout`, `useTerminalsAndPreviews` under `src/app/hooks/`.

Final sizes after the phase 4 follow-up: `src/App.tsx` 2,411 lines; hooks 233-573 lines each. `src/main.tsx` is still the only importer of `App`.

Verification: `npx tsc -b`, `npm run lint`, `npx vitest run`, and `npm run verify` all pass. UI and lint baselines were refreshed for the file moves.

Follow-up (same branch):

- Extracted the deferred phase 4 hooks: `useWorkspaceFiles`, `useFileTreeActions`, `useFileClipboard`, `usePluginHost`, `useKeyboard`, and `useCommandPalette`, plus `src/app/fileOps.ts` for the shared `copyTreeEntry` helper.
- `App.tsx` dropped from 4,112 to 2,411 lines. Cross-domain orchestration (open/save/close, workspace switch, toolbar) stays in `App` behind regions.

Deviations:

- Phase 1 removed about 130 lines from `App.tsx`, not the estimated 200.
- Phase 2 moved the `TerminalView`, `GithubPanel`, and `WebPreview` lazy declarations into `EditorPane.tsx`, because that component owns their `Suspense` boundaries. `applyingExternalModelEdit` became a shared exported object (`{ active: boolean }`) because both `App` and `EditorPane` mutate it.
- Phase 3 left the toolbar item construction in `App` and passed the ordered nodes to `EditorArea`.
- `applySettings` lives in `useThemes`, not `useSettings`, to avoid a settings/theme circular dependency.
- The phase 4 line target (1,200-2,000) is not fully met; `App.tsx` is 2,411 lines. `useOpenSaveClose` was not extracted because open/save/close sits on the `pluginRuntime` seam (the runtime is created after the save handlers and the handlers call runtime methods), and moving it would need a runtime getter plus near-40 cross-domain deps with real save/close behavior risk. The remaining follow-up is that hook and the toolbar/viewer-resize renders.
