---
status: done
updated: 2026-12-04
---

> Archived 2026-12-04 after checking the code. The code is the source of truth; this plan is history.

# Background Agents and Tray

Status: proposal only. No source changes yet.

Date: 2026-12-01.

Related plan: `plans/agent-completion-notifications.md` (OS notifications while the app is in the background).

## 1. Goal

Keep Arc's agents and remote server alive when the main window is closed, and show a system tray icon while the process is running.

User-visible behavior:

- Closing the main window hides it. The process, provider child processes, agent runs, and the remote server keep running.
- A tray icon is always present while Arc runs. Left-click shows and focuses the window. The tray menu has Show Arc and Quit Arc.
- An explicit Quit (tray menu) stops the process, the remote server, and every agent/provider process.
- A new setting, "Keep Arc running in the tray when the window closes", defaults to on.
- Starting Arc again while it is hidden focuses the existing window instead of starting a second process.

## 2. Non-goals

- A headless daemon that survives a full quit. That requires moving `AgentManager` and the remote server out of the Tauri process; it is not part of this plan.
- Autostart at login.
- Start-minimized-to-tray on boot.
- Updating the tray tooltip with a live running-agent count. The static tray icon is the required indicator. A live count is optional polish (section 8).
- Minimize-to-tray interception. Only closing the window hides it.
- Keeping a mobile or browser client's WebSocket alive while the phone sleeps. Push notifications cover that separately.

## 3. Current project findings

### Lifecycle

- `src-tauri/src/lib.rs` builds the app and runs `app.run(...)`. The only run-event handler currently shuts down `ProcessManager` on `RunEvent::Exit`.
- Setup (`src-tauri/src/lib.rs:4515`) creates `AgentManager`, then `RemoteState`, then calls `remote.start_if_auto()`.
- `src-tauri/src/remote/mod.rs:398` `start_server` spawns the axum server inside the Arc process. It is stopped only by `stop_server`. Hiding the window does not touch it.
- `RemoteConfig.auto_start` (`src-tauri/src/remote/mod.rs:88`) starts the server at boot when enabled. `remote_start`/`remote_stop` control it at runtime.
- Provider child processes live in `AgentManager` state (`server`, `codex`, `acp`, `consumer_thread`, `event_streams`) and are killed explicitly by manager methods or when the process exits. `src-tauri/src/process.rs` has a separate managed child-process registry with a `Drop` that shuts it down.
- Agent event readers and prompt threads run in Rust threads, not in the WebView. Hiding the WebView does not stop provider I/O.

### Window close and settings

- `src/App.tsx:3451` registers `onCloseRequested` and calls `dirtyGuardRef.current()`; it only calls `preventDefault()` when there are unsaved files. Otherwise the window closes normally.
- `src/components/TitleBar.tsx:85` closes through `getCurrentWindow().close()`, so it goes through the same handler.
- Settings live in `localStorage` (`src/App.tsx:1701`). `AppSettings` is versioned (`APP_SETTINGS_VERSION = 10` in `src/lib/settings.ts:102`) with merge/validation in `loadSettings`.
- `src/components/SettingsPanel.tsx:915` is the Notifications settings page. The Notifications category exists and already hosts behavior toggles.
- `src-tauri/capabilities/default.json` allows window close and destroy but not hide. Hiding will happen through a Rust command, so no new capability is needed.

### Tray

- `src-tauri/Cargo.toml` uses `tauri = { version = "2", features = [] }`. The tray API is behind the `tray-icon` Cargo feature and is not enabled.
- No tray code, icon id, menu, or single-instance handling exists in the repo.

## 4. Architecture

### 4.1 Tray module

Add `src-tauri/src/tray.rs`:

```rust
pub const TRAY_ID: &str = "main";

pub fn setup(app: &AppHandle) -> tauri::Result<()>;
pub fn show_main_window(app: &AppHandle);
```

`setup`:

- Builds a `TrayIconBuilder::with_id(TRAY_ID)` using `app.default_window_icon()`.
- Tooltip: `"Arc"`.
- Menu: `MenuItem::with_id(app, "show", "Show Arc", true, None)` and `MenuItem::with_id(app, "quit", "Quit Arc", true, None)`.
- `on_tray_icon_event`: on left click, `show_main_window`.
- `on_menu_event`: `"show"` -> `show_main_window`; `"quit"` -> `app.exit(0)`.

