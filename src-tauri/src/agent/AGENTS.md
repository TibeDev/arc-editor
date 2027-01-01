# Agents backend (`src-tauri/src/agent/`)

Rust owns all Agents state. Read this before changing anything in this folder. Adding or changing a provider: load `.claude/skills/arc-agent-provider/SKILL.md`. Adding a command: load `.claude/skills/arc-tauri-command/SKILL.md`.

## State and persistence

- `AgentManager` owns projects, threads, runs, transcripts, approvals, questions, subagents, and the provider process. Do not put agent projects, threads, or messages in settings or `localStorage`.
- Data lives under `$APPDATA/dev.arc.ide/agent/` as JSON indexes plus per-thread JSONL.
- Streamed deltas update the in-memory item and go through `AgentStore::stream_item`: emits are throttled to one per 50 ms per item (a ticker thread sends the final state), and an item record is written at most once per second plus on run end, provider disconnect, and app exit.
- Every `agent://item-updated` goes through `events::emit_item`, which adds `threadId` to the item payload so clients can route it to its chat. `agent://thread-deleted` (`{ threadId, projectId }`) fires when a chat is deleted or its project removed.
- `manager/ledger.rs` owns every transcript write and its update events. Providers call ledger operations; only the ledger touches `AgentRecord` and `agent::events::*` directly. Persistence failures are logged without prompt content.
- Item records skip `fsync`; run, approval, question, and subagent records sync. Transcripts with more than 3 item records per unique item are compacted on load.
- Provider switching works in one chat: Arc clears the native session and sends a bounded handoff on the next send. Terminal providers still require a new chat.
- `repair_all` strips the Windows verbatim prefix from stored project and worktree paths and merges projects that become duplicates. Canonicalize with `dunce::canonicalize` only.

## Manager layout (`manager/`)

- `mod.rs`: `AgentManager`, `AgentState`, `ProviderRuntime`, `RuntimeCommon`, `blocking`. Commands are re-exported here, so `generate_handler!` and `src-tauri/src/remote/rpc.rs` use `agent::manager::<command>`.
- `state.rs` (lookups, `fold_records`, `save_*`, `purge_thread`), `folders.rs` (folder commands and sidebar order), `repair.rs`, `worktree.rs`, `terminal.rs` (terminal providers and their commands), `commands.rs` (project, thread, send, interrupt, approval, question, reconcile commands), `tool_server.rs` (built-in `arc_preview` visual MCP server), `lifecycle.rs` (detect, start, stop, restart, `mark_*_down`), `models.rs` (model cache and catalog commands), `ledger.rs` (transcript writes and updates), `runs.rs`, `items.rs`, `subagents.rs`, `questions.rs`.
- `manager/runtime/opencode.rs`, `manager/runtime/codex.rs`, `manager/runtime/acp.rs`: each protocol's start, send, interrupt, and reader handlers. `manager/runtime/provider.rs` maps OpenCode 2.x, Codex, and ACP frames to `ProviderEvent`, and `reduce` applies them. `manager/runtime/mod.rs` holds the runtime generation counter.
- Tests sit beside their module; shared fixtures are in `test_support.rs`, transcript fixtures in `src-tauri/fixtures/agent/`, and golden snapshots in `manager/golden.rs`.

## Providers

- OpenCode, Codex, Claude, Cursor, Grok, Antigravity, Muse Code, and Pi run behind one manager. One provider process runs at a time.
- `opencode.rs` speaks the OpenCode 1.x legacy `/session` surface and the 2.x `/api` surface. `provider_process.rs` accepts `>=1.19.5, <3.0.0`, loopback, Basic auth. On the 2.x surface, directory scoping uses the `location[directory]` deep-object query parameter; the legacy `directory` key is only for 1.x.
- `jsonrpc.rs` is the shared stdio JSON-RPC client (`StdioClient`, `read_loop`). Codex ids are numbers on the wire, ACP ids strings.
- `codex.rs` speaks the Codex `app-server` JSON-RPC protocol over stdio.
- `acp.rs` speaks ACP v1 JSON-RPC over stdio. `acp_launch` in `manager/runtime/acp.rs` resolves each ACP driver through `catalog.rs`: `claude-agent-acp`, `cursor-agent acp`, `grok agent stdio`, `agy acp`, `muse acp` with `MUSE_EXPERIMENTAL_ACP=on`, `pi-acp` (also requires `pi`).
- Global binaries win; Claude, Grok, and Pi fall back to `npx --yes --prefer-offline <package>`. ACP providers need their own CLI login; the `npx` fallbacks also need Node.
- `acp::spawn` does not run `--version`; the ACP version comes from `agentInfo.version` in the `initialize` response. OpenCode and Codex `--version` probes time out after 5 s.
- Startup and handshake errors append the provider's last redacted stderr line (`StderrTail`). Never log the buffer.
- Supervised mode maps to native provider approvals. It is not a sandbox.

