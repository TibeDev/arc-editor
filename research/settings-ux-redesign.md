# Settings UX research and redesign

Status: research and proposal. No code changed.

Scope: spacing, layout, settings order, and navigation in `SettingsPanel.tsx` / `SettingsPanel.css`. The intent is to keep the dialog shell and fix the structure inside it.

## Short answer

The settings screen has three separate problems that reinforce each other:

1. **Navigation is two systems at once.** A category list that also expands into a section table of contents. Clicking a category both navigates and toggles, and the subnav does not track where you are.
2. **There is no page identity.** The dialog header is hidden, so there is no visible title, no global settings search, and the close button floats over the scrolling content.
3. **Rows do not share a rhythm or a shape.** Toggles, fields, sliders, theme cards, and provider cards each have their own height, margin, radius, and border rules. The eye cannot scan a column.

The highest-value change is a **flat one-level sidebar, one page per category, a real header with global search, and one grouped-row pattern** for every setting. That also matches how mature desktop settings surfaces work (Windows `SettingsCard`, macOS System Settings sidebar) while avoiding their known failure: search that only matches category names.

Phase 1 (header + flat nav + corrected order + reset confirmation) is the smallest change with the largest perceived improvement. Search is Phase 3 but is the biggest functional win.

---

## What exists today

Entry point: `SettingsPanel` renders a `Dialog` (`src/ui/Dialog.tsx`) at `size="lg"` with the `settings-dialog` class. The dialog is `1080 x 820` (`src/components/SettingsPanel.css:756-760`) and hides its own header (`:762-764`), so the "Settings" title only exists for assistive technology.

Structure:

- 232px sidebar with a category search, a category list, expandable section lists, and a reset button.
- One scrolling content area with a maximum width of 820px and `24px 32px 32px` padding.
- All settings are inline JSX, rendered conditionally by `activeCategory`.
- Two local render helpers only: `toggle()` and `transparency()`. Every other setting repeats its own markup.
- `FontFamilySetting` and `PluginConfigField` are the only extracted row components.

Relevant state:

- `activeCategory` is persisted in `localStorage` (`arc.settings.category`).
- `expandedCategories` holds the sections expanded under a category.
- `categorySearch` filters category labels/descriptions and can auto-switch the active category.
- `themeSearch` filters color themes.
- The content div is keyed by `activeCategory` (`SettingsPanel.tsx:427`), so every category switch remounts the page.

---

## Findings

### 1. Information architecture

1. **Typography is split across three places.** Interface font and app zoom live in `Fonts & Typography`; editor font, editor size, and line height also live there; terminal font and size live there too. Terminal's own category holds cursor, scrollback, padding, and selection. The user has to remember which of three categories owns a type control.
2. **Terminal is also split.** Font and size are under `Fonts & Typography`; cursor/scrollback/padding/selection under `Terminal`; the default terminal agent under `AI`.
3. **AI section order is wrong.** The nav metadata lists `Terminal agent` before `Agents` (`SettingsPanel.tsx:23`), but the page renders `Agents` first and `Terminal agent` second (`:522` and `:545`). The subnav order does not match the content order.
4. **Appearance is buried.** It is third, behind Editor and the artificial `Fonts & Typography` category, even though theme/appearance is the most exploratory destination in a settings screen.
5. **Single-item categories.** `Files` contains one toggle. `Notifications` contains one group. That is not fatal, but their placement should be deliberate, not leftover order.
6. **No General/About.** Version information lives inside Updates. There is no home for app identity, links, or reset. Microsoft's guidance puts About at the bottom; a dedicated About category would add nav weight, so keeping version in Updates is acceptable for now.
7. **Naming drifts.** `Files` contains `File viewer`; `AI` contains both `Terminal agent` and `Agents`; `Fonts & Typography` is the only title with an ampersand and is the longest label. `Remote Development` is long for a 232px column.
8. **Plugin settings are unbounded.** Each plugin contribution becomes its own nav section under one `Plugins` category. Search and grouping currently ignore them.

