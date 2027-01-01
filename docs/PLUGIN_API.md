# Arc Plugin API

This guide describes the JavaScript API available to installed Arc plugins. Keep this file beside your coding agent while building a plugin.

## Quick start

Create a folder containing `plugin.json` and `main.js`:

```json
{
  "id": "hello-world",
  "name": "Hello World",
  "version": "1.0.0",
  "description": "A sample Arc plugin",
  "main": "main.js",
  "icon": "icon.svg",
  "tags": ["utility", "example"]
}
```

`icon` is an optional SVG, PNG, or WebP file beside `main.js`. Alternatively set `iconGlyph` to a Nerd Font character and `iconColor` to a hex color. `tags` is an optional string array used by marketplace and plugin filters.

```js
export function activate(api) {
  api.ui.registerAction({
    id: "hello",
    label: "Hello",
    icon: "puzzle",
    onClick: () => api.ui.notify(`Hello from ${api.plugin.name}!`),
  });

  return () => {
    // Release timers, subscriptions, styles, and other resources here.
  };
}
```

Install the folder from **Plugins → Install from folder**. `activate(api)` runs when plugin enables. Return cleanup function to release plugin resources on disable or uninstall.

### Multiple files and imports

A plugin folder can contain extra JavaScript modules and CSS files beside `main.js`. Import them with relative paths; Arc loads them from the installed plugin folder:

```js
// main.js
import "./styles.css";
import { formatTitle } from "./lib/format.js";
```

- Relative `./` and `../` imports of `.js`, `.mjs`, and `.css` files work, including nested folders.
- Imported CSS applies while the plugin is active and is removed when it disables. Its default export is also the CSS text.
- Bare package imports (for example `import x from "lodash"`) are not supported. Keep files inside the plugin folder; circular imports fail activation.
- Use `api.assets` for images, HTML templates, or files you read at runtime.

## Plugin API overview

| API | Purpose |
| --- | --- |
| `api.plugin` | Current plugin ID, name, and version |
| `api.app` | Read app state, open workspaces and built-in panels, set window title |
| `api.files` | List, read, write, create, delete, rename, copy, open, and refresh workspace files, and register file icons |
| `api.editor` | Read and edit active or open documents, selections, save, format, and focus |
| `api.terminal` | Open, list, send input, resize, and close terminal sessions |
| `api.settings`, `api.themes` | Read and change app settings and themes |
| `api.dialogs`, `api.clipboard` | Open/save dialogs and read/write text or HTML clipboard data |
| `api.window` | Minimize, maximize, resize, fullscreen, center, keep on top, or close app window |
| `api.ui` | Notifications, prompts, toolbar actions, context menus, status items, commands, panels, CSS |
| `api.commands` | Execute commands registered by plugins |
| `api.events` | Subscribe to app events or publish plugin-scoped events |
| `api.storage` | Persistent key/value storage scoped to this plugin |
| `api.localServer` | Start and stop plugin-owned local HTTP server |
| `api.monaco` | Lazy access to the bundled Monaco namespace |
| `api.languages`, `api.diagnostics` | Register languages, providers, and diagnostic collections |
| `api.paths`, `api.workspaceFolders`, `api.workspaceTrust` | Path helpers and workspace metadata |
| `api.process`, `api.pty`, `api.ipc`, `api.net` | Owned processes, terminals, sockets, HTTP servers, fetch, WebSockets, downloads |
| `api.icons`, `api.assets` | Register SVG icons and read bundled plugin assets |
| `api.configuration`, `api.secrets` | Declarative settings and plugin-scoped secrets |
| `api.keybindings`, `api.plugins`, `api.services` | Shortcuts, installed-plugin metadata, and cross-plugin services |
| `api.git`, `api.tasks`, `api.tests`, `api.debug`, `api.auth`, `api.links` | Git, tasks, test controllers, debugging, authentication, and URI links |
| `api.mcp` | MCP stdio/HTTP client, tools, resources, prompts, and exposure |
| `api.agents` | Create, message, and follow Agents chats the plugin owns |
| `api.speech` | Local speech to text with the user's speech settings |
| `api.lifecycle`, `api.timers`, `api.disposables` | Automatic plugin cleanup lifecycle |
| `api.invoke` | Invoke a Tauri command directly |
| `api.openUrl`, `api.openPreview`, `api.openTerminal`, `api.notify` | Convenience aliases for common UI actions |

Workspace file paths use paths relative to current workspace, such as `src/main.js`. `api.workspace` is current workspace path, or an empty string when no workspace is open.

## App control

```js
const state = api.app.getState();
console.log(state.workspace, state.activeFile, state.openFiles, state.terminals);

await api.app.openWorkspace();                 // folder picker
await api.app.openWorkspace("/home/me/project"); // opens the folder directly
api.app.openSettings();
api.app.openGithub();
api.app.openPlugins();
api.app.openPanel("my-panel");
api.app.setTitle("Arc — My Plugin");

const views = api.app.views();          // { explorer: true, search: false, agents: true, ... }
api.app.setView("explorer", false);     // hide the file tree
api.app.setView("agents");              // toggle the Agents screen

const guide = await api.app.creationGuide("theme"); // "theme" | "app-theme" | "plugin"
```

`creationGuide(kind)` returns the format rules from Arc's agent kit for a color theme, app theme, or plugin, the same contract the Build tab uses.

`setView(view, open?)` opens or closes a built-in view; leaving `open` out toggles it. Views: `explorer` (file tree), `search`, `settings`, `themeMaker`, `preview`, `agents`, `github`, `issues`, `plugins`, `builder`, and `remote`. Closing `preview` closes every preview tab.

`getState()` returns workspace path, active file, open files and dirty flags, terminal sessions, settings, and active theme.

`api.openPreview(url)` opens the built-in browser tab for a URL, for example the result of `api.localServer.start(...)`.

## Workspace files

