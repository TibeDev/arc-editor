---
status: done
updated: 2026-12-04
---

> Archived 2026-12-04 after checking the code. The code is the source of truth; this plan is history.

# Agents Chats and Projects Redesign

Status: plan. No implementation applied.
Date: 2026-11-29.
Scope: the Agents tab in the Arc Editor desktop app.

## Goal

Bring the Agents tab's Projects and Chats sidebar up to the quality of the
Arc Mobile projects and chats panel. The desktop panel should feel like the
same product: same hierarchy, same row behavior, same search, same overflow
actions, and the same calm modern styling.

This is a UI and interaction refactor. Do not change agent APIs, thread data,
provider behavior, project storage, or the chat transcript behavior.

## Reference Sources

Use the mobile implementation as the source of truth for layout, copy, and
interaction:

- `arc-mobile/app/src/components/agents/AgentSidebar.tsx`
- `arc-mobile/app/src/components/agents/AgentsWorkspace.tsx`
- `arc-mobile/app/src/components/agents/AgentsWorkspace.css`
- `arc-mobile/plans/mobile-design.md`

Current desktop files to change:

- `src/components/agents/AgentSidebar.tsx`
- `src/components/agents/AgentsWorkspace.tsx`
- `src/components/agents/AgentsWorkspace.css`

Existing support files:

- `src/lib/dialog.ts` already provides `showArcDialog` and `showArcPrompt`.
- `src/components/agents/AgentStatusDot.tsx` stays as the row status marker.

## Current Desktop State

The desktop Agents sidebar works but is visibly older and denser than the
mobile panel.

Current behavior:

- Sidebar top only has a collapse icon.
- No search field.
- Chat rows expose Rename, Archive, and Delete as three small icon buttons.
- Delete and remove project use `window.confirm`.
- Add project path uses `window.prompt`.
- Section headers are 10px uppercase.
- Row text is 11px.
- Icon buttons are 22px.
- Empty conversation state has no primary action.
- Narrow layout has a separate `narrowSidebarOpen` state and an overlay show
  button that is not styled like the modern panel.
- Desktop and narrow behavior are split across `hideSidebar`, `showSidebar`,
  and `narrowSidebarOpen`, which makes the panel harder to reason about.

## Target Design

The panel should use the mobile visual language while keeping desktop
affordances.

### Panel structure

```
Workspace                         [collapse]
[ Search projects and chats          x ]
PROJECTS                         [+]
  project row
  project row
CHATS                            [+]
  chat row
  chat row
Archived (n)
```

- Sidebar background uses `--app-surface`.
- A one-pixel border on the right uses `--app-border`.
- An inset right highlight uses `--app-highlight`.
- Padding: 14px. Section gap: 16px.
- The panel remains resizable on desktop.
- The panel remains a full-width overlay drawer at narrow widths.
- On desktop, keep a visible way to reopen the panel when it is collapsed.
- On narrow layouts, a scrim closes the panel and a close control is visible.

### Search

- Full-width search field under the panel header.
- Height 44px.
- Magnifier icon on the left.
- Clear button on the right when there is a query.
- Placeholder: "Search projects and chats".
- Filters both Projects and Chats by case-insensitive name match.
- Show "No matches." in a section when a query has no results.
- Search is local state only. Do not add server-side search.

### Section headers

- "PROJECTS" and "CHATS" labels.
- 12px, weight 600, uppercase, letter spacing 0.07em.
- Color `--app-muted`.
- Add action is a 44px icon button with a 17px Plus icon.
- "New chat" stays disabled when an empty chat already exists.
- Keep the hint: "Send a message in your empty chat first."

### Rows

Rows use the mobile row language:

- Minimum height 48px.
- Font size 15px, weight 500.
- Color `--app-secondary`.
- Text truncates with ellipsis.
- Active row background `--app-selected`.
- Hover row background `--app-hover`.
- Rounded 6px.
- Status dot on chat rows.
- Worktree action on chat rows when a worktree exists.
- Project rows keep Open in editor, Trust, and Remove actions.

### Chat row actions

Replace the three visible icon buttons with one overflow menu:

- Rename.
- Archive or Unarchive.
- Delete, visually marked danger.