### 2. Navigation behavior

9. **A category click does two jobs.** It sets the active category and toggles expansion (`SettingsPanel.tsx:397-405`). Clicking the already-active category collapses its subnav, removing the only in-page navigation. Users cannot tell whether a click will navigate or collapse.
10. **The subnav is a table of contents that cannot show position.** It jumps to section anchors but never updates on scroll, so no subnav item is ever marked active (`:409-419`). It also disappears when the category collapses.
11. **Search is category-only and jumps while typing.** It matches only label and description (`:264-268`, `:380-390`), then auto-selects the first match as you type. Searching `autocomplete`, `zoom`, `port`, or `line height` finds nothing. This is the exact failure mode criticized in macOS System Settings: searching a pane name works, searching the control you want does not.
12. **The dialog opens with focus on Close.** `Dialog.firstFocusable()` takes the first button in DOM order, which is the close button (`SettingsPanel.tsx:362`). The first thing a keyboard user hits is the exit.
13. **No visible page title or breadcrumb.** The content area is labelled only by `aria-label={selectedCategory.label}`. Sighted users get context only from the small sidebar highlight.
14. **Good:** the active category persists across opens, and mobile gets a drawer with a scrim. Keep both.
15. **Bad:** only one category is expanded by default, so the nav height and density jump when the category changes.

### 3. Layout and spacing

16. **The header is deliberately removed** (`SettingsPanel.css:762-764`). That removes the natural place for a title, search, and close.
17. **The close button is absolutely positioned at `8px / 8px`** (`:6-30`) over the scrolling content. It is always visible but can overlap the first row, and it is the first focus target.
18. **Horizontal rhythm is inconsistent.** Sidebar padding is `16px 12px`; content padding is `24px 32px 32px`; content max width is 820 inside roughly 848px of main width. The left edge of the content does not align with anything in the nav, and the right side has a different visual margin than the left.
19. **Vertical rhythm has three different units for one concept.** A toggle row is `min-height: 56px; padding: 12px 0`; a field is `32px` control with `margin: 16px 0`; a note is `margin: 8px 0`; a section is `padding: 16px 0 8px`. Section title margin is `4px`. The same "one setting" occupies different heights depending on control type.
20. **Section headings are smaller than their content in Arc Modern.** The base heading is `--font-md` (12px) muted (`SettingsPanel.css:260-265`); Arc Modern raises it to `--font-lg` (13px), but row labels are also 13px weight 500 (`src/styles/app-themes.css:271-289`). The heading loses hierarchy.
21. **Radii are mixed on one screen.** Inputs and search use `--radius-xl` (8px); selects get `--radius-xs` (3px) via an `.app-shell` override (`src/ui/Select.css:123-155`); theme cards are `--radius-xs`; provider cards use `--radius-md`; nav rows use `--radius-sm`. The final override block (`SettingsPanel.css:519-554`) forces most settings controls to 3px, fighting the design system default of 4px for controls, 6px for cards, and 8px for dialogs.
22. **Control borders are transparent at rest** (`SettingsPanel.css:558-570`). Text inputs and selects rely on background contrast alone. On glass or low-contrast themes they disappear until hover/focus.
23. **Legacy color tokens are still used in feature CSS.** The provider card uses `--line`, `--panel`, `--accent`, `--text`, and `--muted` with fallbacks (`SettingsPanel.css:690-754`). `DESIGN_SYSTEM.md` says legacy variables are not allowed in app chrome.
24. **There are three sources of settings CSS.** Base `.settings-*` rules in `src/styles/styles.css:911-1032`, component rules in `SettingsPanel.css`, and theme-specific overrides in `src/styles/app-themes.css:210-370`. Fixing spacing in one file is not enough; overrides win in a different file.
25. **Sliders and toggles look unrelated.** Sliders are a 4px track with a 12px thumb inside a grid field; toggles are a 34x20 switch in a 56px flex row. The label/value alignment differs.
26. **No sticky context.** On Editor and Appearance, scrolling past the first section removes the only visible clue about which page you are on.
27. **Mobile is a drawer with the same missing header.** The breakpoint at 860px is reasonable, but the mobile bar shows only the current category and a menu icon; search and close still sit in awkward places.

