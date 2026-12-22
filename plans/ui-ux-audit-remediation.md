---
status: draft
updated: 2026-12-22
---

# UI/UX audit remediation

## Goal

Fix the accessibility, interaction, theme and visual-polish flaws found by the four UI/UX audit workstreams without redesigning Arc or changing its public plugin API.

- All 52 consolidated findings from `test-results/ui-ux-audit/consolidated/findings.json` have an assigned phase, fix direction and verification check.
- Keyboard users can open, operate and dismiss every dialog, menu, popover, tablist, radiogroup and narrow drawer without losing focus.
- Every theme — Classic, Modern, Light and generated themes — keeps readable contrast, visible selected/disabled states, distinct surfaces and visible overlay dimming.
- Forms have persistent programmatic labels, connected errors and stale-error clearing; controls meet minimum pointer target sizes.
- Visual spacing, density, gaps, padding, radii and control sizing stay consistent with `DESIGN_SYSTEM.md` and `docs/design/screens/`; existing layout strengths are preserved.
- Plugin-facing classes `.action-button`, `.icon-button`, `.arc-plugin-*`, `.arc-dialog*`, `.arc-select*` keep their names and behavior.
- `npm run verify` passes; no new dependencies, router or state library are added.

## Scope and non-goals

In scope:

- All consolidated audit findings: 0 blocker, 8 high, 29 medium, 15 low; 45 runtime-verified and 7 source-only.
- Shared design tokens and styles in `src/styles/`, `src/ui/` and feature CSS; shared primitives and feature components for Dialogs, menus/popovers, tabs, radiogroups, drawers, forms and error/empty states.
- Targeted visual-polish pass for density, spacing rhythm, clipping, column alignment, border radius and control sizing discovered by the audit, checked against `DESIGN_SYSTEM.md` and reference screenshots.
- Source-conformance cleanup for raw controls, literal values, legacy aliases, missing active/selected states and incomplete reduced-motion rules.
- Unit and browser checks needed to prove the fixes and prevent regressions.

Non-goals:

- New product features, a visual redesign, a new design language, or sweeping spacing changes beyond the audit findings and documented checks.
- Changing `src/remote/` (Remote SPA), Rust remote server behavior, authentication, pairing, updater, speech-to-text, terminal PTY, plugin marketplace networking or native OS dialog flows.
- Adding dependencies, a router, a state library, or changing plugin-facing class names.
- Claiming native WebKitGTK or packaged-app verification from Chromium preview runs; these remain manual follow-ups where relevant.
- Reworking blocked/unverified flows that need real credentials, external network or missing fixtures. They stay documented as unverified.

## Findings

Verified on 2026-12-22 against `dev-branch` at commit `8e74ddb`. Working tree was clean; audit artifacts exist only under the gitignored `test-results/ui-ux-audit/` directory. The simplified report is `test-results/ui-ux-audit/consolidated/index.html`; machine-readable data is `test-results/ui-ux-audit/consolidated/findings.json`.

Finding inventory and phase ownership:

| Phase | Findings |
| --- | --- |
| 0. Guardrails | Test/verification setup; no finding IDs |
| 1. Theme foundation | A11Y-01, A11Y-02, A11Y-03, VIS-01, VIS-02, VIS-03, VIS-07, VIS-09, VIS-12, VIS-14, VIS-15, VIS-22 |
| 2. Dialog contract | UX-03, INT-01, INT-06, INT-15, VIS-16 |
| 3. Composite widgets | INT-07, INT-08, INT-09, UX-08, UX-10, A11Y-04, A11Y-11, A11Y-13 |
| 4. Forms and targets | A11Y-05, A11Y-06, A11Y-14, UX-02, INT-14, A11Y-08, A11Y-09 |
| 5. Layout and polish | VIS-04, VIS-05, VIS-06, VIS-08, VIS-10, VIS-11, VIS-13, VIS-17, VIS-18, VIS-20, UX-07, UX-09, UX-11, INT-10, INT-05 |
| 6. Source conformance | VIS-21, INT-16, INT-17, INT-18, A11Y-15 |

