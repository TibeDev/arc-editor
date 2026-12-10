---
status: done
updated: 2026-12-04
---

> Archived 2026-12-04 after checking the code. The code is the source of truth; this plan is history.

# Arc: Allo type upgrade and unslop cleanup

## Goal

Replace Arc's interface type with Allo across the desktop app and the remote SPA, then run the unslop passes over every surface. This is an upgrade, not a redesign. Keep the layout, features, panel order, themes and dark character. Improve the type, spacing, contrast, details and motion so the app reads as one deliberate product.

## Confirmed decisions

| Decision | Choice |
| --- | --- |
| Code surfaces | Allo for all interface text. Monaco, terminal, diffs, logs, code blocks and keycaps keep a monospace stack. |
| Scope | Whole desktop app plus the remote SPA, phased by surface. |
| Direction | Precise, quietly warmer. Keep Arc's dark technical character; Allo adds warmth through type, not rounder chrome. |
| Density | Relax slightly. Raise the smallest text one step and rows to 26px. Stay compact. |

## User-visible outcome

- Every interface surface uses the bundled Allo variable font. The same font renders on Linux, Windows and macOS from a local asset.
- Allo's optical size follows the text size. Display text uses a slightly rounder cut. Small metadata uses a slightly sharper cut and tabular figures.
- Code remains fixed-width and aligned. The terminal grid is unaffected.
- Section labels are sentence case. Glossy gradients and tracked uppercase labels are gone.
- Spacing sits on a 4px rhythm. Tree rows, tab strip, panel headers and controls share one vertical scale.
- Every surface passes the unslop checklist, including Settings, GitHub, Plugins, Build, Agents, theme maker and remote.

## Non-goals

- No new features, routes or panels.
- No redesign of the 35-slot color themes or the editor syntax themes.
- No replacement of the Monaco editor, terminal engine or plugin runtime.
- No removal of the user's font presets or saved custom font overrides.
- No bundling of a new monospace font in this pass. Code keeps the current system mono stack.
- No generated imagery. Arc is a tool; the rich moments come from real workspace content and typography.
- No story video unless requested separately.

## Current findings

### Font delivery

No font assets are bundled. Every family is a system-font reference, so rendering depends on what the machine has installed.

| Location | Current value | Problem |
| --- | --- | --- |
| `src/styles/tokens.css:2` | JetBrains Mono stack | Base interface family. |
| `src/lib/settings.ts:20-25` | Inter Variable + Berkeley Mono | Neither is bundled. Inter is absent on this machine, so the default app theme falls back to the OS UI font. |
| `src/lib/settings.ts:31-33` | JetBrains Mono | Arc Classic interface is monospace. |
| `src/remote/RemoteApp.css:53` | Inter Variable + system UI | Remote uses a different family from desktop. |
| `src/styles/app-themes.css:153,191,229` | Berkeley Mono | Keycaps and palette metadata use an unavailable family. |
| `src/components/PluginPanel.css:134` | Nerd Font | Plugin glyph icon font. Keep as an icon-font exception. |
| `src/components/SettingsPanel.css:369` | `ui-monospace` | Font input preview is the only field with a hardcoded family. |
| `src/components/SettingsPanel.tsx:36-46` | Interface presets | Allo is not offered. |

`src/App.tsx:5638-5642` applies the resolved interface font to `.app-shell`. `src/App.tsx:846,984` pass the editor font to Monaco. `src/components/TerminalView.tsx:70` resolves the terminal font. `src/lib/settings.ts:562` injects the editor font into theme CSS.

The three font settings default to empty strings, so the app theme values are active. Existing custom values must stay untouched.

### Audit

