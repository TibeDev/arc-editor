---
status: done
updated: 2026-12-26
---

# Tailwind CSS v4 migration

## Goal

Replace Arc's component and feature CSS with Tailwind CSS v4 utilities. One visual system, consistent spacing/type/color/motion across panels, and an easier target for agents writing new UI.

- No visual redesign, no UX, animation, or behavior change.
- Runtime themes, custom themes, plugin CSS contract, and existing selectors keep working.
- Design tokens stay the source of truth.
- `check:ui` blocks off-token Tailwind values so agents cannot drift.

## Scope and non-goals

In scope:

- Tailwind v4 setup with `@theme inline` mapping existing CSS variables (colors, spacing, type, radius, shadows, motion, z-index).
- Migrate all component and feature CSS to utilities, in incremental verified steps:
  `src/ui` primitives first, then app chrome and feature areas.
- Extend `scripts/check-ui.mjs` to reject raw hex, raw px, and arbitrary values in Tailwind classes.
- Rewrite `DESIGN_SYSTEM.md`, `.claude/skills/arc-ui/SKILL.md`, and the UI invariant in `AGENTS.md` for Tailwind rules.
- Add an ADR for the styling architecture.

Non-goals:

- No visual redesign or new components.
- No change to plugin-facing class names, plugin API, `PLUGIN_API.md`, or plugin runtime.
- No change to `--app-*` token names or `themeCss()` output.
- No change to backend, RPC, or behavior.
- No new CSS-in-JS library, no `clsx`-style dependency unless proven necessary.
- No migration of Monaco, terminal, or third-party internal styles.
- No new primitives without two real usages.

## Findings

Verified in the repo on 2026-12-26:

- 68 CSS files, 15,067 lines: `src/styles` 4,128, `src/ui` 963, `src/components` 9,157, `src/remote` 603, `src/app` 193.
- 122 TSX files, 27,570 lines, 1,262 `className` attributes, 45 inline `style={{}}` uses.
- Tailwind is not installed. Stack: Vite 6, React 19, TypeScript strict, Vitest, Playwright.
- Tokens live in `src/styles/tokens.css`; runtime colors come from `themeCss()` in `src/lib/settings.ts`, applied as CSS variables on `.app-shell`. Custom app themes use `--app-*` only.
- App themes: `src/styles/app-themes/modern.css` and `sonoma.css` via `src/styles/app-themes.css`. Global focus suppression stays last in that manifest.
- `scripts/check-ui.mjs` already enforces token use in CSS: raw hex, raw font sizes, literal spacing/radius/z-index/duration, forbidden prefixes, inline style literals, icon sizes, raw buttons/inputs. It ratchets counts in `scripts/ui-baseline.json`; counts can only decrease.
- Public plugin CSS API: `.action-button`, `.icon-button`, `.arc-plugin-*`, `.arc-dialog*`, `.arc-select*`, `.ui-menu*`, settings row classes (`docs/decisions/0016-css-ownership-and-cascade.md`).
- JS and e2e queries depend on semantic class names: `.app-shell`, `.ui-menu-item`, `.ui-field`, `.action-button`, `.agents-question-option`, `.agents-transcript`, `.agents-thread-button`, `.ui-gallery-section`, `.theme-choice.active`. Removing classes would break tests and behavior.
- `src/remote/main.tsx` imports `fonts.css`, `tokens.css`, `motion.css`, `RemoteApp.css`, `pluginExtensions.css` in its own Vite build (`vite.remote.config.ts`).
- Desktop `src/main.tsx` owns the desktop style imports.
- Visual parity gates exist: `npm run screenshots` writes preview surfaces to `test-results/screens/`; `npm run test:visual` compares against `docs/design/screens/` (44 references).
- `npm run verify` runs tsc, oxlint, vitest, check-ui, check-docs, Vite desktop and remote builds, bundle check, cargo fmt/clippy/test.
- Working tree at planning time has uncommitted edits (see Risks). The implementation branch must start from a clean tree.
- Arc Mobile copies `src/components/agents/`, `src/lib/agents/`, `src/remote/`, and `src/ui/`. Shared CSS changes need a mobile parity question in `AGENTS.md`.