Current code facts:

- Theme/token drift: `src/styles/app-themes.css:2-18` overrides shared radius and spacing tokens (`--space-md: 12px`, `--space-lg: 16px`), `:202-218` enlarges primary action buttons to 15px/r8 with higher specificity than `src/ui/Button.css:92-117` `.is-loading`, and `:260-269` strips borders from theme choices and controls. `src/lib/themeGenerator.ts:34-37` sets balanced muted target to 3.5:1, while `src/lib/settings.ts:664` maps generated muted directly to `--app-muted`. `src/styles/styles.css:513-525` uses muted for the empty-editor hint. `src/components/RemotePanel.css:82-98` styles the pairing link with accent color.
- Overlays and surfaces: `src/lib/settings.ts:300-311` defaults `glassFloatingTransparency` to 100 with `editorGlassEnabled: true`, and `src/lib/settings.ts:646-658` computes `overlayAlpha = 0.5 * (1 - transparency/100)`, so `--app-overlay` and `src/ui/Dialog.css:16-18` backdrops resolve to `rgba(0,0,0,0)`. `src/lib/settings.ts:394-405` gives Obsidian canvas and surface the same `#08090a`; cards in `src/components/IssuesPanel.css:149-161`, `src/components/PluginPanel.css:91-101` and `src/components/RemotePanel.css:19-26,147-154` use surface fills with transparent borders. `src/ui/gallery/UiGallery.tsx:49,198-207` renders Dialog outside `.app-shell` token scope. `src/styles/styles.css:1275-1282` and glass app defaults composite over a transparent root, washing out dark themes in Chromium.
- Dialogs: `src/ui/Dialog.tsx:45-65` restores focus only in the open→false branch; unmount cleanup only calls `dialog.close()`. Conditional mounts exist at `src/App.tsx:2482-2485` and `src/components/agents/AgentsWorkspace.tsx:793-798`. `src/lib/dialog.ts:14-113` builds `showArcDialog`/`showArcPrompt` as plain divs with no dialog role, `aria-modal`, accessible title, or Tab trap; `:38-44` adds `.arc-dialog-danger` but not `action-button--danger`, so `src/styles/app-themes.css:202-218` paints it as a primary accent button. `src/components/agents/AddProjectDialog.tsx:14-29` omits close/footer controls and its choice buttons use the dialog surface as fill (`src/components/agents/AgentsWorkspace.css:529-544`). Native `window.confirm` and silent destructive actions remain in `src/components/RemotePanel.tsx:151,169,185`, `src/components/PluginPanel.tsx:234,246-256,409` and `src/app/hooks/useThemes.ts:295,320`.
- Composite widgets: `src/app/CommandPalette.tsx:23-65` and `src/app/hooks/useCommandPalette.ts:241-248` have no active-result tracking, arrow navigation, combobox/listbox semantics or focus return. `src/app/ContextMenus.tsx:38-44,51-166` renders raw buttons without menu roles/keyboard navigation. `src/components/agents/AgentModePicker.tsx:41-105`, `AgentBranchPicker.tsx:44-121` and `AgentModelPicker.tsx:66-167` lack arrow-key handling, menu focus management and search input naming. `src/components/agents/AgentsWorkspace.tsx:706-751` renders the narrow overlay without `onClose` or close button (`AgentSidebar.tsx:436-451`). `src/components/SettingsPanel.tsx:914,1002-1003` lacks drawer Escape/focus handling; `src/components/IssuesPanel.tsx:577-599,620-644` Start chat radios have no roving tabindex; `src/components/PluginPanel.tsx:328-356` tablists lack keyboard/panel wiring; `src/app/EditorPane.tsx:659-687` tabs lack tab roles and make close controls spans.
- Forms and targets: `src/components/BuildWizard.tsx:285-319,593-642,690-695` uses placeholder-only fields, unassociated validation and leaves errors stale. `src/ui/Field.tsx:22-35` does not generate ids or wire `aria-describedby`/`aria-invalid`. `src/components/agents/AgentQuestionCard.tsx:96-112,217-238,295-299` shows a pristine required error and does not link it to the focused Other input. `src/components/GithubPanel.tsx:400-401` lets Enter submit an empty branch name. `src/components/SettingsPanel.css:428-461` gives range inputs a 4px-high pointer box; `src/components/RemotePanel.css:168-176` gives Revoke all a 54x14px target.
- Layout, error and polish defects: `src/components/agents/AgentsWorkspace.css:989-1016` lays option label/description inline; `src/components/agents/AgentSidebar.tsx:453-461,520-569` clips search placeholder and untrusted project name; `src/components/GithubPanel.css:71-89` left-aligns feedback; `src/components/PluginPanel.css:59-67` and `src/components/RemotePanel.css:11-17` use 820px columns while GitHub/Issues use 760px; `src/components/RemotePanel.css:82-95` breaks pairing URL mid-host; `src/components/SettingsPanel.css:308-313,753-760,831-840` clips the Weekly usage row; `src/components/agents/AgentsWorkspace.css:131-161,462-464` makes the context menu 44px/16px/r10; `src/components/PluginPanel.tsx:438-465` renders raw Marketplace errors with an empty EmptyState; `src/components/GithubPanel.tsx:328-332` has a source-only bare connection-failure message; `src/app/hooks/useFileTreeActions.ts:421-425` has singular/plural copy and keyboard-only undo; `src/components/agents/AgentTranscript.tsx:265-270` displays elapsed raw seconds; `src/components/PluginPanel.tsx:413` uses a bare no-match sentence; `src/components/BuildWizard.css:44-46,81-119,202-204,404-419` accents all icons and adds literal shadows/radii; `src/lib/settingsIndex.ts:67-69` omits four rendered Settings rows.
- Source conformance: `npm run check:ui` passes while carrying baseline debt — raw buttons 73, raw inputs 7 (textareas uncounted), literalSpacing 474, literalRadius 57, literalZIndex 14, literalDuration 38, iconOffScale 38, spaceMdAlias 43, hex 22, forbidden tokens 0. Feature CSS still imports legacy aliases in `src/components/RemotePanel.css:6-25`, `src/components/PluginPanel.css:8-404`, `src/components/GithubPanel.css:33-313`. No `:active` rules exist in `src/ui/*.css`; `src/ui/ui.css:42-49` uses `--app-hover` for selected menu items. `src/dev/preview.css:1-9` forces durations to 0s, masking missing `prefers-reduced-motion` rules for infinite spinners in Remote/GitHub/Plugin/Agents/Button/Build/Settings CSS.
- Source-only findings with no runtime screenshot: UX-11, VIS-21, VIS-22, INT-16, INT-17, INT-18, A11Y-15. VIS-22 evidence is source + computed-style; all other source-only findings were checked by source/CSS inspection.

