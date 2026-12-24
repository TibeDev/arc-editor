# Arc design system

Arc is one product. Every surface uses the same tokens and the same small control set. This file is the contract for people and agents. Read it before adding or changing UI.

How Arc should look and feel lives in `docs/design/`: `look-and-feel.md`, `surfaces.md` (anatomy and reference files per surface type), `icons.md`, `copy.md`, `states.md`, `decisions.md`, and reference screenshots in `docs/design/screens/`. Agents follow `.claude/skills/arc-ui/SKILL.md`. This is the only design source; do not add a `DESIGN.md`.

## Principles

1. One product. A new panel should look like it belongs beside Settings, GitHub, Plugins, Build, and Agents.
2. Tokens first. Colors, type, spacing, radius, motion, and z-index come from CSS variables. Feature CSS does not invent values.
3. Composition over configuration. Use a primitive and compose it. Do not add a prop that only one caller needs.
4. No new primitive without two real usages. A second use case earns the extraction. A first one stays local.
5. Move markup, not behavior. UI migrations preserve handlers, validation, permissions, and copy.

## Token contract

Canonical color prefix is `--app-*`. Runtime values come from `themeCss()` in `src/lib/settings.ts`. Fallbacks and scales live in `src/styles/tokens.css`. App theme presentation overrides live in `src/styles/app-themes.css` (ordered imports of `src/styles/app-themes/modern.css` and `src/styles/app-themes/sonoma.css`); custom app themes live in a folder with `app-theme.json` and `app-theme.css` and may use only `--app-*` color tokens, never literals.

No feature CSS may define `--settings-*`, `--macos-*`, `--bw-*`, or a local `--theme-*` palette. `npm run check:ui` fails on those prefixes.

### Color tokens

| Token | Purpose | Source |
| --- | --- | --- |
| `--app-canvas` | Window and page background | `colors.background` |
| `--app-surface` | Panels and sidebar | `colors.sidebar` |
| `--app-raised` | Cards, menus, raised controls | `colors.raised` |
| `--app-input` | Input and field background | `colors.input` |
| `--app-border` | Dividers and control borders | `colors.border` |
| `--app-border-subtle` | Soft container and card outlines | `color-mix(in srgb, colors.border 65%, transparent)` |
| `--app-text` | Primary text | `colors.text` |
| `--app-secondary` | Labels and secondary text | `colors.secondaryText` |
| `--app-muted` | Hints, placeholders, disabled text | `colors.muted` |
| `--app-hover` | Hover surface | `colors.hover` |
| `--app-selected` | Selected and active surface | `colors.selected` |
| `--app-accent` | Primary accent | `colors.accent` |
| `--app-accent-strong` | Accent hover and emphasis | `colors.accentStrong`, falls back to accent |
| `--app-accent-text` | Text and icons on accent | `colors.accentText` |
| `--app-warning` | Warnings | `colors.warning` |
| `--app-error` | Errors and destructive actions | `colors.error` |
| `--app-success` | Success and passing states | `colors.success`, falls back to `colors.string` |
| `--app-highlight` | Subtle overlays and inset highlights | `colors.highlight` or text with opacity |
| `--app-focus-ring` | Focus outline color | accent |
| `--app-overlay` | Modal and backdrop fill | computed from theme overlay alpha |
| `--app-shadow-sm` | Small elevation | fixed scale |
| `--app-shadow-md` | Menus and dialogs | fixed scale |

Legacy variables such as `--bg`, `--panel`, `--line`, `--text`, `--muted`, `--selected`, `--hover`, `--secondary-text`, `--accent`, `--warning`, `--error`, and `--string` remain in `themeCss()` output for editor and plugin CSS. Do not use them in new app chrome. App-owned chrome uses `--app-*` only; plugin/editor fallback chains stay in `src/styles/pluginExtensions.css` and feature fallback sites such as BuildWizard's `--ai-danger`/`--ai-success`.

### Type family

| Token | Value | Use |
| --- | --- | --- |
| `--font-ui` | `"Allo", system-ui, ...` | All interface text |
| `--font-code` | `"JetBrains Mono", ui-monospace, ...` | Monaco, terminal, diffs, logs, code blocks, keycaps |

Allo is bundled from `allo-font@1.1.1` at `src/assets/fonts/AlloVariable.woff2`, declared in `src/styles/fonts.css`, and licensed under the SIL Open Font License 1.1 (`src/assets/fonts/OFL.txt`, `THIRD_PARTY_NOTICES.md`). Allo is proportional, so code surfaces keep `--font-code`. Do not use Allo for the Monaco editor, terminal, diffs, logs, aligned paths, code blocks, or keycap text.

