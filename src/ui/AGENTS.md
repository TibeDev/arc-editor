# UI primitives (`src/ui/`)

Shared primitives (`Button`, `IconButton`, `Input`, `Field`, `Select`, `Dialog`, `Badge`, `EmptyState`, `Card`, `ViewSwitch`) exported from `index.ts`, the `.ui-menu` CSS pattern in `ui.css`, and the dev gallery in `gallery/`.

Before changing anything here, read `DESIGN_SYSTEM.md` (the contract) and load `.claude/skills/arc-ui/SKILL.md`.

- Primitives are plain React: no context, no provider, no Tauri import. The desktop app, the remote SPA, and arc-mobile share them.
- No new primitive without two real usages. Add a variant or state to an existing primitive before creating a new one.
- Plugin-facing classes are public API: `.action-button`, `.icon-button`, `.arc-plugin-*`, `.arc-dialog*`, `.arc-select*`. Never rename them; new modifiers are additive.
- `IconButton` requires `label`, which becomes the accessible name and tooltip.
- Values come from `--app-*` and scale tokens only. `npm run check:ui` ratchets hex, font sizes, spacing, radius, z-index, durations, icon sizes, and font families.
- Every change shows up in the gallery (`npm run dev`, then `http://localhost:1420/?ui`) with all states. Update the gallery and the `DESIGN_SYSTEM.md` catalog in the same change.

## Arc Mobile parity

arc-mobile keeps a copy of this folder in `app/src/ui/`. Primitive changes usually need the same change there. Ask the user before ending the turn. Load `.claude/skills/arc-mobile-parity/SKILL.md`.
