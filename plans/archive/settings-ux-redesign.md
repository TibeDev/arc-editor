---
status: done
updated: 2026-12-04
---

> Archived 2026-12-04 after checking the code. The code is the source of truth; this plan is history.

# Settings UX redesign

Status: implementation plan. Research: `research/settings-ux-redesign.md`.

## Goal

Make Settings easy to scan and navigate. One flat category list, one page per category, one row pattern for every setting, global search that lands on the control, and a reset action that asks first.

User-visible result:

- Header with `Settings`, search, and close.
- Flat 208px sidebar with three captions: Personalize, Workspace, Application.
- Nine categories in task order: Appearance, Editor, Terminal, AI, Files, Remote, Notifications, Updates, Plugins.
- Every page has a title, one-line description, and grouped cards of rows.
- Toggles, selects, inputs, and sliders share height, spacing, dividers, and label alignment.
- Search finds control names, not only category names.
- Reset all settings opens a confirmation dialog.

## Non-goals

- No router, full-page settings surface, or new editor tab.
- No schema-driven settings renderer.
- No per-setting reset.
- No page transitions.
- No theme thumbnails.
- No command palette inside Settings.
- No changes to setting behavior or defaults, except the stored-category migration and the new default category.

## Confirmed requirements

1. Keep the existing `Dialog` shell and `SettingsPanel` props.
2. Keep immediate-apply behavior. Settings still call `onChange` as they do now.
3. Keep plugin-contributed settings.
4. Keep mobile drawer behavior below 860px.
5. Use `DESIGN_SYSTEM.md` tokens and `src/ui` primitives.
6. Keep the app buildable with `npm run build` and the UI ratchet green with `npm run check:ui`.

## Current findings

Source of truth: `research/settings-ux-redesign.md`. Summary:

- Navigation is two systems: category buttons both navigate and expand, while subnav items jump to sections without scroll-spy.
- The dialog header is hidden. There is no visible page title and no global search.
- The close button is absolutely positioned over the scrolling content and receives initial focus.
- Search only matches category labels and descriptions. It auto-switches category while typing.
- Row types use different heights, margins, radii, borders, and color tokens. Three CSS files own settings styles.
- AI nav order is `Terminal agent` before `Agents`; the page renders the reverse.
- Reset writes `DEFAULT_SETTINGS` immediately with no confirmation.
- `key={activeCategory}` remounts pages and drops local drafts in `FontFamilySetting` and `PluginConfigField`.
- Typography is split across a `Fonts & Typography` category, Terminal, and Appearance.

## Architecture

All work stays in:

- `src/components/SettingsPanel.tsx`
- `src/components/SettingsPanel.css`
- `src/styles/styles.css` (delete unused legacy settings rules)
- `src/styles/app-themes.css` (delete settings-specific Arc Modern patches)
- `src/ui/Select.css` (replace settings select overrides)
- `DESIGN_SYSTEM.md` only if a new primitive is promoted (it is not planned)

`SettingsPanel.tsx` gets local components. Do not promote them to `src/ui` in this change:

- `SettingsPage`: page title, description, children.
- `SettingsSection`: section heading and card wrapper.
- `SettingRow`: grid row with label, optional description, control, optional wide layout. Accepts `id` and writes `data-setting-id`.
- `SettingToggleRow`: label row for a checkbox switch. Entire row is clickable.
- `SettingSlider`: `SettingRow` plus a range input and value output.

Keep existing `FontFamilySetting`, `PluginConfigField`, `transparency` logic, remote handlers, and update handlers. Rewrite their outer markup to use the row components.

### Category model

Replace `settingsCategories` and `SettingsCategory` with:

```ts
type SettingsCategoryId =
  | "appearance"
  | "editor"
  | "terminal"
  | "ai"
  | "files"
  | "remote"
  | "notifications"
  | "updates"
  | "plugins";

type SettingsCategoryDefinition = {
  id: SettingsCategoryId;
  label: string;
  description: string;
};

const SETTINGS_NAV_GROUPS: { label: string; categories: SettingsCategoryId[] }[] = [
  { label: "Personalize", categories: ["appearance", "editor", "terminal"] },
  { label: "Workspace", categories: ["ai", "files", "remote"] },
  { label: "Application", categories: ["notifications", "updates", "plugins"] },
];
```

Remove `sections` from category definitions. Section labels live in `SETTINGS_INDEX` for search.

Category copy:

| Category | Label | Description |
| --- | --- | --- |
| appearance | Appearance | Theme, colors, and app surfaces. |
| editor | Editor | Code display, editing, and formatting. |
| terminal | Terminal | Terminal appearance and behavior. |
| ai | AI | Agent providers and the default terminal agent. |
| files | Files | File viewer behavior. |
| remote | Remote | Remote server and Tailscale access. |
| notifications | Notifications | In-app status messages and plugin toasts. |
| updates | Updates | Release channel and automatic updates. |
| plugins | Plugins | Settings contributed by installed plugins. |

### Storage migration

`arc.settings.category` changes meaning:

- `typography` maps to `appearance`.
- Unknown or missing values fall back to `appearance`.
- Existing `editor` and all other valid ids stay as stored.

`readSettingsCategory()` must validate against the new id list after mapping.

### Search index

Add:

```ts
type SettingsIndexEntry = {
  id: string;
  label: string;
  description?: string;
  category: SettingsCategoryId;
  section: string;
  keywords?: string[];
  when?: (settings: AppSettings) => boolean;
};
```

Rules:

- One entry per searchable row or composite block.
- `id` is the row's `data-setting-id`. Prefer the setting key, for example `autocomplete`, `zoomLevel`, `remotePort`.
- Composite rows use one stable id and a descriptive label: `selectedTheme` for `Color theme`, `editorBackgroundImage` for `App background`, `agentEnabledProviderIds` for `Agent providers`, `remoteVersion` for `Version and channel`.
- `when` hides conditional rows while they are not rendered. Examples: glass ranges when `editorGlassEnabled` is false, notification duration when auto-dismiss is off, custom agent command when `agentCli` is not `custom`, background sliders when no image is set or glass is on.
- Plugin entries are generated at render time from `pluginConfigurations`. `category: "plugins"`, `section: contribution.title`, `label: key`, `description: property.description`, and keywords include `pluginName`.

Index rows for:

| Category / section | IDs |
| --- | --- |
| Appearance / Theme | `appTheme`, `selectedTheme` |
| Appearance / Interface | `interfaceFontFamily`, `zoomLevel`, `titleBarEnabled` |
| Appearance / Effects | `editorGlassEnabled`, `nativeBackgroundBlurEnabled`, `glassAppTransparency`, `glassSidebarTransparency`, `editorGlassTransparency`, `glassTabsTransparency`, `glassTerminalTransparency`, `glassFloatingTransparency`, `glassControlsTransparency` |
| Appearance / Background | `editorBackgroundImage`, `editorBackgroundTransparency`, `editorBackgroundBlur` |
| Editor / Typography | `fontFamily`, `fontSize`, `lineHeight` |
| Editor / Display | `lineNumbers`, `indentGuides`, `activeLine`, `wordWrap` |
| Editor / Editing | `autocomplete`, `autoCloseBrackets`, `bracketMatching`, `autoIndent`, `tabSize` |
| Editor / Formatting | `prettierOnSave` |
| Terminal / Appearance | `terminalFontFamily`, `terminalFontSize`, `terminalCursorStyle`, `terminalSelectionColor` |
| Terminal / Behavior | `terminalShowTitle`, `terminalScrollback`, `terminalPadding` |
| AI / Agents | `agentEnabledProviderIds` |
| AI / Terminal agent | `agentCli`, `agentCommand` |
| Files / Explorer | `showHiddenFiles` |
| Remote / Server | `remotePort`, `remoteAutoStart` |
| Remote / Tailscale | `remoteTailscale` |
| Notifications / Behavior | `notificationsEnabled`, `notificationAutoDismiss`, `notificationDuration` |
| Updates / Version and channel | `updateChannel`, `remoteVersion` |
| Updates / Automatic updates | `autoCheckUpdates`, `autoInstallUpdates`, `updateAvailable` |

Synonym examples:

- `dark mode` → `appTheme`, `selectedTheme`
- `font`, `typeface` → font rows
- `autocomplete`, `intellisense`, `completion` → `autocomplete`
- `hidden files`, `dotfiles` → `showHiddenFiles`
- `port`, `remote server` → `remotePort`
- `glass`, `transparency`, `blur` → effects rows
- `wallpaper`, `background image` → `editorBackgroundImage`
- `agent`, `provider`, `claude`, `codex`, `opencode` → AI rows
- `format`, `prettier` → `prettierOnSave`
- `tab`, `indent` → `tabSize`
- `zoom` → `zoomLevel`