### Type tokens

| Token | Value | Use |
| --- | --- | --- |
| `--font-xs` | 10px | Micro labels and counters |
| `--font-sm` | 11px | Hints, badges, keycaps |
| `--font-md` | 12px | Control text, field labels |
| `--font-lg` | 13px | Body and section titles |
| `--font-xl` | 16px | Dialog and panel titles |
| `--font-2xl` | 18px | Page titles |
| `--font-3xl` | 20px | Large headings |
| `--font-4xl` | 24px | Display headings |
| `--leading-tight` | 1.3 | Titles |
| `--leading-normal` | 1.5 | Body copy |

Arc Modern overrides the small type steps to 10/11/13/15. Primitives inherit the override because they read the variables.

Type roles: display 24-28px at weight 500 with `opsz 32` and `ROND 60`; panel titles 16px at 500; body 13-15px at 400; controls 12-13px at 500; meta 10-11px at 500; code 12-13px at 400. Use 400 and 500. Keep 600 only for a rare dialog title. Use sentence case, no uppercase transforms, no negative tracking below 16px, and no italics for emphasis. `ss02` and tabular numbers are set on the root; code surfaces disable ligatures.

### Space tokens

| Token | Value |
| --- | --- |
| `--space-xs` | 4px |
| `--space-sm` | 8px |
| `--space-md` | 8px, legacy alias of `--space-sm`; do not use in new code |
| `--space-lg` | 12px |
| `--space-xl` | 16px |
| `--space-2xl` | 24px |
| `--space-3xl` | 32px |

Spacing follows a 4px rhythm. Use `xs` (4), `sm` (8), `lg` (12), `xl` (16), `2xl` (24), `3xl` (32). `--space-md` stays 8px so existing layouts do not move (`docs/design/decisions.md` DD-6); `npm run check:ui` ratchets its usage down. Keep 1px hairlines, 2px optical nudges, and 12px icon columns as the only exceptions. Equal rows and controls share one height.

### Radius, control, motion, z-index

| Token | Value | Use |
| --- | --- | --- |
| `--radius-xs` | 3px | Small chips |
| `--radius-sm` | 4px | Buttons, inputs |
| `--radius-md` | 5px | Fields, compact cards |
| `--radius-lg` | 6px | Cards, menus |
| `--radius-xl` | 8px | Dialogs, large cards |
| `--radius-pill` | 999px | Badges and pills |
| `--radius-circle` | 50% | Dots and spinners |
| `--control-height-sm` | 28px | Small buttons |
| `--control-height-md` | 32px | Default controls |
| `--control-height-lg` | 36px | Settings fields |
| `--titlebar-height` | 32px | Window chrome |
| `--tab-strip-height` | 36px | Editor tabs |
| `--motion-instant` | 80ms | Exits and value swaps |
| `--motion-fast` | 120ms | Hover, focus, press, menus, fields |
| `--motion-base` | 180ms | Dialogs, drawers, toasts, progress |
| `--motion-hold` | 1400ms | Success confirmation hold |
| `--motion-stagger` | 20ms | List stagger, max 6 items |
| `--motion-distance-xs` | 4px | Micro rise/slide |
| `--motion-distance-sm` | 8px | Dialog, drawer, floating panel |
| `--motion-scale-press` | 0.98 | Button press |
| `--motion-scale-press-compact` | 0.92 | Compact control press |
| `--motion-scale-surface` | 0.98 | Overlay surface enter |
| `--motion-scale-pop-in` | 0.85 | Icon, check, spinner enter |
| `--motion-scale-emphasis` | 1.08 | Active accent pop |
| `--motion-scale-drag` | 1.02 | Drag preview |
| `--motion-drag-opacity` | 0.55 | Drag source dim |
| `--motion-spin` | calc(var(--motion-base) * 5) | Shared spinner loop (900ms) |
| `--motion-sweep` | calc(var(--motion-base) * 8) | Indeterminate and skeleton sweep (1440ms) |
| `--motion-pulse` | calc(var(--motion-base) * 8) | Active live pulse (1440ms) |
| `--motion-flash` | calc(var(--motion-fast) * 5) | Accent wash (600ms) |
| `--ease-standard` | cubic-bezier(0.2, 0.8, 0.2, 1) | Enter and state changes |
| `--ease-exit` | cubic-bezier(0.4, 0, 1, 1) | Exits |
| `--z-content` | 1 | Content |
| `--z-popover` | 20 | Popovers |
| `--z-overlay` | 80 | Backdrops |
| `--z-plugin-overlay` | 120 | Plugin overlays |
| `--z-toast` | 130 | Toasts |
| `--z-select` | 400 | Select menus |
| `--z-dialog` | 500 | Dialogs and Arc confirmations |

