# Icons

## Source

- Interface icons come from `lucide-react` only.
- File-type and brand glyphs use inline Simple Icons SVG paths in `src/app/FileIcon.tsx` (file tree) and the provider icons in `src/components/agents/ProviderIcon.tsx`.
- Do not add another icon set or inline SVG for an icon Lucide has.

## Scale

`scripts/check-ui.mjs` enforces this scale for Lucide `size` props in new code (existing off-scale uses are baselined).

| Size | Use |
| --- | --- |
| 14 | Dense rows, inline with text, menu items, tree rows, buttons with a text label |
| 15 | Toolbar and header `IconButton`s |
| 16 | Close buttons and primary standalone actions |
| 20 | Empty states and large status glyphs |

Pick the size by context, not by taste. A row icon next to 13 px text is 14; an icon-only toolbar button is 15.

## Rules

- Default stroke width. Do not pass `strokeWidth`.
- Icons inherit `currentColor`. Color them through the parent's token (`--app-secondary` for headers, `--app-muted` for meta), never a hex or an accent unless the icon is the selected state.
- Every icon-only control has an accessible name: use `IconButton` with `label`, which also sets the tooltip. Oxlint (`arc/icon-button-name`, in `scripts/lint/arc-plugin.mjs`) fails on an icon-only `<button>` or `<Button iconOnly>` without `aria-label`.
- An icon next to visible text is decorative: no extra label.
- Use the same icon for the same action everywhere (for example `Plus` for create, `Trash2` for delete, `RefreshCw` for refresh, `X` for close, `ExternalLink` for open outside Arc).
