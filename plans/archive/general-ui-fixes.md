---
status: done
updated: 2026-12-20
---

> Archived 2026-12-20. The code is the source of truth; this plan is history.

# General UI fixes

## Goal
- Rename the GitHub panel to **Git** in visible UI without breaking saved sessions or plugin IDs.
- Persist each project's editor split layout, groups, and active group across app restarts and workspace switches.
- Activate an editor pane when the pointer enters it, controlled by a setting that can be turned off.
- Apply the Arc brand assets from `/home/tibevdb/Documents/Websites/arc-editor-website/brand` to in-app branding, favicon, and app icons.
- Keep the file viewer's hide button visible and clickable at minimum width.
- Restyle new file/folder rows in the file viewer to match Arc's design system.
- Make search and wrapped input focus rings surround the whole input container, not an inner input.
- Make every editor panel/tab draggable into split view through one shared mechanism.
- Stop split-view drop highlight flicker and transition the highlight smoothly between top, bottom, left, right, and center targets.

## Scope and non-goals
In scope:
- All ten described UI and behavior fixes in the desktop app.
- Relevant tests, design tokens/styles, settings schema/version bump, and brand assets copied into this repo.
- Preserving existing saved session keys, `internal:*` tab IDs, Tauri `github_*` command names, and plugin-facing IDs unless a deliberate migration is required.
- Desktop-only behavior; shared `src/ui/` changes get an arc-mobile parity check.

Non-goals:
- Renaming Rust `github_*` commands, changing GitHub auth/repository features, or removing GitHub-specific copy where it refers to GitHub itself.
- Rewriting the Agents workspace layout system or its separate pane drag logic beyond shared helpers if needed.
- Replacing localStorage with a database for sessions.
- New dependencies or a state library.

## Findings
Verified in the working tree on 2026-12-20.

- **Git panel naming:** The tab key is `GITHUB_TAB_KEY = "internal:github"` (`src/app/constants.ts:1`). Visible labels say "GitHub" in `src/App.tsx:2044-2049`, `src/app/EditorPane.tsx:634`, `src/app/hooks/useCommandPalette.ts:103`, and `src/components/GithubPanel.tsx`. The panel already uses `GitBranch` in its header and contains GitHub auth/repository copy that should remain accurate. `VIEW_TABS` and `PLUGIN_APP_VIEWS` expose `github`.
- **Split persistence:** `src/app/editorSession.ts` already defines `EditorSession` with `groups`, `layout`, and `activeGroupId`, saves under `arc.editorSession:<workspace>` in localStorage, validates/prunes layouts, and restores tabs. `src/App.tsx:919-972` loads the session when `workspace` changes and saves when `workspace`, `groups`, `layout`, or `activeGroupId` change. The save is gated on `restoredSessionWorkspaceRef` and restore is async; `openWorkspaceAtPath` resets groups/layout immediately (`src/App.tsx:1005-1030`). There are existing key/parse tests in `src/app/editorSession.test.ts`, but no regression test for the workspace-switch restore/save race or restart behavior.
- **Active pane:** `useEditorLayout` owns `activeGroupId` (`src/app/hooks/useEditorLayout.ts:31`). Panes activate on `onMouseDown` (`src/app/EditorPane.tsx:537`) and on Monaco focus (`EditorPane.tsx:317`), not on pointer hover. `groupActive` drives focused previews and Agents visibility.
- **Branding:** `index.html` has no favicon; `src/components/TitleBar.tsx` has no logo; `src/app/WelcomeScreen.tsx` renders "Arc" as plain text. Tauri icons live in `src-tauri/icons/` and are configured in `src-tauri/tauri.conf.json:33-40`. The supplied brand folder has SVG marks/lockups, PNG icon exports, and a `README.md` usage guide.
- **File viewer width:** `MIN_VIEWER_WIDTH` is `140` (`src/app/constants.ts`). `.explorer-heading` puts five 24px action buttons in `.explorer-actions` groups (`src/app/FileExplorer.tsx:379-440`, `src/styles/styles.css:138-165`). At narrow widths the groups compete/overflow and the `PanelLeftClose` control at the end can be covered.
- **New file/folder UI:** Creation uses a bespoke `.tree-create-row` with its own border/background/height and inline input styling (`src/app/FileExplorer.tsx:205-260`, `src/styles/styles.css:708-733`); rename uses separate `.rename-row input` styles (`src/styles/styles.css:899-910`). Both differ from tree rows and app tokens.
- **Focus rings:** `PluginPanel` wraps an `Input` in `.plugin-search`, and both the wrapper and `.ui-input` draw borders; `.ui-input:focus-visible` draws an inner outline while `.plugin-search:focus-within` changes the wrapper border (`src/components/PluginPanel.css:227-256`, `src/ui/Input.css:26-32`). The screenshot is the marketplace search field. `FileExplorer` `.search-row` has the same nested-border pattern (`src/styles/styles.css:232-256`), as do other search wrappers.
- **Split drag gaps:** `EditorPane` manually branches every tab kind; plugin view tabs explicitly set `draggable={!pluginView}` (`src/app/EditorPane.tsx:600`). `paneDrop` accepts only `EDITOR_TAB_DRAG_TYPE`/`FILE_DRAG_TYPE` and rejects `soleTabDragType(group.id)`, so sole-tab groups cannot self-split. `openDroppedFile` in `src/App.tsx:1469-1505` manually lists internal tab keys and misses plugin views/prefixes, so those tabs cannot be dropped into split groups. Toolbar buttons use separate toolbar-reorder drag props (`src/App.tsx:1981-1997`).
- **Split highlight:** `.editor-pane` tracks a single `dropHint` string (`src/app/EditorPane.tsx:177-205,537-563`); `dragover` recalculates placement on every event with a 22% edge threshold (`src/lib/splitLayout.ts:106-133`), and `dragleave` with a null `relatedTarget` clears it. The highlight is an `::after` pseudo-element whose `inset` changes by class with no transition (`src/styles/styles.css:1097-1120`). No hysteresis, drag-depth handling, or animated overlay exists.

