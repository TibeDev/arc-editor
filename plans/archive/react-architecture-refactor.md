---
status: done
updated: 2026-12-24
---

> Archived 2026-12-24. The code is the source of truth; this plan is history.

# React architecture refactor

## Goal

Move Arc's React state, async work, and panel wiring into focused owners while preserving every user-visible behavior:

- `App.tsx` becomes the provider and shell composition root instead of the state database.
- Components stop receiving flat bags of 20-60 props and `ReactNode` panels from `App.tsx`.
- Large multi-reason files split by feature owner: `SettingsPanel`, `AgentComposer`, `AgentsWorkspace`, `RemoteApp`, and `pluginRuntime`.
- State is no longer mirrored into refs or synchronized with `set-state-in-effect` effects.
- Async UI has explicit loading, empty, error, and success states.
- React behavior is tested through user-visible queries, not only pure helpers.

## Scope and non-goals

In scope:

- A new ADR that supersedes ADR 0003 and keeps ADR 0002's no-router/no-state-library rule.
- App-local state stores/providers for workspace, file tree, editor session, settings/themes, terminals/previews, plugins, and debug orchestration.
- Redesigning component interfaces for `EditorPane`, `FileExplorer`, `EditorArea`, `SettingsPanel`, `AgentConversation`, `AgentComposer`, `AgentsWorkspace`, `AgentSidebar`, `RemoteApp`, `Browser`, and `MarketplaceDetail`.
- Splitting `src/lib/pluginRuntime.ts` behind its existing public facade.
- Selector-based subscriptions in the shared Agents store and moving terminal side effects out of it.
- Adding React Testing Library + jsdom and behavior tests for the refactored owners.
- Removing the 35 `react/set-state-in-effect` suppressions by fixing state ownership.

Out of scope:

- No visible UI, copy, CSS, motion, theme, or layout change.
- No Rust, RPC, plugin API, settings schema, or version change.
- No router, Redux, Zustand, MobX, Jotai, or other state library.
- No `dist/`, `src-tauri/remote-dist/`, `target/`, or `gen/` edits.
- No edits inside the separate `arc-mobile` repository. Shared-folder API changes stay backward compatible where practical; any required mobile follow-up is reported for a separate owner decision.
- No Monte Carlo rewrite of Monaco integration, terminal rendering, or browser webviews.

## Findings

Verified on 2026-12-24 against branch `refactor/app-shrink` at `1d4af80`.