## Decisions

### One ordered remediation plan, sequential phases

Use one plan and one branch because the work shares tokens, primitive components, feature CSS and preview screenshots. Rejected splitting into independent feature branches: theme tokens, Dialog, Button/Field primitives and Agents CSS overlap across phases and would create merge and behavior conflicts.

### Fix shared tokens and primitives before local patches

Make changes in the lowest shared layer that controls the behavior:

- Theme generation and `themeCss()` for contrast and overlay alpha.
- `src/ui/Dialog.tsx` and `src/lib/dialog.ts` for modal semantics and focus return.
- `src/ui/Button.tsx`, `IconButton.tsx`, `Field.tsx`, `Input.tsx`, `Select.tsx` and shared menu/tab/focus helpers for component behavior.
- Feature components only for composition, layout, copy and surface-specific states.

Rejected per-page CSS overrides: they caused several findings (Modern overrides, feature-specific menu/forms and hard-coded shadows). Keep plugin-facing class names and existing props compatible.

### Set explicit accessibility contracts

- Informational interface text (`--app-text`, `--app-secondary`, `--app-muted` where used for readable labels/meta) must meet ≥4.5:1 against canvas, surface, hover and selected backgrounds in every theme/preset. Keep decorative or syntax tokens separate if they need lower contrast. Update `src/lib/themeGenerator.ts` targets and preview fixtures together, with regression tests.
- Overlay dimming is independent from glass transparency. Default backdrops/drawers use a visible scrim (target 0.35–0.55 alpha) via `--app-overlay`; explicit user transparency may lower glass alpha but must not make modal boundaries invisible. Dark themes get a theme-derived opaque backing behind glass to avoid white Chromium canvas show-through.
- Informational text uses semantic text tokens, not accent color, unless accent-on-canvas passes 4.5:1.

