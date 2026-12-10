---
status: done
updated: 2026-12-04
---

> Archived 2026-12-04 after checking the code. The code is the source of truth; this plan is history.

# Plugin API on Monaco

## Goal

Move the Arc plugin API from CodeMirror to Monaco, remove CodeMirror from the repository, and keep the plugin surface useful: languages, providers, editor edits, decorations, diagnostics, and keybindings.

The app editor already uses Monaco. This plan finishes the migration by replacing the CodeMirror plugin internals in `src/lib/pluginRuntime.ts` with a Monaco bridge, then deleting CodeMirror dependencies and documentation.

## Scope

In scope:

- Replace `api.codemirror` with a lazy Monaco accessor.
- Replace CodeMirror language registration (`load` returning an extension) with data-driven Monarch tokenizers and language configuration.
- Bridge every registered plugin provider to the matching Monaco provider API.
- Implement `api.editor.setDecorations`.
- Turn diagnostics collections into Monaco model markers.
- Apply plugin language ids and overrides to Monaco models.
- Bind plugin language commands to Monaco keybindings.
- Remove all CodeMirror and Lezer packages, imports, styles, names, and docs.
- Rename the remote viewer `cm-tok-*` classes to `remote-tok-*`.

Out of scope:

- A CodeMirror compatibility shim.
- Writing language servers or changing `api.languages.startServer`.
- Monaco worker strategy changes.
- New editor UI or theme work.

## Current findings

- `src/lib/pluginRuntime.ts` is the only source file importing `@codemirror/*`, `@lezer/*`, or `@replit/codemirror-css-color-picker`.
- `package.json` still lists all CodeMirror packages and the CSS color picker.
- `api.editor` is already Monaco-backed for text, selection, edits, reveal, save, focus, and open. `setDecorations` is a no-op with a TODO.
- Plugin languages and providers are still CodeMirror types and run through an extension pipeline that the Monaco editor never consumes.
- `src/App.tsx` already resolves plugin language ids for context, but models use only `languageIdForPath`.
- `PLUGIN_API.md`, `ARC_AGENT_KIT.md`, `AGENTS.md`, and likely `README.md`/`DESIGN_SYSTEM.md` still describe CodeMirror.
- `src/remote/files/FileBrowser.tsx` keeps `cm-tok-*` class names even though it no longer uses CodeMirror.

## Decisions

1. **No synchronous raw namespace.** `api.codemirror` is removed. `api.monaco.load()` returns `Promise<typeof import("monaco-editor")>` through the existing lazy `getMonaco()`. Monaco stays lazy and plugins opt in.
2. **Data-driven languages.** `api.languages.register` accepts plain Monaco-compatible data, not a CodeMirror extension. This is a deliberate breaking change.
3. **Keep Arc language ids stable.** A contribution id is `${pluginId}:${id}`. That string is both the Arc language id and the Monaco model language id. Selectors also match the suffix (`id`), aliases, extensions, and filenames.
4. **Neutral provider items.** Provider return values stay plain objects with offset ranges. A converter maps them to Monaco types. Plugins do not have to bundle Monaco to return completions.
5. **Diagnostics markers are in scope.** Existing collections only emit events; without markers the API remains visibly incomplete.
6. **No CodeMirror fallback.** Old plugins with `load: () => Extension` fail with a clear error that points to the new `monarch` field.

## Target plugin API

### Monaco access

```js
const monaco = await api.monaco.load();
```

`api.codemirror` is deleted.

### Language registration

```js
api.languages.register({
  id: "csharp",
  name: "C#",
  aliases: ["cs"],
  extensions: ["cs"],
  filenames: ["*.csproj"],
  monarch: {
    keywords: ["class", "public", "void"],
    tokenizer: {
      root: [
        [/[a-zA-Z_]\w*/, { cases: { "@keywords": "keyword", "@default": "identifier" } }],
        [/\d+/, "number"],
        [/"([^"\\]|\\.)*$/, "string.invalid"],
        [/"/, { token: "string.quote", bracket: "@open", next: "@string" }],
      ],
      string: [
        [/[^\\"]+/, "string"],
        [/\\./, "string.escape"],
        [/"/, { token: "string.quote", bracket: "@close", next: "@pop" }],
      ],
    },
    configuration: {
      comments: { lineComment: "//", blockComment: ["/*", "*/"] },
      brackets: [["{", "}"], ["[", "]"], ["(", ")"]],
      autoClosingPairs: [
        { open: "{", close: "}" },
        { open: "[", close: "]" },
        { open: "(", close: ")" },
        { open: '"', close: '"' },
      ],
    },
  },
});
```

