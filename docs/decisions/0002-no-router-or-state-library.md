# 0002 No router, no state library

Status: accepted

## Context

Arc is one window with tabs and panels, not a page-based site. State is either local to a component, held in `App.tsx`, or owned by Rust (Agents).

## Decision

No client router and no global state library (Redux, Zustand, MobX, Jotai). Panels open as editor tabs keyed by `internal:*` ids. The Agents store is a small hand-written store with `useSyncExternalStore` (`src/lib/agents/useAgentsStore.ts`).

## Consequences

- Do not add a router or state dependency to solve a local problem.
- Shared state goes up into `App.tsx` or down into Rust.
