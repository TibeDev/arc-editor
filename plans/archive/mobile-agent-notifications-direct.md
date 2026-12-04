---
status: done
updated: 2026-12-04
---

> Archived 2026-12-04 after checking the code. The code is the source of truth; this plan is history.

# Mobile Agent Notifications via Direct Connection

Status: proposal only. No source changes yet.

Date: 2026-12-01.

Supersedes the Android FCM part of `plans/agent-completion-notifications.md`. Desktop OS notifications and browser Web Push from that plan stay.

Related: `plans/background-agents-and-tray.md` (keeps the remote server alive after the window closes).

## 1. Goal

Deliver an Android notification when a **main chat** finishes while the Arc mobile app is closed, without Google Firebase, without a hosted relay, and without an extra app.

Mechanism: a foreground service inside Arc's own Android app holds a WebSocket to the existing Arc remote server on the user's PC. The PC is the only "relay"; no new binary, account, or third-party service is involved.

User-visible behavior:

- Mobile Settings has an "Agent notifications" toggle.
- Turning it on requests notification permission, optionally asks for battery-optimization exemption, and starts a persistent background connection.
- A permanent low-priority "Arc notifications on" notification appears while the connection is active. This is required by Android.
- Finishing a chat on the PC shows "Arc - Chat finished" on the phone. Failed chats show "Chat failed".
- Tapping the notification opens the Agents tab and that chat.
- Turning the toggle off stops the service and removes the permanent notification.
- No notification for subagents, user-stopped runs, or when the Arc app is in the foreground.

## 2. Non-goals

- Notifications when the PC is off, asleep, or Arc is fully quit. The remote server dies with the process.
- A separate relay server, self-hosted or hosted. The existing remote server is the connection point.
- UnifiedPush, ntfy, or any third-party distributor app.
- Firebase, FCM, or Google Cloud.
- iOS closed-app notifications. iOS does not permit this pattern; APNs remains the only option and is a separate future plan.
- Start-on-boot. Android 15+ forbids starting a `remoteMessaging` foreground service from `BOOT_COMPLETED`. The service starts when the app is opened and is restarted by the system if killed while enabled.
- Monitoring multiple Arc environments at once. One active environment is monitored.
- Chat titles or message content in notifications. Body stays generic to avoid lock-screen leaks.

## 3. Why not a relay

A relay only stores or forwards a message. It cannot wake a closed Android app by itself. Closed-app delivery needs one of:

| Transport | Google | Extra app | Reliability | Work |
| --- | --- | --- | --- | --- |
| FCM | yes | no | highest | already implemented, per-user Firebase setup |
| UnifiedPush/ntfy | no | yes (distributor) | good | native plugin plus user install |
| Foreground service + direct WebSocket | no | no | medium, OEM-dependent | native service, no server infra |

The chosen option is the third. It also satisfies "hosted from the user's device" because the existing remote server on the PC is the endpoint.

Android accepts a persistent connection only while a foreground service is running. The operating system requires the permanent notification; there is no supported way to keep a closed app connected silently. The notification is the visible cost.

## 4. Current project findings

### Desktop

