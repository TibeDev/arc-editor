---
status: done
updated: 2026-12-04
---

> Archived 2026-12-04 after checking the code. The code is the source of truth; this plan is history.

> Desktop notifications and browser Web Push landed (`src-tauri/src/agent/notify.rs`, `src-tauri/src/push/`). The Android FCM part was superseded by `mobile-agent-notifications-direct.md`; there is no FCM code.

# Agent Completion Notifications

Status: proposal only. No source changes yet.

Update 2026-12-01: Android moved from FCM to a direct foreground-service connection. See `plans/mobile-agent-notifications-direct.md`; that plan supersedes the Android FCM parts of this one. Desktop OS notifications and browser Web Push stay as described here.

Date: 2026-12-01.

Related plan: `plans/background-agents-and-tray.md` (close-to-tray and surviving window close).

## 1. Goal

Notify the user when a **main chat** finishes, on:

1. The Arc desktop app as a native OS notification.
2. The remote website as a browser push notification, when served over HTTPS.
3. The Android app as a real push notification, with the app fully closed.

Subagents never trigger a notification. Only the top-level run of a chat does.

A notification fires only when the user is not looking at that chat:

- window unfocused or hidden -> notify
- window focused and that chat is the visible active chat -> do not notify
- window focused but the Agents tab is not visible -> notify

## 2. Non-goals

- Notifications while a full desktop quit is in progress. That requires the background daemon plan, not this one.
- iOS push in the first implementation. Credential and sender steps are documented in section 9 as a follow-up.
- Android foreground service to keep a WebSocket alive.
- Per-thread mute, notification actions other than "open the chat", sound choices, or grouping rules beyond one notification per finished run.
- In-app toast changes. The existing in-app message system is unrelated.

## 3. Current project findings

### Agent runs

- `src-tauri/src/agent/manager.rs:5536` `finish_run(app, state, thread_id, status, error)` is the single place a main run ends. Statuses are `completed`, `failed`, or `stopped`.
- It iterates active runs for the thread, persists each as `AgentRecord::Run`, emits `agent://run-updated`, sets thread `uiStatus` to `idle`/`error`, and emits `agent://thread-updated`.
- `src-tauri/src/agent/manager.rs:5258` `set_subagent_status` and `upsert_subagent` handle subagents through `agent://subagent-updated`. `finish_run` is never called for a subagent. Excluding subagents therefore needs no new filtering logic, only a regression test.
- `src-tauri/src/agent/manager.rs:39` `AgentState` is the in-memory source of truth. It has no notification settings, no active-thread marker, and no push state.
- `AgentThread` carries `title`, `projectId`, `uiStatus`, and `worktreePath` (`src/lib/agents/types.ts:30`).

### Desktop settings

- `src/lib/settings.ts:99` and `:202` already declare `agentNotifications: boolean` with default `true`, and `:409` normalizes it. It is currently unused: grep finds it only in `settings.ts`.
- Settings persist to `localStorage` key `arc.settings` (`src/App.tsx:1701`). Rust cannot read them, so any Rust-side behavior needs an explicit command.
- `src/components/SettingsPanel.tsx` has a Notifications category (`:39`, page at `:915`) and an AI category with an Agents section (`:858`). `agentNotifications` has no UI yet.
- `src/App.tsx:3451` already intercepts window close through `onCloseRequested` to guard dirty files.
- `src/App.tsx:1302` renders the Agents panel inside each editor group and hides inactive groups with CSS (`aria-hidden`), so `AgentsWorkspace` can stay mounted while not visible. Active group is `activeGroupId` (`src/App.tsx:1551`), active tab is `group.activePath`.

### Remote server and clients