Required: `id`, `name`. At least one of `monarch`, `configuration`. `load` is rejected.

Internally:

- `monaco.languages.register({ id, extensions, filenames, aliases })`
- `monaco.languages.setMonarchTokensProvider(id, monarch)` when present
- `monaco.languages.setLanguageConfiguration(id, configuration)` when present

Monaco cannot unregister a language. Deactivation removes contribution state, provider registrations, and future dispatch. The language id remains registered but inert.

### Completion items

```ts
type PluginCompletionItem = {
  label: string;
  kind?: PluginCompletionKind;
  detail?: string;
  documentation?: string;
  insertText?: string;
  snippet?: boolean;
  sortText?: string;
  filterText?: string;
  range?: PluginRange;
  commitCharacters?: string[];
};
```

`PluginCompletionKind` follows Monaco names: `text`, `method`, `function`, `constructor`, `field`, `variable`, `class`, `interface`, `module`, `property`, `unit`, `value`, `enum`, `keyword`, `snippet`, `color`, `file`, `reference`, `folder`, `enumMember`, `constant`, `struct`, `event`, `operator`, `typeParameter`.

`provideCompletionItems` keeps the current context shape: `{ path, language, text, offset, line, from, to }`.

`resolveCompletionItem` is optional.

### Location and edit results

Keep the existing offset-based shapes:

```ts
type PluginLocation = {
  path: string;
  from?: number;
  to?: number;
  line?: number;
  column?: number;
  name?: string;
  label?: string;
  range?: { from?: number; to?: number };
};
```

Converters normalize `line`/`column` to zero-based and offsets to Monaco positions. `PluginWorkspaceEdit` keeps `changes` and `documentChanges` with offset ranges; converters produce Monaco `WorkspaceEdit` with model URIs.

### Folding providers

Preferred batch shape:

```ts
api.languages.registerFoldingProvider({ language: "csharp" }, {
  provideFoldingRanges: async ({ text }) => [
    { from: 0, to: 40, kind: "region" },
  ],
});
```

Legacy per-line `provideFoldingRange({ line })` is still accepted. The bridge calls it for each line, deduplicates, and caps the result count.

### Semantic tokens

Add an optional legend argument:

```ts
api.languages.registerSemanticTokensProvider(
  { language: "csharp" },
  { provideRanges: async () => [{ from: 0, to: 6, type: "keyword" }] },
  { legend: { tokenTypes: ["keyword", "type", "function"], tokenModifiers: [] } },
);
```

Default legend:

```ts
{
  tokenTypes: ["keyword", "string", "number", "comment", "function", "type", "property", "variable", "operator"],
  tokenModifiers: []
}
```

The bridge sorts tokens by start offset, encodes Monaco deltas, and drops unknown token types with a plugin notification.

### Diagnostics

```ts
type PluginDiagnostic = {
  severity?: "error" | "warning" | "info" | "hint";
  message: string;
  from: number;
  to: number;
  code?: string;
  source?: string;
};
```

`collection.set(uri, items)` sets Monaco markers on the matching model with owner `${pluginId}:${collectionName}`. `delete` clears one model. `clear` clears all owned models. `dispose` clears markers and unsubscribes.

Models opened later receive the collection state when the runtime emits `document:opened`.

### Decorations

`registerDecorationType({ className, style, gutter })` returns an id. The bridge:

- injects one CSS rule for `style` under a generated class,
- maps `className` to `inlineClassName`,
- maps `gutter` to `linesDecorationsClassName`,
- tracks Monaco decoration ids per `${path}\0${type}`,
- replaces them with `model.deltaDecorations(oldIds, newDecorations)`.

`setDecorations(type, ranges, path)` resolves the model from the path, converts offset ranges to Monaco ranges, and clears when `ranges` is empty.

## Architecture

Add `src/lib/monacoPlugins.ts`.

It contains:

- selector resolution,
- language registration,
- provider registration and disposal,
- value converters,
- semantic token encoding,
- decoration CSS and ids,
- diagnostic marker mapping.

It exports pure helpers for tests:

```ts
resolveSelectorTargets(selector, languages, monacoLanguages): string[]
toMonacoCompletionItem(item, model, defaultRange): Monaco.languages.CompletionItem
toMonacoHover(result, model): Monaco.languages.Hover | null
toMonacoLocations(result, workspace, monaco): Monaco.languages.Location[]
toMonacoWorkspaceEdit(edit, workspace, monaco): Monaco.languages.WorkspaceEdit
toMonacoDocumentSymbols(result, model): Monaco.languages.DocumentSymbol[]
toMonacoFoldingRanges(ranges, model): Monaco.languages.FoldingRange[]
encodeSemanticTokens(tokens, model, legend): Monaco.languages.SemanticTokens
diagnosticToMarker(item, model): Monaco.editor.IMarkerData
```

