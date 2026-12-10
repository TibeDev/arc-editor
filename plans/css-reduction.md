---
status: approved
updated: 2026-12-10
---

# CSS Reduction

## Goal

Remove as much CSS as possible from Arc's stylesheets without changing the rendered result. Same look, layout, style, and design; no behavior change. Target the four categories of waste below, verified on 2026-12-10 against the 9884-line CSS total, and report lines saved.

## Scope and non-goals

In scope: self-referential `var()` fallbacks, dead rules, redundant shorthand, unused tokens, adjacent/exact duplicate declarations, and cascade-safe selector merges across every `*.css` in `src/`.

Non-goals: redesigning, changing tokens, changing class names plugins rely on, touching build output (`dist/`, `src-tauri/remote-dist/`, `target/`, `gen/`), or deleting anything used via a dynamic class name without proving it.

## Findings

Baseline: 9884 CSS lines across `src/`. All files have an importer. Full file inventory is in the worklog below.

1. **Self-referential var fallbacks** `var(--x, var(--x))` → `var(--x)`: 198 occurrences (197 in `src/components/agents/AgentsWorkspace.css`, 1 in `src/styles/pluginExtensions.css`). Semantically identical always. Mostly `--app-muted` (43), `--app-border` (36), `--app-text` (30), `--app-accent` (16), `--app-raised` (14), `--app-error` (13), `--app-surface` (11), `--app-secondary` (11). Does not reduce line count but removes noise and byte weight.

2. **Dead rules** with zero references in `src/`, `docs/`, `e2e/`, or `PLUGIN_API.md` and not built dynamically. Delete these (~121 lines):
   - `BuildWizard.css`: `.bw-dot` (L47-49), `.bw-icon` (L50-62), `.bw-icon:hover` (L63-66)
   - `PluginPanel.css`: `.plugin-empty` (L221-225)
   - `ProviderUsage.css`: `.usage-stale` (L179-183)
   - `AgentsWorkspace.css`: `.agents-show-sidebar` (L179-193), `.agents-show-sidebar:hover` (L195-198), `.agents-icon-button` (L223-233), `.agents-icon-button:hover` (L235-238), `.agents-icon-button:disabled` (L240-243), `.agents-provider-select` (L257-260), `.agents-add-project-menu button` (L384-386), `.agents-chat-topbar-worktree` (L414-417), `.agents-archived-header` (L562-564), `.agents-modal-overlay` (L582-590), `.agents-modal` (L592-603), `.agents-modal header` (L605-609), `.agents-modal header h2` (L611-616), `.agents-question-prompt` (L1101-1104), `.agents-question-prompt p` (L1106-1108)

   Do NOT delete these look-alikes that are actually live: `horizontal-after/before`, `vertical-after/before` (built in `AgentsWorkspace.tsx` via `agents-pane-drop ${direction}-${after?'after':'before'}`); `.app-theme-arc-modern` (built via `app-theme-${activeAppTheme.id}`); `.monaco-hover`, `.monaco-list-row`, `.suggest-widget`, `.find-widget` (Monaco-injected DOM); all `.arc-plugin-*`/`.arc-semantic-*` (plugin public API); `.untracked` (built from Rust `describe_change` -> "Untracked"); and all `*--*` modifier classes (`plugin-view-*`, `issues-view-*`, `usage-bar-fill--*`, `ui-*--*`, `action-button--*`, `icon-button--*`, `agents-status-*`, `agents-tool-*`, `remote-tok-*`).

3. **Redundant shorthand**: 26 declarations of `padding`/`margin` with two identical values (`Npx Npx`) -> single value. No reducible 3/4-value shorthands. No 4-longhand border groups.

4. **Unused tokens**: `--glass-settings-panel-filter` and `--z-settings` in `tokens.css` are declared and never referenced; delete both. Legacy aliases (`--bg`, `--panel`, `--line`, `--muted`, `--text`, `--subtle`, `--selected`, `--hover`, `--secondary-text`) are all referenced and may be theme-overridden independently; keep.

5. **Duplicate identical declaration bodies** (same file): ~372 lines if every group merged, but merging far-apart rules can change cascade. Safe subset: adjacent identical-body pairs (~30 lines) and exact same-selector repeats whose every declaration is identical. Biggest groups: `AgentsWorkspace.css` (`background: transparent` x7, `flex: 1` x5, selected-background x6), `styles.css` (`cursor: grabbing` x4, muted color x4), `app-themes.css` (`border-color: transparent` x5).

6. **Same selector declared multiple times** with overlapping properties (`agents-sidebar` 5x, `agents-transcript` 4x, `agents-composer` 4x, `settings-nav` 3x, etc.). Many repeats live inside `@container`/`@media` and are legitimate overrides. Merge only when the later block is fully subsumable (identical or pure superset) and cascade order is provably preserved.

7. **Duplicate `@container` blocks** in `AgentsWorkspace.css`: two `@container agents (max-width:760px)`, three at `520px`. Merge only if no conflicting interleaved rule.

8. Only one in-rule duplicate property (`.remote-bottom-nav` background in `RemoteApp.css`); remove the first. 0 empty rules; all 13 keyframes used.

`--space-md` equals `--space-sm` (8px) but `.app-theme-arc-modern` overrides `--space-md` to 12px in `app-themes.css`; never blanket-replace it with `--space-sm`.

## Decisions

- Use the visual regression suite as the hard acceptance gate. `npm run test:visual` renders 8 surfaces x 3 themes x 2 widths against committed baselines in `docs/design/screens/` with `maxDiffPixelRatio 0.01`; any pixel diff means the CSS change altered rendering and must be reverted.
- Order the work by risk: byte/line-shrinking, provably safe edits first (self-ref vars, dead rules, shorthand, unused tokens), then cascade-sensitive merges gated by `test:visual`.
- Keep every plugin-facing and dynamically-built class listed above untouched.
- When a merge's cascade safety is uncertain, do not merge. A smaller guaranteed-safe reduction beats a larger risky one.

## Phases

### Phase 1 - Zero-risk shrink (Tier 1)

1. Rewrite all 198 `var(--x, var(--x))` to `var(--x)`.
2. Delete the dead rules listed in Findings 2.
3. Collapse the 26 equal two-value `padding`/`margin` shorthands.
4. Delete the two unused tokens.

Done when: `npm run verify:fast` passes and `npm run test:visual` shows zero diffs.

### Phase 2 - Safe merges (Tier 2)

5. Merge adjacent identical-body rule pairs and exact same-selector identical repeats (Findings 5).
6. Remove the duplicate `.remote-bottom-nav` background declaration.
7. Merge duplicate `@container` blocks and subsumable same-selector override blocks only where cascade order is provably unchanged (Findings 6, 7).

Done when: `npm run verify` passes and `npm run test:visual` shows zero diffs.

### Phase 3 - Report

8. Record lines removed against the 9884 baseline, byte savings from Phase 1 self-ref removal, and list any opportunities deliberately skipped as too risky.

## Verification

- `npm run test:visual` after each phase - the primary gate; zero pixel diffs required.
- `npm run verify:fast` after Phase 1; `npm run verify` after Phase 2.
- `node scripts/check-ui.mjs` must not increase any ratchet metric (deletion only lowers).
- If any single change causes a diff or failure, revert that change alone and continue.

## Outcome

Filled in when the work lands.
