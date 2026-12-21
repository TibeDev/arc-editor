---
status: draft
updated: 2026-12-21
---

# Agents cross-device sync and prompt delivery

## Goal

Every paired desktop, remote browser, and Arc Mobile client shows the same Agents state after actions in any client, app backgrounding, socket reconnect, or missed events.

- Approvals and questions appear on all devices, including mobile, and resolve everywhere.
- Creating, updating, deleting, and archiving chats syncs live and after reconnect, including deleting the chat a device currently has open.
- A provider permission or question request produces one pending card on desktop, not two.

## Scope and non-goals

In scope:

- Shared Agents store subscription lifecycle, full resync, and reconnect handling in `src/lib/agents/store.ts` and the Arc Mobile copy.
- Mobile transport lifetime across foreground/background and network changes.
- Remote SPA and mobile resync handling for reconnect, lag recovery, focus, and foreground.
- Automatic refresh of the open thread and its pending approvals/questions.
- Rust ledger idempotency for repeated approval and question requests.
- Thread summary status updates so pending prompts surface on chats that are not open.
- Tests and parity updates for the shared files copied into Arc Mobile.

Non-goals:

- Terminal provider chat bridging (`plans/remote-terminal-agent-bridge.md`).
- Compact activity transcript (`plans/mobile-compact-activity-transcript.md`).
- Laptop/mobile pairing route discovery (`plans/remote-pairing-connectivity.md`).
- Cloud relay, push transport changes, or offline mutation queues. Reconnect refreshes authoritative desktop state instead.
- Redesigning the approval or question cards.

## Findings

Verified 2026-12-21 against `vdb-ide` and the sibling `arc-mobile` checkout.

### Mobile transport and listeners

- `arc-mobile/app/src/App.tsx` keys `RemoteApp` as `${environmentId}:${route.url}:${refreshId}` and increments `refreshId` on app foreground and network restored. `RemoteApp` creates a new WebSocket transport in a ref and calls `setTransport`, then closes the old transport on unmount.
- `arc-mobile/app/src/lib/agents/store.ts` keeps one module store. `startListeners()` starts once and ignores its unsubscribe function. Handlers stay attached to the old closed transport, so the new transport delivers no `agent://` events.
- `reset()` clears `listenersStarted` and state but does not unsubscribe old listeners.
- The mobile store `resync()` refreshes status, projects, and threads, but does not reopen the active thread. It also does not reconcile all state after transport replacement.

### Remote SPA resync

- `src/remote/transport.ts` maps `remote://resync` to `remote://reconnected`. The remote server emits `remote://resync` when its broadcast channel lags.
- `src/remote/RemoteApp.tsx` refreshes projects and threads and calls `openThread(active)` on reconnect. It does not call `agent_reconcile`. Desktop `resync()` does call reconcile but does not refresh projects.
- Store event handlers only patch `detail` or open pane details. Approvals and questions for an unopened thread are dropped.
- `removeThread` clears an open deleted thread and opens a fallback with a notice, but missed deletion events rely on a full thread/detail refresh that current reconnects do not always perform.

### Pending prompt summaries

- `request_approval` and `request_question` in `src-tauri/src/agent/manager/ledger.rs` update thread `uiStatus` to NeedsInput, but conditionally emit `THREAD_UPDATED`. Clients that only hold thread summaries can miss the badge change.
- Resolving pending input updates status, but summary state on devices without the detail loaded depends on the same event path.
- Mobile and remote pending badges only count the currently open detail.

### Duplicate pending prompts

- `request_approval` and `request_question` always create a new local id with `new_id(...)`, append a record, and emit `APPROVAL_REQUESTED` or `QUESTION_REQUESTED`.
- No pending lookup matches an existing request by thread plus provider request id. Provider event replay, OpenCode SSE reconnect, and repeated provider requests can therefore create two cards for one request.
- Provider raw reply maps (`codex_requests`, `codex_questions`, `acp_requests`, `acp_questions`) key by local approval/question id. A duplicate request must map its raw id to the existing local prompt or resolution will fail.
- `agent_thread_delete` and project removal emit `THREAD_DELETED`, and `agent_reconcile` only re-emits thread summaries. Missed detail changes are repaired only by reopening the thread or deleting it.

## Decisions

### One authoritative refresh path

Add `store.resync()` as the single recovery path in desktop, remote SPA, and mobile. It must:

1. Trigger provider detection without blocking.
2. Call `agentsApi.reconcile()`.
3. Reload providers/status when needed, projects, threads, and the active provider catalog.
4. Reopen the active thread, or the latest existing thread if it was deleted.
5. Remove open detail/pane state for threads missing from the refreshed list.