### Use native/shared dialog behavior and one confirmation path

Prefer native `<dialog>` plus the shared `Dialog` primitive. Refactor `showArcDialog`/`showArcPrompt` to a shared modal shell that provides `role="dialog"`, `aria-modal`, accessible title/description, initial focus, Tab containment and focus return, while preserving `.arc-dialog*` classes for plugins and external callers. Harden `Dialog`'s unmount cleanup to restore focus when conditionally mounted. Route folder delete, plugin uninstall, Remote reset/revoke and theme removal through the same confirmation path with specific copy; never use `window.confirm` for new code and remove existing uses in audited paths. Render danger actions with the Button danger variant/tokens.

### Build small shared keyboard helpers, not a framework

Extract small utilities/hooks for focus return, roving tabindex and menu navigation (Arrow/Home/End/Enter/Escape, optional typeahead) in `src/ui` or `src/lib`, used by Agents pickers, command palette, context menus, Issues radiogroups, Editor/Plugins tabs and narrow drawers. Menus use `.ui-menu` anatomy and roles; drawers use modal focus/inert handling; tabs and radiogroups use standard roving-tabindex patterns. Keep helpers local and tested; no new dependency or state library.

### Let Field auto-wire control semantics

Add `Field` context/ids so Input/Select/textarea children receive generated `id`, `aria-describedby` and `aria-invalid` without every caller repeating plumbing, while preserving existing props. Fix gallery examples and use Field or equivalent explicit wiring in BuildWizard, AgentQuestionCard and ThemeMaker. Validation renders only after interaction/submit, links the error to the control, and clears stale errors when the value becomes valid.

### Preserve layout gains; polish density against references

Do not chase every pixel or redesign screens. In Phase 5 use the audit screenshots and `docs/design/screens/` to verify gaps, padding, margins, radii, control sizes and density for the findings in scope. Keep existing no-overflow behavior at 1280/760/640/480 and document any intentional deviations in `DESIGN_SYSTEM.md`/decisions only when a contract change is deliberate.

### Keep quality gates ratcheted

Add Vitest coverage for pure helpers (theme contrast, settings index, focus/keyboard helper state) and targeted Playwright behavior coverage for DOM/focus contracts in the preview harness; keep screenshot baseline updates separate from functional fixes. `npm run check:ui` must not increase debt; lower its baseline when literals/raw controls are removed. Use `npm run verify` as the final gate. Do not modify source code merely to silence checks without fixing behavior.

## Phases

### Phase 0 — Guardrails and reproduction baseline

1. Create the implementation branch from current `dev-branch` (`8e74ddb` or latest fetched tip) only when implementation is approved. Verify clean status.
2. Record current `npm run verify:fast`, `npm run test`, `npm run check:ui` output and keep `test-results/ui-ux-audit/consolidated/index.html` as the visual baseline reference.
3. Add the smallest useful regression scaffolding: theme-contrast tests in `src/lib/themeGenerator.test.ts`/`src/lib/settings.test.ts`, and a Playwright behavior check for modal/menu/form contracts against the preview harness. Do not add dependencies.
4. Done when baseline commands pass and each phase's findings have a reproducible check or test target.

### Phase 1 — Theme foundation, contrast, surfaces and overlay tokens

