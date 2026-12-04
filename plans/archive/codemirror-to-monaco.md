---
status: done
updated: 2026-12-04
---

> Archived 2026-12-04 after checking the code. The code is the source of truth; this plan is history.

# Replace CodeMirror 6 with Monaco

Status: proposed
Target: Arc 0.2.0
Branch base: `dev-branch`

Sequencing decision (2026-11-30): land the Monaco editor core first: Phases 0-4. The plugin language/provider API is a deliberate follow-up after the editor works. Accept that CodeMirror-extension plugins stop providing inline features until that follow-up. Do not build a compatibility shim. The first session must still keep `api.editor` working and the build green, converting only the plugin runtime code required for that.

## Goal

Replace CodeMirror 6 with `monaco-editor` as the only source editor. Keep every editor feature Arc ships today, add the Monaco features that remove the current gaps (real JS/TS/JSON/CSS/HTML language services, inline hover, definition, rename, code actions, parameter hints, diagnostics), and keep all app themes working without a theme-format change.

Opening a file should feel like VS Code, not a textarea with highlighting. Split panes share one buffer. Themes still switch live. Plugins that extend the editor keep working after a documented API change.

## Scope

In scope:

- Editor surface in `src/App.tsx` (`EditorPane`, `editorViews`, save/format/external reload, palette commands, plugin host actions).
- Monaco setup, workers, lazy loading, Vite chunking.
- Language mapping for the formats Arc supports today: HTML, CSS/SCSS, JS/JSX, TS/TSX, JSON/JSONC, Markdown, PHP, SVG.
- Theme bridge from `ThemeColors` to a Monaco theme plus CSS overrides for glass surfaces.
- Plugin editor API (`api.editor`), language providers (`api.languages.*`), decorations, code lens, inlay hints, diagnostics.
- Read-only remote file viewer (`src/remote/files/FileBrowser.tsx`).
- Docs, dependency cleanup, tests, verification.

Out of scope for this migration:

- A full LSP client (`monaco-languageclient` + external language servers). Plugin providers and Monaco's built-in services cover the current feature set. LSP can be a later phase without redoing this work.
- ProseMirror-style custom editor surfaces. `registerCustomEditor` stays as is.
- Changing the theme file format or `ThemeColors` slots.
- Rust backend changes. No Tauri command changes are needed.
- Monaco in the remote bundle. The remote SPA must stay small.

## Requirements and acceptance criteria

Functional parity:

1. Every file type that has highlighting today still has highlighting, with equal or better token quality.
2. Autocomplete still works for HTML tags, HTML close tags, PHP open tags, and the PHP built-in list. Monaco adds JS/TS members, JSON keys/values, CSS properties, HTML attributes, and parameter hints.
3. Tab still expands `!` into the HTML5 template in HTML/PHP files. Tab still indents elsewhere and still accepts an open suggestion.
4. `api.editor` methods keep their signatures and offset semantics: get/set text, selection, edits, reveal, open at line, save, format, focus, decorations, will-save.
5. Plugin completion, hover, definition, reference, rename, code action, code lens, inlay hints, signature help, folding, document symbols, workspace symbols, and semantic decorations appear inline in the editor.
6. Split panes editing the same file stay in sync. Undo history is per file, not per pane.
7. External file changes (watcher, format, plugin) reload the model without losing the undo stack and without firing a false dirty event.
8. Theme switching changes editor background, text, gutter, cursor, selection, active line, indent guides, find widget, suggest widget, hover, and all token colors, live, with no reload.
9. Glass/transparent editor backgrounds still work.
10. No `@codemirror/*`, `@lezer/*`, or `@replit/codemirror-*` imports remain in `src/`.
11. `npm run build`, `npm test`, and `cargo test` pass.
12. Remote file view renders highlighted text without shipping Monaco.

Quality gates:

- Monaco loads lazily. App startup bundle does not include the editor.
- No model leak after closing a tab: models are disposed with the file.
- `editContext: false` is set for Tauri webview keyboard compatibility.
- All new colors come from `ThemeColors`; no hardcoded hex in editor code.

