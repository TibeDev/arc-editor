# 0019 Browser preview uses a simple iframe

Status: accepted

## Context

Native child webviews (0012) drew above Arc UI, needed manual hiding for every overlay, and required the unstable Tauri child-webview API plus WebKitGTK process management. On Linux, WebKitWebProcess crashes and compositing issues left the preview unreliable.

## Decision

- Render the browser preview as a plain HTML iframe inside the editor pane.
- Mount only the active preview tab, and unmount the preview when it is not the active editor tab or the editor screen is hidden.
- Keep a URL bar, reload, open in browser, and workspace file server action. Drop native navigation, zoom, child webview bounds and visibility commands.
- Remove the native preview Rust module, its Tauri `unstable` feature, the direct `webkit2gtk` dependency, and the preview command denylist entry.
- Keep `preview_server_start`, the local file server, live reload, and `open_external_url`.

## Consequences

- Overlays, settings, and screen switches compose normally without hiding native views.
- Only one iframe runs at a time, so hidden tabs do not keep pages or media alive.
- Sites that block embedding with `X-Frame-Options` or CSP `frame-ancestors` cannot render inline and must be opened in the system browser.
- Iframe navigation history and zoom are browser-controlled, not Arc-controlled.
- WebKit child webviews and their Linux process crash path are gone from the app.