1. **`App.tsx` is still the state database and orchestrator.** `src/App.tsx` is 3057 lines with 25 `useState`, 25 `useEffect`, and 16 `#region` blocks (`App state` at line 180, render at 2650). State mirrors live in refs: `openFilesRef` (207), `groupsRef` (218), `layoutRef` (305), `activeGroupIdRef` (306), `workspaceRef` (307). Hooks return flat bags of 10-25 fields destructured in `App`.
2. **Prop drilling is the main component interface.** `EditorPane` has 45 props and 973 lines (`src/app/EditorPane.tsx:60`), including `ReactNode` panels, debug callbacks, preview CRUD, terminals, and plugin views. Its `useLayoutEffect` at line 191 copies 13 props into refs. `FileExplorer` has 59 props (`src/app/FileExplorer.tsx:31`). `AgentConversation` has 32 props (`src/components/agents/AgentConversation.tsx:165`). `settings: AppSettings`, `theme`, and `workspace` pass through 12+ components.
3. **Agents store is a mutable singleton with whole-snapshot subscribers.** `src/lib/agents/store.ts:88` holds module state; `:762-767` exposes `subscribe`/`getSnapshot`; `setState` (`:168`) clones the top-level state and notifies every subscriber. `useAgentsStore()` returns the full snapshot (`src/lib/agents/useAgentsStore.ts:4`), so `AgentsWorkspace` (`:194`), `RemoteApp` (`:54`), and `AgentModelPicker` (`:60`) rerender for any thread, model, approval, or status change. The store also runs terminal models/side effects (`closeTerminals`, `advanceTerminals`, `liveModels`).
4. **`SettingsPanel.tsx` is a 1868-line multi-screen component.** It has 22 props, 21 local state values (`:1023-1044`), 20 effects, plus embedded Remote settings (`:441`), speech/model download (`:312`), provider/model fetching (`:1071-1118`), reset dialog, and settings search. It mixes independent categories and async lifecycles.
5. **Effects synchronize derived state.** 35 `react/set-state-in-effect` suppressions exist across `src/`, including `AgentConversation.tsx:241,249,305,311,463`, `SettingsPanel.tsx:281,1097`, `Browser.tsx:153`, `CommandPalette.tsx:36,46`, and picker dialogs. `SettingsPanel.tsx:281-282` mirrors a draft from a prop; `AgentConversation` mirrors thread provider/model/variant.
6. **Async loading states are ad hoc.** Settings, Issues, Plugins, Browser, Remote, and Agents each repeat booleans/error strings/loading flags in components or hooks. Remote and desktop paths do not share these state machines.
7. **`RemoteApp.tsx` duplicates a shell.** `src/remote/RemoteApp.tsx` is 638 lines with 17 state values and 10 effects: session bootstrap, media query, push, speech, OpenInEditor persistence, and rename state.
8. **`AgentComposer.tsx` owns DOM editing plus attachment pipeline plus UI.** 1107 lines and 7 effects include caret measurement, paste/drop path parsing, image saving, speech-to-text, and markdown/token rendering.
9. **React wiring is largely untested.** Only one app hook has a test (`src/app/hooks/useDebugController.test.ts`); 13 of 14 hooks and every component have none. No DOM test environment is installed (`@testing-library/react`, `@testing-library/user-event`, `jsdom` absent from `package-lock.json`).
10. **Other large files remain multi-reason.** `src/lib/pluginRuntime.ts` is 5228 lines; `AgentsWorkspace.tsx` (925), `AgentSidebar.tsx` (889), `Browser.tsx` (711), and `MarketplaceDetail.tsx` (466) also mix orchestration, persistence, and rendering.
11. **Decision conflict.** `docs/decisions/0003-app-tsx-monolith.md` says to keep `App.tsx` as one file and not extract its state unless the owner asks. The owner has now asked to fix the audit findings. `docs/decisions/0002-no-router-or-state-library.md` stays in force: no third-party state dependency and no router. The new state modules must therefore be app-local and hand-written.

## Decisions

- **D1: Record the new boundary in ADR 0015.** Add `docs/decisions/0015-react-state-ownership.md`; mark 0003 superseded by it and update `docs/decisions/README.md`. Keep 0002 accepted and cite it from 0015: state ownership moves into app-local modules/providers, no state library or router is added. `App.tsx` stays the composition root and shell but does not own domain state.
- **D2: Use app-local stores with selector subscriptions.** Add a small generic `createStore` helper in `src/app/state/store.ts` built on `useSyncExternalStore`. Each store is instantiated per mounted app by a provider, not exported as a mutable module singleton. Components subscribe through selector hooks (`useEditor(selector)`, `useWorkspace(selector)`, etc.) with equality checks so unrelated updates do not rerender a panel. Actions are plain methods on the store instance and read current state through `getState()`, replacing `*Ref` mirrors.
- **D3: Split state by owner.** `src/app/state/` gets:
  - `editorStore.ts`: open files, contents, groups, split layout, active group, dirty/disk-conflict/reveal state, session restore/save through the existing `EditorSessionGate`.
  - `workspaceStore.ts`: workspace path, file index/tree, watcher events, refresh, file creation/rename/delete/copy/move.
  - `fileTreeStore.ts`: selection, expansion, filter/search, viewer sizing, rename/new-item drafts, tree context menu state.
  - `preferencesStore.ts`: `settings`, themes, app themes, active theme, theme CRUD/preview/install, settings updates.
  - `terminalStore.ts`: terminals and preview tabs plus tab open/close/update actions.
  - `pluginStore.ts` or a `PluginRuntimeProvider`: plugin runtime state and actions from `usePluginHost`.
  - `debounce`/persistence helpers that are shared go in `src/app/state/` or existing `src/lib/` modules; no store imports `App.tsx`.
  - Cross-store workflows (workspace switch flush/restore, workspace file events updating open buffers, plugin editor events, issue-to-chat launch) live in explicit orchestrator functions in `src/app/state/orchestrator.ts` wired once by `AppProviders`.