`pluginRuntime.ts` keeps the API surface and handles plugin lifecycle. It calls the bridge; the bridge does not import React.

Provider synchronization:

- Add `providerVersion` state and increment it on every register/dispose.
- Snapshot `pluginLanguageProviders` with `listLanguageProviders()`.
- Run one effect while Monaco is loaded:

```ts
useEffect(() => {
  let disposed = false;
  const disposable = { dispose: () => { disposed = true; } };
  void getMonaco().then((monaco) => {
    if (disposed) return;
    providerDisposables.current?.dispose();
    providerDisposables.current = registerMonacoPluginProviders({
      monaco,
      languages,
      providers: listLanguageProviders(),
      workspace,
      getModelByPath: getModel,
      runCommand: pluginCommandRunner,
    });
  });
  return () => { disposed = true; disposable.dispose(); };
}, [languages, providerVersion, workspace]);
```

The bridge registers Monaco providers per resolved language. Each wrapper checks the selector again against the actual plugin path so object selectors with `pattern`/`scheme` do not apply to files outside the selector.

`*` expands to all plugin language ids plus every language reported by `monaco.languages.getLanguages()` at registration time.

## File changes

| File | Change |
| --- | --- |
| `src/lib/monacoPlugins.ts` | New bridge and pure converters. |
| `src/lib/monacoPlugins.test.ts` | New unit tests for converters and selector resolution. |
| `src/lib/pluginRuntime.ts` | Remove all CodeMirror imports and extension code; call the bridge; implement decorations and diagnostics; add `api.monaco`; remove `api.codemirror`, `registerGrammar`, `grammarVersion`, `getGrammar`, `editorExtensions`. |
| `src/lib/monaco.ts` | Export `pathForModel(model)` and allow an optional language id in `getOrCreateModel`. |
| `src/App.tsx` | Pass resolved editor language and plugin language commands to `EditorPane`; bind Monaco commands; use plugin overrides in model language. |
| `package.json`, `package-lock.json` | Remove CodeMirror/Lezer/CSS color picker packages and add none. |
| `src/remote/files/FileBrowser.tsx`, `src/remote/RemoteApp.css` | Rename `cm-tok-*` to `remote-tok-*`. |
| `PLUGIN_API.md` | Replace CodeMirror language section, `api.codemirror`, `registerGrammar`, provider tables, decorations, diagnostics. |
| `ARC_AGENT_KIT.md`, `AGENTS.md`, `README.md`, `DESIGN_SYSTEM.md` | Remove CodeMirror claims and examples. |

## Implementation phases

### Phase 0: Confirm baseline

- Run `rg -n "@codemirror|@lezer|codemirror|CodeMirror|\\.cm-"` and record expected matches.
- Confirm only `src/lib/pluginRuntime.ts` has code imports.
- Confirm `npm test` and `npm run build` pass before changes.

### Phase 1: Types and language registration

- Add plugin-facing types: `PluginMonarchLanguage`, `PluginLanguageConfiguration`, `PluginCompletionItem`, `PluginDocumentSymbol`, `PluginFoldingRange`, `PluginCodeLens`, `PluginInlayHint`, `PluginSemanticToken`, `PluginDiagnostic`.
- Change `PluginLanguageDefinition`: remove `load`; add `monarch`, `configuration`, `aliases`.
- Reject `load` at registration with `"api.languages.register no longer accepts load(); provide monarch and configuration instead."`
- Add `api.monaco.load`.
- Build language registration in `monacoPlugins.ts`; call it when contributions change and after Monaco loads.
- Change `getOrCreateModel` to accept an optional language id; add `pathForModel`.

### Phase 2: Core providers

- Completion, hover, definition, reference.
- Register per resolved language; dispose on resync.
- Convert completion kinds, snippets, ranges, detail/documentation.
- Convert hover text to MarkdownString contents.
- Convert locations using `modelUri(monaco, workspace, path)`.

### Phase 3: Editing providers

- Rename, document symbols, workspace symbols, code actions, signature help.
- Convert rename results to Monaco `WorkspaceEdit`.
- Register a Monaco command bridge for plugin code action commands:
  `arc.plugin.<pluginId>.<commandId>`.
- Convert document symbols with `range` and `selectionRange`.
- Convert signature help to `SignatureHelp`.

