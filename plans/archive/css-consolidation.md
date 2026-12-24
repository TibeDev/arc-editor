---
status: done
updated: 2026-12-24
---

> Archived 2026-12-24. The code is the source of truth; this plan is history.

# CSS consolidation

## Goal

Organize Arc's plain CSS by owner and shared design responsibility. Remove duplicated style knowledge, redundant rules, and legacy app-chrome variables. Keep the rendered UI, component markup, public plugin classes, theme cascade, and behavior unchanged.

## Scope and non-goals

Scope:

- Split the largest stylesheets into owner-focused files while preserving source order.
- Extract shared markdown/readme rules, consolidate exact focus-ring and reduced-motion rules, and clean duplicate selectors and declarations.
- Migrate app-chrome CSS from legacy variable names to canonical `--app-*` tokens where the mapping is exact.
- Tokenize safe spacing and radius literals in `RemoteApp.css` using its existing local scale.
- Lower the UI ratchet baseline and update CSS ownership documentation.

Non-goals:

- No visual redesign, component markup changes, CSS Modules, preprocessors, Tailwind, or new styling dependencies.
- No plugin-facing class renames. Keep `.action-button`, `.icon-button`, `.arc-plugin-*`, `.arc-dialog*`, `.arc-select*`, and the settings row contract.
- No removal of legacy variables produced by `themeCss()`. Keep fallback chains in plugin/editor CSS.
- No changes to `themeCss()` output, theme definitions, or generated app-theme manifests.
- No broad replacement of inline styles, no arbitrary utility classes, and no sweeping `!important` removal that would change cascade behavior.
- No visual or structural edits to Arc Mobile.

## Findings

Verified in `/home/tibevdb/Documents/Apps/vdb-ide` on 2026-12-24 at `dev-branch` `cf2c1fb`:

- 43 CSS files, about 298 KB and 13,811 lines.
- Largest owners: `src/components/agents/AgentsWorkspace/AgentsWorkspace.css` (2,917 lines), `src/styles/styles.css` (1,510), `src/components/settings/common/settings.css` (1,264), `src/styles/app-themes.css` (978), and `src/styles/motion.css` (866).
- `styles.css` mixes global resets, title bar, explorer, tabs, editor, terminal, menus, toolbar, command palette, and welcome styles. It uses 48 legacy color variables and 18 intentional file-type/brand hex values.
- `pluginExtensions.css` uses 44 legacy references. These are plugin-facing and must stay compatible.
- `AgentsWorkspace.css` contains the styles for sidebar, conversation, composer, workspace panes, terminal pane, dialogs, pickers, and subagents in one file.
- `settings.css` contains the shared settings shell/rows plus the Remote settings panel styles (`.remote-share-*`, `.remote-qr*`, `.remote-*`) and Agents settings styles (`.settings-agent-*`). `src/lib/plugin/controls.tsx` imports it for the documented settings-row CSS contract.
- `PluginPanel.docs.css` and `MarketplaceDetail.css` separately style rendered markdown/readme content.
- `tokens.css` already contains one global reduced-motion rule. Eleven other files repeat reduced-motion blocks, some fully subsumed and some carrying custom visual state.
- `motion.css` repeats selectors and selector groups across enter/exit and reduced-motion sections and shares selectors with feature CSS and `pluginExtensions.css`.
- `app-themes.css` repeats scoped selectors for `.app-theme-arc-modern` and `.app-theme-arc-sonoma`, including both `.app-theme-*` and `.app-shell.app-theme-*` scopes.
- `RemoteApp.css` defines the standalone remote palette and local scales, then uses 43 literal spacing values and one literal radius. `src/remote/main.tsx` loads `tokens.css`, `motion.css`, `RemoteApp.css`, then `pluginExtensions.css`.
- `scripts/check-ui.mjs` enforces per-file token/literal ratchets in `scripts/ui-baseline.json`. `--update` refuses increases and prunes removed files, but new filenames start at zero, so split/moved files need deliberate baseline re-keying without raising totals.
- `DESIGN_SYSTEM.md` documents the token contract, migration rules, intentional hex exceptions, and the settings/plugin CSS contracts.

## Decisions

