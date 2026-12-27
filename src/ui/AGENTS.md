# UI primitives (`src/ui/`)

Shared primitives (`Button`, `IconButton`, `Input`, `Field`, `Select`, `Dialog`, `Badge`, `EmptyState`, `Card`, `ViewSwitch`) exported from `index.ts`, the `.ui-menu` pattern (semantic classes plus Tailwind utilities), and the dev gallery in `gallery/`.

Before changing anything here, read `DESIGN_SYSTEM.md` (the contract) and load `.claude/skills/arc-ui/SKILL.md`.

- Primitives are plain React: no context, no provider, no Tauri import. The desktop app, the remote SPA, and arc-mobile share them.
- Primitives own their appearance through Tailwind utilities and variant maps; callers pass layout/sizing `className` only. Add a variant instead of restyling from a caller.
- No new primitive without two real usages. Add a variant or state to an existing primitive before creating a new one.
- Plugin-facing classes are public API: `.action-button`, `.icon-button`, `.arc-plugin-*`, `.arc-dialog*`, `.arc-select*`. Never rename them; new modifiers are additive.
- `IconButton` requires `label`, which becomes the accessible name.
- Values come from `--app-*` and scale token utilities only. `npm run check:ui` ratchets Tailwind raw values, stock palette/spacing, dynamic fragments, hex, font sizes, spacing, radius, z-index, durations, icon sizes, and font families.
- Keep class strings static full strings (arrays/joins or static maps). No dynamic fragments.
- Every change shows up in the gallery (`npm run dev`, then `http://localhost:1420/?ui`) with all states. Update the gallery and the `DESIGN_SYSTEM.md` catalog in the same change.

## Arc Mobile parity

arc-mobile keeps a copy of this folder in `app/src/ui/`. Primitive changes usually need the same change there. Ask the user before ending the turn. Load `.claude/skills/arc-mobile-parity/SKILL.md`.
