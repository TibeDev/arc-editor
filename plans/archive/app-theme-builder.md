---
status: done
updated: 2026-12-04
---

> Archived. The code is the source of truth; this plan is history.

# App theme builder

## Goal

Make app themes a first-class, user-buildable artifact alongside plugins and color themes.

- The Build tab gets a third target, **App theme**, with its own brief flow and agent prompt.
- Built and installed app themes appear in Settings → Appearance as a grid of cards, like the color theme list, with a preview that shows the theme's feel.
- An app theme changes presentation only: layout, density, radii, typography scale, motion, chrome, scrollbars, and component shape. It never changes colors.
- Selecting an app theme never changes the selected color theme.

## Scope and non-goals

In scope:

- Custom app theme artifact format: one folder with `app-theme.json` plus optional `app-theme.css`.
- Loading custom app themes from `<appData>/app-themes/<id>/` at startup, plus the existing browser fallback for non-Tauri preview.
- Validation that scopes CSS to the theme class and rejects color literals and external resources.
- Settings grid selector with live mini previews, custom badge, and delete.
- Build wizard flow, brief, free-AI prompt, and kit documentation for app themes.
- Populating the Build tab's color-theme base list from `BUILTIN_THEMES` so it no longer shows a single option.

Non-goals:

- No visual app-theme editor like Theme Maker.
- No marketplace, ZIP import, or remote install flow for app themes.
- No new colors, palettes, or color-token overrides in app themes.
- No per-user theme variables outside the existing Settings font and effect overrides.
- No attempt to sandbox CSS beyond scoping and the color/URL validation rules below.

## Findings

Verified on 2026-12-04:

- `src/lib/settings.ts`: `AppTheme` is the union `"arc-classic" | "arc-modern"`. `AppThemeDefinition` has `id`, `name`, `interfaceFont`, `editorFont`, `terminalFont`, `defaultColorTheme`. `APP_THEMES` hard-codes two entries; `APP_THEME_OPTIONS` feeds the Settings `Select`.
- `appTheme` only changes the shell class (`app-theme-${settings.appTheme}` in `src/App.tsx:5755`) and font fallbacks via `appThemeDefinition()`. Colors come from `selectedTheme` through `themeCss()`.
- `src/styles/app-themes.css` is presentation-only CSS for `.app-theme-arc-modern`; `arc-classic` uses the default tokens from `src/styles/tokens.css`.
- `src/components/SettingsPanel.tsx:800-819`: app theme uses a `Select`; the color theme uses a `.theme-list` grid of `.theme-choice` cards with a `.theme-swatches` strip. `src/components/SettingsPanel.css:614-683` holds those styles.
- `src/components/SettingsPanel.tsx:802-803`: changing app theme also sets `selectedTheme` to the app theme's `defaultColorTheme`. This is the coupling to remove.
- `src/App.tsx:1949-1994` merges `BUILTIN_THEMES` with custom themes loaded from `<appData>/themes/*/theme.json`. `persistTheme`, `installMarketplaceTheme`, `createTheme`, `deleteTheme`, and `openThemeFolder` at `src/App.tsx:2071-2197` are the pattern to mirror for app themes.
- `src/App.tsx:1691-1713` memoizes `themeCss()`; `src/App.tsx:5766` injects it with `<style>{dynamicThemeCss}</style>`.
- `src/lib/agent/builders.ts`: `BuilderTarget = "plugin" | "theme"`; `THEME_BASES` contains only `{ id: "midnight" }`, which is the one-item theme base dropdown in the Build tab. `themeBrief()` builds the color-theme brief; `artifactPath()` returns `arc-plugin-<id>/` or `arc-theme-<id>.json`.
- `src/components/BuildWizard.tsx:300-311` renders two target cards; `:568-627` renders the review card with a plugin/theme ternary.
- `src/App.tsx:2791-2810` `launchBuilderAgent` writes `brief.md` plus `AGENT_KIT_FILES` into `~/Arc Builds/<target>-<id>` and launches the agent.
- `ARC_AGENT_KIT.md` documents only plugin and color-theme artifacts, the `<appData>/themes/<id>/theme.json` install path, validation, and the install handshake.
- `src/dev/preview.tsx` and `src/ui/gallery/UiGallery.tsx` render `SettingsPanel`, pass `themes`/`customThemeIds`, and inject `themeCss()`; they need the new app-theme props.

