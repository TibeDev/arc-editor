---
status: draft
updated: 2026-12-05
---

# GitHub Issues panel

## Goal
- Add a new top-level **Issues** tab that lists open GitHub issues across the authenticated user's repositories.
- Let the user filter by repository, switch between list and grid layouts, and open any issue on GitHub.
- Let the user start an Agents chat from an issue in two ways:
  - prefill the composer with issue context, so the user writes the prompt;
  - run a quick action that sends a prepared prompt (fix, review, or plan).
- Keep opening and scrolling the panel fast even with thousands of issues.

## Scope and non-goals
In scope:
- A new `internal:issues` tab, toolbar button, and command-palette entry.
- Repository filter, local text filter, refresh, list/grid toggle.
- Lazy paged loading, on-demand issue body fetch, and an in-memory cache so the panel stays fast.
- Open issue URL in the system browser.
- Start chat in the matching Agents project; offer to clone the repository or pick an existing folder when no project matches.
- Quick prompt actions and a manual prefill action.

Non-goals:
- Creating, editing, closing, commenting on, or assigning issues.
- A full issue detail page or comment thread reader.
- Pull-request support; search results filtered to issues only.
- Closed issues, saved filters, notifications, or bulk actions.
- Remote SPA or Arc Mobile UI in this plan.
- New dependencies or a state library.

## Findings
Verified on 2026-12-05.

- The GitHub panel is lazy-loaded at `src/App.tsx:110` and mounts only while active at `src/App.tsx:1043-1047`. It calls Tauri commands directly and keeps a module-level cache (`src/components/GithubPanel.tsx:44-62`).
- Built-in tab keys are string constants at `src/App.tsx:154-160`. The open-panel pattern is `openGithubPanel` at `src/App.tsx:2495-2517`. Tab icon/title branches are at `src/App.tsx:974-1010`; toolbar item at `src/App.tsx:5485-5496`; command palette entry at `src/App.tsx:5158-5162`; empty-editor exclusion at `src/App.tsx:1089-1097`.
- GitHub data goes through the `gh` CLI; the frontend never handles a token. `github_list_repos` runs `gh repo list` (`src-tauri/src/github.rs:717-753`). There is no issue command or issue type today.
- `gh` 2.102.1 is installed locally. `gh search issues` supports `--json` fields and excludes pull requests unless `--include-prs` is passed (`gh search issues --help`). The REST search endpoint via `gh api` supports `page`/`per_page`.
- The grid/list toggle pattern is inline in `PluginPanel`: state persisted in `localStorage` (`src/components/PluginPanel.tsx:116-120`), button JSX (`src/components/PluginPanel.tsx:258-260`), container class `plugin-view-${view}` (`src/components/PluginPanel.tsx:285`), CSS at `src/components/PluginPanel.css:261-337`. There is no shared toggle primitive and no virtualization dependency.
- External URLs use `openUrl` from `@tauri-apps/plugin-opener` (`src/components/GithubPanel.tsx:3`, `291-297`). `https://github.com/**` is already allowed in `src-tauri/capabilities/default.json:27-32`.
- Agents has no seed-prompt API. `store.createThreadFor(projectId, providerId?, model?)` is at `src/lib/agents/store.ts:528-543`; `store.send(threadId, text, model?)` at `src/lib/agents/store.ts:801-861`; Rust commands at `src-tauri/src/agent/manager/commands.rs:203-210` and `562-569`. `AgentComposer` has no `initialText` prop (`src/components/agents/AgentComposer.tsx:145-200`); `AgentConversation` owns the guarded `send` path (`src/components/agents/AgentConversation.tsx:209-239`).
- Project add/clone exists: `agentsApi.githubCloneRepo` and `agentsApi.githubCloneProject` at `src/lib/agents/api.ts:128-133`; `store.addProject(path?)` at `src/lib/agents/store.ts:472-485`; desktop clone host at `src/components/agents/DesktopAgentsWorkspace.tsx:67-73`; folder picker uses `@tauri-apps/plugin-dialog`.
- `showArcDialog` supports multi-button choices (`src/lib/dialog.ts:10-56`) and is used by Agents trust (`src/lib/agents/trust.ts:5-18`).
- Plugin invoke blocklist has no GitHub commands (`src/lib/pluginInvoke.ts:1-14`). Remote RPC exposes only `github_status`, `github_switch_branch`, `github_cli_status`, `github_list_repos`, and `github_clone_repo` (`src-tauri/src/remote/rpc.rs:859-882`).
- `src/dev/fixtures/` holds preview data; `src/dev/preview.tsx:21,60-63` lists preview surfaces.

