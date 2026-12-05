---
status: done
updated: 2026-12-05
---

> Archived 2026-12-05. The code is the source of truth; this plan is history.

# Codebase quality overhaul

## Goal

Make Arc smaller, more direct, and safer to change, without changing what users see except where a finding is a real bug. Concretely:

1. Fix the correctness bugs the review found (thread delete leak, stale provider reader, missing `ui_status` on Codex/ACP crash, fail-open RPC scope, half-done plugin teardown).
2. Break `src-tauri/src/agent/manager.rs` (7,973 lines) into an `agent/manager/` module tree, then deepen it: one transcript ledger, one provider runtime seam, one typed provider event model.
3. Turn `src/lib/pluginRuntime.ts` (4,747 lines, one 2,100-line hook) into a plugin host module with a thin React hook.
4. Remove copy-pasted logic in the frontend and backend (path helpers, GitHub auth, remote status, JSON-RPC clients, atomic writers, process timeouts, settings validation).
5. Replace ESLint with Oxlint using `@cloudflare/oxlint-config`, with a passing baseline first and one commit per rule after that.
6. Add tests at each new interface so the refactors are provable: approval and question lifecycles, provider adapters (golden transcripts), RPC dispatch, `loadSettings`, the agents store reducers, plugin activation and teardown, split layout helpers.

## Scope and non-goals

In scope: `src-tauri/src/agent/`, `src-tauri/src/remote/rpc.rs`, `src-tauri/src/lib.rs`, shared Rust helpers, `src/lib/pluginRuntime.ts`, `src/lib/monacoPlugins.ts`, `src/lib/agents/store.ts`, `src/lib/settings.ts`, `src/components/{SettingsPanel,RemotePanel,GithubPanel,BuildWizard}.tsx`, `src/components/agents/{AgentsWorkspace,DesktopAgentsWorkspace}.tsx`, `src/styles/styles.css`, lint tooling (`eslint.config.js`, `scripts/check-lint.mjs`, `scripts/verify.mjs`, CI).

Non-goals:

- Do not split the `App()` body or add a router or state library (ADR 0002, ADR 0003). Moving self-contained top-level helpers out of `App.tsx` is allowed; moving `EditorPane`/`SplitContainer` needs the owner's explicit yes first.
- No visual redesign. The only visible changes are bug fixes and the settings-copy consolidation in Phase 5, which needs screenshot checks.
- No wire-format changes to agent events or RPC unless the phase says so and the arc-mobile parity question has been answered.
- No mass reformatting. Style-only lint rules with thousands of hits (`curly`, `array-type`) stay off unless the owner decides otherwise.
- The preview server rewrite onto axum (`preview.rs`) is noted but out of scope.

## Findings

Verified on 2026-12-05 at `dev-branch` `a282459`. Line numbers will drift once work starts; re-locate symbols by name.

### Correctness bugs (verified by reading the code)

- **Thread delete keeps stale ACP requests.** `agent_thread_delete` (`manager.rs` around 1479) collects `approval_ids` from `state.approvals` *before* removing that thread's approvals, so `state.acp_requests.retain(|id, _| approval_ids.contains(id))` keeps everything. `agent_project_remove` (around 1005–1061) purges a different set of maps (skips `subagents`, `subagent_parent`, `acp_sessions`) and neither cleans `codex_requests`/`codex_questions`. Both delete the JSONL file and mutate memory before `save_threads`/`save_projects`; if the index write fails, the transcript is already gone.
- **A dead Codex/ACP reader can tear down the new runtime.** `mark_codex_down` (around 1970) and `mark_acp_down` (around 3477) call `state.codex.take()` / `state.acp.take()` with no identity check, then `child.wait()` while holding the `AgentState` mutex. `stop_provider` kills the child but never joins the reader. On a fast restart with the same driver, the old reader's EOF can take the new runtime and block every agent command. `mark_provider_down` (OpenCode, around 6169) does check the port. Timing-dependent; not reproduced.
- **Codex/ACP crash leaves threads "working".** The "end all active runs" logic exists four times (`mark_codex_down`, `mark_acp_down`, `mark_provider_down`, `stop_provider`, plus the OpenCode tail of `agent_thread_interrupt`). Only the OpenCode copy sets `ui_status = "error"`; `stop_provider` sets `"idle"`; Codex and ACP never touch `ui_status` until `recovery.rs` repairs it at next start. `stop_provider` also has a dead second loop (around 4741–4747) and `let _ = runtime.reader;` (4708, 4740) does nothing.
- **Approval status drifts per provider.** Codex and OpenCode raise approvals through `set_thread_ui` (bumps `updated_at`, no `THREAD_UPDATED` emit). ACP sets `ui_status` inline and emits `THREAD_UPDATED` but does not bump `updated_at`. The sidebar "needs input" state depends on the provider.
- **RPC scope fails open.** `scope_for` in `src-tauri/src/remote/rpc.rs:14-41` ends with `_ => "agents:operate"`. A new admin method that is not listed silently gets operate scope. ADR 0006 says every RPC checks its scope.
- **Codex has no `fail_pending`.** After a Codex crash, in-flight requests wait for the full 30 s timeout (`codex.rs` vs `acp.rs`).
- **Plugin activation failure path leaks.** `pluginRuntime.ts` has three teardown copies: disable/replace (around 1053–1078), activation failure (around 2697–2703), unmount (around 2708–2723). The failure path does not clear `timers` or `workers` and skips `deactivateHandlers`.
- **Agents focus resync swallows errors.** `AgentsWorkspace.tsx:176-193` wraps the resync in an empty `catch {}`; only `agentsApi.reconcile()` can throw there, and that error disappears.
- **Settings load does not validate most fields.** `loadSettings` (`src/lib/settings.ts:353-453`) checks about 25 of 56 fields; `fontSize`, `lineHeight`, `tabSize`, `terminalFontSize`, `terminalScrollback`, `terminalPadding`, the `glass*Transparency` fields and `terminalCursorStyle` pass through from `localStorage` unchecked. Bounds are duplicated: zoom `0.5..2` in `settings.ts`, `SettingsPanel.tsx:848` and `App.tsx:4508-4525`; sidebar `200..520` in `settings.ts` and `AgentsWorkspace.tsx:24`; font size `8..32` in `SettingsPanel.tsx` and `App.tsx`.
- **`hasMessages` means two things.** Rust `thread_has_messages` is "any item"; TS `threadHasMessages` in `src/lib/agents/store.ts` is "any user item" for non-terminal providers.
- **Windows URI decoding differs.** `uriToPath` (`pluginRuntime.ts` around 3623) handles Windows drive letters; `pathFromUri` (`monacoPlugins.ts` around 179) does not.