Behavior:

- Tapping the overflow opens a menu anchored to the row.
- Selecting an action closes the menu.
- Rename starts the existing inline rename input.
- Archive moves the chat to the Archived section.
- Delete uses `showArcDialog` and keeps the worktree warning when a worktree
  exists.
- The menu uses `role="menu"` and its actions use `role="menuitem"`.
- Escape and outside click close the menu.
- The overflow button is 44px with an accessible label "Chat actions".

### Project actions

Keep the existing project actions, but restyle and confirm them:

- Open in editor.
- Trust project when untrusted.
- Remove project using `showArcDialog`.
- The remove dialog warns that chats, transcripts, and worktree changes are
  deleted.

### Empty states

Use the mobile wording and add a primary action:

- No provider: "Enable a provider" plus a short explanation.
- Project selected, no chat: "Start a chat" plus a Start a chat button.
- No project: "Add a project to begin" plus an Add a project button.
- The primary button calls the same create-thread or add-project path as the
  sidebar actions.

### Add project

Desktop has two modes. Preserve both:

- `addProjectMode === "pick"`: keep the native folder picker through
  `store.addProject()`.
- `addProjectMode === "path"`: replace `window.prompt` with `showArcPrompt`
  using a placeholder like `/absolute/path/to/project` and an "Add" label.

Validation stays where it is today. Trim the path before calling the store.

### Archived section

- Keep the collapsed Archived toggle.
- Use the mobile 12px uppercase style and 44px hit area.
- Show the count.
- Empty text: "No archived chats."

### Narrow layout

Adopt the mobile drawer behavior:

- When the Agents workspace is 760px wide or narrower, the sidebar becomes an
  absolute full-width overlay.
- Show a scrim behind it.
- Show a "Workspace" header with a close X.
- Close the panel after selecting a project, opening a chat, or creating a
  chat.
- Keep the reopen control available when the panel is closed.

### Desktop layout

Keep the desktop resizable sidebar:

- Same modern styling as the narrow drawer.
- Header shows "Workspace" and a collapse button.
- Dragging the resizer below the minimum width collapses the panel.
- The reopen button remains when the panel is hidden.
- Use the existing `agentSidebarWidth` and `agentSidebarHidden` settings.
- Do not add new settings.

## Implementation Steps

### 1. Update `AgentSidebar.tsx`

- Add `Search` and `X` icons.
- Add `MoreHorizontal` for the chat overflow.
- Add local state for `query` and `menuId`.
- Add `visibleProjects` and `visibleChats` filtering.
- Add `confirmDeleteThread` using `showArcDialog`.
- Add `confirmRemoveProject` using `showArcDialog`.
- Add the search field under the panel header.
- Replace chat row action buttons with the overflow menu.
- Keep the inline rename input, but restyle it to the mobile values.
- Add the optional "Workspace" header and close control.
- Keep project action buttons, but update their icon sizes and touch targets.
- Add "No matches." handling for search.
- Keep the existing `hasEmptyChat` rule.

### 2. Update `AgentsWorkspace.tsx`

- Import `showArcPrompt`.
- Add an `addProject` helper using `showArcPrompt` for `"path"` mode.
- Pass it to `onAddProject`.
- Add the scrim for narrow layouts.
- Pass `onClose` to `AgentSidebar` when narrow.
- Close the panel after select, open, and new-chat actions on narrow.
- Add the empty-state primary action button using `Plus`.
- Keep the current desktop reopen button, but restyle it.
- Decide whether to adopt the mobile single `sidebarOpen` model or keep the
  current `narrowSidebarOpen` split. Prefer the mobile model if the reopen
  affordance stays intact.
- Do not remove the resizer on desktop.

### 3. Update `AgentsWorkspace.css`

Apply the mobile sidebar values:

- Sidebar padding 14px, gap 16px.
- Sidebar right inset highlight.
- Search field: 44px, 10px radius, input background, 16px input text.
- Section header: 12px, uppercase, 0.07em tracking.
- Icon buttons: 44px baseline with 44px icon glyph targets.
- Project and chat rows: 48px minimum height, 15px text, 6px radius.
- Row gap 3px.
- Status icon 12px.
- Rename input: 48px height, 16px text, input background.
- Empty hints: 13px.
- Archived toggle: 12px, 44px hit area.
- Row menu: raised surface, 10px radius, 180px min width, 44px items.
- Scrim: black at 50% over the workspace.
- Narrow overlay: full-width absolute sidebar with no right border.
- Reopen button: modern surface, border, 6px radius, visible focus.
- Empty conversation: 32px icon, larger heading, 13-15px body, primary action.

Keep the existing responsive breakpoints at 760, 520, and 420px. Do not add new
breakpoints unless a concrete layout bug requires it.

### 4. Desktop-specific decisions

- Keep the desktop resizer and width persistence.
- Keep the desktop collapse and reopen controls.
- Use the same row and search styling on desktop and narrow layouts.
- Do not copy mobile-only bottom navigation behavior into the Agents tab.
- Do not hide the sidebar by default on desktop just to match mobile.

## Copy

Use the mobile strings where they fit:

- "Search projects and chats"
- "No matches."
- "Add a project to begin."
- "No chats yet."
- "No chats here."
- "No archived chats."
- "Send a message in your empty chat first."
- "Start a chat"
- "Add a project"
- "Chat actions"
- "Rename chat"
- "Archive chat" / "Unarchive chat"
- "Delete chat"

Destructive dialog copy:

- Delete chat: `Delete "<title>"?` or the worktree variant with the warning.
- Remove project: `Remove <name> from Arc? Its chats, transcripts, and worktree changes will be deleted.`

## Accessibility

- Search input has an accessible label.
- Clear search has an accessible label.
- Overflow menus use menu semantics and close on Escape.
- Icon actions have labels, not only `title` tooltips.
- Focus-visible rings are not removed.
- The active project and chat rows remain programmatically distinguishable
  through `aria-current` where appropriate.
- The narrow drawer close control has an accessible label.
- Do not rely on hover to expose the overflow button; it must be visible or
  reachable by keyboard at all times.

## Out of Scope

- No agent API changes.
- No store changes except none are expected.
- No transcript, composer, model picker, or approval card redesign.
- No provider management changes.
- No new settings.
- No project or chat data migration.
- No removal of the desktop resizable sidebar.
- No changes to the chat rename flow outside the sidebar unless required by an
  existing shared component.

## Acceptance Criteria

- The Agents sidebar visually matches the mobile projects and chats panel:
  search field, section headers, row height, typography, spacing, and colors.
- Chat actions live in an overflow menu, not three inline icons.
- Delete chat and remove project use `showArcDialog`, not `window.confirm`.
- Add project path uses `showArcPrompt`, not `window.prompt`.
- Search filters projects and chats and reports no matches.
- The Archived section still works.
- The empty conversation state has a working primary action.
- Desktop still has a resizable, collapsible sidebar and a reopen control.
- Narrow layouts use a scrim, close control, and auto-close after navigation.
- Keyboard navigation and focus states work.
- Existing agent functionality and data are unchanged.

## Verification

- Open Agents with no project: confirm the Add a project action.
- Add a project with the picker and with path mode.
- Create a chat, send a message, then confirm New chat is disabled.
- Open the chat overflow menu with mouse and keyboard.
- Rename, archive, unarchive, and delete a chat.
- Remove a project and confirm the warning.
- Search for a project, a chat, and a missing term.
- Resize the sidebar below minimum and reopen it.
- Shrink the Agents workspace under 760px and verify the drawer, scrim, and
  close behavior.
- Check focus rings, Escape handling, and screen-reader labels.
- Run the project's lint, typecheck, and build commands if they exist.

## Risks

- Replacing inline chat actions with an overflow menu adds one tap to rename,
  archive, and delete. This matches mobile and reduces clutter.
- The mobile rows are larger than the current desktop rows. Confirm the desktop
  sidebar still fits a useful number of projects and chats at default width.
- Changing the narrow sidebar state model can regress the reopen path. Keep the
  desktop reopen button and test both directions.
- `window.confirm` and `window.prompt` removal changes dialog presentation, not
  behavior. Verify the returned values still gate the same store actions.
