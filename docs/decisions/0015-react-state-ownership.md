# 0015 React state ownership

Status: accepted

Supersedes: 0003

## Context

`App.tsx` held workspace, editor, terminal, theme, and panel state in one file. Props carried those values and callbacks through flat bags, and refs mirrored state for async handlers. ADR 0002 still forbids adding a client router or a third-party state library. The owner asked to fix the audit findings while keeping behavior unchanged.

## Decision

State moves into small app-local stores built on `useSyncExternalStore`, instantiated once per mounted app by providers in `src/app/state/`. Components subscribe through selector hooks with equality checks. Actions are plain methods on each store instance and read current state through `getState()`. Cross-store workflows live in `src/app/state/orchestrator.ts`. `App.tsx` stays the composition root and shell, but does not own domain state. No router and no state library are added.

## Consequences

- Domain state lives in `src/app/state/` owners: editor, workspace, file automations, preferences, terminals, plugins, and shell.
- Components read the store slices they need instead of receiving prop bags and `ReactNode` panels from `App.tsx`.
- Each store is created per app instance, so tests create fresh stores instead of sharing a module singleton.
- ADR 0003 is superseded. ADR 0002 stays accepted and applies to these stores.
