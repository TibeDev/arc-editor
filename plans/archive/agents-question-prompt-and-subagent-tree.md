---
status: done
updated: 2026-12-04
---

> Archived 2026-12-04 after checking the code. The code is the source of truth; this plan is history.

# Agents question prompt and subagent tree

## Goal

Add two features to the Agents tab:

1. A question prompt that lets an agent ask the user structured questions while a run is blocked. The prompt sits above the composer, accepts answers for every supported provider, and keeps answered questions in transcript history.
2. A subagent tree under each chat. Each subagent row shows live state and activity. Selecting a subagent opens its transcript in the main conversation area without changing the parent chat.

## Scope

### In scope

- OpenCode 1.x and 2.x question and subagent events.
- Codex `item/tool/requestUserInput`, `subAgentActivity`, `collabAgentToolCall`, and child thread notifications.
- ACP v1 form elicitation and subagent child sessions for Claude, Cursor, Grok, Antigravity, Muse Code, and Pi.
- Provider events that Arc cannot interpret are ignored. They must not fail the run or create empty rows.
- Local desktop Agents tab and the remote Agents UI.
- Persistence of subagent summaries and transcripts in app data.

### Out of scope

- ACP URL elicitation. Arc advertises form mode only.
- Sending `session/prompt` to ACP child sessions.
- Steering or cancelling a child from the subagent view.
- New dependencies.
- A generic question API for plugins.
- Changes to provider CLIs or provider login flows.

## Current findings

### Question support exists but is incomplete

- `src/lib/agents/types.ts` defines `AgentQuestion`, `AgentQuestionPrompt`, and `AgentQuestionOption`.
- `src/components/agents/AgentQuestionCard.tsx` renders options and a textarea.
- `src/components/agents/AgentTranscript.tsx` shows the first pending approval or the first pending question inside the transcript.
- `src/components/agents/AgentConversation.tsx` passes questions to the transcript.
- `src-tauri/src/agent/opencode.rs` maps OpenCode `form.created` to `question.asked` and sends replies to `/question/{id}/reply` or `/api/session/{id}/form/{id}/reply`.
- `src-tauri/src/agent/manager.rs` handles `item/tool/requestUserInput` for Codex and stores `codex_questions`.
- `src/remote/agents/AgentConversation.tsx` already places a pending approval or question in a dock above the composer. Local desktop does not.

Gaps:

- Only one pending question or approval is shown. A second pending item is hidden.
- Questions with options cannot accept a custom answer.
- Codex `isOther`, `isSecret`, and required fields are ignored.
- ACP `elicitation/create` is rejected with `-32601`.
- The answer payload is stored in the question record for every provider and may contain secrets.
- Question text is plain text, but no source label shows whether a subagent asked it.
- The local question card cannot handle number, boolean, or multi-select schema fields.

### Subagents are not tracked

- `thread_for_session` in `src-tauri/src/agent/manager.rs` maps only the main native session to an Arc thread.
- OpenCode child sessions are dropped because their `sessionID` does not match `thread.native_session_id`.
- The OpenCode 2.x bridge in `src-tauri/src/agent/opencode.rs` does not translate `session.created`, `session.updated`, or `session.forked`.
- `src-tauri/src/agent/manager.rs` handles Codex notifications only for known Arc thread ids.
- ACP initialization in `src-tauri/src/agent/acp.rs` does not advertise `subagents` or `elicitation`.
- `AgentItem`, `AgentThreadSummary`, `AgentThreadDetail`, and `AgentSidebar` have no subagent model.

### Existing UI conventions

- The remote Agents UI has the dock class `.agents-pending`, defined in `src/remote/agents/AgentsWorkspace.css`.
- The local Agents CSS has no `.agents-pending` rule.
- The local sidebar already nests chats under projects with `.agents-thread-sublist` in `src/components/agents/AgentsWorkspace.css`.
- `src/components/agents/AgentStatusDot.tsx` supports `idle`, `working`, `needs-input`, `done`, and `error`.

## User-visible behavior

### Pending question prompt