### 4. State and correctness

28. **Remounting resets drafts.** `key={activeCategory}` destroys `FontFamilySetting`'s custom font draft and `PluginConfigField`'s JSON draft on category switch (`SettingsPanel.tsx:427`).
29. **Smooth scrolling ignores reduced motion.** `scrollIntoView({ behavior: "smooth" })` plus `setTimeout(..., 0)` (`:356-358`, `:410-416`) is a timing hack and does not respect `prefers-reduced-motion`.
30. **Reset is immediate and unconfirmed.** The sidebar button calls `onChange({ ...DEFAULT_SETTINGS })` (`:424`). It is a full-width row at the bottom of the nav and is easy to hit by mistake. This is a data-loss action with no confirmation.
31. **No save feedback.** Settings apply immediately, which is correct, but there is no acknowledgement. Optional; not required for the redesign.

---

## Research references

- **Microsoft, Guidelines for app settings (WinUI).** Settings should be grouped in a single scrollable column with a constrained width (~1000-1100px), related settings under section headers, and one `SettingsCard` per setting with header, optional description, optional icon, and an action aligned to the right. Keep groups to about four or five settings. Explain disabled controls. Apply changes immediately. Put About at the bottom. Source: https://learn.microsoft.com/en-us/windows/apps/design/app-settings/guidelines-for-app-settings
- **Settings search UX guide (2026).** Fix the information architecture before adding search. Search must match control names, descriptions, categories, actions, and approved synonyms; show category and description beside each result; send the user to the exact control and highlight it; support keyboard; provide a real zero-result state; never change a setting from a result. Source: https://setting.page/settings-search-ux-preferences-findability-guide
- **macOS System Settings critiques.** The sidebar layout is accepted; the recurring complaints are buried panes and search that matches labels but not control content. That is a warning against the current two-level nav plus category-only search. Sources: https://mjtsai.com/blog/2022/06/08/system-settings and https://www.reddit.com/r/MacOS/comments/1j08oj9/system_settings_is_an_epitome_of_modern_apple/
- **House design system.** `DESIGN_SYSTEM.md` already prescribes a 4px spacing rhythm, control heights of 28/32/36, radius scales, `--app-*` tokens, and `Field`/`Card`/`Select` primitives. The redesign is mostly applying the existing contract, not inventing a new one.

---

## Proposed design

### Direction

Keep the modal dialog. Do not add a router or move settings to a full editor tab in this pass. The dialog is large enough; the problem is inside it.

Replace the current three-part nav (search, category, expandable section list) with:

1. A 56px dialog header: `Settings` title, global search, close.
2. A flat 208px sidebar of categories with optional group captions.
3. One page per category: page title, one-line description, grouped setting cards.
4. A single row pattern for every control.
5. Reset at the bottom of the sidebar, behind a confirmation dialog.

```
+------------------------------------------------------------------+
| Settings            [ Search settings... ]              [ x ]   |
+---------------------+--------------------------------------------+
| Personalize         |  Appearance                                |
|  Appearance    (>)  |  Theme, colors, and app surfaces.          |
|  Editor             |                                            |
|  Terminal           |  Theme                                     |
| Workspace           |  +--------------------------------------+  |
|  Agents             |  | App theme          [ Arc ... v ]     |  |
|  Files              |  | Color theme        [ Theme Maker ]   |  |
|  Remote             |  +--------------------------------------+  |
| Application         |                                            |
|  Notifications      |  Interface                                 |
|  Updates            |  +--------------------------------------+  |
|  Plugins            |  | Interface font    [ Allo ... v ]     |  |
|                     |  | App zoom           [ ----o---- ] 100%|  |
|                     |  +--------------------------------------+  |
| Reset all settings  |                                            |
+---------------------+--------------------------------------------+
```