Add a dev-only effect that compares rendered `[data-setting-id]` nodes with the index and logs a warning for ids present in one and absent from the other. Do not fail production.

### Search behavior

State:

```ts
const [searchQuery, setSearchQuery] = useState("");
const [searchOpen, setSearchOpen] = useState(false);
const [activeResult, setActiveResult] = useState(0);
const [pendingJump, setPendingJump] = useState<string | null>(null);
const [highlightedSetting, setHighlightedSetting] = useState<string | null>(null);
```

Matching:

- Lowercase, trim, split on whitespace.
- Every token must appear in the combined haystack: label, description, category label, section label, keywords.
- Filter with `entry.when?.(settings) !== false`.
- Do not switch category while typing.

Result list:

- Rendered under the header search, inside a positioned wrapper.
- Each result uses the shared `Button` primitive with `variant="ghost"`, `role="option"`, `aria-selected`.
- First line: label. Second line: `Category / Section`. Third line: description when present.
- Maximum height 360px, scrollable. Show all matches.
- Empty state: `No settings match "query".` plus three category buttons: Appearance, Editor, Terminal.

Selecting a result:

1. `setSearchOpen(false); setSearchQuery("");`
2. `setActiveCategory(entry.category); setNavOpen(false); setPendingJump(entry.id);`

`pendingJump` effect:

- Query `[data-setting-id="${CSS.escape(id)}"]`.
- `scrollIntoView({ block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" })`.
- Focus the first control inside the row: `input:not([type="hidden"]), select, button, textarea, [tabindex="0"]`. Use `focus({ preventScroll: true })`.
- Set `highlightedSetting`, clear after 1200ms. Clean the timer on unmount.
- Never change a setting value.

Keyboard:

- `Ctrl/Cmd+F` focuses and selects the search field.
- `ArrowDown` / `ArrowUp` moves `activeResult` and updates `aria-activedescendant`.
- `Enter` selects the active result.
- `Escape` inside a non-empty search clears it and closes results without closing Settings. Stop propagation.
- Search input: `role="combobox"`, `aria-expanded`, `aria-controls`, `aria-autocomplete="list"`, `aria-activedescendant`.
- Result list: `role="listbox"` with result ids.

### Navigation behavior

- Flat category buttons. No chevrons, no expansion, no section subnav.
- Group captions are non-interactive.
- Clicking a category selects it, closes the mobile drawer, clears any pending jump, and scrolls the page container to the top.
- Active category uses `aria-current="page"`, `--app-selected` background, normal text color.
- Persist the active category in `localStorage`.
- Keep the drawer and scrim below 860px.
- Move the menu trigger into the header. Delete `.settings-mobile-bar`.

### Page rendering

Render one `SettingsPage` per category, all mounted, with `hidden={activeCategory !== category.id}`. Add `.settings-page[hidden] { display: none; }`.

Why: category switches no longer unmount pages, so `FontFamilySetting` and `PluginConfigField` drafts survive. Search can also assert against all rendered rows.

The scroll container keeps the class `settings-scroll` because `ThemeColorPicker.tsx` uses it to find the popover parent.

## Layout specification

Use tokens only. No literal colors, font sizes, or z-index values.