## Decisions

- Tailwind v4, CSS-first config, via `tailwindcss` and `@tailwindcss/vite` devDependencies. The Vite plugin is added to both `vite.config.ts` and `vite.remote.config.ts`.
- Existing CSS variables stay the source of truth. `src/styles/tailwind.css` maps tokens with `@theme inline` so generated utilities read the runtime variable (`var(--app-surface)`), not a copied value. Theme switching and custom themes keep working at runtime.
- Suggested token namespaces, verified by a gallery smoke test during implementation:
  - `--color-app-*` -> `bg-app-surface`, `text-app-muted`, `border-app-border`, etc.
  - `--spacing-xs|sm|lg|xl|2xl|3xl` -> padding/margin/gap utilities.
  - `--text-xs..4xl` -> font-size utilities; leading tokens as line-height utilities.
  - `--radius-*`, `--shadow-*`, `--ease-*`, `--duration-*`, `--animate-*` -> matching utilities.
  - z-index: custom `@utility` or theme entries for `z-content`, `z-popover`, `z-overlay`, `z-plugin-overlay`, `z-toast`, `z-select`, `z-dialog`.
  Exact generated names must be checked against Tailwind v4 docs at implementation time and locked by the `/?ui` gallery.
- Preflight stays off. Import Tailwind theme and utilities layers only (`tailwindcss/theme.css`, `tailwindcss/utilities.css`); Arc's existing reset in `src/styles/app/base.css` stays. This avoids margin, border, input, and button resets changing the UI.
- Cascade rule: declare `@layer theme, base, components, utilities;` before Tailwind imports. Tailwind utilities live in `@layer utilities`; existing unlayered CSS wins over them. Migrate one owner completely and delete its old CSS rules in the same commit. Do not layer existing CSS (it would change specificity). Keep unlayered CSS only for intentional global overrides and non-Tailwind surfaces.
- State styling uses built-in variants on real attributes where possible (`hover:`, `focus-visible:`, `disabled:`, `aria-expanded:`, `data-[state=open]:`, `data-motion-state=...`, `group-data-*`). Add a `@custom-variant` only when a repeated app state has no usable built-in variant. Do not create `dark:`/theme variants: themes override `--app-*` variables, so utilities follow automatically.
- Repeated multi-property recipes that utilities cannot express cleanly, or that must stay shared with plugin CSS, get a named `@utility` (for example glass surface, scroll fade, custom truncation). `@utility` is for reusable appearance recipes, not for hiding arbitrary values or replacing primitive variants. Public/semantic classes (`.action-button`, `.ui-menu*`, etc.) remain plain selectors or stay on elements beside utilities.
- Explicit `@source` entries only where Tailwind's automatic scanning misses files that emit classes (for example generated DOM or a shared package). Verify both desktop and remote builds; do not add broad sources speculatively.
- Composition rule: primitives own their look through Tailwind recipes and variants. Feature components pass `variant`/`size` props and layout utilities on the parent (`flex`, `grid`, `gap-*`, width/position). `className` on primitives is for instance layout placement, not restyling the primitive; if a surface needs a new look, add a primitive variant or fix the primitive.
- Tailwind classes stay static full strings (plain arrays/joins or static maps). No dynamic fragments Tailwind cannot detect. `clsx`/`tailwind-merge` stay out unless real conflicting-class overrides prove necessary.
- Agent consistency contract: before writing UI, read `DESIGN_SYSTEM.md` and the nearest migrated surface in `/?ui`; compose `src/ui` primitives first; add no component CSS file; use named token utilities only; put layout on the parent; never leave two styling systems for the same owner. Off-system values fail `check:ui`, and every agent UI change gets a screenshot/diff check against `docs/design/screens/` before it lands.
- Small CSS layer stays: `tokens.css`, `fonts.css`, `tokens.css` reset bits, `app-themes.css` and `app-themes/*`, `motion.css` keyframes and shared recipe classes, `pluginExtensions.css`, `layout-overrides.css` if still needed, scrollbar/selection rules, Monaco and terminal chrome that cannot use utilities.
- Semantic and plugin-facing class names stay on elements next to utility classes. `className` props on primitives keep working.
- Motion: keyframes and shared recipes (`ui-motion-*`, `ui-spin`, `ui-skeleton`, reduced-motion) stay in `motion.css`; components compose those classes with Tailwind utilities. Tailwind `@theme inline` may expose duration/easing/animate tokens, but no duplicate keyframes.
- Guardrail: `check:ui` scans TSX class strings and fails on hex literals, raw px values > 2px, and arbitrary `[...]` values that bypass tokens. 1px/2px optical exceptions follow the existing spacing rule. Allowed arbitrary utilities are a small explicit list, e.g. grid tracks or calculated layout when no token exists.
- Conditional classes use plain arrays/joins like `Button.tsx` today or static maps of full class strings. No dynamic string concatenation that Tailwind cannot detect.
- Migration order: primitives, then app chrome, then features. All areas are eventually migrated. One commit per area, each independently verifiable and revertible.
- Migration ships with an ADR (`docs/decisions/0017-tailwind-utilities.md`) amending 0016 for utility ownership; plugin CSS contract and cascade boundaries stay.

