# Agents client state (`src/lib/agents/`)

The frontend side of Agents: typed IPC wrappers (`api.ts`), the store (`store.ts`, `useAgentsStore.ts`), types (`types.ts`), sanitization, paths, and trust. Shared by the desktop app and the remote SPA, so nothing here imports `@tauri-apps/*`; calls go through `src/lib/transport.ts`.

- Agents state lives in Rust. The store mirrors it from commands and `agent://` events. Do not keep projects, threads, or messages in settings or `localStorage`.
- `types.ts` mirrors the Rust serde shapes. Change both sides together, and keep `src/dev/fixtures/` typed against these types so `tsc` catches drift. Thread details carry `subagents: AgentSubagentSummary[]`. `AgentItem.kind` includes `visual`.
- The store has one `upsertById` reducer for list upserts. `upsertItem` folds item, thread and subagents into one `setState`. `ensureLoaded` loads thread data in parallel and ignores a late result for a different active chat.
- Folders live in `folders` state next to threads. `selectProject` only sets the active project and clears the open chat; `openThreadForProject` opens a chat explicitly. Folder and order actions reconcile from `agent://sidebar-changed`. Local UI preferences live in `localStorage`: the last touched folder per project (`arc.agentLastFolder` in `folders.ts`), the last active chat (`arc.agentLastThread`), the last set permission mode (`arc.agentLastPermissionMode`), and the last set model (`arc.agentLastModel`) in `preferences.ts`. Restored chats open on startup; a missing restored chat clears to a fresh chat/start screen without a deleted-elsewhere error. New and reused empty chats receive the saved mode and model. New chats fall back to the project root when the folder is missing.
- Use `errorMessage` from `src/lib/errors.ts` for caught unknown values instead of local `instanceof Error` copies.
- Live events change `detail` only for their own chat: items by `threadId`, approvals and questions by `threadId`, runs by `threadId`. Events for other chats update only that chat's summary. Thread summaries carry `pendingApprovals` and `pendingQuestions`; approval and question events always maintain those arrays and patch loaded details only when present.
- `detail` and `activeThreadId` must name the same chat. `openThread` drops a response for a chat that is no longer active. When the open chat disappears (`agent://thread-deleted` or a refresh), the store clears `detail`, opens the project's latest chat, and shows "This chat was deleted on another device" unless this device deleted it.
- Split panes: `paneDetails` holds live details of chats shown in other panes. `patchDetails` applies every live event to `detail` and the matching pane detail. `syncPanes(threadIds)` loads and drops pane details; `focusPane` swaps a pane detail into `detail` at once, then refreshes with `openThread`. Pane loading never starts a provider.
- `trust.ts` owns the trust confirmation. Call `ensureProjectTrusted` after adding or cloning a project, before creating a chat, and before sending. Never auto-trust.
- `createThreadFor(projectId)` is the project-scoped store call. `createThread` only wraps the active project.
- The store closes an agent terminal before deleting its chat or project.
- Dictation is not part of the store. Each surface passes a `SpeechToTextAdapter` (`src/lib/stt.ts`) through `AgentsHost.speechToText`: desktop records locally with `stt_start`, and the remote SPA (`src/remote/speech.ts`) sends audio to the host with `stt_transcribe` or the `stt_stream_*` RPCs. The adapter exists only when `remote_bootstrap.speechToText.enabled` is true, so the composer hides the mic otherwise.
- Unit tests: `store.test.ts`, `paths.test.ts`. Run `npm test`.

## Arc Mobile parity

arc-mobile keeps a copy of this folder in `app/src/lib/agents/`. New store behavior, API wrappers, event handling, or type changes usually need the same change there. Ask the user before ending the turn. Load `.claude/skills/arc-mobile-parity/SKILL.md`.

- Arc peer sharing adds `computers` and optional `sourceId`. Peer ids are qualified `peer:<environmentId>:<localId>`; local ids stay bare. Providers, status, models, and catalogs are scoped per owning computer; hidden/offline sources are removed from the store and open pane details on `agent://computers-changed`. Peer actions route by qualified ids through Rust.
