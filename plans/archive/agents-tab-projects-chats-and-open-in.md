---
status: done
updated: 2026-12-04
---

> Archived 2026-12-04 after checking the code. The code is the source of truth; this plan is history.

# Agents Tab: Nested Projects, Open In, Clone from GitHub, Dialog Theme, Fullscreen

Status: plan. No implementation applied.
Date: 2026-11-29.
Repos in scope:

- `vdb-ide` desktop Agents tab (`src/components/agents/`, `src/lib/agents/`, `src-tauri/`)
- `vdb-ide` remote web SPA (`src/remote/`, `src-tauri/src/remote/rpc.rs`)
- `arc-mobile` Capacitor app (`/home/tibevdb/Documents/Apps/arc-mobile/app/src/`)

## Goal

1. Replace the Agents sidebar with one flat list of all projects, each project row
   expanding to show its own chats.
2. Open a project's most recent chat when a project is clicked, with a dedicated
   chevron to expand and collapse that project's chats.
3. Add an "Open in" split button (editor picker dropdown) in the chat top bar.
4. Ask for project trust in a dialog when it is needed instead of relying on a
   shield button the user must remember to press.
5. Turn "Add project" into a menu: "Local project" and "Clone from GitHub", with
   GitHub CLI setup and a repository picker.
6. Make the Arc dialog (`showArcDialog` / `showArcPrompt`) follow both the app theme
   and the color theme.
7. Add a fullscreen button to the custom title bar.

## Confirmed decisions

- Remote/mobile scope: apply the same redesign to the remote SPA in this repo **and**
  the `arc-mobile` Capacitor app.
- New chat action: per-project `+` button in the project row. No separate "Chats"
  section.
- "Open in" target: the active chat's worktree when it has one, otherwise the
  project root.

## Non-goals

- No transcript, composer, model picker, approval card, or question card redesign.
- No agent provider, permission-mode, or worktree semantics changes.
- No new chat storage format; no migration of existing projects, chats, or worktrees.
- No shared component package between the three frontends. The copies stay copies
  (existing repo convention).
- No GitHub OAuth device flow inside the remote server. Remote/mobile sign-in stays
  in the desktop GitHub panel.
- Resizable-sidebar, narrow-drawer, and scrim behaviour stay as they are today.

## Current state (verified)

Desktop:

- `src/components/agents/AgentSidebar.tsx` renders a Projects section and a separate
  Chats section for the active project only (lines 285-412). Chats come from
  `threads`, which the store loads for the active project only.
- `src/lib/agents/store.ts:274` `refreshThreads()` calls
  `agentsApi.listThreads(state.activeProjectId)`. The backend already accepts a null
  project id and returns every thread (`src-tauri/src/agent/manager.rs:675-701`).
- `store.selectProject` (`store.ts:289`) drops the thread selection and picks
  `threads[0]`, which is the most recently updated chat, not the last visited one.
  `AgentThread.last_visited_at` exists in Rust (`src-tauri/src/agent/types.rs:64`)
  and is set on open (`manager.rs:824`), but `AgentThreadSummary` does not expose it
  (`types.rs:72-104`) and `src/lib/agents/types.ts:51` does not declare it.
- Trust is a ghost icon button per untrusted project
  (`AgentSidebar.tsx:324-334`). Adding a project stores `trusted: false`
  (`manager.rs:566-573`), and chat creation/sending then fails with
  "Grant trust to this project before ..." (`manager.rs:713`, `1876`, `2799`,
  `3240`).
- `addProject` in `store.ts:294` returns `void`, so the caller never learns which
  project was added.
- The "Open in editor" control is a single `Code2` icon per project and a
  `GitBranch` icon per chat `worktreePath` (`AgentSidebar.tsx:182-192`, `313-323`).
  It calls `onOpenProjectInEditor`, which desktop wires to `openWorkspaceAtPath`
  (`src/App.tsx:5435`), i.e. it always opens Arc itself.
- No chat top bar exists; `AgentConversation.tsx:164` starts directly with the
  transcript.
