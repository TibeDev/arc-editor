---
status: in-progress
updated: 2026-12-04
---

# Agent workflow tooling and UI design guide

## Goal

Make coding agents (Claude Code, OpenCode, Codex) faster and more reliable on Arc, and stop them from shipping UI that looks out of place.

Concretely:

1. An agent starting a task loads a short, accurate root brief and gets subsystem detail only when it touches that subsystem.
2. Multi-file changes that have hidden invariants (new Tauri command, new setting, plugin API change, new UI surface) follow a written recipe instead of being rediscovered each time.
3. Agents have one command to verify their work, and the checks that can be automated are enforced by scripts and hooks, not by prose.
4. Agents can see the UI they built: they can render a surface in a browser with mocked Tauri IPC, screenshot it in several themes, and compare it with reference screenshots of existing Arc surfaces.
5. The design guide tells an agent how Arc looks and feels (density, rhythm, anatomy, icons, copy), not only which tokens and primitives exist.
6. Plans and research notes have a status, so agents can tell current specs from history.
7. Docs stay correct because a script fails when they drift from the code.

## Scope and non-goals

In scope: agent instruction files, project skills, reviewer subagents, hooks, verification scripts, lint rules, a browser preview harness with Tauri mocks, screenshot tooling, the design guide, and plan/research conventions.

Non-goals:

- No product features and no visual redesign. The guide describes and enforces the current look; it does not change it.
- No mass reformatting of the codebase. Prettier on the whole repo would produce a huge diff for no agent benefit.
- No full end-to-end testing of the packaged app with `tauri-driver`. It works on Linux and Windows only, needs a built binary, and costs much more than the browser harness. Revisit later if needed.
- No `DESIGN.md` token file in the Google Stitch format. Arc's tokens already live in `src/styles/tokens.css` and `themeCss()`. A second copy in YAML would drift. The Stitch format is also still an alpha spec (released April 2026). See "Decisions".
- No reintroduction of graphify or another generated knowledge graph. Nested AGENTS.md files and region markers replace it at lower cost.
- No splitting of `App.tsx` (AGENTS.md says it stays a monolith).

## Findings in the current project

Verified by reading the repository on 2026-12-04.

Instructions and docs

- `AGENTS.md` is 181 lines. About half of it is dense one-paragraph bullets about the agents subsystem (providers, ACP, worktrees, questions, subagents) and remote development. Every agent session loads all of it even for a CSS fix. Claude Code's memory docs recommend under 200 lines per file and say longer files reduce adherence.
- There is no `CLAUDE.md`. Claude Code reads `AGENTS.md` only when no `CLAUDE.md` exists in the working directory or above it, so today it works, but adding any `CLAUDE.md` later would silently stop Claude from reading `AGENTS.md`.
- Docs drift was real: the cleanup pass found AGENTS.md listing `components/Select.tsx` (moved to `src/ui/`), a stale version, a removed command, and a missing `plugins/` folder. `DESIGN_SYSTEM.md` still says Remote agents UI is "Partially done" and "not deduplicated", while AGENTS.md says `src/components/agents/` is the one agents UI. `scripts/ui-baseline.json` still lists files that no longer exist (`src/components/Select.tsx`, `src/remote/agents/*`).
- `plans/` has 27 plans with no status. Some describe behavior that was later reverted. Example: `plans/agents-provider-install-and-cross-platform.md` says "Install runs it in an embedded Arc terminal", but commit `670f39e` removed the automatic install terminal. An agent reading that plan as a spec would rebuild removed behavior.
- `research/` has three notes with no template or date of verification.
- User-level skills exist outside the repo (`~/.claude/skills/full-dev`, `plan`, `impeccable`, ...). Other contributors and other agents do not have them. `impeccable` writes a `DESIGN.md`, which would compete with `DESIGN_SYSTEM.md`.

Verification

- Verification today is five separate commands (`npx tsc -b`, `npm test`, `npm run check:ui`, `npm run build`, and the cargo trio). Agents often run only some of them.
- There is no ESLint. Rules of hooks, exhaustive deps, and accessible names on icon buttons are not checked.
- `scripts/check-ui.mjs` is a good ratchet. It counts raw `<button>`/`<input>`, CSS hex literals, raw font sizes, and forbidden token prefixes. It does not check spacing, radius, z-index, motion, icon sizes, or inline styles.

UI consistency, measured

