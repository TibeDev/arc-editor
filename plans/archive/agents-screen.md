---
status: done
updated: 2026-12-26
---

> Archived 2026-12-26. The code is the source of truth; this plan is history.

# Agents Screen

## Goal

Make Agents a first-class screen in Arc beside Editor. Switching is instant, both screens keep their state, and Agents reuses Arc's shared title bar, account, settings, command palette, toasts, and update banner.

Add a required first-launch screen chooser that also reappears after a reinstall, but not after an update. Add a machine-local Startup screen setting.

## Scope and non-goals

In scope:

- Editor and Agents screens under shared app chrome, with a title-bar toggle, floating toggle when the title bar is off, and `Ctrl+Shift+A`.
- Old Agents editor tab removal and saved-layout migration.
- Shared settings button and GitHub account bar in the Agents sidebar, including a collapsed desktop rail.
- An Agents bottom terminal dock for the terminal opened from an Agents chat.
- First-launch and reinstall chooser, update skip, startup preference, and General settings row.
- Routing actions that open Editor surfaces or Agents chats to the matching screen.

Out of scope:

- A separate OS window, new router/state library, or redesign of chat/project/split/terminal features.
- Remote or mobile layout changes.
- New OS file associations, CLI file arguments, or deep-link protocols. Existing file/folder open paths switch to Editor; revealing a folder in the OS file manager does not.
- Moving startup preferences into `AppSettings` or syncing them through GitHub profile sync.

## Findings

- `src/app/AppShell/AppShell.tsx` is the composition root. It renders `TitleBar`, then `FileExplorer` (with `ProfileBar` footer) and `EditorArea`, plus root overlays (`SettingsPanel`, `ThemeMaker`, command palette, debug toolbar, update banner).
- Agents currently lives in `EditorArea` as the internal tab `AGENTS_TAB_KEY = "internal:agents"` (`src/app/constants.ts`, `tabs.ts`, `EditorPane.tsx`, `TabPanels.tsx`). `TabPanels.AgentsTab` wires `DesktopAgentsWorkspace` to all app stores.
- `AgentsWorkspace` is shared by desktop, remote, mobile, previews, and e2e. Its host (`src/components/agents/host.tsx`) carries optional platform capabilities. Remote and mobile omit desktop-only capabilities and must keep their current DOM and layout.
- `DesktopAgentsWorkspace` (`src/components/agents/DesktopAgentsWorkspace/DesktopAgentsWorkspace.tsx`) constructs the desktop host and renders `AgentsWorkspace`. `AgentConversation` calls `host.openTerminal(path)` from its terminal button.
- Project terminals currently open as editor tabs. `terminalStore.openProjectTerminal` finds the old Agents tab group, splits it horizontally, and shows a terminal tab there. `TerminalView` already replays output and keeps PTY state outside React.
- `shellStore` holds shared shell state; `createAppStores` wires stores once in `AppProviders`. `openAgentsPanel` in `orchestrator.ts` currently shows the Agents tab. `startIssueChat` and `launchBuilderAgent` call it. `openWorkspaceAtPath` handles opening folders and is also called by Agents' Open in Editor action. `open_folder` only reveals a folder in the OS file manager.
- Toolbar item `agents` is rendered by `AppShell` and saved in `toolbarLayout`. Command palette has `open-agents`. `Ctrl+Shift+A` is already bound to `openAgentsPanel` in `useKeyboard.ts`. Plugin host actions also call `openAgentsPanel`.
- `AppSettings` (`src/lib/settings.ts`, version `18`) is serialized whole into the GitHub profile snapshot by `profileSync.ts`; applying a profile replaces all `AppSettings`. A machine-local startup setting or last-used screen must stay outside `AppSettings`. `SettingsPanel` search reads `SETTINGS_INDEX`; `GeneralSettings` renders General sections.
- `AppProviders` creates stores immediately; `App.tsx` wraps `AppProviders` around `AppShell`. Browser/dev previews run with `isTauri() === false`. `TitleBar` is optional through `titleBarEnabled`. `.titlebar-off` removes its height; a floating toggle needs its own fixed placement.
- Existing editor sessions save groups, active paths, tabs, and layout in `editorSession.ts`/`editorStore.ts`. Removing the Agents tab requires sanitizing restored sessions, not just removing the tab registry entry.
- Rust commands are registered in `src-tauri/src/lib.rs` and documented in `src-tauri/AGENTS.md`. App data survives package uninstall on the platforms Arc supports, so the presence of app data alone cannot mean fresh install. Updates and reinstalls differ from normal launches by executable identity and version. `$APPIMAGE` identifies the real AppImage file; `current_exe()` would point into a temporary mount.