- `showArcDialog` / `showArcPrompt` (`src/lib/dialog.ts`) append the overlay to
  `document.body` (lines 49, 106). Theme CSS variables are scoped to `.app-shell`
  (`src/lib/settings.ts:500-501`), so the dialog renders with unresolved
  `--panel`/`--line`/`--text` values. That is why it ignores both the app theme and
  the color theme. The remote SPA and mobile define the same variables on `:root`,
  so only the desktop dialog is affected.
- `src/components/TitleBar.tsx` has Minimize and Close only. `decorations: false`
  (`src-tauri/tauri.conf.json:20`). `core:window:allow-set-fullscreen` is already
  granted (`src-tauri/capabilities/default.json:19`); `allow-is-fullscreen` is not.
- Rust already exposes a generic process runner and binary lookup
  (`find_executable` at `lib.rs:1223`, `plugin_process_exec` at `lib.rs:1108`) and
  git/gh helpers (`gh_command`, `git_command` at `lib.rs:1972-1978`).
  `github_status` (`lib.rs:2135`), `github_auth_status` (`lib.rs:2349`), and
  `github_create_repo` (`lib.rs:2471`) exist; there is no repo listing or clone.
- Remote RPC allowlist: `src-tauri/src/remote/rpc.rs:14-32` maps methods to scopes;
  `dispatch` at line 112. `add_project` (line 93) restricts remote project paths to
  the current workspace or an existing project.

Copies that must be kept in sync:

| Area | Desktop | Remote SPA | Mobile |
| --- | --- | --- | --- |
| Sidebar/workspace components | `src/components/agents/` | `src/remote/agents/` | `arc-mobile/app/src/components/agents/` |
| Agent store, API, types | `src/lib/agents/` | same files (shared) | `arc-mobile/app/src/lib/agents/` (own copy) |
| Dialog helper | `src/lib/dialog.ts` | same file (shared) | `arc-mobile/app/src/lib/dialog.ts` |
| Entry point | `src/App.tsx` | `src/remote/RemoteApp.tsx` | `arc-mobile/app/src/remote/RemoteApp.tsx` |

The remote SPA shares `src/lib/agents/*` with desktop, so store/type changes apply to
both. The mobile app has its own copies of the store and components.

## Target behaviour

### Sidebar layout

```
Workspace                     [hide]
[ Search projects and chats     x ]
PROJECTS                      [+]
  [>] project-name        [+] [..]
        chat row
        chat row
        Archived (2)
  [v] project-name        [+] [..]
        chat row
```

- One Projects list. Every chat belongs to a project row.
- Project row: expand chevron, project name button, `+` (new chat in that project),
  overflow menu.
- Project overflow menu: "Open in Arc", "Open in VS Code", "Open in Cursor",
  "Open in Zed", "Remove project".
- Chat row: status dot, title, overflow menu with Rename, Archive/Unarchive, Delete,
  and "Open worktree" when the chat has a worktree.
- Chats render indented under their project with a vertical guide line.
- The trust shield button is removed. The `Code2` and `GitBranch` row icons are
  removed; both actions live in the menus and the chat top bar.
- Search matches project names and chat titles. A project is shown when its name
  matches or when any of its chats matches, and matching projects auto-expand.
- Archived chats stay reachable with one global "Archived (n)" toggle per expanded
  project. Keep the existing 44px toggle styling.
- Empty hints keep the existing copy ("Add a project to begin.", "No chats yet.",
  "No matches.", "No archived chats.").

### Project click and chevron

- Clicking the project **name** selects the project, expands it, and opens its most
  recent chat. Order: highest `lastVisitedAt`, then highest `updatedAt`, skipping
  archived chats. If the project has no chats, select it and show the empty
  conversation state.
- The chevron button toggles expansion only. It does not change the selection.
- Expansion state is a local `Set<projectId>` in the sidebar. Default: the active
  project is expanded.
- Only one `activeThreadId` and one `activeProjectId` exist, as today.

### New chat per project

- `+` calls `store.createThreadFor(projectId, providerId)` (new store method) so the
  new chat is created in that project even when it is not the active one, then
  selects and opens the project.
- Disabled when that project already has an empty, unarchived chat. Title stays
  "Send a message in your empty chat first."
