---
status: done
updated: 2026-12-04
---

> Archived 2026-12-04 after checking the code. The code is the source of truth; this plan is history.

# Next features: tag completion, preview flicker, OS drop import, CSS color picker

Status: planned, not implemented.
Base branch: `dev-branch`.
Scope: four independent changes. Each can ship alone.

## 1. Immediate autocomplete and Enter-to-accept in HTML

### Problem

`src/App.tsx:1255` enables `autocompletion()` with defaults. CodeMirror's HTML source (`htmlCompletionFor` in `@codemirror/lang-html`) returns `null` when the cursor sits in a `Text` node unless completion was opened explicitly. It only offers tags after `<`. Typing `div` in body text shows nothing, so the user types `<` first.

The editor keymap at `src/App.tsx:1234-1244` also omits `completionKeymap`. Enter therefore never accepts a suggestion, even when the popup is open.

### Target behavior

- In `.html`, `.htm`, `.svg`, typing a tag-name prefix (`di`) opens suggestions without a trigger character, once at least one letter is typed.
- Enter accepts the highlighted suggestion.
- Accepting `div` inserts `<div></div>` and puts the cursor between the tags. Void tags insert `<br>` only.
- Built-in HTML completions for attributes, close tags, and `<` keep working.
- Turning off the existing `autocomplete` setting turns the new popup off.

### Implementation

New file `src/lib/editorCompletion.ts`:

- Export `htmlTagCompletion(context: CompletionContext): CompletionResult | null`.
- Read `syntaxTree(context.state).resolveInner(context.pos, -1)`. Offer only when the node name is `Text`, `Document`, or `Element`, so attribute and tag-name contexts stay with the built-in source.
- Match the typed word with `/[a-zA-Z][\w-]*/` via `context.matchBefore`.
- Keep a tag list constant and a void-element set (`area base br col embed hr img input link meta source track wbr`).
- Non-void option: `snippetCompletion('<tag>${}</tag>', { label: tag, type: 'keyword' })`. Void option: plain completion with `apply: '<tag>'`.
- Return `{ from: word.from, options, validFor: /^[\w-]*$/ }`. Filter by `tag.startsWith(prefix.toLowerCase())`.

`src/App.tsx`:

- `loadCodeLanguage`: for `html`, `htm`, `svg`, return `[html(), htmlLanguage.data.of({ autocomplete: htmlTagCompletion })]`. Import `htmlLanguage` from `@codemirror/lang-html`.
- Settings compartment: replace `autocompletion()` with `autocompletion({ activateOnTyping: true, activateOnTypingDelay: 50 })`.
- Keymap: put `...completionKeymap` and `...snippetKeymap` before `defaultKeymap`. Accept and cancel run only while the popup or snippet is active; otherwise the existing Enter and Tab bindings run. Keymap handlers run in array order, so this order is required.
- Import `completionKeymap`, `snippetKeymap` from `@codemirror/autocomplete`.

Test: `src/lib/editorCompletion.test.ts` with vitest. Use `EditorState.create({ doc: 'di', extensions: [html()] })` and assert `htmlTagCompletion` returns `div` for a cursor at the end, returns `null` inside a start tag, and gives no result for an unknown prefix.

### Assumptions

- Snippet with closing tag is wanted. The request says "like in vscode", and VS Code inserts the closing tag for HTML tags.
- No Emmet syntax (`.class`, `#id`, multiplication) in this phase.
- Auto-close on typed `>` (`autoCloseTags`) is not included.

### Risks

- Tag suggestions can appear while typing prose inside HTML text. The prefix filter limits this. The existing setting is the escape hatch.
- A custom tag list can age. Use the HTML Living Standard element list and keep it in one constant.

## 2. Web preview white lines while scrolling

### Problem

