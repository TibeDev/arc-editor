# 0003 `App.tsx` stays a monolith

Status: accepted

## Context

`App.tsx` holds the shell, file tree, tabs, splits, editor panes, command palette, menus, watcher, keybindings, and plugin host. Most of these share many pieces of state and refs. Splitting it would move prop plumbing around without making behavior simpler.

## Decision

Keep `App.tsx` as one file. Navigate it with the `// #region` markers (`grep -n "#region" src/App.tsx`). New self-contained panels go into `src/components/` and are wired from `App.tsx`.

## Consequences

- Do not split `App.tsx` or extract its state into a library unless the owner asks.
- Keep regions accurate when adding a large block.