- `src-tauri/src/push/mod.rs` delivers to browser subscriptions and FCM device tokens. `deliver` loops `snapshot.devices`, calls `fcm::Sender`, and prunes `UNREGISTERED` tokens.
- `src-tauri/src/push/fcm.rs` builds a Google OAuth JWT and posts to FCM HTTP v1.
- `src-tauri/src/push/store.rs` defines `PushDevice`, `devices`, `fcm_service_account`, `set_service_account`, and copies the credential to `fcm-service-account.json` with mode `0600`. `STORE_VERSION = 1`.
- `src-tauri/src/push/mod.rs` commands: `push_status`, `push_fcm_set_service_account`, `push_test`. Registered in `src-tauri/src/lib.rs:4496`.
- `src-tauri/src/remote/rpc.rs:30` maps `push_device_register` to `agents:read` and `push_device_unregister` to `agents:admin`; handlers are at `:143` and `:148`.
- `src/lib/agents/types.ts:229` `PushStatus` has `fcmProjectId` and `fcmConfigured`. `src/lib/agents/api.ts:115` exposes `pushStatus`, `setFcmServiceAccount`, `testPush`.
- `src/components/SettingsPanel.tsx` has an "Android push" section (`:976`) with a service-account file picker, project id, and test button, plus `pushStatus` state and handlers.
- `src-tauri/Cargo.toml:40-41` has `jsonwebtoken` only for FCM. `web-push`, `p256`, and `ureq` serve browser Web Push.
- Browser Web Push is independent and stays: `src/remote/public/sw.js`, `src/remote/notifications.ts`, `push_vapid_public`, `push_web_subscribe`, `push_web_unsubscribe`.
- Remote events carry runs: `src-tauri/src/remote/events.rs` forwards `agent://run-updated`, `agent://thread-updated`, and other agent events to every WebSocket client. The run payload is `AgentRun` with `threadId` and status (`src/lib/agents/types.ts:101`).
- Remote WebSocket endpoint: `/api/ws?session=<token>`; auth accepts the session query parameter (`src-tauri/src/remote/server.rs:414`). The mobile `websocketUrl()` in `arc-mobile/app/src/connection.ts` builds it.
- The desktop process keeps the server alive while the window is hidden (tray plan). A full Quit stops it.
- Main-run completion is emitted only through `finish_run`; subagents use `agent://subagent-updated` and never call it. `stopped` runs are terminal events too and must be filtered on the phone.

### Mobile app

- Repo root `/home/tibevdb/Documents/Apps/arc-mobile`, app in `app/`, branch `dev-branch`, appId `dev.arc.mobile`.
- Capacitor 8, target SDK 36, min SDK 26 (Android 8).
- Current FCM integration:
  - `package.json` has `@capacitor/push-notifications`.
  - `src/lib/push.ts` requests permission, creates channel `arc_agents`, registers with FCM, sends `push_device_register`, and handles `pushNotificationActionPerformed`.
  - `src/remote/RemoteApp.tsx:13` imports it; `:138` registers after connect; `:149` handles taps.
  - `android/build.gradle:11` has the Google Services classpath. `android/app/build.gradle:67` applies the plugin when `google-services.json` exists.
  - `android/app/src/main/AndroidManifest.xml` has no foreground service or notification permissions.
- `src/connection.ts` stores environments in `@aparajita/capacitor-secure-storage`, including `environmentId`, `credential`, routes, and the last route. `websocketUrl()` uses the active route.
- Settings is inline in `src/remote/RemoteApp.tsx` (`tab === "settings"`, rendering around `:356`), not a separate screen.
- `@capacitor/app` is installed and can report app foreground state.
- The mobile store already handles `agent://run-updated`; opening a thread is `store.openThread(threadId)`.

## 5. Architecture

### 5.1 Data flow

1. Arc desktop `finish_run` emits `agent://run-updated` for the main run.
2. The remote server forwards the event to every WebSocket client.
3. The Android foreground service receives it, filters to `completed` or `failed`, checks that the Arc app is not in the foreground, and posts a local notification.
4. Tapping the notification launches `MainActivity` with the `threadId` extra.
5. The Capacitor plugin emits the pending thread id; `RemoteApp` switches to the Agents tab and calls `store.openThread(threadId)`.

No desktop-to-phone push request exists. The phone observes the same event stream as the remote website.

### 5.2 Android service type

Use `remoteMessaging`:

```xml
<uses-permission android:name="android.permission.FOREGROUND_SERVICE" />
<uses-permission android:name="android.permission.FOREGROUND_SERVICE_REMOTE_MESSAGING" />
<uses-permission android:name="android.permission.POST_NOTIFICATIONS" />
<uses-permission android:name="android.permission.INTERNET" />
<uses-permission android:name="android.permission.ACCESS_NETWORK_STATE" />
<uses-permission android:name="android.permission.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS" />
```

