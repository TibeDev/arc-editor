# 0013 Editor tab registry, session gate, and drop preview

Status: accepted

## Context

Editor panes had per-panel checks for tab labels, icons, drag payloads, restore, and drop targets. Missing one panel made it undraggable or unrecoverable. Session restore and save effects could race across workspace switches, and the drop hint was a pseudo-element that flickered near children.

## Decision

- `src/app/tabs.ts` is the tab metadata registry: one definition per internal view plus shared classification, labels, and restore eligibility for file, terminal, internal, plugin-view, and preview keys. Drag payloads, `openDroppedFile`, and session restore use the registry instead of repeating panel lists.
- `EditorSessionGate` in `src/app/editorSession.ts` invalidates stale async restores and gates saves per workspace. The app flushes the previous workspace session before switching and saves only after the active workspace restore completes.
- `splitPlacementFor` uses enter and exit edge thresholds plus a previous-edge bias for hysteresis. Each editor pane renders one persistent `.editor-drop-preview` overlay whose placement attribute animates `top`, `left`, `width`, `height`, and `opacity` with motion tokens. Drag depth and geometry checks prevent child-node flicker.

## Consequences

- Adding an internal view needs one registry entry and a panel renderer; dragging, labels, icons, and restore follow from the classification.
- All tabs, including plugin views and sole-tab groups, can drop on an edge to split. Dropping a sole tab on its own edge keeps the source pane and duplicates the tab in the new split.
- Workspace switches keep independent saved layouts and ratios, and stale restores cannot overwrite the active project.
- Split highlight transitions use DOM box properties rather than pseudo-element insets, so the preview layer must stay `pointer-events: none` and animated with tokens.
