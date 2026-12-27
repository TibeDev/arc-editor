# 0012 Web preview uses native child webviews

Status: superseded by 0019

## Context

The web preview was an iframe inside Arc's main page. It could not load sites that send `X-Frame-Options` or CSP `frame-ancestors`, shared Arc's web process, and had no real navigation history. The panel needs real browser behavior without adding a second window, a server-owned Chromium stream, or a new tab manager.

## Decision

- Render one native child webview per preview tab with `Window::add_child`, created on demand and kept until the tab closes.
- Require Tauri 2.13 and wry 0.58 with the `unstable` feature. Earlier Tauri and wry releases do not reliably honor child-webview bounds on Linux.
- Keep a Rust `PreviewBrowserState` keyed by a stable sanitized label derived from the preview tab key. The frontend never creates or destroys a webview while tabs are reordered or switched.
- Expose a small command surface: ensure, set bounds, set visibility, navigate, back/forward/reload/stop, set zoom, and close. Reject non-`http(s)` navigation at the command boundary.
- Hide the native view when the tab or editor group is inactive, during drags, when the stage has no size, and while an Arc overlay such as the command palette, settings, theme maker, context menu, or a dialog is open. Native views draw above HTML.
- Emit `preview:navigation`, `preview:focus-url`, and `preview:zoom`. `window.open` popups are allowed and open as native child windows, so OAuth popups keep their `window.opener`.
- Use native WebKit history and keyboard shortcuts on Linux. Windows and macOS keep a best-effort history fallback.
- Keep the local file server, live reload, `preview_server_start`, and `open_external_url`. Remove the iframe frame-header check.

## Consequences

- Remote pages do not receive the `"main"` capability. `capabilities/default.json` stays scoped to the main window, and plugins cannot call the `preview_webview_*` commands.
- One webview per open preview tab uses more memory. Inactive tabs are hidden, not reloaded, and closing a tab releases the webview.
- Every overlay or drag path must hide the native view. Missing one draws a remote page over Arc UI.
- Linux gets full native history. Windows and macOS history is approximate.
- WebKitGTK is not Chromium. Chromium-only sites may still fail; the plan adds no Chromium fallback.
