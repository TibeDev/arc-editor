---
status: done
updated: 2026-12-04
---

> Archived 2026-12-04 after checking the code. The code is the source of truth; this plan is history.

# Theme Maker: Floating Panel and Generated Themes

## Goal

Rework the Theme Maker from a separate full-window editor into a floating utility panel docked at the bottom-right of the running Arc window. The panel has two tabs:

- **Generate**: build a full palette from a background color, an accent color, and five preference controls.
- **Customize**: edit every `ThemeColors` slot manually.

The live application and Monaco editor are the preview. Any change in the panel applies immediately to the workspace. Saving adds or updates a normal `ThemeDefinition`, so the result behaves exactly like a built-in or marketplace theme.

The panel also exposes a button that opens the existing Build tab with the Theme target preselected and launches the configured agent from there.

## Decisions already made with the user

- Saving behavior: editing an existing custom theme updates it; a separate **Save as new** action creates a new theme with the typed name.
- Panel behavior: fixed bottom-right panel, collapsible, not draggable or resizable.
- Agent builder: reuse the existing Build tab, preselect the Theme target, use the configured agent. Do not add an agent picker to the theme panel.

## Scope

In scope:

- New floating panel UI and styling.
- Live draft theme preview across the app and Monaco.
- Palette generator from two seed colors and five preferences.
- Manual color editing in the same panel.
- Save, update, save-as-new, delete/open-folder actions that reuse existing theme persistence.
- Build-tab handoff with the Theme target preselected.
- Tests for the generator and theme compatibility.
- Removal of the old full-window Theme Maker presentation.

Out of scope:

- Changes to the theme file format, theme marketplace, or built-in themes.
- Per-token `fontStyle` support.
- Undo/redo inside the theme panel.
- A new agent chooser.
- Importing screenshots or images to generate themes.

## Current project findings

- `src/components/ThemeMaker.tsx` is a full-page component with a fake editor preview. It receives `initialTheme`, `themes`, `settings`, `onBack`, `onSave`, `onCreate`, and `onOpenFolder`.
- `src/App.tsx` lines 5441-5466 render `ThemeMaker` inside `.theme-maker-overlay` when `themeMakerOpen` is true. Lines 5637-5638 add `.theme-maker-active` to `.app-shell`, and `src/styles/styles.css` lines 901-910 hide `.app-body`, the title bar, and the update banner while it is open.
- `src/App.tsx` lines 1652-1657 derive `activeTheme` from `settings.selectedTheme` and generate `dynamicThemeCss` with `themeCss(activeTheme, settings)`.
- `src/App.tsx` lines 2022-2051 persist a theme by writing `$APPDATA/themes/<id>/theme.json`, updating the `themes` list, marking custom ids, selecting the saved theme, then closing the maker and opening Settings.
- `src/App.tsx` lines 2082-2105 create a new custom theme: it validates the name, derives a unique slug id, and calls `persistTheme(theme, true)`.
- `src/App.tsx` lines 2125-2129 delete a custom theme and fall back to `DEFAULT_THEME`.
- `ThemeColors` has 36 slots (`src/lib/settings.ts` lines 106-144). `THEME_COLOR_GROUPS` groups them into Interface, Editor, Semantic, and Syntax (lines 311-316).
- `themeCss()` maps the palette into app CSS variables (`src/lib/settings.ts` lines 494-568).
- `applyMonacoTheme()` and `buildMonacoTheme()` in `src/lib/monacoTheme.ts` map the palette into a Monaco theme. `EditorPane` applies it whenever the `theme` prop changes (`src/App.tsx` lines 841, 1039-1042), so changing `activeTheme` is enough for a live editor preview.
- `src/components/BuildWizard.tsx` is the existing Build tab. It starts at the plugin/theme target question and uses `settings.agentCli` to launch the agent (`src/App.tsx` lines 2725-2744).
- `src/App.tsx` lines 2674-2692 open the Build tab by adding `internal:builder` to the active editor group.
- `ThemeColorPicker` positions its popover relative to the nearest `.settings-scroll`, `.theme-controls`, or `.bw-scroll` container (`src/components/ThemeColorPicker.tsx` line 54). The new panel scroll area must be added to that selector or reuse `.theme-controls`.
- The project has `vitest` and existing frontend tests, for example `src/lib/monacoTheme.test.ts`. `package.json` scripts include `npm test`, `npm run check:ui`, and `npm run build`.
- No color utility dependency is installed. Add none; use a small local color module.