- Pending approvals and pending questions stack above the composer. They are not mutually exclusive.
- A question card shows the source. For a child session, the source reads `Subagent: <title>`.
- One question card can contain several prompts. Each prompt has a header, the question text, and a control:
  - Text input.
  - Number input.
  - Boolean control.
  - Single select.
  - Multi-select.
  - Options plus an `Other` text field when the provider allows a custom answer.
- Required fields block submission until they have an answer.
- The Answer button sends every prompt in the card. Reject sends a decline or reject response.
- After the answer, the card leaves the dock. The answered or rejected question stays in transcript history with the chosen answer. Secret answers are not shown in history.
- If the provider disconnects, the dock switches to an error state and the Answer and Reject buttons disable.

### Subagent tree

- A chat with subagents gets a chevron in the sidebar.
- Nested rows sit under the chat with the same connector line style as chats under projects.
- Each row shows:
  - A status dot.
  - The subagent title, or its agent name when the provider has no title.
  - A short live activity label, for example `Running tool`, `Waiting`, or `Done`.
- Nested subagents indent one more level per parent.
- Selecting a subagent opens a read-only child transcript in the conversation area.
- The child view shows a breadcrumb `Parent chat / Subagent title` and a Back button.
- The parent chat keeps running. The parent composer stays attached to the parent, not to the child.
- A child question or approval appears in the dock with the child source label. It does not move to the parent transcript.
- When the provider disconnects, running and waiting child rows become `unknown`. They do not become `done` or `error`.

## Data model

### Rust types in `src-tauri/src/agent/types.rs`

Add:

```rust
pub struct AgentSubagent {
    pub id: String,                       // provider child session or thread id
    pub thread_id: String,                // owning Arc chat
    pub parent_subagent_id: Option<String>,
    pub title: String,
    pub agent: Option<String>,
    pub status: String,                   // starting, running, waiting, idle, completed, failed, unknown
    pub last_activity: Option<String>,
    pub started_at: String,
    pub updated_at: String,
}

pub struct AgentSubagentSummary { /* same fields needed by the sidebar */ }

pub struct AgentSubagentDetail {
    pub subagent: AgentSubagent,
    pub items: Vec<AgentItem>,
}
```

Extend `AgentItem`:

```rust
#[serde(default, skip_serializing_if = "Option::is_none")]
pub subagent_id: Option<String>,
```

Extend `AgentThreadSummary`:

```rust
pub subagents: Vec<AgentSubagentSummary>,
```

Extend `AgentThreadDetail`:

```rust
pub subagents: Vec<AgentSubagent>,
```

Extend question fields:

```rust
pub struct AgentQuestionPrompt {
    pub id: String,
    pub header: String,
    pub question: String,
    pub options: Option<Vec<AgentQuestionOption>>,
    pub multiple: Option<bool>,
    pub kind: Option<String>,             // text, number, boolean, select, multiselect
    pub required: Option<bool>,
    pub allow_custom: Option<bool>,
    pub secret: Option<bool>,
    pub default_value: Option<serde_json::Value>,
    pub min: Option<f64>,
    pub max: Option<f64>,
}

pub struct AgentQuestion {
    // existing fields
    pub source_subagent_id: Option<String>,
    pub source_title: Option<String>,
    pub driver: Option<String>,           // opencode, codex, claude, cursor, grok, antigravity, muse-code, pi
}
```

All new Rust fields use serde defaults for old transcript compatibility. Unknown transcript record types keep the existing behavior: the reader logs and skips the line.

### Persistence

Add to `AgentRecord` in `src-tauri/src/agent/store.rs`:

```rust
Subagent { subagent: AgentSubagent },
```

`fold_records` upserts by `subagent.id`. `AgentItem` already carries `subagent_id`, so item persistence reuses `AgentRecord::Item` and `ItemPatch`.

Persist a question answer only when no prompt in the question is secret. For secret questions, persist `QuestionResolved { question_id, status }` without answers and emit the resolved event without answers.

### Events

Add to `src-tauri/src/agent/events.rs`:

```rust
pub const SUBAGENT_UPDATED: &str = "agent://subagent-updated";
```

Emit `SUBAGENT_UPDATED` for create, status change, title change, and last activity change. `ITEM_UPDATED` continues to carry items, including `subagent_id`.

## Backend architecture

### Shared subagent routing

Add to `AgentState`:

```rust
subagents: HashMap<String, AgentSubagent>,          // key: provider child id
subagent_parent: HashMap<String, String>,           // child id -> parent thread id
```

Add helpers:

- `root_thread_for_provider_session(state, session_id) -> Option<String>`: main thread lookup first, then child mapping to the owning thread.
- `subagent_for_provider_session(state, session_id) -> Option<AgentSubagent>`.
- `upsert_subagent(app, state, subagent)`.
- `append_subagent_item(app, state, subagent, item)`: sets `subagent_id`, appends to the owning thread item list, trims with the existing item cap, persists, emits `ITEM_UPDATED`.
- `set_subagent_status(app, state, id, status, activity)`.
- `mark_children_unknown(state, thread_id)` on provider disconnect or stop.

Rules:

- A root session event continues through the existing thread path.
- A child session event updates the subagent summary and item list only. It must not change the parent run status, parent run end time, or parent context usage.
- `session.idle`, `turn/completed`, or child idle events for a child never call `finish_run` for the parent chat.
- User messages are not created for child sessions.

### OpenCode

#### Questions

- Keep the existing OpenCode 1.x `question.asked`, `question.replied`, and `question.rejected` handling.
- Keep the 2.x `form.created`, `form.replied`, and `form.cancelled` bridge.
- In `form_questions`, map field types:
  - `select` to `kind: select`.
  - `multiselect` to `kind: multiselect` and `multiple: true`.
  - `number` or `integer` to `kind: number`, with min and max.
  - `boolean` to `kind: boolean`.
  - `text` to `kind: text`.
- Set `required` from the form schema when present.
- Set `allow_custom` when the form field has a free-form option or the protocol marks the field as other.
- In `parse_questions`, preserve `kind`, `required`, `allow_custom`, `secret`, defaults, min, and max when a provider sends them.
- Resolve question replies by provider:
  - OpenCode 1.x: `POST /question/{request_id}/reply` with `{ "answers": answers }`.
  - OpenCode 2.x: `POST /api/session/{session_id}/form/{request_id}/reply` with `{ "answer": answers }`.
  - Reject: existing 1.x reject route, or `DELETE /api/session/{session_id}/form/{request_id}` for 2.x.

#### Subagents

Track child sessions from events:

- 1.x `session.created` and `session.updated`: read `properties.info.id`, `properties.info.parentID`, `properties.info.title`, and `properties.info.agent`.
- 2.x bridge: translate `session.created`, `session.updated`, and `session.forked` into a common manager shape with `sessionID`, `parentID`, `title`, and `agent`.
- On a first child with `parentID`, create an `AgentSubagent` owned by the Arc thread whose native session id is the parent. If the parent is another child, set `parent_subagent_id`.
- On `session.status`, `session.idle`, `session.execution.started`, `session.execution.succeeded`, `session.execution.failed`, and `session.execution.interrupted`, update the child status.
- Child message part, tool, reasoning, and text events route through `append_subagent_item`.
- Keep the existing main session path unchanged.

Backfill when a thread opens:

- 1.x: `GET /session/{native_session_id}/children`, then recurse into each child.
- 2.x: `GET /api/session?parentID={native_session_id}&directory={project}`, then recurse.
- Use the returned title and parent id. Do not invent a title. Fall back to the agent name, then `Subagent`.
- If the call fails, keep the persisted rows and do not fail `agent_thread_open`.

Fix the 2.x bridge state:

- Key tool and reasoning state by session and call id.
- Clear state for the session that ended, not every session.
- This prevents a child finishing from clearing parent tool state.

### Codex

#### Questions