| Sign | Location |
| --- | --- |
| Inconsistent family stacks | 8 declarations across desktop, remote and panels. The default theme's Inter is not installed. |
| Tracked uppercase labels | `src/styles/styles.css:956,1094`; `src/components/SettingsPanel.css:265`; `src/components/agents/AgentsWorkspace.css:219,351,579,736`; `src/components/GithubPanel.setup.css:35`; `src/remote/RemoteApp.css:539,599`; `src/remote/agents/AgentsWorkspace.css:202,326,551,708`. |
| Decorative gradients | Tab strip `app-themes.css:91`, active tab `:103`, footer `:126`, settings header `:242`, primary button gloss `:425,443`. |
| Looping shimmer | `src/remote/RemoteApp.css:496-513` skeleton shimmer. |
| Hover scale | `src/styles/styles.css:1426` theme swatch scales to 1.08. |
| Hardcoded chrome colors | `src/styles/styles.css`: `#26292d` tool hover, `#a4a9b0` tree text, `#afb5bd` file icons. |
| One-off spacing | 35px explorer heading, 33px tab strip, 27px/29px/31px rows, 25px preview padding, 22px settings padding, 21px/11px swatches, 7px/5px/3px gaps. |
| Tiny text | 9px and 10px labels across classic shell and panels. |
| Excess weight | 50 declarations at font-weight 600 or higher. Buttons and section labels are 600. |
| Icon drift | Lucide icons at 12, 13, 14 and 15px with default 2px stroke; brand glyphs from react-icons. |
| Contrast | Classic muted `#747980` on `#111315` is 4.25:1. Classic primary button uses white on `#61afef` at 2.36:1. Modern accent text pairs pass. |
| Entrance overload | `BuildWizard.css` animates nearly every element with separate delays. |

`npm run check:ui` currently passes with 0 raw font sizes in desktop CSS, 0 forbidden tokens, and 79 CSS hex values. The ratchet must not be raised.

## Direction

- **Product.** Arc is a focused desktop workspace for building and reviewing web projects.
- **Character.** Calm, exact, quietly warm.
- **World.** A well-kept workbench: graphite surfaces, paper-warm light, crisp instruments.
- **Moments.** The welcome screen with real recent workspaces and shortcut keycaps; the editor empty state; the Build completion screen. Rich type and real content, no decorative filler.
- **Signature.** A 2px accent caret tick on the active object: active tab, active file row, active chat. One tick, used consistently, nowhere else.

## Type system

### Family

```css
--font-ui: "Allo", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
--font-code: "JetBrains Mono", ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace;
```

Allo is proportional. Never use it for Monaco, the terminal, diffs, logs, code blocks, file paths that require column alignment, or keycap text. Those use `--font-code`.

### Roles

| Role | Size | Weight | Axes | Features | Use |
| --- | --- | --- | --- | --- | --- |
| Display | 24-28px | 500 | `opsz 32`, `ROND 60` | `case` | Welcome wordmark, Build completion title. |
| Panel title | 16px | 500 | `opsz 20` | `ss02` | Settings title, dialog titles, page titles. |
| Body | 13-15px | 400 | auto opsz | `ss02`, `tnum` | Descriptions, settings notes, transcript text. |
| Control | 12-13px | 500 | auto opsz | `ss02` | Buttons, tabs, menu items, fields. |
| Meta | 10-11px | 500 | `opsz 9` | `ss02`, `tnum` | Status bar, counts, timestamps, badges, git stats. |
| Code | 12-13px | 400 | n/a | `calt 0`, `clig 0`, `liga 0` | Editor, terminal, diffs, logs, keycaps. |

Rules:

- Use 400 and 500. Use 600 only for a rare dialog title. Replace current 600 button and section-label weights with 500.
- `ss02` gives the serifed I, tailed l, footed 1 and slashed zero. It suits file names, IDs and paths.
- Use `font-variant-numeric: tabular-nums` globally and keep one number format.
- Set `font-optical-sizing: auto` globally. Apply `ROND` only to display selectors, using a complete `font-variation-settings` declaration that includes `"wght"` so the axis value is not lost.
- Turn off `clig` on Allo only inside code-like UI. Typed arrow ligatures are not wanted in paths or diffs.
- No negative letter spacing below 16px. No uppercase transforms. No italic for emphasis.

### Size tokens

`src/styles/tokens.css`:

| Token | Now | New | Note |
| --- | --- | --- | --- |
| `--font-xs` | 9px | 10px | Micro labels and counters. |
| `--font-sm` | 10px | 11px | Badges, hints, keycaps. |
| `--font-md` | 11px | 12px | Controls and field labels. |
| `--font-lg` | 12px | 13px | Classic body. |
| `--font-xl` | 16px | 16px | Panel titles. |
| `--leading-tight` | 1.2 | 1.3 | Allo needs more room than JetBrains Mono. |

`src/styles/app-themes.css` Arc Modern overrides become `--font-xs: 10px`, `--font-sm: 11px`, `--font-md: 13px`, `--font-lg: 15px`. Modern body stays 15px; control text gains one step for Allo.

Remote keeps its current 12/13/14/15 scale. It is a touch surface and already readable. Replace the family and line-height only.

### Spacing and density tokens

Move the shell to a 4px rhythm. Keep 1px borders, 12px icon columns and 2px optical nudges.

| Token / element | Now | New |
| --- | --- | --- |
| `--titlebar-height` | 26px base, 32px modern | 32px both themes |
| `--tab-strip-height` | 34px base, 36px modern | 36px both themes |
| `--control-height-sm` | 26px | 28px |
| `--control-height-md` | 30px | 32px |
| `--control-height-lg` | 34px | 36px |
| Explorer heading | 35px | 36px |
| Tree row | 24px | 26px |
| Search row | 30px | 32px |
| Status/footer | 28px | 28px |
| Command palette row | min 40px | 40px |
| Settings toggle row | min 58px | 56px |

Normalize container padding and gaps to 4, 8, 12, 16, 24, 32. Keep 1px hairlines and exact optical centering. Do not change editor split behavior or persisted widths.

## Font delivery architecture

1. Add the font asset:
   - `src/assets/fonts/AlloVariable.woff2` from `allo-font@1.1.1`, 738,492 bytes.
   - SHA-256 `3274267ecffcca17450caeaa751280647e0509b2176001e96fb333f0ddbb3c34`.
   - `src/assets/fonts/OFL.txt` from the same package, SHA-256 `abd0d6f604be7d1471efaa0bf89bca030d4a666437bfb507b85974d127902690`.
   - Source: <https://github.com/joshpuckett/allo>, license SIL OFL 1.1.
2. Add `src/styles/fonts.css`:

```css
@font-face {
  font-family: "Allo";
  src: url("../assets/fonts/AlloVariable.woff2") format("woff2");
  font-weight: 100 900;
  font-style: normal;
  font-display: block;
}
```

3. Import `./styles/fonts.css` first in `src/main.tsx` and `../styles/fonts.css` in `src/remote/main.tsx`, before `tokens.css`.
4. Change `src/styles/tokens.css` root to `var(--font-ui)`, add `--font-code`, set `font-optical-sizing: auto`, `font-variant-numeric: tabular-nums`, and `font-feature-settings: "ss02" 1`.
5. Change `APP_THEMES` interface fonts in `src/lib/settings.ts` to the Allo stack for both themes. Leave `editorFont` and `terminalFont` as the mono stack. Add an exported `CODE_FONT_STACK` constant only if it removes duplication; do not change the stored string format.
6. Replace the body family in `src/remote/RemoteApp.css:53` with the Allo stack. Set `--editor-font` to the mono stack.
7. Replace Berkeley Mono references in `src/styles/app-themes.css` with `var(--font-code)`.
8. Add `{ label: "Allo", value: '"Allo", system-ui, sans-serif' }` to `interfaceFonts` in `src/components/SettingsPanel.tsx`. Keep every existing preset.
9. Add `THIRD_PARTY_NOTICES.md` with the Allo copyright and OFL notice, or add a section to an existing notices file. Mention Allo in `README.md` credits.
10. Before first paint, call `void document.fonts.load('400 13px Allo')` in both entry files. Do not block rendering. `font-display: block` covers the local load. In `isFontAvailable`, accept a loaded webfont with `document.fonts.check` before the canvas check.