### Structure

- `manager.rs`: 218 functions; 13 of the 21 functions clippy flags as too long. Largest: `apply_event` (OpenCode SSE, about 363 lines, around 6656), `handle_codex_request` (231), `handle_acp_notification` (222), `agent_thread_send` (196), `handle_codex_notification` (189), `codex_send` (188), `acp_send` (177). Rough split: Codex protocol 1883–3221, ACP 3222–4660, OpenCode events 6380–7030, tests 7283–7973 (29 tests, none for approvals, questions, start/stop/switch).
- `AgentState` (`manager.rs:44-81`) holds `server`, `codex`, `acp` as three independent `Option`s plus 8 per-provider maps, although only one provider runs at a time. `CodexRuntime` and `AcpRuntime` are the same struct apart from `models`. Every command re-derives the live runtime with driver-string checks.
- Copy counts in `manager.rs`: `store.append_record(` ×22, `events::ITEM_UPDATED` ×14, `events::RUN_UPDATED` ×15, approval bookkeeping ×4, question bookkeeping ×3, `AgentRun {` built in 3 places, `opencode::Api::new(...)` rebuilt 7 times, `state.threads[index]` 89 times, clone-then-emit-`THREAD_UPDATED` 27 times, poisoned-lock recovery 23 times (61 crate-wide), `let _ =` 92 times (27 swallow `append_record`, 19 swallow `save_threads`), 112 status string literals.
- Event model written three times: `opencode.rs:855` `V2Bridge::translate` (278 lines) turns OpenCode 2.x JSON into fake 1.x JSON that `apply_event` re-parses; Codex and ACP have their own reducers; `apply_subagent_event` duplicates the parent reducer. Three question parsers: `opencode::form_questions`, `parse_acp_elicitation`, `parse_questions`.
- `codex.rs` (167 lines) and `acp.rs` (273) are the same JSON-RPC stdio client twice; `codex_reader`/`acp_reader` are identical loops.
- Remote RPC: `generate_handler!` in `lib.rs:863-981` registers about 111 commands. `rpc.rs::dispatch` (137–379) has 41 hand-written arms that re-decode camelCase params (`arg_str(&params, "threadId")`). `remote/events.rs` keeps a copy of the event-name list from `agent/events.rs`. Each remote agent command is written in five places. `rpc.rs` has one test. `rpc.rs:77` duplicates `manager.rs` `blocking`.
- Shared Rust helpers in the wrong place or duplicated: four temp-file-and-rename writers (`remote/config.rs:22` `write_private_file` is the good one; `push/store.rs:156`, `agent/store.rs:256`, `agent/store.rs:357`); process timeout and kill-tree logic in `github.rs:85,144`, `provider_process.rs:53,85`, `plugin/process.rs:455-510`, `lib.rs:470-510`; `now_millis` twice plus `now_ms`; MIME tables in `preview.rs:605` and `remote/server.rs:508`; hand-built empty gitignore in `preview.rs:703` and `watcher.rs:51` (`Gitignore::empty()` exists).
- `lib.rs` (1,297 lines): lines 120–633 are executable and tool-PATH resolution, 680–776 command environment helpers, 965–1001 a GTK pinch-zoom block inside `setup`.
- `pluginRuntime.ts`: `usePluginRuntime` spans 918–3017; the `PluginApi` object literal (about 1364–2700) is a closure inside a `useEffect`. About 35 module-level registries; the hook writes `pluginHostActions`, `pluginNotifier`, `activeWorkspace` during render (937–942). Event listeners exist twice (ref and module map). `active.disposables.push(dispose)` pattern ×49; liveness guard ×10; 8 separate contribution `setX(filter)` calls on disable. No test file.
- Two language-feature pipelines: `pluginRuntime.ts:3197-3470` (own location model, polling `waitForPluginEditor`, quick-pick) and `monacoPlugins.ts:510-847`; `App.tsx:962-969` overrides F12, Shift+F12, F2, Ctrl+. and Ctrl+Shift+Space to use the custom one.
- Frontend duplication: `matchGlob` byte-identical in `monacoPlugins.ts:152-172` and `pluginRuntime.ts:3629-3651`; `extensionOf` three times with different results for `Makefile` (`App.tsx:384`, `pluginRuntime.ts:3527`, `remote/files/FileBrowser.tsx:93`); basename/parent helpers four times; GitHub device-code sign-in in `GithubPanel.tsx:199-253` and `DesktopAgentsWorkspace.tsx:68-108`; remote status mutation boilerplate seven times across `SettingsPanel.tsx:646-702` and `RemotePanel.tsx:51-97`; six hand-rolled upserts in `store.ts:155-283` with an `as unknown as T` cast (245–246) and a double `setState` in `upsertItem`; `ensureLoaded` awaits three independent loads in sequence.
- `BuildWizard.tsx`: 11 `target === ...` sites, nested ternaries at 164, 244–247, 354–360, 658–666, three parallel answer states.
- `SettingsPanel.tsx` (1,076 lines): `SETTINGS_INDEX` (157–211) and the JSX rows retype the same labels; they have drifted (`agentCli`).
- `styles.css`: about 33 ThemeMaker/colour-picker rules (938–1390) that belong in `ThemeMaker.css`; selectors redefined in the same file (`.theme-picker-done` ×3, `.theme-color-group`, `.editor-host`, `.file-icon`).