- **D4: Mount panels by tab key, not by parent `ReactNode`.** `EditorArea` resolves the active tab's kind from `src/app/tabs.ts` and renders the owning panel component. File/editor groups render `EditorPane` with a `groupId`; internal views render their own lazy panel; preview tabs render `Browser`; terminal tabs render `TerminalView`. Lazy panels own their Suspense boundary and read stores/selectors directly. Debug views consume a `DebugProvider`/controller rather than nine callbacks passed through `EditorPane`.
- **D5: Keep the Agents store API compatible where shared mobile code needs it, but stop whole-snapshot reads.** Add selector subscriptions (`useAgentsSelector` with equality support or slice stores) and migrate `AgentsWorkspace`, `RemoteApp`, and `AgentModelPicker`; keep the existing `useAgentsStore` export as a compatibility wrapper if the shared API still requires it. Move terminal close/advance/model-cache side effects out of `store.ts` into explicit action modules invoked by workspace/remote event handlers. Require an explicit `AgentsHost` provider in desktop/remote tests; keep `browserAgentsHost` as an explicit remote host, not a silent missing-provider fallback. Any exported shared-folder signature change is called out with an `arc-mobile` parity note.
- **D6: Model async UI with discriminated states.** Add `AsyncState<T>` (`idle | loading | success | error`) and a small `useAsyncResource` hook in `src/app/hooks/`. Components render loading, error with retry, empty, and success branches explicitly. Resource state transitions happen in event handlers/store actions, not effects that set loading flags. Repeated async fetch state in Settings, Issues, Plugins, Browser, and Remote moves onto this hook or a store slice.
- **D7: Derive or reset state without mirroring effects.** Replace prop/thread/query mirrors with render-time derivation, keyed component instances (`key={threadId}` where the state belongs to a thread), reducers, or event-driven store actions. Remove `react/set-state-in-effect` suppressions; the final tree has zero. Keep genuine external subscriptions (window events, Tauri listeners, timers, animation frames) in effects with cleanup.
- **D8: Split settings by category.** `SettingsPanel` becomes a folder with a shell/navigation/search owner and category components matching `SettingsCategoryId`: Appearance/Effects, Editor, Terminal, Agents (`ai`), Speech, Remote, General/Notifications/Updates. Remote push/device state and STT model download state live in their own hooks/resources under the Remote and Speech folders. The shell receives only open/close and category navigation; settings/themes come from the preferences store.
- **D9: Split big feature files along existing seams.**
  - `AgentComposer`: DOM caret/file-token helpers in `src/components/agents/agentComposerDom.ts`; attachments/paste/drop in `useComposerAttachments`; dictation in a hook around `src/lib/stt.ts`; JSX shell split into composer bar, attachment strip, and pickers. No behavior change to token ranges or attachment paths.
  - `AgentsWorkspace`: pane layout/drag into a `useAgentPanes` owner or module; resize/sidebar into `useAgentSidebar`; dialogs into the existing dialog components; conversation pane reads store slices. Keep `agentPanes.ts` pure helpers and tests.
  - `AgentSidebar` and `AgentConversation`: split project/thread list rows, subagent header, and composer/handoff regions. Keep shared-folder exports compatible or document mobile parity.
  - `RemoteApp`: split `useRemoteBootstrap` (session/transport), `useRemotePush`, `useRemoteSpeech`, `useRemoteLayout`; presentational tabs in `src/remote/views/`. Reuse shared `AgentsWorkspace` and `IssuesPanel`; do not reuse desktop stores that assume Tauri.
  - `Browser` and `MarketplaceDetail`: split tab bar/navigation/webview controls and markdown/theme-preview/list views from fetch/install state.
  - `pluginRuntime`: split into `src/lib/plugin/` modules by domain (manifest/install, registry/activation, plugin API, editor/language providers, debug adapters, panels/toolbar/commands) and keep `src/lib/pluginRuntime.ts` as a re-export facade so `PLUGIN_API.md`, plugin-authored callers, and existing tests keep the same surface. Load `.claude/skills/arc-plugin-api/SKILL.md` before edits.
- **D10: Test through the owner interface.** Add dev dependencies `@testing-library/react`, `@testing-library/dom`, `@testing-library/user-event`, and `jsdom`; add Vitest config/setup for jsdom with explicit cleanup. Mock Tauri/RPC/Monaco modules at their import seam, build realistic state with builders, and assert accessible roles/labels/text, keyboard behavior, and state transitions. Avoid style assertions and snapshots. Store tests use fresh store instances, never the module singleton.
- **D11: Preserve behavior by phase.** Each phase lands with the existing tests still passing and new tests for the files it changed. Do not combine behavior changes with moves. The refactor is done only when the full verification command passes and no ratchet increases.

