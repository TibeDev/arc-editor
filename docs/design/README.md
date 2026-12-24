# Arc design guide

`DESIGN_SYSTEM.md` is the contract: tokens, primitives, patterns, checklist. The files here describe how Arc looks and feels so new work matches the existing app. Agents reach them through `.claude/skills/arc-ui/SKILL.md`.

| File | Read when |
| --- | --- |
| `look-and-feel.md` | Starting any UI work |
| `surfaces.md` | Building or changing a panel, sidebar, dialog, menu, toolbar, list, or form |
| `icons.md` | Adding or changing an icon |
| `copy.md` | Writing any visible text |
| `states.md` | Checking which states a control or surface must cover |
| `decisions.md` | Before breaking a rule, and when adding a new rule |
| `screens/` | Comparing your output with the current app |

## Preview harness

The dev server can render real surfaces in a browser with mocked Tauri IPC:

```text
npm run dev
http://127.0.0.1:1420/?preview=<surface>&theme=<theme>&width=<px>
```

- Surfaces: `settings` (add `&category=remote` for Remote settings), `github`, `plugins`, `agents`, `build`, `app` (the whole app with a fixture workspace). The primitive gallery stays at `/?ui`.
- Themes: `classic` (Arc Classic + Dark), `modern` (Arc Modern + Obsidian), `sonoma` (Arc Sonoma + Obsidian), `light` (Arc Modern + a generated light theme, as a user would make in the Theme Maker).
- The mock lives in `src/dev/tauriMock.ts`; fixtures in `src/dev/fixtures/` are typed against the real app types. Unmocked commands return `null` and are logged once to the console as `unmocked command: <name>`. Add a fixture when a surface needs one.
- The route exists only when `import.meta.env.DEV` is true. `scripts/check-bundle.mjs` (part of `npm run verify`) fails if mock code reaches `dist/`.

## Screenshots

- `npm run screenshots` renders every surface in all three themes at 1280 px and 760 px wide into `test-results/screens/` (gitignored). Open the PNGs and compare them with the matching file in `screens/`.
- `screens/` holds the reference images. They are also the baselines for `npm run test:visual`, which fails when a surface drifts more than 1 percent of pixels.
- Refreshing the references is a deliberate, human-reviewed step: `npx playwright test --project=visual --update-snapshots`, then review the image diff before committing.
- Run one surface with `npm run screenshots -- --grep agents`.
- Locally Playwright uses `/usr/bin/chromium` when it exists (override with `PLAYWRIGHT_CHROMIUM_PATH`); CI installs Playwright's Chromium. Visual tests run on Linux only.

## Limits

The harness renders in Chromium. Arc on Linux runs in WebKitGTK, so backdrop blur, glass, scrollbars, and native `<dialog>` can differ slightly. Check glass effects and dialogs in `npm run tauri dev` before calling them done. Never claim visual verification from code alone.
