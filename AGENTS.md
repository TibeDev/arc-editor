# AGENTS.md

Brief for AI coding agents working on Arc. Subsystem detail lives in nested `AGENTS.md` files and project skills; the routing table below says when to load each.

## What this project is

**Arc** is a desktop workspace for web development: file browser, Monaco editor, terminal (rioterm + PTY), browser, GitHub panel, Agents, a JavaScript plugin system, and a plugin/theme Build wizard, in one Tauri window.

- Package `arc-ide`, version `0.1.8-nightly.20261228`, identifier `dev.arc.ide`
- Tauri 2 (Rust) + React 19 + TypeScript (strict) + Vite 6. Prettier 3 is embedded for formatting
- Primary platform: Linux (Omarchy/Arch). CI also builds and tests Windows and macOS
- No router, no state library. Vitest for frontend tests (`src/**/*.test.ts`), `#[cfg(test)]` modules for Rust

## Repository map

```
src/App.tsx              Composition root: state wiring plus a small render tree
src/app/                 App shell modules: types, constants, helpers, leaf components, render blocks
src/app/hooks/           App domain hooks (settings, themes, updater, editor layout, terminals and previews)
src/components/          Panels (Settings, GitHub, Plugins, Build, Remote, Browser, ThemeMaker) + colocated CSS
src/components/agents/   The one Agents UI, shared by desktop and remote
src/lib/                 Plugin runtime, settings and themes, transport, Monaco, terminal buffers
src/lib/agents/          Agents client store, IPC wrappers, types, trust
src/ui/                  Shared primitives and the ?ui gallery
src/remote/              Remote SPA (separate Vite build)
src/dev/                 Dev-only preview harness: Tauri IPC mock and fixtures (never in production)
src/styles/              tokens.css, fonts.css, global and theme CSS
src-tauri/src/           Rust commands (lib.rs, workspace, github, terminal, watcher, preview, plugin, updater, tray)
src-tauri/src/agent/     AgentManager, providers, persistence
src-tauri/src/remote/    Remote Development server; src-tauri/src/push/ is Web Push
src-tauri/src/stt/       Local speech to text: model catalog and download, mic capture, sherpa-onnx engine
scripts/                 verify, build-remote, check-ui, check-docs, check-lint, check-bundle, hooks
e2e/                     Playwright screenshots and visual tests
docs/design/             Design guide references and reference screenshots
docs/decisions/          Architecture decision records
plans/, research/        Plans and research notes with status frontmatter (see their README.md)
```

## Commands

```sh
npm run verify          # everything: tsc, oxlint, vitest, check-ui, check-docs, both builds, bundle check, cargo fmt/clippy/test
npm run verify:fast     # frontend checks only (tsc, oxlint, vitest, check-ui, check-docs), no builds
npm run lint            # oxlint (oxlint.config.ts on @cloudflare/oxlint-config, type-aware) + warnings ratchet; needs Node 22.18+
npm run tauri dev       # dev app (Vite on 127.0.0.1:1420)
npm run dev             # Vite only; /?ui is the primitive gallery, /?preview=<surface> the preview harness
npm run screenshots     # PNGs of every preview surface into test-results/screens/; compare with docs/design/screens/
npm run test:visual     # screenshot regression against docs/design/screens/ (Linux)
npm run check:unused    # knip report, not part of verify yet
```

Run `npm run verify` before saying a change is done. CI runs the same script (`node scripts/verify.mjs --frontend` and `--rust`). Lower a ratchet baseline with `node scripts/check-ui.mjs --update` or `node scripts/check-lint.mjs --update`; both refuse increases. An opt-in pre-commit hook (`verify:fast` + `cargo fmt --check`) lives in `.githooks/pre-commit`; enable it with `git config core.hooksPath .githooks`.

## Invariants that apply everywhere

