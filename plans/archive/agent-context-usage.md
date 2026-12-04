---
status: done
updated: 2026-12-04
---

> Archived 2026-12-04 after checking the code. The code is the source of truth; this plan is history.

# Agent context usage

## Goal

Show current context window usage for the active chat under the chat input. The display reads like `Context 12.4k / 258k (5%)` when the model limit is known, or `12.4k tokens in context` when it is not. Usage updates while the agent works and remains visible after the run ends.

## Scope

- Track current context tokens for OpenCode, Codex, and ACP providers.
- Persist the last known usage in the thread record.
- Clear usage when the chat switches provider and the provider session resets.
- Render a compact usage line directly below `.agents-composer-box`.
- Keep cumulative usage and cost out of the UI.

## Non-goals

- Cumulative session totals.
- Per-turn token tables.
- Cost display or billing estimates.
- Token history or charts.
- Compaction controls.
- Backfilling usage from old transcripts.

## Acceptance criteria

1. An OpenCode assistant response updates the visible usage line with the token count from the response. When the selected model has a context limit, the line includes the limit and percent.
2. A Codex `thread/tokenUsage/updated` notification updates used tokens and the model context window.
3. An ACP `usage_update` notification updates used tokens and size.
4. The line stays hidden until the thread has usage.
5. Switching provider clears usage on the thread before the next response.
6. Restarting Arc shows the last persisted usage for each chat.
7. Usage updates do not reorder the chat list.
8. Exact token counts appear in the line's `title` and `aria-label`.
9. No new hardcoded colors. Styling uses existing theme variables.
10. Old thread index files load with no usage field.

## Current project findings

- `AgentThread` lives in `src-tauri/src/agent/types.rs:38`. It already has `handoff_pending` and optional provider state fields.
- Threads persist through `ThreadsIndex` in `store.rs`. The index is written by `save_threads` in `manager.rs:208`.
- `agent_thread_set_provider` in `manager.rs:868` resets the native session, model, and handoff state. This is the correct place to clear context usage.
- `agent_thread_open` builds `AgentThreadDetail` and emits `THREAD_UPDATED` with the full thread.
- The frontend `upsertThread` in `src/lib/agents/store.ts:87` replaces `detail.thread` for matching thread events. No new event type is needed.
- OpenCode `message.updated` is handled at `manager.rs:4117`. Live assistant messages include `info.tokens.total`, plus `input`, `output`, `reasoning`, and `cache.read` fields.
- OpenCode `/config/providers` model entries include `limit.context`. `opencode::extract_models` at `src-tauri/src/agent/opencode.rs:252` builds `AgentModel` and can read this field.
- Codex `thread/tokenUsage/updated` arrives through `handle_codex_notification` at `manager.rs:1497`. `params.tokenUsage.last.totalTokens` is the current context size for the latest turn. `params.tokenUsage.modelContextWindow` is the model limit.
- ACP `session/update` notifications are handled at `manager.rs:2471`. The `usage_update` payload has `used` and `size`.
- `AgentComposer` renders `.agents-composer-box` and its toolbar in `src/components/agents/AgentComposer.tsx`. `AgentConversation` resolves the selected model and passes composer props.
- Existing styles for `.agents-composer` and `.agents-composer-box` are in `src/components/agents/AgentsWorkspace.css`.

## Data model

Add to `src-tauri/src/agent/types.rs`:

```rust
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AgentContextUsage {
    pub used: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub size: Option<u64>,
}
```

Add to `AgentThread`:

```rust
#[serde(default, skip_serializing_if = "Option::is_none")]
pub context_usage: Option<AgentContextUsage>,
```

Add to `AgentModel`:

```rust
#[serde(skip_serializing_if = "Option::is_none")]
pub context_window: Option<u64>,
```

`AgentModel` derives `Serialize` only, so it needs no `Deserialize` handling. `AgentThread` needs `serde(default)` so old records load without the field.

Update every `AgentThread` construction site with `context_usage: None`:

- `agent_thread_create` in `manager.rs:753`.
- The `derives_thread_summaries` test in `manager.rs:4476`.
- The `thread` test fixture in `recovery.rs:74`.

Add `context_window` to every `AgentModel` construction:

- `codex_models` in `manager.rs:2095`: `None`.
- `acp_models` in `manager.rs:2137`: `None`.
- `opencode::extract_models` in `opencode.rs:308`: read `model.limit.context` as `u64` and discard zero.

## Backend flow

### Shared update helper

Add a manager helper that sets usage only when it changes:

```rust
fn set_thread_context_usage(
    app: &AppHandle,
    state: &mut AgentState,
    thread_id: &str,
    usage: AgentContextUsage,
)
```

Rules:

- Ignore usage where `used == 0`.
- Ignore `size` when it is zero.
- Compare against the current value. Return when equal.
- Store the new value.
- Save the thread index.
- Emit `events::THREAD_UPDATED` with the full thread.
- Do not change `updated_at`. Context updates must not move chats in the list.

### OpenCode

In the `message.updated` branch, when `role == "assistant"`, parse `info.tokens`.

Use `tokens.total` when it is a positive integer. Otherwise sum `input`, `output`, `reasoning`, `cache.read`, and `cache.write`. Call `set_thread_context_usage` with `size: None`.

The frontend supplies the model limit for OpenCode from the selected `AgentModel.contextWindow`. The backend stores only the used count.

Extract the parser into a small function so it can be unit tested:

```rust
fn opencode_context_usage(tokens: &Value) -> Option<AgentContextUsage>
```

### Codex

Add a `thread/tokenUsage/updated` branch to `handle_codex_notification`.