## Decisions

### Screens and shared chrome

- `shellStore.screen` accepts `"editor"` or `"agents"`, default `"editor"`. Shell stores also expose `setScreen` and `toggleScreen`.
- Once startup gating is complete, render both screen roots mounted at all times. Hide the inactive root with `hidden`, CSS, `inert`, and `aria-hidden`; do not unmount either tree. Pass `visible={screen === "agents"}` to `AgentsWorkspace`.
- Editor screen keeps the existing `WelcomeScreen` versus file-explorer/editor behavior. Agents screen renders independently of whether a workspace is open.
- Add a two-option Editor/Agents segmented control using shared markup/styles. Render it centered in `TitleBar` when the title bar is on. Render the same control as a fixed top-center floating control when `titleBarEnabled` is false. Give it accessible group/button labels, pressed state, and visible focus. Hide it during startup gating.
- `Ctrl+Shift+A` toggles screens while the app is ready. Command palette "Open Agents" and plugin `openAgentsPanel` switch to Agents. Remove the toolbar `agents` item from default layout and strip the id from restored/synced toolbar layouts.
- Load `arc-ui` and `DESIGN_SYSTEM.md` before UI edits; use `src/ui` primitives and `--app-*` tokens. Do not add a router or state library.

### Routing between screens

- Opening the Agents screen from chat/issue/builder/plugin/command-palette actions sets screen to Agents.
- Actions that open Editor surfaces switch to Editor after the action succeeds: opening a workspace or file, Open in Editor, editor terminal actions, and editor-only panels/commands. Canceled dirty-file confirmation leaves the current screen unchanged. Opening the same workspace still switches to Editor.
- Terminal button inside an Agents chat opens the Agents terminal dock and does not switch screens. Revealing a project folder in the OS file manager does not switch screens.
- Browser/dev previews bypass startup gating and default to Editor.

### Removing the Agents tab and migrating saved layouts

- Remove the `internal:agents` tab from the tab registry and remove `AgentsTab`/the Agents host block from `EditorPane`/`TabPanels`. Move the desktop Agents wiring to a dedicated screen component.
- When restoring an editor session, remove any saved `internal:agents` tab. If it was the active tab in a group, open the Agents screen and select a valid remaining tab/empty group for when the user returns to Editor. Otherwise drop it and keep the current Editor screen. Never recreate or re-save the tab.
- Keep `openAgentsPanel` as the stable action name for callers/plugin API, but implement it as switching to the Agents screen.

### Shared Agents sidebar chrome

- Extend optional host slots or desktop wrapper props so desktop-only shared chrome can render inside the shared Agents layout. Remote/mobile hosts provide none of these slots and keep current output.
- Reuse the existing `ProfileBar` component and the shared `profileSync` state from `AppShell`; do not create a second GitHub account store or duplicate sign-in/sync logic.
- Add a settings icon button at the top-left of the Agents sidebar using the shared settings action and icon. Keep the existing sidebar title/controls. Continue rendering `ProfileBar` in the Editor file-explorer footer.
- When the desktop sidebar is collapsed/hidden in desktop layout, render a thin left rail with the settings button at the top and the reused `ProfileBar` at the bottom, matching the collapsed file-explorer pattern. Share rail profile styles instead of duplicating account UI. Keep narrow/mobile layout behavior unchanged.
- The shared Settings overlay stays above the screen and opens from either screen without changing screens.

### Agents terminal dock

- Add a desktop-only dock below the Agents conversation area, inside the main pane column beside (not under) the sidebar. It has a visible header with a close button and hosts `TerminalView` for the session. Use an accessible resizable horizontal divider (keyboard and pointer) and size the conversation above it. Omitted host dock means unchanged remote/mobile layout.
- Add a terminalStore action for an Agents dock terminal: create a normal `TerminalSession` with the project cwd but do not call `showTab`, do not add it to any editor group, and track its session ownership/id separately. The dock renders that session only in the Agents screen. Editor rendering ignores it.
- Keep one Agents dock terminal. The chat terminal action opens one for the project path. If the dock terminal is already open for the same path, focus it; for a different path, close the old dock terminal and open the new one. Closing the dock calls the existing terminal close/forget path and clears dock state. Workspace changes already call `closeAllTerminals`; include the dock terminal there.
- Because both screens remain mounted and the PTY lives in Rust, the terminal keeps running while the Editor screen is shown and is hidden with the Agents screen. `TerminalView`'s replay and resize handling reconnect/reflow it on return. Do not create a second terminal engine or reuse the provider `AgentTerminalPane`.

### Machine-local startup preferences

