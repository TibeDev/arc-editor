---
status: done
updated: 2026-12-05
---

> Archived. The code is the source of truth; this plan is history.

# GitHub Issues tab in Remote and Arc Mobile

## Goal

The desktop Issues panel from `plans/github-issues-panel.md` also works in the Arc Remote web app and in Arc Mobile. Both get a fifth bottom-nav tab, list and grid views, repository and text filters, "Open on GitHub", and "Start chat" with the same quick actions. Chat seeding lands in the existing Agents conversation.

## Scope and non-goals

In scope:

- Make `src/components/IssuesPanel.tsx` work on both Tauri and WebSocket transports.
- Add `github_list_issues` and `github_issue_detail` to the remote RPC table.
- Add an Issues tab to `src/remote/RemoteApp.tsx`.
- Port the panel, issue helpers, and seed handoff to Arc Mobile.
- Give Arc Mobile the same fifth tab and 5-column bottom nav.
- Keep clone and trust flows working through the remote host.

Out of scope:

- New issue actions: assign, label, close, comment.
- Offline caching or a server-side issues index.
- A folder picker in remote or mobile. The browser and mobile shell have no Tauri dialog.
- Desktop UI changes beyond the prop refactor.

## Findings

Verified on 2026-12-05 against `feature/github-issues-panel` in `arc-editor` and clean `dev-branch` in `arc-mobile`.

- `src/components/IssuesPanel.tsx` imports `@tauri-apps/api/core`, `@tauri-apps/plugin-dialog`, and `@tauri-apps/plugin-opener` at lines 2-4. Remote must not import `@tauri-apps/*` (`src/remote/AGENTS.md:5`, `oxlint.config.ts:102-128`).
- The panel calls `invoke("github_list_issues")` at line 92, `invoke("github_list_repos")` at line 137, and `invoke("github_issue_detail")` at line 258. All three can use `src/lib/transport.ts`, which both desktop and remote install.
- `src-tauri/src/github.rs` already has `github_list_issues(repo, page, per_page)` at line 926 and `github_issue_detail(repo, number)` at line 993. Both are registered as desktop commands in `src-tauri/src/lib.rs:255-256`.
- `src-tauri/src/remote/rpc.rs` has no issue methods in `METHODS` (`rpc.rs:682-888`). `github_list_repos` is the model: `NoArgs`, scope `READ`, `blocking(crate::github_list_repos)` at `rpc.rs:665-667` and `:873-877`.
- `src/remote/RemoteApp.tsx` hard-codes tabs at line 24, title and subtitle at 211-224, content at 486-506, and the nav at 508-555. CSS `.remote-bottom-nav` uses `repeat(4, minmax(0, 1fr))` at `src/remote/RemoteApp.css:187`.
- The shared `AgentsWorkspace` already accepts `issueChatSeed` and `onIssueChatSeedHandled` in this branch. Remote renders that same component, so only `RemoteApp` state and props are missing.
- `browserAgentsHost.cloneProject` (`src/components/agents/host.tsx:45-48`) calls RPC `github_clone_repo`, refreshes projects, selects the project, and returns `AgentProject`. Remote RPC `github_clone_repo` returns an `AgentProject` from workspace root (`rpc.rs:668-672`, `:894-911`), unlike the desktop command that returns a path.
- `agent_project_set_trust` is already remote `ADMIN` (`rpc.rs:340-354`, `:718-722`), so `ensureProjectTrusted` works in remote and mobile.
- `agent_project_pick` is intentionally absent from remote (`rpc.rs:952-962`), so the panel cannot use `agentsApi.pickProject()` in shared code.
- Arc Mobile uses its own React UI, not the remote SPA. Tabs are at `app/src/remote/RemoteApp.tsx:42`, nav at 489-535, content at 369-488, and the 4-column CSS at `app/src/remote/RemoteApp.css:232`.
- Arc Mobile has no `IssuesPanel`, `githubIssues.ts`, issue types, or issue API methods. Its `createThreadFor` returns `void` (`app/src/lib/agents/store.ts:447`), and its composer has no `initialText` prop.
- Arc Mobile has no test script. Its check is `cd app && npm run build` (`tsc -b && vite build`).

## Decisions