## Architecture

### App state and live preview

Add one new App state value:

```ts
const [themePreview, setThemePreview] = useState<ThemeDefinition | null>(null);
```

Keep `themeMakerOpen`. Derive the visible theme as:

```ts
const savedActiveTheme =
  themes.find((entry) => entry.id === settings.selectedTheme) ?? DEFAULT_THEME;
const activeTheme =
  themeMakerOpen && themePreview ? themePreview : savedActiveTheme;
```

`dynamicThemeCss`, `EditorPane`'s `theme` prop, plugin snapshots, and Monaco all already follow `activeTheme`, so no preview-specific CSS or editor path is needed.

`ThemeMaker` owns its draft `ThemeDefinition`. It reports the draft to App through a new `onPreview(theme: ThemeDefinition | null)` prop. App passes a stable `useCallback` setter. Coalesce preview updates in `ThemeMaker` with `requestAnimationFrame` so dragging a color picker or slider does not rebuild the app theme on every pointer event. On unmount, call `onPreview(null)`.

When the panel closes without saving, the draft is discarded and the saved selected theme returns automatically. When saving, the existing persistence path updates `themes` and `settings.selectedTheme`; clear `themePreview` at the same time.

### Floating panel placement

Render `ThemeMaker` directly inside `.app-shell`, after the Settings panel and before the closing `</main>`. Remove the `.theme-maker-overlay` wrapper. Remove `theme-maker-active` from the app shell class and delete the CSS that hides the app body, title bar, and update banner.

Panel CSS, preferably colocated in `src/components/ThemeMaker.css`:

- `position: fixed; right: var(--space-xl); bottom: var(--space-xl);`
- `width: min(430px, calc(100vw - 2 * var(--space-xl)));`
- `max-height: min(680px, calc(100vh - var(--titlebar-height) - 2 * var(--space-xl)));`
- `display: flex; flex-direction: column;`
- `border: 1px solid var(--app-border); border-radius: var(--radius-xl);`
- `background: var(--app-surface); color: var(--app-text); box-shadow: var(--app-shadow-md);`
- `z-index: var(--z-popover); overflow: hidden;`
- A narrow layout under 520px: `left: var(--space-xl); right: var(--space-xl); width: auto;`.

Use existing tokens only. Do not add a new z-index token unless the existing `--z-popover` proves wrong during manual verification.

### Panel structure

```
aside.theme-maker-panel[aria-label="Theme maker"]
  header.theme-maker-panel-header
    Palette icon + "Theme maker"
    theme source Select + New icon button
    collapse IconButton (ChevronDown/ChevronUp, aria-expanded)
    close IconButton (X, aria-label="Close theme maker")
  div.theme-maker-panel-body (hidden when collapsed)
    div[role="tablist"]
      button[role="tab"] Generate
      button[role="tab"] Customize
    section[role="tabpanel"] (Generate)
      seed background and accent ThemeColorPicker rows
      segmented Contrast: Low / Balanced / High
      Saturation range 0-100 with value
      segmented Colorfulness: Minimal / Balanced / Colorful
      segmented Syntax: Subtle / Balanced / Expressive
      segmented Background: Flat / Layered / Deep
    section[role="tabpanel"] (Customize)
      scrollable groups from THEME_COLOR_GROUPS, one ThemeColorPicker per key
  footer.theme-maker-panel-footer
    name Input
    error text
    Save primary button
    Save as new secondary button
    Open folder icon button
```

Use `Button`, `IconButton`, `Input`, `Field`, `Select` from `src/ui`. Use a small local segmented control built from `Button` with `aria-pressed`; do not add a new shared primitive for one screen.

The selected draft's name lives in the footer input. A new draft starts with a suggested name such as `<source name> Custom` or `Untitled theme`.