- Add `experimentalApi: true` to Codex `initialize` capabilities in `start_codex_provider`. This is required for `item/tool/requestUserInput` and experimental subagent fields.
- Parse `question.isOther` into `allow_custom`, and `question.isSecret` into `secret`.
- Map `question.options` to options with labels and descriptions.
- Send answers in the existing Codex shape:
  ```json
  { "answers": { "<question-id>": { "answers": ["..."] } } }
  ```
- Add `kind: select` for questions with options and `kind: text` for questions without options.
- Do not persist secret answers.

#### Subagents

Handle these notification families for known child thread ids:

- `thread/started` with `parentThreadId`, or `thread/resume` results with `parentThreadId`.
- `item/started` and `item/completed` with `subAgentActivity` items. Use `agentThreadId` and `kind` to create or update a child.
- `item/started` and `item/completed` with `collabAgentToolCall` items. Use `receiverThreadIds` to create or update children.
- `thread/status/changed`, `turn/started`, `turn/completed`, `item/agentMessage/delta`, `item/reasoning/*`, and `item/*/outputDelta` for known child ids.
- `thread/tokenUsage/updated` for a child updates the child only. It must not change parent context usage.

Routing:

- Before the existing `codex_thread_id` check in `handle_codex_notification`, check `subagent_for_provider_session`.
- A child notification updates the subagent and child items. It does not touch `codex_turns` for the parent.
- Keep a child turn map only if needed for state; it is not an Arc run.
- If Codex does not send `parentThreadId` on older versions, ignore the event and keep the current behavior.

### ACP

#### Initialization

In `start_acp_provider`, add to `initialize` params:

```json
{
  "clientCapabilities": {
    "fs": { "readTextFile": false, "writeTextFile": false },
    "terminal": false,
    "auth": { "terminal": false },
    "elicitation": { "form": {} },
    "subagents": {}
  }
}
```

Do not advertise `url` elicitation.

#### Questions

In `handle_acp_request`, accept `elicitation/create` before the existing unsupported-method branch.

- Accept only `mode: "form"`.
- Build one `AgentQuestionPrompt` per property in `requestedSchema.properties`.
- Map schema types as in the data model.
- Use `title` for the header, `description` for the question text, `required` from the schema array, and `default` for `default_value`.
- Map `enum` and `oneOf` or `anyOf` to options.
- Map `type: "array"` with string items to multi-select.
- Map `type: "boolean"` to boolean.
- Map `type: "number"` or `integer` to number, with minimum and maximum.
- Store the raw JSON-RPC id in `acp_questions: HashMap<String, Value>`.
- Emit a normal `AgentQuestion` with `driver` set to the provider driver.

Reply handling in `agent_question_respond`:

1. Check `acp_questions`.
2. Reply with `{ "action": "accept", "content": answers }`.
3. Remove the raw id and update the question.
4. On reject, reply with `{ "action": "decline" }`.

Validate answers before sending:

- Required prompts present.
- Select answers are one of the declared option values.
- Number answers match min and max.
- Multi-select answers are arrays.
- Unknown content is rejected with a local error.

#### Subagents

In `handle_acp_notification`, handle `session/update` with `update.sessionUpdate == "subagent_update"`:

- Outer `params.sessionId` is the parent session.
- `update.sessionId` is the child.
- Map `title`, `description`, `capabilities`, and `state`.
- Parent may be the Arc root session or another child. Set `parent_subagent_id` when the parent is a child.
- `state.state` maps to `running`, `waiting` for `requires_action`, `idle` for `idle`, and `unknown` for `unknown`.
- `state.stopReason == "error"` maps to `failed`.
- `state.stopReason == "cancelled"` maps to `idle`.
- Child updates with the child `sessionId` route to `append_subagent_item`.
- Child `session/request_permission` and `elicitation/create` requests keep the child `sessionId` and show the child source label.

On `session/load` or `session/resume`, discard old child state and capabilities, then accept current `subagent_update` notifications. Existing history stays visible.

### Disconnect behavior