### Category order

Proposed order, with the reason:

| # | Category | Sections | Why here |
| --- | --- | --- | --- |
| 1 | Appearance | Theme, Interface, Effects, Background | Broadest visual destination; merges interface typography and app zoom |
| 2 | Editor | Typography, Display, Editing, Formatting | Primary work surface; owns editor font at last |
| 3 | Terminal | Appearance, Behavior | Owns terminal font at last |
| 4 | AI | Agents, Terminal agent | Agent providers are the main AI surface, so they go first |
| 5 | Files | Explorer | Single setting today, room to grow |
| 6 | Remote | Server, Tailscale | Lower frequency, still workspace-level |
| 7 | Notifications | Behavior | App behavior |
| 8 | Updates | Version and channel, Automatic updates | App lifecycle |
| 9 | Plugins | Contributed cards | Extension surface, last |

Optional group captions, sentence case, 11px muted, non-interactive:

- **Personalize:** Appearance, Editor, Terminal
- **Workspace:** AI, Files, Remote
- **Application:** Notifications, Updates, Plugins

This removes `Fonts & Typography` as a category. The interface font moves to Appearance, the editor font to Editor, and the terminal font to Terminal. No setting appears in two categories.

Also fix the AI page so the section order matches the nav: **Agents** first, **Terminal agent** second.

### Page and row specification

Use tokens only. Numbers below are the target values; they map to the existing scale.

| Element | Value |
| --- | --- |
| Dialog | `min(1120px, 96vw)` wide, `min(840px, calc(100vh - 48px))` tall |
| Header | 56px, `padding: 0 12px 0 16px`, 1px bottom border |
| Header title | 13px, weight 500, `--app-text` |
| Header search | fills available space, max 320px, 32px high, `--radius-sm` |
| Sidebar | 208px, `padding: 12px`, 1px right border, `--app-surface` base |
| Nav group caption | 11px, 500, `--app-muted`, `margin: 16px 8px 4px` |
| Nav row | 32px, `padding: 0 10px`, `--radius-sm`, gap 8; active: `--app-selected` background + `--app-text` |
| Sidebar reset | separated by top border, 32px row, `--app-error` on hover |
| Content padding | `24px 32px 40px` |
| Content column | max 760px, centered in the remaining width |
| Page title | 20px, 500, `--leading-tight`, margin 0 0 4px |
| Page description | 13px, 400, `--app-muted`, margin 0 0 24px |
| Section heading | 12px, 500, `--app-secondary`, margin 0 0 8px |
| Section gap | 32px |
| Card | 1px `--app-border`, `--radius-lg`, `--app-surface` or raised 35%, `overflow: hidden` |
| Row | min-height 52px, `padding: 12px 16px`, grid `1fr auto`, gap 24, center |
| Row divider | `border-top: 1px` on `row + row`, `color-mix(--app-border 70%, transparent)` |
| Row label | 13px, 500, `--app-text` |
| Row description | 12px, 400, `--app-muted`, `--leading-normal`, max 60ch |
| Control column | 220-240px for Select/Input; intrinsic for toggle |
| Control height | 32px (`--control-height-md`), consistent for input, select, button |
| Control radius | `--radius-sm` for inputs/selects/buttons; `--radius-lg` for cards |
| Slider | full-width track 4px, thumb 12px, value right-aligned, tabular numbers |
| Focus | 1px `--app-focus-ring`, offset 1px |

Rows that need more than one control (font preset + custom family + preview, theme grid, background image, plugin JSON) use a **wide row**: label block on top, controls below, `padding: 16px`. Do not force composite settings into the right-hand control column.

Group rows into cards. Keep each card to about 4-6 rows; split Editor into the four sections above so no card becomes a wall of toggles.

### Navigation behavior