## Decisions

1. **App theme artifact is a folder, not a single JSON file.** `app-theme.json` holds metadata and optional fonts; `app-theme.css` holds the presentation. CSS as an escaped JSON string is hostile to write and review.
2. **App themes may use arbitrary CSS, scoped to their own class.** This is the "few restrictions" choice: any selector, property, pseudo-element, animation, scrollbar rule, and `@media` block is allowed, as long as every selector starts with `.app-theme-<id>`. This is enough to reproduce the built-in Arc Modern treatment.
3. **Color isolation is enforced by validation, not convention.** CSS may reference colors only through `var(--app-*)`, `transparent`, `currentColor`, `inherit`, or `none`. Literal hex, color functions with literal channels, and named colors are rejected. Assigning any canonical color token (`--app-*`, `--bg`, `--panel`, `--line`, `--text`, `--muted`, `--subtle`, `--selected`, `--hover`, `--secondary-text`, `--accent*`, `--warning`, `--error`, `--string`, `--ai-*`, `--editor-*`, `--glass-*`) is rejected.
4. **CSS is scoped by validation, not by rewriting.** The artifact must already use `.app-theme-<id>` selectors, matching the built-ins. That keeps the loader dumb and the preview cards work without extra plumbing.
5. **Fonts stay part of the app theme manifest.** Optional `interfaceFont`, `editorFont`, and `terminalFont` continue the existing built-in model. Empty values fall back to the Settings overrides or the built-in default stacks.
6. **A tiny module registry resolves app theme fonts globally.** `appThemeDefinition()` is called from `resolveInterfaceFont`, `resolveEditorFont`, `resolveTerminalFont`, and `TerminalView`, which do not receive the app theme list. Loaded themes register themselves with the same module that exposes `appThemeDefinition()`.
7. **App theme selection is independent.** Clicking an app theme card calls `onChange({ appTheme: id })` only. `defaultColorTheme` remains only as a first-run/default hint for built-ins and is no longer applied on every change.
8. **Custom themes are discovered on startup only.** Same as color themes today; no file watcher.

## Data model

```ts
// src/lib/settings.ts
export type AppTheme = string;

export type AppThemeDefinition = {
  id: string;
  name: string;
  description: string;
  tags: string[];
  interfaceFont: string;
  editorFont: string;
  terminalFont: string;
  defaultColorTheme: string;
  source: "builtin" | "custom";
  css?: string;
};
```

`app-theme.json`:

```json
{
  "id": "square-slate",
  "name": "Square Slate",
  "description": "Compact, square controls with quiet chrome.",
  "tags": ["Compact", "Square", "Quiet"],
  "interfaceFont": "",
  "editorFont": "",
  "terminalFont": ""
}
```

`app-theme.css`:

```css
.app-theme-square-slate {
  --radius-xs: 0px;
  --radius-sm: 0px;
  --radius-md: 2px;
  --radius-lg: 2px;
  --space-md: 6px;
  --titlebar-height: 28px;
}

.app-theme-square-slate .tree-row {
  height: 24px;
  border-radius: 0;
}

.app-theme-square-slate ::-webkit-scrollbar-thumb {
  background: color-mix(in srgb, var(--app-muted) 45%, transparent);
}
```

Install path: `<appData>/app-themes/<app-theme-id>/app-theme.json` and `app-theme.css`.

Browser fallback: `localStorage["arc.app-theme.<id>"]` stores `{ "manifest": { ... }, "css": "..." }`.

## Phases

### Phase 1 — Model, loader, and isolation

Files: `src/lib/settings.ts`, new `src/lib/appThemes.ts`, new `src/lib/appThemes.test.ts`, `src/App.tsx`, `src/dev/preview.tsx`, `src/ui/gallery/UiGallery.tsx`.

