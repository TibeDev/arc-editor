---
status: done
updated: 2026-12-04
---

> Archived 2026-12-04 after checking the code. The code is the source of truth; this plan is history.

> Later change: commit 670f39e removed the automatic install terminal. Arc shows the install command with Copy and an install-guide link and never runs it (`ProviderInstallDialog.tsx`). Do not rebuild the install terminal from this plan.

# Agents providers: cross-platform detection, guided install, faster models, Windows/macOS fixes

Saved copy after approval: `plans/agents-provider-install-and-cross-platform.md`.

## Goal

1. Every Agents provider (OpenCode, Codex, Claude, Cursor, Grok, Antigravity, Muse Code, Pi, FreePi, Freebuff) is detected the same way on Linux, Windows, and macOS, and the Agents tab shows whether each one is installed.
2. When a provider is missing, Arc offers to install it. When Arc can't install it, Arc shows the exact command for the user's OS with a Copy button.
3. Model lists appear quickly: cached models show up immediately, and the startup and spawn costs behind slow loads are removed.
4. Windows and macOS bugs in the Agents tab that don't happen on Arch are fixed.

User-visible behavior: Settings → AI and the provider/model picker show an "Not installed" state for missing providers. Picking or starting a missing provider opens an "Install <Provider>?" dialog with the command for this OS. "Install" runs it in an embedded Arc terminal, so the user sees the output and can answer `sudo` or login prompts. When the command exits, Arc re-detects. "Copy command" and a docs link are always there. Manual-only providers show only Copy and the docs link.

## Scope and non-goals

In scope: provider detection and PATH resolution, the install flow (desktop), model loading speed, cross-platform bugs in `src-tauri/src/agent/`, `src/lib/agents/`, `src/components/agents/`, and the PTY shell env used by agent terminal panes.

Non-goals: WSL-hosted providers; installing Node.js itself (Arc shows the Node command/link when npm is missing); auto-updating providers; logging users in to providers (Arc shows the login hint only); running installs from the remote/mobile UI (it shows the command only, because installs are desktop-only like `agent_terminal_launch`).

## Current-project findings

Already fixed by `plans/windows-agent-providers.md` (do not redo): PATHEXT-only lookup on Windows (`find_executable`, `lib.rs:120`), registry `Path` + known install dirs (`windows_path`, `lib.rs:238`), `CREATE_NO_WINDOW` (`process.rs:31`), `dunce` canonical paths, `loadCatalog` surfacing model errors.

Still open:

1. **No detection exists.** `seed_providers` (`manager.rs:282`) always lists all 10 providers. Missing binaries only surface as an error string from `resolve_binary` (`provider_process.rs:31`) when the user starts the provider. There is no "installed" state anywhere in the UI.
2. **Child processes don't get the PATH that Arc used to find them** (main cross-platform bug). `find_executable` searches extra dirs (Windows registry/known dirs; Unix login-shell fallback), but `external_command` (`lib.rs:470`) spawns children with Arc's own process `PATH`. npm shims are Node scripts: `#!/usr/bin/env node` on Unix, and on Windows `.cmd` files that call `node`. So:
   - macOS launched from Finder/Dock has `PATH=/usr/bin:/bin:/usr/sbin:/sbin`. `login_shell_lookup` finds `/opt/homebrew/bin/npx`, but the child fails with `env: node: No such file or directory`. This affects Claude, Grok, Pi, Codex/OpenCode via npm, FreePi, and Freebuff.
   - Windows: a provider found through the registry `Path` or `%APPDATA%\npm` while Arc's process `PATH` is stale (Node or the provider installed after login or while Arc was running) starts `cmd.exe`, which can't find `node`.
   - Linux: works on Omarchy because uwsm exports the full user env to GUI apps. That's why Arch looks fine.
3. **Login-shell lookup is weak and slow.** `login_shell_lookup` runs `$SHELL -lc "command -v X"` once per missing binary, with a 3 s timeout each. `-l` without `-i` skips `.zshrc`/`.bashrc`, where nvm, fnm, mise, and volta usually live. fish works but is slow to start. Detecting 10 providers this way could take 30 s.
4. **Pi's dependency isn't checked.** `acp_launch` "pi" (`manager.rs:3195`) always runs `npx --yes pi-acp`. `pi-acp` needs the `pi` binary on PATH (`npm i -g @earendil-works/pi-coding-agent`). Arc never checks for it, and it ignores a globally installed `pi-acp`.
5. **Agent terminal panes on macOS miss the Homebrew env.** `terminal.rs` starts `$SHELL -i` (not a login shell), and macOS Homebrew's `brew shellenv` lives in `.zprofile`. Combined with the Finder PATH, `free-pi-cli` and `freebuff` fail on macOS.