Implement shared token and CSS fixes:

- Remove or realign Arc Modern spacing/radius token overrides and documented type/space/radius contract (`VIS-22`).
- Align Select trigger typography/radius with Input tokens; scope Modern primary Button override away from `size="sm"`, loading and compact states; replace disabled whole-button opacity with readable disabled tokens (`VIS-02`, `VIS-03`, `VIS-07`).
- Raise generated muted/secondary UI contrast to ≥4.5:1 across presets and regenerate Preview Light; use passing tokens for pairing links and empty-editor hint (`A11Y-01`, `A11Y-02`, `A11Y-03`).
- Restore selected theme-card fill/border in Modern/Light; use raised surface or hairline border for Issues rows, Plugin cards and Remote cards in Obsidian/Modern (`VIS-01`, `VIS-09`).
- Fix `--app-overlay` default/minimum dimming for Dialog backdrops and Settings nav scrim; give dark glass shell a theme-derived opaque backing and scope gallery Dialog to active tokens (`VIS-12`, `VIS-15`, `VIS-14`).

Done when computed colors/contrast and screenshots pass in Classic/Modern/Light at 1280/760, no selected/disabled/loading state regression remains, and token/contrast tests pass.

### Phase 2 — Shared dialog semantics and destructive confirmation contract

- Harden `Dialog` focus return on unmount and keep native dialog semantics; route `showArcDialog`/`showArcPrompt` through shared modal behavior with role, accessible name/description, Tab trap and trigger focus return while preserving `.arc-dialog*` classes (`UX-03`, `INT-01`).
- Apply Button danger styling to destructive imperative dialogs (`INT-15`).
- Add visible close/cancel and contrasting choice buttons to Add project dialog; enable appropriate close behavior in gallery examples (`VIS-16`).
- Replace `window.confirm` and unconfirmed destructive actions — Remote Reset/Revoke all/Revoke session, Plugins uninstall, folder delete, Remove theme/custom theme — with the shared confirmation pattern and specific copy (`INT-06`).

Done when keyboard and pointer tests confirm modal semantics, focus containment/return for mounted and conditionally mounted dialogs, consistent destructive confirmation and no silent revocation/removal.

### Phase 3 — Composite widget keyboard navigation, ARIA and narrow drawers

- Add active-result/index state, arrow/Home/End/Enter/Escape handling, combobox/listbox semantics and focus return to the command palette (`INT-08`).
- Give Agents model/branch/mode popovers menu keyboard navigation, focus entry/return and accessible names on the model search; make Agents and app context menus keyboard-operable and adopt `.ui-menu` roles/items (`INT-07`, `INT-09`).
- Add tab semantics and focusable labeled close controls to Editor tabs; implement roving tabindex, arrow handling, tabpanel wiring and accessible names for Plugins tablists (`UX-10`, `A11Y-11`).
- Add roving tabindex and arrow-key handling to Issues Start chat radiogroups (`UX-08`).
- Make Agents narrow projects overlay modal: visible close control, Escape dismissal, focus moved inside, background inert/out of Tab order, focus returned to toggle (`A11Y-04`). Apply equivalent Escape/focus handling to Settings narrow drawer (`A11Y-13`).

Done when a keyboard-only walkthrough of every audited composite surface works at 1280 and 760, with no keyboard traps and no focus dropping to `BODY`.

### Phase 4 — Form labels, validation, error association and target sizes

- Extend `Field`/context wiring for generated ids, `aria-describedby`, `aria-invalid` and alert linkage; fix gallery and ThemeMaker examples (`A11Y-14`).
- Build wizard: persistent labels/`aria-labelledby` for all inputs and the review brief, connected error message/ids, clear stale errors when valid (`A11Y-05`).
- Agents question card: suppress pristine required error until interaction/submit and connect the error to the focused Other input (`UX-02`, `A11Y-06`).
- GitHub: unify branch-name Enter and button submission behind empty-value validation (`INT-14`).
- Expand Settings slider hit box and Remote Revoke all target to at least 24×24 px without changing visual density (`A11Y-08`, `A11Y-09`).