1. Widen `AppTheme` to `string`; add `description`, `tags`, `source`, and optional `css` to `AppThemeDefinition`. Add descriptions and tags to the two built-ins. Keep their fonts and `defaultColorTheme` values.
2. Bump `APP_SETTINGS_VERSION` to `12`. In `loadSettings`, accept any app theme id matching `^[a-z0-9]+(?:-[a-z0-9]+)*$`; migration for `< 12` keeps the current ids and resets invalid ones to `DEFAULT_SETTINGS.appTheme`.
3. Add `src/lib/appThemes.ts`:
   - `APP_THEME_ID_PATTERN` and `COLOR_TOKEN_PATTERN`.
   - `setAppThemeRegistry(themes: AppThemeDefinition[]): void` and extend `appThemeDefinition()` to look in the registry before `APP_THEMES`.
   - `normalizeAppThemeDefinition(manifest: unknown, css: string): AppThemeDefinition | null`: validates id, name, description, tags (max 3 strings, each max 32 chars), optional fonts (string, max 200 chars, no `;`, `{`, `}`), and returns `source: "custom"`.
   - `validateAppThemeCss(css: string, id: string): { ok: true } | { ok: false; reason: string }`:
     - strip comments; cap length at 60 KB;
     - reject `@import`, `url(`, `javascript:`, and at-rules other than `@media` and `@supports`;
     - walk nested blocks, validate every selector starts with `.app-theme-${id}` (allow `.app-theme-${id}.app-shell`);
     - reject declarations whose property is a color property unless the value contains `var(--app-`, `transparent`, `currentColor`, `inherit`, or `none`; color properties include `color`, `background*`, `border*-color`, `outline-color`, `box-shadow`, `text-shadow`, `fill`, `stroke`, `caret-color`, `accent-color`, `scrollbar-color`, `text-decoration-color`, `column-rule-color`;
     - reject custom-property declarations matching the canonical color-token list.
   - `loadAppThemes(): Promise<AppThemeDefinition[]>` reads `<appData>/app-themes/*/app-theme.json` plus `app-theme.css` when present, normalizes, drops invalid entries, and returns them. Use `console.warn` with the manifest path and validation reason for skipped themes. In non-Tauri mode read `localStorage` keys beginning `arc.app-theme.`.
   - `deleteAppTheme(id)` and `persistAppTheme(definition)` helpers used by `App.tsx`.
4. In `App.tsx`, add `appThemes` state seeded with `APP_THEMES` and `customAppThemeIds` state. On mount, load and merge custom themes, call `setAppThemeRegistry(merged)`, and reset `settings.appTheme` to `arc-modern` if the stored id is missing.
5. Track the effective theme: `const activeAppTheme = appThemes.find((theme) => theme.id === settings.appTheme) ?? APP_THEMES[0];` Use `activeAppTheme.id` in the shell class placeholders at `App.tsx:5755` and in the dev/gallery shells.
6. Add `const customAppThemeCss = useMemo(...)` joining `css` from loaded custom themes, and render `<style>{customAppThemeCss}</style>` beside `dynamicThemeCss` at `App.tsx:5766`.
7. Add `deleteAppTheme(id)` in `App.tsx`: confirm, remove `<appData>/app-themes/<id>` recursively (or the localStorage key), drop it from state, and reset to `arc-modern` when it was selected.
8. Update `src/dev/preview.tsx` and `src/ui/gallery/UiGallery.tsx` for the new `AppThemeDefinition` fields and `SettingsPanel` props.

Tests: acceptance and rejection cases for `normalizeAppThemeDefinition` and `validateAppThemeCss`, plus `appThemeDefinition` registry fallback.

### Phase 2 — Settings grid and preview

Files: `src/components/SettingsPanel.tsx`, `src/components/SettingsPanel.css`.

1. Replace the app theme `Select` with a `SettingRow id="appTheme" wide` section using the same `.theme-list` grid. Keep the setting search entry and expand its description: "App style is independent of the editor color theme. App themes never change colors."
2. Each `.theme-choice` card shows:
   - name plus `Built-in` / `Custom` badge;
   - description and up to three tags;
   - a mini preview;
   - a delete `IconButton` for custom themes.
3. Clicking a card calls `onChange({ appTheme: theme.id })` only. Do not touch `selectedTheme`.
4. Add `AppThemePreview` as a local component in `SettingsPanel.tsx`. Root:
   `<div className={\`app-theme-card-preview app-theme-${theme.id}\`} aria-hidden="true">`
   with a miniature titlebar, tab strip, tree rows, and one action button using the real chrome class names (`.titlebar`, `.tab-strip`, `.editor-tab`, `.tree-row`, `.action-button`). This lets both built-in and custom CSS style the preview exactly as they style the app. Size it around 180×72px with `transform: scale(...)` or fixed miniature values so it reads as a thumbnail.
