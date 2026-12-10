---
name: arc-ui
description: Arc's UI workflow for building, changing, reviewing, or migrating any interface - panels, dialogs, menus, sidebars, toolbars, Agents UI, Settings, CSS, icons, or visible copy. Use before touching any .tsx markup or .css in src/, and for UI reviews.
---

# Arc UI workflow

`DESIGN_SYSTEM.md` is the contract. `docs/design/` holds the references. This skill says the order.

## 1. Resolve the mode

- **build**: a new surface or component.
- **change**: modify an existing surface.
- **review**: check a diff. No edits. Go to step 8.
- **migrate**: move a legacy surface onto primitives. Follow "Migration rules" in `DESIGN_SYSTEM.md`, then steps 5 to 9.

## 2. Find the reference

Name the surface type (editor-tab panel, settings-like panel, sidebar, dialog, menu, toolbar, empty state, list row, form section). Open its entry in `docs/design/surfaces.md` and the matching image in `docs/design/screens/`.

## 3. Copy the structure

Open the reference file named in that entry and reuse its structure, class patterns, and spacing. For `App.tsx`, find code with `grep -n "#region" src/App.tsx`.

## 4. Use primitives and tokens

- List the primitives you need from `src/ui/` (`src/ui/index.ts`). If one is missing, follow the two-usages rule (`docs/design/decisions.md` DD-4) instead of styling a raw element.
- Colors from `--app-*`, sizes from `--font-*`, spacing from `--space-*` (use `--space-sm`, not `--space-md`), radius from `--radius-*`, z-index from `--z-*`, motion from `--motion-*`.
- Icons: `docs/design/icons.md` (scale 14 / 15 / 16 / 20, `IconButton` with `label`).
- Text: `docs/design/copy.md`.
- Keep plugin-facing classes: `.action-button`, `.icon-button`, `.arc-plugin-*`, `.arc-dialog*`, `.arc-select*`.

## 5. Check

`npm run verify:fast`. The UI ratchet names the rule when you add a hex, literal spacing, radius, z-index, duration, off-scale icon, font family, or inline style literal.

## 6. Look at it

- Make sure the surface renders in the preview harness (`docs/design/README.md`). Add fixtures in `src/dev/fixtures/` if it needs data.
- Run `npm run screenshots -- --grep <surface>` and open the PNGs in `test-results/screens/` for `classic`, `modern`, and `light`, wide and narrow.
- Put each next to the reference in `docs/design/screens/`. Fix density, alignment, and hierarchy differences.

## 7. Walk the states

Go through `docs/design/states.md` for every state that applies: hover, focus-visible, disabled, loading, invalid, selected, empty, error, long text, narrow width, many items, keyboard.

## 8. Review

Ask the `arc-ui-reviewer` subagent (`.claude/agents/arc-ui-reviewer.md`) to review the diff and the screenshot paths. Without subagents, walk its checklist yourself.

## 9. Report

Say which screenshots you looked at and what you compared them with. If you could not render the surface, say so. Never claim visual verification from code alone. Glass, blur, and native dialog details need a final check in `npm run tauri dev`.

If the change touches `src/components/agents/`, `src/remote/`, or `src/ui/`, run the arc-mobile parity check (`.claude/skills/arc-mobile-parity/SKILL.md`).