## Current state

The detailed inventory lives in the working notes and is summarized here.

- `src/App.tsx` owns the editor. `EditorPane` (line ~1050) builds an `EditorView`, keeps language/settings/theme compartments, snapshots selection and scroll, and registers the view in `editorViews: Map<path, Map<groupId, EditorView>>`.
- `buildCodeHighlighting` (line 380) maps theme slots to Lezer tags. `themeCss` in `src/lib/settings.ts` (lines 561-590) emits `.cm-*` CSS for the same colors.
- `src/lib/pluginRuntime.ts` exposes `api.codemirror` and builds CM extensions for plugin providers, decorations, code lens, inlay hints, and semantic tokens.
- `src/lib/editorCompletion.ts` is CM-only (HTML tag and PHP open tag providers), with a vitest file.
- `src/remote/files/FileBrowser.tsx` uses a read-only CM instance with a regex tokenizer.
- `vite.config.ts` has manual chunks for CM packages.
- Formatting, diffs, image viewing, tabs, splits, watchers, and plugin panels are editor-agnostic and should not change.

## Architecture

### Editor instance and models

One Monaco model per file, one editor per pane.

- Model registry lives in `src/lib/monaco.ts`: `Map<string, monaco.editor.ITextModel>`.
- Model URI: `monaco.Uri.file(join(workspaceRoot, path))` when the workspace is known, otherwise `monaco.Uri.parse('inmemory://arc/' + encodeURI(path))`. Absolute file URIs let the TS worker resolve imports between open project files.
- Splits create separate `IStandaloneCodeEditor` instances attached to the same model. This gives shared content and one undo stack per file. It also means cursor and scroll are per editor, which must be saved with `editor.saveViewState()` and restored on mount.
- `editorViews` keeps its shape but changes type to `Map<string, Map<GroupId, monaco.editor.IStandaloneCodeEditor>>`. Existing focus and cycling code then needs only a type change.
- Dispose the model when the last tab for that path closes. Do not dispose on pane unmount, because another split may still hold the model.
- Monaco owns undo/redo. Remove CM history imports and calls.

### Initialization and workers

New `src/lib/monaco.ts` exports a lazy singleton:

```ts
let monacoPromise: Promise<typeof import('monaco-editor')> | null = null;
export function getMonaco() { ... }
```

- Import `monaco-editor` dynamically inside `getMonaco()` so Vite emits a separate chunk.
- Import workers with Vite's `?worker` suffix and assign `self.MonacoEnvironment = { getWorker }` once, before the first editor is created:
  - editor worker: `monaco-editor/esm/vs/editor/editor.worker?worker`
  - json: `.../language/json/json.worker`
  - css/scss/less: `.../language/css/css.worker`
  - html/handlebars/razor: `.../language/html/html.worker`
  - typescript/javascript: `.../language/typescript/ts.worker`
- Worker loading under `tauri://` is the highest-risk item. Verify it in Phase 0 inside the real app. If classic workers fail, switch the worker imports to `?worker&inline` before changing anything else.
- Set `editContext: false` on every editor. Monaco 0.53+ uses the EditContext API, which breaks arrow keys and Tab in some Tauri webviews.
- Do not add `@monaco-editor/react`. It defaults to a CDN loader, adds a dependency, and hides the model lifecycle we need.

### Language setup

New `languageIdForPath(path)` in `src/lib/monaco.ts`.

| Extension | Monaco language id |
| --- | --- |
| html, htm, svg | `html` |
| css | `css` |
| scss | `scss` |
| js, mjs, cjs | `javascript` |
| jsx | `javascript` |
| ts, mts, cts | `typescript` |
| tsx | `typescript` |
| json, jsonc | `json` |
| md, mdx | `markdown` |
| php | `php` |

Configure once:

- `monaco.languages.typescript.typescriptDefaults.setCompilerOptions({ jsx: ReactJSX, target: ESNext, moduleResolution: NodeJs, allowNonTsExtensions: true, allowJs: true })`. Mirror for `javascriptDefaults`.
- `monaco.languages.json.jsonDefaults.setDiagnosticsOptions({ validate: true, allowComments: true })`.
- Register Arc's completion providers for `html` and `php` (Phase 3).
- Keep Arc's plugin language ids separate from Monaco language ids. `api.editor.getLanguage()` must keep returning Arc's id.

TypeScript intellisense resolves imports between open models only. Disk-wide project resolution needs a language server or a custom TS host. That is a known limit. CodeMirror had no TS intellisense at all, so this is not a regression.

### Editor options from settings

Map existing settings directly; do not add new settings in this migration.

| Setting | Monaco option |
| --- | --- |
| `lineNumbers` | `lineNumbers: 'on' \| 'off'` |
| `wordWrap` | `wordWrap: 'on' \| 'off'` |
| `tabSize` | `model.updateOptions({ tabSize, insertSpaces: true })` |
| `fontFamily`/`fontSize`/`lineHeight` | `fontFamily`, `fontSize`, `lineHeight: Math.round(fontSize * lineHeight)` |
| `autoCloseBrackets` | `autoClosingBrackets`, `autoClosingQuotes` |
| `bracketMatching` | `matchBrackets: 'always' \| 'never'` |
| `autoIndent` | `autoIndent: 'full' \| 'none'` |
| `activeLine` | `renderLineHighlight: 'line' \| 'none'` |
| `indentGuides` | `guides: { indentation: true }`, `bracketPairs: true` |
| `autocomplete` | `quickSuggestions`, `suggestOnTriggerCharacters`, `parameterHints.enabled` |

Always set `wordBasedSuggestions: 'off'` to match CodeMirror's provider-only behavior. Set `colorDecorators: true` for CSS/SCSS only, matching the old color picker. Set `occurrencesHighlight: true` and `selectionHighlight: true` to replace `highlightSelectionMatches`.

### Tab template expansion

Keep `expandDocumentTemplate`, port it to a model edit.

Use `editor.onKeyDown`. If the key is Tab, the model value is exactly `!`, and the language is HTML or PHP, call `preventDefault`, run `editor.executeEdits`, then `editor.setPosition`. Otherwise, do nothing and let Monaco handle Tab. This preserves indent and suggestion acceptance without abusing `addCommand`.

### Themes

Add `src/lib/monacoTheme.ts`:

```ts
export function monacoThemeId(theme: ThemeDefinition): string;
export function buildMonacoTheme(theme: ThemeDefinition): monaco.editor.IStandaloneThemeData;
export function applyMonacoTheme(monaco, theme): void;
```

`buildMonacoTheme` picks `base: 'vs' | 'vs-dark'` from the luminance of `colors.editor`, then sets `inherit: true`, token rules, and UI colors.

Token rules:

| `ThemeColors` slot | Monaco token selectors |
| --- | --- |
| `keyword` | `keyword` |
| `control` | `keyword.control` |
| `string` | `string`, `regexp` |
| `number` | `number` |
| `function` | `function` |
| `type` | `type`, `type.identifier`, `class`, `interface`, `enum`, `typeParameter` |
| `property` | `property`, `attribute.name` |
| `tag` | `tag`, `metatag` |
| `attribute` | `attribute.value` |
| `comment` | `comment` (italic) |
| `operator` | `operator`, `delimiter`, `keyword.operator` |
| `meta` | `annotation`, `namespace` |
| `invalid` | `invalid` + `invalidBackground` |
| `namespace` | `namespace` |

`identifier`, `variable`, `parameter`, and `variable.predefined` inherit the theme foreground. Do not map them to the function color; that would color every variable.

UI colors:

- `editor.background` → `editor`
- `editor.foreground` → `text`
- `editorLineNumber.foreground` → `lineNumber`
- `editorLineNumber.activeForeground` → `text`
- `editor.lineHighlightBackground` → `activeLine`
- `editorCursor.foreground` → `cursor`
- `editor.selectionBackground` → `selection`
- `editor.selectionHighlightBackground` → `selection`
- `editorIndentGuide.background1` → `indentGuide`
- `editorIndentGuide.activeBackground1` → `muted`
- `editorBracketMatch.background` → `activeLine`, `editorBracketMatch.border` → `accent`
- `editorSuggestWidget.background` → `raised`
- `editorSuggestWidget.border` → `border`
- `editorSuggestWidget.foreground` → `text`
- `editorSuggestWidget.selectedBackground` → `selected`
- `editorSuggestWidget.highlightForeground` → `accent`
- `editorHoverWidget.*` → same as suggest widget
- `editorWidget.background`/`border` → `raised`/`border`
- `editorFindMatchBackground` → `highlight` or `selected`
- `editorGutter.background` → transparent
- `scrollbarSlider.background` → `border` with alpha
- `minimap.background` → `editor`
- `editorError.foreground` → `error`, `editorWarning.foreground` → `warning`
- `editorOverviewRuler.border` → transparent

Call `monaco.editor.defineTheme(id, data)` then `monaco.editor.setTheme(id)` from the existing theme effect. Generate the id from the theme id plus a hash of the colors so a color edit forces a redefinition.

Glass background: `defineTheme` takes an opaque `editor.background`. Keep it opaque inside Monaco, then override CSS when the app uses glass:

```css
.editor-pane .monaco-editor,
.editor-pane .monaco-editor .margin,
.editor-pane .monaco-editor-background {
  background: transparent !important;
}
```

`.editor-pane` already paints `editorBackground` from `themeCss`, so the glass effect survives. Keep the minimap background transparent too when glass is active.

Remove the `.cm-*` rules from `themeCss` (`settings.ts` lines 561-590) and from `src/styles/styles.css` (lines 440-449, 547-580, 723-741, 1776, 1869, 1885-1998). Add Monaco equivalents for the suggest widget, hover, find widget, and scrollbars. Theme token colors no longer need CSS classes.

### Plugin API (v2)

This breaks the plugin API on purpose. Arc is 0.1.x beta and plugin authors are few. Document it in `PLUGIN_API.md` and `ARC_AGENT_KIT.md`; remove `api.codemirror`.

`api.languages.register` changes from a CM extension loader to:

```ts
{
  id: string;
  name: string;
  extensions?: string[];
  filenames?: string[];
  aliases?: string[];
  configuration?: unknown;
  languageId?: string;          // map to a built-in Monaco language
  monarch?: monaco.languages.IMonarchLanguage; // optional custom tokenizer
}
```

- If `languageId` is present, Arc maps the extension to that built-in language.
- If `monarch` is present, Arc calls `monaco.languages.register({ id })` and `setMonarchTokensProvider`.
- Drop `registerGrammar` and the grammar extension path. A custom TextMate grammar can be a later feature; Monaco supports it only through `monaco-editor-textmate` plus `vscode-textmate`, which is extra weight.

Provider adapters in `src/lib/pluginRuntime.ts`:

- `registerCompletionItemProvider`: convert plugin offsets with `model.getPositionAt()`; map completion items to `monaco.languages.CompletionItem`; `range` from `from`/`to`. Support `resolveCompletionItem`.
- `registerHoverProvider`: convert hover markdown to `{ contents: [{ value }] }`.
- `registerDefinitionProvider` / `registerReferenceProvider`: map `{path, from, to}` to `{ uri, range }`; open target file through the host before returning when it is not open.
- `registerRenameProvider`: return `monaco.languages.WorkspaceEdit` with `TextEdit`s. For edits in unopened files, call the host apply path after Monaco confirms.
- `registerCodeActionProvider`, `registerSignatureHelpProvider`, `registerDocumentSymbolProvider`, `registerFoldingRangeProvider`, `registerSelectionRangeProvider`: direct adapters.
- `registerCodeLensProvider` and `registerInlayHintsProvider`: return native Monaco objects, replacing the current decoration widgets.
- `registerSemanticTokensProvider`: keep rendering through `createDecorationsCollection` for now to preserve classes and avoid the standalone theme limitation for semantic token colors. Revisit later.
- `api.diagnostics.createCollection`: call `monaco.editor.setModelMarkers(model, owner, markers)`. This is new behavior and closes an existing gap.