## Binary resolution (`toolpath.rs`)

- Provider binaries resolve through `find_executable` (pure core `find_in_dirs`).
- Windows: only `PATHEXT` extensions for a bare name, never the extensionless npm `sh` shim; then the process `PATH`, the registry user and machine `Path`, and known install directories (npm, pnpm, bun, opencode, scoop, WinGet links). A configured path without an extension gets the same `PATHEXT` resolution.
- Unix: adds the login-shell `PATH` (captured once at startup with `$SHELL -ilc`, then `-lc`, 5 s timeout, parsed between markers, never logged) and known user tool dirs that exist (`~/.local/bin`, `~/.bun/bin`, `~/.npm-global/bin`, mise shims, `/opt/homebrew/bin`).
- `tool_path()` joins the same dirs with the process `PATH` first; `process::external_command` and the PTY shell set it as the child `PATH`. `refresh_tool_path()` re-captures it. macOS terminals start the shell with `-il`.
- `process::prepare_command` sets `CREATE_NO_WINDOW` on Windows. `.cmd` shims must receive only simple arguments; Rust std rejects batch arguments it cannot escape.

## Detection and installs

- `catalog.rs` is the one table of binaries, npx packages, helper binaries, ACP args and env, docs links, login hints, and per-OS install commands (`recipe_for(driver, os)`).
- `agent_provider_detect(refresh)` runs on the blocking pool, does file lookups only, and reports `installed`, `npx`, `missing`, or `missingDependency`, plus the install command and the Node.js command when npm is missing. `refresh` re-captures the tool `PATH` first.
- Arc does not run install commands. Antigravity and Muse Code are manual (docs link only).
- The remote RPC exposes `agent_provider_detect` read-only (no refresh). It is in the plugin `api.invoke` denylist.

## Terminal providers

- FreePi (`freepi`, `free-pi-cli`) and Freebuff (`freebuff`) are terminal providers. `provider_kind` in `manager/terminal.rs` returns `"terminal"` for them and `AgentProviderInstance.kind` carries it to the UI. Rust refuses to start, send to, or hand off to them.
- `agent_terminal_launch` returns the session id (`agent-terminal:<thread-id>`, plus `:<n>` after a restart), cwd, and shell-quoted command (`--continue` once the chat has items), and records a first-launch `info` item. `agent_terminal_session` reads or advances the generation because closed terminal ids cannot be reused.
- Both commands are desktop-only and must stay out of the remote RPC allowlist.

## Plugin-owned chats and MCP servers

- `manager/mcp.rs` owns `agent_thread_create_owned`, `agent_thread_set_instructions`, `agent_thread_mcp_set`, and `agent_thread_mcp_clear`. All four are desktop-only, stay out of the remote RPC allowlist, and are in the plugin `api.invoke` denylist (plugins use `api.agents`).
- Owned chats (`AgentThread.owner`) are memory-only: the threads index skips them, `AgentStore::set_ephemeral` drops their transcript writes, `agent_thread_list` hides them, `events::emit` does not broadcast their thread updates, and they raise no notifications. They skip the empty-chat rule and the worktree and do not count toward either. `AgentThread.instructions` is prepended to every provider payload by `with_instructions`, never to the transcript.
- `AgentState.thread_mcp` holds per-chat MCP servers with their bearer headers in memory only; nothing writes them to thread JSON or logs. At most 8 http servers per chat.
- ACP sends them with the new session; Codex as a `config` override when a thread starts or resumes; OpenCode through its runtime MCP add endpoint (2.x experimental PUT scoped with `location[directory]`, 1.x POST with `directory`) per directory, tracked in `opencode_mcp_applied` and reset on provider start. A provider that rejects them still runs the chat and gets an `info` item.