Do not write literal `z-index` values in feature CSS or inline styles.

Shared recipes and grouped selectors live in `src/styles/motion.css`. UI primitives own base state, press, field, success, spinner, and skeleton motion; features compose shared recipe classes and `data-motion-state="closing"` instead of adding local keyframes or durations.

### Icons

Lucide icons use the 14 / 15 / 16 / 20 scale: 14 for rows and inline text, 15 for toolbar `IconButton`s, 16 for close and primary standalone actions, 20 for empty states. See `docs/design/icons.md`.

## Component catalog

All primitives live in `src/ui/` and export from `src/ui/index.ts`. They are plain React with no context, no provider, and no Tauri import, so the desktop and remote bundles share them.

### Button

Use for every action that is not a structural row, tab, or menu item.

Props: `variant: "primary" | "secondary" | "ghost" | "danger"` default `secondary`; `size: "sm" | "md"` default `md`; `iconOnly`; `loading`; native button props.

States: hover, active, focus-visible, disabled, loading. `loading` sets `aria-busy` and disables the control.

```tsx
<Button variant="primary" onClick={save}>Save</Button>
<Button variant="danger" loading={deleting}>Delete</Button>
<Button variant="secondary" iconOnly aria-label="Add"><Plus size={14} /></Button>
```

The element keeps the plugin-facing `action-button` class and the established `action-button--primary`, `action-button--secondary`, `action-button--compact` names. New modifiers are additive.

Do not create a second `.foo-button` style. Change the primitive if a state is missing.

### IconButton

Use for icon-only toolbar, close, and row actions. `label` is required and becomes the accessible name.

Props: `label`; `size: "sm" | "md"`; `variant: "ghost" | "secondary"`; `active`; native button props.

```tsx
<IconButton label="Close settings" onClick={close}><X size={16} /></IconButton>
<IconButton label="Search" variant="secondary" active={open}><Search size={15} /></IconButton>
```

Keeps the plugin-facing `icon-button` class.

### Input

Use for single-line text, search, password, number, and URL fields.

Props: native input props, `leading`, `trailing`, `invalid`.

States: default, hover, focus-visible, invalid, disabled.

```tsx
<Input type="search" leading={<Search size={13} />} placeholder="Search files" />
<Input invalid={Boolean(error)} aria-describedby="repo-error" />
```

Do not restyle `.ui-input` in feature CSS. Wrap it in `Field` for label and error layout.

### Field

Use to label and describe one control. It renders the label, control, and either the error or the hint.

Props: `label`, `hint`, `error`, `htmlFor`, `children`, `className`.

```tsx
<Field label="Repository" hint="Owner/name" error={error} htmlFor="repo">
  <Input id="repo" invalid={Boolean(error)} />
</Field>
```

Do not put two controls in one `Field`.

### Select

Use for a bounded list of options. It is a custom listbox with keyboard support, typeahead, Escape to close, and portal positioning.

Props: `value`, `options` (`{ value, label, disabled? }`), `onChange`, `disabled`, `ariaLabel`, `title`, `placeholder`, `size: "sm" | "md"`, `invalid`, `menuMaxHeight`.

States: closed, open, selected, disabled, focus-visible, invalid.

```tsx
<Select
  ariaLabel="Branch"
  value={branch}
  onChange={setBranch}
  options={[{ value: "main", label: "main" }]}
  invalid={!branch}
/>
```

Keeps the plugin-facing `arc-select`, `arc-select-trigger`, and `arc-select-menu` classes. Do not build a second dropdown.

### Dialog

Use for true modal tasks and confirmations. It uses native `<dialog>` with `showModal()`, a shared backdrop, Escape handling, focus entry, and focus return to the trigger.

Props: `open`, `title`, `description`, `onClose`, `footer`, `size: "sm" | "md" | "lg"`, `initialFocusRef`, `closeOnBackdrop`, `className`, `children`.

Behavior: Escape closes, backdrop click closes unless `closeOnBackdrop={false}`, focus moves to `initialFocusRef` or the first focusable element, and focus returns to the trigger.

```tsx
<Dialog
  open={open}
  title="Remove project?"
  description="This deletes the worktree and its changes."
  onClose={close}
  footer={
    <>
      <Button variant="ghost" onClick={close}>Cancel</Button>
      <Button variant="danger" onClick={remove}>Remove</Button>
    </>
  }
>
  <p>Remaining chats stay in the project.</p>
</Dialog>
```

