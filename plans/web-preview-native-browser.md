---
status: draft
updated: 2026-12-10
---

# Web preview: native embedded browser

## Goal

Replace the iframe-based web preview with a native child webview per preview tab, modeled on T3 Code's browser panel. The preview should load sites that block framing, feel responsive, keep tabs alive when switching, and have real browser chrome: back and forward, reload and stop, zoom, open externally, loading state, and a clear error state.

Success for the user:

- A page loads in the preview when the same URL is blocked by `X-Frame-Options` or CSP `frame-ancestors`.
- Back and forward use the page's real navigation history.
- Switching tabs keeps the page and its scroll position.
- Reload, stop, zoom, and open-in-system-browser work.
- The panel shows progress while loading and a useful message when a page fails.
- The preview does not cover Arc's own dialogs, menus, or command palette.

## Scope and non-goals

In scope:

- One native child webview per preview tab, created on demand.
- Real navigation history, reload/stop, zoom, open external.
- Loading and failure states.
- Stable tabs: hide inactive webviews, do not destroy and recreate them.
- Correct bounds during split resize, panel resize, and window resize.
- Hide the native view while Arc overlays it, while dragging a tab or file, and while the preview tab is inactive.
- Keep the existing "Serve workspace files" action and live reload server.
- Remove the now-unused iframe path and `preview_frame_check` command.
- Cross-platform compilation. Full native history and keyboard forwarding are implemented for Linux first; Windows and macOS keep a Tauri-based fallback.

Non-goals:

- Element picking, annotations, screenshots, recordings, agent cursor, or agent automation.
- Chromium fallback or a server-owned headless browser stream.
- DevTools UI, cookie/cache UI, downloads UI, find-in-page, picture-in-picture, or device emulation.
- A new tab manager outside the existing preview tabs.
- Changing plugin API preview behavior beyond what already calls `openPreview`.

## Findings

Verified on 2026-12-10 against the `dev-branch` worktree.

Current preview:

- `src/components/WebPreview.tsx` renders `<iframe src={tab.url}>` inside `.web-preview-stage`.
- It calls `invoke<boolean>("preview_frame_check", { url })` before showing the page and switches to a blocked state when the backend reports `X-Frame-Options` or CSP `frame-ancestors` denial.
- Back and forward are a small local URL history stack, not the page's real history. Reload remounts the iframe with a new key.
- There is no zoom, stop, loading progress, or page failure state.
- `src/app/EditorPane.tsx` renders one `.preview-host` per preview tab and keeps inactive hosts mounted with `display: none`. `src/components/WebPreview.css` hides `.preview-host` unless `.active`.
- `src/app/hooks/useTerminalsAndPreviews.ts` owns preview tabs. `openPreview(url)` adds `{ key, url, title }` with key prefix `internal:preview:` from `src/app/constants.ts`.
- `src-tauri/src/preview.rs` already has a local HTTP server with live reload (`preview_server_start`, shared with `plugin_local_server_*`) and the frame-header check (`preview_frame_check`).
- Commands are registered in `src-tauri/src/lib.rs` around the `preview_server_start` and `preview_frame_check` entries.
- `src-tauri/Cargo.toml` uses Tauri 2 with only the `tray-icon` feature; the lockfile has Tauri 2.12.5 and wry 0.57.1. Direct Linux dependencies are `gtk 0.18.2` and `webkit2gtk 2.0.2`.
- `src-tauri/src/linux_webview.rs` touches the main WKWebView through `with_webview` and uses `webkit2gtk`/`gtk` types plus `dlsym` for one WebKit setting.
- `src-tauri/capabilities/default.json` is scoped to the `"main"` window. Preview webviews will have different labels, so they must not receive this capability.

Why the current preview is slow and fails:

- Plain iframes are blocked by `X-Frame-Options` and CSP `frame-ancestors`. The frame check then shows a dead end instead of a browser.
- The iframe shares Arc's web process and page constraints, so heavy sites affect the whole app.
- The local history stack cannot represent redirects, `pushState`, or form submissions.
- The frame check adds a network round-trip before the page appears.

T3 Code reference, inspected from `pingdotgg/t3code`:

- `apps/web/src/browser/HostedBrowserWebview.tsx` uses one Electron `<webview>` per preview tab and keeps guests mounted.
- `apps/web/src/browser/ElectronBrowserHost.tsx` renders sessions in a stable order by `runtimeTabId`, not by last update, because moving an Electron guest in the DOM can destroy it. Hiding and reordering were treated as the dangerous cases.
- `apps/desktop/src/preview/Manager.ts` owns per-tab Chromium `WebContents`, tracks navigation state, title, URL, zoom, loading, and session partition.
- `apps/web/src/components/preview/PreviewChromeRow.tsx` defines the compact chrome row: back, forward, refresh-or-stop, URL input, open in system browser, optional actions, and a loading progress bar.
- `apps/web/src/components/preview/PreviewView.tsx` covers empty, unreachable, loading, and tab states.
- T3 keeps native rendering attached for zero-latency display and uses a stable tab identity so a tab never loses its guest.

Tauri facts relevant to the design:

- Child webviews require the Tauri `unstable` Cargo feature and `Window::add_child`.
- Tauri 2.13.0 and wry 0.58 contain the Linux fix that places child webviews at their requested bounds instead of stacking them in the window's GTK box. Older versions ignore or misplace bounds on Linux.
- Tauri 2.13 raises the Rust MSRV to 1.92 and moves its Linux stack to `gtk 0.19` and `webkit2gtk 3`. The local Rust is 1.99.1, so MSRV is not a blocker.
- A native child webview is drawn above the window's HTML. It cannot be covered by React content within its bounds. It must be hidden when an Arc overlay or drag interaction needs the area.
- Tauri child webview labels must be stable and match `a-zA-Z0-9-/:_`.

## Decisions

### Use a native child webview per preview tab

Chosen over:

- Keeping an iframe: cannot fix framing denial or isolation.
- A separate `WebviewWindow`: cannot be docked as an editor panel without a second window or fragile parenting.
- A server-owned Chromium stream: much larger scope, worse latency on the desktop, and the user explicitly chose the native path.

Native child webviews are the closest Tauri equivalent to T3's hosted Electron guest. They bypass frame headers, isolate page failures better than an iframe, and let Arc use the OS web engine.

Accepted limitation: WebKitGTK is not Chromium. Some Chromium-only sites may still fail. The plan does not add a Chromium fallback.

### Upgrade Tauri before building the panel

Update to Tauri 2.13.x and wry 0.58.x, add the `unstable` feature, and align direct `gtk`/`webkit2gtk` dependencies with the versions Tauri uses. Port `src-tauri/src/linux_webview.rs` to the new GTK/WebKit types.

This upgrade is a prerequisite, not an optional cleanup. On Tauri 2.12 and wry 0.57, Linux child webviews do not reliably honor their bounds, so the panel would be visually broken. Do not continue to later phases if the upgrade cannot be made to build and position a test child webview correctly.

### Keep a Rust-owned registry and use stable labels

A Rust `PreviewBrowserState` maps a stable label to one child `Webview`. The label is derived from the preview key:

```text
internal:preview:1760000000000-1  ->  preview-internal-preview-1760000000000-1
```

The frontend never creates or destroys a webview during normal tab reordering. It ensures the webview on first use, shows it when the tab is active, hides it when inactive, and closes it only when the preview tab closes. This mirrors T3's stable guest identity.

### Use a small command surface

Add these Tauri commands in `src-tauri/src/preview.rs` (or a new `src-tauri/src/preview_browser.rs` if `preview.rs` grows too far past its current server concerns):

- `preview_webview_ensure(label, url, bounds)`: create the child if missing, set bounds, and navigate if `url` is non-empty. Async, because child creation must not run as a synchronous command.
- `preview_webview_set_bounds(label, bounds)`.
- `preview_webview_set_visible(label, visible)`.
- `preview_webview_navigate(label, url)`.
- `preview_webview_action(label, action)`: `back`, `forward`, `reload`, or `stop`.
- `preview_webview_set_zoom(label, scale)`.
- `preview_webview_close(label)`.

`bounds` is `{ x, y, width, height }` in logical CSS pixels relative to the window client area. The frontend sends the stage's `getBoundingClientRect()` values and resends after `ResizeObserver` and window resize events.

Validate URLs as `http` or `https` only. Reuse existing URL normalization in `WebPreview.tsx` so behavior does not change for `localhost`, `127.0.0.1`, and missing schemes.

### Emit navigation state from Rust

Emit one event, `preview:navigation`, with:

```ts
{
  label: string;
  url: string;
  title: string;
  loading: boolean;
  canGoBack: boolean;
  canGoForward: boolean;
  error?: string;
}
```

Sources:

- All platforms: `WebviewBuilder::on_page_load` for started and finished loads, and `on_new_window` to reject popups and emit `preview:open-link`.
- Linux: WebKit signals for URI, title, and load failure, plus `can_go_back` and `can_go_forward` from the WebKit view, so redirects and SPA URL changes update the chrome.
- Windows and macOS: Tauri navigation and reload methods with a Rust-side history approximation; `history.back()` and `history.forward()` through `eval`. Full native history parity is Linux-only in this plan.

The frontend listens for `preview:navigation` and updates the tab title, URL input, loading bar, error strip, and back/forward disabled state.

### Hide instead of unmount

`WebPreview.tsx` calls `preview_webview_set_visible(label, false)` when:

- the preview tab is not active;
- its editor group is not active;
- an Arc overlay is open (command palette, settings, context menu, theme maker, or any dialog);
- a tab or file drag starts over the editor;
- the stage has zero size.

It calls `preview_webview_set_visible(label, true)` only when the tab is active, the stage is visible and non-zero, and no overlay or drag is active. The React stage remains a plain placeholder; it does not render an iframe.

The overlay state must be passed into `WebPreview` or exposed through a small app-level signal. Do not try to detect overlays from CSS. Native child views are above HTML and will cover the command palette if they are left visible.

### Keep the local server, remove the iframe gate

- Keep `preview_server_start` and the workspace file server, including live reload.
- Remove `preview_frame_check`, `check_frame_headers`, `framing_allowed`, and their tests once nothing calls them.
- Keep `open_external_url`.
- Keep the existing empty state and "Serve workspace files" action. When it returns a URL, navigate the native webview there.

### Security boundaries

- Do not add preview labels to `src-tauri/capabilities/default.json`. The default capability stays scoped to `"main"`.
- Do not add `dangerousRemoteDomainIpcAccess`.
- Do not expose Tauri IPC or Arc commands to remote pages.
- The only data crossing from Rust to the page is navigation and bounds commands; the only data from the page is title/URL/load state read through the native engine.
- Reject non-`http(s)` navigation at the Rust command boundary.

### Popups and external links

Use `WebviewBuilder::on_new_window` to deny in-webview popups. Emit `preview:open-link` with the URL. The frontend opens a new Arc preview tab for the URL, matching the existing `openPreview` path, or falls back to the external browser. The "Open external" chrome button uses the existing `open_external_url` command.

## Phases

### Phase 1: Tauri 2.13 and Linux child-webview proof

- Update `src-tauri/Cargo.toml` to Tauri 2.13.x, add the `unstable` feature, and update `gtk`/`webkit2gtk` direct dependencies to the versions Tauri 2.13 uses.
- Refresh `src-tauri/Cargo.lock`.
- Port `src-tauri/src/linux_webview.rs` imports and FFI to the new crate versions.
- Build a temporary startup check that adds one child webview at a known offset and size, then verify its position and clipping on X11 and Wayland.
- Confirm `cargo fmt`, `cargo clippy`, and `cargo test` pass.

Done when the app builds and one test child webview renders at the requested bounds, resizes with the window, and does not stack or scroll on Linux.

### Phase 2: Rust preview webview registry and commands

- Add `PreviewBrowserState` with thread-safe label-to-webview storage and cleanup.
- Implement `preview_webview_ensure` as an async command that creates the child through `Window::add_child` with `WebviewBuilder`.
- Implement bounds, visibility, navigation, action, zoom, and close commands.
- Wire `on_page_load` and `on_new_window` handlers. On Linux, attach WebKit URI, title, load-failed, and history-state listeners.
- Emit `preview:navigation` and `preview:open-link`.
- Add unit tests for label sanitization, URL validation, bounds serialization, and registry cleanup. Webview creation itself gets a manual test.
- Register commands in `src-tauri/src/lib.rs`.

Done when commands compile, tests pass, and a preview webview created from the dev console loads a URL and emits navigation events.

### Phase 3: Rewrite `WebPreview.tsx`