- On provider stop or disconnect, set every `starting`, `running`, or `waiting` subagent to `unknown`.
- Do not mark subagents completed.
- Clear `acp_questions` and reply to pending ACP questions with `{ "action": "cancel" }` if the connection is still writable. Otherwise drop them and mark the questions expired.
- Clear question raw-id maps for the provider that stopped.

## Frontend architecture

### Types and API in `src/lib/agents`

- Add `AgentSubagent`, `AgentSubagentSummary`, and `AgentSubagentDetail` in `types.ts`.
- Add `subagentId` to `AgentItem`.
- Add `subagents` to `AgentThreadSummary` and `AgentThreadDetail`.
- Add the new question prompt fields.
- Add `openSubagent(subagentId)` to `api.ts` and subscribe to `agent://subagent-updated`.

### Store in `src/lib/agents/store.ts`

Add:

```ts
activeSubagentId: string | null;
subagentDetail: AgentSubagentDetail | null;
```

Behavior:

- `upsertThread` preserves and updates nested `subagents`.
- `upsertSubagent` updates the subagent in the active thread detail and its thread summary. It does not create an Arc thread.
- `upsertItem` routes an item with `subagentId` to `subagentDetail.items` when that subagent is active. It ignores child items when the parent view is active.
- `openThread` clears `activeSubagentId` and `subagentDetail`.
- `openSubagent(subagentId)` fetches `AgentSubagentDetail`, sets `activeSubagentId`, and leaves `activeThreadId` unchanged.
- `closeSubagent()` clears the child view and keeps the parent chat.
- `refreshThreads` merges subagents from the list response without dropping live rows.

### Question dock in `src/components/agents`

Create `AgentPendingDock.tsx` or place the logic in `AgentConversation.tsx`:

- Collect every pending approval and question for the active thread.
- Sort by `createdAt`.
- Render them all in `.agents-pending` above `AgentComposer`.
- Show the source label on each card.
- Remove the pending approval and question rendering from `AgentTranscript`.
- Keep answered and rejected question history in the transcript by merging `detail.questions` into the rendered transcript sequence by `createdAt`, behind the existing item rendering. Do not merge pending questions there.

Update `AgentQuestionCard.tsx`:

- Use a `<fieldset>` and `<legend>` for each prompt.
- Focus the first unanswered field on mount.
- Support text, number, boolean, single select, multi-select, and `Other`.
- Use `type="password"` for secret prompts.
- Show validation errors under the field.
- Disable Answer until required prompts are valid.
- Keep Reject enabled.
- Show `Agent <title> asks` when `sourceTitle` or `sourceSubagentId` is set.
- On submit, send a plain object keyed by prompt id. Values are strings, numbers, booleans, or arrays of strings.
- On resolved questions in history, show the selected answer for non-secret prompts and `Answer hidden` for secret prompts.

Update `AgentApprovalCard.tsx`:

- Show the same source label for child approvals.
- Props gain optional `sourceTitle`.

### Sidebar tree in `src/components/agents/AgentSidebar.tsx`

- Add `expandedSubagentThreads: Set<string>`.
- For each chat row, render a chevron button when `thread.subagents.length > 0`.
- The chevron toggles the subagent list and does not open the chat.
- Render a nested `<ul className="agents-subagent-list">`.
- Render rows recursively with an `indent` style or a depth class.
- Each row has `AgentStatusDot`, title, activity label, and an `aria-current` value when `activeSubagentId` matches.
- Clicking a row calls `onOpenSubagent(subagentId)`.
- When no child title exists, show the agent name. When both are absent, show `Subagent`.
- Add `aria-expanded`, `aria-controls`, and a button label such as `Show subagents for <chat>`.

Add to `AgentsWorkspace.tsx`:

- Pass `activeSubagentId` and `onOpenSubagent` to the sidebar.
- Pass the subagent view state to `AgentConversation`.
- Clear the child view when the user selects another chat or project.

### Conversation subview in `src/components/agents/AgentConversation.tsx`

When `subagentDetail` is set and its `threadId` matches the active thread:

- Render the child breadcrumb and Back button above the transcript.
- Render `AgentTranscript` with child items.
- Hide `AgentComposer`.
- Hide parent pending items that do not belong to the child. Child questions and approvals appear in the parent dock with the child label, so the child view is read-only.
- Keep the top bar sidebar toggle and Open in editor button.

Otherwise render the current parent view.

### CSS in `src/components/agents/AgentsWorkspace.css`

- Add `.agents-pending` using `--app-*` tokens. Copy the remote dock sizing and scrolling behavior, then adapt spacing to the local composer.
- Add `.agents-question-field`, `.agents-question-error`, `.agents-question-source`, and `.agents-question-other`.
- Add `.agents-subagent-list`, `.agents-subagent-row`, and depth indentation classes.
- Add `.agents-subagent-breadcrumb`.
- Reuse `--font-ui`, `--font-code`, `--app-surface`, `--app-border`, `--app-muted`, `--app-accent`, `--radius-sm`, and existing z-index tokens. Do not add local color palettes.

### Remote parity

Mirror the changed components in `src/remote/agents/`:

- `AgentQuestionCard.tsx`
- `AgentApprovalCard.tsx`
- `AgentSidebar.tsx`
- `AgentConversation.tsx`
- `AgentTranscript.tsx`
- `AgentsWorkspace.tsx`
- `AgentsWorkspace.css`

The remote Agents UI already uses the shared store and types, so routing and state changes flow through the same code. Do not import terminal, plugin runtime, or updater modules into the remote bundle.

## Interfaces and commands

Add a Tauri command and remote RPC method:

```rust
#[tauri::command]
pub fn agent_subagent_open(
    state: State<'_, AgentManager>,
    subagent_id: String,
) -> Result<AgentSubagentDetail, String>;
```

Register it in `src-tauri/src/lib.rs`.

Add it to `src-tauri/src/remote/rpc.rs` in the read-only agent method group, with the same method scope as `agent_thread_open`.

Return:

```rust
AgentSubagentDetail {
    subagent,
    items,
}
```

Reject unknown ids with `Subagent not found.`

The `agent_thread_list` response includes subagents for each chat. The `agent_thread_open` response includes full subagent summaries for the active chat.

## Implementation phases

### Phase 1: Shared types, persistence, and tests

1. Add subagent and question fields to Rust and TypeScript types.
2. Add `AgentRecord::Subagent`, `fold_records` handling, and transcript load tests.
3. Add `AgentItem.subagent_id` defaults and item upsert routing helper signatures.
4. Add the new event name and remote event forwarding.
5. Add `agent_subagent_open` command and remote RPC method.
6. Run `cargo test` in `src-tauri/` and `npm run build`.

### Phase 2: Unified question handling

1. Extend `parse_questions` and the OpenCode 2.x `form_questions` mapper for kind, required, custom, secret, defaults, min, and max.
2. Extend Codex `item/tool/requestUserInput` parsing for `isOther`, `isSecret`, and option labels.
3. Add ACP form elicitation capability, `elicitation/create` parsing, and response routing.
4. Add answer validation and provider-specific answer translation.
5. Prevent secret answer persistence and secret values in emitted events.
6. Add Rust tests for OpenCode, Codex, and ACP question parsing and answer shapes.
7. Run `cargo test` and `cargo clippy` in `src-tauri/`.

### Phase 3: Sticky question dock UI

1. Add the pending dock to local `AgentConversation`.
2. Remove pending card rendering from `AgentTranscript`.
3. Extend `AgentQuestionCard` for every prompt kind, custom answers, validation, and source labels.
4. Add answered question history by merging questions with items by `createdAt`.
5. Add dock and question CSS using design tokens.
6. Mirror the changes in the remote Agents UI.
7. Run `npm run check:ui` and `npm run build`.

### Phase 4: OpenCode subagent tracking

1. Track `session.created`, `session.updated`, and `session.forked` in the 1.x path and the 2.x bridge.
2. Add child status handling for idle, error, and execution events.
3. Route child items through `append_subagent_item`.
4. Add child session backfill through the children endpoints.
5. Fix 2.x bridge state cleanup per session.
6. Add Rust tests for 1.x and 2.x child event translation.
7. Run `cargo test`.