- The backend still enforces the one-empty-chat rule
  (`manager.rs:723-741`); the UI only prevents the avoidable error.

### Trust dialog

New helper `src/lib/agents/trust.ts`:

```ts
export async function ensureProjectTrusted(project: AgentProject): Promise<boolean>
```

- Returns `true` immediately when `project.trusted`.
- Otherwise opens `showArcDialog`:
  - Title: "Trust this project?"
  - Message: `Agents can read files, run commands, and change files in ${project.path}. Only trust projects you control.`
  - Buttons: Cancel, Trust (primary).
- On "Trust": `await store.setTrust(project.id, true)`, return `true`.
- On cancel: return `false`.

Call sites:

1. After `store.addProject(...)` succeeds: prompt immediately. If declined, the
   project stays added but untrusted; creating a chat prompts again.
2. Before `store.createThread` / `store.createThreadFor` in `AgentsWorkspace`
   (`onNewThread`, empty-state "Start a chat", per-project `+`).
3. In `AgentConversation.send` before `store.send`, using the active project.
4. Before remote/mobile create/send, using their own `showArcDialog`.

Security note to keep in the plan: do not auto-trust, and do not trust on open. Trust
is only granted by an explicit dialog confirmation.

### Add project menu and GitHub clone

`+` in the Projects header opens an anchored menu with two items:

1. "Local project" -> existing behaviour (desktop native folder picker; remote/mobile
   path prompt).
2. "Clone from GitHub" -> opens `GithubCloneDialog`.

`GithubCloneDialog` (new React component, rendered inside the workspace page so it
inherits theme variables):

- On open: call `github_cli_status`.
- `ghInstalled === false`: show install guidance with the GitHub CLI link and the
  platform command, plus "Check again". Reuse the copy and links from
  `GithubPanel.tsx:363-378`.
- `authenticated === false`:
  - Desktop: "Sign in with GitHub" runs the same PTY flow as `GithubPanel`
    (`terminal_spawn` with `gh auth login ... --web`, poll `github_auth_status` every
    1.5s), then continues to the list.
  - Remote/mobile: show "Connect GitHub in Arc on your computer, then check again."
    (no terminal over RPC). This is the accepted limitation.
- Repository list: `github_list_repos`, searchable by name, private/public badge,
  description, updated date.
- Choosing a repo clones it:
  - Desktop: pick a parent folder with the existing `agent_project_pick` dialog,
    then `github_clone_repo(slug, parent)`.
  - Remote/mobile: clone into the current workspace root. The RPC handler ignores any
    client-supplied parent and resolves against `WorkspaceState`.
- On success: `store.addProject(clonedPath)`, then the trust dialog, then select the
  project. Close the dialog.
- Errors (target exists, clone failed, gh not authenticated) show inline in the
  dialog, not a native alert.

### "Open in" split button

New chat top bar inside `AgentConversation`, above the transcript:

```
[ project name ]  •  [worktree]            [ Open in Arc | v ]
```

- Left half opens the last used editor for the current target path.
- Right half opens a menu: Arc, VS Code, Cursor, Zed. Desktop only adds Arc; remote
  and mobile list VS Code, Cursor, Zed because Arc-on-host is not meaningful there.
- Target path: `thread.worktreePath ?? projectPath`.
- Chosen editor persists in settings as `agentOpenInEditor` (new field, default
  `"arc"`). Bump `APP_SETTINGS_VERSION` from 9 to 10 and add the field to
  `AppSettings`, `DEFAULT_SETTINGS`, and the settings normalisation in
  `src/lib/settings.ts` (same pattern as `agentSidebarWidth` at lines 386-391).
  Accepted values: `"arc" | "vscode" | "cursor" | "zed"`.
- Missing binary: the open call returns a clear error; show it in the existing
  `agents-error` banner ("VS Code is not installed on this computer."). No
  availability probing in this change.
- Keep the existing project-row "Open in Arc" menu entry as a shortcut; it calls the
  same handler with the project root.

### Dialog theming fix

`src/lib/dialog.ts`:

- Mount the overlay into the themed root:
  `(document.querySelector(".app-shell") ?? document.body).append(overlay)` in both
  `showArcDialog` and `showArcPrompt`. Remove the inline `zIndex = "500"` if the CSS
  already covers stacking; keep if `.app-shell` children outrank it.
- `src/styles/pluginExtensions.css`:
  - `.arc-plugin-overlay` background: `color-mix(in srgb, var(--app-canvas) 55%, #000)`
    or keep `#000a`; keep the backdrop filter.
  - `.arc-plugin-modal`: background `var(--app-raised, var(--panel))`, border
    `var(--app-border, var(--line))`, radius `var(--radius-lg)`, shadow
    `0 20px 70px color-mix(in srgb, var(--app-canvas) 60%, #000)`.
  - `.arc-dialog-title`: `var(--app-text)`.
  - `.arc-dialog-message`: `var(--app-secondary)`.
  - `.arc-dialog-input`: border `var(--app-border)`, background `var(--app-input)`,
    text `var(--app-text)`, focus outline `var(--app-accent)`.
  - `.arc-dialog-danger`: `var(--app-error)`.
  - Danger button keeps the secondary background but red text; do not repaint the
    whole button red.
- Leave plugin-runtime dialogs (`pluginRuntime.ts:3873+`) untouched; same file, same
  classes, they benefit from the mount fix only where they use `showArcDialog`.

Risk to check: `.app-shell` must not create a containing block for `position: fixed`
(no `transform`, `filter`, `perspective`, or `will-change` on it). Verify in
`src/styles/styles.css`. If it does, instead add `.app-shell` / `:root` variable
copies for the overlay selector list in `themeCss`.

### Title bar fullscreen

- Add `core:window:allow-is-fullscreen` to
  `src-tauri/capabilities/default.json`.
- `src/components/TitleBar.tsx`: add a fullscreen button left of Minimize, using
  `Maximize2` / `Minimize2` from `lucide-react`.
- State: read `window.isFullscreen()` on mount and after each
  `onResized`/`onFocusChanged` event from `getCurrentWindow()`; toggle with
  `setFullscreen(!fullscreen)`.
- Label switches between "Enter fullscreen" and "Exit fullscreen"; `aria-pressed`
  reflects the state.
- No F11 binding in this change.

## Data and API changes

### Rust: summary field

`src-tauri/src/agent/types.rs`

- Add `last_visited_at: Option<String>` to `AgentThreadSummary` (serde camelCase, skip
  when none) and set it in `From<&AgentThread>`.

`src/lib/agents/types.ts`

- Add `lastVisitedAt?: string` to `AgentThreadSummary`.
- `store.ts` `upsertThread` copies `lastVisitedAt`.

### Rust: editor launch

```rust
#[tauri::command]
fn open_project_in_editor(path: String, editor: String) -> Result<(), String>
```

- Canonicalize `path`; require a directory.
- Whitelist `editor` -> program: `vscode` -> `code`, `cursor` -> `cursor`,
  `zed` -> `zed`. Anything else: "Unsupported editor."
- `external_command(program).arg(&canonical)`, stdio null, spawn, then reap in a
  detached thread so no zombie remains.
- Return a message naming the editor when the binary is missing.

Register in `generate_handler!` (next to `open_external_url`, `lib.rs:4001`).

### Rust: GitHub CLI status, repo list, clone

```rust
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct GithubCliStatus {
    git_installed: bool,
    gh_installed: bool,
    authenticated: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct GithubRepo {
    name_with_owner: String,
    description: Option<String>,
    is_private: bool,
    updated_at: String,
}
```

- `github_cli_status()`: `find_executable("git")`, `find_executable("gh")`,
  `gh auth status` exit code. No workspace root required.
- `github_list_repos()`: `gh repo list --limit 200 --json
  nameWithOwner,description,isPrivate,updatedAt`; parse JSON; sort by `updatedAt`
  descending. Error text when gh is missing or unauthenticated.
