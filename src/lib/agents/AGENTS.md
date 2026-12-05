# Agents client state (`src/lib/agents/`)

The frontend side of Agents: typed IPC wrappers (`api.ts`), the store (`store.ts`, `useAgentsStore.ts`), types (`types.ts`), sanitization, paths, and trust. Shared by the desktop app and the remote SPA, so nothing here imports `@tauri-apps/*`; calls go through `src/lib/transport.ts`.

- Agents state lives in Rust. The store mirrors it from commands and `agent://` events. Do not keep projects, threads, or messages in settings or `localStorage`.
- `types.ts` mirrors the Rust serde shapes. Change both sides together, and keep `src/dev/fixtures/` typed against these types so `tsc` catches drift. Thread details carry `subagents: AgentSubagentSummary[]`.
- The store has one `upsertById` reducer for list upserts. `upsertItem` folds item, thread and subagents into one `setState`. `ensureLoaded` loads thread data in parallel and ignores a late result for a different active chat.
- Use `errorMessage` from `src/lib/errors.ts` for caught unknown values instead of local `instanceof Error` copies.
- `trust.ts` owns the trust confirmation. Call `ensureProjectTrusted` after adding or cloning a project, before creating a chat, and before sending. Never auto-trust.
- `createThreadFor(projectId)` is the project-scoped store call. `createThread` only wraps the active project.
- The store closes an agent terminal before deleting its chat or project.
- Unit tests: `store.test.ts`, `paths.test.ts`. Run `npm test`.

## Arc Mobile parity

arc-mobile keeps a copy of this folder in `app/src/lib/agents/`. New store behavior, API wrappers, event handling, or type changes usually need the same change there. Ask the user before ending the turn. Load `.claude/skills/arc-mobile-parity/SKILL.md`.