- Keep one shared panel at `src/components/IssuesPanel.tsx` for desktop and remote. It uses `invoke` from `src/lib/transport.ts`, never `@tauri-apps/*`.
- Move platform behavior to props:
  - `openExternal(url)`: required. Desktop passes `openUrl` from `@tauri-apps/plugin-opener`; remote passes `agentsHost.openExternalUrl`.
  - `pickFolder?()`: optional. Desktop passes a plugin-dialog directory picker; remote and mobile omit it, which hides the "Use existing folder" option.
  - `cloneProject?(repo)`: optional. Desktop wraps `agentsApi.pickProject()` plus `agentsApi.githubCloneRepo()` plus `store.addProject()`; remote and mobile pass the host `cloneProject`, which already adds and selects the project.
- Desktop keeps its current behavior through wrappers in `src/App.tsx`. Shared code has no Tauri imports.
- Add both issue methods to remote RPC with scope `READ`; reuse the existing Rust functions. Issue reads do not touch local project paths, so no path gate is needed.
- Remote Issues tab uses `workspace={session.workspace ?? ""}` for project matching, `agentsHost.cloneProject`, `agentsHost.openExternalUrl`, and no folder picker.
- Arc Mobile copies `IssuesPanel.tsx`, `IssuesPanel.css`, and `src/lib/githubIssues.ts`. Relative imports match after copying to `app/src/components/` and `app/src/lib/`. Mirror the desktop seed handoff in the mobile Agents files.
- Both remote and mobile bottom navs become 5 columns. Wide remote sidebar is unchanged.

## Phases

### Phase 1: transport-agnostic Issues panel

Files: `src/components/IssuesPanel.tsx`, `src/components/IssuesPanel.css`, `src/App.tsx`.

1. Replace the `@tauri-apps/api/core` import with `invoke` from `../lib/transport`.
2. Replace `@tauri-apps/plugin-opener` `openUrl` with an `openExternal` prop. Wrap the call in the existing try/catch and error message.
3. Replace `@tauri-apps/plugin-dialog` with an optional `pickFolder` prop. Show "Use existing folder" only when it is present.
4. Replace the clone branch with an optional `cloneProject` prop. Show "Clone repository" only when it is present.
5. Keep `store`, `showArcDialog`, `ensureProjectTrusted`, cache, paging, filters, view toggle, and `onStartChat` behavior unchanged.
6. In `src/App.tsx`, pass wrappers:
   - `openExternal={(url) => void openUrl(url)}` using `@tauri-apps/plugin-opener`.
   - `pickFolder={async () => { ... open dialog directory ... }}` using `@tauri-apps/plugin-dialog`.
   - `cloneProject={async (repo) => { const parent = await agentsApi.pickProject(); if (!parent) return null; const path = await agentsApi.githubCloneRepo(repo, parent); return store.addProject(path); }}`.
7. Confirm `npm run verify:fast` and the desktop preview `?preview=issues` still type-check.

### Phase 2: remote RPC

Files: `src-tauri/src/remote/rpc.rs`, `src-tauri/src/remote/AGENTS.md`, `docs/decisions/0011-github-issues-via-gh-cli.md`.

1. Add camelCase `Deserialize` arg structs:
   - `ListIssuesArgs { repo: Option<String>, page: u32, per_page: u32 }`
   - `IssueDetailArgs { repo: String, number: u64 }`
2. Add `rpc_github_list_issues` and `rpc_github_issue_detail` that call `blocking(crate::github_list_issues)` and `blocking(crate::github_issue_detail)` inside `value(...)`.
3. Add both to `METHODS` with `READ`, after the existing GitHub entries.
4. Update the RPC tests to assert both methods exist with `READ` scope.
5. Update `src-tauri/src/remote/AGENTS.md` and ADR 0011 so they no longer say the issue commands stay out of remote RPC.
6. Run `cargo fmt --check` and `cargo test remote::rpc --lib`.

### Phase 3: remote Issues tab

Files: `src/remote/RemoteApp.tsx`, `src/remote/RemoteApp.css`.

1. Extend the tab union with `"issues"`.
2. Import `IssuesPanel` and the `IssueChatSeed` type.
3. Add `issueChatSeed` state and a `showIssues` helper. `onStartChat` sets the seed and calls `showAgents`.
4. Add an Issues topbar title and subtitle.
5. Render `IssuesPanel` when `tab === "issues"` with:
   - `workspace={session.workspace ?? ""}`
   - `onStartChat={...}`
   - `openExternal={agentsHost.openExternalUrl}`
   - `cloneProject={agentsHost.cloneProject}`
   - no `pickFolder`
