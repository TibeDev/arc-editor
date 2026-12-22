---
status: done
updated: 2026-12-22
---

> Archived 2026-12-22. The code is the source of truth; this plan is history.

# Frontend debug fixes

## Goal

Fix six debug UI and launch configuration bugs found in review: Windows and out-of-workspace path handling, unquoted package manager commands, breakpoint load races, per-render breakpoint decoration churn, and the variables tree loading forever for empty references.

## Scope and non-goals

In scope: `src/lib/debug/launchConfig.ts`, `src/lib/debug/launchConfig.test.ts`, `src/app/hooks/useDebugController.ts`, `src/App.tsx`, `src/app/EditorPane.tsx` if needed, and `src/components/RunDebugPanel.tsx`.

Non-goals: editor layout and plugin runtime fixes (see `plans/editor-layout-plugin-fixes.md`); Rust backend fixes (see the two Rust plans); new launch configuration types; DAP protocol changes.

## Findings

Verified in code on 2026-12-22:

- `src/lib/debug/launchConfig.ts:63-68`: `absoluteFilePath` tests the raw `relativePath` against `/^(?:[A-Za-z]:)?\//`, so `C:\proj\app.js` fails the absolute check and is appended to the workspace.
- `src/lib/debug/launchConfig.ts:70-77`: `relativeFilePath` strips leading `/` from paths outside the workspace. `openBreakpoint` (`useDebugController.ts:672-680`) relies on the leading `/` or drive prefix to reject out-of-workspace sources, and `runCommandForConfiguration` runs `node <relative>` instead of the absolute program.
- `src/lib/debug/launchConfig.ts:238-242`: `packageManager` is interpolated raw into the terminal command; spaces or shell metacharacters break or inject.
- `src/app/hooks/useDebugController.ts:166-209`: when `.arc` breakpoint load resolves after the user toggled a breakpoint, the merge replaces whole sources (`{ ...loaded, ...breakpointsRef.current }`), losing persisted lines from the same file; toggles also schedule a save of the partial pre-load map.
- `src/app/hooks/useDebugController.ts:765-773` and `src/App.tsx:2115`: `breakpointLinesFor` is created per render and returns a new array each call, so `EditorPane`'s decoration effect (`src/app/EditorPane.tsx:545-575`) clears and reapplies every breakpoint decoration on every `App` render.
- `src/components/RunDebugPanel.tsx:22-38`: `VariableTree` treats both missing and loaded-empty references as `Loading…`, so empty scopes or variables never leave the loading state.

## Decisions

- Normalize slashes before absolute-path detection in both helpers. Return the normalized absolute path for absolute inputs, including paths outside the workspace.
- `relativeFilePath` returns a normalized absolute path unchanged when it is not inside the workspace; this preserves the `openBreakpoint` guard and makes `runCommandForConfiguration` use the absolute program path.
- Quote the package manager with the existing `quoteShellArg` from `src/lib/debug/run.ts`, matching how scripts and programs are quoted.
- Track pending breakpoint toggles per workspace while the initial load is unresolved as an ordered list of `{ source, line }` toggles. Replay pending toggles onto the deserialized map when load resolves, then emit one save with the merged map. Clear pending toggles on workspace change/cancel.
- Memoize a `source -> lines` map from `breakpoints` and return a stable array (shared empty constant for missing paths) through a stable callback. Keep the `EditorPane` effect keyed on the array reference.
- In `VariableTree`, check for key presence: missing key shows `Loading…`, loaded empty list shows an empty-state hint such as `No variables.` using the existing `run-debug-hint` style and plain copy.

## Phases

1. Path and command helpers.
   - Fix `absoluteFilePath` and `relativeFilePath` in `src/lib/debug/launchConfig.ts`.
   - Quote `packageManager` in `runCommandForConfiguration`.
   - Extend `src/lib/debug/launchConfig.test.ts` with Windows backslash absolute paths, out-of-workspace absolute programs, and a package manager containing spaces/shell characters.
   - Done when all new helper tests pass and `openBreakpoint` still rejects outside sources.
2. Breakpoint load race and decoration stability.
   - Queue toggles before load resolves and replay on resolve; avoid saving the partial pre-load map.
   - Memoize breakpoint lines per source and expose a stable `breakpointLinesFor`.
   - Add a hook test if existing hook tests support it, otherwise unit-test the replay/merge helper extracted from the hook.
   - Done when toggling before load preserves both persisted and new lines, and unchanged breakpoints keep a stable array reference.
3. Variables empty state.
   - Distinguish missing from loaded-empty references in `RunDebugPanel`.
   - Done when an empty loaded reference shows the empty hint instead of `Loading…`.

## Verification

- `npm run verify:fast` while iterating; `npm run verify` before marking done.
- Unit tests in `launchConfig.test.ts` and any new breakpoint merge helper test.
- Manual UI check when approved: open Run & Debug with a paused session whose scope has no variables; confirm empty hint replaces `Loading…`; toggle a breakpoint while breakpoint load is pending and confirm saved lines survive reload.

## Outcome

Landed on `feature/frontend-debug-fixes` as commit `107e2d2`. Path helpers normalize slashes and preserve out-of-workspace absolute paths; package manager commands use `quoteShellArg`. Breakpoint toggles made before load resolves are queued per window and replayed onto the loaded map with one save, and breakpoint line arrays are memoized and stable. `RunDebugPanel` shows `Loading…` only for missing references and `No variables.` for loaded empty lists.

Added `launchConfig.test.ts` coverage for Windows absolute/relative paths, out-of-workspace programs, package-manager quoting, and default npm, plus `useDebugController.test.ts` for replay behavior. `App.tsx` and `EditorPane.tsx` needed no changes. `npm run verify` passed. Manual visual UI check was not run.