### Phase 5: Codex and ACP subagent tracking

1. Add `experimentalApi: true` to Codex initialize.
2. Track Codex child threads from `parentThreadId`, `subAgentActivity`, and `collabAgentToolCall`.
3. Route child Codex notifications to subagent state.
4. Add ACP `subagents` capability and `subagent_update` handling.
5. Route ACP child updates and child requests.
6. Add `unknown` state on disconnect.
7. Add Rust tests for Codex subagent activity and ACP `subagent_update`.
8. Run `cargo test` and `cargo clippy`.

### Phase 6: Subagent tree and transcript UI

1. Add sidebar chevrons, nested rows, recursive indentation, and active row state.
2. Add `openSubagent` and `closeSubagent` to the store.
3. Add the read-only child transcript and breadcrumb to `AgentConversation`.
4. Update `AgentsWorkspace` props and state clearing.
5. Add CSS for the nested tree and child view.
6. Mirror the changes in the remote Agents UI.
7. Run `npm run check:ui` and `npm run build`.

### Phase 7: Documentation and final verification

1. Update `AGENTS.md` with subagent state ownership and the question prompt contract.
2. Add a short note to `README.md` only if the user-facing behavior needs it.
3. Run the full manual provider matrix.
4. Run `npm run build`, `npm run check:ui`, `cargo fmt`, `cargo clippy`, and `cargo test`.
5. Run `graphify update .` after code changes.

## Risks and mitigations

### Provider version drift

Codex subagent and request-input fields are experimental. ACP subagents are stable in v1 but optional for agents. OpenCode 1.x and 2.x use different event shapes.

Mitigation:

- Opt in only to documented capabilities.
- Ignore unknown fields and unknown notification methods.
- Keep existing behavior when a provider sends no child or question events.
- Add tests for each translated shape.

### Child events corrupt parent state

A child idle event must not finish the parent run. A child usage event must not change parent context usage. A child tool event must not clear parent tools.

Mitigation:

- Resolve the root thread and subagent before applying any state.
- Add parent-only guards to `finish_run`, `set_thread_context_usage`, and bridge cleanup.
- Test with interleaved parent and child events.

### Duplicate or late child events

Codex may send child events before the spawn item names the child. OpenCode may emit `session.updated` before `session.created` is processed.

Mitigation:

- Buffer unknown child events per provider for a short bounded window.
- Drop the buffer when the parent run ends.
- Do not create a child row without a parent id.

### Secret leakage

A secret answer can reach JSONL, event payloads, logs, or the transcript.

Mitigation:

- Mark secret prompts at parse time.
- Strip answers from persisted and emitted questions when any prompt is secret.
- Never log answer content.
- Show `Answer hidden` in history.

### Large histories

Child transcripts add items to the same 2000 item cap per thread. A chat with many subagents can push parent items out.

Mitigation:

- Keep the shared trim cap for the first version.
- Show the existing truncation notice.
- Add a per-subagent cap only if real transcripts exceed the shared cap.

### Sidebar density

A chat with many subagents can make the project tree hard to scan.

Mitigation:

- Collapse by default unless a child is running or needs input.
- Show the first 20 rows and a `Show all` control if the count grows.
- Keep activity text short.

### ACP child requests

A child can ask for permission or elicitation while the parent view is open.

Mitigation:

- Keep child requests attached to the owning Arc thread.
- Label them with the child title.
- Answer them through the same raw-id maps.

## Test plan

### Rust unit tests

