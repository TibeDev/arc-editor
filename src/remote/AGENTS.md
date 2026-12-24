# Remote SPA (`src/remote/`)

The browser UI served by the Remote Development server. It is a separate Vite build (`vite.remote.config.ts`, `src/remote/index.html`) emitted to `src-tauri/remote-dist/` and bundled as a Tauri resource. `npm run build` builds both bundles.

- It must not import the plugin runtime, terminal WASM, updater, or Tauri-only modules. Oxlint enforces this for `@tauri-apps/*`, `pluginRuntime`, `pluginInvoke`, `TerminalView`, the terminal buffers, `updater`, `tauriTransport`, and `rioterm`.
- Agents render through the shared `src/components/agents/AgentsWorkspace/AgentsWorkspace.tsx` with `browserAgentsHost`. Do not fork agent components here.
- `transport.ts` is the WebSocket transport; `session.ts` exchanges the pairing token for a session; `src/remote/RemoteApp/files/FileBrowser.tsx` is the read-only Files view.
- The service worker is `public/sw.js`, served at `/sw.js`. `notifications.ts` handles Web Push subscription.
- Server-side rules (auth, scopes, RPC allowlist) live in `src-tauri/src/remote/AGENTS.md`.

## Arc Mobile parity

arc-mobile keeps a copy of this folder in `app/src/remote/`. Transport, session, pairing, and RPC client changes usually need the same change there. Ask the user before ending the turn. Load `.claude/skills/arc-mobile-parity/SKILL.md`.

## Verify

`npm run verify:fast`, then `npm run build:remote`.
