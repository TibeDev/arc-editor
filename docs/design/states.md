# States

Every control and surface covers the states that apply. Check each one in the preview harness before calling UI done.

## Controls

| State | Requirement |
| --- | --- |
| Hover | `--app-hover` background or a token color shift, `--motion-fast`. Icon buttons (`IconButton` and icon-only actions) never change background on hover; only the icon lights up with `text-app-text` |
| Active | Pressed look comes from the primitive; do not add one |
| Focus-visible | Visible ring from `--app-focus-ring`. Never `outline: none` without a replacement |
| Disabled | Primitive disabled style, no hover effect, still readable |
| Loading | `Button loading` (sets `aria-busy`), or an inline spinner for the area that is loading; keep layout size stable |
| Invalid | `Input invalid` / `Select invalid` plus a `Field` error connected with `aria-describedby` |
| Selected | `--app-selected`, or `aria-pressed` / `aria-selected` on the element |

## Surfaces

| State | Requirement |
| --- | --- |
| Loading | Skeleton or quiet placeholder in the final layout; no layout jump when data arrives |
| Empty | `EmptyState` with a title, one sentence, and the next action |
| Error | `EmptyState error` for a failed load, with what happened and what to do (`copy.md` CP-5) |
| Long text | Names, paths, and titles truncate with ellipsis and keep a `title` tooltip; descriptions wrap |
| Very narrow width | 760 px window and a 140 px sidebar still work: header actions fit, columns stack, nothing overflows horizontally |
| Many items | 100+ rows scroll inside the surface, not the page; headers stay visible |
| Keyboard | Tab order follows reading order, Escape closes overlays, focus returns to the trigger |

## Themes

Check `classic`, `modern`, and `light` in the preview harness (`?theme=`). Light themes catch hardcoded dark colors.