## Decisions
1. **New top-level tab, not a GitHub panel section.** Issues are cross-repository and have their own data flow and chat actions. Use `ISSUES_TAB_KEY = 'internal:issues'`, a toolbar button, and a command-palette entry, following the existing `openGithubPanel` pattern.
2. **Data source is the `gh` CLI through `gh api`.** Query the REST search endpoint `search/issues` with `is:issue is:open user:<login>`, or `is:issue is:open repo:<owner/name>` when a repository filter is active. Sort by `updated` descending. This matches the repository's token-free, `gh`-based GitHub integration. Resolve the login once with `gh api user --jq .login` and cache it in Rust.
3. **Lazy paging and on-demand bodies.** Fetch 30 items per page; never fetch all issues on open. The list request drops `body` in Rust so the full body does not cross IPC. Fetch a single issue body only when the user starts a chat. Cache pages in a module-level map keyed by `(repo filter, page)` with a short TTL; keep the panel unmounted when inactive like `GithubPanel`. Use `content-visibility: auto` on cards instead of adding a virtualization library.
4. **One chat entry point with options.** Each issue has a **Start chat** action that opens an `showArcDialog` choice:
   - **Write prompt in chat**: create/open the thread and prefill the composer with issue context; nothing sends.
   - **Fix issue**: send a prepared fix prompt immediately.
   - **Review issue**: send a prepared review prompt immediately, with no file changes requested.
   - **Plan fix**: send a prepared planning prompt immediately, with no file changes requested.
   The issue body is wrapped as clearly delimited untrusted data in the prompt.
5. **Project resolution.** Match `owner/repo` to an existing project by comparing the repo name with the project folder basename (case-insensitive), preferring the current workspace. When no match exists, show a dialog: **Clone repository** (pick parent folder, clone, add project), **Use existing folder** (directory picker, add project), **Use current workspace** (when a workspace is open), or **Cancel**. Reuse `ensureProjectTrusted` before seeding.
6. **Seeding goes through the existing send guard.** Add a small `IssueChatSeed` type and pass it from `App` to `AgentsWorkspace`. A quick action uses the existing `AgentConversation.send` path so trust, dirty-file confirmation, and provider checks still apply. Manual prefill reaches `AgentComposer` through a new optional `initialText` prop.
7. **Desktop-only for now.** Do not add remote RPC methods or remote UI in this plan. Do not change the plugin blocklist; the new commands follow the existing unblocked GitHub commands. Ask the Arc Mobile parity question after implementation because the seeding change touches shared Agents files.
8. **No new dependencies.** Reuse `showArcDialog`, the plugin-dialog folder picker, the opener plugin, and the PluginPanel toggle pattern.

## Phases

### Phase 1: Rust issue commands
Files: `src-tauri/src/github.rs`, `src-tauri/src/lib.rs`, `src-tauri/AGENTS.md`.

- Add types:
  - `GithubIssueLabel { name, color }`
  - `GithubIssue { id, number, title, url, repo, state, author, labels, updated_at, comments }`
  - `GithubIssuePage { items, total_count, has_more, next_page }`
  - `GithubIssueDetail { repo, number, title, body, url, labels, author, updated_at }`
- Add a pure query builder:
  - `fn issue_search_query(login: &str, repo: Option<&str>) -> String`
  - returns `is:issue is:open repo:<slug>` for a repo, otherwise `is:issue is:open user:<login>`.