Tabs:

- Default tab: Generate.
- Switching tabs never discards the current draft.
- Manual edits in Customize are preserved until a generator control changes or another theme is loaded. State this behavior in the panel with a short note only if needed; do not add a confirmation dialog.

### Loading, creating, saving, deleting

`ThemeMaker` receives:

```ts
initialTheme: ThemeDefinition;
themes: ThemeDefinition[];
customThemeIds: Set<string>;
settings: AppSettings;
onPreview: (theme: ThemeDefinition | null) => void;
onSave: (theme: ThemeDefinition) => void;      // existing custom id
onCreate: (theme: ThemeDefinition, name: string) => void;
onOpenFolder: (theme: ThemeDefinition) => void;
onOpenBuilder: () => void;
onClose: () => void;
errorMessage: string;
```

Source `Select` lists all themes. Choosing one copies it into the draft, updates the generator seed colors, clears local errors, and calls preview on the next frame.

**New** creates a draft from the currently selected theme with a non-custom placeholder id `theme-draft` and a suggested new name. It does not write anything.

Save rules:

- Trim the name. An empty name disables both save actions.
- Reject a name already used by a different theme id, case-insensitive.
- If the draft id is in `customThemeIds`, **Save** updates that theme through `onSave` and keeps its id.
- If the draft id is a built-in or the draft id is `theme-draft`, **Save** creates a new theme through `onCreate`.
- **Save as new** always calls `onCreate` with the typed name and the current palette.
- `onSave` must only be used with a custom theme. A built-in must never be overwritten.

App persistence changes:

- `persistTheme` keeps writing the same `$APPDATA/themes/<id>/theme.json` and updating `themes`, `customThemeIds`, and `selectedTheme`.
- On success, set `themeMakerOpen` false, set `settingsOpen` false, clear `themePreview`, and show `Saved theme: <name>`. Do not reopen Settings.
- On failure, leave the panel open and let `errorMessage` show the failure.
- `createTheme` stays the single place that derives a unique slug and calls `persistTheme(theme, true)`.
- Delete and open-folder keep their current behavior. The panel does not need a delete action; Settings continues to own theme removal.

### Build-tab handoff

Add an optional `initialTarget?: "plugin" | "theme"` prop to `BuildWizard`.

In App, add a builder intent counter:

```ts
const [builderIntentKey, setBuilderIntentKey] = useState(0);
const [builderInitialTarget, setBuilderInitialTarget] =
  useState<"plugin" | "theme" | undefined>(undefined);
```

`openBuilderPanel()` keeps its current behavior for the toolbar and command palette. Add a theme-specific handler:

```ts
const openBuilderForTheme = () => {
  setBuilderInitialTarget("theme");
  setBuilderIntentKey((value) => value + 1);
  openBuilderPanel();
};
```

`openBuilderPanel` already closes the panel. Pass `key={builderIntentKey}` and `initialTarget={builderInitialTarget}` to `BuildWizard`. `BuildWizard` initializes `target` from `initialTarget` and starts at step 1 when a target is supplied. The theme flow then continues through name, mode, mood, base, colors, notes, and review exactly as today.

This resets the Build wizard only when the theme maker explicitly hands off to it. Opening the Build tab from the toolbar keeps the current wizard state.

The panel button label: **Build with agent**. Helper text or title can mention the configured agent from Settings.

## Generator design

Create `src/lib/themeGenerator.ts`. No dependency.

### Public API

```ts
export type ThemeContrast = "low" | "balanced" | "high";
export type ThemeColorfulness = "minimal" | "balanced" | "colorful";
export type ThemeSyntaxIntensity = "subtle" | "balanced" | "expressive";
export type ThemeBackgroundStyle = "flat" | "layered" | "deep";

export type ThemeGenerateOptions = {
  background: string;
  accent: string;
  contrast: ThemeContrast;
  saturation: number; // clamped to 0..100
  colorfulness: ThemeColorfulness;
  syntaxIntensity: ThemeSyntaxIntensity;
  backgroundStyle: ThemeBackgroundStyle;
};

export const DEFAULT_GENERATE_OPTIONS: ThemeGenerateOptions;

export function generateThemeColors(options: ThemeGenerateOptions): ThemeColors;
```