Use a monotonically increasing sync generation so stale async responses from before a newer resync or transport swap are ignored. Coalesce overlapping calls instead of starting parallel resyncs.

Run `resync()` on WebSocket open after reconnect, `remote://reconnected`, mobile foreground/network restoration, and window focus where already used. The `remote://resync` lag event must always reach this full path.

### Store owns its subscriptions

Make the store own `stopListeners()` and keep the unsubscribe returned by `subscribeAgents()`. Reattach listeners when the active transport changes, and call `stopListeners()` from `reset()` before clearing state. This protects environment switches and any transport replacement. Mobile should still avoid replacing the transport on every foreground if reconnecting in place is enough; store reattachment is the safety net, not a reason to leak transports.

### Authoritative summary plus open detail

- Always emit `THREAD_UPDATED` when a pending input changes a thread's `uiStatus` or pending count, including requests from background subagents.
- Include pending counts in thread summaries from Rust (`pendingApprovals`, `pendingQuestions`, or an equivalent explicit summary field) so sidebar and mobile tab badges work for closed threads without loading details.
- On thread open, the Rust detail remains authoritative for pending cards. Store events update detail only when it is loaded, while summary counts update from events regardless.
- `upsertApproval` and `upsertQuestion` remain idempotent by id. Resolution and rejection remove the card everywhere and update summary counts without waiting for a full resync.

### Idempotent request creation

Change `request_approval` and `request_question` to return the existing pending prompt when one already exists for the same thread and provider request identity. Do not append a ledger record or emit a second requested event. Provider handlers must register their raw id against the returned local prompt id.

Use the provider request id plus provider thread/session and subagent scope where available. Reuse the same key family as `resolve_approval_by_request` and `resolve_question_by_request`. Resolving or rejecting clears the matching pending key. A new request after resolution creates a new pending prompt.

Also ignore a second response action in the UI/store while a prompt action is in flight, and make Rust response commands tolerant of an already resolved prompt where provider retries can happen.

## Phases

1. Store listener lifecycle and resync
   - Add owned subscriptions and `stopListeners` to the shared store and mirror to Arc Mobile.
   - Make `resync()` reconcile, refresh projects/providers/threads/catalog, and reopen or replace the active detail using a sync generation.
   - Done when switching transport, calling reset, or reconnecting leaves listeners attached exactly once and refreshes open detail, deletions, and projects.

2. Client reconnect and lifecycle wiring
   - Update remote SPA and mobile `RemoteApp` reconnect/focus/foreground paths to call the shared resync path.
   - Stop mobile foreground handling from leaving listeners bound to a closed transport; keep one live transport per active environment.
   - Handle deleted active threads and missing-thread errors by clearing detail and selecting a remaining thread.
   - Done when backgrounding mobile, reconnecting either client, or deleting the active chat on another device converges both apps without manual reload.

3. Thread summary pending state
   - Add pending counts to Rust summaries and always emit status updates when pending input arrives or clears.
   - Update desktop, remote, and mobile badges/sidebar to use summary counts plus open detail.
   - Ensure closed-thread approval and question events can raise notifications without loading transcript detail.
   - Done when a prompt in a closed chat shows its badge on every connected device and clears on resolution.

4. Duplicate prompt prevention
   - Make ledger request creation idempotent by thread and provider request identity for OpenCode v1/v2, Codex, and ACP.
   - Reuse the existing local prompt id in provider raw reply maps and remove duplicate pending records on resolution.
   - Add command/store guards against repeated response clicks.
   - Done when replaying or double-delivering the same provider request produces one card, one ledger entry, and one resolution on desktop, remote, and mobile.

5. Parity, tests, and verification
   - Mirror shared Agents files into Arc Mobile without overwriting mobile-only host, navigation, and speech adaptations.
   - Add store tests for transport swap, unsubscribe on reset, full resync, deleted active thread, pending summary updates, and duplicate prompt events.
   - Add Rust tests for duplicate approval/question requests, raw reply mapping, resolution, and status events.
   - Done when tests pass and two-client scenarios cover mobile background/resume, remote reconnect, deleting an open chat remotely, and remote approval/question responses.

## Verification

- `npm run verify` in `vdb-ide` (includes frontend tests, lint, UI check, docs check, builds, and Rust tests).
- Mobile: `npm run build` in `/home/tibevdb/Documents/Apps/arc-mobile` plus Android/device check for background and resume.
- Manual: pair desktop with remote browser and mobile; create, delete, and archive chats from each; trigger and answer approvals and questions from each; kill/restore network and background mobile; confirm pending badges and open transcript agree after every step.
- Manual desktop duplicate check: repeat a permission request that previously showed two cards; confirm one card and one reply.

## Outcome

Pending implementation.