6. Pass `issueChatSeed` and `onIssueChatSeedHandled` to `AgentsWorkspace`.
7. Add an Issues button to the nav using the `CircleDot` icon.
8. Change `.remote-bottom-nav` to `repeat(5, minmax(0, 1fr))`.
9. Run `npm run verify:fast` and `npm run build:remote`.

### Phase 4: Arc Mobile copies and seeding

Files in `arc-mobile`: `app/src/components/IssuesPanel.tsx`, `app/src/components/IssuesPanel.css`, `app/src/lib/githubIssues.ts`, `app/src/lib/agents/types.ts`, `app/src/lib/agents/store.ts`, `app/src/components/agents/AgentsWorkspace.tsx`, `AgentConversation.tsx`, `AgentComposer.tsx`, `app/src/remote/RemoteApp.tsx`, `app/src/remote/RemoteApp.css`.

1. Copy `IssuesPanel.tsx`, `IssuesPanel.css`, and `githubIssues.ts` from the refactored desktop files. Adjust only import paths if needed; relative imports should already match the mobile tree.
2. Add `IssueChatSeed` to mobile `types.ts`.
3. Make mobile `createThreadFor` return `Promise<string | null>` and return `thread.id`. Keep existing callers working.
4. Mirror the desktop seed props, effect, and `conversationSeed` handoff in mobile `AgentsWorkspace.tsx`.
5. Mirror `initialText`, `autoSend`, and `onSeedApplied` in mobile `AgentConversation.tsx`, and `initialText` in mobile `AgentComposer.tsx`.
6. Add `"issues"` to the mobile tab union, title and subtitle, content branch, nav button, and seed state in `app/src/remote/RemoteApp.tsx`.
7. Change mobile `.remote-bottom-nav` to `repeat(5, minmax(0, 1fr))`.
8. Use the mobile Agents host clone and external-open functions. Omit the folder picker.
9. Update the arc-mobile plan docs that list the bottom-nav tabs.
10. Run `cd app && npm run build`.

### Phase 5: docs and close-out

1. Update `plans/github-issues-panel.md` only if needed; do not rewrite history.
2. Update the arc-editor README or remote docs if they list tabs.
3. Fill this plan's Outcome, set `status: done`, and move it to `plans/archive/` after both repos build.
4. Report changes, verification, and any runtime checks still missing.

## Verification

Arc editor:

```sh
npm run verify:fast
npm run build:remote
cargo fmt --check
cargo test remote::rpc --lib
```

Arc Mobile:

```sh
cd /home/tibevdb/Documents/Apps/arc-mobile/app
npm run build
```

Acceptance:

- Desktop Issues panel behaves as before.
- Remote build contains no `@tauri-apps/*` import and the RPC scope test passes.
- Remote and mobile each show five tabs and an Issues tab.
- Remote and mobile can list issues, open an issue URL, clone a missing repo through the host, and start a seeded Agents chat.
- Mobile and remote hide the folder option instead of showing a broken picker.
- No new dependencies.

## Outcome

Landed on `feature/github-issues-remote` in both repos.

- Arc editor commit `b5a7ab9`: `IssuesPanel` is transport-agnostic with `openExternal`, optional `pickFolder`, and optional `cloneProject` props. Desktop wrappers stay in `App.tsx`. Remote RPC adds `github_list_issues` and `github_issue_detail` at `READ`. Remote gets an Issues tab, five-column bottom nav, and Agents seed wiring. Docs and ADR 0011 updated.
- Arc Mobile commit `23ac4aa`: copied `IssuesPanel`, its CSS, and `githubIssues.ts`. Added `IssueChatSeed`, id-returning `createThreadFor`, the same Agents seed handoff, an Issues tab, five-column bottom nav, and plan doc updates.
- Remote mobile host has no folder picker, so both non-desktop surfaces hide that option.
- Verification passed: `npm run verify:fast`, `npm run build:remote`, `cargo fmt --check`, `cargo test remote::rpc --lib`, and `cd app && npm run build` in arc-mobile.
- Not verified at runtime: live issue listing, clone, external link, and seeded chat against a real GitHub session. No visual UI check was requested or run.
- Both repos remain on their feature branches, unmerged and unpushed.