### Slop counts

- Frontend: no `as any`, one `: any` (`monacoPlugins.ts:524`), 8 `as unknown as`, about 110 `as Foo` casts (81 in `pluginRuntime.ts`), 7 untyped `payload as {...}` event casts, 65 bare `catch {`, 14 copies of the same teardown comment, 16 inline `instanceof Error ? e.message : String(e)`, 5 `void x;` used to silence unused values. Comment slop is low.
- Rust: unwrap discipline is good (7 non-test `.unwrap()`, all guarded). Problems are structural: 415 `.clone()` and 92 `let _ =` in `manager.rs`.
- knip: 19 unused exports and 34 unused exported types; all are over-exported, none is dead. Keep the `Plugin*` types that `PLUGIN_API.md` documents.

### Oxlint dry run

`@cloudflare/oxlint-config@0.2.0` with `oxlint` 1.x and `tsrs` (type-aware) over `src scripts e2e`, run from a scratch directory without touching the repo: 2,722 findings over 55 rules. Biggest: `eslint(curly)` 1,318, `typescript(array-type)` 437, `typescript(no-unsafe-type-assertion)` 154, `quality(no-unknown-returns)` 72, `unicorn(prefer-string-replace-all)` 71, `import(consistent-type-specifier-style)` 67, `react(button-has-type)` 62, `unicorn(catch-error-name)` 51. High-signal ones that may be bugs: `typescript(await-thenable)` 28 (all `pluginRuntime.ts`), `typescript(no-misused-promises)` 3 (`App.tsx`), `typescript(no-floating-promises)` 1 (`RemoteApp.tsx:52`), `react(set-state-in-effect)` 27, `react(purity)` 5, `react(immutability)` 1 (`App.tsx` around 2762), `react(globals)` 3 (the render-time global writes above), `eslint(no-empty)` 2, `eslint(eqeqeq)` 14. Worst files: `pluginRuntime.ts` 829, `App.tsx` 514, `monacoPlugins.ts` 201.

The current ESLint setup has things the preset does not cover and the migration must carry: `react-hooks` rules, jsx-a11y recommended as warnings, the custom `arc/icon-button-name` rule, folder-scoped `no-restricted-imports` for `src/components/agents/` and `src/remote/`, node globals for `scripts/`, `e2e/`, configs. `scripts/check-lint.mjs` is a warnings ratchet built on the ESLint Node API with `scripts/lint-baseline.json` (75 warnings, mostly jsx-a11y and `exhaustive-deps`). The preset needs Node 22.18+ for `oxlint.config.ts` and depends on a `tsrs` beta.

## Decisions

Owner approved implementation on 2026-12-05 ("fix everything"). Open choices resolved with the recommendations below: approval status uses the union behaviour; `curly`, `array-type`, `numeric-separators-style`, `prefer-string-raw` stay off; `EditorPane`/`SplitContainer` stay in `App.tsx`; no wire-format changes (Phase 4 step 8 deferred, RPC error strings kept), so arc-mobile needs no change unless a phase reports otherwise. Work lands on branch `refactor/quality-overhaul`, one or more local commits per phase, nothing pushed.