- Create a small machine-local preferences module with a separate versioned localStorage key (for example `arc.machine-preferences`). It stores `startupScreen: "editor" | "agents" | "last"` (default `"editor"`) and `lastScreen: "editor" | "agents"` (default `"editor"`). Validate on load and fall back per field.
- Wire it into shell state/actions so changes are reactive across AppShell and Settings. Switching screens updates `lastScreen`. It does not enter `AppSettings`, `DEFAULT_SETTINGS`, the profile snapshot, or profile apply. Leave `APP_SETTINGS_VERSION` unchanged because `AppSettings` is unchanged.
- Add `SETTINGS_INDEX` metadata for `startupScreen` in General, and a Startup section row in `general/GeneralSettings.tsx` with a shared `Select`: Editor, Agents, Last used. Changes take effect for the next launch and are machine-local. Keep Reset Settings scoped to `AppSettings`; this preference remains unless the user changes it or reinstall chooser resets it.

### First launch and reinstall detection

- Add Rust module/commands `startup_screen_check` and `startup_screen_confirm`. Persist a private JSON baseline in app data containing a schema version, Arc version, and executable fingerprint. Use `fsutil::write_private_file`; use `dunce::canonicalize`.
- Resolve the executable path as `$APPIMAGE` when set and valid on Linux, otherwise `std::env::current_exe()`. Fingerprint the resolved file from path, length, modification/creation metadata, and Unix `dev`/`ino`/`ctime` where available. Keep the fingerprint helper platform-gated so Windows/macOS compile and test. Fingerprint the installed file, not a temporary AppImage mount path.
- Classify at launch from the stored baseline and current version/fingerprint:
  - no baseline and no preexisting Arc data: fresh -> chooser;
  - no baseline but preexisting Arc data: upgrade from an older Arc that predates the baseline -> update/adopt, no chooser, write baseline;
  - baseline version differs from current version: update -> no chooser, update baseline;
  - same version and matching fingerprint: normal -> no chooser;
  - same version and different fingerprint: reinstall -> chooser, leave baseline unchanged until confirmation.
- Capture whether app data existed before Arc modules write new startup data, during Rust setup before frontend effects run. A missing or corrupt baseline with empty app data is fresh; with existing data, fail safe as update/adopt rather than trapping every launch. A normal/update baseline write failure must not block launch; chooser confirmation must persist successfully before the frontend opens the app.
- `startup_screen_check` returns whether the chooser is required and applies baseline writes for normal/update/adopt. `startup_screen_confirm` writes the current baseline only after the user chooses. Closing before choosing leaves no confirmed baseline, so the next launch asks again.
- In-app and package updates normally change version, so they skip the chooser. A reinstall of the same version replaces the executable file identity and asks again while preserving chats, projects, tabs, plugins, and settings. A reinstall that also changes version is indistinguishable from an update and will not ask; note this limitation in the module/plan. Debug builds (`cfg!(debug_assertions)`) bypass the gate and do not write the baseline so local rebuilds do not prompt.
- Keep commands desktop-only; do not add remote RPC methods or plugin API exposure. Document them in `src-tauri/AGENTS.md`.

### Startup gate, chooser, and application

- Add frontend startup-gate state: checking, chooser, ready. In Tauri release builds invoke `startup_screen_check` on startup. Browser/dev previews and debug behavior go straight to ready with stored startup preferences. While checking, render the background/title bar without flashing the editor.
- If chooser is required, keep the shared title bar (or OS frame when disabled) and render only a centered required chooser beneath it: heading, short explanation, and two choices, Editor and Agents, using icons/shared primitives. Hide the screen toggle, normal screens, toolbar, settings/account chrome, command palette, and overlays until ready. There is no skip/close control. Closing the window before choosing keeps the chooser pending on next launch.
- On choosing a screen: call `startup_screen_confirm`; on success set `startupScreen` to that fixed screen (Editor or Agents), set `lastScreen`/current screen to it, then enter ready. On failure keep the chooser visible with an error and retry option; do not open the app unconfirmed.
- On normal/update/adopt launches, apply the stored startup preference: fixed Editor or Agents always starts there; Last used starts at `lastScreen`. Fresh/default fallback is Editor. On reinstall/fresh choice, the chosen screen becomes the fixed startup setting and last screen for that launch; this overrides an old Last used/other fixed preference only because the user just chose again.
- If the initial Rust check itself fails, do not trap the app: keep startup preferences and open normally; report the error through existing message handling. Only a failed confirmation blocks the chooser.

### Docs and previews

- Update `src-tauri/AGENTS.md` command list and relevant preview/design surface docs if the Agents preview wrapper/classes change. Keep `.agents-host`/existing selectors working for `/?preview=agents` fixtures, e2e, and screenshots. Do not add a new OS file-association integration.