- `github_clone_repo(slug: String, parent: Option<String>) -> Result<String, String>`:
  - Validate slug with `^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$`.
  - Resolve parent: given path when present (must be an existing directory),
    otherwise `$HOME`.
  - Target = `parent/<repo-name>`; refuse when it already exists.
  - `gh repo clone <slug> <target>`; on failure return stderr and remove a partially
    created target directory only when it did not exist before and is empty.
  - Return the canonical cloned path.
- Pure helpers `validate_repo_slug` and `editor_program` get unit tests in
  `src-tauri/src/lib.rs` tests module.

### Remote RPC

`src-tauri/src/remote/rpc.rs`

- `scope_for`: `github_cli_status`, `github_list_repos` -> `agents:read`;
  `github_clone_repo`, `open_project_in_editor` -> `agents:operate`.
- `dispatch`:
  - `github_cli_status`, `github_list_repos`: direct.
  - `github_clone_repo`: read the workspace root from `WorkspaceState`; call the
    clone command with that as parent; verify the result is inside the workspace;
    add and return the project (reuse `add_project`).
  - `open_project_in_editor`: validate the path is inside the workspace or an
    existing project (same rule as `add_project`), then call the command.
- Unknown parent paths from clients are ignored.

### Frontend API additions

Desktop `src/lib/agents/api.ts` and mobile `arc-mobile/app/src/lib/agents/api.ts`:

```ts
githubCliStatus: () => invoke<GithubCliStatus>("github_cli_status"),
githubListRepos: () => invoke<GithubRepo[]>("github_list_repos"),
githubCloneRepo: (slug: string, parent?: string | null) =>
  invoke<string>("github_clone_repo", { slug, parent: parent ?? null }),
openProjectInEditor: (path: string, editor: OpenInEditor) =>
  invoke<void>("open_project_in_editor", { path, editor }),
```

The remote SPA reuses the shared store/API but its `transport.invoke` sends RPC
method names, so the new methods must exist in `dispatch` before they work.

### Store changes (`src/lib/agents/store.ts`, shared by desktop + remote SPA)

- `refreshThreads()`: call `agentsApi.listThreads()` with no project id. When the
  current `activeThreadId` is missing, fall back to the newest unarchived thread of
  the **active project**, not `threads[0]`.
- `ensureLoaded()`: after loading projects, select the first project and open its most
  recent chat (same rule as the project click) so the app no longer restarts into an
  empty conversation.
- `selectProject(projectId)`: keep the project selected, pick the latest chat by
  `lastVisitedAt ?? updatedAt`, then `openThread`.
- `addProject(path?)`: return the created/reused `AgentProject | null` so the caller
  can prompt for trust and select it.
- `createThreadFor(projectId, providerId?, model?)`: new method containing the current
  `createThread` body, but with an explicit project id. Keep
  `createThread(providerId?)` as a thin wrapper over the active project so existing
  callers (remote, mobile, empty state) keep working.
- `setTrust` unchanged; it must also update `detail.thread` when the selected project
  is trusted mid-chat (optional, only if the dialog is shown while a conversation is
  open).

## Implementation phases

### Phase 1 - Desktop data plumbing

1. `AgentThreadSummary.last_visited_at` in Rust and TS; `upsertThread` copy.
2. Store: all threads, latest-chat selection, `createThreadFor`, `addProject` return
   value, `ensureLoaded` opens the latest chat.
3. `cargo test`; `npm run build` to confirm nothing else depended on the old
   `refreshThreads` fallback.

### Phase 2 - Desktop sidebar and conversation top bar

1. Rewrite `AgentSidebar.tsx` structure: one projects list, expand state, nested chat
   rows, per-project `+`, project/chats overflow menus, search across project names
   and chat titles, archived toggle per expanded project.
2. Remove the trust shield button; delete the `onSetTrust` prop from the sidebar.
3. Add `trust.ts` and wire the three desktop call sites.
4. Add the "Add project" menu (`onAddProject(kind)`), anchored to the `+`.
5. Add `GithubCloneDialog` + `OpenInEditorButton` components under
   `src/components/agents/`.
6. Add the chat top bar in `AgentConversation` (props: `projectName`,
   `onOpenInEditor(editor, path)`, `openInEditor`, `onOpenInEditorChange`).