Keep host-side quick-pick commands (`pluginGoToDefinition`, `pluginFindReferences`, `pluginRenameSymbol`, `pluginDocumentSymbols`, `pluginWorkspaceSymbols`, `pluginCodeActions`, `pluginSignatureHelp`) because the palette uses them. They now read Monaco position and word.

`api.editor` internals:

- `getText` → `model.getValue()`.
- `setText` / `replaceRange` / `applyEdits` → `editor.executeEdits` or `model.applyEdits`.
- `getSelection` / `setSelection` → `editor.getSelection()` / `editor.setSelection`, with offsets converted through `model.getOffsetAt` / `getPositionAt`.
- `revealRange` → `editor.revealRangeInCenterIfOutsideViewport`.
- `getVisibleRanges` → `editor.getVisibleRanges()` mapped to offsets.
- `getVersion` → `model.getVersionId()`.
- `openAt` → set position and reveal; no polling needed.
- `insertSnippet` → keep `parseSnippet`, insert plain text, apply the final selection. Monaco's snippet controller can replace this later.
- Decorations: one `createDecorationsCollection()` per editor, keyed by plugin owner; convert stored offset ranges with `model.getPositionAt`.
- `focus` → `editor.focus()`.
- `openDiff` → keep the DOM overlay in this phase. Replacing it with `monaco.editor.createDiffEditor` is Phase 7.

### Remote file viewer

Do not ship Monaco to the remote SPA.

- Replace CM in `src/remote/files/FileBrowser.tsx` with a React `<pre>` that renders spans from the existing regex tokenizer. React escapes text automatically, so this also removes the manual escaping risk.
- Keep the 200k character skip.
- Keep `cm-tok-*` class names initially to avoid touching CSS; rename to `remote-tok-*` only if desired.
- Remove `@codemirror/state` and `@codemirror/view` imports. The remote bundle then loses its only editor dependency.

### Save, format, and external reload

- `flushPendingEditorContent` reads `models.get(path)?.getValue()`.
- `saveFile` is unchanged except for the content source.
- `updateFile(path, content, replace)` writes `fileContents` and, when the file is open and `replace` is true, applies a full-document edit to every model for that path.
- External reload uses `model.applyEdits([{ range: model.getFullModelRange(), text }])` guarded by an `applyingExternalContent` flag. Do not use `setValue`; it resets undo and decorations. After the edit, clamp the selection to the new length and restore scroll/view state.
- Change events from the external edit must not call `onChange` and must not mark the file dirty.

## Implementation phases

Each phase leaves the app buildable. Phases 0-3 must land together before the editor swap is usable; 4-7 can follow.

### Phase 0: Compatibility spike (0.5-1 day)

- Add `monaco-editor@^0.58.0`.
- Create a throwaway dev-only view (`?monaco` query in `src/main.tsx`) that mounts a Monaco editor with the worker setup.
- Run `npm run tauri dev` and verify inside the Tauri window: workers load, typing works, arrows/Tab/Home/End work, clipboard shortcuts work, IME works, find widget opens, suggestion widget opens.
- Test the same on Linux (primary), Windows WebView2, and macOS WKWebView if available. Record results.
- Decide `?worker` vs `?worker&inline` based on the result. Delete the spike view before Phase 1 merges.

Exit criteria: Monaco is usable in the real app shell with no monkey patches beyond `editContext: false`.

### Phase 1: Foundation modules

- Add `src/lib/monaco.ts`: lazy loader, worker environment, `languageIdForPath`, compiler/diagnostics defaults, model helpers (`getModel`, `disposeModel`, `modelUri`).
- Add `src/lib/monacoTheme.ts`: theme builder and applier.
- Add unit tests for `languageIdForPath` and `buildMonacoTheme` (pure functions).
- Update `vite.config.ts`: remove CM manual chunks, keep `react-vendor`, add `chunkSizeWarningLimit` if needed. Do not force Monaco into a manual chunk; the dynamic import handles it.
- Add `src/types/monaco.d.ts` only if the ESM types need a module declaration. Prefer the package types.