Bundle cost is about 740KB per bundle, so about 1.5MB total for desktop and remote. If that is unacceptable, switch to `AlloVariableFriendly.woff2` at 295KB and drop the `ROND` axis. Do not do both.

## Implementation phases

### Phase 0: Baseline

1. Run `npm run dev`, open `http://localhost:1420`, and capture the current shell, Settings, GitHub, Plugins, Build, Agents, theme maker and welcome screen. Capture remote separately if a session can be started.
2. Run `npm run check:ui` and record the counts.
3. Confirm the audit list above against the live screens. Add any sign found on a screen but not in this plan.
4. Do not edit yet.

### Phase 1: Font foundation

1. Vendor the font and license. Keep the checksum in the plan or a comment.
2. Add `fonts.css` and import it in both entry points.
3. Update `tokens.css`, `app-themes.css`, `settings.ts`, `RemoteApp.css`, `SettingsPanel.tsx`.
4. Verify Allo renders in the shell and remote, and that `document.fonts.check('13px Allo')` is true.
5. Verify Monaco and the terminal still use the mono stack and align correctly.
6. Verify the Settings interface font preset shows Allo and that the font preview renders it.

### Phase 2: Spacing

Files: `src/styles/tokens.css`, `src/styles/styles.css`, `src/styles/app-themes.css`, `src/styles/layout-overrides.css`, all panel CSS, both `AgentsWorkspace.css` files, `src/remote/RemoteApp.css`.

- Apply the density table.
- Normalize shell padding, explorer padding, tab padding, panel headers, settings sections, dialog padding, form gaps and command palette rows.
- Make equal things equal: all tree rows, all tab heights, all panel headers, all menu rows, all settings rows.
- Align icon columns and label starts. Numeric columns align right.
- Keep functional scrollbars and resize handles unchanged.

Stop and check the shell at 1280x800 and 1920x1080 before moving on.

### Phase 3: Color

- Remove the tab strip, active tab, footer and settings header tone gradients. Use flat surfaces and hairlines.
- Remove the primary button gloss gradient and inset highlight. Flat accent, hover to `--app-accent-strong`.
- Replace `#26292d`, `#a4a9b0`, `#afb5bd` with `--app-hover`, `--app-secondary`, `--app-muted`.
- Fix contrast in `MIDNIGHT_THEME` (`src/lib/settings.ts`): raise `muted` to at least 4.5:1 and set `accentText` to a dark value because white on `#61afef` is 2.36:1. Do not change the accent hue.
- Keep each theme's accent. Do not retheme all 35 slots.
- Keep semantic colors for meaning only.
- Remove colored glows and colored shadows. Neutral elevation only.
- Verify all text roles at 4.5:1 for normal text.

### Phase 4: Icons

- Standardize Lucide UI icons at 15px with 1.5 stroke. File icons may stay 14px. Window controls stay 14px.
- Prefer one CSS rule for stroke width over editing every call site.
- Keep brand glyphs from `react-icons/si` as they are.
- Keep the Nerd Font plugin glyph as an icon-font exception.
- Remove icons that carry no meaning. Keep status dots for categories that need color.
- Align every icon in one column with one gap.

### Phase 5: Copy

- Convert uppercase tracked labels to sentence case: Explorer, Settings sections, Agents sections, GitHub setup, remote sections.
- Remove exclamation marks and trailing periods from short labels, badges and buttons. Keep periods on multi-sentence descriptions.
- Shorten placeholders and labels. Keep the existing facts; do not invent claims.
- Audit visible strings in `App.tsx`, `SettingsPanel.tsx`, `GithubPanel`, `PluginPanel`, `BuildWizard`, `AgentsWorkspace`, `RemoteApp`. Change only strings that break the rules.

### Phase 6: Typography

- Apply the role table. Use tokens, not raw sizes.
- Replace 600 weights on buttons, section headings and labels with 500. Keep 600 only for a rare dialog title.
- Remove `text-transform: uppercase` and letter-spacing from the 14 listed selectors.
- Set `ss02` and tabular numbers. Apply `ROND` only to display selectors.
- Keep keycaps, code and diffs in `--font-code`.
- Remove negative tracking below 16px.
- Check that file names, paths and IDs use `ss02` and remain readable.