| Element | Rule |
| --- | --- |
| Dialog | `width: min(1120px, 96vw)`, `height: min(840px, calc(100vh - 48px))`, `display: flex`, `flex-direction: column`, `overflow: hidden` on `[open]` |
| Dialog body | `flex: 1`, `min-height: 0`, `padding: 0`, `overflow: hidden` |
| Panel | `height: 100%`, `display: flex`, `flex-direction: column`, `min-height: 0` |
| Header | `flex: 0 0 56px`, `display: flex`, `align-items: center`, `gap: var(--space-lg)`, `padding: 0 var(--space-lg) 0 var(--space-xl)`, `border-bottom: 1px solid var(--app-border)` |
| Header title | `font-size: var(--font-lg)`, `font-weight: 500`, `margin: 0` |
| Header search | flex 1, `max-width: 320px`, `margin-left: auto` |
| Sidebar | `flex: 0 0 208px`, `padding: var(--space-lg)`, `overflow-y: auto`, right border |
| Nav caption | `margin: var(--space-xl) var(--space-md) var(--space-xs)`, `font-size: var(--font-sm)`, `font-weight: 500`, `color: var(--app-muted)` |
| Nav button | `height: 32px`, `padding: 0 10px`, `border-radius: var(--radius-sm)`, `gap: var(--space-md)`, `font-size: var(--font-lg)`, muted text |
| Nav active | `background: var(--app-selected)`, `color: var(--app-text)` |
| Sidebar reset | `margin-top: auto`, `border-top: 1px solid var(--app-border)`, `padding-top: var(--space-md)` |
| Content scroll | `flex: 1`, `min-width: 0`, `overflow-y: auto` |
| Page column | `max-width: 760px`, `margin: 0 auto`, `padding: 24px 32px 40px` |
| Page title | `font-size: var(--font-3xl)`, `font-weight: 500`, `margin: 0 0 var(--space-xs)` |
| Page description | `font-size: var(--font-lg)`, `color: var(--app-muted)`, `margin: 0 0 var(--space-2xl)` |
| Section + section | `margin-top: var(--space-3xl)` |
| Section heading | `font-size: var(--font-md)`, `font-weight: 500`, `color: var(--app-secondary)`, `margin: 0 0 var(--space-md)` |
| Card | `border: 1px solid var(--app-border)`, `border-radius: var(--radius-lg)`, `background: var(--app-surface)`, `overflow: hidden` |
| Row | `min-height: 52px`, `padding: 12px 16px`, `display: grid`, `grid-template-columns: minmax(0, 1fr) auto`, `gap: var(--space-2xl)`, `align-items: center` |
| Row divider | `border-top: 1px solid color-mix(in srgb, var(--app-border) 70%, transparent)` |
| Row label | `font-size: var(--font-lg)`, `font-weight: 500`, `color: var(--app-text)` |
| Row description | `font-size: var(--font-md)`, `color: var(--app-muted)`, `line-height: var(--leading-normal)`, `max-width: 60ch` |
| Control column | `width: 220px`, `display: flex`, `justify-content: flex-end` |
| Wide row | label block on top, control column full width below, `padding: 16px` |
| Input / Select | 32px high, visible border, `border-radius: var(--radius-sm)`, `font-size: var(--font-lg)`, `background: var(--app-input)` |
| Slider | track 4px, thumb 12px, value right-aligned with `font-variant-numeric: tabular-nums` |
| Focus | `outline: 1px solid var(--app-focus-ring)`, `outline-offset: 1px` |
| Search result | full-width left-aligned row, `padding: 8px 12px`, `border-radius: var(--radius-sm)` |
| Highlighted row | `background: var(--app-selected)`, 1.2s fade back |
| Mobile breakpoint | 860px |

Row variants:

- `settings-row--toggle`: keep grid layout. Entire row is a `<label>`. Switch is 34x20 with a 14px thumb. Focus ring appears on the switch.
- `settings-row--wide`: stack label and control. Used by font families, theme grid, background image, JSON plugin fields, and provider grid.
- `settings-row--stack`: below 720px, all non-toggle rows stack label above control. Control column becomes 100%.

## Implementation phases

### Phase 1: Structure and information architecture

1. Rewrite category definitions, nav groups, type ids, and storage migration. Default to `appearance`.
2. Add the header: menu button (mobile), `Settings` title, search input, close button. Place search results wrapper in the header.
3. Replace the expandable nav with grouped flat categories. Delete `expandedCategories`, `sectionsForCategory`, `scrollToSection`, and nav `categorySearch`.
4. Add `SettingsPage` and render all nine pages with `hidden`. Delete `key={activeCategory}`.
5. Move settings:
   - Interface font and app zoom: Appearance / Interface.
   - Editor font, size, line height: Editor / Typography.
   - Terminal font and size: Terminal / Appearance.
   - App theme and title bar: Appearance / Theme and Interface.
   - Transparency and background: Appearance / Effects and Background.
6. Reorder AI page: Agents first, Terminal agent second.
7. Move reset to the sidebar bottom. Add `resetConfirmOpen` state and a nested `Dialog` with `Cancel` and danger `Reset everything`. Confirm calls `onChange({ ...DEFAULT_SETTINGS })` and closes the dialog.
8. Set `initialFocusRef` on the header search input.
9. Remove `ChevronRight` from imports if unused. Keep `Menu`, `X`, `Search`.
10. Keep existing row markup temporarily. This phase changes structure, not the row system.

Verify after Phase 1: category order, all settings present exactly once, AI order, reset confirmation, mobile drawer.

### Phase 2: Row and spacing system