- D1: Use owner-focused plain CSS. Feature styles live with the component or owner folder that renders them. App-wide global styles stay in `src/styles/`. Shared settings contract styles stay in `src/components/settings/common/settings.css`.
- D2: Preserve cascade by source order. Keep aggregate entry files (`styles.css`, `AgentsWorkspace.css`, `RemoteApp.css`, `app-themes.css`) as ordered manifests when splitting, or update entry imports in the exact original order. Move responsive and container-query rules with their owning selectors.
- D3: Share only the same design concept. Consolidate shared markdown rules, common focus-ring declarations, and reduced-motion behavior. Do not extract coincidental flex/gap/color pairs into generic utilities.
- D4: Keep public contracts stable. Plugin-facing selectors, legacy variable fallbacks, and the `settings.css` row contract remain reachable with the same specificity and effective order. `src/lib/plugin/controls.tsx` keeps importing the same contract path.
- D5: Migrate legacy variables only in app-owned chrome where `themeCss()` defines an exact equivalent (`--bg` to `--app-canvas`, `--panel` to `--app-surface`, `--line` to `--app-border`, `--text` to `--app-text`, `--muted` to `--app-muted`, `--subtle`/`--secondary-text`/`--fg-muted` to `--app-secondary`, `--selected` to `--app-selected`, `--hover` to `--app-hover`, `--accent` to `--app-accent`, `--accent-strong` to `--app-accent-strong`, `--accent-text` to `--app-accent-text`, `--bg-raised` to `--app-raised`, `--warning` to `--app-warning`, `--error` to `--app-error`). Leave plugin/editor fallback chains and ambiguous cases unchanged.
- D6: Keep one global reduced-motion baseline in `tokens.css`. Remove per-component blocks only when their declarations are fully covered by that baseline or shared `motion.css`; keep custom reduced-motion states such as settings highlight, spinner opacity, and flash suppression. Preserve `prefers-reduced-motion` support in standalone remote and UI primitives.
- D7: Split `app-themes.css` and `motion.css` by existing section ownership without changing rule order or selector specificity. Deduplicate only exact or safely mergeable repeated declarations; do not rewrite theme selectors.
- D8: Re-key baseline entries when files move or split. Lower totals where cleanups remove existing violations. Never add suppressions or raise a ratchet limit. Update docs and add an ADR for CSS ownership/cascade boundaries.

## Phases

### Phase 1: Baseline and shared contract

- Record current UI ratchet counts and inspect existing `DESIGN_SYSTEM.md` and `src/lib/AGENTS.md` rules.
- Add an ADR for owner CSS, aggregate entry order, and frozen plugin/settings contracts; update `docs/decisions/README.md`.
- Identify exact legacy-variable mappings from `themeCss()` and list selectors intentionally left on legacy/plugin paths.

### Phase 2: Tokens, focus, and motion cleanup

- Replace exact legacy variable references in app-owned CSS (`styles.css` and app/feature CSS outside plugin contracts) with canonical `--app-*` variables. Keep intentional file-type/brand hex values and plugin fallback chains.
- Deduplicate exact focus-ring rules in `ui.css`/primitive CSS and remove only redundant global focus declarations in `styles.css` where coverage and specificity are unchanged.
- Audit the 12 reduced-motion blocks. Remove blocks fully covered by `tokens.css`/`motion.css`; keep custom visual states and standalone entry coverage. Deduplicate repeated selector groups in `motion.css` without reordering animations or specificity.

### Phase 3: Split app chrome styles

- Split `src/styles/styles.css` into owner-focused modules under `src/styles/app/` (for example base/shared shell, explorer/tree, tabs/editor, menu/palette, toolbar/terminal, welcome, and file-icon exceptions).
- Preserve the original cascade with an ordered `styles.css` manifest or exact entry imports used by `src/main.tsx` and `src/ui/gallery/UiGallery.tsx`.
- Keep intentional file-type colors together so their baseline can be re-keyed in one place.

### Phase 4: Split settings and Agents styles

- Keep shared settings shell, navigation, search, card, row, toggle, and range rules in `settings/common/settings.css` as the plugin controls contract.
- Move Remote settings rules and their responsive rules to an owner stylesheet beside `settings/remote/RemoteSettings.tsx`; move Agents settings rules and their responsive rules beside `settings/ai/AgentsSettings.tsx`. Preserve effective selector order after `settings.css`.
- Split `AgentsWorkspace.css` by owner: workspace/pane layout, sidebar, conversation/transcript/markdown/cards, composer/pickers/dictation, terminal pane, and workspace dialogs. Keep `AgentsWorkspace.css` as the ordered entry or import the partials in the exact original order from `AgentsWorkspace.tsx`.
- Remove exact duplicate declarations/selectors within these files and merge duplicate media/container blocks only when declaration order stays unchanged.

### Phase 5: Plugin, markdown, Remote, and primitives

- Extract shared rendered-markdown rules used by `PluginPanel.docs.css` and `MarketplaceDetail.css` into one shared stylesheet with grouped selectors and unchanged specificity; keep view-specific differences in their owner files.
- Deduplicate selectors and keyframe/transition lists in `PluginPanel.css`, `MarketplaceDetail.css`, `RemoteApp.css`, and UI primitive CSS without renaming classes or changing public control styles.
- Tokenize exact spacing/radius values in `RemoteApp.css` with its existing local tokens. Do not introduce new colors or change the remote palette.
- Split `app-themes.css` by Arc Modern and Arc Sonoma ownership while preserving rule order and selector spelling. Clean exact duplicates inside each theme section.

