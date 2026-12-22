---
status: approved
---

# Toolbar icon grouping and plugin group API

## Goal

Reduce toolbar clutter when many plugins are installed, and let plugins define their own grouped actions:

- Drag one toolbar icon onto another to form a group (Discord-style folder).
- Hovering a group shows a small floating container above the toolbar with all member icons/buttons.
- Plugin API can register a group containing multiple actions.

## Scope

In scope:

- `src/App.tsx` toolbar items, drag/drop, persistence, right-click menu.
- Toolbar CSS (wherever `.settings-launch`, `.toolbar-drop-*`, and related styles live; find via `rg "toolbar-drop-after" src`).
- `src/lib/pluginRuntime.ts`: new contribution `toolbarGroups` (or `ui.registerGroup`), types, validation, cleanup on plugin deactivate/unload.
- `PLUGIN_API.md` documentation for the new API.
- Optional Rust/manifest support is not needed; groups are runtime contributions/UI state only unless the manifest already declares actions (check; actions are registered at runtime).

Non-goals:

- No cloud sync of groups; local persistence only.
- No nested groups or multi-level folders.
- No drag-and-drop of group members across groups via a full settings UI; keep drag interactions in toolbar.
- No conflict with other plans (composer, editor launch, run/debug).

## Current findings

- Toolbar items are built in `App.tsx` (`toolbarItems`, around line 2122) for built-in entries plus `pluginRuntime.actions` mapped to buttons, then ordered via `toolbarOrder` from `localStorage["arc.toolbar-order"]`.
- Drag reorder exists: `toolbarDragProps`, `toolbarButtonClass`, `reorderToolbar`, state `toolbarDrag {sourceId, targetId, after}`.
- Right-click on plugin action opens `pluginToolbarMenu` with hide action; hidden ids stored via `HIDDEN_TOOLBAR_ACTIONS_KEY`.
- `pluginRuntime` actions are contributed via `api.ui.registerAction` (validated id, label, onClick; prefixed with plugin id).
- `PLUGIN_API.md` documents toolbar actions and icons.

## Proposed design

### Data model and persistence

- Store user grouping in localStorage, e.g. `arc.toolbar-groups`:
  ```json
  {
    "version": 1,
    "groups": [
      { "id": "g:...", "label": "Build tools", "items": ["plugins", "foo:build", "foo:test"] }
    ],
    "order": ["group:g:...", "settings", "bar:x"]
  }
  ```
- Existing `arc.toolbar-order` migrates once into `order`; missing/invalid values fall back to current behavior.
- Group ids user-created get a stable local id; plugin-defined groups use the plugin contribution id (`pluginId:groupId`) and live in runtime state, not localStorage membership (so uninstall/disable naturally removes them). Persisting only user-defined groups and ordering of group keys.
- Keep hidden actions behavior: hidden item inside group is filtered out; group with zero visible items is hidden; group with one item can render as plain icon or group; keep simple (render group while >1).

### Drag and drop

- Existing drag reorders. Extend drop targets:
  - Drop source icon on another icon with a modifier/hold/dwell to create group? User asked "drag icons over eachother to group them". Simplest reliable: dropping **onto** an icon groups them; dropping **between** icons reorders. Use drop zone: center/upper 60% of icon = group, edge = reorder; show visual cue (highlight ring for group, line for reorder). Alternatively use a short dwell (~350ms) before treating as group. Plan choose center-zone grouping + drag-out.
  - Dragging a member icon out of a group moves it out onto toolbar (ungroups when dropped outside the group) or into another group.
  - Dragging the group moves/reorders the group as a unit.
- Avoid accidental grouping: only group when dropped directly on the target's center and source is a different item; otherwise existing before/after reorder.

### Toolbar rendering and hover popup