## Phases

1. **Machine preferences and startup detector**
   - Add pure machine-preferences load/save and Rust startup classification/fingerprint/baseline storage and Tauri commands.
   - Done when unit tests cover fresh, existing-data adoption, normal, update, reinstall, corrupt baseline, and debug bypass, and `cargo test`/frontend tests pass for these modules.

2. **Startup gate and Settings**
   - Wire gate/chooser into `AppShell` while preserving shared title bar; add General Startup screen setting using existing `Select`/settings primitives.
   - Done when fresh/reinstall shows the required chooser, update/normal skips it, choice persists, closing before choice re-asks, and profile sync does not overwrite the setting.

3. **Screen shell and migration**
   - Add screen state, mounted hidden screen roots, shared toggle/floating toggle, shortcut toggle, command/plugin routing, Editor/Agents action routing, toolbar item removal, and old Agents-tab/session migration.
   - Done when switching preserves both screens' state, old active Agents tab opens Agents, inactive tab is dropped, and no Agents tab is created or saved.

4. **Agents desktop integration**
   - Move desktop Agents wiring to the new screen, add sidebar settings/account slots and collapsed rail, and implement the Agents terminal dock with store/session lifecycle.
   - Done when shared sidebar chrome matches Editor account/settings, terminal dock stays running across screen switches and closes/cleans up correctly, and remote/mobile output is unchanged.

5. **Docs and verification**
   - Update command/surface docs and run the checks below. Fix regressions and any layout/shots affected by the new chrome.

## Verification

- Run `npm run verify` (covers TypeScript, oxlint, Vitest, UI/docs checks, builds, bundle checks, `cargo fmt`, Clippy, Rust tests).
- Add focused Vitest coverage for machine preference validation, tab/session and toolbar migration, screen routing/migration helpers, and store terminal-dock lifecycle. Add Rust unit tests for startup classification/state writes and fingerprint comparisons.
- Check in the desktop app: instant Editor/Agents switching retains unsaved editor/scroll/drafts; toggle works centered and floating; shortcut toggles; palette/plugin/chat/builder routes correct; toolbar no longer shows Agents; account/settings work from both screens and collapsed rail.
- Check terminal dock: opens from chat in Agents, stays alive across switches, hides on Editor, resizes/closes, is cleaned up on workspace switch; Editor terminal/commands open in Editor.
- Check startup cases with a disposable app-data dir and release/debug behavior: fresh chooser, close-before-choice re-asks, choose each screen, update skips while preserving preference, same-version executable replacement re-asks while preserving data, Last used/Editor/Agents settings survive normal launch, profile sync does not change them. Confirm browser preview/debug builds do not gate.
- Check remote/mobile fixtures/previews and `/?preview=agents` show no added rails/dock compared with before.

## Outcome

Shipped Editor and Agents as always-mounted screens with shared title bar, account, settings, command palette, update banner, and global toast. Added centered/floating screen toggle, Ctrl+Shift+A screen toggle, editor-action routing, retired the toolbar Agents item, and removed/migrated the old `internal:agents` editor tab including active-tab restoration to the Agents screen.

Added machine-local `arc.machine-preferences` startup/last-screen state, General settings Startup row, Rust `startup.rs` baseline detection with `startup_screen_check`/`startup_screen_confirm`, required first-launch/reinstall chooser with failure retry, and update/adopt/normal classifications. Debug and browser previews bypass the gate as planned.

Agents now has desktop settings/account chrome in the sidebar and collapsed rail, plus a single resizable Agents terminal dock backed by terminalStore sessions that stay outside editor groups and survive screen switches. Remote/mobile keep their existing layout through omitted desktop slots. Added Rust, store, migration, startup-gate, chooser, and terminal-dock tests; updated command, plugin, design surface, and Agents docs.

Verification: `npm run verify` passed (tsc, oxlint, 100 Vitest files / 757 tests, UI/docs ratchets, Vite and remote builds, bundle check, cargo fmt, clippy, and 340 Rust tests with 7 ignored). Headless Playwright check covered chooser, chooser confirmation, screen toggle states, hidden/inert roots, sidebar settings/account chrome, collapsed rail, terminal dock placement/resize/persistence/close, settings overlay, and floating toggle with no console or page errors.

Deviations and follow-ups: desktop release-binary startup behavior was covered by Rust unit tests and mocked preview checks rather than launching a packaged release build. Existing reference screenshots were not refreshed for the new screen chrome. As planned, a reinstall that also changes version is indistinguishable from an update and skips the chooser.