### Phase 7: Layout

- Keep the sections and order. Fix alignment and proportions inside sections.
- Confirm the sidebar sits between 240 and 280. Keep the current 244 unless labels clip at the new size.
- Keep the desktop shell filling the viewport. Do not shrink panels into centered columns.
- Give the welcome screen one composed moment: real recent workspaces, shortcut keycaps, the Arc wordmark in Allo display, and calm empty space. No illustration filler.
- Empty states use real next actions, not decorative graphics.
- The remote layout stays a real app layout at tablet width, not a mobile card stack.

### Phase 8: Details

- Nested radii: inner radius equals outer radius minus padding, minimum 4.
- Controls use 8-10px radius where the theme allows; cards 12-16; panels 14-20. Do not make everything a pill.
- Counts and git metadata become quiet tabular text, not pills.
- Keycaps use `--font-code` and the keycap surface.
- Active states use a surface step plus hairline, plus the caret-tick signature.
- Keep visible focus rings for keyboard users.
- Remove the theme swatch hover scale.

### Phase 9: Visual moments

- No generated images. The product is the visual.
- Welcome: Arc wordmark, real recent workspaces, keycaps, one accent caret tick.
- Editor empty state: plain, useful actions.
- Build completion: Allo display title, real generated path, one primary action.
- Keep ornament out of the chrome.

### Phase 10: Motion

- Remove the remote skeleton shimmer loop. Use static muted rows with a single fade.
- Reduce Build Wizard to one entrance for the main content. Remove per-element `bw-ink-accent` and per-element delays. Keep loading spins.
- Use one easing curve and the existing fast/base durations.
- Transition color, background, border, opacity and transform only. Do not animate width, height, top or left except progress indicators.
- Remove hover scale on cards and swatches.
- Respect `prefers-reduced-motion`.

### Phase 11: Verification and docs

1. Run `npm run check:ui`. Then run `npm run check:ui -- --update` only to lower the baseline after counts drop, then run `npm run check:ui` again.
2. Run `npm run build`. This runs `tsc -b`, the UI ratchet, the desktop bundle and the remote bundle. Confirm the font asset exists in both outputs.
3. Run `npm run tauri dev` and inspect every surface at 1280x800 and 1920x1080.
4. Inspect remote at 390x844 and 1024x768.
5. Confirm editor alignment, terminal grid, diff columns and keycap rendering.
6. Confirm no `Inter`, `Berkeley Mono` or interface `JetBrains Mono` selectors remain. `JetBrains Mono` may remain only in code selectors.
7. Run `graphify update .` after code changes.
8. Update `DESIGN_SYSTEM.md`: type roles, family names, size tokens, density tokens, font exception for code, Allo license and asset path.
9. Update `AGENTS.md` only if the font exception or asset location needs to be recorded for future agents.

## Surface checklist

| Surface | Required checks |
| --- | --- |
| Titlebar | 32px height, icon size, drag region, window controls, no family drift. |
| Explorer | 36px heading, 26px rows, 12px icon column, sentence case, Allo labels, selected tick. |
| Tabs | 36px strip, flat active surface, close affordance, dirty dot, Allo tab names. |
| Editor chrome | Breadcrumbs, status/footer, find widget, Monaco font untouched, no layout jump. |
| Terminal | Mono font untouched, grid alignment, padding on the 4px scale. |
| Command palette | Input, rows, shortcut keycaps, metadata, one entrance. |
| Welcome | Allo display wordmark, real recent workspaces, keycaps, no filler. |
| Context menus | Row height, shortcut column, danger color, hairlines. |
| Settings | Section labels sentence case, 56px toggle rows, font preview, Allo preset, contrast. |
| GitHub | Tabs, auth/setup, diff columns, stats tabular, sentence case. |
| Plugins | Cards, marketplace metadata, icon glyph exception, API docs code font. |
| Build | One entrance, display title, option rows, progress, real paths. |
| Agents | Sidebar headers, chat list, transcript, composer, approvals, question cards, both CSS copies. |
| Theme maker | Preview uses Allo interface and mono editor, swatches without hover scale. |
| Remote | Allo body, mono code, file browser rows, agents, settings, no shimmer. |
| Dialogs/toasts/banners | Copy rules, radius nesting, focus ring, one entrance. |