- `AgentRecord::Subagent` round trip through JSONL.
- `AgentItem` with and without `subagent_id` loads from an old record.
- OpenCode 1.x `session.created` with `parentID` creates a child.
- OpenCode 2.x bridge translates child session creation and child execution completion.
- Child idle does not finish the parent run.
- OpenCode child backfill parses title and parent id.
- Codex `item/tool/requestUserInput` maps `isOther` and `isSecret`.
- Codex `subAgentActivity` and `collabAgentToolCall` create child rows.
- Codex child notification does not update parent context usage.
- ACP `initialize` includes `elicitation.form` and `subagents`.
- ACP `elicitation/create` maps string enum, array enum, number, and boolean fields.
- ACP answer shape is `{ "action": "accept", "content": ... }`.
- ACP reject shape is `{ "action": "decline" }`.
- ACP `subagent_update` creates nested child rows.
- Secret question answer is omitted from persistence and events.
- Unknown subagent id returns `Subagent not found.`

### Frontend checks

- `npm run build`.
- `npm run check:ui`.
- Manual question tests:
  - Single select, multi-select, custom answer, required field, number, boolean, secret.
  - Two pending questions plus one approval stack in order.
  - Answer and reject remove the card and update history.
- Manual subagent tests:
  - Chevron appears only when children exist.
  - Nested rows indent correctly.
  - Running status updates live.
  - Selecting a child opens the read-only transcript.
  - Back returns to the parent with its composer.
  - Parent and child events interleave without mixing transcripts.
  - Provider disconnect changes running children to `unknown`.

### Manual provider matrix

For each provider that is installed:

- OpenCode 1.x and 2.x: ask a question, launch a subagent, inspect the child transcript.
- Codex: ask through `request_user_input`, launch a subagent when the model supports it.
- ACP driver: ask through form elicitation, expose a child when the agent supports it.

If a provider does not expose one of the features, confirm the UI stays unchanged and the run completes.

## Acceptance criteria

- A pending question appears above the composer, not inside the transcript.
- All pending questions and approvals are reachable, not only the first.
- Every supported prompt kind can be answered or rejected.
- Custom answers work for providers that allow them.
- Secret answers are not stored or displayed.
- The question card names the child when a subagent asked.
- A chat with subagents shows a chevron and nested live rows.
- Selecting a subagent opens its transcript without changing the parent chat.
- Parent transcript, parent status, and parent context usage are not changed by child events.
- Provider disconnect marks running subagents `unknown`.
- Desktop and remote Agents UIs both pass `npm run build`.
- `cargo test`, `cargo clippy`, and `cargo fmt --check` pass.

## Assumptions and unresolved decisions

- Arc keeps support for OpenCode 1.19.5 and later 1.x plus 2.x. The 2.x bridge stays after this work.
- Codex versions that reject `experimentalApi` also do not send the experimental events. Arc degrades to the current behavior.
- ACP drivers may not expose subagents or elicitation. The capability advertisement is safe when they do not.
- The child transcript is read-only. Steering, cancelling, and prompting a child are separate work.
- Question history is rendered by timestamp order against items. If the order is wrong for replayed provider histories, the fallback is to append answered questions at the end of the transcript.
- The sidebar shows nested subagents to any depth. A depth limit can be added if the provider sends pathological nesting.
- No index version bump is needed because all new fields use serde defaults and unknown transcript records are skipped.
- The implementation branch is created only after the user chooses to start implementation.

## Sources

- OpenCode API, session list and `parentID`: https://opencode.ai/docs/api
- OpenCode session events, `parentID` on `session.created`: https://github.com/anomalyco/opencode/blob/dev/packages/schema/src/session-event.ts
- OpenCode session children endpoint: https://github.com/anomalyco/opencode/blob/ec3ae17e/packages/opencode/src/server/routes/session.ts
- Codex app-server protocol, request user input and approvals: https://learn.chatgpt.com/docs/app-server
- Codex experimental API opt-in: https://learn.chatgpt.com/docs/app-server
- Codex subagent protocol types: https://github.com/openai/codex/blob/main/codex-rs/app-server-protocol/src/protocol/v2/thread_data.rs
- ACP elicitation v1: https://agentclientprotocol.com/protocol/v1/elicitation
- ACP subagents v1: https://agentclientprotocol.com/protocol/v1/subagents
- ACP subagents stabilized: https://agentclientprotocol.com/announcements/subagents-stabilized