- Lucide icons use 17 different `size` values. The most common are 15 (96 uses) and 14 (90 uses), then 16 (19) and 17 (13). There is no written icon size rule.
- CSS uses literal px for padding, gap, and margin 407 times versus 137 uses of `var(--space-*)`.
- `src/styles/tokens.css` defines `--space-sm` and `--space-md` as the same value (8px), so the scale gives no guidance between them.
- `DESIGN_SYSTEM.md` (388 lines) is a solid token and primitive reference with a checklist. It lacks the parts agents get wrong most: surface anatomy (header height, padding, section spacing), density and hierarchy, which existing surface to copy for a new one, icon rules, copy and voice rules, and good/bad examples.
- Agents cannot see the app. The UI gallery at `/?ui` renders primitives in a browser, but real surfaces (`SettingsPanel`, `GithubPanel`, Agents) import `@tauri-apps/*` and fail outside the Tauri webview. `main.tsx` installs the Tauri transport unconditionally. There are no reference screenshots except `plans/ui-gallery.png`.

## What experienced teams do (research summary)

- Keep the always-loaded file short and put only what an agent cannot learn from the code in it: exact commands, misleading spots, undocumented decisions. Move procedures into on-demand skills and path-scoped rules. Anthropic's best-practices guide puts it as "If you keep adding emphasis to a CLAUDE.md line and Claude still misses it, that's a sign the line belongs in a hook." ([Claude Code best practices](https://code.claude.com/docs/en/best-practices), [Claude Code memory](https://code.claude.com/docs/en/memory))
- Use nested AGENTS.md files for subsystems. The agents.md FAQ says the closest AGENTS.md to the edited file wins; OpenAI's main repo uses 88 of them. Tools differ in how they merge, so each nested file should stand alone and not contradict the root. ([agents.md](https://www.agents.md), [monorepo guide](https://www.mintlify.com/agentsmd/agents.md/guides/monorepos))
- Package repeated procedures as Agent Skills (`SKILL.md` folders), an open format published by Anthropic in December 2025. Claude Code reads `.claude/skills/`; OpenCode reads `.opencode/skills/`, `.claude/skills/`, and `.agents/skills/`. Claude Code does not read `.agents/skills/`. ([agentskills.io](https://agentskills.io/), [OpenCode skills](https://opencode.ai/docs/skills), [Claude skill best practices](https://platform.claude.com/docs/en/agents-and-tools/agent-skills/best-practices))
- Give the agent something that returns pass or fail, and make checks deterministic where possible: hooks for formatting and typechecks, a Stop hook that blocks finishing while the typecheck fails, read-only reviewer subagents. ([Claude Code best practices](https://code.claude.com/docs/en/best-practices))
- Vercel's approach to teaching agents product design treats accepted design decisions like code. They keep a product-design skill with routed references (surfaces, copy, patterns, interface quality), decision records with good and bad examples, exemplars from shipped PRs, and ESLint rules for anything code can check. Their split is "a linter handles what code can check reliably, agent guidance handles what needs product context". Their verification checklist requires compact and wide viewports, every changed state, keyboard and focus, and long content, and says "Never claim visual verification from code alone." They also found agents failed to invoke an available skill in 56% of cases, so the root brief must say when to load each skill. ([Teaching agents product design at Vercel](https://vercel.com/blog/teaching-agents-product-design-at-vercel), [Web Interface Guidelines](https://github.com/vercel-labs/web-interface-guidelines))
- For visual feedback, agents use a browser driver (Playwright or Chrome DevTools MCP) to interact and screenshot, and a separate screenshot-diff test in CI for regressions; the MCP alone does not give a re-runnable verdict. ([Playwright MCP and visual testing](https://argos-ci.com/blog/playwright-mcp-visual-testing), [Playwright vs Chrome DevTools MCP](https://stevekinney.com/writing/driving-vs-debugging-the-browser))
- Tauri supports running the frontend without the backend through `@tauri-apps/api/mocks` (`mockIPC`, `mockWindows`, and event mocking since 2.7.0). ([Tauri: Mock Tauri APIs](https://v2.tauri.app/develop/tests/mocking/))
- Google Stitch's `DESIGN.md` gives agents visual context as YAML tokens plus prose. Useful as an idea (prose about feel and boundaries next to tokens), not as a second token source here. ([Google blog](https://blog.google/innovation-and-ai/models-and-research/google-labs/stitch-design-md/))

## Proposed architecture

Four layers, from always-loaded to enforced:

1. Brief (always loaded): a short root `AGENTS.md`, plus a `CLAUDE.md` that imports it.
2. Local context (loaded when the agent works in a folder): nested `AGENTS.md` files per subsystem, and region markers in `App.tsx`.
3. Procedures (loaded on demand): project skills in `.claude/skills/`, reviewer subagents in `.claude/agents/`, and the design guide's reference files.
4. Enforcement (runs regardless of prompts): `npm run verify`, extended `check-ui.mjs`, ESLint, `check-docs.mjs`, screenshot tests, and Claude hooks.

Skills live in `.claude/skills/` because both Claude Code and OpenCode read it. The root `AGENTS.md` lists every skill by path with a one-line "load when" trigger, so agents that do not auto-discover skills (Codex, others) can still open the file as plain Markdown. No symlinks: the repo is checked out on Windows CI, where symlinks need `core.symlinks`.

### Layer 1: root brief

Rewrite `AGENTS.md` to about 100 to 130 lines:

- What Arc is, stack, platforms (short).
- Repository map (keep the current tree, trimmed).
- Commands, led by `npm run verify` and `npm run verify:fast`.
- Cross-cutting invariants that apply anywhere, one line each: TypeScript strictness, `dunce::canonicalize`, capability scopes, plugin-facing class names, versions in sync, no secrets or prompts in logs, build artifacts not edited, `App.tsx` stays a monolith, settings version bump.
- A "Before you change X, load Y" table that routes to nested AGENTS.md files and skills.
- Source-of-truth rules: code wins over plans; `plans/archive/` is history; `DESIGN_SYSTEM.md` is the only design source, so do not create `DESIGN.md`.
- Docs table.

Add root `CLAUDE.md`:

```md
@AGENTS.md
```

plus at most a few Claude-only lines (hooks exist, reviewer subagents exist). This keeps Claude reading AGENTS.md even if someone adds a CLAUDE.md elsewhere.

### Layer 2: nested context

Move subsystem detail out of the root into these files, each standalone and under about 120 lines, each with a sibling `CLAUDE.md` containing `@AGENTS.md` so Claude loads it on demand:

| File | Content moved from root AGENTS.md |
| --- | --- |
| `src-tauri/src/agent/AGENTS.md` | AgentManager, store and throttling, providers and catalog, ACP/OpenCode/Codex details, terminal providers, worktrees, model cache, notifications, logging rules |
| `src-tauri/src/remote/AGENTS.md` | Remote server, auth, sessions, binding and LAN, RPC scopes and allowlist, push, mobile token rule |
| `src/components/agents/AGENTS.md` | One agents UI, `AgentsHost` adapter, questions, approvals, subagent tree, trust, project list, Open in |
| `src/lib/AGENTS.md` | Plugin runtime, ZIP import checks, `api.invoke` denylist, marketplace, settings shape, transport |
| `src/ui/AGENTS.md` | Pointer to `DESIGN_SYSTEM.md` and the `arc-ui` skill, primitive rules |

The root keeps one line per subsystem pointing to these files.

Add `// #region <Name>` / `// #endregion` markers to `App.tsx` around its major areas (file tree, tabs and splits, editor pane, command palette, context menus, search, workspace and watcher, keybindings, plugin host, dialogs). List the region names in the root brief. Agents find a section with `grep -n "#region" src/App.tsx` instead of reading 6,400 lines. Comment-only change, no behavior change.

### Layer 3: procedures

Project skills in `.claude/skills/<name>/SKILL.md`. Each skill states when to use it, the ordered steps, the files to touch, and the proof to run. Keep each `SKILL.md` short and move long material into `references/`.

| Skill | When to load | What it encodes |
| --- | --- | --- |
| `arc-ui` | Any new or changed UI | The design workflow below, with references for surfaces, copy, icons, and examples |
| `arc-tauri-command` | Adding, renaming, or removing a Tauri command | Module placement, `generate_handler!`, capability file, plugin denylist decision (`pluginInvoke.ts` and `PLUGIN_API.md`), remote RPC allowlist decision and scope, frontend wrapper through `transport`, tests, docs |
| `arc-setting` | Adding or changing a setting | `AppSettings`, `DEFAULT_SETTINGS`, merge and migration, `APP_SETTINGS_VERSION` bump, `SettingsPanel` wiring, settings test |
| `arc-plugin-api` | Changing anything plugins can call or see | `pluginRuntime.ts`, `PLUGIN_API.md`, `ARC_AGENT_KIT.md`, denylist, plugin-facing CSS classes, consent dialog rules |
| `arc-agent-provider` | Adding or changing an Agents provider | `catalog.rs` entry, install recipes per OS, detection states, ACP args and env, `provider_kind`, UI icon, docs |
| `arc-plan` | Writing a plan or research note in this repo | The plan and research templates and status rules below |
| `arc-mobile-parity` | After finishing a feature or fix in the Agents or Remote area | The arc-mobile parity check, the question to ask the user, and the subagent brief (see "Arc Mobile parity") |

Release stays in `RELEASE_GUIDE.md`; it is rare and already documented.

Reviewer subagents in `.claude/agents/`, read-only (`tools: Read, Grep, Glob, Bash`):

- `arc-ui-reviewer`: reviews a UI diff against `DESIGN_SYSTEM.md`, the `arc-ui` checklist, and the screenshots the author produced. Reports findings as file:line with the rule ID. Tells the author when no screenshot was provided.
- `arc-invariants-reviewer`: checks a diff against the cross-cutting invariants and the recipe of whichever skill applies (for example a new command missing its denylist decision).

OpenCode can reuse the same prompts by pointing its agent config at these files later; not required for the first version.

### Layer 4: enforcement

`npm run verify` (new script, `scripts/verify.mjs`) runs, stopping at the first failure and printing which step failed:

1. `tsc -b`
2. `eslint .`
3. `npm test`
4. `node scripts/check-ui.mjs`
5. `node scripts/check-docs.mjs`
6. `vite build` and the remote build
7. In `src-tauri/`: `cargo fmt --check`, `cargo clippy --all-targets -- -D warnings`, `cargo test`

`npm run verify:fast` runs steps 1 to 5 only, for frontend-only iterations. CI calls the same script so local and CI checks match.

ESLint (flat config, new dev dependencies `eslint`, `typescript-eslint`, `eslint-plugin-react-hooks`, `eslint-plugin-jsx-a11y`):

- Errors: `react-hooks/rules-of-hooks`, a custom rule or `jsx-a11y` rule requiring an accessible name on `IconButton` and icon-only buttons, no imports from `@tauri-apps/*` inside `src/components/agents/` except `DesktopAgentsWorkspace.tsx` and `host.tsx`, no imports of the plugin runtime, terminal, or updater from `src/remote/`. These two import rules enforce invariants that AGENTS.md currently states in prose.
- Warnings with a ratchet: `react-hooks/exhaustive-deps` and the rest of `jsx-a11y`. Existing violations go into a baseline file using the same "may go down, never up" approach as `check-ui.mjs`, so the first commit does not require fixing hundreds of findings.

Extend `scripts/check-ui.mjs` with new ratcheted metrics:

- Literal px in `padding`, `margin`, `gap` (407 today). New files must use `--space-*`.
- Literal `border-radius`, `z-index`, and `transition` durations instead of the radius, z-index, and motion tokens.
- Inline `style={{ ... }}` objects with colors or sizes in TSX.
- Lucide `size` values outside the agreed icon scale (see design guide). Existing off-scale uses go into the baseline.
- `font-family` outside `fonts.css` and `tokens.css`.
- Prune baseline entries whose file no longer exists, and fail when the baseline lists a missing file, so stale entries cannot pile up again.

New `scripts/check-docs.mjs`:

- Every backticked repo path in `AGENTS.md`, nested AGENTS.md files, `DESIGN_SYSTEM.md`, and skills exists. Paths under `$APPDATA`, URLs, and globs are skipped.
- Every Tauri command named in AGENTS.md files exists in `generate_handler!`, and every command in `generate_handler!` is called from `src/` or the remote RPC table, or is listed in an explicit allowlist with a reason. This catches the unused commands found in the cleanup.
- The version in AGENTS.md matches `package.json`, and the settings version in AGENTS.md matches `APP_SETTINGS_VERSION`.
- Every skill listed in the root routing table exists, and every skill folder is listed.
- Every file in `plans/` (outside `archive/`) has `status` frontmatter.

Unused-code check: add `knip` as a dev dependency with a config that knows the Vite entries (`index.html`, `src/remote/index.html`, `vite.remote.config.ts`), the `import.meta.glob` plugin loader, and test files. Run as `npm run check:unused`, not part of `verify` at first because it reports exported types that are used only internally; promote it once the config is clean.

Claude hooks in a committed `.claude/settings.json` (fast checks only, so they do not slow every edit):

- PostToolUse on Edit and Write for `src/**/*.{tsx,css}`: run `node scripts/check-ui.mjs`. On failure exit 2 so the failure text goes back to the agent immediately.
- Stop: run `npx tsc -b`. On failure exit 2 so the agent cannot finish with type errors. Rust is not checked on Stop because clippy takes too long; `npm run verify` covers it.
- PreToolUse deny on edits to `dist/`, `src-tauri/target/`, `src-tauri/gen/`, `src-tauri/remote-dist/`, and `package-lock.json` (allow lockfile changes only through npm).

For agents without hooks, add an opt-in git pre-commit hook in `.githooks/pre-commit` that runs `npm run verify:fast` and `cargo fmt --check`, enabled with `git config core.hooksPath .githooks`. Document it; do not enable it automatically.

## UI design guide and workflow

This is the part that addresses "agents make things that look out of place".

### Restructure the design docs

Keep `DESIGN_SYSTEM.md` as the contract (tokens, primitives, patterns, checklist) and fix its stale sections (Remote status, deferred items). Add a `docs/design/` folder that the `arc-ui` skill routes to:

| File | Content |
| --- | --- |
| `docs/design/look-and-feel.md` | What Arc should feel like in a few concrete sentences: dense desktop tool, quiet chrome, content first, one accent per view, no decorative gradients or shadows on flat panels, glass only where the app theme provides it. Each rule has a short reason and a bad example |
| `docs/design/surfaces.md` | Anatomy of each surface type with measured values from the current app: editor-tab panel (Settings, GitHub, Plugins, Agents), sidebar, dialog, popover/menu, toolbar, empty state, list row, form section. For each: header height, padding, section gap, title style, where actions go, scroll container, narrow-width behavior. Each entry names the reference file to copy, for example "New settings-like panel: copy the structure of `SettingsPanel.tsx`" |
| `docs/design/icons.md` | Lucide only (plus `react-icons/si` for file types). Icon scale: 14 for dense rows and inline, 15 for toolbar `IconButton`, 16 for primary actions, 20 for empty states. Default stroke width. Always paired with a tooltip or visible label. The scale is a decision to confirm during implementation; the values above are the two most common current sizes plus the obvious next steps |
| `docs/design/copy.md` | Voice and copy rules with stable IDs: sentence case, verbs on buttons ("Clone repository", not "OK"), destructive actions name the object, errors say what happened and what to do, no "Are you sure?", no exclamation marks, short labels, consistent terms (glossary: workspace, project, chat, provider, plugin, theme) |
| `docs/design/states.md` | Required states per control and per surface: loading, empty, error, disabled, selected, focus-visible, long text, very narrow width, many items |
| `docs/design/screens/` | Reference screenshots of each existing surface in the default theme, Arc Modern, and one light theme, generated by the harness below. Agents compare their output with these images |
| `docs/design/decisions.md` | Design decisions as short records: Status, Scope, Decision, Reason, Good example, Bad example. Seed with the rules agents break most: no nested raised cards, one primary button per view, no new colors outside tokens, no new primitive without two usages |

Also fix the spacing scale ambiguity in `tokens.css`: `--space-sm` and `--space-md` are both 8px. Either document that `md` is an alias kept for compatibility and steer new code to `sm`, or change `md` after checking its usages. Decide during implementation; the guide must state which token to use for which gap.

### The `arc-ui` skill workflow

The skill starts by resolving a mode, as Vercel's skill does, so a review does not turn into an edit:

- build: new surface or component
- change: modify an existing surface
- review: check a diff, no edits
- migrate: move a legacy surface onto primitives (uses the existing migration rules)

Build and change steps:

1. Name the surface type and open the matching entry in `docs/design/surfaces.md` and its reference screenshot.
2. Open the reference implementation file it names and reuse its structure and class patterns.
3. List the primitives needed from `src/ui/`. If one is missing, follow the "two real usages" rule in `DESIGN_SYSTEM.md` instead of styling a raw element.
4. Write markup and CSS with tokens only. Check icons against `icons.md` and text against `copy.md`.
5. Run `npm run verify:fast`.
6. Render the surface in the preview harness, screenshot it at wide and narrow widths in the default theme, Arc Modern, and a light theme, and look at the images next to the reference screenshot.
7. Walk the states in `states.md` that apply.
8. Ask the `arc-ui-reviewer` subagent to review the diff and the screenshots.
9. Report which screenshots were checked. Never claim visual verification from code alone.

### Preview harness (agents can see the UI)

Add a dev-only preview route, similar to the existing `/?ui` gallery:

- `src/dev/tauriMock.ts` installs `mockWindows("main")` and `mockIPC(handler, { shouldMockEvents: true })` from `@tauri-apps/api/mocks` before the app imports run. The handler dispatches on command name to fixture functions in `src/dev/fixtures/` (settings, a small fake workspace tree, git status, plugin list, agent projects, threads, and transcript items) and returns `null` for unknown commands while logging the name once, so missing fixtures are visible.
- `main.tsx` gains `/?preview=<surface>&theme=<id>&width=<px>`, only when `import.meta.env.DEV`. It installs the mock and renders one surface (`settings`, `github`, `plugins`, `agents`, `build`, `remote-panel`, `app`) inside the normal `.app-shell` theme scope with the chosen theme. `app` renders the whole `App` with the mock.
- The mock module is imported dynamically only on this route, so production bundles do not include it. `check-docs.mjs` or a build-size test can assert that `dist/` contains no `mockIPC`.

Screenshots and visual regression:

- Add `@playwright/test` as a dev dependency with a config that starts `npm run dev` and uses the Playwright Chromium (CI installs it with `npx playwright install --with-deps chromium`; locally the system `/usr/bin/chromium` can be used through `launchOptions.executablePath`).
- `npm run screenshots` writes PNGs for every preview surface and the gallery, in three themes and two widths, to `docs/design/screens/`. Agents run it and then read the images, which Claude Code and OpenCode can view.
- `npm run test:visual` runs the same pages with `toHaveScreenshot()` against committed baselines, with a small pixel tolerance and fonts loaded first (Allo is bundled, so rendering is stable within one OS). Run it in CI on Linux only, since font rendering differs between OSes. Updating baselines is an explicit `--update-snapshots` run that a human reviews.
- Optional: a project `.mcp.json` entry for Playwright MCP so an agent can click through a preview interactively. The scripts above remain the source of verdicts.

Limits: the browser harness uses Chromium, while Arc on Linux runs on WebKitGTK. Small rendering differences (backdrop blur, scrollbars, native `<dialog>`) are possible, so final checks of glass effects and dialogs still need `npm run tauri dev`. The guide states this.

## Plans and research workflow

- Add `plans/README.md` with the template and rules. Template sections: Goal, Scope and non-goals, Findings, Decisions, Phases, Verification, Outcome. The Outcome section is filled in when the work lands, recording what changed from the plan.
- Frontmatter on every plan: `status` (`draft`, `approved`, `in-progress`, `done`, `superseded`), `updated`, and optional `superseded-by`.
- Move `done` and `superseded` plans to `plans/archive/`. Each archived plan gets a one-line note at the top saying the code is the source of truth. Triage the 27 current plans: mark each as done, superseded, or still open after checking the code. `plans/ui-gallery.png` moves to `docs/design/screens/` and `DESIGN_SYSTEM.md` is updated.
- Add `research/README.md` with a template: Question, Date, Sources (with access date), Findings marked verified or unverified, Recommendation, Open questions.
- Add `docs/decisions/` for lasting architecture decisions as short records (Context, Decision, Consequences). Seed it with decisions agents keep questioning: agents state lives in Rust, no router or state library, `App.tsx` stays a monolith, provider switching needs a new chat, worktrees for non-first chats, and remote never exposed to the internet. The root brief links the folder in one line.

## Arc Mobile parity

Arc Mobile is a separate repository at `/home/tibevdb/Documents/Apps/arc-mobile` (default branch `dev-branch`). It is a Capacitor 8 + React 19 + Vite app in `app/` that pairs with Arc's remote server. Its `app/src/` holds copies of Arc's `components/agents/`, `lib/agents/`, `remote/`, and `ui/`, so Agents and Remote changes in Arc often need the same change there. Today nothing reminds an agent of that.

Rule, added to the root `AGENTS.md` and repeated in the nested `AGENTS.md` files of `src/components/agents/`, `src/lib/agents/`, `src/remote/`, `src/ui/`, `src-tauri/src/agent/`, and `src-tauri/src/remote/`:

After finishing a feature or bug fix in these areas, decide whether Arc Mobile needs the same change. It likely does for: Agents UI changes, new or changed remote RPC methods or events, new agent features, new question or approval types, protocol or auth changes, shared `ui/` primitive changes, and settings that the remote UI reads. If it might, ask the user before ending the turn: "This change may also apply to arc-mobile: <one-line reason>. Update the mobile app too?" When unsure, ask instead of skipping. Desktop-only work (terminal panes, file attachments, Tauri-only commands that stay out of the RPC allowlist) does not need the question.

The `arc-mobile-parity` skill (`.claude/skills/arc-mobile-parity/SKILL.md`) holds:

- The parity checklist above, plus the folder mapping: Arc `src/components/agents/` to mobile `app/src/components/agents/`, `src/lib/agents/` to `app/src/lib/agents/`, `src/remote/` to `app/src/remote/`, `src/ui/` to `app/src/ui/`. Rust changes in `src-tauri/src/remote/` or the agent event and RPC shapes map to mobile's `lib/agents/api.ts` and `transport.ts`.
- The question wording above, asked through the agent's question tool when it has one, otherwise in plain text.
- If the user says yes: start exactly one subagent for the mobile work. Its brief contains the mobile repo path, what changed in Arc (diff summary, changed files, RPC method and event names, types), what to mirror and what to leave desktop-only, the mobile verification command (`cd app && npm run build`, which runs `tsc -b` and `vite build`; there is no test script), and these rules: read arc-mobile's own `README.md` and `plans/mobile-design.md` first, keep mobile-specific adaptations (touch sizes, Android back handling in `lib/back.ts`, local notifications) instead of copying desktop code over them, work on a new branch from arc-mobile's `dev-branch`, do not commit or push unless the user asked.
- After the subagent finishes, report to the user what it changed, on which branch, and the build result.

Access: the subagent works outside the vdb-ide folder, so Claude Code needs the mobile folder added to the session (`--add-dir /home/tibevdb/Documents/Apps/arc-mobile` or `/add-dir`), and the user approves edits there. The skill says so and stops with that instruction if access is missing.

Backstop: a Claude Code Stop hook (`scripts/hooks/mobile-parity-reminder.mjs`) checks `git diff --name-only` plus untracked files against the paths above. If any match and the transcript has no parity question yet in this turn, it exits 2 with "Agents or Remote files changed. Run the arc-mobile-parity check before finishing." The hook only reminds; the agent still decides relevance. To avoid repeat blocking, the hook passes when its `stop_hook_active` input is true.

Limits: the ask-then-delegate flow needs subagents and a question prompt (Claude Code has both; OpenCode has subagents). Other agents only ask in text, and the user starts the mobile work themselves. Arc Mobile has no tests, so its verification is typecheck and build only.

Arc Mobile itself gets a short `AGENTS.md` pointing back to Arc as the source of the copied folders, so an agent working there knows where shared changes originate. That file lives in the other repo and is written with the user's approval during implementation.

## Implementation phases

Each phase is independently useful and verifiable. Order matters: enforcement first catches drift introduced by the later doc work.

### Phase 1: one verify command and doc drift check

1. Add `scripts/verify.mjs` and the `verify` and `verify:fast` npm scripts. Switch CI's frontend and Rust jobs to the same steps (keep `npm audit` and `cargo audit` in CI only).
2. Add `scripts/check-docs.mjs` with the checks listed above and an allowlist file for intentional exceptions (for example `remote_bootstrap`, which may be used by the mobile client).
3. Fix every failure it reports, including the stale `DESIGN_SYSTEM.md` sections and stale `ui-baseline.json` entries.

Done when `npm run verify` passes locally and CI uses it.

### Phase 2: instruction restructure

1. Write the nested `AGENTS.md` files and sibling `CLAUDE.md` imports, moving content out of the root without changing its meaning.
2. Rewrite the root `AGENTS.md` to the brief described above and add the root `CLAUDE.md`.
3. Add `#region` markers to `App.tsx` and list them in the brief.

Done when the root brief is under about 130 lines, every moved rule exists in exactly one nested file, `check-docs.mjs` passes, and running `/context` in Claude Code shows the nested file loading after reading a file in that folder.

### Phase 3: skills and reviewer subagents

1. Write `arc-tauri-command`, `arc-setting`, `arc-plugin-api`, `arc-agent-provider`, and `arc-plan`, each verified by walking through one real past change from git history and confirming the recipe covers every file it touched.
2. Write `.claude/agents/arc-invariants-reviewer.md`.
3. Add the routing table to the root brief.
4. Write the `arc-mobile-parity` skill, the parity rule in the root and nested AGENTS.md files, and the Stop hook reminder. With the user's approval, add the short `AGENTS.md` to arc-mobile.

Done when each skill's file list matches a real historical commit, `check-docs.mjs` confirms the routing table and folders match, and a test edit to `src/components/agents/AgentComposer.tsx` makes the Stop hook ask for the parity check once and then let the turn end.

### Phase 4: lint and ratchets

1. Add ESLint with the rules and ratchet baseline described above.
2. Extend `check-ui.mjs` with the new metrics and stale-entry pruning.
3. Add `knip` with config and `check:unused`.
4. Add `.claude/settings.json` hooks and `.githooks/pre-commit`.

Done when `npm run verify` passes with the new checks, a deliberately bad edit (raw hex, off-scale icon, literal padding in a new file, Tauri import in `src/components/agents/AgentSidebar.tsx`) fails with a clear message, and the PostToolUse hook reports it back inside a Claude session.

### Phase 5: preview harness and screenshots

1. Add `src/dev/tauriMock.ts`, fixtures, and the `?preview=` route.
2. Add Playwright, `npm run screenshots`, and `npm run test:visual` with baselines, and add the visual test to CI on Linux.
3. Generate the reference screenshots into `docs/design/screens/`.

Done when every listed surface renders in the browser without console errors in all three themes, the production bundle contains no mock code, and `test:visual` passes in CI.

### Phase 6: design guide and `arc-ui` skill

1. Measure the current surfaces (header heights, paddings, gaps, icon sizes, title styles) from the code and the screenshots, and write `surfaces.md`, `icons.md`, `copy.md`, `states.md`, `look-and-feel.md`, and `decisions.md` from those measurements, so the guide describes the real app.
2. Settle the icon scale and the `--space-sm`/`--space-md` question, and add the icon-scale ratchet to `check-ui.mjs`.
3. Write the `arc-ui` skill and the `arc-ui-reviewer` subagent.
4. Update `DESIGN_SYSTEM.md` to link the new references.

Done when the evaluation below passes.

### Phase 7: plans and research cleanup

1. Add `plans/README.md`, `research/README.md`, and `docs/decisions/` with seed records.
2. Triage the existing plans, add frontmatter, and move finished ones to `plans/archive/`.

Done when `check-docs.mjs` confirms every active plan has a status.

## Evaluation of the agent guidance

Prose guidance is only useful if agents follow it, so test it the way Vercel tests its design skill, at small scale:

- Write three to five UI task prompts based on real past work (for example "add a section to Settings for X", "add a dialog to the GitHub panel", "add an empty state to Plugins").
- Run each prompt in a fresh session on a throwaway branch, with and without the `arc-ui` skill present.
- Score the results against a short rubric: primitives used, tokens only, icon scale, copy rules, states covered, screenshots produced and checked, `verify` passing, and visual match with the reference surface.
- Check separately whether the agent loaded the skill on its own. If it often does not, strengthen the trigger in the root brief or the skill description; do not just add more rules.

Repeat after any large change to the guide.

## Risks and mitigations

- Guidance that agents ignore. Mitigation: everything checkable is a script or hook; prose is limited to judgment calls; the evaluation measures skill loading.
- Docs drifting again. Mitigation: `check-docs.mjs` in `verify` and CI.
- Mock fixtures drifting from the real Rust types. Mitigation: type fixtures with the existing TypeScript types in `src/lib/agents/types.ts` and the settings types, so `tsc` fails when shapes change; log unknown commands.
- Mock code leaking into production. Mitigation: dynamic import on a DEV-only route, plus a check that `dist/` contains no mock code.
- Screenshot flakiness. Mitigation: Linux-only visual tests, fonts awaited, animations disabled with a CSS override on preview routes, small tolerance, fixed fixture data and dates.
- Chromium vs WebKitGTK differences. Mitigation: documented limit; final glass and dialog checks in `npm run tauri dev`.
- Ratchet baselines hiding real problems. Mitigation: baselines only go down; new files start at zero.
- Slower agent loops from hooks. Mitigation: only `check-ui.mjs` after edits and `tsc -b` on Stop; heavier checks stay in `verify`.
- Instructions in two systems (Claude-specific hooks and subagents versus cross-agent AGENTS.md). Mitigation: every enforced rule also exists in `verify`, which every agent runs; Claude-only features are a convenience layer.

## Verification plan

- `npm run verify` passes, and CI runs the same script.
- A seeded bad change fails each new check with a message that names the rule and file (see Phase 4).
- `check-docs.mjs` passes and fails when a documented path is renamed.
- In Claude Code, `/context` shows the root brief at start and a nested AGENTS.md only after touching its folder; the `arc-ui` skill appears in the skill list; the PostToolUse and Stop hooks fire.
- In OpenCode, the project skills are listed.
- `npm run screenshots` produces images for every surface and theme; `npm run test:visual` passes in CI; the production build has no mock code.
- The evaluation prompts show better rubric scores with the skill than without.

## Decisions

Recommendations made in this plan, open to change:

- Skills in `.claude/skills/` and listed by path in AGENTS.md, rather than `.agents/skills/` (Claude Code does not read it) or symlinks (Windows checkout).
- Keep `DESIGN_SYSTEM.md` and add `docs/design/` references instead of adopting the Stitch `DESIGN.md` format, to avoid a second token source.
- Ratchet baselines for new lint and UI rules instead of fixing every existing violation up front.
- Playwright scripts for verdicts; MCP browsing optional.
- Archive finished plans instead of deleting them.

## Assumptions

- The main agents are Claude Code and OpenCode, with Codex used sometimes. If Codex is primary, add `.agents/skills/` copies generated by a script.
- Adding dev dependencies (`eslint`, `typescript-eslint`, `eslint-plugin-react-hooks`, `eslint-plugin-jsx-a11y`, `@playwright/test`, `knip`) is acceptable. None ship in the app bundle.
- The current look is the target. The guide documents it; it does not redesign it.
- Arc Mobile stays at `/home/tibevdb/Documents/Apps/arc-mobile` with `dev-branch` as its base, its verification stays `cd app && npm run build`, and the mobile subagent works on its own branch without committing unless asked.

## Open questions

- Icon scale: confirm 14/15/16/20, or prefer 14/16/20 and migrate the 15s over time.
- `--space-md`: keep as an alias of 8px or change it.
- Should the visual regression test block CI from the start, or run as a warning for the first few weeks?
- Is the opt-in pre-commit hook wanted at all?

## Outcome

Implemented 2026-12-04 on `feature/agent-workflow-and-ui-guide`, pending owner review. Differences from the plan:

- Extra nested briefs: `src-tauri/AGENTS.md` (backend command list and invariants) and `src/lib/agents/AGENTS.md` plus `src/remote/AGENTS.md` (the parity rule needed a home there).
- There is no built-in light theme, so the preview harness generates one (`src/dev/fixtures/settings.ts`, "Preview Light") the way the Theme Maker would.
- The reference screenshots in `docs/design/screens/` double as the `test:visual` baselines; `npm run screenshots` writes to `test-results/screens/` so agents never overwrite the references. `plans/ui-gallery.png` was replaced by the generated `gallery-modern-*.png`.
- `verify` also runs `scripts/check-bundle.mjs` (no mock or gallery code in `dist/`) and supports `--frontend` and `--rust` for the CI jobs.
- `check-ui.mjs` gained a `spaceMdAlias` ratchet for the `--space-md` decision.
- All 26 earlier plans were checked against the code and archived as done.
- Open questions answered with the recommended defaults, pending confirmation: icon scale 14/15/16/20; `--space-md` stays an 8px alias; the visual test runs in CI with `continue-on-error`; the opt-in `.githooks/pre-commit` exists but is not enabled.
- Not run: the evaluation prompts, the `/context` check in Claude Code, and the OpenCode skill listing. They need fresh agent sessions.