Exit criteria: `npm run build` passes, Monaco chunk is emitted separately, unit tests pass.

### Phase 2: Editor pane swap

Rewrite `EditorPane` in `src/App.tsx`:

- Replace CM imports with `getMonaco()`.
- Create or reuse the model, then `monaco.editor.create(host.current, options)`.
- Register `onDidChangeModelContent` (skip external edits), `onDidChangeCursorSelection`, `onDidFocusEditorText`.
- Save and restore view state per path and group. Replace the CM snapshot ref.
- Replace the language effect with `monaco.editor.setModelLanguage` and plugin language resolution.
- Replace the settings effect with `editor.updateOptions` plus `model.updateOptions`.
- Replace the theme effect with `applyMonacoTheme`.
- Replace the external content effect with the model edit described above.
- Replace `editorViews` types and all call sites: focus cycling, `editorViewForPath`, plugin host actions, `setEditorText`.
- Replace `flushPendingEditorContent`.
- Dispose models in tab-close handling, not in pane unmount.
- Keep the image viewer, terminal, preview, plugin panel, and agents branches untouched.

Exit criteria: open, edit, save, split, switch tabs, theme switch, and external reload work with no CM code left in `App.tsx`.

### Phase 3: Parity features

- Rewrite `src/lib/editorCompletion.ts` for Monaco: `htmlTagCompletion` as a `CompletionItemProvider`, PHP built-ins, PHP open tag, close-tag insertion. Export registration helpers, not CM extensions.
- Move `phpCompletions` into the same module so all language completion lives in one place.
- Replace `expandDocumentTemplate` with the `onKeyDown` Tab handler.
- Enable `occurrencesHighlight`, `colorDecorators` for CSS/SCSS, `matchBrackets`, `formatOnPaste` off (prettier on save stays).
- Verify Monaco find/replace replaces the custom `.cm-panel.cm-search` styling. Add Monaco find widget colors to the theme.
- Rewrite `src/lib/editorCompletion.test.ts` to test the pure completion item builders and the template expansion decision function. Extract those decisions into small pure helpers so the test doesn't need a DOM.

Exit criteria: HTML/PHP completions and the `!` template behave as before; JS/TS/CSS/JSON get their new built-in services.

### Phase 4: Themes and CSS

- Implement token and UI color mapping from the table above.
- Remove CM CSS from `settings.ts` and `styles.css`.
- Add Monaco CSS for the suggest widget, hover, find widget, scrollbars, and transparent glass surfaces.
- Verify every built-in theme and a custom theme: background, text, gutter, cursor, selection, active line, indent guides, tokens, suggest widget, hover, find widget.
- Verify light and dark themes pick the correct base.
- Check `ThemeMaker` preview still matches (it is static and unaffected).

Exit criteria: no theme file changes required; theme switching is live and visually consistent.

### Phase 5: Plugin API v2

- Change language registration to the new shape; remove grammar extensions and `api.codemirror`.
- Add provider adapters in `pluginRuntime.ts`.
- Rewrite `api.editor` internals for Monaco.
- Add diagnostics markers.
- Keep the host quick-pick commands working.
- Update `PLUGIN_API.md`, `ARC_AGENT_KIT.md`, and the plugin manager API docs in `components/PluginPanel.tsx` if they list `api.codemirror`.
- Add a fixture plugin test or a small in-repo example that registers a language, a completion provider, and a decoration.

Exit criteria: a test plugin can register a language, provide completion/hover/definition/rename, add decorations, and emit diagnostics.

### Phase 6: Remote viewer

- Replace CM in `FileBrowser.tsx` with the React `<pre>` renderer.
- Remove CM imports from the remote bundle.
- Verify remote build output size drops and highlighting still works.
- Run the remote build via `npm run build`.

Exit criteria: remote bundle has no editor dependency and file view still highlights.

### Phase 7: Optional upgrades

