---
status: done
updated: 2026-12-04
---

> Archived 2026-12-04 after checking the code. The code is the source of truth; this plan is history.

# Unified UI and design system plan

## Goal

Make Arc feel like one product. Give every surface one token contract, one small set of reusable controls, and one reference that both people and agents read before writing UI.

The result must be enforced, not aspirational: a feature surface that adds a second button style or a hardcoded color should fail a check, not rely on review memory.

## Scope

### In scope

- One semantic token layer for color, type, spacing, radius, elevation, motion, and z-index.
- A small primitive library in `src/ui/`: Button, IconButton, Input, Field, Select, Dialog, Badge, EmptyState, Card, and a CSS-only menu pattern.
- Migration of the desktop surfaces that carry the duplication: Settings, GitHub, Plugins, Build wizard, Agents, and the App shell.
- Shared primitives imported by the remote SPA where they are Tauri-free.
- `DESIGN_SYSTEM.md` as the canonical reference, linked from `AGENTS.md`.
- A zero-dependency ratchet script that stops new raw controls and new color literals.
- Removal of parallel token vocabularies (`--settings-*`, local `--theme-*`, `--bw-*`, `--macos-*`, `--theme-raised-opaque`).

### Explicitly out of scope

- A visual redesign, new brand colors, or a new font. The goal is coherence, not a new look.
- Replacing `App.tsx` as a monolith. UI extraction only; state and layout stay where they are.
- Storybook, a component documentation site, or a runtime gallery in v1.
- Full deduplication of the desktop and remote Agents feature UI. The remote copy has real behavioral differences and is already tracked as a separate audit item. This plan only shares the presentational primitives.
- Changing the plugin API. Plugin-facing class names stay compatible.
- Rewriting the terminal or CodeMirror chrome that is not part of the shared control set.

## Current findings

| Finding | Evidence |
| --- | --- |
| Button implementations fork per surface | 14 separate button class families, including `.action-button`, `.bw-btn(-primary/-secondary/-ghost)`, `.github-commit-button`, `.github-text-button`, `.plugin-filter-button`, `.plugin-toggle-button`, `.remote-text-button`, `.settings-action`, `.settings-reset`, `.tool-button`, `.titlebar-button` |
| Raw controls are the norm | 201 `<button>` and 44 `<input>` elements across `App.tsx`, components, and agent components |
| Color literals instead of tokens | 573 hex literals in CSS; `SettingsPanel.css` 83, `AgentsWorkspace.css` 182, `styles.css` 195 |
| Three parallel token vocabularies | `themeCss()` emits legacy, `--settings-*`, and `--app-*` for the same theme colors; `SettingsPanel.css:469` redefines `--theme-*`; `BuildWizard.css:31` defines `--bw-*`; `Select.tsx:73` probes `--theme-*`, `--settings-*`, `--macos-*`, then legacy |
| Components ignore app-theme tokens | `PluginPanel.css` and `BuildWizard.css` contain no `--app-*` references. `SettingsPanel.css` uses 16. `AgentsWorkspace.css` uses 180. Changing the app theme gives uneven results |
| Dialog behavior is duplicated | `showArcDialog` builds its own overlay with inline `zIndex = 500`; Settings and agent dialogs use separate `role="dialog"` markup; the command palette and theme maker have their own backdrops |
| Empty states are reimplemented | `.plugin-empty`, `.theme-list-empty`, `.settings-nav-empty`, `.github-empty-changes`, `.web-preview-empty`, `.remote-link-empty` |
| Typography and spacing drift | 77 hardcoded `font-size` values in component CSS; arbitrary paddings such as 7, 9, 10, 11, 17, 22, 34 sit next to a 4/6/8/12 scale |
| Select is already shared | `src/components/Select.tsx` is a good primitive but has 11 color literals and a large positioning prober |
| The design reference does not exist | `AGENTS.md` documents architecture but not tokens, controls, or UI rules |