Use `className` for a documented layout variant. Settings uses `settings-dialog` for a full-height panel. Do not create another overlay or backdrop.

### Badge

Use for short status labels and counts.

Props: `tone: "neutral" | "accent" | "success" | "warning" | "danger"` default `neutral`; `dot`; `children`; `className`.

```tsx
<Badge tone="success" dot>Passing</Badge>
<Badge tone="warning">Modified</Badge>
```

Do not use a badge for an action. Use `Button`.

### EmptyState

Use for zero-data, no-match, and error states.

Props: `icon`, `title`, `description`, `action`, `compact`, `error`, `className`.

```tsx
<EmptyState
  icon={<Inbox size={22} />}
  title="No plugins installed"
  description="Install a plugin or import a ZIP to get started."
  action={<Button variant="primary">Browse marketplace</Button>}
/>
```

Use `compact` inside a card or sidebar. Use `error` only for a failed load, not for empty data.

### Card

Use to group related content with an optional header, actions, and footer.

Props: `header`, `actions`, `footer`, `children`, `className`, `variant: "flat" | "raised" | "danger"` default `raised`.

```tsx
<Card header="Identity" actions={<Button size="sm">Edit</Button>} footer={footer}>
  <p>user@example.com</p>
</Card>
```

Do not nest a raised card inside another raised card. Use `flat` for grouped rows inside a panel.

### ViewSwitch

Use for a list or grid layout toggle above a collection. It is one button that flips between the two modes, with the active mode highlighted.

Props: `value: "list" | "grid"`, `onChange`, `className`.

```tsx
<ViewSwitch value={view} onChange={setView} />
```

Persist the choice per panel in `localStorage` (`arc.plugins-view`, `arc.issues-view`). Used by Plugins and Issues.

### Menu pattern, CSS only

`src/ui/ui.css` provides `.ui-menu`, `.ui-menu-item`, `.ui-menu-item.is-danger`, `.ui-menu-shortcut`, `.ui-menu-separator`, and `data-selected="true"`. There is no Menu component in v1 because positioning differs per caller.

```tsx
<div className="ui-menu" role="menu">
  <button className="ui-menu-item" role="menuitem">New file<span className="ui-menu-shortcut">Ctrl+N</span></button>
  <div className="ui-menu-separator" role="separator" />
  <button className="ui-menu-item is-danger" role="menuitem">Delete</button>
</div>
```

Every menu item is keyboard reachable and keeps a visible focus ring.

## Patterns

### Page shell

Use the existing `.app-shell` theme scope. The page reads `--app-canvas`, `--app-text`, and `--app-border`. It does not define colors.

### Toolbar

A toolbar is a row of `IconButton` controls with labels as tooltips. Group related actions. Do not mix button heights.

### Form field

Use `Field` plus `Input` or `Select`. Show one hint or one error, never both. Connect errors with `aria-invalid` and `aria-describedby`.

### Dialog

Use `Dialog` for modal work. Use `showArcDialog` and `showArcPrompt` for imperative confirmations from non-React code. Both use `.arc-dialog` and `--z-dialog`.

### Destructive confirmation

Use a danger `Button` in the dialog footer and a specific title that names the object. Do not use "Are you sure?".

### Status badge

Use a tone that matches the state. Use `dot` for live or connection state. Keep labels one to three words.

### Context menu

Use the `.ui-menu` classes. Keep the existing `.context-menu` and `.arc-select-menu` class names for plugin compatibility. Add `.ui-menu` alongside them when migrating a caller.

## Proof and verification

Start the dev server:

```sh
npm run dev
```

Open the gallery:

```text
http://localhost:1420/?ui
```

The route exists only when `import.meta.env.DEV` is true. Production builds do not include it in navigation or in the app shell.

The gallery renders every primitive, every variant, and disabled, loading, invalid, selected, and empty states with the active theme tokens. Each section includes a copyable example. Current screenshots are stored at `docs/design/screens/gallery-modern-wide.png` and `docs/design/screens/gallery-modern-narrow.png`.

Real surfaces render in the browser through the preview harness (`/?preview=<surface>&theme=<theme>`, see `docs/design/README.md`). `npm run screenshots` captures every surface in three themes and two widths; `npm run test:visual` compares them with the references in `docs/design/screens/`.

Automated proof:

```sh
npm run verify:fast
npm run screenshots
npm run verify
```