## Phases

### Phase 1 - Decision record and DOM test harness

1. Write `docs/decisions/0015-react-state-ownership.md`; mark `0003-app-tsx-monolith.md` superseded; update the decisions README table. Keep 0002 untouched.
2. Add the React Testing Library/user-event/jsdom dev dependencies and Vitest DOM setup. Add `src/app/state/store.ts` with `createStore` and `useStoreSelector`, plus unit/RTL tests for selector isolation, updates, and cleanup.
3. Add one smoke-level UI test (`src/ui` primitive or a small extracted row) proving accessible queries work in jsdom without CSS layout.

Done when `npx vitest run src/app/state/store.test.tsx` passes, `npm run verify:fast` passes, `npm run check:docs` passes, and the new ADR is linked from the decisions README.

### Phase 2 - App state stores and orchestrator

1. Create the stores and providers from D3 under `src/app/state/`, moving logic out of `App.tsx` and the existing hooks without changing behavior.
2. Replace state-mirroring refs (`openFilesRef`, `groupsRef`, `layoutRef`, `activeGroupIdRef`, `workspaceRef`) with store reads. Move cross-domain workflows and file watcher/plugin/debug coordination into `orchestrator.ts` with explicit action dependencies.
3. Reduce `App.tsx` to provider composition, shell chrome, and small shell-only UI state (dialogs/palette visibility can stay local or move to a shell store if shared). Keep the existing `#region` navigation accurate.
4. Add store tests for open/save/close, workspace switch session flush/restore, file tree mutations, terminal/preview lifecycle, and theme settings updates. Use fresh stores per test.

Done when `App.tsx` has no workspace/editor/terminal/theme state hooks or state mirrors, all existing tests pass, new store tests cover each owner, and `npm run verify:fast` passes.

### Phase 3 - Prop interface and panel mounting

1. Supply store instances through focused providers from `AppProviders`; add selector hooks for panels. Move workspace/settings/theme access out of prop chains.
2. Change `EditorPane` to accept `groupId` (plus truly local view props) and read editor/debug/plugin/terminal state through hooks. Replace `EditorArea`'s `renderLayout`/`ReactNode` panel props with tab-registry panel resolution from `src/app/tabs.ts`.
3. Move debug panels behind a `DebugProvider`/`useDebugController` consumer; move `AgentsWorkspace`, `IssuesPanel`, `PluginPanel`, `BuildWizard`, `GithubPanel`, `Browser`, and `RunDebugPanel` mounting into their tab bodies.
4. Rework `FileExplorer` to read `workspaceStore`/`fileTreeStore` and read preferences directly; keep only DOM refs and layout callbacks in its props.
5. Add RTL tests for opening/closing tabs, switching internal views, dropping a file, restoring a layout, and workspace switching through the new shell providers.

Done when `EditorPane` and `FileExplorer` have no domain-state or callback bags (target at most 8 props each), `settings`/`theme`/`workspace` are no longer drilled through component props outside shared mobile-compatible components, and the new shell tests pass.

### Phase 4 - Settings split and async states

1. Split `SettingsPanel.tsx` into the shell, search/navigation hook, and category panels from D8. Move Remote and Speech feature state into `src/components/settings/remote/` and `src/components/settings/speech/` hooks.
2. Put agent provider/model fetch and cache fallback in `useAgentSettings` backed by `useAsyncResource` with explicit loading/error/retry/empty rendering.
3. Replace controlled-draft mirror effects (custom font/color inputs) with derived state, keys, or reducer drafts.
4. Add RTL tests for category navigation, settings search jump, toggle update dispatch, remote device/push error and retry, speech model download states, agent provider/model loading/empty/error, and close behavior.

Done when `SettingsPanel.tsx` is only the shell (no Remote/Speech/AI fetch logic), settings category files own their state, and all new settings tests pass.

### Phase 5 - Shared Agents architecture

