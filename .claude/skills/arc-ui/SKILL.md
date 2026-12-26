---
name: arc-ui
description: Arc's UI workflow for building, changing, reviewing, or migrating any interface - panels, dialogs, menus, sidebars, toolbars, Agents UI, Settings, CSS, icons, or visible copy. Use before touching any .tsx markup or .css in src/, and for UI reviews.
---

# Arc UI workflow

`DESIGN_SYSTEM.md` is the contract. `docs/design/` holds the references. Tailwind CSS v4 utilities mapped to Arc tokens are the styling layer. This skill says the order.

## 1. Resolve the mode

- **build**: a new surface or component.
- **change**: modify an existing surface.
- **review**: check a diff. No edits. Go to step 8.
- **migrate**: move a legacy surface onto Tailwind utilities and primitives. Follow "Migration rules" in `DESIGN_SYSTEM.md`, then steps 5 to 9.

## 2. Read the contract and nearest migrated surface

1. Read `DESIGN_SYSTEM.md` and the nearest migrated component or `/?ui` section before writing markup.
2. Open the reference entry in `docs/design/surfaces.md` and the matching image in `docs/design/screens/`.
3. Look at an existing migrated surface of the same type (panel, settings row, toolbar, dialog, menu, list, empty state). Copy its utility patterns and primitive composition.

## 3. Compose primitives first

- Use `src/ui` primitives (`src/ui/index.ts`) for buttons, icon buttons, inputs, fields, selects, dialogs, badges, empty states, cards, and view switches. Do not recreate a primitive with raw controls or utilities.
- If the shared look is missing, add a variant or state to the primitive. Do not restyle the primitive from a caller with `className`.
- Pass layout/sizing utilities on the parent element. `className` on a primitive is only for placement and sizing in that parent.
- No new component CSS file without an explicit decision. Use token utilities, a primitive variant, or a named `@utility` recipe for a real repeated non-expressible recipe (for example glass).

## 4. Use token utilities and real states

- Colors, type, spacing, radius, shadow, motion, and z-index come from `--app-*` and scale tokens through Tailwind utilities. Examples: `bg-app-surface`, `text-app-muted`, `border-app-border`, `p-lg`, `gap-sm`, `text-md`, `rounded-lg`, `shadow-md`, `z-popover`.
- Use named spacing utilities (`p-sm`, `gap-lg`, `w-xl`). Do not use stock palette classes (`bg-white`, `text-red-500`), stock numeric spacing (`p-4`, `gap-2`), raw hex, raw px, or arbitrary `[...]` values unless a justified exception exists in `scripts/check-ui.mjs`.
- Style states with built-in variants on real attributes: `hover:bg-app-hover`, `focus-visible:outline-app-focus-ring`, `enabled:hover:bg-app-selected`, `disabled:opacity-55`, `aria-expanded:bg-app-selected`, `data-[state=open]:bg-app-selected`, `group-data-*`. Do not add `dark:` or theme-name variants; runtime variables handle themes.
- Keep class strings static and complete (plain arrays/joins or static maps). Never build Tailwind class fragments dynamically (`bg-${tone}`, `"p-" + size`).
- Keep plugin-facing and semantic class names (`.action-button`, `.icon-button`, `.arc-plugin-*`, `.arc-dialog*`, `.arc-select*`, `.ui-menu*`, settings row and e2e classes) on elements beside utilities. Never rename them.
- Keep shared motion recipes and keyframes in `src/styles/motion.css` and compose those classes with utilities. Do not add duplicate keyframes or durations.
- Icons: `docs/design/icons.md` (scale 14 / 15 / 16 / 20, `IconButton` with `label`). Text: `docs/design/copy.md`.

## 5. Check

Run `npm run check:ui` and `npm run verify:fast`. The Tailwind guardrail names the rule when you add raw hex, raw px, arbitrary values, stock palette classes, stock numeric spacing, dynamic fragments, off-scale icons, inline style literals, or legacy token prefixes. Do not hide off-system values in CSS, `@utility`, or arbitrary classes.

## 6. Look at it

- Make sure the surface renders in the preview harness (`docs/design/README.md`). Add fixtures in `src/dev/fixtures/` if it needs data.
- Compare every UI change with a screenshot or `npm run test:visual` against `docs/design/screens/`. For new or changed surfaces, use `npm run screenshots -- --grep <surface>` and inspect `test-results/screens/` in `classic`, `modern`, and `light`, wide and narrow.
- Fix density, alignment, and hierarchy differences against the reference before stopping.

## 7. Walk the states

Go through `docs/design/states.md` for every state that applies: hover, focus-visible, active, disabled, loading, invalid, selected, empty, error, long text, narrow width, many items, keyboard. Verify focus rings and theme switching (default, Arc Modern, Sonoma, one custom theme).

## 8. Review

Ask the `arc-ui-reviewer` subagent (`.claude/agents/arc-ui-reviewer.md`) to review the diff and the screenshot paths. Without subagents, walk its checklist yourself. Confirm no new component CSS file, no utility restyling of primitives, no dynamic class fragments, and no off-system values.

## 9. Report

Say which screenshots you looked at and what you compared them with. If you could not render the surface, say so. Never claim visual verification from code alone. Glass, blur, and native dialog details need a final check in `npm run tauri dev`.

If the change touches `src/components/agents/`, `src/remote/`, or `src/ui/`, run the arc-mobile parity check (`.claude/skills/arc-mobile-parity/SKILL.md`).