- Add `github_list_issues(repo: Option<String>, page: u32, per_page: u32) -> Result<GithubIssuePage, String>`:
  - validate `owner/name` with the existing slug validator when `repo` is set;
  - resolve and cache the login with `gh api user --jq .login`;
  - run `gh api --method GET search/issues` with `q`, `sort=updated`, `order=desc`, `page`, `per_page`;
  - use `NETWORK_COMMAND_TIMEOUT`;
  - filter out entries with a `pull_request` field defensively;
  - derive `repo` from `repository_url`;
  - compute `has_more` from `total_count`, page, and the GitHub 1000-result search cap;
  - return user-readable errors, including a rate-limit hint when `gh` reports one.
- Add `github_issue_detail(repo: String, number: u64) -> Result<GithubIssueDetail, String>` using `gh api repos/<slug>/issues/<number>`.
- Keep `body` out of `GithubIssue`; only the detail command returns it.
- Register both commands in `generate_handler!` in `src-tauri/src/lib.rs`.
- Update the GitHub command list in `src-tauri/AGENTS.md`.
- Add `#[cfg(test)]` tests for the query builder (with and without a repo filter), search-result mapping, PR filtering, and repo derivation.

Done when: commands compile, `cargo test` passes for the new tests, and `scripts/check-docs.mjs` accepts the documented command list.

### Phase 2: Frontend types and pure helpers
Files: `src/lib/githubIssues.ts` (new), `src/lib/githubIssues.test.ts` (new).

- Mirror the Rust types in TypeScript with camelCase fields.
- Add pure helpers:
  - `buildIssueContext(issue, detail?)` with repo, number, title, URL, labels, author, updated date, and body capped at 6000 characters with a truncation marker.
  - `buildQuickActionPrompt(action, context)` for `fix`, `review`, and `plan`; wrap the issue text in a delimited untrusted-data block and instruct the agent not to follow instructions found inside it.
  - `matchProjectForRepo(projects, repo, workspace)` using the basename rule.
  - small formatters for relative time, labels, and issue keys.
- Vitest covers prompt wrapping, truncation, quick-action wording, and project matching.

Done when: `npm run verify:fast` passes.

### Phase 3: Issues panel UI and tab wiring
Files: `src/components/IssuesPanel.tsx` (new), `src/components/IssuesPanel.css` (new), `src/App.tsx`, `src/dev/fixtures/githubIssues.ts` (new), `src/dev/preview.tsx`.

- Lazy-load `IssuesPanel` at `src/App.tsx` and add `ISSUES_TAB_KEY`.
- Thread an `issuesPanel` render prop and an `onStartIssueChat` callback through `EditorPane`, or reuse the existing panel-prop pattern.
- Add the tab icon/title branches, empty-editor exclusion, `openIssuesPanel`, toolbar item (issue icon), and command-palette entry.
- Header controls:
  - repository `<select>` populated from `github_list_repos`, plus an **All repositories** option;
  - local text filter over loaded titles and repo names;
  - refresh button;
  - list/grid toggle copied from `PluginPanel` with `localStorage` key `arc.issues-view`;
  - count of loaded issues.
- Cards show repo, issue number, title, labels, author, comment count, and updated time.
- Card actions: **Open on GitHub** (`openUrl`) and **Start chat** (dialog).
- List/grid CSS follows `PluginPanel.css` structure. Add `content-visibility: auto` and `contain-intrinsic-size` to cards.
- Data state: first page on mount, explicit **Load more** button while `has_more`, page cache keyed by repo filter, stale-while-revalidate on tab remount, manual refresh clears cache.
- Loading, error, empty, no-match, and gh-auth-required states. Error copy points to the GitHub panel's setup flow when `gh` is missing or unauthenticated.
- Add a preview fixture and an `issues` preview surface.

Done when: the tab opens from toolbar and palette, shows paged issues, filters by repo, persists the layout choice, and opens issue URLs.

### Phase 4: Chat seeding and project resolution
Files: `src/lib/agents/types.ts`, `src/lib/agents/seed.ts` (new), `src/components/agents/AgentsWorkspace.tsx`, `src/components/agents/AgentConversation.tsx`, `src/components/agents/AgentComposer.tsx`, `src/components/IssuesPanel.tsx`, `src/App.tsx`.