- Flat category list. No chevrons, no expansion, no section subnav.
- Clicking a category always navigates to the top of its page.
- Active category uses a solid selected background and normal text color. One indicator only.
- Optional later: if a page grows beyond four sections, add a horizontally scrollable sticky section strip below the page header with scroll-spy. Do not build it in Phase 1.
- Persist the active category. Migrate the old stored value `typography`: `typography` → `appearance` (or `editor`, if the last section was editor code). Simplest: map `typography` to `appearance`.
- Mobile (<860px): keep the header with title and search, and keep the drawer for categories. The drawer trigger shows the current category. Close stays in the header, not over the content.

### Search behavior

Place search in the header, not the sidebar. Placeholder: `Search settings`.

- Match setting labels, descriptions, section labels, category labels, and a small synonym list (`dark mode` → Appearance/Theme, `font` → Editor/Typography and Terminal/Appearance, `autocomplete` → Editor/Editing, `hidden files` → Files, `port` → Remote/Server).
- Results are a flat list under the header. Each result shows the setting label, then `Category / Section` in muted text, and the description if present.
- Selecting a result: set the category, scroll the row into view, focus the control, and flash the row background for ~1.2s. Do not change the value.
- Keyboard: `Ctrl/Cmd+F` focuses search; `Escape` clears it; `ArrowUp/Down` moves through results; `Enter` selects.
- Empty state: `No settings match "query".` plus a short list of category links. No bare empty panel.
- Do not auto-switch the category while typing. That is the current problem.
- Include plugin-contributed settings in the index at runtime.

**Index implementation:** smallest workable approach is a static `SETTINGS_INDEX` array in `SettingsPanel.tsx`:

```ts
type SettingsIndexEntry = {
  id: string;
  label: string;
  description?: string;
  category: SettingsCategory;
  section: string;
  keywords?: string[];
};
```

Every row gets `id={entry.id}` and a `data-setting-id`. The risk is label drift between JSX and the index. Mitigate with a dev-only assertion in `useEffect` that every rendered `[data-setting-id]` exists in the index, or by moving row labels into shared constants used by both. Do not build a full schema-driven settings renderer for this.

### Reset

- Move reset to the bottom of the sidebar, visually separated by a top border.
- Label: `Reset all settings` with a subtle error-colored hover/focus, not a permanent red block.
- Click opens a `Dialog`: title `Reset all settings?`, description `Every setting returns to its default. This cannot be undone.`, footer `Cancel` / danger `Reset everything`.
- Keep `onChange({ ...DEFAULT_SETTINGS })` as the confirmed action.

### What to delete

- `ChevronRight` import, `expandedCategories`, `sectionsForCategory`, `scrollToSection`, `navOpen` section expansion, and the nav `settings-search`.
- `.settings-subnav*`, `.settings-nav-chevron`, `.settings-nav-empty` (replaced by header search empty state), and the nav `.settings-search` styles.
- Duplicate `.settings-section`, `.setting-toggle`, `.setting-field`, `.setting-note`, and range styles from `src/styles/styles.css` after moving the authoritative versions into `SettingsPanel.css`.
- The `.app-shell` radius/border override block in `SettingsPanel.css:519-610`.
- The settings-specific visual overrides in `src/styles/app-themes.css:210-370` once tokens and the new rows cover Arc Modern. Keep theme tokens, not per-component patches.
- Legacy token fallbacks in `.settings-provider-card`. Use `--app-*` and the existing `Button`/`Card` primitives.

Keep:

- `.settings-scroll` because `ThemeColorPicker.tsx:54` uses it to find its scroll container. Either keep the class or update that selector to `.settings-scroll, .theme-controls, .ui-dialog-body`.
- `.settings-close` because `ThemeMaker.tsx:97` reuses it. Style it as a normal `IconButton` wrapper instead of re-implementing a button.

---

## Implementation phases

### Phase 1 — Structure (highest impact, smallest diff)