Done when AX-tree checks expose names/roles/errors for each field, pointer hit tests pass, and validation timing/clearing tests pass.

### Phase 5 — Layout, density, error states and copy polish

- Fix clipping/alignment/width/wrapping: Settings Agents usage card height, Agents sidebar search placeholder and untrusted row name, GitHub feedback column alignment, Plugins/Remote 760px content columns, Remote pairing URL wrapping (`VIS-13`, `VIS-05`, `VIS-06`, `VIS-08`, `VIS-11`, `VIS-10`).
- Fix component anatomy/density: stack Agent question label and description, align Agents context menu with `.ui-menu` anatomy, reserve accent for selected/primary Build choice icons, remove literal shadows/radii and replace with tokens (`VIS-04`, `VIS-17`, `VIS-20`).
- Fix error/empty states: actionable Marketplace error with Retry and live announcement, source-backed GitHub connection failure empty state, Plugins filter no-match EmptyState (`INT-10`, `UX-11`, `VIS-18`).
- Copy/recovery: fix file-delete singular/plural copy and add visible Undo action, format active agent elapsed time as readable duration, complete Settings search index entries and remove dev warnings (`UX-07`, `UX-09`, `INT-05`).
- Run the visual rhythm acceptance pass on the affected surfaces at 1280/760/640/480: inspect gaps, padding, margins, radii, control sizes, hierarchy and density against `DESIGN_SYSTEM.md`, `docs/design/screens/` and the audit baselines. Fix only demonstrated defects or contract drift; do not introduce arbitrary redesign.

Done when screenshots and measured styles show no clipping/overflow, consistent rhythm and surface hierarchy across themes, and all error/copy flows are understandable and recoverable.

### Phase 6 — Source conformance, motion and baseline debt

- Replace raw controls and legacy aliases in audited feature panels with shared primitives/tokens; keep plugin classes and `check:ui` allowlist honest (`INT-16`, `VIS-21`).
- Replace literal spacing, radius, z-index and duration values with tokens; add active/pressed primitive states and use `--app-selected` for selected menu items (`INT-17`, `INT-18`).
- Add `prefers-reduced-motion` suppression for infinite spinners and missing transitions (`A11Y-15`).
- Lower `check:ui` baseline counts after cleanup; never increase baselines.

Done when `npm run check:ui` passes with reduced or documented debt, forbidden token prefixes remain 0, active/selected/reduced-motion states are verified, and plugin-facing class names remain intact.

## Verification

- `npm run verify` — full TypeScript, lint, Vitest, UI docs/check-ui, both frontend builds, Rust format/clippy/test gate. Run before considering the plan done.
- `npm run test` — targeted Vitest tests for theme contrast targets, theme token generation, settings search index and pure focus/keyboard helpers.
- `npm run check:ui` and `npm run lint` — confirm no new raw-control/literal violations, no forbidden token prefixes, plugin classes preserved, and lint ratchet not increased.
- Playwright preview checks at `http://127.0.0.1:1420` (dev server started only when approved): inspect DOM/AX names, dialog roles/focus, keyboard menu/tab/radio/drawer behavior, contrast/token values, target hit areas, error/empty states and responsive overflow at 1280/760/640/480 across Classic/Modern/Light. Stop the dev server afterward.
- Visual check against `docs/design/screens/` and the audit baseline screenshots for spacing rhythm, densities, borders, radii, alignment and clipping; do not overwrite shared screenshot baselines unless intentionally updating reviewed references.
- Manual native follow-up (not blocking Chromium-verified fixes): confirm native `<dialog>`, backdrop/glass and reduced-motion behavior in the packaged WebKitGTK app.
- Keep blocked/unverified flows (real GitHub/auth, provider login, PTY, network marketplace, updater, STT, native pickers, Remote pairing, Remote SPA) out of acceptance claims; record them in the final report.

## Outcome

Pending implementation.