## Visual replies

- `AgentItem.kind` includes `visual` (HTML in `text`, optional title in `name`). No schema migration; visuals stay ordinary transcript items.
- `manager/tool_server.rs` runs a token-protected loopback Streamable HTTP MCP server named `arc_preview` for the app lifetime. It speaks Streamable HTTP JSON-RPC (`initialize`, the `initialized` notification, tool listing, and tool calls) for `render_html(title?, html)`; HTML is capped at 1 MiB. The tool description documents the injected theme-aware visual kit. Tool calls append items through `manager/ledger.rs`, so persistence and `agent://item-updated` events match normal items.
- On protocol-provider sends the manager mints/re-activates a per-thread bearer token mapped to the active run and injects `arc_preview` alongside `thread_mcp` for OpenCode, Codex, and ACP; tokens never persist or log. Tokens are revoked when the run ends, while the chat keeps its provider-session token string so reused Codex/ACP sessions keep working. Terminal providers never receive MCP. Raw provider tool rows for `arc_preview` names are suppressed in provider reduction and kept out of transcript items; provider fixtures cover OpenCode, Codex, and ACP.
- `agent_html_render_prefs_set` stores the desktop Agents setting in `AgentState.html_render_data`, default false. When enabled, every protocol send prepends an instruction through `mcp::with_preferences` telling the agent to present data as HTML visuals using `render_html` or an `html render` fence and the injected kit classes.

## Model cache

- `models.json` under the agent data dir (mode `0600`) stores each provider's last model list with its version and binary. Written when a running provider returns models, dropped when the provider starts with a different version.
- `agent_model_list` serves the cache for a provider that is not running (at most one probe spawn per provider when no entry exists). `agent_model_cache` prefills the UI.
- OpenCode 2.x returns its first list at once and emits `agent://models-updated` when the list settles.
- Model, catalog, and provider start and restart commands run in `spawn_blocking`.

## Subagents, questions, worktrees

- Rust owns subagent rows in `AgentState` and persists `AgentRecord::Subagent` plus child items with `AgentItem.subagentId`. `agent_subagent_open` returns a read-only child transcript.
- Child events update subagent state and items only. They must not finish the parent run, change parent context usage, or clear parent tool state. Provider disconnect marks running children `unknown`.
- OpenCode, Codex, and ACP form elicitation all answer through `agent_question_respond`; ACP advertises form elicitation only. Secret answers are never persisted or emitted.
- After the first chat in a Git project, new chats get a detached `git worktree` under `$APPDATA/dev.arc.ide/agent/worktrees/<thread-id>`. Provider `cwd` uses it when it exists. Deleting the chat or removing the project force-removes it. The first chat keeps the main project path.
- On Windows `git worktree add` runs with `-c core.longpaths=true`; a failure logs only the redacted last stderr line. When a job object could not be created, stopping a process runs `taskkill /T /F /PID` before the ToolHelp walk.

## Notifications

- `notify.rs` gates one notification per finished main run: `completed` or `failed`, never `stopped` or subagents, and silent while the focused window shows that chat. Desktop uses `tauri-plugin-notification`. Network delivery runs off the `AgentState` mutex.

## Logging

- Provider steps log `[agent] event=timing step=<resolve|version|spawn|initialize|session_new|models|detect> driver=<d> ms=<n>` without arguments, prompts, or env values.
- Keep prompts, passwords, tokens, and environment values out of logs and JSON files.

## Arc Mobile parity

After a feature or fix here that changes agent events, RPC-visible shapes, question or approval types, or provider behavior the remote UI shows, ask the user before ending the turn whether arc-mobile needs the same change. Load `.claude/skills/arc-mobile-parity/SKILL.md`.

## Verify

`cd src-tauri && cargo fmt --check && cargo clippy --all-targets -- -D warnings && cargo test`, or `npm run verify`.