The function is pure and deterministic. It returns every key in `ThemeColors`, including optional `accentStrong`, `highlight`, and `success`.

### Color helpers

Implement only what the generator needs:

- Parse `#rrggbb` and `#rrggbbaa`; accept invalid input by falling back to the defaults.
- Convert between RGB and HSL.
- Format lowercase hex.
- WCAG relative luminance and contrast ratio.
- Mix two colors in sRGB.
- `ensureContrast(color, background, target)`: keep hue and saturation, scan lightness from the original value outward, and return the nearest lightness that meets the target. If no lightness meets it, return black or white, whichever has the higher ratio.
- `hue(base, offset)`: wrap to 0..360.

Alpha is preserved only for `activeLine`, `selection`, and `highlight`; other generated slots are six-digit hex.

### Palette rules

Let `bg` be the requested background, `accent` the requested accent, `bgHsl` and `accentHsl` their HSL values. `isDark` is true when the background luminance is below 0.5.

Surface recipe:

- `background`: exact requested background.
- `editor`: exact requested background for all background styles. This keeps the editor predictable.
- `sidebar`, `raised`, `input`, `border`, `hover`, `selected`: mix `background` toward `text` by these amounts:
  - flat: sidebar 0, raised 0.045, input 0.045, border 0.14, hover 0.05, selected 0.09.
  - layered: sidebar 0.03, raised 0.06, input 0.06, border 0.18, hover 0.06, selected 0.11.
  - deep: sidebar 0.05, raised 0.10, input 0.08, border 0.24, hover 0.08, selected 0.14.
- `hover` and `selected` are neutral mixes, not accent fills, so text stays readable.

Text and editor recipe:

- Contrast targets:
  - low: text 5.0, secondary 3.5, muted 2.5.
  - balanced: text 8.0, secondary 5.5, muted 3.5.
  - high: text 12.0, secondary 8.0, muted 5.0.
- Text hue: `bgHsl.h`; text saturation: `0.04 + 0.06 * (saturation / 100)`.
- `text`: `ensureContrast(hsl(textHue, textSat, isDark ? 90 : 10), background, textTarget)`.
- `secondaryText` and `muted`: same hue and saturation, lower lightness starting values, then `ensureContrast` against `background` with their own targets.
- `lineNumber`: `ensureContrast(muted, editor, mutedTarget * 0.85)`.
- `cursor`: `text`.
- `activeLine`: `text` plus `0d` alpha.
- `selection`: `accent` plus `66` alpha.
- `indentGuide`: `border`.
- `highlight`: `text` plus `14` alpha.

Accent recipe:

- `accent`: exact requested accent.
- `accentStrong`: shift accent lightness by about 8 percentage points away from the background (lighter on dark, darker on light), then ensure at least 3.0 contrast against `background`.
- `accentText`: pick `#ffffff` or `#111315`, whichever has the higher contrast against `accent`; prefer the one that reaches 4.5.
- `warning`, `error`, `success`: seed hues 35, 5, and 145. Saturation is `clamp(0.65 * saturation / 100, 0, 0.8)`. Each is passed through `ensureContrast` against `editor` with target 3.2. At saturation 0 they become neutral greys by design.
- `invalidBackground`: the generated `error` color.
- `invalid`: white or near-black text with the better contrast against `invalidBackground`.

Syntax recipe:

- Global saturation factor `s = clamp(saturation / 100, 0, 1)`.
- Intensity factors:
  - subtle: contrast target 3.2, saturation multiplier 0.6.
  - balanced: contrast target 4.0, saturation multiplier 1.0.
  - expressive: contrast target 4.6, saturation multiplier 1.3.
- Base token saturation before global scaling: minimal 0.35, balanced 0.55, colorful 0.70.
- Final token saturation: `clamp(base * intensityMultiplier * s, 0, 0.9)`.
- Seed lightness: dark background 72%, light background 34%.
- Token hue offsets from the accent hue:

| Token | Minimal | Balanced | Colorful |
| --- | --- | --- | --- |
| keyword | +25 | +55 | +270 |
| control | -20 | +205 | +315 |
| string | -35 | +130 | +130 |
| number | +10 | +30 | +35 |
| function | 0 | 0 | 0 |
| type | -10 | +175 | +190 |
| property | +5 | +15 | +80 |
| tag | +30 | +220 | +350 |
| attribute | -30 | +120 | +110 |
| comment | 0 | 0 | +300 |
| operator | 0 | 0 | +45 |
| meta | +40 | +160 | +220 |

- Build each token as `hsl(accentHue + offset, tokenSaturation, seedLightness)`, then `ensureContrast(token, editor, intensityContrastTarget)`.
- `comment`: same hue family as the palette, saturation multiplied by 0.5, contrast target 2.6, italic remains a Monaco rule.
- `operator`: use the generated `text` directly, unless the background requires a strong contrast adjustment.
- `property`: if the computed property color is too close to `text`, use the accent hue with a lower saturation.
- `both invalid` slots are handled by the semantic recipe above.

Edge behavior:

- Invalid hex input falls back to `#111315` for background and `#61afef` for accent.
- Mid-grey backgrounds are supported; `ensureContrast` chooses whichever direction has headroom.
- Generated colors must all match `/^#[0-9a-f]{6}([0-9a-f]{2})?$/i`.
- `generateThemeColors` must not throw for any option combination.

### Why this algorithm

The generator keeps the two user colors exact, derives surfaces from a single background by mixing toward text, and derives all foreground colors through the same contrast function. The preferences then only change saturation, target contrast, hue spread, and surface separation. That makes the result predictable and easy to test without adding a color library.

## Ordered implementation phases

### Phase 1: Generator and tests

1. Add `src/lib/themeGenerator.ts` with the API and helpers above.
2. Add `src/lib/themeGenerator.test.ts`.
3. Run `npm test` and fix any failing generator tests.

### Phase 2: App live preview plumbing

1. Add `themePreview` state to `App.tsx`.
2. Derive `activeTheme` from the preview while `themeMakerOpen` is true.
3. Add a stable `setThemePreview` callback.
4. Update `persistTheme` to clear the preview and not reopen Settings.
5. Verify the existing editor and app update when `themePreview` changes.

### Phase 3: Rewrite ThemeMaker as a floating panel

1. Replace the full-page markup in `src/components/ThemeMaker.tsx` with the panel structure.
2. Add the Generate tab, controls, generator call, and live preview callback.
3. Add the Customize tab with `THEME_COLOR_GROUPS`.
4. Add name, save, save-as-new, open-folder, source select, New, collapse, and close.
5. Enforce name validation and the custom-vs-built-in save rule.
6. Add `src/components/ThemeMaker.css`.
7. Update `ThemeColorPicker`'s scroll-container selector to include the panel scroll area.
8. Remove `ThemeMaker`'s old fake preview and its sample data.

### Phase 4: Render inside the app shell and remove old presentation CSS

1. Change `App.tsx` to render the panel directly, not inside `.theme-maker-overlay`.
2. Remove `theme-maker-active` from `.app-shell`.
3. Delete or replace the old full-page Theme Maker CSS in `src/styles/styles.css` and the stale `.theme-maker-page` selectors in `src/styles/app-themes.css` and `src/ui/Select.css`.
4. Keep the shared `.theme-color-*` rules and any `.theme-maker-*` rule still used by the new panel.
5. Run `npm run check:ui` and fix new violations.

### Phase 5: Build-tab handoff

1. Add `initialTarget` to `BuildWizard` and start at step 1 when present.
2. Add the builder intent state and `openBuilderForTheme` in App.
3. Pass `key` and `initialTarget` to `BuildWizard`.
4. Wire the panel's **Build with agent** button to `onOpenBuilder`.
5. Verify toolbar Build still preserves its existing wizard state.

### Phase 6: Verification and cleanup

1. Run `npm test`.
2. Run `npm run check:ui`.
3. Run `npm run build`.
4. Manually exercise the panel with `npm run tauri dev` only after warning the user that the app will open.
5. Run `graphify update .` after code changes per repository rules.