## Decisions
- **Rename visible copy only:** Tab title, toolbar aria/title, command-palette entry, and panel-visible labels become "Git" (use a Git icon such as `GitBranch`). Keep `internal:github`, `github_*` Tauri commands, and plugin view IDs stable to avoid breaking saved sessions and plugin APIs. Keep "GitHub" wording for GitHub accounts, devices, and repositories.
- **Harden existing session persistence instead of adding a new store:** Keep localStorage and the existing session shape/key. Make restore/save deterministic across workspace switches, save layout changes promptly, preserve ratios and split IDs, and cover it with focused tests. Only bump `EditorSession` version if the shape changes.
- **Hover activation is editor-pane only:** Add one boolean setting (default enabled) that activates a pane on `mouseenter`/pointer enter without stealing keyboard focus or changing text selection. Ignore hover activation while dragging/resizing or when the setting is off. Keep click/focus activation always working.
- **Brand assets are copied into the repo:** Do not reference the external brand folder at runtime. Use SVG marks/lockups in-app (dark variants on dark surfaces, light variants on light surfaces) and regenerate Tauri icons from the provided 512px PNG using the standard icon generator. Follow the brand README's clear-space and minimum-size rules.
- **One tab-panel registry for drag/split:** Centralize tab metadata and classification (file, terminal, internal view, plugin view, preview) so drag payloads, internal-key detection, rendering, labels, and restore behavior do not require adding logic per panel. Every tab kind is draggable; sole-tab self-split is allowed at an edge; plugin views and future panels inherit support automatically.
- **Wrapper owns the focus ring for composed inputs:** When an input is visually inside a bordered search row/wrapper, strip the inner input's border/outline/background and let the wrapper's `:focus-within` draw one ring around the whole container. Prefer existing primitive props where they fit; avoid changing `Input` behavior for plain inputs unless necessary (check arc-mobile parity if changed).
- **Highlight is one persistent animated overlay:** Render a single preview element inside each pane/drop target whose `top`, `left`, `width`, `height`, and opacity transition between placement states using motion tokens. Use placement hysteresis and event-depth tracking so moving near boundaries or over child nodes does not flicker.
- **File viewer actions stay reachable when narrow:** Keep the hide button anchored and non-shrinking. Collapse lower-priority file actions into an overflow control/menu at narrow widths rather than letting controls overlap; verify at `MIN_VIEWER_WIDTH`.

## Phases
1. **Settings and naming foundation**
   - Add the hover-activation setting to `AppSettings`, `SETTING_RULES`, defaults, settings index metadata, and the Settings panel UI; bump `APP_SETTINGS_VERSION` from 14 to 15 and keep migration/default behavior correct.
   - Rename visible GitHub panel labels to Git (toolbar, tab, command palette, panel-facing copy) while preserving internal keys/commands. Update docs/preview labels that are user-visible.
   - Done when: settings round-trip/version tests pass, old settings migrate, Git labels appear in toolbar/tab/palette, and existing GitHub panel functionality still opens.

2. **Per-project split persistence**
   - Add regression tests for saving/restoring split layouts and ratios keyed by workspace, including workspace switch races, empty groups, missing files, and reopening the same project.
   - Fix the restore/save ordering or reset path so the previous project's save cannot overwrite the new project's session and a restored layout is not lost.
   - Ensure `layout`/`groups`/`activeGroupId` writes happen promptly and survive app restart.
   - Done when: tests cover two projects with different splits, and manual restart of each project restores its own split arrangement and active pane.

3. **Hover-active pane setting**
   - Wire `EditorPane` pointer-enter activation to the new setting, skipping drag/resize interactions and preserving focus semantics.
   - Keep `onMouseDown`/Monaco focus activation and keyboard pane navigation unchanged.
   - Done when: hovering another split pane changes the active pane when enabled, does nothing when disabled, and toggling the setting applies immediately.