```js
const entries = await api.files.list("src"); // Immediate children only.
const text = await api.files.read("src/main.js");
await api.files.write("src/main.js", `${text}\n// Updated by plugin\n`);
await api.files.create("notes/plugin-notes.md", "Created by plugin.\n");
await api.files.createDirectory("generated/reports");
await api.files.copy("src/main.js", "backup/main.js");
await api.files.rename("src/main.js", "src/app.js"); // Same directory only.
await api.files.delete("backup/main.js");
await api.files.open("src/app.js");
await api.files.refresh();
```

`files.list(path)` returns `{ path, name, kind }` objects for one directory. `files.create` creates missing parent folders. `files.write` updates an open editor and saves it when that file is open. `files.delete` updates editor and file-explorer state.

`api.files.registerIcon` adds or overrides file-explorer and editor-tab icons. Match exact filenames or extensions, and pass either an SVG or an icon name registered with `api.icons.register`. The registration returns a disposable and cleans up when the plugin disables.

```js
api.files.registerIcon({
  extensions: ["nife"],
  filenames: ["Nifefile"],
  svg: "<svg viewBox='0 0 16 16'><path d='M3 2h10v12H3z'/></svg>",
});

api.icons.register("nife", "<svg viewBox='0 0 16 16'><path d='M3 2h10v12H3z'/></svg>");
api.files.registerIcon({ extensions: ["nife"], icon: "nife" });
```

## Editor control

```js
const editor = api.editor.getActive();
if (editor) {
  console.log(editor.path, editor.text, editor.dirty, editor.selection);
  api.editor.setSelection(0, 0, editor.path);
  api.editor.insertText("// Inserted by plugin\n", editor.path);
  await api.editor.save(editor.path);
}

await api.editor.open("src/main.js");
api.editor.setText("console.log('Hello');\n");
api.editor.focus();
await api.editor.format();
const saved = await api.editor.saveAll();    // number of files saved
await api.editor.close("src/main.js");       // false when the file is not open
api.editor.split("down");                    // "right" (default) or "down"
```

`close` saves a file with unsaved changes first, like closing its tab.

Editor methods accept optional workspace-relative file path. Without a path, methods use active editor. `getActive()` returns `null` when no file editor is active.

## Terminal control

```js
const id = api.terminal.open("npm test");
console.log(api.terminal.list());
if (id) {
  await api.terminal.write(id, "\r");
  await api.terminal.resize(id, 100, 30);
  // Keep session open, or close it later:
  // await api.terminal.close(id);
}
```

`api.openTerminal(command)` is a shorthand for `api.terminal.open(command)`.

## Settings and themes

```js
const settings = api.settings.get();
api.settings.update({ wordWrap: true, tabSize: 4 });

const themes = api.themes.list();
api.themes.set(themes[0].id);

await api.themes.install({ id: "night-owl", name: "Night Owl", colors: { background: "#011627" /* ... */ } }, { apply: true });
await api.themes.installAppTheme({ manifest: { id: "square-slate", name: "Square Slate", description: "" }, css: ".app-theme-square-slate { --radius-md: 2px; }" }, { apply: true });

const described = api.settings.describe();
// [{ id: "wordWrap", label: "Word wrap", section: "Display", description: "...", value: false }, ...]
```

`settings.update` accepts partial app settings. `themes.set(id)` returns `false` when theme ID does not exist. `themes.install` and `themes.installAppTheme` validate with the same rules as the Theme Maker and app theme loader, save the result, and reload it at once; `apply` switches to it and `replace` overwrites an existing custom theme with the same id. They reject built-in ids and throw a readable error for a broken theme. `settings.describe()` returns each setting from the Settings panel with its label, section, description, and current value; `selectedTheme` and `appTheme` also list their `options`.

## Dialogs and clipboard

```js
const files = await api.dialogs.openFile({
  multiple: true,
  filters: [{ name: "Source files", extensions: ["js", "ts", "php"] }],
});
const folder = await api.dialogs.openFolder();
const savePath = await api.dialogs.saveFile({ defaultPath: "report.txt" });

const copied = await api.clipboard.readText();
await api.clipboard.writeText(copied.toUpperCase());
await api.clipboard.writeHtml("<strong>Hello</strong>", "Hello");
```

File dialogs return selected path, an array of paths, or `null` when canceled.

## Window control

```js
await api.window.setSize(1200, 800);
await api.window.center();
await api.window.toggleMaximize();
await api.window.setFullscreen(true);
await api.window.setAlwaysOnTop(true);
await api.window.minimize();
await api.window.close(); // Closes Arc.
```

Window controls require Arc desktop. Closing app ends all plugin sessions.

## UI contributions

### Toolbar actions

```js
api.ui.registerAction({
  id: "build",
  label: "Build",
  title: "Build current workspace",
  icon: "puzzle",
  onClick: async () => {
    await api.terminal.open("npm run build");
  },
});
```

Toolbar icons: `puzzle`, `globe`, or `server`. Unknown icon values use the puzzle icon. Users can right-click a plugin toolbar icon to hide it and show hidden icons again from the Plugins panel.

### Toolbar groups

```js
api.ui.registerGroup({
  id: "build-tools",
  label: "Build tools",
  items: [
    {
      id: "build",
      label: "Build",
      icon: "puzzle",
      onClick: async () => {
        await api.terminal.open("npm run build");
      },
    },
    {
      id: "test",
      label: "Test",
      icon: "server",
      onClick: async () => {
        await api.terminal.open("npm test");
      },
    },
  ],
});
```

A group renders as one toolbar folder button. Hovering or clicking opens a floating popup with the member actions. Item IDs must be unique within the group, each label must be non-empty, and each `onClick` must be a function; invalid registrations throw. Icons follow the same values and fallback as toolbar actions. Disabling or uninstalling the plugin removes its groups. Users can hide individual items or the whole group, and can restore them from the Plugins panel.

### Context menu items

```js
api.ui.registerContextMenuItem({
  id: "inspect-file",
  label: "Inspect with plugin",
  onClick: ({ workspace, target }) => {
    api.ui.notify(target ? `${workspace}/${target.path}` : workspace);
  },
});
```

Context contains workspace path and optional `{ name, path, kind }` target.

### Status bar

```js
api.ui.registerStatusItem({
  id: "mode",
  text: "Preview: Ready",
  tooltip: "Click to open preview settings",
  position: "right",
  onClick: () => api.app.openPanel("preview-settings"),
});
```

### Plugin panels

```js
api.ui.registerPanel({
  id: "preview-settings",
  title: "Preview Settings",
  mount(container) {
    const heading = document.createElement("h2");
    heading.textContent = "Preview Settings";
    container.replaceChildren(heading);
    return () => container.replaceChildren();
  },
});
```

Panels appear in Plugin Manager and open as editor tabs. `mount` receives a DOM element. Return a cleanup function to release listeners and DOM resources.

### CSS and dialogs

```js
const removeStyles = api.ui.addStyles(`
  .editor-pane { --plugin-accent: #7c9cff; }
`);
api.ui.notify("Plugin started");
if (api.ui.confirm("Continue?")) {
  const value = api.ui.prompt("Enter value", "example");
}
// Call removeStyles() when style should stop applying.
```

Styles apply across Arc. Arc removes registered plugin styles when plugin disables. Small stylesheets can also live in a separate CSS file imported from `main.js` (`import "./styles.css";`), which applies and is removed with the plugin automatically.

## Commands and command palette

Commands appear in command palette opened with **Ctrl+Shift+P** (or **Cmd+Shift+P** on macOS). Optional shortcuts support `Ctrl`, `Cmd`, `Shift`, and `Alt`, such as `Ctrl+Shift+F`.

```js
api.ui.registerCommand({
  id: "format-active",
  title: "Format active file with My Plugin",
  description: "Runs plugin-specific formatting",
  shortcut: "Ctrl+Shift+F",
  run: () => api.editor.format(),
});