7. `AgentsWorkspace.tsx`: own the add-project menu state, clone dialog state, trust
   prompts, latest-chat selection wiring, and pass `openInEditor` from settings.
8. `AgentsWorkspace.css`: nested chat indentation and guide line, compact project row,
   top bar, split button, dialog styles.

### Phase 3 - Desktop backend commands

1. `open_project_in_editor`, `github_cli_status`, `github_list_repos`,
   `github_clone_repo`, plus `generate_handler!` registration.
2. Unit tests for slug validation, editor whitelist, target-path existence rule.
3. `cargo fmt`, `cargo clippy`, `cargo test`.

### Phase 4 - Dialog theme + title bar fullscreen

1. `dialog.ts` mount fix.
2. `pluginExtensions.css` dialog token alignment.
3. Capability `core:window:allow-is-fullscreen`.
4. `TitleBar.tsx` fullscreen button and state sync.

Verify by switching app theme and color theme, then opening a chat delete dialog and a
rename prompt.

### Phase 5 - Remote SPA

1. RPC methods and scopes.
2. `src/remote/agents/AgentSidebar.tsx`: port Phase 2 markup. Add the outside-click and
   Escape handler for the menus (the remote copy never had it).
3. `src/remote/agents/AgentsWorkspace.tsx`: port the add-project menu, `GithubCloneDialog`
   with `mode="remote"` (no terminal sign-in, workspace-root clone), trust prompts.
4. `src/remote/agents/AgentConversation.tsx`: port the top bar; open-in calls RPC and
   only offers VS Code, Cursor, Zed.
5. `src/remote/RemoteApp.tsx`: pass `onOpenProjectInEditor` as the RPC call instead of
   the current no-op (line 385), and pass the persisted editor preference if the remote
   settings model supports it; otherwise default to `"vscode"` without persistence.
6. `npm run build` builds the remote bundle too; confirm no import of desktop-only
   modules.

### Phase 6 - `arc-mobile` app

Separate repository: create its own branch and commit there.

1. Port `src/lib/agents/{types,store,api}.ts` from the desktop versions, keeping the
   mobile transport import paths.
2. Port `src/components/agents/{AgentSidebar,AgentsWorkspace,AgentConversation}.tsx`
   and `AgentsWorkspace.css`; keep the mobile drawer (no resizer) and sheet styling.
3. Port `trust.ts`, `GithubCloneDialog.tsx`, `OpenInEditorButton.tsx`.
4. Mobile dialog: the trust dialog uses the existing `arc-sheet` presentation; do not
   change mobile dialog styling.
5. Mobile clone dialog: no terminal sign-in. Show gh status and "Connect GitHub in Arc
   on your computer, then check again."
6. `RemoteApp.tsx`: wire the open-in handler through RPC; omit Arc from the editor list.
7. `npm run build` in `arc-mobile/app`.

### Phase 7 - Documentation and graph

1. Update `AGENTS.md` Agents bullet with: one projects list, nested chats, trust
   dialog, clone from GitHub, open-in split button, RPC methods.
2. Run `graphify update .` in `vdb-ide`.

## Risks and mitigations

- **Stale chats after archive/rename/delete.** They call `refreshThreads`, which now
  loads every project. Confirm the active-project fallback so the selection does not
  jump to another project's chat.
- **Empty-chat rule.** Backend rejects a second chat in a project while one is empty.
  Project `+` must be disabled per project, not globally, or the error returns.
- **Removing the trust button removes a visible signal.** Mitigation: keep a small
  "Untrusted" pill on untrusted project rows that opens the trust dialog when clicked,
  and never rely on it for creation.
- **Fixed-position dialog inside `.app-shell`.** If a transform or filter exists on the
  shell, `position: fixed` becomes relative to it. Check before shipping; fall back to
  adding the theme variables to the overlay selector.
- **`gh repo list` on large accounts.** 200-repo limit; search covers the loaded list.
  Note it in the dialog footer when the limit is hit.
- **Clone into an existing directory.** Refuse instead of merging into existing files;
  never run a destructive cleanup on a pre-existing path.