`show_main_window` gets the `main` webview window, then `show()`, `unminimize()`, and `set_focus()`. Missing window is a logged no-op.

Call `tray::setup(app.handle())` in the Tauri setup closure after `remote.start_if_auto()` and after `app.manage(remote)`, so failures can be reported at startup.

Enable `tray-icon` in `src-tauri/Cargo.toml`:

```toml
tauri = { version = "2", features = ["tray-icon"] }
```

The existing icons in `src-tauri/icons/` are reused through `default_window_icon()`; no new asset is needed.

### 4.2 Single instance is required

With a hidden window, launching Arc from the app launcher is a normal action, and two processes would write the same `$APPDATA/dev.arc.ide/agent/` indexes and `remote.json`. That is a data-corruption risk, not just a port conflict.

Add `tauri-plugin-single-instance = "2"` and register it **first** in the builder chain:

```rust
.plugin(tauri_plugin_single_instance::init(|app, _argv, _cwd| {
    tray::show_main_window(app);
}))
```

Platform notes: Linux uses DBus; Windows uses a named mutex; macOS uses the app bundle. The callback runs in the already-running process.

### 4.3 Close-to-tray

New setting `closeToTray: boolean`, default `true`, added to `AppSettings`, `DEFAULT_SETTINGS`, and `loadSettings` validation. Bump `APP_SETTINGS_VERSION` to `11` (the merge is defensive, but the version should reflect the shape change).

Change the existing close handler in `src/App.tsx`:

1. Run the dirty-file guard first, unchanged. If it returns true, prevent close and stop.
2. If `settings.closeToTray` is true, `event.preventDefault()` and `invoke("app_hide_to_tray")`.
3. If false, prevent default and `invoke("app_quit")`, so behavior is identical across platforms and does not depend on Tauri's "last window closed" defaults.

Rust commands:

- `app_hide_to_tray(app)`: if a `main` window exists, `hide()` it. The process, remote server, and agents keep running.
- `app_quit(app)`: `app.exit(0)`. The existing `RunEvent::Exit` handler still shuts down `ProcessManager`.

Both are custom commands, so no new window capability is added.

Tray Quit bypasses the frontend. Active runs are killed, and the existing recovery code marks them interrupted on next start (`src-tauri/src/agent/recovery.rs`). A confirmation dialog for Quit is a follow-up, not required here.

### 4.4 Resync after spending time hidden

While hidden, the Linux WebView may throttle JavaScript, and event callbacks can be delayed. Rust state is always current, but the desktop UI can render stale threads when shown again.

Add a focus-time resync in `src/App.tsx` or `AgentsWorkspace`:

- On `window` focus, when the Agents tab is mounted, call `agentsApi.reconcile()` and `store.refreshThreads()`, then reopen the active thread if needed.
- `agent_reconcile` already exists and is registered.

No Rust change is required. On macOS and Windows this is cheap; on Linux it prevents stale UI after long hidden periods.

### 4.5 Remote server

Nothing stops the remote server when the window hides. Verify, do not re-architect:

- `remote.start_if_auto()` runs at process start even if the window is never shown.
- `remote_stop` is the only stop path.
- WebSocket sessions survive because the process is alive.

A user who disables the remote server keeps agents running in the tray but no remote control. That is expected.

### 4.6 Settings UI

Add a "Background" section on the Notifications settings page (`src/components/SettingsPanel.tsx:915`), above the notification entries:

- Toggle id `closeToTray`, label "Keep Arc running in the tray", description "Closing the window hides Arc. Agents and the remote server keep running. Quit from the tray to stop them."
- Search index entry next to the existing notification entries (`src/components/SettingsPanel.tsx:200`), category `notifications`, section `Background`, keywords `tray`, `background`, `close`, `quit`.

## 5. Implementation phases

### Phase 1 - Tray and single instance (this repo)

1. Add `tray-icon` to the `tauri` Cargo feature and add `tauri-plugin-single-instance`.
2. Add `src-tauri/src/tray.rs` and register it in `src-tauri/src/lib.rs`.
3. Register the single-instance plugin before all other plugins/builders.
4. Add `app_hide_to_tray` and `app_quit` commands and register them in `generate_handler!`.
5. Add macOS `RunEvent::Reopen` handling in `app.run` to call `tray::show_main_window`.

### Phase 2 - Close-to-tray setting