- TypeScript is strict (`noUnusedLocals`, `noUnusedParameters`, `verbatimModuleSyntax`): use `import type` for types.
- `App.tsx` is the composition root. App-specific code lives in `src/app/`: `types.ts`/`constants.ts` -> `helpers.ts`/`monacoOptions.ts` -> leaf components -> render components -> hooks -> `App.tsx`. No module imports from `App.tsx` and no import cycles. Do not add a state library. Find the remaining regions with `grep -n "#region" src/App.tsx`.
- The frontend reads and writes files through `@tauri-apps/plugin-fs`. Custom Rust commands exist only for what plugin-fs cannot do.
- Rust canonicalizes paths with `dunce::canonicalize`, never `std::fs::canonicalize`.
- `src-tauri/capabilities/default.json` scopes are security-relevant. Widen them only deliberately.
- Plugin-facing class names are public API: `.action-button`, `.icon-button`, `.arc-plugin-*`, `.arc-dialog*`, `.arc-select*`.
- Versions stay in sync across `package.json`, `src-tauri/tauri.conf.json`, and `src-tauri/Cargo.toml`. `@tauri-apps/*` JS packages use `~` ranges to match the Rust crates' minor. Workflow actions are pinned to commit SHAs.
- New settings bump `APP_SETTINGS_VERSION` in `src/lib/settings.ts` (currently `21`).
- Never put prompts, passwords, tokens, or environment values in logs, JSON files, or docs.
- Do not edit build output: `dist/`, `src-tauri/remote-dist/`, `src-tauri/target/`, `src-tauri/gen/`.
- UI uses Tailwind CSS v4 token utilities mapped to `--app-*` tokens and composes `src/ui` primitives first. Follow `DESIGN_SYSTEM.md` and `.claude/skills/arc-ui/SKILL.md`: layout utilities belong on the parent, primitives own their look through variants, no new component CSS files, static full class strings only, no stock palette/numeric spacing/raw hex/px/arbitrary values. Interface text uses `--font-ui` (`font-ui`, Allo); code surfaces use `--font-code` (`font-code`). Check every UI change with a screenshot or `npm run test:visual`.

## App.tsx regions

Inside `App`: App state, Themes and updates, Plugin toolbar and status actions, Settings, viewer resize, and theme files, Workspace watcher events, Terminals, panels, and previews, Workspace refresh, File copy and move, Open, save, and close files, File tree create, rename, and delete, Tabs and keybindings, File tree drag and drop, Search and file tree rendering, Plugin host, Command palette, Editor layout rendering, Toolbar, Render. Module-scope code lives in `src/app/`.

## Before you change X, load Y

| Change | Load first |
| --- | --- |
| Any new or changed UI | `.claude/skills/arc-ui/SKILL.md`, then `DESIGN_SYSTEM.md` |
| Add, rename, or remove a Tauri command or remote RPC method | `.claude/skills/arc-tauri-command/SKILL.md` |
| Add or change a setting | `.claude/skills/arc-setting/SKILL.md` |
| Anything plugins can call or see | `.claude/skills/arc-plugin-api/SKILL.md` |
| Add or change an Agents provider | `.claude/skills/arc-agent-provider/SKILL.md` |
| Write a plan or research note | `.claude/skills/arc-plan/SKILL.md` |
| Finished work in Agents, Remote, or `src/ui/` | `.claude/skills/arc-mobile-parity/SKILL.md` |
| Rust backend, command list, tests | `src-tauri/AGENTS.md` |
| Agents backend | `src-tauri/src/agent/AGENTS.md` |
| Remote server, auth, push | `src-tauri/src/remote/AGENTS.md` |
| Agents UI | `src/components/agents/AGENTS.md` |
| Agents client store | `src/lib/agents/AGENTS.md` |
| Plugin runtime, settings, themes | `src/lib/AGENTS.md` |
| Remote SPA | `src/remote/AGENTS.md` |
| Primitives | `src/ui/AGENTS.md` |

Nested files stand alone. If an agent does not auto-load them, open the file in the table.

## Arc Mobile parity

Arc Mobile (`/home/tibevdb/Documents/Apps/arc-mobile`, a separate repo) copies `src/components/agents/`, `src/lib/agents/`, `src/remote/`, and `src/ui/` and talks to the remote RPC. After a feature or fix in those folders, `src-tauri/src/agent/`, or `src-tauri/src/remote/`, decide whether arc-mobile needs the same change. If it might, ask the user before ending the turn: "This change may also apply to arc-mobile: <reason>. Update the mobile app too?" When unsure, ask. Desktop-only work does not need the question.

## Sources of truth

- Code wins over plans. `plans/archive/` is history; only plans with `status: approved` or `in-progress` describe intended work.
- `DESIGN_SYSTEM.md` and `docs/design/` are the only design sources. Do not create a `DESIGN.md`.
- Lasting decisions live in `docs/decisions/`. Read them before reopening one.

## Docs

| File | Purpose |
| --- | --- |
| `README.md` | User-facing overview, shortcuts |
| `DESIGN_SYSTEM.md` | Token contract, primitives, patterns, UI checklist |
| `docs/design/README.md` | Design guide index, preview harness, screenshots |
| `docs/PLUGIN_API.md` | Plugin API reference (keep in sync with `src/lib/pluginRuntime.ts`) |
| `docs/ARC_AGENT_KIT.md` | Build tab wizard contract for plugin and theme generation |
| `docs/RELEASE_GUIDE.md` | Release steps, tags, channels, version bumps |
| `docs/THIRD_PARTY_NOTICES.md` | Third-party licenses |