await api.commands.execute("format-active");
```

Use `api.commands.execute("plugin-id:command-id")` to execute another enabled plugin's command. `api.commands.list()` also returns Arc's built-in command palette commands with ids that start with `arc:`, such as `arc:toggle-file-explorer`, `arc:save-all`, or `arc:split-editor-right`; `execute` runs them the same way.

## Events

```js
const stopListening = api.events.on("editor:changed", (event) => {
  console.log(event.path, event.content);
});

api.events.on("workspace:changed", ({ path }) => console.log(path));
api.events.on("file:saved", ({ path }) => console.log(`Saved ${path}`));
api.events.emit("ready", { time: Date.now() }); // Emits plugin:<your-plugin-id>:ready.

// stopListening() is optional; disable also removes plugin event listeners.
```

App events: `workspace:changed`, `editor:active`, `editor:changed`, `file:saved`, `settings:changed`, `terminal:opened`, `terminal:closed`.

## Plugin storage

```js
api.storage.set("lastBuild", { status: "passed", time: Date.now() });
const lastBuild = api.storage.get("lastBuild", null);
api.storage.remove("lastBuild");
api.storage.clear(); // Clears only this plugin's keys.
```

## Native services

```js
const server = await api.localServer.start(api.workspace, "index.html");
await api.openUrl(server.url);
await api.localServer.stop();

const isRunning = await api.process.isRunning(["httpd", "mysqld"]);
```

The local HTTP server is scoped to your plugin ID and stops when plugin deactivates. Process lookup supports Linux; other platforms return `false`.

## Lifecycle and compatibility

- Plugin source is a self-contained JavaScript ES module. Do not use bare package imports.
- `activate(api)` may be asynchronous and may return a cleanup function.
- Contributions, event subscriptions, and styles disappear when plugin disables.
- Plugin JavaScript runs with broad access to Arc and Tauri APIs. Install plugins only from trusted sources. Arc asks for confirmation before it installs, imports, or updates a plugin. Built-in plugins skip that prompt.
- Prefer public `api.*` methods over direct `api.invoke` calls. Native command names may change.
- `api.invoke` refuses host-only commands and throws `Command <name> is not available to plugins.` The blocked commands are `workspace_grant_access`, `workspace_allow_hidden_paths`, `workspace_scan_files`, `updater_check`, `updater_install`, `agent_provider_detect`, `agent_computers`, `agent_thread_create_owned`, `agent_thread_set_instructions`, `agent_thread_mcp_set`, `agent_thread_mcp_clear` (use `api.agents`), `agent_workspace_focus_set`, `agent_workspace_focus_get`, `agent_tool_install`, `agent_tool_update`, `agent_tool_rollback`, `agent_tool_uninstall`, `usage_overview`, `github_account_get`, `github_oauth_start`, `github_oauth_poll`, `github_oauth_cancel`, `github_oauth_logout`, `github_profile_gist_get`, `github_profile_gist_save`, and every command that starts with `plugin_secret_`, `remote_`, `peer_`, `push_`, `stt_`, or `debug_` (use `api.debug`). Use `api.secrets` for plugin secrets.
- Plugin IDs and contribution IDs use lowercase letters, numbers, dots, underscores, and hyphens.

## Extended API

The following namespaces extend the plugin API. They follow the same lifecycle rules: registrations, subscriptions, timers, workers, processes, sockets, servers, and MCP sessions created by a plugin are released when the plugin is disabled or uninstalled, or when `activate` throws (`onDeactivate` handlers run then too). Functions that register a contribution return a disposable function.

### Lifecycle and capabilities

```js
if (api.supports("process.spawn")) { /* feature available */ }

const unsubscribe = api.ui.registerStatusItem({ /* ... */ });
api.disposables.add(unsubscribe);

api.lifecycle.onDeactivate(async () => {
  // Async cleanup before disable/uninstall.
});
api.lifecycle.onShutdown(() => {
  // Best-effort cleanup before Arc exits.
});

const timer = api.timers.setInterval(() => api.ui.notify("tick"), 10_000);
api.timers.clearInterval(timer); // Optional; unload cancels it automatically.

