# Agents UI (`src/components/agents/`)

One agents UI, used by the desktop app and the remote SPA. Read this before changing anything here. UI work also follows `.claude/skills/arc-ui/SKILL.md`.

## Host boundary

- Desktop-only behavior (terminal panes, file attachments, drag and drop, GitHub device sign-in, folder-picked clones, external links through Rust, speech to text) comes from the `AgentsHost` adapter in `host.tsx`.
- Speech to text: the composer shows a mic only when `host.speechToText` is set (desktop, setting on). Partial text stays in the dictation strip; final text is inserted at the caret and never auto-sent. Escape cancels. `host.speechToText.shortcut` (setting `agentSpeechToTextShortcut`) starts dictation from the keyboard while the composer is on screen and follows the same hold or toggle activation.
- `DesktopAgentsWorkspace/DesktopAgentsWorkspace.tsx` builds the desktop host and is the only module here that imports `@tauri-apps/*`. Oxlint fails on a Tauri import in any other file in this folder.
- The remote SPA uses `browserAgentsHost` from `host.tsx`. Never import the plugin runtime, terminal WASM, or updater from here except through the host.
- Desktop opens Agents as a screen beside Editor. The title-bar toggle (or floating toggle when the title bar is off), command palette, plugin API, and Ctrl+Shift+A switch screens. Shared sidebar settings and account chrome and the terminal dock come from optional desktop wrapper slots; remote and mobile omit them and keep their layout.

## Behavior that must survive changes

- Questions and approvals dock above the composer, not inside the transcript. Questions are `AgentQuestion` cards with typed prompts (`text`, `number`, `boolean`, `select`, `multiselect`), optional `Other`, required validation, and source labels for subagents.
- Secret prompts accept answers but history shows "Answer hidden". Answered and rejected questions stay in transcript history by `createdAt`.
- The sidebar shows every project with its chats nested beneath it and subagent rows nested under chats. Clicking a project only expands or collapses it; selecting a project (from the project dropdown) lands on that project's start screen. Each project has its own new-chat action, and chats group into one level of folders with a hand-ordered mixed list per project. Working chats leave the project tree for a pinned Working section at the bottom; chats waiting on input stay in their project with an amber dot. A chat with pending approvals or questions can expand a compact inline prompt card under its sidebar row without opening the chat; the same prompt stays in the conversation dock and both views call the store response methods. The project dropdown stays open after a pick until Escape, an outside click, or its trigger.
- Unstarted chats stay out of the list; the first message titles the chat and adds it.
- The sidebar shows a non-blocking `Untrusted` pill. Trust is confirmed through `ensureProjectTrusted` (see `src/lib/agents/AGENTS.md`).
- Open in: the conversation top bar opens `thread.worktreePath ?? project.path` in the editor stored in `agentOpenInEditor` (Arc on desktop; VS Code, Cursor, or Zed on remote). Project and chat menus reuse the same helper.
- Deleting a chat or project with a worktree confirms that worktree changes are discarded.
- Terminal provider chats (`kind: "terminal"`) render `AgentTerminalPane`, which runs the launch command in an embedded `TerminalView`. The store closes the terminal before deleting a chat or project. The remote UI shows a desktop-only panel for these chats.
- `ProviderInstallDialog` shows the detected install command with Copy and an install-guide link and re-detects when the user checks again. Arc never runs the install itself.
- Provider switching works in one chat with a bounded handoff on the next send. Terminal providers require a new chat.
- Split panes: drag a chat from the sidebar onto the conversation to split (edges) or replace a pane (center). Layouts are per project (`paneLayouts` in `AgentsWorkspace`, reusing `src/lib/splitLayout.ts`), so chats of different projects never share a split. Drags carry the project id in the drag type (`agentPanes.ts`) and other projects' chats are refused. The focused pane is the store's open chat; other panes render `paneDetails`. Only the focused composer listens for the dictation shortcut.
- Desktop conversation top bar shows horizontal (right) and vertical (below) split buttons before Open in; they independently toggle resizable `renderAgentPanel` panels, which desktop fills with `AgentsSidePanel` (Preview, Git, Issues tabs).
- Visual replies: `AgentTranscript.tsx` renders `visual` items outside `ActivityGroup` with `AgentVisualCard.tsx` inside `<iframe sandbox="allow-scripts allow-forms allow-modals allow-popups allow-downloads">` (no `allow-same-origin`, top navigation, or pointer lock). HTML visuals keep sandboxed `srcdoc` iframes like t3code, inject the active Arc theme CSS variables and the small visual kit CSS and graph runtime script from `agentVisualKit.ts` (including auto-rendered line/area graphs and arc gauges), auto-fit content height, and have no header, fullscreen action, padding, or scrollbar. Agent scroll surfaces use the `scrollbar-none` utility. Consecutive `visual` items share one card with a version dropdown (default latest) rendered from the shared `Select`. `AgentMarkdown.tsx` turns a ` ```html render ` fence into a visual card and groups adjacent render fences into one versioned card; plain ` ```html ` fences stay code blocks. Visual fixtures live in `src/dev/fixtures/agents.ts`.

## Arc Mobile parity

arc-mobile keeps a copy of this folder in `app/src/components/agents/`. After a feature or fix here, ask the user before ending the turn whether arc-mobile needs the same change. Desktop-only work (terminal panes, file attachments, Tauri-only commands) does not need the question. Load `.claude/skills/arc-mobile-parity/SKILL.md`.

- Visual replies are shared UI work for Arc Mobile; parity lives in the separate `arc-mobile` repository.

## Verify

`npm run verify:fast`, then screenshots through the preview harness (`?preview=agents`, see `docs/design/README.md`).

- The sidebar groups projects under one collapsible named section per visible computer (local and peers) with persisted collapse state. Composer models and catalogs come from the selected project's owning computer. Comments/hidden peers are managed in Remote settings' Computers section; Agents links to it.