Only after the core migration is stable:

- Replace the DOM diff overlay with `monaco.editor.createDiffEditor` in a modal.
- Enable Monaco sticky scroll and a minimap toggle, with new settings and an `APP_SETTINGS_VERSION` bump.
- Add semantic token providers if theme coloring proves reliable.
- Add a real LSP bridge (`monaco-languageclient`) for project-wide TS/PHP intelligence.

### Phase 8: Cleanup and docs

- Remove CM dependencies from `package.json` and the lockfile.
- Update `AGENTS.md` (stack line, command notes, plugin API notes).
- Update `README.md` if it mentions CodeMirror or editor shortcuts.
- Update `DESIGN_SYSTEM.md` only if it documents editor classes.
- Run `graphify update .`.
- Final `npm run build`, `npm test`, `cargo test`, and a manual Tauri pass.

## Feature parity matrix

| Feature | Today (CM) | After (Monaco) |
| --- | --- | --- |
| Syntax highlighting | Lezer + custom HighlightStyle | Monarch built-ins + theme rules |
| HTML tag completion | Custom provider | Custom provider (ported) |
| PHP completions | Custom provider | Custom provider (ported) |
| PHP open tag / template | Custom provider + Tab | Custom provider + Tab handler |
| JS/TS intellisense | None | TS worker (completions, hover, signature, rename, definition, markers, formatting) |
| JSON validation | None | JSON worker (schema-aware diagnostics for configured schemas) |
| CSS/SCSS | Syntax only | CSS worker (completions, hover, colors) |
| HTML | Syntax + tag completion | HTML worker (attributes, docs, validation) |
| Markdown | Syntax | Syntax |
| Multi-cursor | CM default (Alt-click etc.) | Monaco default (Alt-click, Ctrl+D action) |
| Find/replace | CM search panel | Monaco find widget |
| Occurrence highlight | `highlightSelectionMatches` | `occurrencesHighlight` |
| Color picker | Replit CSS color picker | `colorDecorators` |
| Indent guides | Custom CM decoration | `guides.indentation` |
| Bracket matching | `bracketMatching` | `matchBrackets` |
| Split panes | Shared CM doc via cloned doc + sync | Shared model |
| Undo | Per view | Per model (shared across splits) |
| Plugin providers | CM extensions | Monaco providers |
| Plugin decorations | CM StateField | `createDecorationsCollection` |
| Code lens / inlay hints | CM widgets | Native Monaco providers |
| Diagnostics | Events only | Model markers |
| Diff | DOM overlay | DOM overlay (Phase 7: diff editor) |
| Remote viewer | CM read-only | `<pre>` spans |
| Glass background | CSS on `.cm-editor` | CSS on `.monaco-editor` + themed opaque base |

## Risks and mitigations

| Risk | Impact | Mitigation |
| --- | --- | --- |
| Workers fail under `tauri://` | Editor loads but no language services, or blank editor | Phase 0 spike; fallback `?worker&inline`; verify in real app, not just browser |
| Monaco EditContext breaks keys in WebViews | Can't type or navigate | `editContext: false`; test Linux, Windows, macOS |
| Bundle/first-open latency | Slower startup or noticeable delay | Lazy dynamic import; preload on workspace open or file hover; separate chunk; measure cold open |
| macOS WKWebView clipboard/IME quirks | Copy/paste or IME broken on macOS | Test early; document limitation; consider a Tauri-side clipboard fallback if needed |
| Theme mismatch | Editor looks foreign or unreadable | Full token/UI mapping table; visual check on all built-in themes; base chosen by luminance |
| Glass background lost | Visual regression | Opaque theme base + CSS transparency on `.monaco-editor` and margin |
| Plugin API break | Existing plugins stop loading | Document v2, bump plugin docs, fail gracefully with a clear error; plugin count is small in beta |
| Model leaks | Memory grows with many files | Dispose models on last tab close; track open references |
| TS intellisense limited to open models | Cannot resolve unopened project files | Document as known limit; Phase 7 LSP bridge |
| Semantic token colors ignored by standalone themes | Plugin semantic tokens lose theme colors | Keep plugin semantic tokens as decorations in this phase |
| App shortcuts swallowed by Monaco | Ctrl+Tab, palette, format stop working | App listens on `window` with capture; verify every shortcut; add Monaco actions where needed |
| Diff overlay vs new editor | Inconsistent UX | Keep overlay for parity; upgrade in Phase 7 |
| Remote bundle bloat | Slow remote page over Tailscale | Explicit non-goal; `<pre>` renderer |