const timeout = api.timers.setTimeout(() => api.ui.notify("once"), 500);
api.timers.clearTimeout(timeout);

const worker = api.workers.create(await api.assets.url("worker.js"));
```

### Editor context and events

```js
const context = api.editor.getContext();
// { path, uri, name, language, version, cursor, selection, selections,
//   dirty, focused, visibleRanges }

const last = api.editor.getLastActive();
const language = api.editor.getLanguage();       // includes per-file overrides
const cursor = api.editor.getCursor();
const selections = api.editor.getSelections();
const visible = api.editor.getVisibleRanges();

api.editor.onActiveChanged((context) => console.log("active", context?.path));
api.editor.onContextChanged((context) => console.log("context", context?.language));
api.editor.onSelectionChanged((context) => console.log(context?.cursor));
api.editor.onDocumentOpened(({ path, name }) => console.log(path, name));
api.editor.onDocumentClosed(({ path }) => console.log(path));
api.editor.onDocumentChanged(({ path, content }) => console.log(path));
api.editor.onDocumentSaved(({ path }) => console.log(path));
```

`getLastActive()` returns the last open source editor even when a plugin panel has focus. The optional `path` argument on the getters selects a specific open document.

Editor navigation and edits:

```js
api.editor.replaceRange({ from: 0, to: 4 }, "const", "src/main.js");
api.editor.applyEdits([{ range: { from: 0, to: 0 }, text: "// Arc\n" }], "src/main.js");
await api.editor.applyWorkspaceEdit({
  changes: { "src/main.js": [{ range: { from: 0, to: 0 }, text: "// hi\n" }] },
});
api.editor.insertSnippet("console.log(${1:value});$0", undefined, "src/main.js");
api.editor.revealRange({ from: 0, to: 20 }, "src/main.js");
await api.editor.openAt("src/main.js", 12, 3);
api.editor.setLanguage("markdown", "src/main.js");
await api.editor.openDiff("file:///a.txt", "file:///b.txt", "Compare");
```

Decorations, custom editors, virtual content, and pre-save hooks:

```js
const type = api.editor.registerDecorationType({ className: "my-highlight" });
api.editor.setDecorations(type, [{ from: 0, to: 8 }], "src/main.js");

api.editor.registerContentProvider("my-plugin", {
  read: async (uri) => "virtual content",
});
api.editor.registerCustomEditor("**/*.cell", {
  mount(container, context) { /* custom viewer */ },
});
api.editor.onWillSave(async ({ path, content }) => content.trimEnd() + "\n");
```

### Languages and diagnostics

```js
const monaco = await api.monaco.load();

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
      ],
    },
  },
  configuration: {
    comments: { lineComment: "//", blockComment: ["/*", "*/"] },
    brackets: [["{", "}"], ["[", "]"], ["(", ")"]],
    autoClosingPairs: [
      { open: "{", close: "}" },
      { open: "[", close: "]" },
      { open: "(", close: ")" },
    ],
  },
});

api.languages.registerCompletionProvider({ language: "csharp" }, {
  provideCompletionItems: async ({ text, offset }) => [
    { label: "Console", kind: "class" },
  ],
});
api.languages.registerHoverProvider({ language: "csharp" }, {
  provideHover: async ({ text, offset }) => ({ text: "C# symbol documentation" }),
});
api.languages.registerDefinitionProvider({ language: "csharp" }, {
  provideLocations: async ({ path, offset }) => [{ path, from: offset, to: offset + 3 }],
});
api.languages.registerReferenceProvider({ language: "csharp" }, {
  provideLocations: async ({ path, word }) => [{ path, from: 0, to: word.length }],
});
api.languages.registerRenameProvider({ language: "csharp" }, {
  provideRename: async ({ path, offset, newName }) => ({
    changes: { [path]: [{ range: { from: offset, to: offset + 3 }, text: newName }] },
  }),
});
api.languages.registerFormattingProvider({ language: "csharp" }, {
  provideFormatting: async ({ text }) => text.trim(),
});
api.languages.registerCodeActionProvider({ language: "csharp" }, {
  provideRanges: async () => [{ title: "Add using", edit: { changes: {} } }],
});
api.languages.registerCodeLensProvider({ language: "csharp" }, {
  provideRanges: async () => [{ from: 0, label: "Run tests", command: { id: "run-tests" } }],
});
api.languages.registerInlayHintsProvider({ language: "csharp" }, {
  provideRanges: async () => [{ from: 0, label: ": string" }],
});
api.languages.registerSignatureHelpProvider({ language: "csharp" }, {
  provideRanges: async () => [{ label: "WriteLine(string value)" }],
});
api.languages.registerDocumentSymbolProvider({ language: "csharp" }, {
  provideRanges: async () => [{ name: "Main", kind: "method", range: { from: 0, to: 10 } }],
});
api.languages.registerWorkspaceSymbolProvider({
  provideLocations: async () => [{ path: "src/Program.cs", from: 0, to: 4, name: "Program" }],
});
api.languages.registerSemanticTokensProvider({ language: "csharp" }, {
  provideRanges: async () => [{ from: 0, to: 6, type: "keyword" }],
}, {
  legend: { tokenTypes: ["keyword", "type", "function"], tokenModifiers: [] },
});
api.languages.registerFoldingProvider({ language: "csharp" }, {
  provideFoldingRanges: async ({ text }) => [{ from: 0, to: 40, kind: "region" }],
});
api.languages.registerSelectionRangeProvider({ language: "csharp" }, {
  provideRanges: async () => [{ from: 0, to: 20 }],
});

const server = await api.languages.startServer({
  command: "csharp-ls",
  args: ["--stdio"],
  cwd: api.workspace,
});
await server.request("textDocument/definition", { /* LSP params */ });
server.onNotification((method, params) => console.log(method, params));
server.onRequest((method, params) => null); // answer server-initiated requests
await server.shutdown();

