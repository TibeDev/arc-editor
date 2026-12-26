# Surfaces

Anatomy of each surface type, measured from the code on 2026-12-04. Copy the reference file's structure and classes; do not invent a new layout. Reference images live in `screens/` as `<surface>-<theme>-<wide|narrow>.png`.

## Editor-tab panel (Git, Plugins, Build)

Opens as an editor tab inside `.editor-pane`. Agents is a separate screen with the shared title bar and sidebar chrome.

| Part | Value |
| --- | --- |
| Header | 48 px tall (`.github-header`, `.plugin-header` uses `min-height: 48px`), padding `0 16px`, `--app-surface` background, 1 px `--app-border` bottom |
| Header content | Lucide icon (15 px, `--app-secondary`) + title at `--font-lg` weight 500, actions right-aligned as `IconButton`s with `--space-xs` to `--space-sm` gap |
| Body | `--app-canvas`, scrolls inside the panel (`overflow: auto` on the panel root), content column centered at max 760 px |
| Section gap | `--space-xl` (16 px) between groups, `--space-sm` inside a group |
| Narrow width | Header actions stay on one row; secondary text truncates with ellipsis; columns stack |

Reference: `src/components/GithubPanel/GithubPanel.tsx` and the nearest migrated primitives in `src/ui/`. For a list-plus-actions panel copy `src/components/PluginPanel/PluginPanel.tsx`. Screens: `screens/github-*.png`, `screens/plugins-*.png`, `screens/build-*.png`.

## Settings-like panel

A full-height `Dialog` with the `settings-dialog` class.

| Part | Value |
| --- | --- |
| Header | 56 px, padding `0 --space-lg 0 --space-xl`, title at `--font-lg` 500, search right (max 320 px) |
| Navigation | 208 px column, padding `--space-lg`, grouped labels at `--font-sm` muted |
| Content | padding `--space-2xl --space-3xl`, page max width 760 px |
| Row | `.settings-row`, min height 52 px, padding `--space-lg --space-xl`, label and description left, control right, `--space-2xl` gap |
| Section | title at `--font-md`, rows grouped in one bordered card |

Reference: `src/components/settings/SettingsPanel.tsx`. New settings follow `.claude/skills/arc-setting/SKILL.md`. Screens: `screens/settings-*.png`.

## Sidebar

| Part | Value |
| --- | --- |
| File explorer | 244 px default, 140 px minimum, heading 36 px |
| Tree row | 26 px tall, padding `0 8px`, `--space-sm` gap, 14 px icons |
| Agents sidebar | padding 16 px, `--space-xl` between blocks, search row 44 px, rows nested by project, inline row actions appear on hover; desktop adds settings top action, account footer, and a collapsed 30 px rail |
| Agents terminal dock | below the conversation beside the sidebar, 240 px default, visible header with close button and horizontal resizer |

References: `src/app/AppShell/FileExplorer.tsx` and `src/components/agents/AgentsWorkspace/AgentSidebar/AgentSidebar.tsx`. Screens: `screens/app-*.png`, `screens/agents-*.png`.

## Dialog

Use the `Dialog` primitive. Sizes: `sm` 360 px, `md` 460 px, `lg` 640 px.

| Part | Value |
| --- | --- |
| Header | padding `--space-xl --space-xl 0`, title `--font-xl` 600, description `--font-md` muted |
| Body | padding `--space-lg --space-xl` |
| Footer | right-aligned, `--space-sm` gap, padding `--space-md --space-xl --space-xl`; ghost Cancel first, then the one primary or danger action |
| Close | `IconButton` top-right |

References: `src/components/agents/AgentsWorkspace/AddProjectDialog.tsx` (simple form), `src/components/agents/AgentsWorkspace/ProviderInstallDialog/ProviderInstallDialog.tsx` (informational). Imperative confirmations from non-React code use `showArcDialog` in `src/lib/dialog.ts`.

## Menu and popover

`.ui-menu` on `--app-raised` with `--app-shadow-md`, radius `--radius-lg`, padding `--space-xs`, min width 180 px. Items are 26 px tall, padding `0 --space-md`, `--font-md`. Shortcuts right-aligned with `.ui-menu-shortcut`. Destructive items use `.is-danger` and come last after a separator. Keep `.context-menu` and `.arc-select-menu` class names.

Reference: the app context menu in the Render region of `src/App.tsx`, and `src/components/agents/common/AgentModelPicker.tsx` for a searchable popover.

## Toolbar

A row of `IconButton`s (15 px icons) with tooltips from `label`. Group related actions; separate groups with `--space-sm`. Do not mix heights. The app footer toolbar holds panel launchers; the sidebar header holds file actions.

## Empty state

`EmptyState` primitive: padding `--space-3xl --space-xl`, icon 20 px muted, title `--font-lg` 500, description `--font-md` max 52ch, one optional action. Use `compact` inside sidebars and cards. Error variant only for failed loads.

## List row

26 to 32 px tall, padding `0 --space-sm` to `0 --space-lg`, leading icon 14 px, text truncates with ellipsis, trailing meta in `--app-muted` `--font-sm`, row actions as small `IconButton`s that appear on hover and on focus-within. Selected rows use `--app-selected`; hover uses `--app-hover`.

## Form section

`Field` + `Input` or `Select`, one control per field, label `--font-md`, one hint or one error. Stack fields with `--space-lg`. Group related fields in a flat `Card`. Primary submit at the end, right-aligned in dialogs and left-aligned under the form in panels.