- `src-tauri/src/remote/events.rs` forwards every agent event, including `agent://run-updated`, to WebSocket clients. The remote SPA already receives completions.
- `src-tauri/src/remote/rpc.rs:dispatch` is the RPC entry point with per-method scopes. Push registration belongs here.
- The remote SPA is a separate Vite build (`vite.remote.config.ts`, root `src/remote`, output `src-tauri/remote-dist`, `emptyOutDir: false`). Its `public/` directory is not used yet and is copied to the output root by Vite.
- `src-tauri/src/remote/server.rs:95` serves static files via a fallback and `resolve_static_asset`. A root-level `sw.js` will be served with no new route.
- `src/remote/transport.ts` is the WebSocket transport. `src/remote/RemoteApp.tsx` has tabs `files | agents | settings` and a Settings screen at `:336`.
- Tailscale Serve support exists (`src-tauri/src/remote/tailscale.rs:130` `enable_serve`), so an HTTPS origin is available. Plain LAN/Tailscale HTTP is not a secure context, so browser push cannot work there.

### Mobile app

- Separate Capacitor repo: `/home/tibevdb/Documents/Apps/arc-mobile/app` (appId `dev.arc.mobile`, Vite + React, Capacitor 8).
- It has its own copies of `src/lib/agents`, `src/components/agents`, `src/remote/transport.ts`, and talks to the same RPC server.
- No push or local-notification plugin is installed. No Firebase config exists.
- `src-tauri/src/remote/server.rs:24` already allows Capacitor origins (`capacitor://localhost`, `http://localhost`, and related).

### Dependencies present

- Rust: `tauri` 2 (no `tray-icon`/notification feature), `ureq`, `tokio`, `serde`.
- Frontend: no notification package.
- Floating crates confirmed available: `web-push = 0.11`, `jsonwebtoken = 12`.

## 4. Architecture

### 4.1 One completion gate, three transports

Add `src-tauri/src/agent/notify.rs`:

```rust
pub struct CompletionNotification<'a> {
    pub thread_id: &'a str,
    pub thread_title: &'a str,
    pub status: &'a str,          // "completed" | "failed"
    pub error: Option<&'a str>,
}

pub fn should_notify(
    enabled: bool,
    focused: bool,
    visible: bool,
    active_thread: Option<&str>,
    thread_id: &str,
) -> bool;

pub fn run_finished(app: &AppHandle, event: CompletionNotification<'_>);
```

`finish_run` calls `run_finished` once after processing runs, only when at least one run was active and the final status is `completed` or `failed`. `stopped` never notifies.

`run_finished`:

1. Checks `should_notify` using `AgentState.notify_enabled`, `AgentState.active_thread`, and `app.get_webview_window("main")` `.is_focused()` / `.is_visible()`.
2. Shows a desktop notification in Rust through `tauri-plugin-notification`.
3. Calls `push::notify_finished(...)` for remote web and Android push.
4. Returns immediately; both paths must not block under the `AgentState` mutex.

Desktop notification body is built from the thread title only: `"<title> finished"` or `"<title> failed"` with a truncated error. Never include prompt text, file contents, or provider output.

### 4.2 Desktop notification library

Use the official `tauri-plugin-notification` crate. All sends happen in Rust, so the frontend permission set does not need `notification:default`, and no npm package is required.

- Register `.plugin(tauri_plugin_notification::init())` in `src-tauri/src/lib.rs` next to the other plugins.
- On macOS, request permission at startup; on Linux and Windows the plugin uses the OS notification service directly. Missing notification daemons are a runtime no-op, not an error.
- Add a Rust command `agent_notification_test` so the Settings button can verify delivery.

### 4.3 Active-thread and preference state

Add to `AgentState`:

```rust
notify_enabled: bool,             // default true, synced from settings
active_thread: Option<String>,    // None unless the Agents tab is visible and focused
```

New commands, registered in `generate_handler!`:

- `agent_notification_prefs_set(enabled: bool)`
- `agent_active_thread_set(thread_id: Option<String>)`
- `agent_notification_test()`

Frontend sync:

- `src/lib/agents/api.ts` adds the three invokers.
- `src/App.tsx` calls `agent_notification_prefs_set` in the existing settings effect when `settings.agentNotifications` changes.
- `src/components/agents/AgentsWorkspace.tsx` accepts a `visible: boolean` prop. An effect calls `agent_active_thread_set(state.activeThreadId)` when `visible` and `null` otherwise, and on unmount. `src/App.tsx` passes `visible={group.id === activeGroupId && group.activePath === AGENTS_TAB_KEY}` through `EditorPane`.
- Also send `null` when `document.visibilityState` becomes `hidden`, and resend the active thread on `visible`.