- **Remote/mobile gh sign-in.** Accepted limitation; the dialog must state clearly that
  sign-in happens on the computer running Arc.
- **Three copies drift.** The mobile port is a manual copy. Record the source files in
  the `arc-mobile` commit message.
- **Editor launch over RPC.** Opening a GUI editor on the host from a phone produces no
  feedback on the phone. The remote/mobile UI must show a "Opened in VS Code on your
  computer." notice and a clear error when the binary is missing.
- **Overflow menu on mobile.** Menus need outside-tap and hardware-back dismissal via
  the existing `registerBackHandler` used by `dialog.ts`.

## Verification

Desktop:

```sh
npm run build
(cd src-tauri && cargo fmt && cargo clippy && cargo test)
npm run tauri dev
```

Manual checklist:

1. Projects list shows every project; chats appear only under their project.
2. Chevron toggles chats without changing selection; name click opens the most recent
   chat and expands.
3. Reopen the app: the last visited chat of the selected project opens.
4. `+` creates a chat in a non-active project and selects it; it is disabled while that
   project has an empty chat.
5. Add project -> Local project -> trust dialog appears immediately; Cancel keeps the
   project untrusted; creating a chat prompts again; Trust creates the chat without the
   "not trusted" error.
6. Add project -> Clone from GitHub: gh missing path, unauthenticated path, repo list,
   search, clone, project added, trust prompt, selection.
7. Clone into an existing folder is refused with a readable error.
8. Open in: Arc/VS Code/Cursor/Zed from the chat top bar; worktree path used when the
   chat has one; project root otherwise; choice persists after restart; missing binary
   shows the banner error.
9. Search across projects and chats; archived toggle still works.
10. Delete chat and rename chat dialogs match app theme and color theme in at least two
    built-in themes.
11. Fullscreen button enters and exits fullscreen; icon and label follow state after
    leaving fullscreen from the window manager.

Remote SPA:

1. `npm run build` from the repo root.
2. Serve the remote build, connect, and repeat checks 1-4, 6 (workspace-root clone,
   guidance-only sign-in), 8 (VS Code/Cursor/Zed, no Arc), and the mobile-style
   overflow-menu dismissal.
3. Confirm the RPC scope errors when the session lacks `agents:operate`.

Mobile:

1. `cd /home/tibevdb/Documents/Apps/arc-mobile/app && npm run build`.
2. Install on device or emulator, repeat checks 1-4, trust dialog as a sheet, clone
   guidance, open-in notice, hardware back closes menus.

## Acceptance criteria

- The Agents sidebar is a single list of all projects with each project's chats
  nested beneath it, expandable and collapsible.
- Clicking a project opens its most recent chat; the chevron only toggles chats.
- A per-project `+` starts a chat in that project and is disabled for a project that
  already has an empty chat.
- No "project is not trusted" error can reach the user from normal chat creation or
  sending; trust is granted through a dialog.
- Add project offers "Local project" and "Clone from GitHub"; the clone dialog lists
  the signed-in user's repositories and handles gh missing or signed out.
- The chat top bar has a working "Open in" split button with Arc, VS Code, Cursor, and
  Zed on desktop, and the selection persists.
- Arc dialogs inherit the active app theme and color theme.
- The custom title bar has a working fullscreen toggle.
- Remote SPA and `arc-mobile` show the same projects/chats layout and trust dialog,
  with the documented GitHub sign-in and editor limitations.
- `npm run build` passes in both repos; `cargo test` and `cargo clippy` pass.

## Assumptions

- `gh repo list --json nameWithOwner,description,isPrivate,updatedAt` is available on
  the pinned GitHub CLI versions users have (`gh` >= 2.20). Confirm on the dev machine
  before implementing the parser.
- The mobile app talks to the same remote RPC server and has no local Rust backend
  (verified: no `src-tauri` in `arc-mobile/app`).
- Desktop theme variables live on `.app-shell`; remote and mobile define them on
  `:root`. Only the desktop dialog needs the mount fix.
- Adding `agentOpenInEditor` does not require a UI control in the settings panel.
- Arc stays out of the remote/mobile editor menu because it would retarget the host
  window's workspace from a phone.