- A group renders as a single toolbar button (folder/stack icon with small count badge, or first item icon + badge). Hovering the group (short open delay ~120ms, keep open while pointer is over popup) shows a small floating container above the group with the member icon buttons in a row/grid, with labels/tooltips; click runs the action. Escape/blur closes.
- Popup is positioned relative to the group, clamped to viewport; reuse existing menu/popover approach (markup/CSS patterns) rather than adding a library.
- Right-click on a group offers: rename, ungroup. Right-click action inside popup keeps hide option. Group context menu reuses `pluginToolbarMenu`/context menu pattern.

### Plugin API

Add `api.ui.registerGroup` (or `registerToolbarGroup`) to `pluginRuntime`:

```js
api.ui.registerGroup({
  id: "build-tools",
  label: "Build tools",
  items: [
    { id: "build", label: "Build", icon: "puzzle", onClick: build },
    { id: "test", label: "Test", icon: "server", onClick: test },
  ],
});
```

- Each item validated like `registerAction` (unique ids, non-empty labels, onClick function, icon optional). Store under contribution `toolbarGroups` with `pluginId`, `pluginName`, and namespaced ids, cleanup on plugin reload/unload like other contributions.
- Rendering reuses the same group button + hover popup; plugin group items always render inside the popup even if only one item (or render group when >=1, decide during implementation: show group button when >1, single item when 1).
- Unknown plugin icons follow existing icon fallback behavior. Right-click can still hide individual plugin actions? Keep hiding keyed by namespaced item id; plugin groups can also be hidden via right-click on group if simple — plan: support hiding user groups and plugin groups consistent with existing hidden list.
- Update `PLUGIN_API.md` with the API shape and example.

## Phases

1. Data model + migration helpers with unit tests (ordering, grouping, ungrouping) in a small helper module (e.g. `src/app/toolbarGroups.ts`) and tests.
2. UI: render groups, group hover popup, group/ungroup/reorder drag logic in `App.tsx` + toolbar components as needed.
3. Plugin API: contribution type, registration validation, cleanup, plugin group rendering; update `PLUGIN_API.md`.
4. Styles: group button, badge, popup, drag cues consistent with tokens/design system; run `npm run verify:fast`.

## Acceptance criteria

- Dragging a toolbar icon onto another groups them; group shows as one toolbar entry.
- Hovering a group shows a floating container above the toolbar with all member icons/buttons; moving pointer into it works; clicking runs the action.
- Groups can be renamed/ungrouped from context menu; drag reorder still works for individual icons and groups.
- Group state survives app restart; old toolbar order migrates without breakage.
- Plugin can register a group with multiple actions via documented API; disabling/uninstalling plugin removes its group; invalid registration throws a plugin error like existing actions.
- Unknown/disabled items inside a group are filtered cleanly.
- `PLUGIN_API.md` matches implementation.

## Risks and edge cases

- Grouping gesture vs reorder gesture ambiguity: center-zone grouping with clear visual feedback; verify dragging across long toolbars.
- Popup clipping at sidebar edge/top or bottom; clamp or flip.
- Right-click plugin action hide menu currently only for action buttons; ensure group members and group-level menu don't collide.
- `pluginRuntime.ts` denylist of plugin-facing APIs (line ~3324 list of allowed runtime surface) may need `registerGroup` added; check how `registerAction` is exposed in plugin API permission/sandbox list.
- Mobile/remote copies? `pluginRuntime.ts` is desktop-focused; check `src/remote` doesn't need parity unless shared (not part of this plan unless shared component renders toolbar).

## Verification

- Unit tests for grouping/migration helpers.
- `npm run verify:fast` (tsc, oxlint, vitest, check-ui, check-docs).
- Manual check with 2+ registered plugin actions: drag group, hover, click, reload persistence.

## Assumptions

- Hover opens the group popup; clicking the group button may also open it (recommended for touch/keyboard accessibility).
- Grouping applies to any toolbar item (built-ins and plugin actions); plugin API groups contain plugin actions.