5. Add `.app-theme-card-preview` styles in `SettingsPanel.css` using only `--app-*` color tokens and the theme's own geometry variables. The preview inherits the selected color theme, which makes each card show the actual combination the user will get.
6. Wire `appThemes`, `customAppThemeIds`, and `onDeleteAppTheme` through `SettingsPanel` props from `App.tsx`.

### Phase 3 — Build wizard and prompts

Files: `src/lib/agent/builders.ts`, `src/lib/agent/kit.ts`, `src/components/BuildWizard.tsx`, `src/components/BuildWizard.css` if the target card needs it.

1. Extend `BuilderTarget` to `"plugin" | "theme" | "app-theme"`.
2. Replace `THEME_BASES` with a list derived from `BUILTIN_THEMES`:
   ```ts
   export const THEME_BASES = BUILTIN_THEMES.map(({ id, name }) => ({ id, label: name }));
   ```
   This removes the one-item base dropdown. Add `APP_THEME_BASES` derived from `APP_THEMES` (`{ id, label: name }`).
3. Add:
   ```ts
   export type AppThemeAnswers = {
     name: string;
     feel: string;
     base: string;
     traits: string[];
     notes: string;
   };
   export const APP_THEME_TRAITS = [
     "Compact density", "Spacious density", "Square corners", "Rounded corners",
     "Borderless chrome", "Uppercase labels", "Monospace interface", "Quiet motion",
     "Expressive motion", "Custom scrollbars", "Glass chrome", "Minimal chrome",
   ];
   ```
   Add `emptyAppThemeAnswers()`, `appThemeBrief(answers, id)`, and an artifact path branch `arc-app-theme-<id>/`.
4. `appThemeBrief` includes: name, id, output folder, base, feel, selected traits, notes, and build instructions. Instructions must say: read `kit.md`; create `app-theme.json` and `app-theme.css` only; CSS selectors must be scoped to `.app-theme-<id>`; colors only via `var(--app-*)`; no literal colors; no external resources; validate against kit; ask before installing; never overwrite without confirmation.
5. In `BuildWizard.tsx`:
   - add the third target card `App theme` with a `LayoutTemplate`/`PanelsTopLeft` icon;
   - add a `Questions` branch for `target === "app-theme"`: name, feel, base, traits, notes, review;
   - add `renderQuestion` cases for `feel`, `app-theme base`, and `traits` (reuse `bw-options` and the selected/check pattern);
   - keep color theme questions unchanged;
   - review card uses a target label/icon map instead of the plugin/theme ternary;
   - `name` reads from the active answer type; `goBack` clears all three answer sets.
6. In `kit.ts`, update `launchPrompt` and `freeAiPrompt` to name an app theme correctly and include `kit.md` (already included) for this target. `freeAiPromptFile` already derives from the target slug; verify the generated filename for `app-theme`.

Tests: extend or add tests for `artifactPath`, `appThemeBrief`, and the derived base lists if the project has builder tests (add `src/lib/agent/builders.test.ts` if none).

### Phase 4 — Documentation and contract

Files: `ARC_AGENT_KIT.md`, `DESIGN_SYSTEM.md`, `src/lib/AGENTS.md`.

1. Add an **App theme anatomy** section to `ARC_AGENT_KIT.md`: manifest schema, CSS scope rule, allowed color references, forbidden color literals/tokens, install path, fonts, and the fact that app themes are presentation-only.
2. Extend the validation checklist and install handshake for the app theme artifact. Risk note: "an app theme changes layout and typography only; it cannot change colors."
3. Add one line to `DESIGN_SYSTEM.md`: custom app themes live in `app-themes.css`/`app-theme.css` and may use only `--app-*` color tokens, never literals.
4. Add `appThemes.ts` to the `src/lib/AGENTS.md` file table and note the registry behavior.

## Verification