Alternatives rejected:

- New code only: leaves two systems and keeps the inconsistency.
- Fixed values in Tailwind config: breaks runtime and custom themes.
- Preflight on: risks global visual shift across 68 files.
- Tailwind v3 JS config: older model; v4 CSS-first maps cleanly to variable themes.

## Phases

### Phase 0: Preconditions and baseline

- Stop and ask the user how to handle uncommitted working-tree changes before creating a branch. Never stash, discard, or silently include them.
- After the tree is clean, branch from the latest fetched `dev-branch` (single task, current repository; no worktree).
- Run `npm run verify:fast` and `npm run screenshots` to capture the pre-migration baseline. Record current CSS line counts per area.
- Done when baseline checks pass and counts are recorded in this plan's issue or notes.

### Phase 1: Tailwind foundation

- Install `tailwindcss` and `@tailwindcss/vite`.
- Add the Vite plugin to `vite.config.ts` and `vite.remote.config.ts`.
- Create `src/styles/tailwind.css` with the layer order, Tailwind theme/utilities imports (no preflight), `@theme inline` token mapping, and z-index utilities. Add `@utility` recipes only when a real shared recipe appears.
- Import it after `tokens.css` in `src/main.tsx` and `src/remote/main.tsx` (before manifest CSS so unlayered CSS still wins during migration).
- Add a small smoke section to the `/?ui` gallery proving token utilities compile and follow theme changes, including one data/aria state variant, hover/focus variant, and one `@utility` recipe; verify remote build.
- Done when both builds succeed, smoke classes resolve to token variables, and no existing pixel changes in diagnostics.

### Phase 2: Guardrails and docs

- Extend `scripts/check-ui.mjs` with Tailwind class scanning: raw hex, raw px, arbitrary `[...]` value literals, banned stock palette classes (`bg-white`, `text-black`, stock Tailwind color scales where `--app-*` exists), and stock numeric spacing utilities (`p-4`, `gap-2`, etc.) where named tokens exist; allow zero/structural classes and an explicit exception list with reasons. Allow state variants (`hover:`, `focus-visible:`, `disabled:`, `aria-*:`, `data-*:`, `group-*:`) and flag dynamic class fragments that Tailwind cannot detect. Update `scripts/ui-baseline.json` deliberately (new counters start at zero; existing counters keep ratcheting down; do not allow increases in old counters).
- Update `DESIGN_SYSTEM.md`: Tailwind token mapping table, allowed utility classes by category, state-variant patterns, `@utility` rules, exceptions, motion composition, semantic class rule, and a short "when to use primitive vs utility vs `@utility` vs plain CSS" decision table.
- Rewrite `.claude/skills/arc-ui/SKILL.md` with the agent consistency workflow: read system and gallery first, compose primitives, layout on parent, no new component CSS, no restyling primitives with `className`, screenshot check every UI change.
- Update `AGENTS.md` UI invariant.
- Add `docs/decisions/0017-tailwind-utilities.md`.
- Done when `npm run check:ui` fails fixtures with `bg-[#ff0000]`, `p-[13px]`, `bg-white`, `p-4` and a dynamic fragment, and passes token classes with state variants.

