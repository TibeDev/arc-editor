---
status: done
updated: 2026-12-05
---

> Archived. The code is the source of truth; this plan is history.

# Remote and Agents sync fixes

## Goal

Desktop Arc and Arc Mobile show the same Agents state. A message, approval, or question appears only in the chat it belongs to. Deleting a chat on one device closes it on the others. Re-pairing a phone does not add a second trusted device.

## Scope and non-goals

In scope:

- Duplicate trusted devices in Remote Development.
- A chat deleted on one device staying open, and unusable, on another.
- Live events appearing in the wrong chat on the other device.
- Client sync gaps found while researching these: stale `detail` after a list refresh, out-of-order `openThread` responses, a stale `hasMessages` flag, and resync after reconnect.

Non-goals:

- Event replay or sequence numbers for missed events. Resync on reconnect stays the recovery path.
- Per-device permissions. Every session keeps all scopes.
- A device rename UI or nicer user-agent labels.
- Provider-side changes. The bugs are in Arc's event routing and client store, not in OpenCode.

## Findings

Verified in code on 2026-12-05 in `arc-editor` (`dev-branch` at `6dfac31`) and `arc-mobile` (`dev-branch` at `1fa9f52`). The user reproduces the bugs with OpenCode.

### F1. Events from any chat land in the open chat (both apps, root cause of "sent to another chat")