## Testing and verification

Automated:

- `npm run build` (tsc, check-ui, main bundle, remote bundle).
- `npm test` (vitest; rewritten completion tests plus new pure mapping/theme tests).
- `cargo test` in `src-tauri` (should be unaffected, but run it).
- Bundle inspection: confirm a separate Monaco chunk and no Monaco in the remote bundle. `npm run build` output or `du -sh dist/assets src-tauri/remote-dist`.

Manual, in `npm run tauri dev`:

1. Open HTML, CSS, SCSS, JS, JSX, TS, TSX, JSON, Markdown, PHP, SVG files.
2. Type, undo, redo, multi-cursor (Alt-click, Ctrl+D), find/replace, go to line.
3. Trigger autocomplete in HTML (`<di`), PHP (`<?p`, `str_`), JS/TS (object members), CSS (`disp`), JSON (keys).
4. F12 definition in TS across two open files; Shift+F12 references; F2 rename; Ctrl+. quick fix; Ctrl+Shift+Space signature help.
5. Tab with doc `!` in HTML and PHP; Tab indentation elsewhere; Tab with an open suggestion.
6. Split a file into two panes, edit in one, confirm the other updates; undo in one, confirm both update.
7. Switch every built-in theme and a custom theme; confirm editor, gutter, suggest, hover, find, selection, cursor, and indent guides.
8. Enable a background image / glass theme; confirm transparency.
9. External change: edit the file on disk and confirm reload without a dirty flag and without losing undo where possible.
10. Format on save with Prettier; plugin formatting.
11. Close a file and reopen; confirm selection/scroll restore and no stale model.
12. Plugin panel: install a fixture plugin; confirm completion, hover, definition, rename, decoration, diagnostics.
13. Image viewer, terminal, preview, GitHub panel, agents tab still work.
14. Remote mode: open a file in the browser, confirm highlighting and no console errors.
15. Keyboard: Ctrl+Tab, Ctrl+Shift+P, Ctrl+Shift+A, Alt+Shift+F, Ctrl+Alt+P.

Performance checks:

- Cold app start without opening a file: Monaco chunk not requested.
- First editor open: acceptable delay on a mid-range machine; record the number.
- Ten files open: memory stable after closing them.

## Rollout and rollback

- Do the work on a feature branch from `dev-branch`. Do not mix it with other changes.
- Keep the migration in one branch until Phases 0-4 pass; plugin API and remote viewer can follow in the same branch or a second one.
- Rollback is `git revert` of the migration commits. No data migration and no Rust changes mean rollback is safe.
- Bump the app minor version when the plugin API change ships, and call it out in release notes.

## Assumptions and open decisions

Assumptions:

- A breaking plugin API change is acceptable in 0.1.x beta. Only the language/grammar and `api.codemirror` surfaces break; `api.editor` keeps its signatures.
- Monaco's built-in language services plus plugin providers are enough for this release; a full LSP client is a later phase.
- The remote SPA should stay lightweight, so it does not get Monaco.
- Existing settings are enough; no new editor settings in the first release.
- Linux is the primary target, with Windows and macOS verified but allowed to have documented WebView quirks.

Decisions to confirm before implementation:

1. Is the plugin API break acceptable now, or should a CM compatibility shim be maintained temporarily? A shim is expensive and should be avoided.
2. Should the first release include the Monaco diff editor, or keep the DOM overlay? Keeping the overlay shortens the migration.
3. Is a full LSP bridge wanted soon after the migration, or only if TS/PHP intelligence proves insufficient?