## Risks and mitigations

| Risk | Mitigation |
| --- | --- |
| Allo is proportional | Code surfaces keep the mono stack. Document the exception in `DESIGN_SYSTEM.md`. |
| WebKitGTK ignores the `ROND` axis | Default roundness 50 still renders. Test on Linux first. If ignored, keep `opsz` and weight only. |
| Layout shift while the font loads | Local asset, `font-display: block`, `document.fonts.load` on startup. Do not block the app on `document.fonts.ready`. |
| Saved interface font overrides | Preserve them. Do not migrate or overwrite user settings. Only theme defaults change. |
| Bundle size grows about 1.5MB | Accept full variable font for `ROND`. Switch to Friendly only if size becomes a release blocker. |
| `check:ui` raw font-size target is 0 | Use tokens for every desktop font size. Remote CSS is outside the ratchet but follows the same rule. |
| Classic primary button contrast | Set `accentText` dark in `MIDNIGHT_THEME`; verify white-on-accent is never used there. |
| Removing gradients flattens hierarchy | Rebuild hierarchy with surface steps, hairlines and one accent, per unslop. |
| Build Wizard motion feels abrupt | Keep one container entrance; remove only per-element delays and color fades. Check reduced motion. |
| Two Agents CSS copies diverge | Apply every Agents change to `src/components/agents/` and `src/remote/agents/`. |
| Plugin glyphs lose their icon font | Keep Nerd Font for `plugin-glyph` only. It is an icon font, not interface text. |
| `isFontAvailable` runs before Allo loads | Use `document.fonts.check` or run the check after `document.fonts.load`. |

## Verification commands

```sh
npm run check:ui
npm run check:ui -- --update
npm run check:ui
npm run build
npm run tauri dev
graphify update .
```

There is no frontend test runner. `npm run build` is the typecheck gate. Rust is untouched, so `cargo test` is not required for this plan.

## Acceptance criteria

- `document.fonts.check('13px Allo')` is true in desktop and remote.
- Every interface surface uses Allo from the bundled asset. No interface selector references Inter, Berkeley Mono or JetBrains Mono.
- Monaco, terminal, diffs, logs, code blocks and keycaps use `--font-code` and stay aligned.
- All desktop CSS font sizes use tokens. `check:ui` reports 0 raw font sizes and no ratchet increase.
- No uppercase tracked labels remain.
- No hue gradients, gradient text, glows, colored shadows or looping shimmer remain.
- Body and muted text meet 4.5:1. Classic accent text meets 4.5:1.
- Spacing uses the 4px scale, with only 1px hairlines, 2px optical nudges and 12px icon columns as exceptions.
- Equal rows and controls share one height. Icon columns and label starts align.
- `npm run build` passes for desktop and remote.
- Each surface in the checklist has been opened and compared with the audit.

## Assumptions

- Allo 1.1.1 is the accepted version. The full variable WOFF2 is vendored from `allo-font@1.1.1`.
- The app keeps its dark, precise character. Surfaces are not re-tinted warm; warmth comes from Allo.
- Code remains monospace this pass. Bundling a better mono is a separate decision.
- User font overrides are preserved. Only the theme defaults change.
- No Playwright is installed, so the unslop snapshot script is optional. Baseline uses `npm run dev` and manual screenshots.
- The remote SPA is in scope even though it has duplicated Agents CSS.

## Credits

Allo by Josh Puckett, SIL Open Font License 1.1. <https://github.com/joshpuckett/allo> and <https://allo.joshpuckett.me>. Include the OFL text with the bundled font.