Causes of slow model loading (all verified in code):

- **S1, throwaway provider processes.** Picking a provider other than the running one in the composer calls `store.loadProviderModels` (`AgentConversation.tsx:128`) → `agent_model_list`. For a non-active provider that spawns a whole provider (`opencode_models_for_provider` / `acp_models_for_provider`, `manager.rs:3078`, `3092`), runs `initialize` + `session/new`, then kills it. Nothing is persisted, so this repeats on every app launch.
- **S2, the npx fallback.** Claude, Grok, and Pi run `npx --yes <pkg>` when no global binary exists. npx checks the registry on every launch. On Windows that also means `cmd.exe` → `node` startup and Defender scanning: several seconds before the agent even starts.
- **S3, a wasted `--version` spawn.** `acp::spawn` (`acp.rs:40`) and `codex::spawn` call `read_version` first. That's a whole extra process, run in sequence, with **no timeout** (`provider_process.rs:87`). For npx it even reports npm's version, not the agent's.
- **S4, ACP models need a real session.** Models only come from `session/new` (for Claude this starts a Claude Code session). The result is cached only in `AcpRuntime.models`, in memory.
- **S5, the UI waits on everything.** `loadCatalog` (`store.ts:294`) waits for `models`, `agents`, `commands`, and `skills` (`Promise.allSettled`) before rendering any of them. A slow `skills` call delays the model picker.
- **S6, OpenCode 2.x polling.** `opencode::models` (`opencode.rs:430`) polls `/api/model` until the count is stable, for up to 10 s.
- **S7, blocking work in async commands.** `agent_model_list` and friends are `async fn` doing blocking IO (ureq, `recv_timeout`, process spawn) on Tauri's async runtime workers. Four parallel catalog calls can block the IPC workers. This matters most on low-core Windows machines, where the whole UI stalls.
- **S8, the shell lookups from item 3** add up to 3 s per missing binary before the npx fallback even starts (Claude: `claude-agent-acp` lookup → login shell → `npx` lookup).

Other cross-platform bugs in the Agents tab:

- **B1.** `pathsFromUriList` (`AgentComposer.tsx:29`) drops plain Windows paths (`C:\...`) because it only keeps lines that start with `/`. `file://server/share/...` (UNC) loses its host.
- **B2.** The dirty-files guard compares `editorWorkspace === projectPath` exactly (`AgentConversation.tsx:209`). On Windows, case and `\`/`/` differences make it skip silently.
- **B3.** The Add project prompt placeholder is `/absolute/path/to/project` (`AgentsWorkspace.tsx:233`) on every OS.
- **B4.** `create_worktree` (`manager.rs:643`) fails silently on Windows for deep repos (MAX_PATH): the worktree lives under `%APPDATA%\dev.arc.ide\agent\worktrees\<uuid>\`. It needs `-c core.longpaths=true`, and the error should be logged (redacted).
- **B5.** The Windows Job Object is assigned after `spawn()` (`process.rs`). A `.cmd` → `node` grandchild can escape it and be orphaned. This gets worse with the S1 throwaway spawns. Removing S1 reduces it. Also add a `taskkill /T /F /PID` fallback in `stop` when the job is missing.
- **B6.** The Codex `clientInfo.version` is hardcoded to `"0.1.4"` (`manager.rs:1717`). Use `env!("CARGO_PKG_VERSION")`.
- **B7.** Doc drift: AGENTS.md says OpenCode `<2.0.0`, but `provider_process.rs` accepts 1.x and 2.x (`MAX_MAJOR = 3`). It also says the Claude command is `claude`, but the code runs `claude-agent-acp` or the npx adapter.
- **B8.** CI runs Rust tests on Windows but never on macOS. `cfg(target_os = "macos")` code is never compiled in CI.

## Architecture

### A. Shared tool environment (`src-tauri/src/lib.rs`, new `tool_env` section)

One source of truth for "where user tools live", used both for lookup and for every child process.

- `pub(crate) fn tool_path() -> OsString` returns the deduped union of: the process `PATH`; Windows: `windows_path::registry_path_dirs()` + `known_install_dirs()` (existing); Unix: the login-shell PATH captured once + known user dirs that exist (`~/.local/bin`, `~/.bun/bin`, `~/.opencode/bin`, `~/.npm-global/bin`, `~/.cargo/bin`, `~/.volta/bin`, `~/.local/share/mise/shims`, `~/.local/share/pnpm`, `~/Library/pnpm`, `/opt/homebrew/bin`, `/usr/local/bin`). Order: process PATH first, so user-visible behavior on Arch doesn't change.
- Login-shell capture (Unix): run once on a background thread at startup and cache it in `OnceLock<RwLock<Option<OsString>>>`. Command: `$SHELL -ilc 'printf "__ARC_PATH_BEGIN__%s__ARC_PATH_END__" "$PATH"'`. For fish, use `string join : $PATH` instead. Use stdin null, a 5 s timeout, and parse between the markers, so rc-file noise doesn't matter. If that fails, retry with `-lc`. A lookup that comes in before the capture finishes waits for it (bounded by the same timeout). Never log the output.
- `pub(crate) fn refresh_tool_path()` re-captures it (registry on Windows, shell on Unix). It runs after an install finishes and from a "Re-detect" button.
- `executable_search_dirs()` splits `tool_path()`. `login_shell_lookup` is deleted: one capture replaces the per-binary shell calls (fixes item 3 and S8).
- `external_command()` sets `PATH` to `tool_path()` on the `Command` (fixes item 2). `terminal.rs` sets the same `PATH` on the PTY `CommandBuilder`, and on macOS starts the shell as a login shell (`-il`) (fixes item 5).
- Pure helpers stay testable: `merge_path_dirs(process, extra, case_insensitive)` and `parse_marked_path(output)`, with unit tests in `lib.rs` `test_support`.

### B. Provider catalog and detection (`src-tauri/src/agent/catalog.rs`, new)

A static table, one entry per driver, replaces the scattered binary names:

```
ProviderRecipe {
  driver, binaries: &[&str] (in preference order), npx_package: Option<&str>,
  requires: &[&str] (e.g. Pi needs "pi"), install: per-OS InstallStep list,
  docs_url, login_hint
}
```

Install recipes (verified Dec 2026; re-check the docs links during implementation):

| Driver | Detect | Install (auto) | Notes |
| --- | --- | --- | --- |
| opencode | `opencode` | `npm i -g opencode-ai` (all OS) | login via `opencode auth login` |
| codex | `codex` | `npm i -g @openai/codex` | login via `codex login` |
| claude | `claude-agent-acp`, else npx | `npm i -g @agentclientprotocol/claude-agent-acp` | needs Claude Code sign-in; hint only |
| cursor | `cursor-agent` | Unix: `curl https://cursor.com/install -fsS \| bash`; Windows: `powershell -NoProfile -Command "irm 'https://cursor.com/install?win32=true' \| iex"` | vendor script; confirm dialog shows the URL |
| grok | `grok`, else npx | `npm i -g @xai-official/grok` | |
| antigravity | `agy` | manual (official installer, Homebrew cask, or winget) | docs: antigravity.google/docs/cli/install; then `agy acp --login` |
| muse-code | `muse` | manual (Meta installer, beta) | show the docs link only; Muse isn't open source and its installer URL isn't confirmed |
| pi | `pi-acp`, else npx; requires `pi` | `npm i -g @earendil-works/pi-coding-agent pi-acp` | |
| freepi | `free-pi-cli` | `npm i -g free-pi-cli` | terminal provider |
| freebuff | `freebuff` | `npm i -g freebuff` | terminal provider |

npm-based recipes require `npm`. If `npm` isn't found, the dialog shows the Node step first: Windows `winget install OpenJS.NodeJS.LTS`, macOS `brew install node`, Arch `sudo pacman -S nodejs npm`, otherwise https://nodejs.org. Then it re-detects.

Commands:

- `agent_provider_detect(refresh: bool) -> Vec<ProviderAvailability>` runs on `spawn_blocking`, does file lookups only (no `--version` spawns, so it's fast), and is cached in `AgentState`. `ProviderAvailability { providerId, status: "installed" | "npx" | "missing" | "missingDependency", binaryPath?, missing: Vec<String>, install: { command: String, auto: bool, shell: "sh" | "powershell" | "cmd" }?, docsUrl, loginHint? }`. A configured `binary_path` counts as installed when it resolves.
- `agent_provider_install_command(provider_id) -> AgentTerminalLaunch`-like `{ sessionId, cwd: home, command }`. The command comes only from the static table, never from frontend input, so the frontend can't make Arc run arbitrary text. The session id is `agent-install:<driver>:<n>`. Desktop-only: keep both this and detect's install field out of the remote RPC allowlist (the remote UI gets `install.command` read-only through detect).
- Add `agent_provider_detect` and `agent_provider_install_command` to the plugin `api.invoke` denylist (`src/lib/pluginInvoke.ts`) and `PLUGIN_API.md`, so plugins can't trigger installs.
- `acp_launch` and the terminal providers resolve through the catalog: `binaries` first, then `npx_package`, so a global `pi-acp` is used when present (fixes item 4). The Pi start error names the missing `pi` binary.

### C. Install UX (frontend)

- `src/lib/agents/api.ts` + `store.ts`: `availability` state, `detectProviders(refresh)` called in `ensureLoaded` (non-blocking) and on window focus while Agents is visible (debounced, `refresh=false`).
- New `src/components/agents/ProviderInstallDialog.tsx`. Use existing `src/ui` primitives and the Arc dialog styling (read `DESIGN_SYSTEM.md` first). It shows the provider, what will run (the exact command, code-font), the login hint, Install (only when `auto` and the host supports terminals), Copy command, and Open docs. Install runs `TerminalView` inside the dialog with the returned session. When the PTY exits, call `refresh_tool_path` + `detectProviders(true)`, then show success or "still not found", with a hint to restart Arc on Windows if the registry PATH changed.
- `AgentsHost` (`host.tsx`) gets an optional `renderInstallTerminal`. `DesktopAgentsWorkspace.tsx` provides it. The remote SPA omits it, so its dialog shows Copy only.
- Triggers: (a) picking a `missing`/`missingDependency` provider in `AgentModelPicker` / the composer provider list; (b) `store.startProvider` / `send` failing with a "not found" error (map the error to the provider and open the dialog instead of only showing the red error); (c) a "Not installed · Install" badge plus button on each card in Settings → AI (`SettingsPanel.tsx:903`). `npx` status shows a subtle "Runs via npx · Install for faster start" hint.
- `AgentModelPicker`: missing providers stay listed (dimmed, with an "Install" label) rather than hidden, so users can discover them.

### D. Model loading speed

1. **Persistent model cache (S1, S4).** `src-tauri/src/agent/store.rs` gets `models.json` under the agent data dir: `{ providerId: { version, binary, fetchedAt, models } }`, mode 0600 like the other files. `agent_model_list` returns the cache immediately for a non-active provider when one exists (no spawn). It refreshes the cache whenever the provider is running (Codex `model/list`, OpenCode `models`, ACP `session/new` results via `cache_acp_models`). New `agent_model_cache() -> Record<providerId, AgentModel[]>` is called in `ensureLoaded` to fill `modelsByProvider` at once. Concurrent probe spawns for the same provider are deduped with a per-provider in-flight guard.
2. **Render models first (S5).** `loadCatalog` sets `models`/`modelsByProvider` as soon as that promise resolves. Agents, commands, and skills fill in independently.
3. **Drop the extra version spawn (S3).** ACP: skip `read_version` and take `agentInfo.version` from the `initialize` response (fallback `"ACP"`). OpenCode/Codex: give `read_version` a 5 s timeout using the `try_wait` loop pattern already in `login_shell_lookup`. Kill on timeout.
4. **Prefer global binaries over npx (S2)** through the catalog order, plus the install hint. For the remaining npx path, add `--prefer-offline` so a cached package skips the registry round trip. npx still fetches when the package isn't cached.
5. **Off the async runtime (S7).** Wrap the blocking bodies of `agent_model_list`, `agent_agent_list`, `agent_command_list`, `agent_skill_list`, `agent_provider_start`/`restart`, and `agent_provider_detect` in `tauri::async_runtime::spawn_blocking`.
6. **OpenCode 2.x (S6).** Return the first non-empty list right away. Keep polling in the background and push a refreshed list through a new `agent://models-updated` event (and the cache), instead of blocking up to 10 s.
7. **Instrument first.** Add `[agent] event=timing step=<resolve|version|spawn|initialize|session_new|models> driver=<d> ms=<n>` eprintln lines (no args, prompts, or env) to confirm each cause on Windows before and after.

### E. Cross-platform fixes

- B1: `pathsFromUriList` accepts `^[A-Za-z]:[\\/]` and `\\\\server\\share` lines and maps `file://host/share/x` to `\\host\share\x`. Add `src/lib/agents/paths.ts` with `normalizePathForCompare` (lowercase on Windows, `\` → `/`, trim trailing separator) plus Vitest tests.
- B2: use `normalizePathForCompare` for the dirty-files guard and any other project/workspace equality in agents UI.
- B3: OS-specific placeholder via the host (`C:\path\to\project` on Windows).
- B4: on Windows, pass `-c core.longpaths=true` to `git worktree add`, and log a redacted failure line.
- B5: Windows `stop` falls back to `taskkill /T /F /PID <pid>` when the job assignment failed.
- B6: `clientInfo.version` from `env!("CARGO_PKG_VERSION")`.
- B7: update AGENTS.md (OpenCode range, Claude adapter command, the new catalog, install commands, the denylist).
- B8: add a `macos-latest` job to `.github/workflows/ci.yml` mirroring the Windows job (clippy + cargo test), with actions pinned to the same SHAs.

## Implementation phases (in order)

1. Instrumentation (D7) and the shared tool env (A), with tests. This fixes the macOS/Windows "found but won't start" bug on its own.
2. Provider catalog + `agent_provider_detect` (B), with `acp_launch` and the terminal providers routed through it, and Rust tests for recipe selection per OS (pure function `recipe_for(driver, os)`) and detection with temp dirs (`find_in_dirs`).
3. Install command + dialog + triggers (C), the denylist, and the remote read-only path.
4. Model speed (D1–D6).
5. Cross-platform fixes (E) and docs (AGENTS.md, PLUGIN_API.md).

## Risks and mitigations

- **Running vendor shell scripts (Cursor).** Always behind an explicit confirm that shows the full command and URL. Never run automatically. Commands come only from the static Rust table.
- **`npm i -g` needs root on system Node (pacman nodejs).** The install runs in a visible PTY, so `npm` fails with EACCES visibly. The dialog notes that you can use `sudo` or a user-level Node (mise/nvm). Arc never runs `sudo` itself.
- **Interactive login shell side effects** (rc files printing or prompting). Stdin is null, the timeout is 5 s, output is parsed between markers, and Arc falls back to `-lc` and then to the process PATH.
- **PATH order changes behavior on Arch.** The process PATH stays first, and extra dirs are only appended.
- **A stale model cache** shows removed models. It's refreshed whenever the provider runs, and keyed by binary version, so it's dropped on version change.
- **Windows PATH changes after install** may still need an Arc restart in rare cases. The registry re-read covers the common case, and the dialog says so if detection still fails.

## Test and verification plan

- `(cd src-tauri && cargo fmt --check && cargo clippy --all-targets -- -D warnings && cargo test)`: new tests for `merge_path_dirs`, `parse_marked_path` (incl. fish and noisy rc output), `recipe_for` per OS, catalog-based detection (installed / npx / missing / missingDependency with temp dirs), the model cache round-trip, and ACP version from `initialize`.
- `npm test` (Vitest): `paths.ts` normalization and URI-list parsing (Windows, UNC, POSIX); store tests for `loadCatalog` rendering models before skills, and cache prefill.
- `npm run check:ui`, `npm run build`, `graphify update .`.
- Manual on Arch (`npm run tauri dev`): every installed provider shows installed; temporarily rename `~/.local/bin/freebuff` → it shows missing → Install dialog → install in terminal → re-detects. Switching providers in the composer shows models instantly the second time and after an app restart. The timing log shows no `version` step for ACP.
- Manual on Windows (release build from CI, launched from the Start menu): with Node installed after login, OpenCode/Codex/Claude start; a missing provider shows the dialog with the PowerShell/npm command; the install runs in the embedded terminal (cmd); drag-dropping a file from Explorer attaches it; the dirty-files guard triggers; a Git project in a deep path creates a worktree; stopping a provider leaves no `node.exe`/`opencode.exe` (Task Manager); compare timing logs before and after.
- macOS: CI compile + tests only (no hardware). Ask a tester to launch from Finder and start Claude via npm, which is the case item 2 fixes.

Acceptance: detection matches `which`/`where` for every provider on all three OSes; no provider that is installed shows "missing"; a missing provider never results in only a raw error string; a second model-picker open for any provider shows models without spawning a process (verified by the timing log); all CI jobs pass, including the new macOS job.

## Assumptions and open decisions

- Assumed: installs run in a visible embedded terminal, not silently in the background. That's needed for `sudo`, vendor prompts, and trust.
- Assumed: Antigravity and Muse Code stay manual-only (docs link + command where official). Their installers are app/beta installers that Arc shouldn't drive.
- The Muse Code install command isn't confirmed against Meta's official docs. Show the docs link only until it is.

Sources: [Cursor CLI install](https://cursor.com/docs/cli/installation), [Antigravity CLI install](https://antigravity.google/docs/cli/install), [Antigravity ACP](https://antigravity.google/docs/cli/acp.md), [pi-acp](https://github.com/svkozak/pi-acp), [Freebuff README](https://raw.githubusercontent.com/CodebuffAI/codebuff/main/README.md), [Muse Code (Zed ACP registry)](https://zed.dev/acp/agent/muse-code).