1. Add the visible header with title, search placeholder, and close.
2. Replace the expandable nav with a flat list and optional group captions.
3. Reorder categories; delete `Fonts & Typography`; move the interface/editor/terminal type controls into their new homes.
4. Add the page title and description to the content area.
5. Fix the AI section order.
6. Move reset to the sidebar bottom and add the confirmation dialog.
7. Keep the existing row markup and CSS for this phase so the diff stays reviewable.

Files: `src/components/SettingsPanel.tsx`, `src/components/SettingsPanel.css`, small `src/styles/styles.css` removal.

### Phase 2 — Row and spacing system

1. Add a local `SettingRow` component in `SettingsPanel.tsx` (not `src/ui` until a second surface needs it).
2. Wrap sections in settings cards.
3. Replace per-element margins with row padding and dividers.
4. Normalize control heights, radii, borders, and focus.
5. Convert font, theme, background, and plugin JSON settings to wide rows.
6. Delete the legacy CSS and Arc Modern patches.

Files: `SettingsPanel.tsx`, `SettingsPanel.css`, `app-themes.css`, `styles.css`, `src/ui/Select.css`.

### Phase 3 — Search

1. Add `SETTINGS_INDEX` plus synonyms.
2. Add the result list, keyboard handling, jump, focus, and highlight.
3. Add plugin settings to the index.
4. Add the dev-only index/row assertion.
5. Add the zero-result state.

Files: `SettingsPanel.tsx`, `SettingsPanel.css`.

### Phase 4 — Cleanup and verification

1. Update `DESIGN_SYSTEM.md` migration status and primitive catalog if a settings row primitive is promoted.
2. Run `npm run check:ui`, `npm run build`, and manual checks.
3. Update the UI gallery if a new primitive is added.

### Out of scope (do not build now)

- Schema-driven rendering for every setting.
- A settings router or full-page settings surface.
- Per-setting reset buttons.
- Animated page transitions.
- Theme preview thumbnails.
- A command palette inside settings.

---

## Acceptance checklist

- The dialog shows `Settings`, a search field, and close at the top at all widths.
- The sidebar has one level. No chevrons, no expandable sections, no scroll-anchor subnav.
- Active category is obvious at a glance, and only one item is active.
- Category order matches the table above, and AI section order matches the nav.
- Interface font, editor font, and terminal font each appear exactly once, in Appearance, Editor, and Terminal.
- Every setting is a row with a label and optional description; notes are not used as a substitute for a description.
- Toggle, select, input, and slider rows share the same height, gap, divider, and label alignment.
- Controls have a visible border at rest and a visible focus ring.
- One radius per control class. No 3px control overrides in settings.
- Reset is not applied until confirmed.
- Search finds `autocomplete`, `zoom`, `port`, `hidden files`, and `dark mode`, and lands on the control, not the top of a category.
- Keyboard: focus enters at search (or the active nav item), Tab follows header → nav → content, Escape closes, result navigation works.
- Reduced motion disables smooth scroll and highlight animation.
- Checked at 1080px, 860px, and 720px; Arc Modern, default dark, and a light theme; glass on and off.
- `npm run check:ui` and `npm run build` pass.

---

## Risks and open questions

1. **Search index drift.** Static labels can go stale. Mitigation: shared label constants or the dev assertion. A full schema refactor is not worth it yet.
2. **Muscle memory.** Moving typography controls changes where existing users look. The settings are being placed where they conceptually belong, and the old stored category `typography` needs an explicit fallback.
3. **Long pages.** Editor and Appearance are long. Phase 1 can live without section navigation; if it still feels lost, add the sticky section strip later rather than restoring the two-level sidebar.
4. **Plugin weight.** Many plugins could make the Plugins page and index large. Keep plugin settings in one page with a card per plugin; search results show `Plugins / <Plugin name>`.
5. **Dialog vs full page.** A full-window settings page would give more room, but it is a larger change and loses the modal context. Keep the dialog for now.