### Phase 6: Baseline and documentation

- Re-key `scripts/ui-baseline.json` for moved/split files; run `node scripts/check-ui.mjs --update` only after manual re-keying and confirm all ratchet totals stay equal or decrease.
- Update `DESIGN_SYSTEM.md` migration/deferred notes for the organized files and shared markdown/contract locations. Update references in nested `AGENTS.md` files if any paths changed.
- Update the ADR if the final file layout differs from the planned ownership boundaries.

### Phase 7: Verification

- Run `npm run verify:fast` while editing and fix type/lint/UI ratchet failures.
- Run `npm run verify` at the end.
- Run `node scripts/check-docs.mjs` and `npm run check:unused`.
- Search for stale import paths and missing CSS selectors; confirm plugin contract classes and legacy variable fallbacks still exist.
- Confirm `git diff --check` is clean and review the full diff for any accidental selector/value changes.

## Verification

- `npm run verify` passes.
- `node scripts/check-docs.mjs` passes.
- `npm run check:unused` reports no new unresolved imports/exports.
- `npm run check:ui` passes with equal or lower totals and no raised per-file baseline entries.
- Existing tests pass unchanged, including plugin controls, agents UI, settings, remote, and UI primitive tests.
- No rendered markup or public CSS selector contract changes.
- Visual UI check only if separately approved.

## Outcome

Implemented all phases.

- Added ADR `docs/decisions/0016-css-ownership-and-cascade.md` and listed it in `docs/decisions/README.md`.
- Migrated app-owned chrome in `src/styles/styles.css` to canonical `--app-*` tokens using the exact `themeCss()` mapping; kept plugin/editor fallback chains, intentional file-type/brand/shadow hex values, and `tokens.css` legacy defaults.
- Consolidated exact focus rules (`ui.css` now covers `.ui-view-switch`), removed five reduced-motion blocks fully covered by the `tokens.css` baseline (kept the baseline, `motion.css`, four standalone UI primitive blocks, and the custom settings highlight block), and deduplicated repeated selector/transition groups in `motion.css`.
- Split `src/styles/styles.css` into an ordered manifest importing 13 owner partials under `src/styles/app/`; file-type hex colors are together in `src/styles/app/file-icons.css`.
- Split settings CSS into `settings/common/settings.css` (shared plugin contract) plus `settings/remote/RemoteSettings.css` and `settings/ai/AgentsSettings.css`, loaded after the shared contract beside their panels.
- Split `AgentsWorkspace.css` into an ordered manifest of workspace, sidebar, conversation, composer, terminal, and dialog partials; distributed container queries with their owners and removed duplicate selectors/declarations.
- Extracted shared plugin-docs/marketplace-readme markdown rules to `src/components/common/RenderedMarkdown.css`, tokenized exact `RemoteApp.css` spacing values with its local scale (4/8/16px tokens; 12px expressed as `calc(var(--space-sm) + var(--space-xs))` to avoid introducing the ratcheted `--space-md` alias), and split `app-themes.css` into `app-themes/modern.css` and `sonoma.css` with the global focus suppression kept last.
- Re-keyed `scripts/ui-baseline.json` without raising per-file limits: hex stays 20 total (18 intentional app hex values re-keyed across `app/feedback.css`, `app/file-icons.css`, `app/menus.css`, `app/toolbar.css`), `literalSpacing` lowers 43 -> 23, `literalRadius` lowers 1 -> 0, `spaceMdAlias` stays 0.
- Updated `DESIGN_SYSTEM.md` and `src/lib/AGENTS.md` for the new ownership paths and contracts.

Verification: `npm run verify` passed (typecheck, oxlint, 681 unit tests, UI ratchet, docs drift, desktop and remote builds, bundle check, cargo fmt/clippy/test). `node scripts/check-docs.mjs` passed. `npm run check:unused` reports the pre-existing unused exports/types set and no new unresolved imports. `git diff --check` clean. Visual UI check skipped by request.

Deviation: RemoteApp 12px values use `calc(var(--space-sm) + var(--space-xs))` instead of `var(--space-md)` because the remote file's local `--space-md` alias is ratcheted to zero and cannot be raised. No rendered output change. Arc Mobile parity follow-up: sync the shared `src/components/agents/AgentsWorkspace/` CSS split, `src/ui/` focus/reduced-motion CSS, and `src/remote/RemoteApp/RemoteApp.css` spacing tokens in arc-mobile when updating its copies (not edited here).
