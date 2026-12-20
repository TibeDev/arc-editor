# Could Arc replace Monaco with a Rust editor?

## Question
Can Arc rewrite Monaco in Rust (or another language) to make the editor faster, and what editor does RSCode use?

## Date
2026-12-17

## Sources
- RSCode repository - https://github.com/rokartur/rscode (accessed 2026-12-17)
- RSCode architecture - https://github.com/rokartur/rscode/blob/main/ARCHITECTURE.md (accessed 2026-12-17)
- Arc Monaco loader - `src/lib/monaco.ts` (checked 2026-12-17)
- Arc editor pane - `src/app/EditorPane.tsx` (checked 2026-12-17)
- Arc plugin API - `PLUGIN_API.md` and `src/lib/monacoPlugins.ts` (checked 2026-12-17)
- Arc dependencies - `package.json` and local `node_modules/monaco-editor` (checked 2026-12-17)

## Findings
- Verified: RSCode is not an editor component. It is VS Code 1.151.0 ported to a native Rust app on GPUI, with the Electron/DOM/TypeScript workbench replaced. Its editor is a Rust port of VS Code's editor (`app/src/editor.rs` and `app/src/editor`), with `textmate` and `treesitter` crates for highlighting. Extensions still run in the upstream JS extension host on Bun. Source: RSCode `ARCHITECTURE.md`.
- Verified: RSCode is a large full-app port, not a drop-in editor library. Its README reports about 12.4k stars, 442 tracked VS Code parts, 412 matching upstream 1:1, and an estimated $10,726 model cost across 149,399 model calls and 2,027 sessions for the port work. Source: RSCode repository README.
- Verified: Arc's Monaco coupling is broad. `src/lib/monaco.ts` dynamically imports `monaco-editor` plus editor, JSON, CSS, HTML, and TypeScript workers. `EditorPane.tsx` uses Monaco models, view state, editor instances, actions, themes, and commands.
- Verified: Arc plugins can call Monaco directly. `PLUGIN_API.md` documents `api.monaco.load()` returning the bundled Monaco namespace, plus language provider registration for completion, hover, definition, references, rename, formatting, folding, selection ranges, document symbols, code actions, code lenses, inlay hints, signature help, and semantic tokens. It also exposes decorations, custom editors, diff views, and workspace edits. `src/lib/monacoPlugins.ts` registers these against Monaco APIs.
- Verified: Arc runs in Tauri with a React/TypeScript WebView. A Rust editor would either need a native child surface over/inside the WebView or a native rewrite of the editor pane. The former must solve focus, IME, clipboard, accessibility, DPI, layout/splits, themes, drag and drop, and platform differences; the latter is a full workbench rewrite.
- Verified: Local `node_modules/monaco-editor` is 82 MB total, with 1,607 `.js` files; its `esm` directory is 33 MB. This measures package size, not runtime cost.
- Unverified: Which Monaco hot path causes Arc's perceived slowdown. No profiling was run for this note; startup, worker initialization, React/layout, large files, TypeScript diagnostics, and split panes are all candidates.

## Recommendation
Do not rewrite Monaco in Rust now. RSCode's result is a multi-year full VS Code port on GPUI, not a reusable webview editor component. A Rust core would still need a WebView renderer or native surface, and Arc's plugin API would lose Monaco compatibility.

Profile Arc first: time to first editor, typing latency, tab switch, split panes, large files, memory, and worker startup. Then take lower-cost browser-side wins:
- Load language workers only for languages actually opened instead of importing JSON/CSS/HTML/TypeScript workers together in `src/lib/monaco.ts`.
- Try selective Monaco ESM imports to shrink the initial bundle.
- Tune TypeScript worker validation and diagnostics where they are not needed.
- Revisit worker/editor configuration after measurements.

If profiling shows the bottleneck is the text model or language analysis, a Rust/WASM or sidecar core for those pieces is more plausible than a Rust view. Replacing the editor UI itself with CodeMirror 6 is smaller than a native Rust rewrite but still breaks or requires shimming `api.monaco.load()` and plugin Monaco providers. Rewriting the shell in native Rust/GPUI is only sensible if native performance is a product-level goal.

## Open questions
- What operations feel slow in Arc, and what are their measured timings?
- Which plugins depend on `api.monaco.load()` or direct Monaco types?
- Are all five Monaco workers instantiated on first editor open, and what is the startup/memory delta if they are lazy?
- How large are typical Arc workspaces and files, and do TypeScript diagnostics dominate?