The Rust focused/visible check is still authoritative. `active_thread` only suppresses the notification when the window is focused and the chat is actually on screen.

### 4.4 Remote browser push

Add `src-tauri/src/push/`:

- `mod.rs`: shared `PushStore`, preferences, `notify_finished`.
- `web.rs`: VAPID + Web Push delivery.
- `fcm.rs`: Firebase Cloud Messaging HTTP v1 delivery for Android.
- `store.rs`: `push.json` persistence.

`push.json` lives in `$APPDATA/dev.arc.ide/push.json`, mode `0600` on Unix. Shape:

```json
{
  "version": 1,
  "vapidPrivate": "<base64url>",
  "vapidPublic": "<base64url>",
  "web": [
    { "endpoint": "https://...", "p256dh": "...", "auth": "...", "createdAt": "..." }
  ],
  "devices": [
    { "token": "...", "platform": "android", "label": "Pixel", "createdAt": "..." }
  ],
  "fcmServiceAccount": "/absolute/path/service-account.json"
}
```

VAPID keys are generated once at first use with `p256` (EC P-256) and stored in `push.json`. `web-push` 0.11 builds and sends the encrypted payload.

New RPC methods in `src-tauri/src/remote/rpc.rs` (scope `agents:read` for reading the key and subscribing, `agents:admin` for unsubscribe):

- `push_vapid_public()` -> `{ publicKey }`
- `push_web_subscribe({ endpoint, p256dh, auth })`
- `push_web_unsubscribe({ endpoint })`
- `push_device_register({ token, platform, label })`
- `push_device_unregister({ token })`

Browser flow:

1. `src/remote/notifications.ts` registers a service worker only when `window.isSecureContext` and `'serviceWorker' in navigator`.
2. After a user gesture in remote Settings, request `Notification.requestPermission()`, call `pushManager.subscribe` with the VAPID public key, and send the subscription through RPC.
3. If not a secure context, the Settings row shows "Open Arc through HTTPS (Tailscale) to enable phone notifications" and no permission prompt runs.
4. `src/remote/public/sw.js` handles `push` and `notificationclick`. It suppresses the banner when a visible client already exists (`clients.matchAll` + `client.visibilityState === "visible"`). Clicking focuses or opens `/?thread=<threadId>`.
5. `RemoteApp.tsx` reads `?thread=` after bootstrap and calls `store.openThread`.

Server delivery:

- `push::notify_finished` clones subscriptions under the lock, drops the lock, then spawns a Tokio task or thread for network I/O.
- Web Push sends a JSON payload `{ "title": "<thread title>", "body": "Chat finished", "threadId": "...", "url": "/?thread=..." }`.
- Remove a subscription on `404`/`410` from the push service.
- Cap stored subscriptions at 32 and endpoints at 2048 bytes.

### 4.5 Android push (FCM HTTP v1)

Rust:

- `push/fcm.rs` reads the service-account JSON (project id, client email, private key, token URI).
- Builds a JWT with `jsonwebtoken` (RS256, audience `https://oauth2.googleapis.com/token`, scope `https://www.googleapis.com/auth/firebase.messaging`), exchanges it for an access token with `ureq`, and posts to `https://fcm.googleapis.com/v1/projects/<project_id>/messages:send`.
- Message: `notification { title, body }` plus `data { threadId }`, `android.priority = "high"`, `android.notification.channel_id = "arc_agents"`.
- On `UNREGISTERED` or HTTP 404, delete the device token.
- Never log the token, private key, or full service-account path in error messages. Log provider error codes only.

Configuration UI in desktop Settings:

- Notifications page, new "Android push" section.
- "Choose service-account JSON" uses the existing `@tauri-apps/plugin-dialog` open dialog.
- `push_fcm_set_service_account(path)` validates the file, copies it to `$APPDATA/dev.arc.ide/fcm-service-account.json` with `0600`, and stores the copy path in `push.json`. This avoids later breakage if the user moves the original.
- Show configured project id and a "Send test notification" button (`push_test`).

Mobile repo (`/home/tibevdb/Documents/Apps/arc-mobile/app`):