const collection = api.diagnostics.createCollection("csharp");
collection.set("file:///src/Program.cs", [
  { severity: "error", message: "Missing semicolon", from: 10, to: 20 },
]);
collection.delete("file:///src/Program.cs");
collection.clear();
collection.dispose();
```

Provider behavior:

| Provider | Editor behavior |
| --- | --- |
| completion, hover, folding, formatting | Applied automatically in every editor. |
| definition | `F12` and the **Go to Definition** command. |
| reference | `Shift+F12` and the **Find References** command. |
| rename | `F2` and the **Rename Symbol** command. |
| codeAction | `Ctrl/Cmd+.` and the **Show Code Actions** command. |
| signatureHelp | `Ctrl+Shift+Space` and the **Show Signature Help** command. |
| documentSymbol / workspaceSymbol | Command palette entries. |
| codeLens / inlayHints / semanticTokens | Rendered in the editor. |
| selectionRange | `Shift+Alt+Right` expands the selection. |

Language providers may return results synchronously or as promises. A failing provider is isolated and does not disable other providers. `api.languages.startServer` returns an LSP-shaped handle with `request`, `notify`, `onNotification`, `onRequest`, and `shutdown` in addition to process methods.

Language ids are namespaced as `${pluginId}:${id}` and become the Monaco model language id. Selectors also match the plain id suffix, aliases, extensions, and filenames. Older `load()`-based languages are rejected; return `monarch` and `configuration` instead. Monaco cannot unregister a language, so deactivating a plugin removes its contributions and providers but leaves the language id inert.

All language provider registrations return disposables. `api.monaco.load()` returns the bundled Monaco namespace so advanced plugins can build editor features without bundling their own copy.

### Files, workspace, and paths

```js
const entries = await api.files.listRecursive("src", { maxDepth: 4 });
const all = await api.files.find("**/*.ts", { exclude: ["dist"] });
const hits = await api.files.searchText("TODO", { include: "src/**" });
const bytes = await api.files.readBytes("logo.png");
await api.files.writeBytes("copy.png", bytes);
await api.files.writeAtomic("settings.json", "{}");
await api.files.move("a.txt", "archive/a.txt", { overwrite: true });
await api.files.trash("old.txt");
const info = await api.files.stat("a.txt");
const stopWatching = api.files.watch("src/**", (event) => console.log(event));

const stream = await api.files.openReadStream("large.bin");
const chunk = await stream.read(64 * 1024);
await stream.close();

const output = await api.files.openWriteStream("large-output.bin");
await output.write(chunk); // writes immediately; no full-file buffering
await output.close();

const exists = await api.files.exists("src/main.js");
api.files.registerProvider("plugin-data", {
  read: async (path) => new TextEncoder().encode(`content for ${path}`),
  write: async (path, bytes) => console.log(path, bytes.length),
  list: async () => [{ name: "virtual.txt", kind: "file" }],
});

const folder = api.paths.join(api.workspace, "src");
const resolved = await api.paths.resolve(api.workspace, "src");
const uri = api.paths.toUri(resolved);
const relative = api.paths.relative(api.workspace, resolved);
const originalPath = api.paths.fromUri(uri);
```

`api.workspaceFolders.get()` lists workspace folders. `api.workspaceTrust.isTrusted()` reports whether the active workspace is trusted. Both namespaces provide `onChanged` subscriptions.

### Processes, PTYs, sockets, and HTTP

```js
const proc = await api.process.spawn("npm", ["run", "dev"], { cwd: api.workspace });
proc.onStdout((chunk) => console.log(chunk));
await proc.write("q");
await proc.stop();

const result = await api.process.exec("git", ["status"], { cwd: api.workspace });
const gitPath = await api.process.which("git");

const pty = await api.pty.spawn("bash", [], { cwd: api.workspace });
pty.onStdout((chunk) => console.log(chunk));

const proc2 = await api.process.spawn("cat");
proc2.onStderr((chunk) => console.error(chunk));
proc2.onError((error) => console.error(error));
proc2.onExit(({ code, signal }) => console.log(code, signal));
await proc2.closeStdin();

const socket = await api.ipc.connectUnix("/tmp/my.sock");
socket.onData((bytes) => console.log(bytes));
socket.onError((error) => console.error(error));
socket.onClose(() => console.log("closed"));
await socket.write(new TextEncoder().encode("ping\n"));
await socket.close();

const pipe = await api.ipc.connectPipe("my-pipe"); // Windows only
await pipe.close();

const tcp = await api.net.connectTcp("127.0.0.1", 9000);
const server = await api.net.listenHttp(async (request) => ({
  status: 200,
  headers: { "content-type": "text/plain" },
  body: "ok",
}));
console.log(server.url);
await server.close();
```

`socket.onData` receives a `Uint8Array`. Arc moves socket bytes as base64 internally, so large reads no longer arrive as JSON number arrays.

When an HTTP server listens on a loopback address, Arc answers `403` to requests whose `Host` header is not `127.0.0.1`, `localhost`, or `[::1]` (with an optional port). This blocks DNS rebinding from web pages. Servers bound to other addresses receive every request.

### Networking

```js
const response = await api.net.fetch("https://example.com", { timeoutMs: 10_000 });
const ws = await api.net.connectWebSocket("wss://example.com/socket");
ws.onMessage((data) => console.log(data));

const events = api.net.connectEventSource("https://example.com/events");
events.onMessage((event) => console.log(event.data));

await api.net.download("https://example.com/file.zip", "downloads/file.zip", {
  onProgress: (received, total) => console.log(received, total),
});

console.log(api.net.isOnline());
api.net.onOnlineChanged((online) => console.log("online", online));
```

### Icons, assets, and UI

```js
api.icons.register("logo", "<svg viewBox='0 0 16 16'>...</svg>");
const logo = api.icons.get("logo");
api.files.registerIcon({ extensions: ["nife"], icon: "logo" });

