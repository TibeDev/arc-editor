---
status: done
updated: 2026-12-22
---

> Archived 2026-12-22. The code is the source of truth; this plan is history.

# Editor layout and plugin runtime fixes

## Goal

Fix nested split ratio propagation and make debug adapters registered by plugins startable synchronously (and when an async factory resolves) without waiting for a layout effect.

## Scope and non-goals

In scope: `src/lib/splitLayout.ts`, `src/lib/splitLayout.test.ts`, and `src/lib/pluginRuntime.ts` debug adapter registration and start path. `src/app/hooks/useEditorLayout.ts` already passes `ratio`; verify only if needed.

Non-goals: frontend debug launch/UI fixes (`plans/frontend-debug-fixes.md`); Rust backend fixes; new plugin APIs; changing the split UI.

## Findings

Verified in code on 2026-12-22:

- `src/lib/splitLayout.ts:76-90`: recursive `insertSplit` calls omit `ratio`, so any nested split falls back to the default `0.5`. `useEditorLayout.ts:81` passes `0.68` for the run-terminal split, but a split target inside an existing split renders at `0.5`.
- `src/lib/pluginRuntime.ts:1137-1145, 2821`: `api.debug.start` reads `debugAdaptersRef`, which is updated only in a layout effect. Calling `start()` immediately after `registerAdapter()` (or after an async factory is registered but before resolution) throws `No debug adapter registered for type ...`.

## Decisions

- Pass `ratio` through both recursive `insertSplit` calls and add a regression test for nested insertion preserving the requested ratio.
- Keep the contribution state used by the UI unchanged, and add a synchronous debug adapter registry whose entries are set in `registerAdapter` and removed by its dispose function. For synchronous factories, set the descriptor immediately. For async factories, store a promise; `start()` awaits a pending entry before using it. Dispose removes the entry so later starts fail and in-flight resolution does not re-add it. `start()` resolves adapter type from this registry instead of `debugAdaptersRef`.

## Phases

1. Nested split ratio.
   - Thread `ratio` through `insertSplit` recursion in `src/lib/splitLayout.ts`.
   - Add nested split test in `src/lib/splitLayout.test.ts` asserting the requested ratio on the new split and preserved ancestor ratios.
   - Done when the nested test fails before the fix and passes after.
2. Plugin debug adapter registry.
   - Add the synchronous registry with pending-promise support and dispose cleanup in `src/lib/pluginRuntime.ts`.
   - Route `debug.start` lookup through the registry and await pending entries.
   - Add a runtime test covering start immediately after synchronous registration, start awaiting an async factory, and start failing after dispose if the existing plugin runtime test harness supports it.
   - Done when immediate and async registration starts no longer throw.

## Verification

- `npm run verify:fast` while iterating; `npm run verify` before marking done.
- `vitest` tests for `splitLayout` and debug adapter registration/start.
- Manual check when approved: split a nested editor group to run a debug config and confirm the run-terminal split opens at the configured ratio.

## Outcome

Landed on `feature/editor-layout-plugin-fixes` as commit `ae9251e`. `insertSplit` threads `ratio` through both recursive calls, preserving nested split ratios; the nested regression test failed before the fix and passes after. `pluginRuntime.ts` now uses a synchronous debug adapter registry with pending-promise, dispose, and in-flight resolution protection, and `debug.start` resolves adapters from it instead of `debugAdaptersRef`.

Added split layout regression coverage and plugin runtime tests for immediate synchronous start, awaiting async factories, and failure after dispose including in-flight resolution. `npm run verify` passed. Manual visual UI check was not run.
