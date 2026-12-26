# 0017 Tailwind utilities

Status: accepted, amends 0016

## Context

Arc's component and feature CSS duplicated token values, intent, and state patterns across 68 stylesheets. Agents writing new UI copied nearby CSS instead of composing primitives, so new panels drifted from Arc's spacing, type, color, and state language. Runtime themes override `--app-*` variables with `themeCss()`, so styling must read those variables at runtime rather than baking values at build time. Plugin-facing class names and e2e/JS selectors are public contracts and must stay on elements.

## Decision

Arc uses Tailwind CSS v4 through `@tailwindcss/vite` in both desktop and remote Vite configs.

- `src/styles/tailwind.css` declares `@layer theme, base, components, utilities;` and imports `@import "tailwindcss/theme.css" layer(theme);` and `@import "tailwindcss/utilities.css" layer(utilities);` only. Preflight is off; Arc's reset in `src/styles/app/base.css` stays.
- `@theme inline` maps existing tokens to Tailwind namespaces: `--color-app-*` to color utilities, `--spacing-*` to named spacing, `--text-*`/`--leading-*` to type, `--radius-*`, `--shadow-*`, `--font-*`, `--ease-*`/`--duration-*` to motion, and explicit `--z-index-*` entries to `z-*`. Because the mapping is inline, utilities read `var(--app-surface)` and follow runtime themes and custom themes. No `dark:` or theme variants exist.
- Tailwind utilities live in `@layer utilities`. Legacy unlayered CSS still wins until its owner is migrated; never layer legacy CSS to fight utilities. Migrate an owner completely and delete its CSS rules and file in the same change.
- Primitives in `src/ui` own their appearance through Tailwind recipes and variant maps. Callers compose primitives and pass layout utilities on the parent; `className` on a primitive is for placement or sizing only. Add a primitive variant instead of restyling it from a feature.
- Class strings are static and complete (plain arrays/joins or static maps). No dynamic Tailwind fragments, no `clsx`/`tailwind-merge` dependency unless a real conflict proves it necessary.
- State styling uses built-in variants on real attributes (`hover:`, `focus-visible:`, `enabled:`, `disabled:`, `aria-*:`, `data-*:`, `group-data-*`). Add `@custom-variant` only for a repeated app state with no usable built-in variant.
- Named `@utility` recipes are reserved for repeated multi-property looks utilities cannot express cleanly or that must stay shared with plugin CSS (for example `ui-glass`). They are not a place to hide arbitrary values or replace primitive variants.
- Semantic, e2e, and plugin-facing class names (`.action-button`, `.icon-button`, `.arc-plugin-*`, `.arc-dialog*`, `.arc-select*`, `.ui-menu*`, settings row classes, `.app-shell`, etc.) stay on elements beside utility classes so existing CSS overrides, plugin contracts, and selectors keep working.
- Motion keyframes and shared recipes (`ui-motion-*`, spinner, skeleton, progress, reduced motion) stay in `src/styles/motion.css`; components compose recipes with utilities.
- The small plain CSS layer that stays: `tokens.css`, `fonts.css`, `app-themes.css` and `app-themes/*`, `motion.css`, `pluginExtensions.css`, `layout-overrides.css`, base reset and file icon colors, scrollbar/selection rules, and Monaco/terminal chrome that cannot use utilities.
- `scripts/check-ui.mjs` scans TS/TSX class strings and fails on raw hex, raw px, arbitrary value literals, stock Tailwind palette classes, stock numeric spacing utilities where named tokens exist, and dynamic class fragments. It keeps the existing CSS ratchets and baseline, and fails on any unapproved CSS file or raw component selector in `src/styles/tailwind.css`. A small explicit exception list with reasons may allow justified arbitrary layout values.
- `DESIGN_SYSTEM.md`, `.claude/skills/arc-ui/SKILL.md`, and `AGENTS.md` define the agent consistency workflow: read the contract and nearest migrated surface, compose primitives, put layout on the parent, use token utilities and real state variants, add no component CSS file, and compare screenshots for every UI change.

## Consequences

- Runtime themes and custom themes keep working because utilities reference the same CSS variables.
- Agents have one styling vocabulary and cannot drift to off-token colors, sizes, palette classes, or dynamic class names without failing `check:ui`.
- Existing plugin CSS overrides and selectors keep working through stable semantic classes; plugin classes that must work on raw plugin markup stay in the small shared CSS contract layer.
- Old unlayered CSS still beats layered utilities during migration, so each owner must be migrated and deleted as one commit and verified with screenshots.
- New shared looks belong in primitive variants or a named `@utility` recipe, not in a new feature CSS file.