- `npm run verify:fast` while iterating; `npm run verify` before calling the feature done.
- Unit tests cover:
  - valid custom app theme manifest + scoped CSS;
  - rejected unscoped selector;
  - rejected hex, `rgb()`, `hsl()`, and named colors in color properties;
  - rejected `--app-*`, `--text`, and `--bg` assignments;
  - rejected `@import` and `url(`;
  - rejected `@font-face` and unknown at-rules;
  - accepted `color-mix(in srgb, var(--app-muted) 45%, transparent)` and `box-shadow: ... var(--app-highlight)`;
  - accepted `@media (prefers-reduced-motion: reduce)`.
- Manual checks:
  - install a custom app theme folder, restart, confirm it appears in the grid and applies;
  - switch color themes while the custom app theme is selected and confirm colors change but layout does not;
  - switch app themes and confirm `selectedTheme` does not change;
  - delete the selected custom app theme and confirm fallback to Arc Modern;
  - Build tab shows App theme and the color theme base list shows Midnight and Modern;
  - the free-AI prompt for an app theme includes the kit and app theme brief.
- Optional visual check after implementation, only with user approval: open Settings → Appearance and the Build tab, screenshot both grids and the preview card.

## Risks and mitigations

- **CSS can still hide or break UI.** Validation cannot prevent `display: none` on real chrome. Mitigate with the theme being easily switchable from Settings; add a one-line note in the kit that themes must keep all primary navigation, tabs, and the editor visible and usable. Do not add property-level bans beyond the color and URL rules in this plan.
- **Color leakage through named colors or `color-mix` literals.** The color-property rule requires a `var(--app-*` reference or a safe keyword, which blocks both. Test named colors explicitly.
- **Preview bleed.** The mini preview uses real chrome classes and is inside the Settings panel. Keep it inside a bounded, `overflow: hidden` container so tall or wide theme rules cannot expand the card.
- **Unknown stored app theme.** The load effect resets to `arc-modern` after the theme list is known; `activeAppTheme` also falls back safely if rendering happens first.
- **Font registry ordering.** `TerminalView` reads fonts through the registry. Register loaded app themes before the first shell render that uses them; if a terminal already exists, the app-theme state update re-renders the shell.
- **Non-Tauri parity.** Keep the localStorage fallback for `src/dev/preview.tsx` so the preview harness does not crash on missing Tauri APIs.

## Assumptions and unresolved decisions

- App themes may be installed only by copying files as the kit instructs; no import UI is added in this plan.
- Tags are free-form strings from the manifest, capped at three; they are not a fixed vocabulary.
- The mini preview uses the currently selected color theme. This is a deliberate choice: it shows the theme's geometry against the user's actual palette rather than inventing a palette for an app theme.
- If the implementation finds the mini preview unreliable because real chrome classes assume full-size layout, fall back to a token-driven skeleton (radius, density, and control shapes) while keeping the same card layout.

## Outcome

Landed on `feature/app-theme-builder`.

- `src/lib/appThemes.ts` loads folder and localStorage app themes, normalizes manifests, validates CSS, scopes previews, and registers fonts.
- Settings → Appearance shows app themes as a card grid with target descriptions, tags, a real-chrome mini preview, delete for custom themes, and no color-theme coupling.
- Build tab has an `App theme` target with feel, base, traits, notes, brief, and `arc-app-theme-<id>/` output. Color-theme bases now derive from every built-in theme.
- `APP_SETTINGS_VERSION` is 12, `AppTheme` is `string`, and unknown stored ids fall back to Arc Modern.
- `ARC_AGENT_KIT.md`, `DESIGN_SYSTEM.md`, `AGENTS.md`, `src/lib/AGENTS.md`, the preview harness, and the UI gallery are updated.
- Tests cover acceptance, rejection, mixed colors, escapes, scoped media rules, and the preview scoper.

Deviations from the plan:

- The Build target grid is `repeat(auto-fit, minmax(180px, 1fr))` so three cards fit.
- The preview is a `<span>` inside the `Button` primitive, keeping valid content and the raw-button ratchet.
- Literal colors are rejected in every declaration, not only color properties, matching the plan's color-isolation decision.
- The active app theme's rules bleed into previews, so `SettingsPanel` injects preview-scoped CSS after the global theme CSS.

Verification: `npm run verify` passed on 2026-12-04 with 103 frontend tests, both builds, the bundle check, cargo fmt/clippy, and 177 Rust tests. The visual UI check was declined by the user, so no app or browser was opened.

Commits: `7a94254`, `c54ea8c`, `624c2d2`, `a64b58b`.