`WebPreview` renders a cross-origin iframe (`src/components/WebPreview.tsx:265`). The Tauri window is transparent (`src-tauri/tauri.conf.json:21`). This machine runs WebKitGTK 2.54.1, Wayland, NVIDIA. WebKitGTK 2.54 composites only damaged regions, and a transparent window shows whatever was not repainted. That produces transparent or white bands and flicker during scroll. This matches the documented WebKitGTK 2.54 fault in the FlatPark rendering notes and the fix in Rayburst (`src-tauri/src/webkit.rs`, issues #650 and #705).

### Diagnosis before code

Run the app three times with `npm run tauri dev` and scroll a long page. Then test:

```sh
WEBKIT_DISABLE_COMPOSITING_MODE=1 npm run tauri dev
```

If the bands disappear with compositing off, damage tracking is the cause. A clean run once is not proof. Repeat each configuration three times.

### Fix

Disable WebKit's `UseDamagingInformationForCompositing` feature on the main webview. Do not disable compositing: the app uses glass and blur effects.

`src-tauri/src/lib.rs`, inside the existing Linux `setup` block at line 4207:

- Add a `features` module that looks up the WebKit feature API with `libc::dlsym` at runtime: `webkit_settings_get_all_features`, `webkit_feature_list_get_length`, `webkit_feature_list_get`, `webkit_feature_list_unref`, `webkit_feature_get_identifier`, `webkit_settings_set_feature_enabled`. Runtime lookup keeps older WebKitGTK versions working.
- In the existing `window.with_webview` callback, call `let settings = WebViewExt::settings(&webview);` and disable `UseDamagingInformationForCompositing` when the feature exists. Copy the pattern from Rayburst's `webkit.rs`. `libc` is already a Unix dependency in `Cargo.toml`.
- Log a warning and continue when the feature is absent.

Fallback only if the toggle does not fix it:

1. Promote the preview layer with `transform: translateZ(0)` and set an opaque background on `.web-preview-frame` in `src/components/WebPreview.css`.
2. Make the main window opaque on Linux. This removes glass transparency, so it is a product decision, not the default.

### Verification

- Scroll a long local page and a remote page in the preview. No bands over three launches.
- Confirm glass, blur, and window transparency still render.
- Check that normal app scrolling (file tree, editor, settings) is unaffected.
- `(cd src-tauri && cargo test && cargo clippy)`.

### Risks

- Full-frame repaint costs more GPU time. The app is not fill-rate bound at normal window sizes.
- Other Linux desktop bugs can produce similar bands. The env-var test separates them.

## 3. Drop files and folders from the OS into the file explorer

### Current state

Internal tree drags already work through HTML5 events: `startTreeDrag`, `handleTreeDragOver`, `handleTreeDrop` at `src/App.tsx:4696-4776`, plus `copyTreeEntry` at line 3213 and the conflict-rename logic in `copyEntryToDirectory` at line 3233.

Tauri intercepts OS drops by default (`dragDropEnabled` is not set, so it is `true`). HTML5 `drop` therefore never fires for files from the system file manager. `AgentComposer.tsx:448` already reads OS drops through `getCurrentWebview().onDragDropEvent`, which is the correct path.

The JS filesystem scope is limited to `$HOME`, `$DOCUMENT`, `$DOWNLOAD`, and `$APPDATA` (`src-tauri/capabilities/default.json`). Sources on other mounts fail through `plugin-fs`. Copy in Rust instead of widening the JS scope.

### Target behavior

- Drag one or more files or folders from the system file manager onto the Arc file tree.
- Hovering a folder row highlights it. Hovering a file row targets its parent folder. Empty tree space targets the workspace root.
- Hovering a collapsed folder row for about 700 ms expands it, so nested folders can receive the drop.
- Drop copies the items into the target directory. Existing names get `name copy`, `name copy 2`.
- The tree refreshes. The target folder stays expanded. The first imported item is selected.
- Failure for one item does not abort the others. Show which items failed.
- Copy semantics only. Move is not supported in this phase.

### Backend

Add one command in `src-tauri/src/lib.rs`, registered in `generate_handler!`:

```rust
#[tauri::command]
async fn workspace_import_paths(
    workspace: String,
    destination: String,
    sources: Vec<String>,
) -> Result<Vec<ImportResult>, String>
```

Rules:

- Canonicalize `workspace` and `workspace/destination`. Reject a destination outside the workspace or one that is not a directory.
- Work in `tauri::async_runtime::spawn_blocking`.
- For each source, take `Path::file_name()`. Reject empty, `.` and `..` names.
- Reject a directory source that contains the destination (copy into itself).
- Copy with `std::fs`: `create_dir_all` for directories, recursive walk, `fs::copy` for files. Resolve conflicts with the same `copy`/`copy N` suffix scheme.
- Skip symlinks and report them in the result instead of following them. This prevents loops.
- Return `{ name, path, error }` per source. `path` is relative to the workspace.

This avoids capability changes. Hidden-file rules do not gate a user's explicit drop.

### Frontend

`src/App.tsx`:

- Add `data-tree-path` and `data-tree-kind` to the tree row button at line ~4988, and `data-file-tree` to the `.tree-scroll` container.
- Add one effect, active only when `isTauri()` and a workspace is open, that subscribes to `getCurrentWebview().onDragDropEvent`.
- Convert payload coordinates with `window.devicePixelRatio` as `AgentComposer` does. Hit-test with `document.elementFromPoint(x, y)?.closest('[data-tree-path]')`. Use the row's kind to pick the folder or its parent. If the point is inside `[data-file-tree]` with no row, use the workspace root.
- `enter` and `over`: set the existing `dropTargetPath` state for the highlight, and start a 700 ms timer that adds the folder to `expanded`.
- `leave`: clear the target and timer.
- `drop`: resolve the same target, then call `workspace_import_paths`. Show `Importing N items...`, then refresh the tree, expand the target, select the first imported path, and report failures in the existing message banner.
- Clean up the listener and timer on unmount.

Reuse `.drop-target-row`; it already exists for internal drags.

### Test

- Drop one file on the root, on a folder, and on a file row.
- Drop a folder with nested folders on a collapsed folder; confirm expansion and a correct copy.
- Drop two items with names that already exist; confirm `copy` suffixes.
- Drop a source outside `$HOME` (for example `/tmp`); confirm it still copies.
- Drop a symlinked directory; confirm it is skipped and reported.
- Confirm internal tree drag still moves entries.
- Rust unit tests for the conflict-name helper and the destination containment check.

### Risks

- Physical-to-CSS coordinate mapping under `webview.setZoom` needs manual checking. If it drifts, hit-test with `elementFromPoint` and, as a fallback, compute the scale from `window.innerWidth` against the webview size.
- Large folders block for the copy duration. Run in `spawn_blocking` and keep the message visible. Progress reporting is out of scope.
- Dropping onto an editor pane to open a file is not included.

## 4. CSS color swatch and picker

### Target behavior

- A small color square appears next to a CSS color literal (`#rgb`, `#rrggbb`, `rgb()`, `rgba()`, `hsl()`, `hsla()`, named colors) in `.css` and `.scss` files.
- Clicking the square opens a picker. Choosing a color rewrites the literal.
- The swatch follows the active theme.

### Implementation

Use `@replit/codemirror-css-color-picker` 6.3.0. It provides a `colorPicker` extension and a `wrapperClassName` export, and peer-depends on `@codemirror/view`, `state`, and `language`, all present.

- `npm install @replit/codemirror-css-color-picker`
- `src/App.tsx`: import `{ colorPicker, wrapperClassName }`. In the settings compartment, add `...(isCss ? [colorPicker] : [])`. `isCss` already exists at line 1236.
- Add a theme rule for `.${wrapperClassName}` inside the existing `EditorView.theme` block: current color background, 4 px left margin, vertical alignment middle, and no outline on focus. Match theme variables, not hardcoded colors. Follow `DESIGN_SYSTEM.md`: no local palette.
- Keep the decoration out of the word-wrap and gutter paths; it is a decoration, so no change is needed there.

### Verification

- Open a CSS file, type `color: #ff0000`, click the swatch, pick a color, confirm the literal changes and undo restores it.
- Repeat with `rgb(255, 0, 0)` and `hsl(0, 100%, 50%)`.
- Confirm no swatch in `.js`, `.html`, or Markdown.
- Confirm picker colors match the active app theme.
- `npm run build`.

### Risks

- `input[type=color]` has no alpha. `rgba()` literals keep their alpha value, and the picker edits only the RGB channels. Document this in the PR.
- The package is not maintained by the CodeMirror team. It is small and replaces roughly 120 lines of custom decoration code, so the dependency is the smaller change.

## Order and verification

1. HTML completion and keymap. `npm run build && npm test`.
2. CSS color picker. `npm run build`, then manual check.
3. Web preview fix. Rust test and three-launch manual check.
4. OS drop import. Rust tests, `npm run build`, then the drop matrix.

Run `npm run check:ui` after any CSS or theme touch. Run `graphify update .` after code changes. Bump the version in all three files only when releasing.

## Out of scope

- Emmet expansion (`.class`, `#id`, `*n`).
- Auto-close tags on typed `>`.
- Drag and drop in the remote file browser.
- Dropping OS files onto the editor to open them.
- Move-on-drop and drag from Arc to the system file manager.
- Native child webview for the preview.