- `upsertItem` in `src/lib/agents/store.ts` adds every `agent://item-updated` payload to `state.detail`, whatever chat it belongs to. The mobile copy (`app/src/lib/agents/store.ts`) does the same.
- The payload is a bare `AgentItem` (`src-tauri/src/agent/types.rs`). It has `runId` but no thread id, so the client cannot filter. Item events are emitted at 10 sites: `manager/ledger.rs` (4), `manager/subagents.rs` (2), `manager/runtime/codex.rs`, `manager/runtime/opencode.rs`, `manager/mod.rs` (stream ticker), and `manager/terminal.rs`.
- `upsertApproval` and `upsertQuestion` also apply to any open `detail`, although `AgentApproval` and `AgentQuestion` carry `threadId`.
- Effect (matches the user's report): a message sent in chat A on the phone shows up on the desktop inside whatever chat the desktop has open, and the reverse. The server stores it in the right chat; only the other device's view is wrong until it reopens the chat. The same happens on one device when a background chat streams while another chat is open. The `hasMessages` mark goes to the wrong thread too.

### F2. No delete event; a remote delete leaves the open chat stale

- `agent_thread_delete` (`manager/commands.rs`) emits only `agent://notice {kind: "threads"}`. `agent_project_remove` behaves the same way.
- The client handles the notice with `refreshProjects()` plus `refreshThreads()`. Only the local `store.deleteThread` clears `activeThreadId` and `detail`.
- `refreshThreads()` switches `activeThreadId` to the project's latest chat when the active chat is gone, but leaves `detail` holding the deleted chat. The screen shows the deleted chat while the store points at another one.
- Sending from that screen uses `detail.thread.id`, the deleted id, so the user gets "Chat not found."

### F3. The "+" button does nothing after F2

- `createThreadFor` in `AgentsWorkspace.tsx` (desktop and mobile) reuses an empty draft. It skips opening it when `activeThreadId === draft.id && state.detail`. It checks that `detail` exists, not that `detail` is the draft. After F2, `activeThreadId` can be a draft while `detail` is the deleted chat, so "+" changes nothing.
- The server also refuses a second empty chat per project ("Send a message in your empty chat before creating a new one"), so the client has to reuse the draft. That makes a correct check essential.

### F4. `hasMessages` goes stale

- `agent_thread_list` computes `hasMessages` correctly. After the list loads, the client sets it to true only from user items while that chat is open (`upsertItem`), and `upsertThread` keeps the previous value.
- A chat that started on the other device stays `hasMessages: false` locally. That hides it from the sidebar (unstarted chats are hidden) and makes it a candidate for draft reuse.

### F5. `openThread` accepts late responses

- `store.openThread` awaits `agent_thread_open` and then sets `detail` without checking that `activeThreadId` still matches. Two quick opens, or an open racing a resync or create, can leave `detail` showing a different chat than `activeThreadId`.

### F6. Resync after reconnect

- Mobile resyncs on WebSocket reopen and on `remote://reconnected`; `remote://resync` (broadcast lag) is mapped to that. Desktop `resync()` refreshes threads, while mobile's calls `refreshProjects()`.
- Both end with `openThread(activeThreadId)`. If that chat was deleted while the phone was away, the call fails and the stale `detail` stays (F2).

### F7. Duplicate trusted devices

- Pairing (`/api/pair` handler in `src-tauri/src/remote/server.rs`) always calls `AuthStore::create_session(label)` (`remote/auth.rs`). It appends a new session labeled with the User-Agent. Nothing identifies the device.
- "Forget host" in arc-mobile (`clearEnvironment` in `app/src/connection.ts`) deletes only the local credential. It never calls `/api/logout`, so the old session stays until it expires after 30 days or is evicted at 20.
- `/api/logout` requires `x-arc-csrf`. The phone authenticates with `Authorization: Bearer` and never stores the CSRF token, so it could not call logout today.

## Decisions

- **D1. Events carry their thread.** Add `events::emit_item(sink, thread_id, &item)`, which sends the item JSON plus `threadId`, and use it at all 10 sites. TS `AgentItem` gains an optional `threadId`, set only on events. `upsertItem`, `upsertApproval`, and `upsertQuestion` change only `detail` when the thread matches. Otherwise they only update that thread's summary (`hasMessages` on a user item).
- **D2. Add an `agent://thread-deleted` event** with `{ threadId, projectId }`, emitted by `agent_thread_delete` and once per purged thread in `agent_project_remove`. Add it to `events::ALL` so the remote server forwards it automatically. The client removes the thread. If it was open, the client clears `detail` and `activeThreadId`, opens the project's latest chat or the empty state, and shows "This chat was deleted on another device." A delete started on this device doesn't show the notice (a local pending-delete set).
- **D3. `detail` and `activeThreadId` always agree.** `refreshThreads` also clears `detail` when it switches `activeThreadId`, and opens the new chat. `openThread` ignores a response for a chat that is no longer active. The draft-reuse check compares `detail?.thread.id === draft.id`.
- **D4. Keep `hasMessages` true once set.** An item event for any thread with a user item sets it, using the D1 thread id. `upsertThread` never resets it.
- **D5. Stable device id.** The phone keeps a random device id in secure storage that survives "forget host", and the browser SPA keeps one in `localStorage`. Pairing sends `deviceId`, validated as 16 to 128 URL-safe characters. `create_session` revokes existing sessions with the same id first, through the same path as `remote_session_revoke`, so their push subscriptions go too. Sessions saved without an id are unchanged; the user revokes old duplicates once.
- **D6. Forget host revokes.** Mobile calls `POST /api/logout` with its bearer credential before deleting local data, as best effort; offline is fine. The server skips the CSRF check when the request authenticates with `Authorization` rather than the cookie, because a bearer token is not sent automatically by the browser.
- **D7. Mirror the client changes in arc-mobile.** The store, workspace, API event wiring, and pairing changes go into arc-mobile as well (parity rule).

## Phases

1. **Event routing (F1, F4).** Rust `emit_item` plus the 10 call sites, with a unit test that the payload has `threadId`. Store filters for items, approvals, and questions, and the `hasMessages` rules. Store tests: an item for another thread does not touch `detail`, and it marks that thread's `hasMessages`.
2. **Delete sync (F2, F3, F5, F6).** The `THREAD_DELETED` event in Rust (delete and project remove). Client handler and notice. `refreshThreads`, `openThread` guard, and draft check fixes. A resync whose open chat is gone falls back cleanly. Store tests for remote delete of the open chat, a late `openThread` response, and "+" after a remote delete.
3. **Devices (F7).** `deviceId` on pairing, session field and persistence (optional field, old files load), replace-by-id with a test, and bearer logout without CSRF. Browser SPA device id. Mobile device id, logout on forget host, and an updated Trusted devices hint.
4. **arc-mobile parity.** Mirror phases 1 to 3 in `app/src/lib/agents/`, `app/src/components/agents/`, `app/src/remote/`, and `app/src/connection.ts`. Build with `npm run build`.

Each phase lands on its own and is testable.

## Verification

- `npm run verify` in arc-editor, and `cd app && npm run build` in arc-mobile.
- Manual check with desktop and phone connected and OpenCode running:
  1. With chat A open on the phone and chat B open on the desktop, send in A from the phone. The desktop's B is unchanged, and A shows the message when opened. Repeat the other way.
  2. Delete the phone's open chat on the desktop. The phone shows the notice and switches. "+" makes a new chat, and sending works.
  3. Forget the host on the phone and pair again. Trusted devices shows one entry. Pair again without forgetting: still one entry.
  4. Put the phone in the background, delete and send on the desktop, then resume the phone. The lists match, and no stale chat or error appears.

## Outcome

Landed on 2026-12-05 in arc-editor and arc-mobile as planned. The user checked it with a phone and desktop.

- D1 through D7 landed as written. `events::emit_item` covers all 10 item emit sites, and `AgentStore::stream_tick` now returns `(thread_id, item)` pairs so the ticker can name the thread.
- The "deleted on another device" notice uses the existing Agents error banner. It is shown again after the replacement chat opens, because `openThread` clears the error.
- `/api/logout` skips CSRF for bearer auth. In-app "Forget host" in arc-mobile already logged out with the CSRF token. The host-list "unpair" path did not, and now does through `clearEnvironment`.
- The browser SPA device id uses `crypto.getRandomValues`, because `randomUUID` is missing on plain-HTTP LAN pages.
- Sessions saved before this change have no device id. Their duplicates have to be revoked once by hand.
- Tests: 5 store tests (item routing, approvals for another chat, remote delete, local delete, late open) and 3 Rust tests (item `threadId`, re-pair replacement, invalid device ids).