## Requirements and acceptance criteria

1. **One token contract.** Feature CSS reads colors, type, spacing, radius, elevation, motion, and z-index from `--app-*` and global scale tokens only. No new `--settings-*`, `--bw-*`, `--macos-*`, or local `--theme-*` definitions.
2. **One control set.** Buttons, icon buttons, inputs, fields, selects, dialogs, badges, empty states, and cards come from `src/ui/`. A feature file that needs one of these uses the primitive.
3. **One dialog behavior.** Escape closes, backdrop click closes when allowed, focus moves into the dialog and returns to the trigger, and the overlay uses the shared backdrop and `--z-dialog`.
4. **No plugin breakage.** `.action-button`, `.icon-button`, `.arc-plugin-*`, `.arc-dialog*`, and `.arc-select*` keep working. New primitives render those stable classes or provide aliases.
5. **One reference.** `DESIGN_SYSTEM.md` lists every token, primitive, prop, variant, state, and usage example. `AGENTS.md` tells agents to search `src/ui` and read the doc before creating UI.
6. **Measurable ratchet.**
   - Raw `<button>` count outside `src/ui` and the structural allowlist does not increase.
   - Hex literals in `src/components/**` go from 327 (current) to at most 20, each listed as a justified exception.
   - Total CSS hex literals fall from 573 to at most 120, with remaining values confined to `tokens.css`, `app-themes.css` presentation code, and documented icon/brand exceptions.
   - `--settings-*`, `--macos-*`, `--bw-*`, and local `--theme-*` occurrences reach zero.
   - Hardcoded `font-size` in feature CSS reaches zero; all use `--font-*`.
7. **Build and tests stay green.** `npm run build`, `npm test`, and the ratchet script pass. Both desktop and remote bundles build.
8. **Keyboard and state coverage.** Every migrated control has hover, active, focus-visible, disabled, and where relevant loading/selected states. Focus is never hidden by the shared styles.
9. **Theme coverage.** Each migrated surface is checked with the default theme, Arc Modern, a light theme if present, glass on/off, and a narrow width.
10. **No behavior change.** Migration preserves handlers, validation, permissions, and copy unless a fix is called out explicitly.
11. **Visible proof.** A dev-only UI gallery renders every primitive in every variant and state, follows the active theme, and is documented in `DESIGN_SYSTEM.md`. The implementation report shows a passing build, the ratchet output, the gallery path, and a screenshot or explicit manual verification note. This lets a later agent see the real components instead of guessing from CSS.

## Proposed architecture

```
ThemeDefinition (runtime)
        │  themeCss()
        ▼
--app-* semantic tokens + legacy compatibility aliases
        │
        ├── tokens.css: defaults, type/space/radius/motion/z-index scales
        ▼
src/ui primitives (Button, Input, Dialog, ...)
        │
        ▼
feature CSS: layout only, token references only
```

### Token decisions

- **Canonical prefix: `--app-*`.** Agents already use it most heavily (180 references), so this minimizes migration. `--settings-*` and legacy names become aliases during the transition and are deleted at the end.
- **Keep legacy CSS variable output** from `themeCss()` for the editor and plugin CSS until a separate migration proves it is safe. Deprecate only the app-level duplicates.
- **Add the missing semantics** instead of deriving them ad hoc in features:
  - `--app-success`, with `ThemeColors.success?` falling back to `colors.string`
  - `--app-focus-ring`
  - `--app-overlay`
  - `--app-shadow-sm`, `--app-shadow-md`
  - `--control-height-sm: 26px`, `--control-height-md: 30px`, `--control-height-lg: 34px`
  - `--space-xl: 16px`, `--space-2xl: 24px`, `--space-3xl: 32px`
  - `--font-xl: 16px`, `--leading-tight: 1.2`, `--leading-normal: 1.5`
  - `--motion-fast: 120ms`, `--motion-base: 180ms`, `--ease-standard: cubic-bezier(0.2, 0.8, 0.2, 1)`
  - `--z-dialog: 500`