## Acceptance criteria

- The Theme Maker appears as a fixed bottom-right panel and does not replace or hide the editor, file explorer, title bar, or update banner.
- The panel collapses and expands; closing it reverts the app to the saved selected theme.
- The Generate tab produces a complete palette from the two seed colors and all five preference controls, and the whole app and Monaco update as controls change.
- The Customize tab exposes every `ThemeColors` key and each edit previews live.
- Save on a custom theme updates it; Save on a built-in or draft creates a new theme; Save as new always creates a new theme.
- New and updated themes appear in the Settings theme list, are marked Custom, and can be selected, exported via folder, and deleted like any other theme.
- The theme file written to `$APPDATA/themes/<id>/theme.json` is a valid `ThemeDefinition` and survives reload.
- Generated palettes are deterministic and pass contrast tests for low, balanced, high, dark, light, and mid-grey backgrounds.
- The Build with agent button opens the Build tab with Theme preselected and leaves the configured agent flow intact.
- No new runtime dependency is added.

## Test and verification plan

Automated:

- `npm test` includes `src/lib/themeGenerator.test.ts`.
- Generator tests:
  - returns every `ThemeColors` key with valid hex;
  - preserves the requested background and accent;
  - increases text/background contrast from low to balanced to high;
  - flat style keeps sidebar and editor equal to background, layered and deep separate them;
  - saturation 0 produces grey UI and syntax colors (accent excepted);
  - dark backgrounds produce light text and light backgrounds produce dark text;
  - invalid background/accent inputs fall back without throwing;
  - output passes `normalizeThemeDefinition({ id: "test", name: "Test", colors })` and `monacoThemeBase`.
- `npm run check:ui` verifies token usage and component baseline.
- `npm run build` verifies TypeScript and both desktop and remote bundles.

Manual UI check after confirmation:

- Open the panel from Settings and from the theme list button.
- Generate with a dark seed and a light seed.
- Drag saturation and contrast controls; confirm the editor updates smoothly.
- Use Customize near the bottom of the list and confirm color popovers are not clipped.
- Save a new theme, update it, save as new again, reload the app, and confirm it remains selectable.
- Open Build with agent and confirm the wizard starts on Theme.
- Collapse and close the panel; confirm the saved theme returns.

## Risks and mitigations

- **Live preview performance**: every draft change rebuilds a large CSS string and redefines the Monaco theme. Coalesce with `requestAnimationFrame` and keep state local to the panel. If it still janks, throttle preview to 30 fps or only update on pointer-up while keeping picker controls responsive.
- **Color popover clipping**: the panel scrolls and is narrow. Add the panel scroll container to `ThemeColorPicker`'s placement lookup and manually test the last rows and the right edge.
- **Built-in overwrite**: saving a built-in id must create a new theme. Enforce this in `ThemeMaker` with `customThemeIds` and keep `persistTheme`'s custom flag.
- **Preview leaking after close**: unmount cleanup in `ThemeMaker` clears `themePreview`. Also clear it in every close path (`persistTheme`, Escape, open-terminal/agents/plugins handlers already set `themeMakerOpen` false).
- **Build wizard remount**: keying `BuildWizard` resets its state. Only change the key for the explicit theme handoff, not for toolbar opens.
- **Contrast limits**: some mid-grey backgrounds cannot reach high targets in both directions. Tests should assert the best achievable direction and the generator must still return valid colors.
- **CSS cleanup regressions**: old `.theme-maker-page` selectors are shared with app themes and Select styles. Replace selectors rather than deleting unrelated rules.

## Assumptions and open decisions

- The Generate tab updates the draft immediately as controls move. There is no separate Generate button.
- The panel opens on the Generate tab.
- The theme panel does not include a delete action; Settings remains the place to remove custom themes.
- Saving closes the panel and leaves the editor visible. Settings does not reopen automatically.
- The Build handoff uses the agent already configured in Settings; no new agent picker is added.
- The panel uses `--z-popover` for its layer. If it sits below a surface in manual testing, use an existing higher token such as `--z-overlay` rather than adding a literal value.