- Remove the iframe, `preview_frame_check`, blocked state, and iframe load handling.
- Keep URL normalization and the existing draft/input behavior.
- Add a stage `ref`, `ResizeObserver`, and window resize handling that send logical bounds.
- Ensure the webview on first non-empty URL, then send bounds and visibility.
- Listen to `preview:navigation` and `preview:open-link`.
- Build compact chrome with `src/ui` primitives and `--app-*` tokens: back, forward, reload-or-stop, URL input, zoom controls, open external. Follow `arc-ui` and `DESIGN_SYSTEM.md`.
- Show loading progress, an error strip with retry, and the existing empty state.
- Hide the native view on drag start and restore on drag end.
- Close the webview on tab close or component unmount.
- Add keyboard shortcuts when the URL input or chrome has focus: `Alt+Left`, `Alt+Right`, `Ctrl+R`, `Ctrl++`, `Ctrl+-`, `Ctrl+0`, `Ctrl+L`.
- On Linux, add a GTK key controller to the child webview so the same shortcuts work while the page has focus. Do not forward page keystrokes.

Done when a preview tab loads a site that the old iframe refused, back and forward reflect real history, reload and stop work, zoom works, and switching tabs keeps the page state.

### Phase 4: Lifecycle, overlays, and integration

- Pass active state and overlay state from `EditorPane`/`App` so only the active preview is visible.
- Ensure split resizing, panel resizing, and window resizing update bounds without flicker.
- Hide the native view while the command palette, settings, theme maker, context menu, or a dialog is open.
- Keep preview hosts mounted for tab switching, but do not create a webview for a preview with an empty URL.
- Verify that tab close removes the webview and releases its resources.
- Do not widen capabilities for preview labels; add a check or note that the default capability still targets `"main"` only.

Done when the command palette and settings fully cover the preview, inactive previews are not visible, and repeated split and window resizes leave the page aligned to the stage.

### Phase 5: Cleanup and documentation

- Remove `preview_frame_check` and its frame-header helper and tests.
- Update `src-tauri/AGENTS.md` and any preview notes to describe the child webview commands and the `unstable` feature requirement.
- Add an ADR in `docs/decisions/` for the native child webview choice and the Tauri 2.13 requirement.
- Run `npm run verify` and fix every failure.
- Record the Outcome here when the work lands.

## Verification

Automated:

- `npm run verify` before declaring the work done.
- `cargo test` covers the Rust command helpers, label and URL validation, registry cleanup, and the unchanged local server tests.
- `npm run verify:fast` after frontend-only changes.

Manual, with `npm run tauri dev`:

- Load `https://example.com`.
- Load a site that sends `X-Frame-Options: DENY` or CSP `frame-ancestors 'none'`; it must render in the preview instead of showing the blocked state.
- Follow a redirect and use back and forward.
- Use a site with client-side navigation and confirm the URL bar updates on Linux.
- Start a workspace server, open the served URL, edit a file, and confirm live reload still works.
- Switch to another preview tab and back; scroll position and page state remain.
- Resize the window, resize a split, and reopen the panel; the page stays exactly inside the stage.
- Open the command palette and settings over the preview; the native page must be hidden, not drawn above them.
- Drag a tab or file over the editor; the native page must be hidden while dragging.
- Use zoom in, zoom out, reset, reload, stop, and open external.
- Open a link with `target="_blank"`; it becomes a new preview tab or opens externally, not a blank webview.
- Confirm a remote page cannot invoke Arc Tauri commands (capability check).
- Check a page with a failed load; it shows the error state and a retry action.

Performance check:

- Compare time-to-first-paint and tab-switch time with the current iframe preview on the same URL.
- Confirm inactive tabs are hidden, not repeatedly reloaded.
- Watch memory after opening several tabs; close them and confirm the webviews are gone.

## Risks and open questions

- Tauri 2.13 is a larger upgrade: `webkit2gtk 3`, `gtk 0.19`, wry 0.58, and MSRV 1.92. `linux_webview.rs` needs a port. Mitigation: make this Phase 1 and stop if the proof fails.
- Native child webviews sit above HTML. Every overlay and drag path must hide them. Missing one produces a page drawn over Arc UI.
- Tauri does not expose full history state on every platform. Linux gets native history; Windows and macOS get a best-effort fallback. If cross-platform history parity is required later, that is a separate plan.
- Keyboard shortcuts inside a focused remote page need a native key controller on Linux. Windows and macOS can start with chrome-focused shortcuts only.
- WebKitGTK may still fail on Chromium-only sites. This is accepted and not mitigated with a Chromium engine.
- One webview per open preview tab costs memory. Create on demand, hide inactive tabs, and close on tab close.
- Bounds use logical CSS pixels. Verify on HiDPI and multi-monitor setups; if Tauri requires physical pixels, convert once at the command boundary and document it.
- The exact set of app overlays must be enumerated during implementation. At minimum: command palette, settings, theme maker, context menu, and dialogs.