- **Keep the existing 4/6/8/12 spacing names** and add xl/2xl/3xl. Do not rename `--space-xs` through `--space-lg`; the churn is not worth it.
- **Radius stays `--radius-xs` through `--radius-xl`.** Arc Modern already overrides them. Features must stop writing `7px`, `8px`, `999px`, and `50%` unless the shape is intentionally a pill or circle. Add `--radius-pill: 999px` and `--radius-circle: 50%`.
- **Z-index:** features use scale tokens. No inline z-index. `showArcDialog` moves from inline 500 to `--z-dialog`.

### Source of truth

| Concern | Canonical location |
| --- | --- |
| Theme colors at runtime | `src/lib/settings.ts` `themeCss()` |
| Token defaults and scales | `src/styles/tokens.css` (new, imported before `styles.css`) |
| App-theme presentation overrides | `src/styles/app-themes.css` |
| Primitive markup and behavior | `src/ui/*` |
| Primitive styling | `src/ui/*.css` |
| Usage rules and catalog | `DESIGN_SYSTEM.md` |

`src/styles/controls.css` is folded into the primitive CSS and deleted.

### Primitive contract (v1)

All components are plain React, no context, no provider, no Tauri imports. That keeps them usable by both the desktop bundle and `src/remote`.

| Component | Replaces | API | Variants / states |
| --- | --- | --- | --- |
| `Button` | `.action-button`, `.bw-btn*`, `.github-commit-button`, `.github-text-button`, `.plugin-filter-button`, `.plugin-toggle-button`, `.remote-text-button`, `.settings-action`, `.settings-reset`, preview buttons | `variant`, `size`, `iconOnly`, `loading`, plus native button props | `primary`, `secondary`, `ghost`, `danger`; `sm`, `md`; hover, active, focus-visible, disabled, loading |
| `IconButton` | `.tool-button`, `.icon-button`, titlebar and agent icon buttons | `label` (required), `size`, `active`, plus native props | `ghost`, `secondary`; squircle; tooltip via `title` |
| `Input` | `.setting-field input`, `.github-field`, `.plugin-search`, `.bw-field`, `.arc-dialog-input`, remote inputs | native input props, `leading`, `trailing`, `invalid` | text, search, password; focus ring, invalid, disabled |
| `Field` | Settings/GitHub/Build label rows | `label`, `hint`, `error`, `htmlFor`, `children` | default, invalid |
| `Select` | existing `src/components/Select.tsx` | current API plus `size`, `invalid`, `menuMaxHeight` | disabled, open, focus-visible |
| `Dialog` | Settings shell, add-project, clone, model picker modal, agent pickers where they are true modals | `open`, `title`, `description`, `onClose`, `footer`, `size`, `initialFocusRef`, `closeOnBackdrop` | sm/md/lg; centered panel; full-height settings variant via `className` |
| `Badge` | `.github-change-status`, `.agents-status-dot` labels, plugin counts | `tone`, `dot`, `children` | neutral, accent, success, warning, danger |
| `EmptyState` | six empty classes listed above | `icon`, `title`, `description`, `action`, `compact` | default, compact, error |
| `Card` | `.settings-provider-card`, `.github-identity-card`, `.github-setup-card`, `.agents-card` | `header`, `actions`, `footer`, `children`, `className` | flat, raised, danger |
| `.ui-menu` (CSS only) | `.context-menu`, `.arc-select-menu`, agent popovers | N/A in v1 | item, separator, shortcut, selected, danger |

Deliberate omissions:

- No universal "one component with every prop" control. That becomes prop soup and is harder to use than the current duplication.
- No Menu/Popover component in v1. Positioning logic differs per caller and is riskier than styling. Standardize the CSS now; extract a component only when a third caller needs identical behavior.
- No Tooltip component. Native `title` and existing accessible labels are enough.
- No Tabs, Toolbar, or Spinner primitive until a second real caller appears. The action-button loading state covers the immediate need.