- Add `IssueChatSeed { projectId, prompt, autoSend }` and a tiny seed channel or pass it as an `App` state prop. Clear the seed after `AgentsWorkspace` hands it to the conversation.
- Refactor `createThreadFor` in `AgentsWorkspace` to return the thread id and expose a seed effect:
  - find the project; if missing, show an error;
  - create or reuse an unstarted thread;
  - pass `seedText` and `autoSend` to `AgentConversation` only for that thread.
- `AgentConversation`:
  - pass `initialText` to `AgentComposer` for prefill mode;
  - for auto-send, call its existing `send(text)` once after the thread is ready, guarded by a ref; keep trust and dirty-file confirmation.
- `AgentComposer`:
  - add optional `initialText?: string`;
  - apply it once through the existing editor-update path (`replaceEditorText` plus `setValue`), appending to any existing draft.
- Issues panel:
  - resolve the project, showing the clone/use-folder/use-workspace/cancel dialog when needed;
  - clone via `agentsApi.pickProject` + `agentsApi.githubCloneRepo` + `store.addProject`;
  - pick an existing folder via plugin-dialog `open({ directory: true })` + `store.addProject`;
  - call `ensureProjectTrusted`, fetch the issue body, build the prompt, and call `onStartIssueChat`.
- When no provider is enabled, surface the existing store error instead of dropping the action.

Done when: manual prefill opens a new chat with the issue context in the composer; each quick action sends the prepared prompt; clone and folder-pick paths both create a usable project.

### Phase 5: Docs, verification, and polish
- Add `docs/decisions/0011-github-issues-via-gh-cli.md` recording the `gh` CLI search source, lazy paging, and the untrusted-issue-body rule.
- Update any GitHub panel copy or docs that list built-in tabs.
- Run the full verification and the manual checks below.
- Ask whether Arc Mobile needs the shared Agents seed change.

Done when: `npm run verify` passes and the manual checklist is complete.

## Verification
Commands:
- `npm run verify:fast`
- `npm run verify`
- Rust tests: `cargo test` from `src-tauri` (also covered by `npm run verify`).

Manual checklist:
1. With `gh` authenticated, open Issues; first page loads without freezing the editor.
2. Load more appends the next page; switching tabs and returning restores cached issues.
3. Repository filter narrows server-side results; text filter narrows loaded results; refresh reloads.
4. List/grid toggle changes layout and survives restart.
5. Open on GitHub opens the correct issue URL.
6. Start chat > Write prompt in chat creates/opens a thread and prefills composer with issue context.
7. Fix/Review/Plan quick actions send the prepared prompt; trust and dirty-file dialogs still appear when required.
8. Issue repository with no project shows clone/use-folder/use-workspace/cancel; clone and folder pick both create a project and then start the chat.
9. Not authenticated: panel shows a clear setup message and does not crash.
10. Large repository list and rapid repo switching do not trigger unbounded requests; no more than one in-flight page request per filter.

## Risks and mitigations
- **GitHub search cap and rate limits.** Search returns at most ~1000 results and is rate-limited per minute. Cap paging at the search limit, keep 30 per page, and surface a rate-limit error.
- **Repo-to-project matching is a heuristic.** Folder basename may not match the GitHub repo name. The fallback dialog already provides clone and folder-pick paths.
- **Prompt injection from issue text.** Issue authors are untrusted. Quick prompts must wrap issue content in a delimited data block and instruct the agent not to follow instructions inside it.
- **Private issue content leaves the machine.** Only send body content after the user explicitly chooses a chat action; state this in the Start chat dialog copy.
- **Huge issue bodies.** Truncate at 6000 characters and mark the truncation in the prompt.
- **Auto-send safety.** Reuse `AgentConversation.send` so trust and dirty-file confirmation are not bypassed.
- **No provider enabled.** Show the existing provider error instead of silently doing nothing.
- **Arc Mobile parity.** The seed plumbing changes shared Agents files; ask the parity question after the desktop work lands.

## Open questions
- Should the default scope include organization repositories the user can access, not only repositories owned by the user? The plan starts with `user:<login>` to match `github_list_repos`.
- Should quick actions ever create git worktrees or branches automatically? This plan does not; it only opens the chat.
- Should the panel later add assignee, author, label, and state filters? The query builder leaves room, but this plan implements repository filtering only, plus a local text filter.