4. **Arc branding**
   - Copy the needed brand SVG/PNG assets into the repo and generate/update Tauri app icons from `arc-icon-512.png`.
   - Add favicon metadata/assets, use the Arc mark/lockup in the welcome screen and title bar as appropriate, respecting dark/light surfaces and brand minimum sizes.
   - Done when: the app window/taskbar icon, favicon/dev page, welcome screen, and title bar show the new brand; screenshots confirm light/dark contrast and clear space.

5. **File viewer narrow header, create/rename rows, and input focus rings**
   - Fix `.explorer-heading` layout so the hide button never overlaps at 140px; add an overflow/collapse path for secondary actions and verify narrow width.
   - Replace bespoke create/rename styling with shared tree-row-aligned inline editing that uses `src/ui` primitives/tokens, consistent height, indentation, focus state, and placeholder style.
   - Fix composed search inputs (PluginPanel, FileExplorer, IssuesPanel, settings/agents searches, and any others found) so one focus ring surrounds the entire container. Use wrapper focus-within ownership and remove inner chrome.
   - Done when: narrow-width screenshot shows no overlap, create and rename rows match the file tree design in classic/modern/light themes, and search focus highlights the full rounded container.

6. **Universal split drag and animated, stable highlight**
   - Introduce shared tab classification/payload helpers; remove plugin-view drag exclusion; allow sole-tab self-split; replace manual internal-key lists in `openDroppedFile` with shared predicates; make all panel/tab kinds drag into any pane target.
   - Replace the `dropHint` pseudo-element approach with a persistent overlay using smooth placement transitions and motion tokens, plus hysteresis and robust drag depth/leave handling to prevent flicker.
   - Ensure drag/drop still works for files from the file tree, tabs moving between panes, center moves, and edge splits; keep keyboard commands working.
   - Done when: every panel type (Git, Issues, Plugins, Remote, Agents, Build, terminal, preview, plugin view, and files) can be dragged into a split, highlight does not flicker near edges/children, and it animates smoothly between top/bottom/left/right targets.

## Verification
- `npm run verify` before declaring the work done; use `npm run verify:fast` during iteration and run UI ratchet checks for CSS changes.
- Add/run unit tests for settings version/rules/defaults, `editorSession` restore/save across workspaces and splits, and shared tab/drag classification.
- Run preview screenshots (`npm run screenshots -- --grep <surface>`) for settings, plugins, file explorer states, and app surfaces; inspect classic, modern, and light, wide and narrow.
- Manual desktop checks in `npm run tauri dev`:
  - toolbar/tab/palette show Git; GitHub sign-in/repository actions still work;
  - open two projects with different splits, restart and switch projects, confirm each layout and ratios restore;
  - hover activation on/off behavior and setting persistence;
  - new branding on window/taskbar/favicon/welcome/title bar;
  - shrink file viewer to minimum width, confirm hide button remains clickable;
  - create and rename files/folders match app style;
  - focus market place/plugin/file/settings search fields, confirm ring surrounds the full container;
  - drag every panel type into split, including single-tab groups and plugin views;
  - drag highlight across pane edges, confirm no flicker and smooth transitions.
- Check arc-mobile parity if shared `src/ui/` primitives are modified; ask before making mobile changes.

## Outcome

Shipped all six phases:
- Visible GitHub panel labels are Git (toolbar, tab, command palette, panel docs and copy), while `internal:github`, `github_*` commands, and plugin view IDs stayed stable.
- `EditorSessionGate` coordinates per-workspace restore/save, flushes the previous workspace before switching, and ignores stale restores. Added regression tests for two projects, splits/ratios, missing files, empty groups, plugin views, and stale tokens.
- Added `activatePaneOnHover` (default on, settings version 15) and pointer-enter pane activation that skips touch, pressed buttons, and active resize drags.
- Copied brand SVGs and PNGs into `src/assets/brand` and `public/`, regenerated the Tauri icons from `arc-icon-512.png`, added favicon metadata, and used the mark in the title bar and lockup on the welcome screen with light/dark variants.
- Narrow file viewer actions collapse into an overflow menu while the hide button stays anchored; create and rename rows share tree-aligned inline editing; composed search wrappers own one focus ring and strip inner input chrome.
- Added the `src/app/tabs.ts` registry, `TabIcon`, shared drag payload helpers, plugin-view and sole-tab edge splitting, and a persistent animated drop preview with placement hysteresis and drag-depth/geometry flicker guards.

Verification: `npm run verify` passed (typecheck, oxlint, 249 frontend tests, UI ratchet, docs drift, Vite and remote builds, bundle check, cargo fmt/clippy/test). `npm run screenshots` passed and the changed surfaces were inspected in classic, modern, and light, wide and narrow. Native desktop checks in `npm run tauri dev` (window/taskbar icon, glass, real pointer drag feel) were not run in this headless session. Screenshot references in `docs/design/screens/` were not refreshed, so `npm run test:visual` will report the intended UI diffs until references are updated. Shared Agents search CSS changed, so arc-mobile parity should be checked.
