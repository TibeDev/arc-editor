---
status: done
updated: 2026-12-24
---

> Archived. The code is the source of truth; this plan is history.

# Agents sidebar redesign with inline approval and question prompts

## Goal

Bring the approved Agents sidebar mockups into the app and let people resolve agent approvals and questions directly from the sidebar without opening the chat.

- Projects stay grouped and calm, like the approved `Idea 2b — Grouped projects + Working list` mockup (`/tmp/opencode/agents-sidebar-ideas/claude-working-bottom.html` and `sidebar-prompt-inline.html`).
- Running chats move to a separate **Working** section anchored at the bottom of the sidebar above the footer.
- Chats waiting on the user stay inside their project group with the amber needs-input status dot.
- A chat with a pending approval or question can expand a compact prompt card inline in the sidebar.
- The same pending prompt still appears in the normal approval/question dock above the chat composer when the chat is open.
- Resolving a prompt from either place updates both views and sends one provider reply.

## Scope and non-goals

In scope:

- Sidebar tree grouping: grouped projects, bottom Working section, waiting chats kept in their projects.
- Sidebar visual hierarchy update to match the approved mockups: spacing, quiet project headers, clear active/selected states, Working section separation, inline prompt placement.
- Data flow and store updates so every thread summary carries its pending approvals and questions.
- Sidebar inline approval and question prompt UI, with preview/expand behavior per chat row.
- Shared response handling between the sidebar prompt and the conversation dock.
- Tests, fixtures, and verification for Rust summary payloads, store sync, tree grouping, and sidebar prompt actions.

Non-goals:

- No new provider or backend prompt protocol; use existing approval/question records and respond commands.
- No change to chat conversation prompt cards beyond compact reuse/styling needed for the sidebar.
- No redesign of folders, archives, subagents, computers, search, drag and drop, remote RPC transport, or split panes except where needed to fit the new sidebar layout.
- No moving waiting chats into the bottom list; they stay in project groups.

## Findings

Verified 2026-12-24:

- `src/components/agents/AgentsWorkspace/AgentSidebar/agentSidebarTree.ts`: `buildProjectTree` currently removes both `working` and `needs-input` threads from project groups; `splitActiveThreads` returns `{ working, waiting }`. The approved mockup moves only working chats to the bottom list and keeps waiting chats under their project.
- `src/components/agents/AgentsWorkspace/AgentSidebar/AgentSidebar.tsx`: bottom pinned sections render both Working and Waiting via `renderActiveSection`. Project rows, folder rows, root chats, and folder children use separate classes and indentation. Sidebar props currently have no prompt data or response callbacks.
- `src/components/agents/AgentsWorkspace/AgentsWorkspace.sidebar.css`: sidebar is a column with scrollable project list and bottom pinned sections. Existing styling has many row types; the approved mockup simplifies visual hierarchy and keeps a dedicated bottom Working area.
- `src/components/agents/AgentsWorkspace/AgentConversation/AgentConversation.tsx`: pending list is computed from unresolved approvals and pending questions in the open thread detail; `.agents-pending` dock above composer renders `AgentApprovalCard` and `AgentQuestionCard`.
- `AgentApprovalCard.tsx` and `AgentQuestionCard.tsx` already contain validation, Allow once/Always/Deny handling, custom answers, secrets, keyboard navigation, and focus behavior. Reuse them where practical rather than duplicating prompt logic.
- `src/lib/agents/store.ts`: `upsertApproval` and `upsertQuestion` return early unless `hasDetail(threadId)`; prompts arriving for a thread that is not open never reach list state. `upsertThread` preserves only `hasMessages` and `subagents`.
- Rust `AgentThreadSummary` (`src-tauri/src/agent/types.rs`) and TS `AgentThreadSummary` (`src/lib/agents/types.ts`) have no pending approval/question fields. `local_agent_thread_list` (`src-tauri/src/agent/manager/commands.rs`) builds summaries without pending prompts; `local_agent_thread_open` builds full detail with approvals/questions.
- Prompt events (`approval-requested/resolved`, `question-requested/resolved`) carry full `AgentApproval`/`AgentQuestion` records. Store response methods `respondApproval`, `respondQuestion`, and `rejectQuestion` call the API and rely on events.
- Remote SPA uses the shared agents store and types, so summary/event shape changes must stay compatible with the remote transport.
- Existing plan `plans/agents-sidebar-chat-info-folders.md` covers the already-landed sidebar chat info/folders work; this plan builds on it without editing that file.

## Decisions