1. Add `SettingsPage`, `SettingsSection`, `SettingRow`, `SettingToggleRow`, and `SettingSlider`.
2. Convert every toggle to `SettingToggleRow`. Preserve keys and `onChange`.
3. Convert every select/input row to `SettingRow` with `Select` or `Input` and `ariaLabel` where no visible label association exists.
4. Convert every slider to `SettingSlider`. Values and ranges stay identical.
5. Convert `FontFamilySetting` to a wide row with three controls stacked: preset, custom name, preview.
6. Convert theme selection to a wide row with the existing theme search and theme grid.
7. Convert app background to a wide row. Keep choose/remove buttons and conditional sliders.
8. Convert the provider grid and plugin JSON fields to wide rows.
9. Wrap each section in a card. Keep cards to 4-6 rows where possible. Split Editor into Typography, Display, Editing, Formatting.
10. Delete the old `.settings-subnav*`, `.settings-nav-chevron`, `.settings-nav-empty`, and nav `.settings-search` rules.
11. Delete the `.app-shell` radius/border override block in `SettingsPanel.css` and the `.app-shell` settings select radius rule in `Select.css`.
12. Replace settings select overrides with `.settings-row .arc-select-trigger` rules: 32px, visible border, `--radius-sm`, `--font-lg`, `--app-input`.
13. Delete settings-specific selectors from `src/styles/styles.css` after `rg` confirms no other consumer. Keep `.settings-close` for `ThemeMaker.tsx`. Keep the `.settings-scroll` class name.
14. Delete settings-specific overrides from `src/styles/app-themes.css` once token-based rows cover Arc Modern. Keep all non-settings theme rules.
15. Replace legacy provider-card tokens (`--line`, `--panel`, `--text`, `--accent`, `--muted`) with `--app-*`.
16. Add reduced-motion handling for search jump and highlight.

Controls:

- Use `Button`, `IconButton`, `Input`, `Field`, `Select`, and `Dialog` from `src/ui`.
- Do not add raw `<button>` or `<input>` elements except the existing checkbox/range controls and nav buttons. The UI ratchet baseline is `rawButtons 4`, `rawInputs 14` for `SettingsPanel.tsx`. New raw controls fail the build.
- `SettingSlider` contains the range input; it replaces existing range inputs one-for-one.

CSS cleanup checks:

```sh
rg -n "settings-header|settings-section|setting-toggle|setting-field|setting-note|settings-action|settings-reset" src
rg -n "\.settings-close|settings-scroll" src
```

Remove only selectors that have no remaining consumer.

### Phase 3: Search

1. Add `SETTINGS_INDEX`, synonyms, and conditional `when` rules.
2. Add query state, matching, results list, empty state, and keyboard handling.
3. Add `Ctrl/Cmd+F` window listener and Escape handling.
4. Add `pendingJump` effect and highlight timer with reduced-motion support.
5. Add plugin entries from `pluginConfigurations`.
6. Add the dev-only assertion for row/index drift.
7. Keep search results open on focus with a non-empty query; close on selection or Escape. Do not auto-navigate.

### Phase 4: Cleanup and verification

1. Remove unused imports, state, helpers, and CSS.
2. Run `npm run check:ui`. If all counts decreased, run `npm run check:ui -- --update` to lower the baseline, then run `npm run check:ui` again. Never raise the baseline.
3. Run `npm run build`.
4. Manual verification with `npm run tauri dev`.
5. Update `DESIGN_SYSTEM.md` only if a settings row primitive was promoted. It is not planned, so no gallery change is required.

## Files and exact touch points

`src/components/SettingsPanel.tsx`:

- Lines 1-33: imports, categories, storage.
- Lines 123-203: `FontFamilySetting`, `PluginConfigField`.
- Lines 244-286: state and helpers.
- Lines 340-628: render tree.
- Add local row/page components above `SettingsPanel`.

`src/components/SettingsPanel.css`:

- Replace the whole settings layout, nav, row, and mobile blocks.
- Remove legacy override blocks and legacy provider tokens.
- Keep `.settings-close` behavior for `ThemeMaker.tsx`.

`src/styles/styles.css`:

- Remove duplicate `.settings-*`, `.setting-toggle`, `.setting-field`, `.setting-note`, theme search/list/choice settings rules, and settings range rules after confirming no other user.
- Do not remove general `input[type="range"]` styling used outside Settings.

`src/styles/app-themes.css`:

- Remove `.app-theme-arc-modern` settings-only patches.
- Keep theme token definitions and non-settings component rules.

`src/ui/Select.css`:

- Replace `.settings-main .setting-field .arc-select-trigger` and `.app-shell ... .arc-select-trigger` with `.settings-row .arc-select-trigger`.
- Preserve the glass rule for `.settings-row .arc-select-trigger` if glass styling is still required.