const url = await api.assets.url("logo.svg");
const text = await api.assets.readText("templates/page.html");
const bytes = await api.assets.readBytes("logo.png");
const nativePath = await api.assets.resolvePath("logo.svg");
api.icons.unregister("logo");

api.ui.updateAction("build", { label: "Build again", enabled: false });
api.ui.updateStatusItem("mode", { text: "Ready" });
api.ui.registerMenuItem("explorer/context", {
  id: "inspect",
  label: "Inspect",
  onClick: () => api.ui.notify("Inspected"),
});

api.ui.registerSidebarView({ id: "outline", title: "Outline", mount(container) {} });
api.ui.registerBottomView({ id: "problems", title: "Problems", mount(container) {} });
api.ui.registerCustomTab({ id: "preview", title: "Preview", mount(container) {} });
api.ui.registerTreeView({
  id: "todo-tree",
  title: "TODO",
  getChildren: async (element) => element ? [] : [{ label: "src", children: true, element: "src" }],
  onSelect: (element) => console.log(element),
});
api.ui.setViewBadge("outline", 3);
api.ui.focusView("outline");
api.ui.closeView("outline");
api.ui.setContext("myPlugin.mode", "debug");
const output = api.ui.createOutputChannel("My Plugin");
output.append("Starting");
output.appendLine("Started");
output.show();
output.clear();
output.dispose();

const picked = await api.ui.showQuickPick([
  { label: "Development", value: "dev" },
  { label: "Production", value: "prod" },
]);
const name = await api.ui.showInputBox({
  prompt: "Project name",
  validate: (value) => (value ? null : "Required"),
});
await api.ui.showProgress({ title: "Indexing" }, async (report) => {
  report("Scanning files");
});
api.ui.showNotification("Deploy complete", {
  severity: "info",
  actions: [{ label: "Open log", run: () => console.log("log") }],
});

```

### Arc controls

Mount Arc's own controls into plugin DOM so plugin panels match Arc. Each call returns `{ update(props), dispose() }` and is removed when the plugin disables.

```js
const model = api.ui.controls.select(holder, {
  value: "fast",
  options: [{ value: "fast", label: "Fast" }, { value: "smart", label: "Smart" }],
  ariaLabel: "Model",
  onChange: (value) => model.update({ value }),
});
api.ui.controls.colorPicker(holder, { label: "Accent", value: "#7c9cff", onChange: (hex) => {} });
api.ui.controls.shortcut(holder, { value: "ctrl+alt+a", ariaLabel: "Ask shortcut", onChange: (shortcut) => {} });
```

Arc's settings row classes (`settings-section`, `settings-section-title`, `settings-card`, `settings-row`, `settings-row--toggle`, `settings-row-label`, `settings-row-title`, `settings-row-description`, `settings-row-control`) are available to plugin panels. Put `arc-plugin-scroll` on a plugin panel's scrolling element so color pickers open upward near its bottom edge.

`api.keybindings.matches(event, shortcut)`, `api.keybindings.releases(event, shortcut)` (true when a key of a held shortcut is let go, for push-to-talk), and `api.keybindings.format(shortcut)` work with the same shortcut strings as `api.keybindings.register`.

### Configuration, storage, secrets, and services

```js
api.configuration.register({
  id: "settings",
  title: "My Plugin",
  properties: {
    endpoint: { type: "string", default: "https://example.com" },
    trace: { type: "boolean", default: false },
  },
});
const endpoint = api.configuration.get("endpoint", "https://example.com");
api.configuration.update("trace", true);
api.configuration.onChanged(({ key, value }) => console.log(key, value));

api.storage.workspace.set("lastFile", "src/main.js");
const lastWorkspaceFile = api.storage.workspace.get("lastFile", null);
api.storage.workspace.remove("lastFile");
api.storage.workspace.clear();

await api.secrets.set("token", "secret-value");
const token = await api.secrets.get("token");
await api.secrets.delete("token");

api.services.register("my-plugin:api", { hello: () => "hi" });
const existingService = api.services.get("my-plugin:api");
const service = await api.services.whenAvailable("my-plugin:api");
```

Registered configuration schemas supply defaults for `api.configuration.get`. `scope: "workspace"` stores a value per workspace; otherwise values are global. Updates made through `api.configuration.update` notify the owning plugin through `api.configuration.onChanged`.

Secrets are stored in the operating-system credential store (Secret Service on Linux, Keychain on macOS, Credential Manager on Windows). Values written by older Arc versions are migrated on first read. `api.secrets.*` rejects when no OS credential store is available rather than silently storing plaintext.

### Commands, keybindings, plugins, themes, and window

```js
const commands = api.commands.list();
api.commands.onExecuted(({ id, pluginId, success }) => console.log(id, success));
const stopBinding = api.keybindings.register("build", "Ctrl+Alt+B");
api.keybindings.unregister("build", "Ctrl+Alt+B");

const installed = api.plugins.list();
const plugin = api.plugins.get("other-plugin");
const stopWatchingPlugins = api.plugins.onChanged(() => console.log("plugins changed"));
await api.plugins.whenAvailable("other-plugin");
await api.plugins.setEnabled("other-plugin", false); // same as the Plugins tab toggle
const installed = await api.plugins.install({ files: { "plugin.json": manifestText, "main.js": source } }); // null if the user cancels

const colors = api.themes.getColors();
api.themes.onChanged((theme) => console.log(theme.name));

const focused = await api.window.isFocused();
api.window.onFocusChanged((isFocused) => console.log(isFocused));
console.log(api.window.getVisibility());
api.window.onVisibilityChanged((visibility) => console.log(visibility));
console.log(api.window.getIdleTime()); // milliseconds since last Arc input activity
```

`plugins.install` takes text files keyed by relative path, validates `plugin.json` like a ZIP import, always shows Arc's install consent dialog, and enables the plugin.

### Git, tasks, tests, debugging, auth, and links

```js
const repositories = await api.git.getRepositories();
const status = await api.git.getStatus(repositories[0]);
const branch = await api.git.getBranch();
const diff = await api.git.getDiff(repositories[0], "src/main.js");
const stopPolling = api.git.onChanged(repositories[0], () => console.log("git changed"));