`npm run check:ui` is part of `npm run verify` and `npm run build`. It fails when raw buttons, raw inputs, CSS hex literals, raw font sizes, forbidden token prefixes, literal spacing, radius, z-index, or durations, inline style literals, off-scale icon sizes, font families, or `--space-md` usage rise, and when the baseline lists a file that no longer exists. Oxlint (`npm run lint`, configured in `oxlint.config.ts`) fails on hook rule violations, icon-only buttons without an accessible name, Tauri imports in `src/components/agents/` outside the host files, and plugin runtime, terminal, or updater imports in `src/remote/`. Run `node scripts/check-ui.mjs --update` only to lower the baseline. It refuses increases.

Structural allowlist for raw controls: file tree rows, editor tabs, split dividers, resize handles, terminal controls, theme color pickers, title bar window chrome, and plugin host chrome. The script lists these files in `structuralAllowlist`.

## Migration rules

1. Inventory the surface controls and token usage.
2. Replace raw controls with primitives. Keep handlers, labels, validation, and permissions.
3. Delete the replaced CSS. Do not layer overrides.
4. Replace literals with tokens. Round spacing only when the visual delta is under 2px.
5. Check the default theme, Arc Modern, a light theme if present, and a narrow width.
6. Check keyboard order, Escape, focus return, disabled, loading, invalid, empty, error, and selected states.
7. Lower the ratchet baseline in the same change.

Plugin-facing classes are public API. Never rename `.action-button`, `.icon-button`, `.arc-plugin-*`, `.arc-dialog*`, or `.arc-select*`.

## Migration status

| Surface | Status | Notes |
| --- | --- | --- |
| Tokens | Done | `tokens.css`, `themeCss()`, app contract, legacy aliases |
| Primitives | Done | `src/ui/`, gallery, dialog behavior |
| Settings | Done | Dialog shell, actions, text inputs, provider cards |
| GitHub | Done | Buttons, inputs, cards, badges, empty changes |
| Plugins | Done | Filters, toggles, search, empty states |
| Build wizard | Done | Options, actions, inputs, app tokens |
| Agents | Done | Sidebar, composer, pickers, approval and question actions, add, clone, and provider install dialogs |
| App shell | Done | Toolbar, welcome actions, search, menu class |
| Remote | Done | `RemoteApp` uses shared primitives and renders the one agents UI from `src/components/agents/` through `browserAgentsHost` |

## Deferred items

- Native `<dialog>` was verified in Chromium during development. Verify WebKitGTK in the packaged Linux build. The public props stay the same if the internals need a portal fallback.
- The remaining intentional hex values are ratcheted in `scripts/ui-baseline.json`: file-type colors live in `src/styles/app/file-icons.css`, and backdrop, shadow, and drop-target values live in `src/styles/app/feedback.css`, `src/styles/app/menus.css`, and `src/styles/app/toolbar.css`.
- `GithubPanel.controls.css` still holds GitHub-specific control layout. The primitive CSS is authoritative for new code.

## CSS file ownership

- `src/styles/styles.css` is an ordered manifest for `src/styles/app/` partials (base, explorer, editor, feedback, file icons, welcome, explorer edit, menus, editor layout, toolbar, terminal, drop, shell).
- `src/styles/app-themes.css` is an ordered manifest for `src/styles/app-themes/modern.css` and `sonoma.css`, with the global focus suppression last.
- Feature CSS lives beside its component. `src/components/settings/common/settings.css` stays the shared settings row contract loaded by `src/lib/plugin/controls.tsx`; `AgentsSettings.css` and `RemoteSettings.css` load after it beside their panels.
- `src/components/agents/AgentsWorkspace/AgentsWorkspace.css` is an ordered manifest for workspace, sidebar, conversation, composer, terminal, and dialog partials.
- `src/components/common/RenderedMarkdown.css` holds shared plugin-docs and marketplace-readme markdown rules; view-specific markdown rules stay in `PluginPanel.docs.css` and `MarketplaceDetail.css`.
- Shared motion recipes live in `src/styles/motion.css`; the one global reduced-motion baseline lives in `src/styles/tokens.css`.

## Checklist

- Read this file and search `src/ui` first.
- Use an existing primitive or extend it. Do not fork a style.
- Use `--app-*` and scale tokens. Do not hardcode a color, font size, radius, z-index, or spacing value.
- Keep plugin-facing classes.
- Cover hover, active, focus-visible, disabled, loading, invalid, selected, empty, and error where relevant.
- Compare `npm run screenshots` output with `docs/design/screens/` in `classic`, `modern`, and `light`, wide and narrow.
- Run `npm run verify`.
- Update this catalog when a primitive, prop, variant, or state changes.