### Plugin compatibility

These are effectively public API and must not be renamed:

- `.action-button`, `.action-button--primary`, `.action-button--secondary`, `.action-button--compact`
- `.icon-button`
- `.arc-plugin-overlay`, `.arc-plugin-modal`, `.arc-plugin-toast`
- `.arc-dialog`, `.arc-dialog-title`, `.arc-dialog-message`, `.arc-dialog-actions`, `.arc-dialog-danger`, `.arc-dialog-input`
- `.arc-select`, `.arc-select-trigger`, `.arc-select-menu`

`Button` keeps `action-button` as its base class and `IconButton` keeps `icon-button`. New internal classes may be added, but the stable names stay. `PLUGIN_API.md` is updated only if behavior changes; no plugin API change is required by this plan.

### Migration recipe per surface

1. Inventory the surface's controls and CSS token usage.
2. Replace raw controls with primitives; keep handlers, labels, and validation unchanged.
3. Delete the replaced CSS instead of layering overrides.
4. Replace literals with tokens; round spacing to the nearest scale step only when the visual delta is under 2px, otherwise keep the value and add a token if it repeats.
5. Run the surface on the theme matrix and with keyboard only.
6. Lower the ratchet baseline for that surface in the same commit.

## Implementation phases

### Phase 0: Baseline and guardrails (0.5 day)

- Create `plans/` is already done; this plan lives here.
- Add `scripts/check-ui.mjs` and `scripts/ui-baseline.json`.
  - Counts raw `<button`, raw `<input`, hex literals in component CSS, and forbidden token prefixes per file.
  - Fails when a count rises. `--update` rewrites the baseline downward only; refuse increases.
  - Structural allowlist for widgets that are intentionally not primitives: file-tree rows, editor tabs, split dividers, resize handles, terminal controls, theme color pickers, and plugin-host chrome.
- Add `"check:ui": "node scripts/check-ui.mjs"` to `package.json`.
- Do not wire it into `build` until Phase 2 lands; wire it in Phase 4.

### Phase 1: Token consolidation (1–2 days)

- Create `src/styles/tokens.css`; move the `:root` block out of `src/styles/styles.css` and add the token list above.
- Import `tokens.css` before `styles.css` in `src/main.tsx` and in the remote entry.
- Update `themeCss()` to emit canonical `--app-*` values plus legacy aliases in one place. Add `--app-success`, `--app-focus-ring`, `--app-overlay`, shadows.
- Add optional `success?: string` to `ThemeColors`; fall back to `string`. No built-in theme edits required.
- Add `useThemeTokens`-free Select: remove the `--settings-*`, `--macos-*`, `--theme-*` probing from `Select.tsx`. It reads `--app-*` only, with computed-style fallbacks.
- Convert `SettingsPanel.css:469` and `BuildWizard.css:31` local palettes to canonical tokens; delete their local definitions.
- Verify every built-in app theme still renders. Arc Modern overrides radius, font, and spacing tokens; primitives must honor them.

### Phase 2: Primitives (3–4 days)

Create in `src/ui/`:

- `Button.tsx`, `IconButton.tsx`, `Input.tsx`, `Field.tsx`, `Dialog.tsx`, `Badge.tsx`, `EmptyState.tsx`, `Card.tsx`, `index.ts`
- `ui.css` for shared focus ring, disabled state, and menu pattern; co-located CSS per component for the rest.
- Move `Select` to `src/ui/Select.tsx` and update its four importers (Settings, GitHub, Plugin, ThemeMaker and any agent caller; verify with `grep`).
- Refactor `src/lib/dialog.ts` so `showArcDialog` and `showArcPrompt` use the shared `.arc-dialog` CSS and `--z-dialog`; keep the imperative signature.
- Use native `<dialog>` with `showModal()` for `Dialog`. WebKitGTK 2.40+ and WebView2 support it. If the Linux runtime check fails, keep the same props and swap the internals to a portal overlay.
- Add one Vitest for `themeCss()` asserting the new canonical tokens and aliases. No DOM test framework is added.
- Add a dev-only UI gallery at `?ui` (Vite dev entry or a hidden app route). It must:
  - Render every primitive, every variant, and disabled/loading/invalid/selected/empty states.
  - Use the real app theme tokens, not a separate hardcoded palette.
  - Include a small copyable example for each primitive.
  - Be excluded from production navigation; a normal build must not expose it in the app shell.
  - Be captured as a screenshot in the implementation report when a browser or the Tauri window is available. Otherwise record the exact command and URL the user can open.

### Phase 3: Surface migration (4–6 days)

Order by duplication and risk. Do not batch two surfaces into one commit.

1. **Settings** — 15 buttons, 21 inputs, 83 literals, local token aliases. Replace action/reset buttons, all text inputs and ranges' field wrappers, the settings modal shell (shared backdrop and focus handling), and the provider cards. Keep the full-height layout as a documented dialog variant.
2. **GitHub** — 5 CSS files, 16 buttons, 6 inputs. Replace auth/setup/commit/push controls, identity and setup cards, change-status badges, empty-changes state, and the clone dialog. Consolidate `GithubPanel.*.css` only where classes are truly used; do not merge unused files blindly.
3. **Plugins** — 25 buttons, 0 `--app-*` references. Replace filter/toggle buttons, search, cards, empty state, and docs chrome. Keep plugin card internals specialized with `ui-card` as the base class.
4. **Build wizard** — 14 buttons, own `--bw-*` palette, 20 literals. Delete the palette, map options/buttons/review cards to primitives, keep the wizard-specific option grid.
5. **Agents** — 182 literals, 16 buttons, high density. Replace sidebar/composer/picker buttons, cards, badges/status, empty states, and the three dialogs. Keep transcript, diff, and approval content layout local. Do not merge the remote copy here.
6. **App shell** — 52 buttons, command palette, context menu, welcome screen, update banner, editor tabs. Replace toolbar and generic buttons, standardize menus via `.ui-menu`, use shared dialog/backdrop for the command palette, and add only structural widgets to the allowlist.
7. **Remote** — import `src/ui` primitives and shared CSS. Do not import Tauri-only modules. Replace its raw controls and empty states; leave duplicated agent feature components for the separate audit item.

### Phase 4: Reference and enforcement (1–2 days)

- Write `DESIGN_SYSTEM.md` with:
  - Principles: one product, tokens first, composition over configuration, no new primitive without two real usages.
  - Token tables with purpose and examples.
  - Component catalog: props, variants, states, accessibility notes, code examples, what not to do.
  - Pattern guidance: page shell, toolbar, form field, dialog, destructive confirmation, empty state, card, status badge, context menu.
  - A "Proof" section with the `?ui` gallery command, URL, expected screenshot locations, and the exact build/ratchet commands. A later agent must be able to open one URL and see every reusable element.
  - Migration rules and the structural allowlist.
  - Checklist for adding or changing UI.
- Add a "UI work" section to `AGENTS.md`: read `DESIGN_SYSTEM.md`, search `src/ui`, use a primitive or extend it, never hardcode tokens, run `npm run check:ui`, then `npm run build`.
- Add `DESIGN_SYSTEM.md` to the docs table in `AGENTS.md`.
- Wire `check:ui` into `npm run build` once the baseline is clean enough to pass. Keep `--update` manual.
- Mark the plan complete only when all baselines are at target.

### Phase 5: Cleanup (0.5–1 day)

- Delete `src/styles/controls.css` after imports are gone.
- Delete `--settings-*`, `--macos-*`, `--bw-*`, local `--theme-*`, and `--theme-raised-opaque` references.
- Remove dead CSS left by migrations.
- Run `graphify update .`.
- Final visual pass on all surfaces and both bundles.