api.tasks.registerProvider("npm", {
  provideTasks: async () => [{ label: "dev", executable: "npm", args: ["run", "dev"] }],
});
const run = await api.tasks.run({ executable: "npm", args: ["test"] });
run.onExit(({ code }) => console.log(code));
api.tasks.onStarted(({ id, task }) => console.log("started", id, task));
api.tasks.onFinished(({ id, code }) => console.log("finished", id, code));

const tests = api.tests.createController("unit", "Unit Tests");
tests.setItems([{ label: "parses input", status: "passed" }]);

`api.debug.registerAdapter(type, factory)` registers a debug adapter for `type` and returns a disposable function. The factory returns (or resolves to) a descriptor with an optional `label`, `extensions`, and `protocol`. `protocol: "node-inspector"` uses Node's built-in inspector (no `command`); `protocol: "dap"` (the default) needs `command`, with optional `args`, `cwd`, and `env`.

```js
const disposeAdapter = api.debug.registerAdapter("my-debugger", () => ({
  protocol: "dap",
  label: "My Debugger",
  command: "my-dap-adapter",
  args: ["--stdio"],
  extensions: [".my"],
}));
const session = await api.debug.start({ type: "my-debugger", request: "launch", program: "app.js" });
console.log(api.debug.getActiveSession());
api.debug.onSessionChanged((active) => console.log(active));
await api.debug.stop(session.id);
await session.stop();
disposeAdapter();
```

The Rust core owns debug sessions and emits `debug:state` events. `api.debug.start` invokes `debug_start` with the resolved adapter descriptor and returns `{ id, stop }`; `api.debug.stop` invokes `debug_stop`. `onSessionChanged` listens to the core `debug:state` events and receives the active session, or `null` when it stops. Raw `debug_*` commands are blocked from `api.invoke`; use `api.debug`.

api.auth.registerProvider("github", {
  getSessions: async () => null,
  createSession: async (scopes) => ({ token: "..." }),
});
const auth = await api.auth.getSession("github", ["repo"], { createIfNone: true });

api.links.registerUriHandler((uri) => console.log(uri));
const callback = api.links.createCallbackUrl("oauth");
```

### MCP (Model Context Protocol)

```js
api.mcp.registerServer("local", {
  type: "stdio",
  command: "my-mcp-server",
  args: ["--stdio"],
});
const server = await api.mcp.connect("local");
const tools = await api.mcp.listTools("local");
const result = await api.mcp.callTool("local", "read_file", { path: "README.md" });
const resources = await api.mcp.listResources("local");

api.mcp.onToolsChanged("local", () => console.log("tools changed"));
api.mcp.onLog(({ serverId, level, message }) => console.log(serverId, level, message));

// Server lifecycle and metadata
console.log(api.mcp.listServers());
console.log(api.mcp.getServer("local"));
console.log(api.mcp.getCapabilities("local"));
api.mcp.onServerChanged(({ id, state }) => console.log(id, state));
await api.mcp.setLogLevel("local", "info");
console.log(await api.mcp.ping("local"));
await api.mcp.disconnect("local");
await api.mcp.restart("local");
api.mcp.unregisterServer("local");

// Resources, templates, and prompts
const templates = await api.mcp.listResourceTemplates("local");
const resource = await api.mcp.readResource("local", "file:///README.md");
const stopResource = api.mcp.subscribeResource("local", "file:///README.md", () => console.log("updated"));
api.mcp.onResourcesChanged("local", () => console.log("resources changed"));
const prompts = await api.mcp.listPrompts("local");
const prompt = await api.mcp.getPrompt("local", "review", { language: "ts" });
api.mcp.onPromptsChanged("local", () => console.log("prompts changed"));
const completions = await api.mcp.complete("local", { type: "ref/prompt", name: "review" }, { name: "language", value: "t" });
await api.mcp.setRoots("local", [{ uri: api.paths.toUri(api.workspace), name: "workspace" }]);

// Host-side requests initiated by the server
api.mcp.onSamplingRequest(async (request) => ({ role: "assistant", content: { type: "text", text: "..." } }));
api.mcp.onElicitationRequest(async (request) => ({ action: "accept", content: {} }));
api.mcp.onAuthorizationRequired(async (request) => ({ approved: false }));

// Expose plugin contributions through Arc's MCP server
const disposeTool = api.mcp.exposeTool({
  name: "read_project_file",
  description: "Read a workspace file",
  inputSchema: { type: "object", properties: { path: { type: "string" } }, required: ["path"] },
}, async ({ path }) => api.files.read(path));
api.mcp.exposeResource({ uri: "plugin://todo", name: "TODO", mimeType: "text/plain" }, async () => "todo contents");
api.mcp.exposeResourceTemplate({ uriTemplate: "plugin://todo/{id}", name: "TODO item" }, async (uri, variables) => variables?.id ?? "");
api.mcp.exposePrompt({ name: "review_changes", description: "Review staged changes" }, async () => "Review the staged changes.");
api.mcp.notifyResourceChanged("plugin://todo");
console.log(api.mcp.getExposure());
api.mcp.onExposureChanged(() => console.log("exposure changed"));
disposeTool();
```

Remote MCP servers use Streamable HTTP when `type: "http"` and a `url` are supplied. Local servers use stdio with the configured executable, arguments, working directory, and environment. Connections, notifications, cancellation, timeouts, tools, resources, prompts, completion, roots, sampling/elicitation handlers, and exposure registration are routed through Arc's plugin lifecycle.

Arc starts a loopback MCP streamable-HTTP endpoint when the first exposure is registered. `api.mcp.getExposure()` returns the exposed definitions plus `serverUrl`, `pluginServerUrl`, and the required `authorization` header value. `pluginServerUrl` (`<serverUrl>/plugin/<plugin-id>`) lists only this plugin's entries and drops the `<plugin-id>:` prefix from their names, because model providers reject `:` in tool names. Tool calls on that endpoint may wait up to 15 minutes, so a handler can ask the user before it answers. The endpoint supports `initialize`, `ping`, tools, resources, resource templates, prompts, and the corresponding list/read/call/get methods. It deliberately does not expose every editor command, file, or secret. Resource-update notifications are delivered locally through `notifyResourceChanged`; external HTTP clients must re-read resources because the HTTP bridge is request/response only.

### Agents

`api.agents` reaches the Agents chats a plugin creates or opens explicitly. Provider login, models, approvals, and questions stay with the Agents provider the user already runs.

```js
const providers = await api.agents.providers();         // protocol and terminal providers
const status = await api.agents.providerStatus();
await api.agents.startProvider(providerId);              // one provider process runs at a time
const models = await api.agents.models(providerId);
const project = await api.agents.project(api.workspace); // adds the folder; asks the user to trust it, or null
const chats = await api.agents.threads(project.id);
const projects = await api.agents.projects();          // every project in the Agents tab