- Add `@capacitor/push-notifications`.
- Create a Firebase Android app with package `dev.arc.mobile`, download `google-services.json` into `android/app/`, add the Google Services Gradle plugin (`android/build.gradle` + `android/app/build.gradle`) per Capacitor's push documentation.
- Request permission after a successful connection, register with FCM, and send the token to Arc through `push_device_register`.
- `pushNotificationActionPerformed` opens the Agents tab and selects `data.threadId`.
- Handle `registrationError` with an in-app message, not a crash.
- No local-notification fallback in this plan; FCM covers the closed-app case.

## 5. Implementation phases

### Phase 1 - Desktop notifications (this repo)

1. Add `tauri-plugin-notification = "2"` to `src-tauri/Cargo.toml`; register the plugin in `src-tauri/src/lib.rs`.
2. Add `notify_enabled` and `active_thread` to `AgentState` and initialize them in `AgentManager::new`.
3. Add `src-tauri/src/agent/notify.rs` with `should_notify`, `run_finished`, and a unit test for every branch of `should_notify`.
4. Call `run_finished` from `finish_run` once per completion, excluding `stopped`, only when at least one run ended.
5. Add the three commands and register them in `generate_handler!`.
6. Add API wrappers in `src/lib/agents/api.ts`.
7. Sync `agentNotifications` from `App.tsx`; add `visible` plumbing from `App.tsx` through `EditorPane` into `AgentsWorkspace`; call `agent_active_thread_set`.
8. Add the Settings toggle `agentNotifications` under Notifications, plus a "Send test notification" button.
9. Keep `settings.agentNotifications` as the single switch. No new setting.

Acceptance: finish a chat while Arc is focused on it -> no OS notification. Finish a chat while Arc is on a file tab -> notification. Finish while the window is minimized or on another workspace -> notification. Interrupt a chat -> no notification. A subagent completing alone -> no notification.

### Phase 2 - Remote browser push (this repo)

1. Add `web-push = "0.11"`, `p256`, `jsonwebtoken`, and any base64 helper already covered by `base64 = "0.22"`.
2. Implement `push/store.rs` and `push/web.rs`; generate VAPID keys lazily.
3. Add `push_web_*` RPC methods and scope entries.
4. Add `src/remote/public/sw.js`; verify it lands at `src-tauri/remote-dist/sw.js` and is served at `/sw.js`.
5. Add `src/remote/notifications.ts` and a Notifications section in the remote Settings screen, including the HTTPS explanation.
6. Call `push::notify_finished` from `agent::notify::run_finished`.
7. Handle `?thread=` in `RemoteApp.tsx`.

Acceptance: with Tailscale Serve HTTPS, enabling notifications in the remote Settings produces a browser notification when a chat finishes while the tab is closed or hidden. With a visible tab, no banner. Over plain HTTP the toggle explains why it is unavailable. Clicking the notification opens that chat.

### Phase 3 - Android push (this repo + arc-mobile)

1. Implement `push/fcm.rs`, service-account import command, token storage, test command, and UI.
2. Add `push_device_*` RPC methods.
3. In the mobile repo, add Firebase config, the plugin, token registration, and tap navigation.
4. Document the Firebase setup steps in `plans/agent-completion-notifications.md` or the mobile repo README.

Acceptance: with the Android app fully closed, finishing a chat on Arc produces a system notification within a few seconds. Tapping it opens the chat. A failed chat says failed. Test notification works from desktop Settings.

### Phase 4 - iOS follow-up (documented, not implemented)

APNs needs an Apple Developer account, an APNs auth key (`.p8`), the key id, and the team id. The sender must use HTTP/2, which `ureq` does not support; add `reqwest` with HTTP/2 or use a dedicated APNs crate. The device registration shape and deep link are identical to Android, so only `push/apns.rs` and the credential UI need adding.

## 6. Risks and edge cases