## Risks and mitigations

| Risk | Mitigation |
| --- | --- |
| Visual drift from rounding spacing and standardizing heights | One surface per commit; compare before/after; allow the 1–2px delta only with a visual check. Keep a surface's unusual value as a named token when it repeats |
| Native `<dialog>` behaves differently in WebKitGTK | Verify on the target Linux runtime in Phase 2. The public props stay the same, so the internals can fall back to a portal without touching callers |
| Custom themes depend on legacy variables | Keep legacy output from `themeCss()`; change only app-level aliases. Add a theme smoke test |
| Plugins style `.action-button` or `.arc-*` | Preserve stable class names; never rename plugin-facing classes without a deprecation path |
| Migrating Settings/Agents changes state behavior | Move markup only; do not rewrite handlers, stores, IPC, or validation in the same change |
| Token extraction becomes a design rewrite | Freeze the palette and typography. Only add semantics that already exist implicitly |
| Ratchet blocks legitimate work | Baseline is per-file and allows structural widgets; an intentional exception is added to the allowlist with a reason |
| Remote bundle pulls in desktop-only code | `src/ui` has no Tauri imports. Verify with a remote build and a dependency grep |
| Large review surface | Phase-sized PRs, each with its own baseline drop and verification notes |

## Test and verification plan

### Automated

- `npm run build` — typecheck both bundles and produce the remote build.
- `npm test` — existing Vitest plus the new `themeCss` token test.
- `npm run check:ui` — ratchet passes with no upward drift.
- `grep` audits for forbidden token prefixes and raw hex in feature CSS.
- `graphify update .` after the code change so the project graph stays current.

### Manual matrix

For each migrated surface:

- Themes: default, Arc Modern, one light theme if available.
- Glass: on and off.
- Widths: 900px, 1280px, 1600px; remote at a mobile viewport for shared primitives.
- Input: mouse, keyboard only, tab order, Escape on dialogs, focus return.
- States: disabled, loading, invalid, empty, error, selected.
- Regression: handlers still fire, validation still blocks, permissions unchanged.

### Per-surface completion criteria

- No raw primitive-eligible controls remain.
- No new hex literals; no `--settings-*`, `--bw-*`, `--macos-*`, local `--theme-*`.
- Replaced CSS is deleted, not overridden.
- Baseline lowered in the same change.
- Surface appears in the reference doc's migration status table.

## Assumptions

- `--app-*` is the right canonical prefix because it is already the dominant vocabulary in the newest UI.
- Control height 30px is acceptable as the default; a 1px shift from today's 31px is not a product decision.
- Native `<dialog>` is available in the supported Linux runtime. If not, only the internal implementation changes.
- App themes remain presentation-only and editor themes remain the color source.
- No new dependency is needed. The ratchet is a small Node script.
- `PLUGIN_API.md`, `ARC_AGENT_KIT.md`, and `README.md` do not need changes unless a plugin-facing class or behavior changes.

## Unresolved decisions

1. ~~Should a dev-only UI gallery ship in a later phase for humans, or is the Markdown reference plus manual testing enough?~~ Resolved: ship a dev-only `?ui` gallery as proof and as a live reference.
2. Should `--app-*` eventually replace legacy editor variables, or stay an app-chrome contract permanently?
3. Should the remote Agents UI be deduplicated in a follow-up plan, including shared presenter components and transport adapters?
4. Should `check:ui` run in CI release workflows or only in the local build?
5. Is the 1px control-height shift acceptable, or should the default stay 31px to avoid any visual change?

## Suggested order of work

1. Phase 0 guardrails.
2. Phase 1 tokens.
3. Phase 2 primitives.
4. Phase 3 Settings, GitHub, Plugins, Build, Agents, App shell, Remote.
5. Phase 4 docs and enforcement.
6. Phase 5 cleanup and graph update.