### Phase 3: Shared primitives (`src/ui`)

- Migrate Button, IconButton, Input, Field, Select, Dialog, Badge, EmptyState, Card, ViewSwitch, Skeleton, Spinner and `ui.css` to Tailwind utilities while keeping all plugin-facing and semantic class names, props, states, ARIA, focus behavior, and motion recipe classes.
- Primitives own their appearance through variants; caller `className` only places or sizes them. Extract a primitive variant instead of letting a feature override colors, padding, or radius.
- Delete each primitive's CSS file once its styles move; keep shared keyframes in `motion.css`.
- Verify `/?ui` gallery visually and with keyboard/focus checks.
- Done when `src/ui/**/*.css` is deleted except what belongs in the shared layer, visual tests pass, and no test selector breaks.

### Phase 4: App chrome

- Migrate shell, title bar, toolbar, editor tabs, file explorer, welcome, menus, feedback/toasts, terminal chrome, screen and layout styles (`src/styles/app/*.css`, `src/app/**`), deleting each partial from `src/styles/styles.css` as it moves.
- Keep `base.css` reset, `file-icons.css` intentional colors, `pluginExtensions.css`, and global overrides.
- Done when desktop chrome surfaces match baseline screenshots and remaining app CSS is only base plus non-utility rules.

### Phase 5: Feature areas

Migrate one area per commit, visual-check each, delete its CSS when done:

1. Settings and shared settings contract (`src/components/settings/common/settings.css` plus panel styles); check plugin `controls.tsx` import path compatibility.
2. GitHub and Issues panels.
3. Plugins panel, Marketplace detail, Build wizard.
4. Theme Maker and Theme Color Picker; keep generated theme CSS format untouched.
5. Agents Workspace (sidebar, conversation, composer, workspace, terminal, dialogs) - largest area, do last among desktop features.
6. Remote app (`src/remote/RemoteApp/RemoteApp.css`, `src/remote/main.tsx`); verify remote build and browser-only bundle.

- Done when every migrated CSS file is deleted, `check:unused` finds no orphan CSS, plugin class hooks still exist on elements, and all feature screenshots match.

### Phase 6: Cleanup, docs, measurement

- Remove empty CSS files and orphan imports; prune obsolete entries in `src/styles/styles.css`.
- Run `npm run verify` and `npm run test:visual`.
- Measure final CSS and TSX line counts; add the real before/after table to the plan Outcome and docs if useful.
- Update `PLUGIN_API.md` only if plugin-visible behavior changed (it should not).
- Ask the Arc Mobile parity question for shared `src/ui`, `src/components/agents`, `src/remote`, `src/lib` files.
- Done when verify passes, visual tests pass, docs match code, and plan Outcome is filled.

## Risks and mitigations

- Dirty working tree at planning time (`README.md`, `AppShell.tsx`, `ProfileBar.css`, `useKeyboard.ts`, `editor.css`, `motion.css`, `Button.css`, `IconButton.css`). Stop and ask before branching.
- Cascade flip: unlayered old CSS beats layered utilities. Mitigation: delete each owner's CSS rules in the same commit; keep global overrides intentional and listed.
- Preflight side effects. Mitigation: exclude preflight; keep existing reset.
- Tailwind content detection in two Vite builds. Mitigation: explicit `@source` only if remote classes are missed; smoke test remote build.
- Dynamic class names not generated. Mitigation: static full class maps only; check-ui can flag template-built class fragments.
- `@theme inline` vs copied values: wrong mapping freezes colors and breaks themes. Mitigation: gallery smoke test switching theme and checking computed styles.
- Visual drift in 44 reference screens. Mitigation: area-sized commits, `npm run screenshots` and `npm run test:visual` after each area, manual check of focus rings, hover, animations, dialogs, menus, scrollbars.
- Existing e2e/JS class selectors break. Mitigation: keep semantic class names; run unit tests and audit scripts.
- Motion regression. Mitigation: keep keyframes and recipes in `motion.css`; preserve `data-motion-state`, reduced-motion handling, and timing tokens; check all animated surfaces.
- Ratchet baseline could hide regressions. Mitigation: new Tailwind checks start at zero and fail on any count; old counters cannot increase; update script only after review.
- Arc Mobile copies shared UI/Agents/Remote files and CSS. Mitigation: ask parity question before finishing.
- New devDependencies (`tailwindcss`, `@tailwindcss/vite`). Keep exact version pins in lockfile; no runtime dependency added.