- Extend thread summaries with `pendingApprovals: AgentApproval[]` and `pendingQuestions: AgentQuestion[]`, populated by `local_agent_thread_list` and updated live in the store. This lets the sidebar show prompts for any thread without opening it.
- Keep pending prompt arrays in summaries filtered to unresolved/pending records only. Never duplicate provider actions: sidebar and chat dock both render the same store record and call the same store response methods.
- Update store `upsertApproval`/`upsertQuestion` to always maintain the matching thread summary arrays and to patch loaded details only when present. `upsertThread` and `openThread` preserve/re-sync summary pending lists.
- Sidebar grouping: exclude only `working` threads from project groups; keep `needs-input` threads in projects. Replace the separate Waiting section with working-only bottom section, unless empty.
- Inline prompt behavior: a row with pending prompts exposes a compact prompt panel directly beneath it inside the sidebar. The active/selected thread with a pending prompt expands automatically; other pending rows expand on click/activation, with one open inline prompt at a time to keep the sidebar manageable. The panel shows approval or question controls inline and remains usable without opening the chat.
- Reuse `AgentApprovalCard` and `AgentQuestionCard` with a compact sidebar wrapper/style instead of forking prompt logic; preserve their accessible labels and action names. Keep the full conversation dock unchanged as the normal in-chat prompt UI.
- Sidebar styling follows approved mockup hierarchy using existing `src/ui` primitives and `--app-*`/`--space-*` tokens; avoid hardcoded spacing/color literals where tokens exist and keep container-query responsiveness.

## Phases

1. **Backend summary payload**
   - Add `pending_approvals` and `pending_questions` (serde camelCase) to Rust `AgentThreadSummary`, default empty.
   - Populate in `local_agent_thread_list` from `state.approvals`/`state.questions`: unresolved approvals (`decision.is_none()`) and pending questions (`status == "pending"`), sorted consistently.
   - Check remote RPC serialization and any other summary builders.

2. **Frontend types and store synchronization**
   - Add `pendingApprovals`/`pendingQuestions` to TS `AgentThreadSummary`, updating fixtures/tests with defaults.
   - Update `upsertThread` to preserve existing pending arrays; update `openThread` to sync summary pending arrays from loaded detail.
   - Update `upsertApproval`/`upsertQuestion` to update thread summary pending arrays for request and resolved events even without loaded detail; keep detail updates when open.
   - Ensure requesting prompt shows row attention state and resolving removes it from both sidebar and chat dock.

3. **Sidebar grouping and layout**
   - Change `agentSidebarTree.ts` so only working threads leave project groups; keep needs-input threads under projects with amber dot.
   - Remove separate Waiting bottom section; render bottom Working section for working chats only.
   - Restyle sidebar project groups/rows/Working section to match approved 2b mockup: calmer project headers, clear spacing, selected pill, hover/active-only actions, no heavy borders. Preserve search, archives, folders, subagents, computers, drag/drop, and responsive behavior.

4. **Inline sidebar prompts**
   - Pass prompt response callbacks and pending prompt data from `AgentsWorkspace.tsx` into `AgentSidebar`.
   - Render compact inline prompt under the relevant chat row, auto-expanding active pending thread and allowing click toggle for others (one open panel at a time).
   - Use existing approval/question card logic; add compact styles so sidebar width handles long details, options, and validation without overflow.
   - Wire actions to store `respondApproval`, `respondQuestion`, and `rejectQuestion`; keep in-chat dock synced automatically.

5. **Tests and verification**
   - Add Rust tests for `local_agent_thread_list` pending approvals/questions filtering (pending only, thread scoping).
   - Add store tests for prompt events updating summaries without loaded detail and resolving clearing arrays.
   - Update sidebar tree tests for working vs needs-input grouping and add React sidebar tests for inline approval/question actions and active expansion.
   - Update fixtures/dev preview data to include pending prompts on thread summaries.

## Verification

- `npm run verify:fast`
- `npm run build`
- `cargo test --manifest-path src-tauri/Cargo.toml agent::manager`
- `cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings`
- `cargo fmt --manifest-path src-tauri/Cargo.toml --check`
- No visual/runtime UI check unless the user explicitly confirms it.

## Outcome

Landed on `feature/agents-sidebar-redesign-inline-prompts`.

- Added `pendingApprovals` and `pendingQuestions` to thread summaries in Rust and TypeScript, populated by `local_agent_thread_list` and kept in sync by store events even when a chat detail is not loaded.
- Replaced the Waiting sidebar section with working-only bottom grouping; needs-input chats remain in their project groups with amber status.
- Refined sidebar hierarchy, spacing, selected states, and compact row metadata to match the approved grouped-plus-Working mockup.
- Added inline sidebar approval and question cards under pending chat rows, with active auto-expand, one open panel at a time, compact styling, and store-backed actions synced with the chat prompt dock.
- Added Rust, store, tree, and React tests; updated preview fixtures, docs, and the scope of the existing e2e form check. Bumped root `AGENTS.md` package version to match `0.1.7`.
- Verification passed: `npm run verify:fast`, `npm run build`, agent manager Rust tests (59 passed, 2 ignored), clippy with `-D warnings`, `cargo fmt --check`, headless `npm run screenshots -- --grep "agents-"` (6/6), and targeted `e2e/audit-behaviors.pw.ts --grep "forms expose"`.
- Remaining unrelated issue: existing audit test `agents popovers manage focus and accessible search` fails because ArrowDown in the model picker focuses the provider rail button before `.agents-model-option`.