- **Wayland focus detection.** `is_focused()` can report false when a popup or another compositor surface has focus. False negatives cause extra desktop notifications, never lost runs. Accept.
- **No notification daemon on Linux.** `show()` is a no-op; the test button should surface the error.
- **macOS permission.** Without `request_permission`, sends are dropped. Request at startup and on the test button.
- **Plain HTTP remote.** Browser push and service workers require a secure context. Only localhost and Tailscale Serve HTTPS qualify. The UI must say this instead of failing silently.
- **iOS Safari web push.** Only for an installed home-screen PWA on iOS 16.4+. Not a supported target for this plan.
- **Credential handling.** The FCM service-account file is a secret. Copy it into app data with `0600`, never log it, never commit it. `google-services.json` is client config but still should not be committed without review.
- **Notification storms.** One send per finished main run. Chat title only. `stopped` is silent.
- **Remote/mobile duplicate while the chat is open.** The service worker suppresses when any visible client exists, but it cannot tell which chat is visible. A phone notification can arrive while the same chat is open elsewhere. Accept for now.
- **Lock contention.** Push network calls must happen after releasing `AgentState`. Spawn a worker and clone everything needed first.
- **Push service churn.** Prune 404/410 subscriptions and `UNREGISTERED` tokens. Cap the store.
- **Subagents.** Do not call `run_finished` from `set_subagent_status`/`upsert_subagent`. Add a regression test that asserts a subagent-only update does not send.
- **Firebase project confusion.** `google-services.json` (mobile client) and the FCM service-account JSON (server sender) are different files. The UI copy must say so.

## 7. Test and verification plan

Rust:

- Unit tests for `should_notify` branches: disabled, stopped, focused+active, focused+other-thread, focused+tab-hidden, unfocused, hidden window.
- Unit tests for `PushStore` load/save, VAPID key stability across restarts, subscription pruning, and FCM JWT claims (no network).
- Test that `/sw.js` resolves through `resolve_static_asset` with JavaScript content type and no path traversal.
- `cd src-tauri && cargo test`, `cargo fmt`, `cargo clippy`.

Frontend:

- `npm run build` (typecheck + both bundles) and `npm run check:ui`.

Manual:

1. Desktop: focused active chat, focused other tab, minimized window, hidden window (after the tray plan lands).
2. Set `agentNotifications` off and repeat; nothing fires.
3. Remote over Tailscale Serve HTTPS: subscribe, background the tab, finish a chat, click the notification.
4. Remote over HTTP: confirm the unsupported message.
5. Android: install a release APK, force-stop the app, finish a chat, tap the notification.
6. Send the test notification from Settings for desktop, web, and Android.

## 8. Acceptance criteria

- A finished main chat produces exactly one notification per configured target.
- A subagent completion produces none.
- A user-stopped run produces none.
- No notification appears when the user is staring at that chat in a focused window.
- Desktop, remote HTTPS browser, and closed Android app all work.
- No secrets, provider tokens, prompts, or file contents appear in notifications, logs, or `push.json` beyond the required subscription material.
- Existing agent event behavior, remote parity, and settings migrations still pass `cargo test` and `npm run build`.

## 10. Firebase setup (manual, Phase 3)

Arc does not create Firebase projects or credentials.

1. In the Firebase console, create or choose a project and add an Android app with package `dev.arc.mobile`.
2. Download the client `google-services.json` into `arc-mobile/app/android/app/`. The Gradle config applies the Google Services plugin only while that file exists. This client file is not the server credential.
3. Enable Firebase Cloud Messaging, then create a service account with the Firebase Messaging API enabled.
4. Download the service-account JSON and import it in desktop **Settings → Notifications → Android push**. Arc validates it, copies it to app data as `fcm-service-account.json` with mode `0600`, and stores only that path in `push.json`.
5. Build and install the Android app from the Capacitor project, open it once while connected to Arc so it registers its FCM token, then use **Send test** in the same settings section.
6. Finish a chat with the Android app fully closed; tapping the notification opens that chat.

Never commit either credential file. iOS remains the follow-up described in Phase 4.


- "Finished" means run status `completed` or `failed`; `stopped` is silent.
- Desktop notifications are OS-level, not the existing in-app toasts.
- The FCM service-account file will be provided by the user; Arc does not create Firebase projects.
- iOS is a documented follow-up, per the chosen scope.
- If Firebase setup is not ready when Phase 3 starts, Phases 1 and 2 still ship independently.
