---
status: done
updated: 2026-12-04
---

> Archived 2026-12-04 after checking the code. The code is the source of truth; this plan is history.

# Arc Modern Theme Port

Prompt for the arc-editor agent.

```text
Update the Arc Editor desktop app so its default look matches the Arc Mobile design language, and keep the current classic theme as a second selectable theme under a new name.

Context
- Mobile design reference: /home/tibevdb/Documents/Apps/arc-mobile/plans/mobile-design.md
- Mobile token source: /home/tibevdb/Documents/Apps/arc-mobile/app/src/remote/RemoteApp.css
- Target: the arc-editor desktop application in this workspace.

Goal
1. Rename the existing classic app theme to a clear second-theme name, for example "Arc Classic". Keep it working and selectable. Do not delete it.
2. Create a new default theme, for example "Arc Modern", based on the Arc Mobile design document.
3. Apply Arc Modern to the editor shell, panels, dialogs, inputs, menus, tabs, status areas, file tree, search, command palette, and syntax colors.
4. Preserve all existing app behavior, layout structure, commands, keyboard shortcuts, file handling, and persistence. This is a visual and theme-architecture change, not a functional rewrite.

First inspect before editing
- Find the current theme system: theme definitions, token names, CSS variables, settings storage, theme picker UI, and the default theme id.
- Find every place the current classic theme is referenced: theme ids, CSS files, constants, settings defaults, migration code, tests, screenshots, and documentation.
- Read the mobile design document fully. Treat it as the visual specification.
- Check how the app currently handles syntax highlighting and whether it uses a separate syntax theme or CodeMirror/TextMate theme.
- Do not guess file names. Report the files and theme ids you found before making broad changes.

Design direction to apply
- Mood: dark, precise, quiet, technical. Content first, chrome last.
- Replace the old classic palette with the modern palette below.
- Use one indigo accent for active places and primary actions. Do not introduce decorative color.
- Keep surfaces flat, borders hairline, and separation subtle.
- Use generous but efficient spacing, not a dense classic-desktop look.
- Use large readable body text and clear hierarchy.
- Keep destructive actions visually separated from primary actions.
- Respect reduced motion.
- Keep focus visible and contrast accessible.

Modern color tokens
--app-canvas: #08090a
--app-surface: #08090a
--app-raised: #0f1011
--app-border: #23252a
--app-text: #f7f8f8
--app-muted: #9aa0a9
--app-hover: #141516
--app-selected: #232326
--app-accent: #5e6ad2
--app-accent-strong: #8a94ec
--app-accent-text: #ffffff
--app-input: #1c1c1f
--app-error: #eb5757
--app-warning: #f0bf00
--app-highlight: rgb(255 255 255 / 0.08)

Typography
- UI font: Inter Variable, then system sans fallback.
- Code font: Berkeley Mono, JetBrains Mono, then system monospace.
- Base UI text: 15px.
- Primary panel titles: 15-16px, weight 600.
- Body content: 15px.
- Metadata and status text: 12px.
- Inputs: 16px to avoid mobile-style focus zoom and to improve readability.
- Code: 13px monospace.

Shape and spacing
- Radii: 4px tiny chips, 6px rows and buttons, 8px inputs and icon buttons, 10px primary buttons, 12px sheets.
- Spacing scale: 4, 8, 12, 16, 24.
- Borders: 1px, low contrast.
- Avoid heavy shadows. Use a large shadow only for dialogs and floating surfaces.
- Top bars, tab bars, and bottom bars should use a translucent canvas tone with background blur and an inset top highlight where appropriate.

Syntax highlighting
Use the same lightweight palette as the mobile files tab:
- Keyword: #c792ea
- String: #a5d6a7
- Number: #f0bf00
- Comment: var(--app-muted), italic
- Default text: var(--app-text)
Preserve the app's existing language detection and highlighting engine. Only restyle the token colors and font styling.

Application rules
- Apply the modern tokens throughout the app instead of hardcoded classic colors.
- Replace classic gradients, bevels, heavy borders, and inconsistent accent colors with the modern flat surface language.
- Make the editor feel like one continuous dark surface with a single indigo accent.
- Use --app-accent-strong for accent text and icons on dark surfaces. Use --app-accent only for fills.
- Keep the current information architecture. Do not remove workflows, panels, or commands.
- Do not add new features, animations, or settings that were not asked for.
- Remove the old green connection-dot pattern only if the editor has an equivalent redundant top-bar status element. Connection state should be clear through banners or Settings.
- If the editor top bar shows a chat or document name, add the same quiet rename action next to that name only when the editor already has rename support for that object. Do not invent new functionality.

Theme architecture
- Introduce a named theme registry or the app's existing equivalent.
- Theme ids should be stable, for example "arc-modern" and "arc-classic".
- Display names should be user-facing, for example "Arc Modern" and "Arc Classic".
- Default for new installs: Arc Modern.
- Existing users: inspect how the current theme id is stored. Choose the least-breaking migration. Do not silently strand users on an unknown theme id. Document the migration decision.
- The theme picker must show both themes and switch live without restarting the app.
- Renaming the classic theme must not change its visual output. Arc Classic must remain the old look.

Constraints
- Do not replace the editor framework, component library, or syntax engine.
- Do not change keybindings, command behavior, file formats, or data storage except the theme id and theme metadata needed for the new registry.
- Do not delete the classic theme or its assets.
- Do not change unrelated product logic.
- Preserve existing error handling, validation, and security behavior.
- Keep the change as small and coherent as the theme architecture allows.

Acceptance criteria
- Arc Modern is the default theme for new installs.
- Arc Classic is selectable and visually matches the previous classic theme.
- Theme switching works live and persists across restarts.
- No hardcoded classic colors remain in the modern theme path.
- Shell, panels, dialogs, inputs, menus, tabs, file tree, search, and status surfaces use modern tokens consistently.
- Syntax colors match the palette above.
- Focus states are visible.
- Text contrast meets WCAG AA for normal text.
- The app still builds and runs with existing commands.
- No existing command, panel, shortcut, or workflow is broken.

Verification
- Locate the project's documented build, lint, typecheck, and test commands and run them if they exist.
- Manually inspect both themes: Arc Modern and Arc Classic.
- Check the theme picker, settings persistence, restart behavior, dialogs, inputs, menus, file tree, tabs, status areas, and code view.
- Report: files changed, theme ids and names added, migration decision, any classic references left, commands run, and any remaining visual gaps.
```