### Phase 4: Editor features

- Formatting: register `DocumentFormattingEditProvider` returning a full-document edit.
- Folding: prefer `provideFoldingRanges`; fall back to per-line `provideFoldingRange`.
- Selection ranges: register `SelectionRangeProvider`; remove `pluginExpandSelection`.
- Code lens: convert items to `CodeLens`; resolve commands through the command bridge.
- Inlay hints: convert items to `InlayHint` at the provided offset.
- Semantic tokens: register only when a provider exists; encode with legend.

### Phase 5: Decorations, diagnostics, language, keys

- Implement decoration types and `setDecorations` in `pluginRuntime.ts`.
- Implement marker-backed diagnostics collections.
- Pass the resolved language id from `App.tsx` to `EditorPane`; apply it in mount and language-change effects.
- Pass `pluginRuntime.languageCommands` to `EditorPane`.
- Add Monaco commands:
  - F12: go to definition
  - Shift+F12: find references
  - F2: rename symbol
  - Ctrl/Cmd+.: code actions
  - Shift+Alt+Right: `editor.action.smartSelect.expand`
  - Ctrl+Shift+Space: signature help
- Remove all CM keymap and extension code.
- Remove `grammarVersion`, `getGrammar`, `editorExtensions` from the runtime return and App usage.

### Phase 6: Delete CodeMirror

- Delete unused CM functions, state effects, widgets, decorations, extensions, and imports in `pluginRuntime.ts`.
- Remove CM packages from `package.json` and run `npm install`.
- Rename remote token classes.
- Run `rg` for `@codemirror`, `@lezer`, `codemirror`, `CodeMirror`, `.cm-`; the only remaining matches should be historical plans, the changelog if present, and lockfile history after install.
- Update docs and AGENTS stack description.

### Phase 7: Verify

- `npm test`
- `npm run build`
- Manual `npm run tauri dev`:
  - register a scratch plugin with a Monarch language, completion, hover, definition, decoration, and diagnostic,
  - open a file with the plugin extension,
  - confirm syntax colors, completion popup, hover, F12, decoration, Problems markers,
  - deactivate the plugin and confirm providers disappear.

## Test plan

Pure unit tests in `src/lib/monacoPlugins.test.ts`:

- selector resolution: full id, suffix id, alias, extension, `*`, object selector, no match,
- completion kind and snippet mapping,
- hover string/object conversion,
- location and workspace edit conversion with workspace URIs,
- document symbol and folding conversion,
- semantic token ordering and encoding,
- diagnostic severity and offsets,
- decoration class generation and per-type id tracking.

Existing tests must keep passing. Add a small plugin fixture only if manual verification needs one; remove it before commit.

## Risks and mitigations

- **Provider count.** `*` providers register for every language. Cache registrations by language id and resync key; avoid duplicate registration on every React render.
- **Global language registrations.** Monaco cannot unregister a language. Keep the id stable and clear contributions; document the limitation.
- **Async providers.** Monaco accepts promises. Catch all provider errors inside the wrapper and notify the plugin; never reject the Monaco call.
- **Model lifecycle.** Diagnostics and decorations must clear when a model is disposed. Use `pathForModel` and `model.onWillDispose`.
- **CSS injection.** Plugin `style` strings can change editor appearance. Plugins already execute arbitrary code; still namespace generated classes and remove them on dispose.
- **Large result sets.** Cap folding fallback and semantic token count; log a plugin notification when capped.
- **Breaking change.** Old `load`-based languages fail with a clear message. Document the migration in `PLUGIN_API.md`.

## Assumptions

- Plugins can be broken by major API changes; no compatibility shim is required.
- `api.monaco.load()` is acceptable as the raw access path.
- Diagnostics markers should be part of this migration.
- Monaco's built-in HTML/CSS/TS providers remain unchanged.

## Acceptance criteria

- No CodeMirror or Lezer dependency remains in `package.json`.
- No source import of `@codemirror/*`, `@lezer/*`, or `@replit/codemirror-css-color-picker`.
- No `.cm-` selectors or `cm-tok-` class names remain outside historical plans.
- A plugin language with `monarch` highlights in Arc.
- Completion, hover, definition, reference, rename, symbols, code actions, signature help, folding, selection range, formatting, code lens, inlay hints, and semantic tokens are registered in Monaco when their providers exist.
- `api.editor.setDecorations` applies inline and gutter decorations.
- Diagnostics collections create visible Monaco markers.
- Plugin language commands work from Monaco keybindings and the command palette.
- `npm test` and `npm run build` pass.