`dataSync` is wrong: Android 15+ caps it at 6 hours per 24-hour period and forbids starting it from `BOOT_COMPLETED` ([foreground service timeouts](https://developer.android.com/develop/background-work/services/fgs/timeout), [service types](https://developer.android.com/develop/background-work/services/fgs/service-types)). `remoteMessaging` has no listed timeout and is the type Home Assistant uses for its persistent local push connection. It is not allowed to start from `BOOT_COMPLETED`, which matches the no-boot-autostart decision. If Play Store review rejects the declaration, fall back to `specialUse` with the subtype `agent completion notifications`; the rest of the design is unchanged.

### 5.3 Capacitor plugin API

Add a local Android plugin registered from `MainActivity` (no separate npm package):

```ts
type StartOptions = {
  environmentId: string;
  environmentLabel: string;
  routes: string[]; // base URLs, active route first
  credential: string;
};

AgentNotifications.start(options): Promise<void>
AgentNotifications.stop(): Promise<void>
AgentNotifications.status(): Promise<{
  enabled: boolean;
  connected: boolean;
  route: string | null;
  lastError: string | null;
  batteryOptimized: boolean;   // true when exemption is missing
  notificationsGranted: boolean;
}>
AgentNotifications.setForeground(options: { foreground: boolean }): Promise<void>
AgentNotifications.requestNotifications(): Promise<{ granted: boolean }>
AgentNotifications.openBatterySettings(): Promise<void>
AgentNotifications.consumeLaunchThread(): Promise<string | null>
AgentNotifications.addListener("notificationAction", cb: (threadId: string) => void)
AgentNotifications.addListener("connection", cb: (status: { connected: boolean; route: string | null }))
```

`start` stores `environmentId`, label, routes, and credential in `EncryptedSharedPreferences` (AndroidX Security Crypto). It does not store the credential in normal preferences or logs.

### 5.4 Service behavior

New Kotlin service `AgentNotificationService`:

- `startForeground` with `FOREGROUND_SERVICE_TYPE_REMOTE_MESSAGING`, channel `arc_background`, low importance, ongoing, text "Connected to <host>" or "Waiting for <host>".
- Opens an OkHttp WebSocket to `<route>/api/ws?session=<credential>`, trying the active route first and then the remaining routes with a short connect timeout.
- Exponential backoff with jitter, capped at 60 seconds. Reconnects on network changes (`ConnectivityManager.NetworkCallback`) and on process restart (`START_STICKY`).
- Sends an application-level ping every 25 seconds to match the server heartbeat, or relies on OkHttp's ping interval; a dead socket must not look connected.
- Parses text frames. Only `{"event":"agent://run-updated","payload":{...}}` with `status` `completed` or `failed` produces a notification.
- Ignores `stopped`, `starting`, `running`, `waiting`, `agent://subagent-updated`, and every other event.
- Deduplicates terminal events with a bounded in-memory set keyed by `runId:status` (cap 200). A reconnect must not replay old notifications; the server does not replay events.
- Suppresses notifications while `foreground == true`, set by the JS layer on `appStateChange`.
- Posts channel `arc_agents` notifications with title `"Arc"`, body `Chat finished` or `Chat failed`, `setAutoCancel(true)`, and a content `PendingIntent` to `MainActivity` with `threadId`.
- On `401`/revoked session, stops the socket, sets `lastError = "Arc session expired"`, and keeps the ongoing notification in "Waiting for Arc" until the user reopens the app. Do not loop on unauthorized.
- A "Turn off" action on the ongoing notification stops the service. Broadcast receiver, no app launch.

Foreground state:

- `MainActivity`/plugin reports `onResume` -> `setForeground(true)`, `onPause` -> `setForeground(false)`. JS calls the same on `@capacitor/app` `appStateChange` as a backup.
- While foreground, the service still keeps the socket open but suppresses banners.

Notification tap, warm and cold:

- Warm: `PendingIntent` with `singleTask` calls `onNewIntent`; plugin stores the thread id and emits `notificationAction`.
- Cold: `MainActivity` launches with the extra; plugin `load()` reads `getIntent()` and holds it until JS calls `consumeLaunchThread()`. `RemoteApp` calls this on mount and after resume.
- Clear the intent extra after consuming so a later resume does not reopen the same chat.

### 5.5 Mobile settings

Add an "Agent notifications" section to the existing settings tab in `src/remote/RemoteApp.tsx`:

- Toggle bound to a local `enabled` flag in SecureStorage.
- On enable, in order:
  1. Fail with "Connect to an Arc host first" when no active environment exists.
  2. Request `POST_NOTIFICATIONS` (Android 13+); if denied, keep the toggle off and explain.
  3. If battery optimization is active, show an Arc dialog: "Android may pause the connection. Allow Arc to run in the background?" Buttons: "Open settings" (`openBatterySettings`) and "Not now". This replaces the relay-download prompt: there is nothing to download, only a system permission to grant.
  4. Call `AgentNotifications.start({ environmentId, environmentLabel, routes, credential })`.
  5. Persist `enabled` and show live status from `status()` plus the `connection` listener.
- On disable: `stop()`, clear the stored credential and route list, persist `enabled = false`.
- On environment switch or environment removal: stop the service, and if enabled for the previous environment, restart with the new one only after the user confirms.
- Show status text: "Connected", "Waiting for Arc", "Arc session expired. Open Arc to reconnect.", or the last error.
- Explain: "Keeps a background connection to Arc on your computer. Android shows a permanent notification. Requires Arc to be running and reachable (same Wi-Fi or Tailscale)."

There is no desktop toggle. Notifications are produced and controlled on the phone, where the permission lives. The desktop Settings "Android push" FCM section is removed.

## 6. Desktop changes

### 6.1 Remove FCM only

Keep browser Web Push exactly as is.

1. Delete `src-tauri/src/push/fcm.rs` and its `pub mod fcm;`.
2. `src-tauri/src/push/mod.rs`:
   - Remove the `devices` branch from `deliver` and the `devices` field from `Snapshot`.
   - Remove `push_fcm_set_service_account` and the `Path` import.
   - Keep `push_status` and `push_test` for browser subscriptions.
3. `src-tauri/src/push/store.rs`:
   - Bump `STORE_VERSION` to `2`.
   - Remove `PushDevice`, `devices`, `fcm_service_account`, `add_device`, `remove_device`, `device_register`, `device_unregister`, `set_service_account`, `project_id_from_file`, `MAX_DEVICES`, and `FCM_FILE_NAME`.
   - On load, best-effort delete the legacy `<data dir>/fcm-service-account.json` so a previously copied secret does not linger.
   - `PushStatus` keeps only `web_subscriptions`.
   - Update tests: old JSON containing `devices` and `fcmServiceAccount` still loads (unknown fields ignored), VAPID keys persist, web subscription pruning works, legacy secret file is removed.
4. `src-tauri/src/remote/rpc.rs`: remove `push_device_register`/`push_device_unregister` from `scope_for` and `dispatch`.
5. `src-tauri/src/lib.rs`: remove `push_fcm_set_service_account` from `generate_handler!`.
6. `src/lib/agents/types.ts`: drop `fcmProjectId` and `fcmConfigured` from `PushStatus`.
7. `src/lib/agents/api.ts`: remove `setFcmServiceAccount`.
8. `src/components/SettingsPanel.tsx`: remove the "Android push" section, `pushStatus` FCM fields, `chooseServiceAccount`, and the related dialog code. Keep "Send push test" only if it still makes sense for browser subscriptions; either keep it with the web count or move it under a "Browser push" label.
9. `src-tauri/Cargo.toml`: remove `jsonwebtoken` if no other use.
10. `AGENTS.md`: update the push paragraph. It currently mentions "FCM device tokens". Replace with: mobile notifications use the Android foreground service, no FCM; `src-tauri/src/push/` covers browser Web Push only.

### 6.2 Server behavior

No new RPC, no new setting, no new port. The Android service uses the existing `/api/ws` and the existing session credential. It only reads events.

Hardening follow-up, not required now: mint a read-only session (`agents:read`) for the service and let the desktop revoke it from the sessions list. The current mobile credential already grants full operation, so this would reduce blast radius but adds session-management scope. Document it as a future improvement.

## 7. Mobile changes

### 7.1 Remove FCM

1. `package.json`: remove `@capacitor/push-notifications` and run `npm install` / `npx cap sync android`.
2. Delete `src/lib/push.ts`.
3. `src/remote/RemoteApp.tsx`: remove `registerPushNotifications` and `onPushOpened` imports and effects. Replace with the new notification service setup.
4. `android/build.gradle`: remove the `com.google.gms:google-services` classpath.
5. `android/app/build.gradle`: remove the Google Services plugin block and any Firebase dependency.
6. Delete `android/app/google-services.json` if present.
7. Remove Firebase setup instructions from the mobile README or docs.

### 7.2 Add the native plugin and service

Files under `android/app/src/main/java/dev/arc/mobile/`:

- `AgentNotificationsPlugin.kt`: Capacitor plugin with the API in 5.3; registers lifecycle, reads launch intent, forwards events.
- `AgentNotificationService.kt`: foreground service, WebSocket loop, notification channels, reconnect, dedupe.
- `RunEventFilter.kt`: pure Kotlin object with `shouldNotify(eventJson, appForeground, seenKey)` so a JVM unit test covers filtering and dedupe.
- `BootReceiver.kt`: not added in this pass.

`MainActivity.kt`: call `registerPlugin(AgentNotificationsPlugin::class.java)` in `onCreate` before `super`/bridge setup as Capacitor requires, and forward `onNewIntent` if the plugin API does not cover it.

`AndroidManifest.xml`: add permissions from 5.2 and:

```xml
<service
  android:name=".AgentNotificationService"
  android:exported="false"
  android:foregroundServiceType="remoteMessaging" />
```

Dependencies: OkHttp (Capacitor already brings a compatible version; declare explicitly), AndroidX Security Crypto for `EncryptedSharedPreferences`. ProGuard is not enabled for the debug flow; no extra rules.

### 7.3 Service implementation details

- Use `OkHttpClient.Builder().pingInterval(25, TimeUnit.SECONDS).retryOnConnectionFailure(true)`.
- Build the WS URL with `HttpUrl` and the session query; never put the credential in a log line.
- Accept `http://`, `https://`, `ws://`, `wss://` base inputs by normalizing to `http`/`https` then `/api/ws`.
- Try routes sequentially with a 4-second connect timeout; mark connected only after the WebSocket `onOpen`.
- On `onFailure`/`onClosed`: update ongoing text, schedule reconnect with `min(60000, 1000 * 2^attempt)` plus jitter, reset attempts on success.
- On `onMessage`: parse with `org.json` or Moshi; ignore unknown shapes.
- Notification content is generic. Do not read `item` text or prompts.
- Clear the launch extra after emitting.
- Stop cleanly on `onDestroy`: close socket, cancel callbacks, remove notification.

## 8. Implementation phases

### Phase 1 - Desktop FCM removal

Complete section 6. Verify `cargo test`, `cargo fmt`, no remaining FCM references, and browser push tests still pass.

### Phase 2 - Android plugin and service

Complete sections 7.1 and 7.2 plus the service loop. Add the JVM test for `RunEventFilter`.

### Phase 3 - Mobile UI and lifecycle

Complete sections 7.3 and 5.5: toggle, permission prompt, battery prompt, status, foreground reporting, environment switch/clear, notification tap.

### Phase 4 - Docs and verification

- Update `AGENTS.md` and the mobile README.
- Add a note to `plans/agent-completion-notifications.md` that Android moved from FCM to the direct foreground service.
- Run the manual matrix in section 9.

## 9. Test and verification plan

Automated:

- `cd src-tauri && cargo test`, `cargo fmt`, `cargo clippy` (ignore pre-existing warnings outside changed files).
- `npm run build` and `npm run check:ui` in the desktop repo.
- `npm run build` in `/home/tibevdb/Documents/Apps/arc-mobile/app`.
- Kotlin JVM unit test for `RunEventFilter`: completed/failed notify; stopped/running/subagent/other events do not; foreground suppresses; duplicate run id does not notify twice; dedupe set is bounded.
- Rust tests for store migration, legacy secret deletion, and web push status.

Manual Android (requires a device and the PC reachable over Wi-Fi or Tailscale):

1. Enable notifications, grant permission, grant battery exemption. Ongoing notification appears.
2. Put Arc in the tray, start a chat on the PC, switch to another phone app. Notification "Chat finished" arrives. Tap opens the correct chat.
3. Background the Arc app while the same chat is visible; finish it. The service sees foreground false and notifies. Accept.
4. Keep the Arc app in the foreground; finish a chat. No banner; the UI updates.
5. Stop a run manually. No notification.
6. Let a subagent finish alone. No notification.
7. Force a failure. "Chat failed" appears.
8. Swipe Arc away from recents. Service stays, reconnect text still says connected, notification still arrives.
9. Toggle off. Service stops, permanent notification disappears, no further alerts.
10. Reboot the phone. Service does not auto-start (documented). Open Arc; if the toggle is on, the service starts again.
11. Put the PC to sleep. Ongoing notification changes to "Waiting for Arc". Wake the PC. Connection recovers and notifications resume.
12. Revoke mobile sessions on the desktop. Service reports "Arc session expired" and stops retrying until the app is reopened.
13. Open the remote website on the same phone/browser while the app is closed. Web Push still works independently.
14. Confirm no `google-services.json`, no Firebase Gradle plugin, and no `@capacitor/push-notifications` remain.

## 10. Risks and edge cases

- **Android may still kill the service.** Some OEMs (Xiaomi, Samsung, OnePlus) aggressively kill foreground services. Battery exemption reduces but does not eliminate this. No non-FCM solution can guarantee delivery.
- **Doze and sleep.** Network access can be delayed in Doze even with a foreground service; the battery exemption prompt matters. Notifications may arrive late after long idle.
- **PC sleep/offline.** No connection, no notifications. The ongoing notification shows waiting. This is the cost of hosting everything on the PC.
- **Full Arc quit.** Tray Quit stops the remote server and therefore mobile notifications. Only window close keeps them.
- **Battery cost.** One persistent socket plus wakeups. Acceptable for a developer tool; disclose it in the UI.
- **Permanent notification.** Required by Android. Users cannot hide it while notifications are enabled.
- **Play Store foreground service policy.** `remoteMessaging` must be declared in Play Console. If rejected, switch to `specialUse` with a clear subtype. Sideloaded builds are unaffected.
- **Credential on device.** The service needs the session credential to authenticate the WebSocket. Store it encrypted, never log it, clear it on disable, and prefer HTTPS/Tailscale. A stolen phone with an unlocked keystore can still use it.
- **Cleartext LAN.** The app allows cleartext. A session token in a query string over plain HTTP is sniffable on the same network. Recommend Tailscale Serve HTTPS in the settings copy.
- **Session expiry.** Sessions expire after 30 days. The service must surface the error and stop retrying, not spin.
- **Duplicate notifications.** Two service instances (for example after an environment switch) could notify twice. Use a single service with a fixed action and stop before restart; dedupe by run id within a process.
- **Foreground flag race.** If `onPause` is missed, a banner may appear while the app is open. Set the flag on both native lifecycle and JS `appStateChange`.
- **Missed runs.** Events are live only. A run that finishes while the phone is disconnected produces no notification, by design. No replay storms.
- **Multiple environments.** Only one is monitored. Switching requires a service restart; document it.
- **Notification content.** Generic on purpose. The thread id travels in the intent, not in visible text.
- **iOS.** Not supported. The mobile app must hide or disable the toggle on iOS with an explanation.

## 11. Acceptance criteria

- With Arc running (window may be hidden in the tray) and the phone on the same network or Tailscale, a finished main chat produces one Android notification while the Arc app is closed.
- Failed runs produce "Chat failed"; stopped runs and subagents produce none.
- Tapping opens the correct chat, warm or cold.
- Disabling the toggle removes the permanent notification and stops alerts.
- No Firebase, FCM, Google services, ntfy, UnifiedPush, or separate relay is required.
- Desktop browser Web Push and desktop OS notifications keep working.
- Existing `cargo test`, `npm run build`, `npm run check:ui`, and mobile `npm run build` pass.

## 12. Assumptions and open decisions

- The user accepts the permanent Android notification, battery cost, and the PC being on, in exchange for no Google and no extra app.
- One active environment is monitored; multi-environment is a future change.
- Notifications are generic; no chat title or content.
- No boot autostart.
- Browser Web Push remains for the remote website; only Android FCM is removed.
- The service uses the existing full session credential. A read-only service session is a documented hardening follow-up, not part of this pass.