`src/App.tsx`:

- No changes expected. `SettingsPanel` stays lazy-loaded and receives the same props.

## Risks and edge cases

1. **CSS deletion affects other surfaces.** `styles.css` is global. Grep every removed selector. Keep general form and range styles that other components use.
2. **Arc Modern loses visual tuning.** Some overrides exist only to make Arc Modern look right. Verify Arc Modern, default dark, and a light theme after deletion. Reintroduce only token-based rules.
3. **Nested reset dialog.** The reset `Dialog` renders inside the Settings `Dialog`. Native `showModal()` supports top-layer stacking. Verify Escape closes only the reset dialog, focus returns to the reset button, and backdrop clicks do not close Settings.
4. **Search drift.** Static labels can fall behind JSX. The dev assertion must catch rows missing from the index and index entries missing from the DOM.
5. **Conditional rows.** Do not index hidden rows without a `when` rule. Searching `Notification duration` while auto-dismiss is off must not jump nowhere.
6. **All pages mounted.** Plugin fields mount even when Plugins is hidden. They only keep local draft state today. Re-check after implementation.
7. **Scroll reset vs search jump.** Category clicks scroll to top. Search jumps must not be cancelled by the scroll reset. Keep the two paths separate.
8. **Focus.** Initial focus is search, not close. After opening Settings, Tab order starts at the header and then moves through nav and content.
9. **Dialog overflow.** The dialog needs `overflow: hidden` so search results are not clipped; the page scroll container owns scrolling.
10. **UI ratchet.** New raw buttons or inputs fail `check:ui`. Use `src/ui` primitives.
11. **Mobile keyboard.** Focusing search on open may open the on-screen keyboard on a narrow touch device. If this is a problem, focus the active nav button below 860px instead.
12. **Long pages.** Editor and Appearance are long. No section strip in this pass. Add a sticky section strip later only if the page still feels lost.

## Verification plan

Commands:

```sh
npm run check:ui
npm run build
npm run tauri dev
```

Manual checks:

- Header shows title, search, and close at 1080px, 860px, and 720px.
- Sidebar has one level and three captions. No chevrons or subnav.
- Active category is obvious and unique.
- Category order is Appearance, Editor, Terminal, AI, Files, Remote, Notifications, Updates, Plugins.
- AI page shows Agents before Terminal agent.
- Interface font appears once in Appearance. Editor font appears once in Editor. Terminal font appears once in Terminal.
- Toggle, select, input, and slider rows share height, gap, divider, and label alignment.
- Controls have visible borders and focus rings at rest.
- No 3px control radii remain in Settings.
- Reset opens the confirmation dialog. Cancel changes nothing. Confirm resets everything.
- Search finds `autocomplete`, `zoom`, `port`, `hidden files`, `dark mode`, `transparency`, and `theme`. Each result lands on the row and focuses its control.
- Search does not change any value.
- `Ctrl/Cmd+F` focuses search. Arrow keys move results. Enter selects. Escape clears search, then closes Settings on a second press.
- Reduced motion disables smooth scrolling and the highlight fade.
- Mobile drawer opens and closes. Category selection closes it.
- Arc Modern, default dark, and a light theme render correctly.
- Glass on and off render correctly, including settings search and selects.
- Plugin settings appear in the Plugins page and in search when a plugin provides them.
- `npm run check:ui` passes at or below baseline.
- `npm run build` passes.

## Assumptions and open decisions

Assumptions:

- The modal shell stays. A full-page surface is out of scope.
- All four phases ship together. If the work must be split, Phase 1 is a safe standalone release.
- The default category becomes Appearance for new users. Existing stored categories are preserved, except `typography`.
- Version information stays in Updates. No About category.
- No new `src/ui` primitive is needed.
- Group captions are visible. They cost little height and make nine categories easier to parse.

Open decisions for the implementer:

- If all pages mounted causes a measurable problem, keep conditional rendering and lift the `FontFamilySetting` and `PluginConfigField` drafts to the parent. Do not reintroduce `key={activeCategory}`.
- If nested modal `Dialog` misbehaves under the app's glass styles, use a single overlay panel inside the Settings dialog instead. Keep the two-step confirmation.

## Acceptance summary

The change is done when a new user can open Settings, understand the nine categories in one scan, find `autocomplete` by typing it, land on the control with a visible highlight, and reset everything only after confirming.