1. Add selector subscriptions to `src/lib/agents/useAgentsStore.ts`/store snapshot plumbing and migrate `AgentsWorkspace`, `RemoteApp`, and `AgentModelPicker`. Keep or explicitly version the compatibility export for shared mobile consumers.
2. Move terminal close/advance and model-cache side effects from `src/lib/agents/store.ts` into action modules invoked by events. Keep `store.test.ts` green and add selector-isolation tests proving unrelated slices do not notify consumers.
3. Make `AgentsHostProvider` explicit in desktop/remote mounting; remove silent fallback behavior from the workspace path while keeping the browser host export for Remote and tests.
4. Split `AgentsWorkspace`, `AgentSidebar`, `AgentConversation`, and `AgentComposer` per D9. Replace mirrored `providerId`/`modelKey`/`variant` state and `set-state-in-effect` resets with keyed/derived state. Split composer DOM helpers, attachments, and dictation hooks with unit tests for token/caret/paste fixtures.
5. Add RTL tests for thread switching, provider/model selection, approval/question rendering, sidebar narrow/drag behavior, composer attachment flow, and error/empty states. Add a short mobile-parity note listing changed shared files and any API deltas.

Done when the Agents consumers use selectors, the store has no UI terminal orchestration, the four large files have focused owners, shared mobile compatibility is documented, and `npm run verify:fast` passes.

### Phase 6 - Remote shell and remaining effects

1. Extract `RemoteApp` hooks and tab views per D9; keep `RemoteApp` as a small bootstrap/composition component.
2. Add RTL tests for remote session bootstrap, connection closed/reconnect state, push availability/error, speech mode changes, file tab, agents tab, issues tab, settings tab, and rename flow.
3. Remove remaining `set-state-in-effect` suppressions in `CommandPalette`, `Browser`, `ThemeColorPicker`, `PluginPanel`, `IssuesPanel`, `GithubPanel`, pickers/dialogs, `PluginViewHost`, and hooks (`useThemes`, `useProfileSync`, `useUpdater`, `useSettings`, `useDebugController`). Convert derived mirrors to render/key/reducer state and mount-time loads to resource state transitions; keep only real external subscriptions in effects.
4. Add focused RTL tests for reset-on-prop-change, loading/error/success transitions, and keyboard flows changed in this phase.

Done when `rg -n 'set-state-in-effect' src` returns no matches, `RemoteApp.tsx` is a small composition root with extracted hooks, and all new tests pass.

### Phase 7 - Remaining large files and plugin runtime split

1. Split `Browser.tsx` and `MarketplaceDetail.tsx` along their render/fetch/install seams; add RTL tests for tab switching, URL draft sync, theme preview, marketplace install/error states.
2. Load `.claude/skills/arc-plugin-api/SKILL.md`, then split `src/lib/pluginRuntime.ts` into `src/lib/plugin/` domain modules behind the existing re-export facade. Keep `src/lib/pluginRuntime.test.ts`, `PLUGIN_API.md`, plugin class names, and import paths unchanged.
3. Re-run `npm run check:unused` and inspect for new unused exports introduced by the split; remove only proven-unused internal exports.

Done when the large files are split, existing plugin tests pass without rewrite, `PLUGIN_API.md` has no drift, and `npm run verify:fast` passes.

### Phase 8 - Full verification and outcome

1. Run `npm run verify` and fix every failure.
2. Run `npm run check:unused` and report any remaining findings instead of deleting shared exports blindly.
3. Update this plan's Outcome with what landed, deviations, test counts, and any follow-ups (including `arc-mobile` parity and skipped visual checks). Move the plan to `plans/archive/` only when the work is complete, per `plans/README.md`.

Done when `npm run verify` passes and Outcome is filled.

## Verification

- `npm run verify:fast` after every phase: TypeScript, oxlint, Vitest, static UI ratchet, docs checks.
- Targeted tests during each phase: `npx vitest run <changed test files>`.
- `npm run verify` before completing: frontend checks, Vite and remote builds, bundle check, `cargo fmt --check`, `cargo clippy --all-targets -- -D warnings`, and `cargo test`.
- `node scripts/check-docs.mjs` after adding/updating ADR and plan files.
- `npm run check:unused` after moving large modules.
- `npm run test:visual` or any dev server/headless browser check only if the user explicitly approves it; this plan expects no visual change.

## Outcome

Landed across `src/app/state/`, `src/app/AppShell.tsx`, `src/components/settings/`, `src/components/agents/`, `src/remote/`, `src/lib/agents/`, `src/lib/plugin/`, and `src/lib/pluginRuntime.ts`.