- **Order: fix bugs and lay the lint baseline first, then move code, then deepen, then lint rules, then slop.** Bug fixes are small and independent. The lint baseline is a guardrail during refactors. Rule-by-rule lint fixes wait until after the large moves so they are not redone. A final deslop pass runs on each branch diff.
- **`manager.rs` gets a mechanical split before any behaviour work.** A zero-behaviour move into `agent/manager/` makes every later diff reviewable. Rejected: deepening in place; the diffs would be unreadable.
- **One `ProviderRuntime` enum instead of a trait object.** Three known adapters, one live at a time, closed set: an enum keeps exhaustive matching and needs no `dyn`. The ledger's event sink *is* a trait, because it has two real adapters (Tauri `AppHandle` and a recording sink in tests).
- **Approval status: pick one behaviour on purpose.** Recommended: the ledger bumps `updated_at` and emits `THREAD_UPDATED` for every provider (the union of today's two behaviours). Owner confirms.
- **RPC scope has no default.** Every remote method declares its scope; an unlisted method is rejected. Keep `Missing parameter: x` error strings unchanged unless the arc-mobile parity question says otherwise.
- **Oxlint replaces ESLint fully if the custom rule ports.** Port `arc/icon-button-name` through Oxlint's JS plugin support. If JS plugins cannot run it, keep a minimal ESLint config that runs only that rule and the jsx-a11y warnings ratchet, and record why. Carry the folder-scoped `no-restricted-imports` as Oxlint overrides. Keep `tsc -b` as a separate verify step.
- **Recommended keep-off rules:** `eslint(curly)` and `typescript(array-type)` (style churn of 1,755 lines against a codebase that uses single-line `if`), `unicorn(numeric-separators-style)`, `unicorn(prefer-string-raw)`. Each gets a reason comment in the config. The owner can override.
- **`App.tsx`:** move only top-level self-contained helpers (split layout, plugin shortcuts, file helpers). `EditorPane` and `SplitContainer` stay unless the owner says to move them.
- **New Rust status enums keep the wire format** through `#[serde(rename_all = "kebab-case")]`, so no arc-mobile change.

## Phases

Each phase is one feature branch off `dev-branch` and one PR (Phase 2 and Phase 6 together form the Oxlint migration PR series). Before each PR: `npm run verify`, the `/thermo-nuclear-code-quality-review` pass on the diff, then `/deslop` on the diff, then the `arc-invariants-reviewer` subagent. For anything touching `src/components/agents/`, `src/lib/agents/`, `src/remote/`, `src/ui/`, `src-tauri/src/agent/` or `src-tauri/src/remote/`, run the arc-mobile parity check (`.claude/skills/arc-mobile-parity/SKILL.md`) and ask the user.

### Phase 1: Correctness fixes (small, each with a test)

1. `purge_thread(state, id) -> Purged { worktree, native_session }` in `manager.rs`, used by `agent_thread_delete` and `agent_project_remove`. Removes runs, items, loaded flag, ACP session, approvals and their `acp_requests`/`codex_requests`, questions and their `codex_questions`, subagents and `subagent_parent`. Save indexes first, then delete files. Test: delete a thread with a pending ACP approval; assert `acp_requests` is empty.
2. Runtime generation: give each started runtime a monotonically increasing id, pass it to its reader thread, and make `mark_codex_down`/`mark_acp_down` return early on mismatch. Do not `child.wait()` while holding the `AgentState` mutex. Test the guard as a pure function.
3. `end_active_runs(app, state, filter, status, error, ui_status, notify)` used by the four "end all runs" sites and `finish_run`. Codex/ACP disconnect now set `ui_status = "error"`. Delete the dead loop in `stop_provider` and the no-op `let _ = runtime.reader;`. Test: running thread, call the disconnect path, assert run `failed` and ui `error`.
4. `CodexClient::fail_pending` on reader EOF (same as ACP).
5. `scope_for` rejects unknown methods; list every method in `dispatch` explicitly. Add a test that iterates the dispatch method list and asserts each has a scope.
6. Plugin teardown: one `teardownActivePlugin(active, { shutdown })` in `pluginRuntime.ts` used by disable/replace, activation failure and unmount. Behaviour change (intended): failed activations now clear timers and workers and run deactivate handlers.
7. `AgentsWorkspace.tsx` focus resync becomes `store.resync()` in `src/lib/agents/store.ts`, reporting reconcile errors through `fail()`. Parity question applies.

Done when: each fix has a test (Rust `#[cfg(test)]` or Vitest), `npm run verify` passes.

### Phase 2: Oxlint baseline (migrate-oxlint-config, steps 1–3)

1. Run `npm run lint` and record the baseline.
2. `npm install -D @cloudflare/oxlint-config oxlint@^1.94.0 tsrs@^7.1.0-beta.tsrs2`. Create `oxlint.config.ts` extending the preset, with `env` and `ignorePatterns` from the preset plus the current ignores (`dist/**`, `src-tauri/**`, `test-results/**`, `playwright-report/**`, `src/remote/public/**`).
3. Carry forward: react-hooks rules, jsx-a11y as warnings, `arc/icon-button-name` (JS plugin), the two `no-restricted-imports` overrides, node env for `scripts/`, `e2e/`, configs.
4. Turn every newly failing rule `'off'` in the project config (55 rules at last count). Add scoped overrides where a matching override re-enables a rule.
5. Rewrite `scripts/check-lint.mjs` to run `oxlint -f json` and keep the warnings ratchet (`--update` refuses increases). Regenerate `scripts/lint-baseline.json`. Update `scripts/verify.mjs`, the `lint` script, `.githooks/pre-commit` if needed, and CI. Confirm CI Node is 22.18+ on Linux, Windows and macOS.
6. Remove ESLint dependencies and `eslint.config.js` only if every carried rule works in Oxlint; otherwise keep the minimal ESLint fallback described in Decisions.
7. Update `AGENTS.md` (Commands section) and `CLAUDE.md` hooks note if the lint command changes.
8. One commit: dependencies, config, lint command, CI. Lint passes.

Done when: `npm run verify` passes on all three CI platforms with Oxlint as the lint step and no rule fixes yet.

### Phase 3: Rust mechanical moves (zero behaviour change)

1. Split `manager.rs` into `agent/manager/` following this layout (move, do not rewrite):
   - `mod.rs`: `AgentManager`, `lock`, `model_probe`, `new`, `flush_transcripts`, `spawn_stream_ticker`, `AgentState`.
   - `state.rs`: `fold_records`, `trim_items`, `ensure_thread_loaded`, `thread_has_messages`, `save_*`, lookups (`thread_index`, `active_run_id`, `project_path`, `thread_working_path`, `project_trusted`, `provider_for_thread`, `active_driver`), `purge_thread`.
   - `repair.rs`: `simplify_stored_path`, `normalize_stored_paths`, `repair_all`.
   - `worktree.rs`: `create_worktree`, `remove_worktree`.
   - `terminal.rs`: `provider_kind` through `resolve_start_provider`, terminal launch and session functions.
   - `commands.rs`: the Tauri commands for projects, threads, send, interrupt, approval, question, reconcile.
   - `lifecycle.rs`: `provider_status`, `status_payload`, detect/start/stop/restart, the three `mark_*_down`.
   - `models.rs`: model cache helpers, `codex_models`, `acp_models`, `agent_model_cache`, `model_list`, `probe_models`, `spawn_model_settle`, catalog lists, `opencode_api`.
   - `runs.rs`: `finish_run`, `fail_run`, `end_active_runs`, `set_thread_ui`, handoff helpers, context-usage parsers.
   - `items.rs`: text delta and part item helpers.
   - `subagents.rs`: subagent summaries, upsert, status, child item helpers.
   - `questions.rs`: approval/question resolve, `parse_questions`, `expire_question`, secret checks, answer validation, ACP elicitation parsing.
   - `runtime/opencode.rs`, `runtime/codex.rs`, `runtime/acp.rs`: each protocol's start, send, interrupt, reader handlers.
   - Tests move beside their modules.
   Keep `pub(crate)` names that `lib.rs` and `remote/rpc.rs` use, so `generate_handler!` and `dispatch` do not change.
2. Move `lib.rs:120-633` to `toolpath.rs` and `lib.rs:680-776` to `process.rs`; move the GTK pinch-zoom block to `linux_webview::install(app)` and use `Rc<Cell<f64>>`.
3. Shared helpers: `MutexExt::lock_or_recover` (replace the 61 copies and the separate `lock` helpers), `fsutil::write_private_file` plus a streaming variant (port `push/store.rs`, `agent/store.rs` writers), `process::run_with_timeout` and `kill_tree` (port `github.rs`, `provider_process.rs`, `plugin/process.rs`, `lib.rs` shell capture; read pipes while waiting), one `now_millis`, one MIME table, `Gitignore::empty()`.
4. One `jsonrpc::StdioClient` (string ids, optional timeout, `fail_pending`) and one generic `read_loop` replacing `codex.rs`/`acp.rs` duplicates and the two reader loops.
5. Update `src-tauri/AGENTS.md` and `src-tauri/src/agent/AGENTS.md` paths.

Done when: `cargo fmt --check`, `cargo clippy --all-targets -- -D warnings`, `cargo test` pass; no RPC or event shape changed; `git diff --stat` for step 1 is moves only (review with `git diff -M`).

### Phase 4: Rust deepening

1. **Golden transcript tests first.** Record JSONL fixtures of provider frames for OpenCode 1.x, OpenCode 2.x, Codex and ACP (text stream, tool lifecycle, approval, question, subagent, error). A test helper feeds them through the current handlers into a recording event sink and snapshots the resulting `AgentItem`s, runs, approvals, questions and emitted event names.
2. **Event sink seam.** `trait EventSink { fn emit(&self, name: &str, payload: Value); }` with an `AppHandle` adapter and a `RecordingSink`. Thread it through the handlers instead of `&AppHandle` where only emitting is needed.
3. **Transcript ledger** (`agent/manager/ledger.rs`): owns runs, items, approvals, questions together with persistence and emits. Operations: `open_run`, `append_item`, `stream_item`, `request_approval`, `resolve_approval`, `request_question`, `resolve_question`, `finish_run`, `update_thread`. Every provider path calls these; only the ledger touches `AgentRecord` and `events::*`. Apply the approval-status decision. Persistence errors are logged (no prompt content) instead of `let _ =`. Keep `AgentStore::stream_item` throttling and event order. Lifecycle tests for approval and question in every provider.
4. **`ProviderRuntime` enum**: `OpenCode(OpenCodeRuntime) | Codex(CodexRuntime) | Acp(AcpRuntime)` with a shared `RuntimeCommon`; provider maps move inside their variant; methods `send`, `interrupt`, `respond_approval`, `respond_question`, `reject_question`, `models`, `shutdown`. `AgentState` gets `runtime: Option<ProviderRuntime>`; `active_provider`, `server`, `codex`, `acp` go away. `opencode::Api` is built once per runtime. Keep `provider_lock` and the rule that network calls run outside the `AgentState` mutex. Do one adapter per commit.
5. **Typed `ProviderEvent`**: internal enum (`RunStarted`, `RunEnded`, `TextDelta`, `ItemUpsert`, `ToolUpdate`, `ApprovalAsked`, `QuestionAsked`, `ContextUsage`, `SubagentStarted`, `SubagentUpdated`). Each adapter maps its frames to `(SessionRef, ProviderEvent)`; one `reduce(target, event)` applies them, with parent vs child as the target. Start with `V2Bridge` (best tests) and delete the 2.x-to-1.x JSON round trip. Then Codex, then ACP. Merge the three question parsers behind one `Question` model. Golden tests must stay green after every adapter.
6. **Status enums**: `RunStatus`, `UiStatus`, `Driver` (`is_acp()`, `kind()`) with kebab-case serde; replace `is_acp_driver`, `is_terminal_driver`, `provider_kind`, `driver == "codex"`.
7. **RPC table** (`remote/rpc.rs`): one entry per method with name, required scope and a `#[derive(Deserialize)] #[serde(rename_all = "camelCase")]` args struct, dispatching to the same inner function as the Tauri command. Keep custom arms (`github_clone_repo`, `agent_project_add` path gating) as explicit functions. Derive the forwarded event list from one `agent/events.rs` `ALL` const. Table-driven tests: every method has a scope, wrong param names fail, desktop-only commands are absent. Keep error strings; parity question applies.
8. **Agents mirror** (optional in this phase, needs parity answer): Rust sends authoritative `hasMessages` and subagent summaries in `thread-updated`/`subagent-updated`; `src/lib/agents/store.ts` stores them instead of deriving. Update `src/lib/agents/types.ts`, `src/dev/fixtures/`, and arc-mobile together.

Done when: golden and lifecycle tests pass; `manager` non-test code is around 5,000–5,500 lines (from about 7,280); no unannounced wire change; manual smoke test with OpenCode, Codex and one ACP provider (send, approve, answer a question, interrupt, restart provider, delete chat) on the desktop and through the remote SPA.

### Phase 5: Frontend

Low risk first:

1. `src/lib/githubAuth.ts`: `startGithubDeviceAuth({ cwd, onCode, onFailed })`, pure `parseGithubDeviceCode` and `stripAnsi`; used by `GithubPanel.tsx` and `DesktopAgentsWorkspace.tsx`. Unit tests.
2. `src/lib/paths.ts`: `extensionOf` (pick one meaning for extensionless names and check callers), `basename`, `parentPath`, `matchGlob`, `uriToPath` (Windows-aware), `pathToUri`, `isWindowsHost`. Replace the copies in `App.tsx`, `pluginRuntime.ts`, `monacoPlugins.ts`, `FileBrowser.tsx`, `AgentComposer.tsx`. Do not put it in mobile-copied `src/lib/agents/paths.ts`. Unit tests.
3. `src/lib/agents/store.ts`: `upsertById`, type `subagents` as `AgentSubagentSummary[]` to remove the cast, one `setState` in `upsertItem`, `Promise.all` in `ensureLoaded`. Reducer tests through fake transport events. Parity question.
4. `useRemoteStatus()` in `src/lib/remote.ts` (`{ status, busy, error, run(op) }`, loads once, listens to `REMOTE_CHANGED_EVENT`, `run` dispatches it); used by `SettingsPanel.tsx` and `RemotePanel.tsx`.
5. One `errorMessage(e)` helper replacing the 16 inline copies.

Then:

6. **Settings spec**: characterization tests for `loadSettings` first (legacy theme ids, `version < 3`, `version < 1` transparency, clamps). Then `SETTING_RULES` with `bool()`, `num(min, max)`, `oneOf([...])`, `str(max)`, `strArray()`, an explicit `migrate(stored)` step, and a loop. Use today's UI ranges as bounds. `SettingsPanel` sliders, `App.tsx` zoom/font keybindings and `AgentsWorkspace` sidebar read bounds from it. Follow `.claude/skills/arc-setting/SKILL.md`; no version bump unless defaults change.
7. **Plugin host**, after a Vitest that activates a fake plugin module and asserts timers, disposables and contributions are gone after disable:
   - `track(active, dispose)` and `isLive()` built once per plugin; `subscribeHostHandler` for the three MCP handlers.
   - `pluginHost.configure({ hostActions, notify, workspace })` from a `useLayoutEffect` instead of render-time global writes; one event listener map.
   - Move the API literal into `createPluginApi(plugin, active, deps)` in `src/lib/plugin/api.ts`, one namespace per commit.
   - Fold the 8 contribution arrays into one reducer keyed by kind, so disable is one dispatch.
   - End state: a non-React host module owns registries, activation and teardown; `usePluginRuntime` is a `useSyncExternalStore` wrapper.
   Follow `.claude/skills/arc-plugin-api/SKILL.md`; keep `api` identity, `window.dispatchEvent('arc:*')` mirroring and provider version bump order; keep `PLUGIN_API.md` in sync. Fix the 28 `await-thenable` hits here.
8. **One language pipeline**: palette commands and the `App.tsx` F12/Shift+F12/F2/Ctrl+./Ctrl+Shift+Space bindings run Monaco actions; register one `monaco.editor.registerEditorOpener` that calls `hostActions.openFile`; delete `pluginRuntime.ts:3197-3470` except workspace symbols if Monaco has no equivalent. Manual F12/F2/references smoke test with a builtin language plugin.
9. `BuildWizard.tsx`: one `TARGETS` table or a discriminated `answers` union. Walk all three targets manually.
10. `SettingsPanel.tsx`: rows read label and description from `SETTINGS_INDEX` by id. Load `.claude/skills/arc-ui/SKILL.md`; `npm run screenshots` and compare with `docs/design/screens/`.
11. `App.tsx` top-level helpers: split layout helpers and types to `src/lib/splitLayout.ts` with tests (the last two commits changed this untested code), plugin shortcut parsing to `src/lib/pluginShortcuts.ts`, `prettierFormat`/`makeTree`/`removeNestedEntries`/`contentFingerprint` to `src/lib/files.ts`. Update the `#region` list in `AGENTS.md`. Ask the owner before moving `EditorPane`/`SplitContainer`.
12. CSS: move ThemeMaker and colour-picker rules from `styles.css` to `ThemeMaker.css`, merge duplicate selectors, replace `#ffffff30` with a token. `npm run check:ui` and `npm run test:visual`.
13. Drop `export` from the 19 over-exported values knip lists (not the documented `Plugin*` types).

Done when: each step passes `npm run verify`; new tests exist for paths, githubAuth, store reducers, loadSettings, plugin teardown, splitLayout; screenshots match for steps 10 and 12; `pluginRuntime.ts` under about 3,000 lines with the activation effect under about 100 lines; `SettingsPanel.tsx` under 1,000 lines.

### Phase 6: Oxlint rule by rule (migrate-oxlint-config, "evaluate one rule per commit")

Remove one rule's temporary `'off'`, run lint, fix or keep off with a reason comment, commit config and fixes together, run tests when code changes. Suggested order:

1. Likely bugs: `typescript/await-thenable` (if not already fixed in Phase 5), `typescript/no-floating-promises`, `typescript/no-misused-promises` (set `checksVoidReturn: { attributes: false }` in a JSX override and catch rejections in handlers), `react/immutability`, `react/purity`, `react/globals`, `eslint/no-empty`, `eslint/eqeqeq`, `typescript/switch-exhaustiveness-check`, `typescript/require-array-sort-compare`, `typescript/unbound-method`, `eslint/no-useless-assignment`, `eslint/no-promise-executor-return`.
2. Type boundary: `typescript/no-unsafe-type-assertion`, `quality/no-unknown-returns`, `quality/no-unsafe-dictionary-type`, `quality/no-chained-type-assertions`, `typescript/no-unsafe-*`, `typescript/no-non-null-assertion`, `typescript/no-unnecessary-type-assertion`, `typescript/use-unknown-in-catch-callback-variable`, `typescript/no-explicit-any`. Many hits disappear after Phases 4–5; scope exceptions to the plugin boundary when needed.
3. React: `react/set-state-in-effect`, `react/refs`, `react-hooks/exhaustive-deps` (reconcile with the warnings ratchet), `react/button-has-type`, `react/no-unescaped-entities`.
4. Cheap mechanical: `import/consistent-type-specifier-style`, `typescript/consistent-type-imports`, `unicorn/prefer-string-replace-all`, `unicorn/catch-error-name`, `unicorn/consistent-function-scoping`, `unicorn/prefer-set-has`, `unicorn/prefer-at`, `eslint/prefer-const`, `eslint/no-useless-escape`, `eslint/no-console` (allow in `scripts/`), and the remaining small ones.
5. Decide and document keep-off rules (`eslint/curly`, `typescript/array-type`, `unicorn/numeric-separators-style`, `unicorn/prefer-string-raw`, `import/no-namespace` if Monaco namespace imports need it, `@nkzw/no-instanceof` if `instanceof Error` stays idiomatic).

Done when: no temporary `'off'` remains; every permanent `'off'` has a reason; the PR description lists disabled rules and why plus validation results; squash on merge.

### Phase 7: Final cleanup pass

Run `/deslop` on the full branch diff against `main`, then `/thermo-nuclear-code-quality-review` on the same diff, and fix the findings. Update `AGENTS.md` and nested `AGENTS.md` files for every moved module, `DESIGN_SYSTEM.md` if CSS ownership moved, and add ADRs for lasting decisions (ledger and provider runtime seam, RPC table with mandatory scope, Oxlint). Set this plan's Outcome and archive it.

## Verification

- `npm run verify` after every step (tsc, lint, vitest, check-ui, check-docs, both builds, bundle check, cargo fmt/clippy/test). CI on Linux, Windows, macOS.
- New tests named in each phase; they must fail before the bug fix in Phase 1 where practical.
- Golden transcript tests guard Phase 4; they must pass unchanged across every adapter commit.
- Manual: agents smoke test (Phase 4 done-when) on desktop and remote SPA; plugin enable/disable/reload with builtin plugins; F12/F2/references; Build wizard three targets; Settings and Remote panels; GitHub sign-in.
- `npm run screenshots` and `npm run test:visual` for Phase 5 steps 10 and 12.
- Subagents before each PR: `arc-invariants-reviewer`; `arc-ui-reviewer` for UI and CSS steps.
- Arc-mobile parity decision recorded for Phase 1 step 7, Phase 4 steps 7–8, Phase 5 step 3.

## Outcome

Landed as local commits on `refactor/quality-overhaul` (nothing pushed). Shipped:

- Phase 1 correctness fixes for thread delete, stale provider readers, Codex/ACP disconnect state, RPC scope, plugin teardown and remote reconcile.
- Phase 2 Oxlint migration with a warnings ratchet, then Phase 6 one-rule-at-a-time cleanup.
- Phase 3 Rust mechanical moves: `AgentManager` split, shared mutex/process/fs/MIME/JSON-RPC helpers, and nested agent docs.
- Phase 4 transcripts and seams: `EventSink`, golden JSONL transcripts for OpenCode 1.x/2.x, Codex and ACP, a transcript ledger, one `ProviderRuntime`, typed `ProviderEvent` adapters for all three providers, one question model, typed status enums, and the RPC scope table.
- Phase 5 frontend consolidation: shared GitHub auth, path helpers, error messages, remote status hook, settings spec, plugin host listener map, Monaco language actions, one Build wizard target table, settings rows from `SETTINGS_INDEX`, split/plugin/file helper modules, CSS ownership for ThemeMaker, and unused-export cleanup.
- Phase 7 docs: ADRs 0007-0010, updated agent and library `AGENTS.md` files, and a documented Oxlint exception set.
- Verification: `npm run verify` passes typecheck, lint, 47 frontend test files / 412 tests, UI and docs ratchets, both Vite builds, bundle check, Rust fmt/clippy and 187 Rust tests. Golden transcript tests stay green.

Changed from the plan:

- Manager non-test code is about 7,963 lines, not 5,000–5,500. Provider request maps still live in `AgentState`, and the three send paths retain provider-specific setup.
- `pluginRuntime.ts` remains about 4,600 lines. The activation effect is still React-owned and `createPluginApi` is not extracted, so Phase 5 step 7 is partial.
- `SettingsPanel.tsx` is 1,048 lines, just over the 1,000 target.
- `quality/no-unknown-returns`, `quality/no-unsafe-dictionary-type`, and `typescript/no-unsafe-type-assertion` stay off. Renderer code parses dynamic Tauri, plugin and provider payloads and validates values at each consumer instead of at every dictionary and return site.
- `unicorn/prefer-top-level-await` has one inline disable in `src/main.tsx`; the configured browser targets reject top-level await.

Not verified:

- The live agent smoke test (send, approve, answer, interrupt, restart, delete) needs configured OpenCode, Codex and ACP providers and was not run.
- `npm run test:visual` was not rerun because the six SettingsPanel baselines were already stale before this branch.
- Arc-mobile parity for the store, thread subagent type and shared settings limits is not confirmed.

Follow-ups:

- Finish the plugin host extraction and shrink `pluginRuntime.ts`.
- Decide whether to move provider maps into runtime variants and collapse the remaining send-path duplication.
- Run the live provider smoke test on desktop and the remote SPA.
- Apply the shared store and settings changes to Arc Mobile, or record that desktop-only behavior is intended.