## Verification

- After Phase 1: `npm run verify:fast`, `npm run build:remote`; gallery smoke check.
- Each migration commit: `npm run check:ui`, `npm run test`, area screenshots where preview surfaces exist; `npm run test:visual` before deleting old CSS for an area.
- Final: `npm run verify`, `npm run test:visual`, manual keyboard/focus check in `/?ui`, theme switch check (default, Modern, Sonoma, one custom theme), motion spot-check for dialogs, menus, toasts, transitions.
- No visual diff against `docs/design/screens/` except intentional approved changes (expected: none).
- Report final CSS lines before/after.

## Outcome

Implemented on `feature/tailwind-css-migration` (commits `d2d893a` foundation/guardrails/docs, `3f305da` primitives/app chrome, plus the feature-consolidation commit).

### Before / after

| Area | Before (`28711cd`) | After | Net |
| --- | --- | --- | --- |
| CSS files | 68 | 18 | -50 |
| CSS lines | 15,067 | 3,718 | -11,349 (-75.3%) |
| TSX files | 122 | 122 | 0 |
| TSX lines | 27,570 | 28,845 | +1,275 (+4.6%) |
| Total lines | 42,637 | 32,563 | -10,074 (-23.6%) |

### Landed

- Tailwind CSS v4 (`tailwindcss`, `@tailwindcss/vite`) in both Vite configs, `src/styles/tailwind.css` with layer order, no preflight, `@theme inline` token mapping, inclusive custom max-width/container variants, `--spacing: 4px`, shared `@utility` recipes, and `font-glyph` / `ligatures-none`.
- `scripts/check-ui.mjs`: Tailwind class scanning for raw hex/px, arbitrary values, stock palette/spacing, dynamic fragments; token-derived arbitrary allowed; explicit justified exception map; unapproved CSS file guard and raw-selector guard for `tailwind.css`.
- Updated `DESIGN_SYSTEM.md`, `.claude/skills/arc-ui/SKILL.md`, `AGENTS.md`, nested AGENTS files, `docs/decisions/0017-tailwind-utilities.md`, amended 0016/design references.
- Migrated `src/ui` primitives, app chrome, settings, GitHub/Issues, Plugins/Marketplace/Build, Browser/Debug/ThemeMaker/ThemeColorPicker, Agents Workspace, and Remote app to Tailwind utilities; deleted all migrated feature CSS. Remaining CSS: shared tokens/fonts/themes/motion/plugin extensions/base/editor/file-icons/layout-overrides, plugin raw-DOM `settings-contract.css`, remote `remote-base.css`, and surface exceptions `ThemeMaker.css`, `ThemeColorPicker.css`, `dev/preview.css`.
- Fixed migration parity issues: editor pane full-width flex sizing, agents sidebar resizer styles, open-in menu width via popover hook, settings toggle knob double-translate (contract uses `translate`, Tailwind utility uses same property), plugin card description font size/weight, theme choice button size/weight, breakpoint semantics, rem spacing mismatch.

### Verification at handoff

- `npm run verify` passed: tsc, oxlint, 758 unit tests, check-ui, docs drift, desktop build, remote build, bundle check, cargo clippy, 341 Rust tests.
- Targeted visual regression for `settings-{classic,modern,light}-narrow` passed.
- Baseline comparison in an old worktree at `28711cd`: 22 tests already failed there (stale reference screens plus 2 audit-behavior failures). Current screenshots now match old baseline within subpixel/antialias tolerance on most surfaces; residual diffs: plugins ~0.2-0.6%, agents wide ~0.4-0.5%, settings narrow ~0.4% (mostly text/antialias; computed agents-wide boxes match).
- Working tree uncommitted on `feature/tailwind-css-migration`.
- Arc Mobile parity question still open for shared `src/ui`, `src/components/agents`, `src/remote`, `src/lib`.