Read `params.tokenUsage.last.totalTokens` as `used`. Read `params.tokenUsage.modelContextWindow` as `size`. Call `set_thread_context_usage`. Do not use `tokenUsage.total`, which accumulates across turns.

Extract the parser for tests:

```rust
fn codex_context_usage(token_usage: &Value) -> Option<AgentContextUsage>
```

### ACP

Add a `usage_update` branch to `handle_acp_notification`.

Read `used` and `size` from the update object. Call `set_thread_context_usage`. `size` is optional in the helper but required by the ACP payload.

Extract the parser for tests:

```rust
fn acp_context_usage(update: &Value) -> Option<AgentContextUsage>
```

### Reset rules

- `agent_thread_set_provider`: set `context_usage = None` with the other provider resets.
- `agent_thread_create`: starts with `None`.
- `agent_thread_set_model`: keep the current usage. A model change does not reset the native session.
- Old threads: load as `None` through serde default.

## Frontend

### Types

In `src/lib/agents/types.ts` add:

```ts
export type AgentContextUsage = {
  used: number;
  size?: number;
};
```

Add `contextUsage?: AgentContextUsage` to `AgentThread`. Add `contextWindow?: number` to `AgentModel`.

### Selected model and context size

In `AgentConversation`, resolve the selected model entry from `models` and `modelKey`. Fall back to `thread.model` when `modelKey` is empty. Pass to `AgentComposer`:

- `contextUsage={thread.contextUsage}`
- `contextWindow={thread.contextUsage?.size ?? selectedModelEntry?.contextWindow}`

The backend size wins when present. The model metadata provides the OpenCode fallback.

### Composer rendering

Add `contextUsage` and `contextWindow` props to `AgentComposer`.

Render the line as a direct child of `.agents-composer`, immediately after the closing tag of `.agents-composer-box`. This puts it under the chat input box as requested.

Use this display logic:

- Both values known: `Context {used} / {size} ({percent}%)`.
- Used known, size unknown: `{used} tokens in context`.
- No usage: render nothing.

Format compact counts with one decimal place for thousands and millions. Examples: `999`, `12.4k`, `1.2m`. Put exact counts in `title` and `aria-label`, for example `Context: 12,436 of 258,000 tokens, 5 percent`.

Add class `agents-context-usage` with muted color, small font, left alignment, and a small top margin. Reuse `var(--app-muted)` and existing font settings. Do not add a new color value.

## Implementation phases

1. Add `AgentContextUsage`, the `AgentThread.context_usage` field, and the `AgentModel.context_window` field. Update all construction sites and fixtures.
2. Add the three parser functions and unit tests for each.
3. Add `set_thread_context_usage` and wire the OpenCode, Codex, and ACP event branches.
4. Clear usage in `agent_thread_set_provider`.
5. Parse `model.limit.context` in `opencode::extract_models`.
6. Add frontend types, selected model metadata, composer props, display formatting, and CSS.
7. Run verification and update the graph.

## Risks and mitigations

- OpenCode token meaning can change between versions. Prefer `tokens.total` and sum known fields as a fallback. Cover both paths with tests.
- Codex `tokenUsage.total` is cumulative and would grow past the model limit. Use `tokenUsage.last` only.
- Usage events can repeat during a turn. The equality guard prevents redundant writes and events.
- Writing `updated_at` would reorder chats on every token update. The helper leaves it unchanged.
- A provider switch with an empty new session must not show the old count. Clear usage in `agent_thread_set_provider`.
- ACP servers may omit `size` in nonstandard payloads. The frontend falls back to the selected model when available.
- Persisting usage writes the thread index during a run. The writes are small and guarded, but a token event per assistant message is expected.
- The usage line adds no live region. This prevents screen readers from announcing every token change.

## Test and verification plan

Rust unit tests:

- OpenCode parser uses `tokens.total` when present.
- OpenCode parser sums fields when `total` is absent.
- OpenCode parser returns `None` for empty or zero token data.
- Codex parser reads `last.totalTokens` and `modelContextWindow` and ignores `total`.
- ACP parser reads `used` and `size`.
- Usage helper ignores zero values and duplicate updates. Test the pure comparison logic if the AppHandle makes the full helper hard to exercise.

Commands:

```sh
(cd src-tauri && cargo test)
(cd src-tauri && cargo fmt)
(cd src-tauri && cargo clippy)
npm run build
```

`npm run build` currently has a pre-existing unrelated TypeScript error at `src/components/BuildWizard.tsx:528`. Confirm it is unchanged on the base branch and do not fix it in this work.

Manual checks:

1. Start Arc with an OpenCode provider. Send a message. Confirm the usage line appears under the composer and increases after the response.
2. Switch the chat to an ACP provider such as Antigravity or Cursor. Confirm usage clears. Send a message. Confirm usage and percent appear.
3. Switch back to OpenCode. Confirm usage clears, then repopulates after a response.
4. Restart Arc. Reopen the chat. Confirm the last usage persists.
5. Confirm usage updates do not move the chat in the sidebar.
6. If Codex is available, run one turn and confirm the usage line includes the model context window.

After code changes, run:

```sh
graphify update .
```

## Assumptions and unresolved decisions

- Current context usage is the metric. Cumulative totals and cost are out of scope.
- OpenCode model limits come from `/config/providers`. If the provider omits `limit.context`, the UI shows used tokens without a percent.
- The usage line sits below the composer box, not inside the toolbar. This matches "under the chat box" and avoids crowding composer controls.
- Model changes keep the current usage because the provider session persists.
- ACP `usage_update` is the only ACP usage source. Older servers that do not send it show no line.