- `App.tsx` is now provider composition (`AppProviders`, `PluginHostProvider`, `DebugProvider`). App-local stores own editor/session, workspace, file tree, preferences/themes, terminals/previews, shell chrome, and plugin/debug host state. `orchestrator.ts` owns cross-store workflows and watcher/session effects. State-mirroring refs were replaced with store reads; obsolete App hooks were removed.
- Panel wiring moved to `TabPanels.tsx` and `EditorPane({ groupId })`; `EditorArea` resolves layouts without `ReactNode` panel props; `FileExplorer` takes only 3 props (ref, resize callback, profile bar).
- `SettingsPanel` is a shell with always-visible category pages; category owners live under `src/components/settings/{appearance,effects,editor,terminal,ai,speech,remote,general,notifications,updates}/`. Agent provider/model fetch and cache fallback moved to `useAgentSettings` backed by `useAsyncResource`; speech model state moved to `useSpeechModels`; update state moved to `UpdateProvider`.
- Agents store gained selector subscriptions (`useAgentsSelector`, `shallowEqual`) and migrated `AgentsWorkspace`, `RemoteApp`, and `AgentModelPicker`; `useAgentsStore` remains as a compatibility export. Terminal close/advance cleanup and live-model tracking moved to `src/lib/agents/actions.ts`. `AgentsHostProvider` is required and `browserAgentsHost` is only used explicitly by Remote and tests. `AgentComposer` split into `agentComposerDom`, `useComposerAttachments`, and `useComposerDictation`; Agents workspace/sidebar/conversation split out `AgentPaneSplit`, `AgentSubagentList`, and `AgentProjectSwitcher`. Mirrored provider/model/handoff/seed/rename state now derives from keyed render state.
- `RemoteApp` split into `useRemoteBootstrap`, `useRemotePush`, `useRemoteSpeech`, `useRemoteLayout`, and `RemoteSettingsView`.
- `Browser` split out `browser/BrowserTabView.tsx`, `browser/browserUrl.ts`, and `browser/types.ts`; `MarketplaceDetail` split out `marketplace/ThemePreview.tsx`, `marketplace/MarketplaceReadme.tsx`, and `marketplace/useMarketplaceDetail.ts`.
- `pluginRuntime.ts` stays the public re-export facade while manifest/install parsing and storage, debug adapters, MCP helpers, and pure file/editor helpers moved to `src/lib/plugin/{manifest,debugAdapters,mcp,helpers}.ts`; existing plugin tests and `PLUGIN_API.md` surface remain unchanged.
- Added jsdom/RTL test harness (`vitest.config.ts`, `src/test/setup.ts`) and tests for stores, async resources, settings, agents selector/cards/sidebar/composer/conversation, RemoteApp, Browser, MarketplaceDetail, and plugin runtime. All `react/set-state-in-effect` suppressions were removed; `rg -n 'set-state-in-effect' src` returns no matches.

Deviations and follow-ups:

- The core `usePluginRuntime` hook body remains in `src/lib/pluginRuntime.ts`; only the domain helpers moved to modules behind the facade. The panel/toolbar/command/process sections are still candidates for a later split.
- `RemoteSettings` keeps its component-local remote/peer state in `src/components/settings/remote/RemoteSettings.tsx`; it was moved into the settings folder but not extracted into a separate hook. Remote speech/agent/update state does live in hooks.
- Some Agents workspace/sidebar orchestration still lives in the main component files; pure helpers, rows, panes, and composer hooks were extracted without changing behavior.
- `npm run check:unused` still reports pre-existing unused exports plus the new `AsyncState` type and the re-exported `RegisteredDebugAdapter` facade type; shared exports were kept rather than deleting blindly.
- Visual checks (`npm run check:ui`, screenshots, `test:visual`, dev server, headless browser) were skipped per the user's choice.
- Arc Mobile parity: shared files changed in `src/components/agents/`, `src/lib/agents/` (selector hook, actions module, store side-effect move, host provider requirement), and `src/remote/` (split hooks/views); `arc-mobile` copies these folders and needs a matching follow-up if it consumes the new selector/host shape. `src/ui/` primitives themselves did not change.

Verification:

- `npm run verify:fast` passed: TypeScript, oxlint (0 errors, 34 baselined warnings), 92 test files / 681 tests, UI ratchet, docs drift.
- `npm run verify` passed: frontend checks, Vite and remote builds, bundle check, `cargo fmt --check`, `cargo clippy --all-targets -- -D warnings`, `cargo test` (310 passed, 1 ignored).
- `node scripts/check-docs.mjs` passed (42 docs, 153 commands, 7 skills).
- `npm run check:unused` completed and reported the remaining pre-existing exports above.