1. Add `closeToTray` to `AppSettings`, defaults, validation, and bump `APP_SETTINGS_VERSION` to `11`.
2. Update the `onCloseRequested` handler in `src/App.tsx`.
3. Add the Settings toggle and search entry.
4. Add focus resync (`agent_reconcile` + thread refresh).

### Phase 3 - Verification and docs

1. Update `AGENTS.md` (the desktop app section) with the tray and background behavior, so future agents do not "fix" close-to-tray away.
2. Update `README.md` if it documents closing the app or the remote server lifetime.
3. Manual verification per section 6.

## 6. Test and verification plan

Automated:

- `cd src-tauri && cargo test`, `cargo fmt`, `cargo clippy`.
- `npm run build` (typecheck + desktop and remote bundles) and `npm run check:ui`.
- Rust unit test for the pure close-decision helper if one is extracted (`dirty -> prevent`, `tray on -> hide`, `tray off -> quit`). If the logic stays inline in React, rely on manual tests.

Manual on Linux:

1. Open Arc, enable the remote server, open the remote SPA on another device.
2. Close the window with no unsaved files. Window disappears; tray icon remains.
3. Start a chat, close the window, let it run for several minutes. Reopen from the tray: transcript is current and the run finished or is still running.
4. Remote SPA stays connected and can send a message and receive events while the window is hidden.
5. Close with unsaved files: dirty prompt still appears and prevents hiding.
6. Launch Arc from the app launcher while hidden: existing window appears, no second process and no port conflict.
7. Tray Quit: process, remote server, and provider children stop. Force-quit and relaunch: interrupted runs are recovered as failed/interrupted, not stuck.
8. Turn close-to-tray off: closing exits the app and the tray icon disappears.

Other platforms (when CI/hardware is available):

- Windows: tray icon, close hides, single instance focuses the existing window.
- macOS: dock close hides, tray opens, `Reopen` shows the window.

## 7. Risks and edge cases

- **Two processes, one data directory.** Prevented by the single-instance plugin. Do not ship close-to-tray without it.
- **Pending saves.** The close handler must keep running the dirty-file guard before hiding. Never hide with unsaved editor buffers without the guard.
- **Tray support on Linux.** Tauri uses an app-indicator backend. A minimal desktop without `libappindicator`/StatusNotifier support may show no icon. Startup should log a tray setup failure and the window must still work. Do not make tray setup fatal.
- **Quit kills running agents.** Document it. Recovery already handles interrupted runs. A confirmation is a follow-up.
- **macOS app lifecycle.** Closing the window on macOS does not normally quit; the explicit hide path is still correct. `RunEvent::Reopen` must show the window.
- **Hidden WebView throttling.** Rust continues; the UI may be stale until focus resync. Covered in 4.4.
- **Updates while hidden.** The updater UI runs in the WebView; a hidden app will not auto-install until shown. Not a regression from this plan.
- **Remote auto-start off.** Agents still run; remote control is unavailable. Expected.
- **Process-manager children.** Plugin child processes are also kept alive while hidden because the process persists. On quit they are shut down by the existing `RunEvent::Exit` handler.
- **Logout/session end.** The OS may send an exit request; the normal exit path still runs.

## 8. Optional polish (only if requested)

- Tray tooltip showing `"Arc — N agents running"`, updated from run start/finish by reading `AgentManager` state.
- Tray menu item "Stop all agents".
- Quit confirmation when `provider_status.active_runs > 0`, emitted to the frontend for a native-window dialog.
- Start-minimized setting.
- Autostart at login using a desktop autostart entry or the Tauri autostart plugin.

Do not implement these in the first pass.

## 9. Acceptance criteria

- Closing the window with close-to-tray on keeps the process, remote server, agents, and provider processes alive.
- Tray icon is visible while running; left-click and Show Arc restore the window.
- Quit from the tray stops everything and the tray icon.
- Launching a second instance focuses the first; no second process writes agent data.
- Dirty-file close protection still works.
- Existing remote behavior, agent runs, and recovery still pass `cargo test` and `npm run build`.

## 10. Assumptions and open decisions

- "App turned off" means the window is closed, not a full process quit. Confirmed by the user.
- Close-to-tray defaults to on.
- The tray icon is the running indicator; a live agent count is optional.
- No daemon and no login autostart in this pass.
- Provider processes are owned by the Tauri process, so keeping that process alive is the whole mechanism. No IPC changes are needed.