const thread = await api.agents.create({
  projectId: project.id,
  providerInstanceId: providerId,
  model,                       // optional { providerID, modelID }
  instructions: "You are...",  // sent ahead of every message, never shown in the transcript
  permissionMode: "supervised",
  owned: true,                 // default: hidden, unsaved, no worktree
});
const stop = api.agents.subscribe(thread.id, { onItem, onRun, onApproval, onQuestion, onThread, onDeleted });
await api.agents.send(thread.id, "Explain this file");
await api.agents.interrupt(thread.id);
await api.agents.delete(thread.id);
await api.agents.rename(thread.id, "Release checklist");
await api.agents.setPermissionMode(thread.id, "yolo");  // "supervised" | "smart" | "yolo"
const detail = await api.agents.detail(thread.id);       // own chats only
await api.agents.open(otherThreadId);                    // explicitly reach a user chat
await api.agents.respondApproval(approval.id, "once");   // "once" | "always" | "reject"
await api.agents.respondQuestion(question.id, { [promptId]: "answer" });
await api.agents.rejectQuestion(question.id);
await api.agents.setInstructions(thread.id, "New role text");
await api.app.openAgents(thread.id);
await api.app.openAgents({ projectId: project.id });   // show a project
const newChatId = await api.app.openAgents({ projectId: project.id, newChat: true, prompt: "Review src/", send: false });
```

`openAgents` with `newChat: true` creates a normal chat in the Agents screen and puts `prompt` in its composer; `send: true` sends it. `providerId` picks the provider; the active one is the default.

`subscribe` delivers only that chat's events. `send`, `interrupt`, and approval or question answers refuse chats the plugin did not create or open. Owned chats carry `owner: "<plugin-id>"`, live in memory only, and stay out of the Agents tab: they are not listed, their thread updates are not broadcast, nothing is written to disk, and they raise no completion notifications. They end when Arc quits, so a plugin that keeps history stores it itself and replays what the provider needs. Pass `owned: false` to create a normal chat that appears in the Agents tab. Terminal providers (FreePi, Freebuff) cannot be used.

Give a chat Arc tools with `api.agents.setMcpServers(thread.id, [{ name, type: "http", url, headers }])`, usually with `pluginServerUrl` and `authorization` from `api.mcp.getExposure()`. Servers live in memory only, are never written to chat files, and are removed when the plugin disables; set them again after each app start. ACP providers (Claude, Cursor, Grok, Antigravity, Muse Code, Pi) get them per chat session. Codex receives them as a thread config override. OpenCode attaches them to the provider process for the project folder, so other OpenCode chats in that folder can call the same tools while the plugin is active. A provider that rejects the servers still runs the chat without them and records a note in the transcript.

### Speech

```js
const status = await api.speech.status();
// { enabled, model, installed, recording, activation: "push-to-talk" | "toggle", reason }
const session = await api.speech.start({
  onPartial: (text) => {},  // live text for the current segment
  onFinal: (text) => {},    // each finished segment; segments add up to the transcript
  onError: (message) => {},
  onLevel: (level) => {},   // microphone loudness 0..1, about every 60 ms
  onEnd: () => {},
});
await session.stop();       // finishes and delivers the last segment
await session.cancel();     // discards
```

`api.speech` uses the model and activation mode from **Settings → Agents → Speech to text**. It refuses with a readable `reason` when speech is off, no model is installed, or the microphone is busy. Arc never writes audio or transcripts to disk. Plugins cannot install or choose speech models.

## Publishing a plugin

The community marketplace reads from [github.com/TibeDev/arc-marketplace](https://github.com/TibeDev/arc-marketplace). Registry schema version 2 gives every entry an explicit `source`. Arc-authored plugins and themes use `{ "kind": "marketplace", "path": "plugins/<id>" }` or `{ "kind": "marketplace", "path": "themes/<id>" }` and live in that repository. Third-party plugins can live in their author's GitHub repository: add `plugins/<id>/source.json` with `repository` (`owner/repo`), a full 40-character commit `ref`, and an optional `path` subdirectory. The generated entry uses `{ "kind": "github", "repository", "ref", "path" }` and Arc downloads files from `raw.githubusercontent.com/<owner>/<repo>/<commit>/<path>/<file>`. Branches and tags are rejected. Run `node scripts/build-registry.mjs` and commit the regenerated `registry.json`. Open a pull request; a maintainer reviews the JavaScript because plugins are not sandboxed. To release an update, bump `version` in `plugin.json` or bump the pinned commit in `source.json`, regenerate the registry, and open another pull request. Arc accepts schema versions 1 and 2 and verifies each file's size and SHA-256 before installing.

The same marketplace lists themes. A theme entry uses `"type": "theme"`, lives under `themes/<id>/theme.json`, and has no `plugin.json` or `main.js`. Registry entries may include `"type": "plugin"` (default) or `"type": "theme"`, plus optional `icon`, `iconGlyph`, `iconColor`, and `tags`.
