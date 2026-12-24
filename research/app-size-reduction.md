# How much can Arc shrink without removing features?

## Question

How much can Arc reduce source lines, tracked repository bytes, and shipped app size while preserving all user-facing features and tests?

Related plan: [plans/app-shrink.md](../plans/app-shrink.md)

## Date

2026-12-24

## Sources

- Repository at `92b7c98` (`dev-branch`), inspected with `git ls-files`, `du`, `rg`, `knip`, and package manifests (accessed 2026-12-24).
- `src/app/FileIcon.tsx`, `package.json`, `package-lock.json`, `docs/design/icons.md`, `scripts/docs-allowlist.json` (accessed 2026-12-24).
- `src/assets/fonts/AlloVariable.woff2`, `src/assets/fonts/OFL.txt`, `src/styles/fonts.css`, `src/styles/tokens.css`, `fc-scan` output (accessed 2026-12-24).
- `src/lib/monaco.ts`, `dist/`, `src-tauri/remote-dist/`, `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml`, `src-tauri/Cargo.lock`, Cargo registry sources for `tauri-2.13.0` and `tauri-codegen-2.8.0` (accessed 2026-12-24).
- Git history including `56259b3`, `a8eea06`, `b0ba3de`, `2ff67e8`, `4e8dd88` (accessed 2026-12-24).
- `plans/css-reduction.md`, `plans/codebase-quality-overhaul.md` (older plan review, accessed 2026-12-24).

## Findings

- Verified: repository tracked files total 571 files, 154,456 lines, and 9,948,870 bytes. Source (`src` plus `src-tauri/src`) is about 110,373 lines across TypeScript, CSS, and Rust.
- Verified: cutting about 50% of source lines while keeping every feature is not feasible. `knip` reports only 9 unused exports/exported types and no unused files or dependencies. A duplicate-block scan (18 normalized non-empty lines) found only three small matches involving `App.tsx`; there is no large copy-paste layer left. Previous cleanup already removed archived plans, dead exports, comments, and CSS fallbacks in `56259b3`, `a8eea06`, and `b0ba3de`.
- Verified: `motion-showcase/` has 36 tracked files, 8,150 lines, and 2,053,589 bytes, and nothing in the app, tests, scripts, docs, or CI references it. Deleting it alone removes about 5.3% of tracked lines and 20.6% of tracked bytes.
- Verified: `react-icons` is only imported by `src/app/FileIcon.tsx` for 12 Simple Icons brand glyphs (`SiCss`, `SiHtml5`, `SiJavascript`, `SiJson`, `SiMarkdown`, `SiPhp`, `SiReact`, `SiSass`, `SiSvg`, `SiTypescript`, `SiXml`, `SiYaml`). The package occupies 85 MB in `node_modules`; `docs/design/icons.md` and `scripts/docs-allowlist.json` mention it.
- Verified: `AlloVariable.woff2` is 738,492 bytes. It is a variable font covering Basic Latin, Latin-1, Latin Extended, Vietnamese, punctuation, arrows, and symbols, with no Cyrillic, Greek, or CJK. `OFL.txt` has no Reserved Font Name clause. `uv 0.13.12`, `woff2_compress`, `woff2_decompress`, and `fc-scan` are installed; `fonttools` is not installed. An ephemeral venv under `/tmp/opencode` can run `pyftsubset` without adding a project dependency.
- Verified: current `dist/` is 20,428,086 bytes in 146 files. Monaco workers and core account for roughly 13.9 MB: `ts.worker` 7,087,856 bytes, Monaco core 4,236,197 bytes, `css.worker` 1,096,006 bytes, `html.worker` 758,626 bytes, `json.worker` 448,843 bytes, and `editor.worker` 317,037 bytes. Removing Monaco features would break editor behavior, so it stays. Prettier language chunks are lazy and back the formatting feature, so they stay. `react-icons` is tree-shaken to the 12 used icons in `dist`.
- Verified: Tauri 2.13 default features include `compression`, and `tauri-codegen` embeds release assets with Brotli quality 9. Release binary savings from frontend asset reduction are therefore smaller than raw `dist` savings.
- Verified: `src-tauri/Cargo.toml` release profile uses `opt-level = 3`, `lto = true`, `codegen-units = 1`, `strip = true`. There is no release baseline committed yet; a baseline build was started for comparison. `opt-level = "z"` and `panic = "abort"` are untested for this project.
- Verified: CSS totals 13,812 lines across 42 files. The safe mechanical reductions listed in the older `plans/css-reduction.md` are already applied. Remaining CSS cleanup is limited to verified dead selectors or declarations and needs careful review.
- Verified: `docs/design/screens/` contains 44 PNG baselines (2,184,340 bytes) used by `npm run test:visual`. Recompressing one sample with ImageMagick level 9 made it larger, with identical pixels. Do not alter pixels.
- Verified (implementation, 2026-12-24): `AlloVariable.woff2` subset to 568,028 bytes (444 glyphs, cmap 300; all variable axes and OFL metadata kept), `react-icons` removed (node_modules 401M on disk), `dist` 20,254,378 bytes in 146 files, `src-tauri/remote-dist` 1,291,446 bytes in 6 files, and release binary 50,054,272 bytes with `opt-level = "z"` plus `panic = "abort"` versus 62,687,744 baseline. Full `npm run verify` passed (310 Rust tests passed, 1 ignored; 637 Vitest tests passed).
- Verified: `npm run verify:fast` passed before edits: TypeScript, oxlint (0 errors, 44 baselined warnings), Vitest (77 files, 637 tests), static UI ratchet, and docs checks. Visual tests were not run.
- Verified: `.gitignore` ignores `plans/*` except README and archive; `research/` notes are tracked.

## Recommendation

Keep every feature and do the safe, measurable cuts: delete `motion-showcase/`, inline the 12 Simple Icons paths and remove `react-icons`, subset `AlloVariable.woff2` to UI-relevant glyphs while keeping variable weights and license metadata, remove truly unused exports/code outside shared mobile folders (`src/ui`, `src/lib/agents`, `src/components/agents`, `src-tauri/src/agent`, `src-tauri/src/remote`), then test lean release profile settings against a measured release binary. Re-run non-visual verification and rebuild both frontends and the release binary. Expect roughly 5-8% fewer source lines and 20%+ fewer tracked bytes, not 50%; app bundle/binary gains will be smaller because Monaco dominates the frontend and Tauri Brotli-compresses embedded assets.

## Open questions

- Whether visual regression baselines need updating after font subsetting and inline icons; visual tests were not run because no visual check was approved.
- Whether `opt-level = "z"` runtime tradeoffs are acceptable: it produced the 50,054,272-byte release binary and passed tests, but the app was not launched interactively.
