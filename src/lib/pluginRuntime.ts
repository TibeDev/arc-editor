import { useCallback, useEffect, useLayoutEffect, useReducer, useRef, useState } from "react";
import { isLive, subscribeHostHandler, track } from "./plugin/api";
import { createPluginAgentsApi } from "./plugin/agents";
import type { PluginAgentsApi } from "./plugin/agents";
import { createPluginSpeechApi } from "./plugin/speech";
import { createPluginControlsApi } from "./plugin/controls";
import type { PluginControlsApi } from "./plugin/controls";
import { formatShortcut, matchesShortcut, releasesShortcut } from "./shortcuts";
import type { PluginSpeechApi } from "./plugin/speech";
import { agentsApi, subscribeAgents } from "./agents/api";
import { ensureProjectTrusted } from "./agents/trust";
import { sttApi } from "./sttCommands";
import { invoke } from "@tauri-apps/api/core";
import { appDataDir, join } from "@tauri-apps/api/path";
import { listen } from "@tauri-apps/api/event";
import { openUrl } from "@tauri-apps/plugin-opener";
import { open, save } from "@tauri-apps/plugin-dialog";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { LogicalSize } from "@tauri-apps/api/dpi";
import { readText as readClipboardText, writeHtml as writeClipboardHtml, writeText as writeClipboardText } from "@tauri-apps/plugin-clipboard-manager";
import { copyFile, exists, mkdir, open as openFsFile, readDir, readFile, readTextFile, remove, rename as renameFile, stat as statFile, writeFile, writeTextFile } from "@tauri-apps/plugin-fs";
import JSZip from "jszip";
import type * as Monaco from "monaco-editor";
import type { AppSettings, ThemeDefinition } from "./settings";
import { loadSettings } from "./settings";
import { SETTINGS_INDEX } from "./settingsIndex";
import { compareVersions, fetchPluginFiles, fetchRegistryIndex } from './marketplace';
import type { MarketplaceEntry } from './marketplace';
import type { ProfilePlugin } from './profileSync';
import { loadPluginModuleGraph } from "./pluginModules";
import { showArcDialog } from "./dialog";
import { runMotionExit } from "./motion";
import {
  basename,
  extensionOf,
  isWindowsHost,
  matchGlob,
  parentPath,
  pathToUri,
  uriToPath,
} from "./paths";
import { assertPluginCommandAllowed } from "./pluginInvoke";
import { getModel, getMonaco } from "./monaco";
import { registerPluginFileIcon } from "./fileIcons";
import {
  diagnosticToMarker,
  registerMonacoPluginLanguages,
  registerMonacoPluginProviders,
  registerPluginDecorationStyle,
} from "./monacoPlugins";

const editorSelectionOffsets = (editor: Monaco.editor.IStandaloneCodeEditor | null) => {
  const model = editor?.getModel();
  const selection = editor?.getSelection();
  if (!model || !selection) return null;
  return { from: model.getOffsetAt(selection.getStartPosition()), to: model.getOffsetAt(selection.getEndPosition()) };
};

const applyMonacoEdits = (
  editor: Monaco.editor.IStandaloneCodeEditor,
  edits: { from: number; to: number; text: string }[],
  selectOffset?: number,
) => {
  const model = editor.getModel();
  if (!model) throw new Error("No editor model.");
  const operations = [...edits]
    .sort((left, right) => right.from - left.from)
    .map((edit) => {
      const start = model.getPositionAt(edit.from);
      const end = model.getPositionAt(edit.to);
      return {
        range: {
          startLineNumber: start.lineNumber,
          startColumn: start.column,
          endLineNumber: end.lineNumber,
          endColumn: end.column,
        },
        text: edit.text,
      };
    });
  editor.executeEdits("plugin", operations);
  if (selectOffset !== undefined) {
    const position = model.getPositionAt(Math.min(selectOffset, model.getValueLength()));
    editor.setPosition(position);
    editor.revealPositionInCenterIfOutsideViewport(position);
    editor.focus();
  }
};

const builtinManifestSources: Record<string, string> = import.meta.glob<string>("../../plugins/*/plugin.json", { eager: true, query: "?raw", import: "default" });
const builtinPluginSourceLoaders: Record<string, () => Promise<string>> = import.meta.glob<string>("../../plugins/*/main.js", { query: "?raw", import: "default" });
const builtinIconLoaders: Record<string, () => Promise<string>> = import.meta.glob<string>("../../plugins/*/icon.svg", { query: "?raw", import: "default" });

const disabledStorageKey = "arc.plugins.disabled";
const marketplaceStorageKey = "arc.plugins.marketplace";
const builtinsSeededKey = "arc.plugins.builtinsSeeded";
const prunedBuiltinsKey = "arc.plugins.prunedBuiltins";
const removedBuiltinPluginIds = ["xampp", "api-tester"];

export type PluginManifest = {
  id: string;
  name: string;
  version: string;
  description: string;
  main: "main.js";
  icon?: string;
  iconGlyph?: string;
  iconColor?: string;
  tags?: string[];
};

export type InstalledPlugin = PluginManifest & { enabled: boolean; source?: string; builtin: boolean };

export type PluginActionDefinition = {
  id: string;
  label: string;
  title?: string;
  icon?: string;
  onClick: () => void | Promise<void>;
};

export type PluginToolbarAction = PluginActionDefinition & {
  pluginId: string;
  pluginName: string;
};

export type PluginToolbarGroupDefinition = {
  id: string;
  label: string;
  items: PluginActionDefinition[];
};

export type PluginToolbarGroup = {
  id: string;
  label: string;
  items: PluginToolbarAction[];
  pluginId: string;
  pluginName: string;
};

type PluginContext = {
  workspace: string;
  target?: { name: string; path: string; kind: "file" | "directory" };
};

export type PluginContextMenuDefinition = {
  id: string;
  label: string;
  onClick: (context: PluginContext) => void | Promise<void>;
};

export type PluginContextMenuItem = PluginContextMenuDefinition & {
  pluginId: string;
  pluginName: string;
};

export type PluginCommandDefinition = {
  id: string;
  title: string;
  description?: string;
  shortcut?: string;
  run: () => void | Promise<void>;
};

export type PluginCommand = PluginCommandDefinition & { pluginId: string; pluginName: string };

export type PluginStatusItemDefinition = {
  id: string;
  text: string;
  tooltip?: string;
  position?: "left" | "right";
  onClick?: () => void | Promise<void>;
};

export type PluginStatusItem = PluginStatusItemDefinition & { pluginId: string; pluginName: string };

export type PluginPanelDefinition = {
  id: string;
  title: string;
  mount: (container: HTMLElement) => void | (() => void);
};

export type PluginPanelContribution = PluginPanelDefinition & { pluginId: string; pluginName: string };

export type PluginKeybinding = {
  commandId: string;
  shortcut: string;
  condition?: string;
  pluginId: string;
  pluginName: string;
};

export type PluginDebugAdapterDescriptor = {
  protocol?: "dap" | "node-inspector";
  label?: string;
  command?: string;
  args?: string[];
  cwd?: string;
  env?: Record<string, string>;
  extensions?: string[];
};

export type PluginDebugAdapterContribution = {
  id: string;
  type: string;
  pluginId: string;
  pluginName: string;
  descriptor: PluginDebugAdapterDescriptor;
};

export type PluginDebugAdapterFactory = () => PluginDebugAdapterDescriptor | Promise<PluginDebugAdapterDescriptor>;

export type PluginLanguageProviderKind =
  | "completion"
  | "hover"
  | "definition"
  | "reference"
  | "rename"
  | "formatting"
  | "codeAction"
  | "codeLens"
  | "inlayHints"
  | "signatureHelp"
  | "documentSymbol"
  | "workspaceSymbol"
  | "semanticTokens"
  | "folding"
  | "selectionRange";

export type PluginLanguageProviderEntry = {
  kind: PluginLanguageProviderKind;
  selector: PluginLanguageSelector;
  provider: unknown;
  options?: unknown;
  pluginId: string;
};

type PluginEditorSnapshot = {
  path: string;
  name: string;
  text: string;
  dirty: boolean;
  selection: { from: number; to: number };
};

export type PluginAppSnapshot = {
  workspace: string;
  activeFile: string;
  openFiles: { path: string; name: string; dirty: boolean }[];
  terminals: { id: string; title: string; cwd: string }[];
  settings: AppSettings;
  theme: ThemeDefinition;
};

const PLUGIN_APP_VIEWS = ["explorer", "search", "settings", "themeMaker", "preview", "agents", "github", "issues", "plugins", "builder", "remote"] as const;
export type PluginAppView = (typeof PLUGIN_APP_VIEWS)[number];
type PluginAgentsTarget = {
  projectId?: string;
  threadId?: string;
  newChat?: boolean;
  prompt?: string;
  send?: boolean;
  providerId?: string;
};
type PluginCreationKind = "theme" | "app-theme" | "plugin";
type PluginInstallOptions = { apply?: boolean; replace?: boolean };

export type PluginSettingDescription = {
  id: string;
  label: string;
  description?: string;
  section: string;
  value: unknown;
  options?: { id: string; name: string }[];
};

export type PluginDisposable = { dispose: () => void };
type PluginRange = { from: number; to: number };
type PluginPosition = { line: number; column: number; offset: number };
export type PluginEditorContext = {
  path: string;
  uri: string;
  name: string;
  language: string;
  version: number;
  cursor: PluginPosition;
  selection: PluginRange;
  selections: PluginRange[];
  dirty: boolean;
  focused: boolean;
  visibleRanges: PluginRange[];
};
export type PluginEdit = { range: PluginRange; text: string };
export type PluginWorkspaceEdit = {
  changes?: Record<string, PluginEdit[]>;
  documentChanges?: { uri: string; edits: PluginEdit[]; version?: number }[];
};
export type PluginLanguageSelector = string | { language?: string; scheme?: string; pattern?: string } | (string | { language?: string; scheme?: string; pattern?: string })[];
type PluginConfigurationProperty = {
  type: string;
  default?: unknown;
  description?: string;
  scope?: "global" | "workspace";
  enum?: unknown[];
  minimum?: number;
  maximum?: number;
};
type PluginConfigurationSchema = {
  id: string;
  title?: string;
  properties: Record<string, PluginConfigurationProperty>;
};
type PluginMonarchLanguage = {
  keywords?: string[];
  tokenizer: Record<string, unknown[]>;
  [key: string]: unknown;
};
type PluginLanguageConfiguration = {
  comments?: { lineComment?: string; blockComment?: [string, string] };
  brackets?: [string, string][];
  autoClosingPairs?: { open: string; close: string }[];
  [key: string]: unknown;
};
type PluginCompletionKind =
  | "text"
  | "method"
  | "function"
  | "constructor"
  | "field"
  | "variable"
  | "class"
  | "interface"
  | "module"
  | "property"
  | "unit"
  | "value"
  | "enum"
  | "keyword"
  | "snippet"
  | "color"
  | "file"
  | "reference"
  | "folder"
  | "enumMember"
  | "constant"
  | "struct"
  | "event"
  | "operator"
  | "typeParameter";
export type PluginCompletionItem = {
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
export type PluginDocumentSymbol = {
  name: string;
  detail?: string;
  kind?: string | number;
  range?: PluginRange;
  selectionRange?: PluginRange;
  children?: PluginDocumentSymbol[];
};
export type PluginFoldingRange = { from: number; to: number; kind?: "comment" | "imports" | "region" };
type PluginSemanticToken = { from: number; to?: number; length?: number; type: string; modifiers?: string[] };
export type PluginDiagnostic = {
  severity?: "error" | "warning" | "info" | "hint";
  message: string;
  from: number;
  to: number;
  code?: string;
  source?: string;
};
export type PluginLanguageDefinition = {
  id: string;
  name: string;
  extensions?: string[];
  filenames?: string[];
  aliases?: string[];
  monarch?: PluginMonarchLanguage;
  configuration?: PluginLanguageConfiguration;
};
export type PluginLanguageContribution = PluginLanguageDefinition & { pluginId: string; pluginName: string };
type PluginCompletionProvider = {
  provideCompletionItems: (context: { path: string; language: string; text: string; offset: number; line: string; from: number; to: number }) => PluginCompletionItem[] | Promise<PluginCompletionItem[]>;
  resolveCompletionItem?: (item: PluginCompletionItem) => PluginCompletionItem | Promise<PluginCompletionItem>;
};
type PluginHoverProvider = {
  provideHover: (context: { path: string; language: string; text: string; offset: number; line: string }) => unknown;
};
type PluginLocationProvider = {
  provideLocations: (context: { path: string; language: string; text: string; offset: number; word: string; newName?: string }) => unknown;
  provideRename?: (context: { path: string; language: string; text: string; offset: number; word: string; newName: string }) => unknown;
};
type PluginRangeProvider = {
  provideRanges: (context: { path: string; language: string; text: string; offset: number }) => unknown;
};
type PluginFormattingProvider = {
  provideFormatting: (document: { path: string; language: string; text: string; range?: PluginRange }) => string | Promise<string>;
};
type PluginFoldingProvider = {
  provideFoldingRanges?: (context: { path: string; language: string; text: string }) => PluginFoldingRange[] | Promise<PluginFoldingRange[]>;
  provideFoldingRange?: (context: { path: string; language: string; text: string; line: number }) => PluginRange | null;
};
type PluginSemanticTokensProvider = {
  provideRanges: (context: { path: string; language: string; text: string; offset: number }) => PluginSemanticToken[] | Promise<PluginSemanticToken[]>;
};
type PluginSemanticTokensOptions = {
  legend?: { tokenTypes: string[]; tokenModifiers: string[] };
};
export type PluginDiagnosticsCollection = {
  set: (uri: string, items: PluginDiagnostic[]) => void;
  delete: (uri: string) => void;
  clear: () => void;
  dispose: () => void;
};
export type PluginOutputChannel = {
  append: (text: string) => void;
  appendLine: (text: string) => void;
  show: () => void;
  clear: () => void;
  dispose: () => void;
  readonly id: string;
};
const pluginOutputBufferLimit = 100_000;
export type PluginProcessHandle = {
  id: string;
  write: (data: string | Uint8Array) => Promise<void>;
  closeStdin: () => Promise<void>;
  onStdout: (handler: (chunk: string) => void) => () => void;
  onStderr: (handler: (chunk: string) => void) => () => void;
  onExit: (handler: (event: { code: number | null; signal: string | null }) => void) => () => void;
  onError: (handler: (error: string) => void) => () => void;
  stop: (options?: { timeoutMs?: number }) => Promise<void>;
};
export type PluginLanguageServerHandle = PluginProcessHandle & {
  request: (method: string, params?: unknown, timeoutMs?: number) => Promise<unknown>;
  notify: (method: string, params?: unknown) => Promise<void>;
  onNotification: (handler: (method: string, params: unknown) => void) => () => void;
  onRequest: (handler: (method: string, params: unknown) => unknown) => () => void;
  shutdown: () => Promise<void>;
};
export type PluginSocketHandle = {
  write: (bytes: Uint8Array) => Promise<void>;
  onData: (handler: (bytes: Uint8Array) => void) => () => void;
  onError: (handler: (error: string) => void) => () => void;
  onClose: (handler: () => void) => () => void;
  close: () => Promise<void>;
};
type PluginWebSocketHandle = {
  send: (data: string | Uint8Array) => void;
  close: (code?: number, reason?: string) => void;
  onMessage: (handler: (data: string | Uint8Array) => void) => () => void;
  onError: (handler: (error: string) => void) => () => void;
  onClose: (handler: (event: { code: number; reason: string }) => void) => () => void;
};
type PluginMcpServerDefinition = {
  type?: "stdio" | "http";
  command?: string;
  executable?: string;
  args?: string[];
  url?: string;
  cwd?: string;
  env?: Record<string, string>;
};
export type PluginMcpServerHandle = PluginDisposable & {
  id: string;
  serverInfo: unknown;
  capabilities: Record<string, unknown>;
  call: (method: string, params?: unknown) => Promise<unknown>;
};

type PluginApi = {
  plugin: { id: string; name: string; version: string };
  workspace: string;
  platform: "windows" | "linux" | "macos";
  invoke: (command: string, args?: Record<string, unknown>) => Promise<unknown>;
  openUrl: (url: string) => Promise<void>;
  openPreview: (url?: string) => void;
  openTerminal: (command?: string) => void;
  notify: (message: string) => void;
  supports: (capability: string) => boolean;
  disposables: { add: <T>(resource: T) => () => void };
  lifecycle: {
    onDeactivate: (handler: () => void | Promise<void>) => () => void;
    onShutdown: (handler: () => void | Promise<void>) => () => void;
  };
  timers: {
    setTimeout: (handler: () => void, delay: number) => number;
    setInterval: (handler: () => void, interval: number) => number;
    clearTimeout: (id: number) => void;
    clearInterval: (id: number) => void;
  };
  workers: { create: (scriptPath: string) => Worker };
  monaco: { load: () => Promise<typeof Monaco> };
  app: {
    getState: () => PluginAppSnapshot;
    openWorkspace: (path?: string) => Promise<void>;
    openSettings: () => void;
    openGithub: () => void;
    openPlugins: () => void;
    openPanel: (id: string) => void;
    openAgents: (target?: string | PluginAgentsTarget) => Promise<string | void>;
    views: () => Record<PluginAppView, boolean>;
    setView: (view: PluginAppView, open?: boolean) => void;
    creationGuide: (kind: PluginCreationKind) => Promise<string>;
    setTitle: (title: string) => void;
  };
  agents: PluginAgentsApi;
  speech: PluginSpeechApi;
  files: {
    list: (path?: string) => Promise<{ path: string; name: string; kind: "file" | "directory" }[]>;
    listRecursive: (path?: string, options?: { exclude?: string[]; maxDepth?: number; maxResults?: number }) => Promise<{ path: string; name: string; kind: "file" | "directory" }[]>;
    watch: (pattern: string, handler: (event: { kind: string; path: string }) => void, options?: { ignore?: string[] }) => () => void;
    find: (pattern: string, options?: { exclude?: string[]; maxResults?: number }) => Promise<string[]>;
    searchText: (query: string | RegExp, options?: { exclude?: string[]; maxResults?: number; include?: string }) => Promise<{ path: string; line: number; column: number; preview: string }[]>;
    read: (path: string) => Promise<string>;
    readBytes: (path: string) => Promise<Uint8Array>;
    write: (path: string, content: string) => Promise<void>;
    writeBytes: (path: string, bytes: Uint8Array) => Promise<void>;
    writeAtomic: (path: string, content: string) => Promise<void>;
    openReadStream: (path: string) => Promise<{ read: (size?: number) => Promise<Uint8Array | null>; close: () => Promise<void> }>;
    openWriteStream: (path: string) => Promise<{ write: (bytes: Uint8Array) => Promise<void>; close: () => Promise<void> }>;
    stat: (path: string) => Promise<{ isFile: boolean; isDirectory: boolean; isSymlink: boolean; size: number; mtime: number | null; atime: number | null; birthtime: number | null }>;
    exists: (path: string) => Promise<boolean>;
    create: (path: string, content?: string) => Promise<void>;
    createDirectory: (path: string) => Promise<void>;
    delete: (path: string) => Promise<void>;
    rename: (path: string, nextPath: string) => Promise<void>;
    copy: (path: string, destination: string) => Promise<void>;
    move: (source: string, destination: string, options?: { overwrite?: boolean }) => Promise<void>;
    trash: (path: string) => Promise<void>;
    open: (path: string) => Promise<void>;
    refresh: () => Promise<void>;
    registerProvider: (scheme: string, provider: { read: (path: string) => Promise<Uint8Array>; write?: (path: string, bytes: Uint8Array) => Promise<void>; list?: (path: string) => Promise<{ name: string; kind: "file" | "directory" }[]> }) => () => void;
    registerIcon: (options: { extensions?: string[]; filenames?: string[]; icon?: string; svg?: string }) => () => void;
  };
  paths: {
    join: (...parts: string[]) => string;
    resolve: (...parts: string[]) => string;
    relative: (from: string, to: string) => string;
    toUri: (path: string) => string;
    fromUri: (uri: string) => string;
    basename: (path: string) => string;
    dirname: (path: string) => string;
    extname: (path: string) => string;
    normalize: (path: string) => string;
  };
  editor: {
    getActive: () => PluginEditorSnapshot | null;
    getContext: (path?: string) => PluginEditorContext | null;
    getLastActive: () => PluginEditorContext | null;
    getLanguage: (path?: string) => string | null;
    getCursor: (path?: string) => PluginPosition | null;
    getSelections: (path?: string) => PluginRange[];
    getVisibleRanges: (path?: string) => PluginRange[];
    getText: (path?: string) => string | null;
    setText: (text: string, path?: string) => void;
    insertText: (text: string, path?: string) => void;
    getSelection: (path?: string) => { from: number; to: number } | null;
    setSelection: (from: number, to?: number, path?: string) => void;
    replaceRange: (range: PluginRange, text: string, path?: string) => void;
    applyEdits: (edits: PluginEdit[], path?: string, expectedVersion?: number) => void;
    applyWorkspaceEdit: (edit: PluginWorkspaceEdit) => Promise<void>;
    insertSnippet: (snippet: string, range?: PluginRange, path?: string) => void;
    revealRange: (range: PluginRange, path?: string) => void;
    openAt: (path: string, line: number, column?: number) => Promise<void>;
    setLanguage: (languageId: string, path?: string) => void;
    registerDecorationType: (options: { className?: string; style?: string; gutter?: boolean }) => string;
    setDecorations: (type: string, ranges: PluginRange[], path?: string) => void;
    openDiff: (leftUri: string, rightUri: string, title?: string) => Promise<void>;
    registerContentProvider: (scheme: string, provider: { read: (uri: string) => string | Promise<string>; write?: (uri: string, content: string) => void | Promise<void> }) => () => void;
    registerCustomEditor: (filePattern: string, provider: { mount: (container: HTMLElement, context: { path: string; read: () => Promise<string> }) => void | (() => void) }) => () => void;
    onWillSave: (handler: (event: { path: string; content: string }) => string | void | Promise<string | void>) => () => void;
    onActiveChanged: (handler: (context: PluginEditorContext | null) => void) => () => void;
    onContextChanged: (handler: (context: PluginEditorContext | null) => void) => () => void;
    onSelectionChanged: (handler: (context: PluginEditorContext | null) => void) => () => void;
    onDocumentOpened: (handler: (event: { path: string; name: string }) => void) => () => void;
    onDocumentClosed: (handler: (event: { path: string }) => void) => () => void;
    onDocumentChanged: (handler: (event: { path: string; content: string; version: number }) => void) => () => void;
    onDocumentSaved: (handler: (event: { path: string; content: string }) => void) => () => void;
    focus: (path?: string) => void;
    open: (path: string) => Promise<void>;
    save: (path?: string) => Promise<boolean>;
    saveAll: () => Promise<number>;
    format: (path?: string) => Promise<void>;
    close: (path?: string) => Promise<boolean>;
    split: (direction?: "right" | "down") => void;
  };
  languages: {
    register: (definition: PluginLanguageDefinition) => () => void;
    registerCompletionProvider: (selector: PluginLanguageSelector, provider: PluginCompletionProvider) => () => void;
    registerHoverProvider: (selector: PluginLanguageSelector, provider: PluginHoverProvider) => () => void;
    registerDefinitionProvider: (selector: PluginLanguageSelector, provider: PluginLocationProvider) => () => void;
    registerReferenceProvider: (selector: PluginLanguageSelector, provider: PluginLocationProvider) => () => void;
    registerRenameProvider: (selector: PluginLanguageSelector, provider: PluginLocationProvider) => () => void;
    registerFormattingProvider: (selector: PluginLanguageSelector, provider: PluginFormattingProvider) => () => void;
    registerCodeActionProvider: (selector: PluginLanguageSelector, provider: PluginRangeProvider) => () => void;
    registerCodeLensProvider: (selector: PluginLanguageSelector, provider: PluginRangeProvider) => () => void;
    registerInlayHintsProvider: (selector: PluginLanguageSelector, provider: PluginRangeProvider) => () => void;
    registerSignatureHelpProvider: (selector: PluginLanguageSelector, provider: PluginRangeProvider) => () => void;
    registerDocumentSymbolProvider: (selector: PluginLanguageSelector, provider: PluginRangeProvider) => () => void;
    registerWorkspaceSymbolProvider: (provider: PluginLocationProvider) => () => void;
    registerSemanticTokensProvider: (selector: PluginLanguageSelector, provider: PluginSemanticTokensProvider, options?: PluginSemanticTokensOptions) => () => void;
    registerFoldingProvider: (selector: PluginLanguageSelector, provider: PluginFoldingProvider) => () => void;
    registerSelectionRangeProvider: (selector: PluginLanguageSelector, provider: PluginRangeProvider) => () => void;
    startServer: (options: { command: string; args?: string[]; cwd?: string; env?: Record<string, string>; language?: string; initializationOptions?: unknown }) => Promise<PluginLanguageServerHandle>;
  };
  diagnostics: { createCollection: (name: string) => PluginDiagnosticsCollection };
  terminal: {
    open: (command?: string) => string | null;
    list: () => { id: string; title: string; cwd: string }[];
    write: (id: string, data: string) => Promise<void>;
    resize: (id: string, cols: number, rows: number) => Promise<void>;
    close: (id: string) => Promise<void>;
  };
  settings: { get: () => AppSettings; update: (patch: Partial<AppSettings>) => void; describe: () => PluginSettingDescription[] };
  themes: {
    list: () => { id: string; name: string }[];
    set: (id: string) => boolean;
    install: (theme: unknown, options?: PluginInstallOptions) => Promise<string>;
    installAppTheme: (theme: { manifest: unknown; css?: string }, options?: PluginInstallOptions) => Promise<string>;
    getColors: () => Record<string, string>;
    onChanged: (handler: (theme: ThemeDefinition) => void) => () => void;
  };
  dialogs: {
    openFile: (options?: { multiple?: boolean; filters?: { name: string; extensions: string[] }[] }) => Promise<string | string[] | null>;
    openFolder: () => Promise<string | null>;
    saveFile: (options?: { defaultPath?: string; filters?: { name: string; extensions: string[] }[] }) => Promise<string | null>;
  };
  clipboard: { readText: () => Promise<string>; writeText: (text: string) => Promise<void>; writeHtml: (html: string, fallbackText?: string) => Promise<void> };
  window: {
    minimize: () => Promise<void>;
    toggleMaximize: () => Promise<void>;
    close: () => Promise<void>;
    setSize: (width: number, height: number) => Promise<void>;
    setFullscreen: (fullscreen: boolean) => Promise<void>;
    setAlwaysOnTop: (alwaysOnTop: boolean) => Promise<void>;
    center: () => Promise<void>;
    isFocused: () => Promise<boolean>;
    onFocusChanged: (handler: (focused: boolean) => void) => () => void;
    getVisibility: () => { visible: boolean; minimized: boolean; hidden: boolean };
    onVisibilityChanged: (handler: (visibility: { visible: boolean; minimized: boolean; hidden: boolean }) => void) => () => void;
    getIdleTime: () => number;
  };
  ui: {
    notify: (message: string) => void;
    confirm: (message: string) => boolean;
    prompt: (message: string, defaultValue?: string) => string | null;
    registerAction: (action: PluginActionDefinition) => void;
    registerGroup: (group: PluginToolbarGroupDefinition) => void;
    updateAction: (id: string, changes: Partial<Omit<PluginActionDefinition, "id">>) => void;
    registerContextMenuItem: (item: PluginContextMenuDefinition) => void;
    registerMenuItem: (menu: string, item: PluginContextMenuDefinition & { when?: string; group?: string }) => () => void;
    registerStatusItem: (item: PluginStatusItemDefinition) => void;
    updateStatusItem: (id: string, changes: Partial<Omit<PluginStatusItemDefinition, "id">>) => void;
    registerCommand: (command: PluginCommandDefinition) => void;
    registerPanel: (panel: PluginPanelDefinition) => void;
    registerSidebarView: (options: PluginPanelDefinition & { icon?: string; order?: number }) => () => void;
    registerBottomView: (options: PluginPanelDefinition & { icon?: string; order?: number }) => () => void;
    registerTreeView: (options: { id: string; title: string; getChildren: (element?: unknown) => unknown[] | Promise<unknown[]>; onSelect?: (element: unknown) => void; icon?: string }) => () => void;
    registerCustomTab: (options: PluginPanelDefinition & { icon?: string }) => () => void;
    setViewBadge: (viewId: string, badge?: string | number | null) => void;
    showQuickPick: (items: { label: string; description?: string; detail?: string; value?: unknown }[], options?: { placeHolder?: string; canPickMany?: boolean }) => Promise<unknown | unknown[] | null>;
    showInputBox: (options?: { prompt?: string; value?: string; password?: boolean; placeHolder?: string; validate?: (value: string) => string | null | undefined }) => Promise<string | null>;
    showProgress: <T>(options: { title: string; cancellable?: boolean }, task: (report: (message: string, increment?: number) => void) => T | Promise<T>) => Promise<T>;
    showNotification: (message: string, options?: { severity?: "info" | "warning" | "error"; actions?: { label: string; run: () => void }[]; progress?: boolean }) => string;
    createOutputChannel: (name: string) => PluginOutputChannel;
    setContext: (key: string, value: unknown) => void;
    focusView: (id: string) => void;
    closeView: (id: string) => void;
    addStyles: (css: string) => () => void;
    controls: PluginControlsApi;
  };
  commands: {
    list: () => { id: string; title: string; description?: string; pluginName: string }[];
    execute: (id: string) => Promise<void>;
    onExecuted: (handler: (event: { id: string; pluginId: string; success: boolean }) => void) => () => void;
  };
  keybindings: {
    register: (commandId: string, shortcut: string, condition?: string) => () => void;
    unregister: (commandId: string, shortcut: string) => void;
    matches: (event: KeyboardEvent, shortcut: string) => boolean;
    releases: (event: KeyboardEvent, shortcut: string) => boolean;
    format: (shortcut: string) => string;
  };
  events: {
    on: (event: string, listener: (payload: unknown) => void) => () => void;
    emit: (event: string, payload?: unknown) => void;
  };
  storage: {
    get: <T = unknown>(key: string, fallback?: T) => T;
    set: (key: string, value: unknown) => void;
    remove: (key: string) => void;
    clear: () => void;
    workspace: {
      get: <T = unknown>(key: string, fallback?: T) => T;
      set: (key: string, value: unknown) => void;
      remove: (key: string) => void;
      clear: () => void;
    };
  };
  configuration: {
    register: (schema: PluginConfigurationSchema) => () => void;
    get: <T = unknown>(key: string, fallback?: T) => T;
    update: (key: string, value: unknown, scope?: "global" | "workspace") => void;
    onChanged: (handler: (event: { key: string; value: unknown }) => void) => () => void;
  };
  secrets: {
    get: (key: string) => Promise<string | null>;
    set: (key: string, value: string) => Promise<void>;
    delete: (key: string) => Promise<void>;
  };
  workspaceFolders: {
    get: () => Promise<{ path: string; name: string; index: number }[]>;
    onChanged: (handler: (folders: { path: string; name: string; index: number }[]) => void) => () => void;
  };
  workspaceTrust: {
    isTrusted: () => boolean;
    onChanged: (handler: (trusted: boolean) => void) => () => void;
  };
  icons: {
    register: (name: string, svg: string) => () => void;
    unregister: (name: string) => void;
    get: (name: string) => string | null;
  };
  assets: {
    url: (relativePath: string) => Promise<string>;
    readText: (relativePath: string) => Promise<string>;
    readBytes: (relativePath: string) => Promise<Uint8Array>;
    resolvePath: (relativePath: string) => Promise<string>;
  };
  plugins: {
    list: () => { id: string; name: string; version: string; description: string; enabled: boolean; builtin: boolean }[];
    get: (id: string) => { id: string; name: string; version: string; description: string; enabled: boolean; builtin: boolean } | null;
    whenAvailable: (id: string) => Promise<void>;
    onChanged: (handler: () => void) => () => void;
    setEnabled: (id: string, enabled: boolean) => Promise<void>;
    install: (plugin: { files: Record<string, string> }) => Promise<{ id: string; name: string } | null>;
  };
  services: {
    register: (name: string, implementation: unknown) => () => void;
    get: (name: string) => unknown;
    whenAvailable: (name: string) => Promise<unknown>;
  };
  process: {
    isRunning: (names: string[]) => Promise<boolean>;
    spawn: (executable: string, args?: string[], options?: { cwd?: string; env?: Record<string, string> }) => Promise<PluginProcessHandle>;
    which: (executable: string) => Promise<string | null>;
    exec: (executable: string, args?: string[], options?: { cwd?: string; env?: Record<string, string>; timeoutMs?: number }) => Promise<{ stdout: string; stderr: string; code: number | null; signal: string | null }>;
  };
  pty: {
    spawn: (executable: string, args?: string[], options?: { cwd?: string; env?: Record<string, string> }) => Promise<PluginProcessHandle>;
  };
  ipc: {
    connectUnix: (path: string, options?: { timeoutMs?: number }) => Promise<PluginSocketHandle>;
    connectPipe: (name: string, options?: { timeoutMs?: number }) => Promise<PluginSocketHandle>;
  };
  net: {
    fetch: (url: string, options?: RequestInit & { timeoutMs?: number }) => Promise<Response>;
    connectTcp: (host: string, port: number, options?: { timeoutMs?: number }) => Promise<PluginSocketHandle>;
    listenHttp: (handler: (request: { method: string; url: string; headers: Record<string, string>; body: Uint8Array }) => Promise<{ status?: number; headers?: Record<string, string>; body?: string | Uint8Array }>, options?: { port?: number; host?: string }) => Promise<{ url: string; close: () => Promise<void> }>;
    connectWebSocket: (url: string, options?: { protocols?: string | string[] }) => Promise<PluginWebSocketHandle>;
    connectEventSource: (url: string, options?: { reconnect?: boolean }) => { onMessage: (handler: (event: { data: string; event: string; id: string }) => void) => () => void; onError: (handler: (error: string) => void) => () => void; close: () => void };
    download: (url: string, destination: string, options?: { onProgress?: (received: number, total: number | null) => void; signal?: AbortSignal }) => Promise<{ path: string; bytes: number }>;
    isOnline: () => boolean;
    onOnlineChanged: (handler: (online: boolean) => void) => () => void;
  };
  git: {
    getRepositories: () => Promise<string[]>;
    getStatus: (repository?: string) => Promise<unknown>;
    getBranch: (repository?: string) => Promise<unknown>;
    getDiff: (repository?: string, path?: string, options?: { staged?: boolean }) => Promise<string>;
    onChanged: (repository: string, handler: () => void) => () => void;
  };
  tasks: {
    registerProvider: (type: string, provider: { provideTasks: () => unknown[] | Promise<unknown[]>; resolveTask?: (task: unknown) => unknown }) => () => void;
    run: (task: unknown) => Promise<{ id: string; stop: () => Promise<void>; onExit: (handler: (event: { code: number | null }) => void) => () => void }>;
    onStarted: (handler: (event: { id: string; task: unknown }) => void) => () => void;
    onFinished: (handler: (event: { id: string; code: number | null }) => void) => () => void;
  };
  tests: { createController: (id: string, label: string) => { id: string; label: string; setItems: (items: unknown[]) => void; reportResult: (item: unknown) => void; dispose: () => void } };
  debug: {
    registerAdapter: (type: string, factory: PluginDebugAdapterFactory) => () => void;
    start: (configuration: unknown) => Promise<{ id: string; stop: () => Promise<void> }>;
    stop: (sessionId: string) => Promise<void>;
    getActiveSession: () => unknown;
    onSessionChanged: (handler: (session: unknown) => void) => () => void;
  };
  auth: {
    registerProvider: (id: string, provider: { getSessions?: (scopes: string[]) => unknown; createSession?: (scopes: string[]) => unknown; removeSession?: (sessionId: string) => unknown }) => () => void;
    getSession: (providerId: string, scopes: string[], options?: { createIfNone?: boolean }) => Promise<unknown>;
  };
  links: {
    registerUriHandler: (handler: (uri: string) => void) => () => void;
    createCallbackUrl: (path: string) => string;
  };
  mcp: {
    registerServer: (id: string, definition: PluginMcpServerDefinition) => () => void;
    unregisterServer: (id: string) => void;
    listServers: () => unknown[];
    getServer: (id: string) => unknown;
    connect: (id: string, options?: { timeoutMs?: number }) => Promise<PluginMcpServerHandle>;
    disconnect: (id: string) => Promise<void>;
    restart: (id: string) => Promise<PluginMcpServerHandle>;
    getCapabilities: (id: string) => Record<string, unknown> | null;
    onServerChanged: (handler: (event: { id: string; state: string; error?: string }) => void) => () => void;
    onLog: (handler: (event: { serverId: string; level: string; message: string }) => void) => () => void;
    setLogLevel: (serverId: string, level: string) => Promise<void>;
    ping: (serverId: string, options?: { timeoutMs?: number }) => Promise<boolean>;
    listTools: (serverId: string, options?: { cursor?: string }) => Promise<unknown>;
    callTool: (serverId: string, name: string, args?: Record<string, unknown>, options?: { timeoutMs?: number }) => Promise<unknown>;
    onToolsChanged: (serverId: string, handler: () => void) => () => void;
    listResources: (serverId: string, options?: { cursor?: string }) => Promise<unknown>;
    listResourceTemplates: (serverId: string, options?: { cursor?: string }) => Promise<unknown>;
    readResource: (serverId: string, uri: string) => Promise<unknown>;
    subscribeResource: (serverId: string, uri: string, handler: () => void) => () => void;
    onResourcesChanged: (serverId: string, handler: () => void) => () => void;
    listPrompts: (serverId: string, options?: { cursor?: string }) => Promise<unknown>;
    getPrompt: (serverId: string, name: string, args?: Record<string, string>) => Promise<unknown>;
    onPromptsChanged: (serverId: string, handler: () => void) => () => void;
    complete: (serverId: string, reference: unknown, argument: unknown) => Promise<unknown>;
    setRoots: (serverId: string, roots: { uri: string; name?: string }[]) => Promise<void>;
    onSamplingRequest: (handler: (request: unknown) => unknown) => () => void;
    onElicitationRequest: (handler: (request: unknown) => unknown) => () => void;
    onAuthorizationRequired: (handler: (request: unknown) => unknown) => () => void;
    exposeTool: (definition: unknown, handler: unknown) => () => void;
    exposeResource: (definition: unknown, handler: unknown) => () => void;
    exposeResourceTemplate: (definition: unknown, handler: unknown) => () => void;
    exposePrompt: (definition: unknown, handler: unknown) => () => void;
    notifyResourceChanged: (uri: string) => void;
    getExposure: () => unknown;
    onExposureChanged: (handler: () => void) => () => void;
  };
  localServer: {
    start: (root: string, entry?: string) => Promise<{ root: string; url: string }>;
    stop: () => Promise<boolean>;
  };
  registerAction: (action: PluginActionDefinition) => void;
  registerGroup: (group: PluginToolbarGroupDefinition) => void;
  registerContextMenuItem: (item: PluginContextMenuDefinition) => void;
};

const ARC_COMMAND_PREFIX = "arc:";

/** Settings with their labels from the Settings panel index, current values, and theme choices. */
export function describeSettings(host: Pick<PluginHostActions, "getAppState" | "getThemes" | "getAppThemes">): PluginSettingDescription[] {
  const settings = host.getAppState().settings;
  const themeOptions = { selectedTheme: host.getThemes(), appTheme: host.getAppThemes() };
  return SETTINGS_INDEX.filter((entry) => entry.id in settings).map(({ id, label, description, section }) => {
    const entry: PluginSettingDescription = { id, label, description, section, value: settings[id as keyof AppSettings] };
    if (id === "selectedTheme" || id === "appTheme") entry.options = themeOptions[id];
    return entry;
  });
}

type PluginHostActions = {
  getAppState: () => PluginAppSnapshot;
  getThemes: () => { id: string; name: string }[];
  getAppThemes: () => { id: string; name: string }[];
  installTheme: (theme: unknown, options?: PluginInstallOptions) => Promise<string>;
  installAppTheme: (manifest: unknown, css: string, options?: PluginInstallOptions) => Promise<string>;
  getAppCommands: () => PluginCommandDefinition[];
  getViews: () => Record<PluginAppView, boolean>;
  setView: (view: PluginAppView, open?: boolean) => void;
  openWorkspace: (path?: string) => Promise<void>;
  openSettings: () => void;
  openGithub: () => void;
  openPlugins: () => void;
  openPreview: (url?: string) => void;
  openPluginPanel: (id: string) => void;
  openAgents: (target?: PluginAgentsTarget) => Promise<string | void>;
  setTitle: (title: string) => void;
  updateSettings: (patch: Partial<AppSettings>) => void;
  setTheme: (id: string) => boolean;
  refreshWorkspace: () => Promise<void>;
  openFile: (path: string) => Promise<void>;
  deleteFile: (path: string) => Promise<void>;
  renameFile: (path: string, name: string) => Promise<void>;
  saveFile: (path: string) => Promise<boolean>;
  saveAll: () => Promise<number>;
  formatFile: (path: string) => Promise<void>;
  closeEditor: (path?: string) => Promise<boolean>;
  splitEditor: (direction: "right" | "down") => void;
  getEditor: (path?: string) => Monaco.editor.IStandaloneCodeEditor | null;
  getEditorSnapshot: (path?: string) => PluginEditorSnapshot | null;
  getEditorContext: (path?: string) => PluginEditorContext | null;
  getLastActiveContext: () => PluginEditorContext | null;
  setEditorLanguage: (path: string, languageId: string) => void;
  setEditorText: (path: string, text: string) => void;
  closePluginPanel: (id: string) => void;
  getWorkspaceFolders: () => { path: string; name: string; index: number }[];
  isWorkspaceTrusted: () => boolean;
  getGitStatus: () => Promise<unknown>;
  getGitBranch: () => Promise<unknown>;
  getGitDiff: (path?: string, staged?: boolean) => Promise<string>;
  getTerminals: () => { id: string; title: string; cwd: string }[];
  openTerminal: (command?: string) => string | null;
  writeTerminal: (id: string, data: string) => Promise<void>;
  resizeTerminal: (id: string, cols: number, rows: number) => Promise<void>;
  closeTerminal: (id: string) => Promise<void>;
};

export type ActivePlugin = {
  source: string;
  url: string;
  moduleUrls?: string[];
  active: boolean;
  cleanup?: () => void;
  disposables: (() => void)[];
  deactivateHandlers: (() => void | Promise<void>)[];
  shutdownHandlers: (() => void | Promise<void>)[];
  timers: Set<number>;
  workers: Set<Worker>;
  contexts: Map<string, unknown>;
};

const pluginStyleHandlers = new Map<string, (css: string) => void>();
const pluginStyleGlobal = globalThis as typeof globalThis & {
  __arcPluginStyle?: (token: string, css: string) => void;
};
pluginStyleGlobal.__arcPluginStyle = (token, css) => {
  pluginStyleHandlers.get(token)?.(css);
};

/** Stops everything a plugin started. Plugin errors are swallowed so one plugin cannot block the others. */
export function teardownActivePlugin(active: ActivePlugin, { shutdown }: { shutdown: boolean }) {
  active.active = false;
  active.timers.forEach((timer) => { window.clearTimeout(timer); window.clearInterval(timer); });
  active.timers.clear();
  active.workers.forEach((worker) => worker.terminate());
  active.workers.clear();
  const handlers = shutdown ? [...active.shutdownHandlers, ...active.deactivateHandlers] : active.deactivateHandlers;
  for (const handler of handlers) {
    try { void handler(); } catch { /* ignore */ }
  }
  active.disposables.forEach((dispose) => { try { dispose(); } catch { /* ignore */ } });
  try { active.cleanup?.(); } catch { /* ignore */ }
  if (active.url) URL.revokeObjectURL(active.url);
  active.moduleUrls?.forEach((url) => URL.revokeObjectURL(url));
}

type Contributions = {
  actions: PluginToolbarAction[];
  toolbarGroups: PluginToolbarGroup[];
  contextMenuItems: PluginContextMenuItem[];
  commands: PluginCommand[];
  statusItems: PluginStatusItem[];
  panels: PluginPanelContribution[];
  languages: PluginLanguageContribution[];
  keybindings: PluginKeybinding[];
  debugAdapters: PluginDebugAdapterContribution[];
};

type ContributionKind = keyof Contributions;
type ContributionEntry = Contributions[ContributionKind][number];

const EMPTY_CONTRIBUTIONS: Contributions = {
  actions: [],
  toolbarGroups: [],
  contextMenuItems: [],
  commands: [],
  statusItems: [],
  panels: [],
  languages: [],
  keybindings: [],
  debugAdapters: [],
};

type ContributionAction =
  | { type: "set"; kind: ContributionKind; update: (current: ContributionEntry[]) => ContributionEntry[] }
  | { type: "removePlugin"; pluginId: string };

function contributionsReducer(state: Contributions, action: ContributionAction): Contributions {
  if (action.type === "removePlugin") {
    const next = { ...state };
    for (const kind of Object.keys(state) as ContributionKind[]) {
      const entries = state[kind] as ContributionEntry[];
      (next as Record<ContributionKind, ContributionEntry[]>)[kind] = entries.filter((entry) => entry.pluginId !== action.pluginId);
    }
    return next;
  }
  return {
    ...state,
    [action.kind]: action.update(state[action.kind]),
  };
}

type PluginModule = {
  activate: (api: PluginApi) => void | (() => void) | Promise<void | (() => void)>;
};

function readDisabledIds(): Set<string> {
  try {
    const values: unknown = JSON.parse(localStorage.getItem(disabledStorageKey) ?? "[]");
    return new Set(Array.isArray(values) ? values.filter((value): value is string => typeof value === "string") : []);
  } catch {
    return new Set();
  }
}

type MarketplaceVersions = Record<string, string>;

function readMarketplaceVersions(): MarketplaceVersions {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(marketplaceStorageKey) ?? "{}");
    if (!value || typeof value !== "object" || Array.isArray(value)) return {};
    const records: MarketplaceVersions = {};
    for (const [id, version] of Object.entries(value)) {
      if (/^[a-z0-9][a-z0-9._-]{1,63}$/.test(id) && typeof version === "string" && version.trim()) {
        records[id] = version;
      }
    }
    // eslint-disable-next-line quality/no-known-value-widening -- Marketplace keys are arbitrary plugin IDs.
    return records;
  } catch {
    return {};
  }
}

function writeMarketplaceVersions(records: Record<string, string>): void {
  localStorage.setItem(marketplaceStorageKey, JSON.stringify(records));
}

function parseManifest(value: unknown, allowBuiltin = false): PluginManifest {
  if (!value || typeof value !== "object") throw new Error("plugin.json must contain a JSON object.");
  const manifest = value as Record<string, unknown>;
  if (typeof manifest.id !== "string" || !/^[a-z0-9][a-z0-9._-]{1,63}$/.test(manifest.id)) {
    throw new Error("Plugin ID must use 2–64 lowercase letters, numbers, dots, underscores, or hyphens.");
  }
  if (!allowBuiltin && builtinPackages.some((builtin) => builtin.manifest.id === manifest.id)) {
    throw new Error("Plugin ID is reserved by a built-in plugin.");
  }
  if (typeof manifest.name !== "string" || !manifest.name.trim()) throw new Error("Plugin name is required.");
  if (typeof manifest.version !== "string" || !manifest.version.trim()) throw new Error("Plugin version is required.");
  if (typeof manifest.description !== "string") throw new Error("Plugin description is required.");
  if (manifest.main !== "main.js") throw new Error('Plugin entry file must be "main.js".');
  const icon = typeof manifest.icon === "string" ? manifest.icon.trim() : undefined;
  if (icon !== undefined) {
    assertSafePluginFile(icon);
    if (!/\.(svg|png|webp)$/i.test(icon)) throw new Error("Plugin icon must be SVG, PNG, or WebP.");
  }
  const iconGlyph = typeof manifest.iconGlyph === "string" ? manifest.iconGlyph.trim() : undefined;
  if (iconGlyph !== undefined) {
    if (!iconGlyph || Array.from(iconGlyph).length > 8 || /\s/.test(iconGlyph)) {
      throw new Error("Plugin iconGlyph must be 1–8 non-whitespace characters.");
    }
  }
  const iconColor = typeof manifest.iconColor === "string" ? manifest.iconColor.trim() : undefined;
  if (iconColor !== undefined) {
    if (!/^#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(iconColor)) {
      throw new Error("Plugin iconColor must be a hex color.");
    }
    if (iconGlyph === undefined) throw new Error("Plugin iconColor requires iconGlyph.");
  }
  const tags = manifest.tags === undefined
    ? undefined
    : Array.isArray(manifest.tags)
      ? manifest.tags
          .filter((tag): tag is string => typeof tag === "string" && tag.trim().length > 0)
          .map((tag) => tag.trim())
      : (() => { throw new Error("Plugin tags must be an array of strings."); })();
  const manifestEntry: PluginManifest = {
    id: manifest.id,
    name: manifest.name.trim(),
    version: manifest.version.trim(),
    description: manifest.description.trim(),
    main: "main.js",
  };
  if (icon !== undefined) manifestEntry.icon = icon;
  if (iconGlyph !== undefined) manifestEntry.iconGlyph = iconGlyph;
  if (iconColor !== undefined) manifestEntry.iconColor = iconColor;
  if (tags !== undefined) manifestEntry.tags = tags;
  return manifestEntry;
}

const builtinPackages = Object.entries(builtinManifestSources).map(([manifestPath, manifestJson]) => {
  const sourcePath = manifestPath.replace(/plugin\.json$/, "main.js");
  if (typeof builtinPluginSourceLoaders[sourcePath] !== "function") {
    throw new Error(`Built-in plugin is missing main.js: ${manifestPath}`);
  }
  const manifest = parseManifest(JSON.parse(manifestJson), true);
  const iconPath = manifest.icon ? manifestPath.replace(/plugin\.json$/, manifest.icon) : "";
  if (iconPath && typeof builtinIconLoaders[iconPath] !== "function") {
    throw new Error(`Built-in plugin is missing ${manifest.icon}: ${manifestPath}`);
  }
  return { manifest, sourcePath, iconPath, extraFiles: undefined as Record<string, string> | undefined };
});

async function loadBuiltinSource(sourcePath: string): Promise<string> {
  const loader = builtinPluginSourceLoaders[sourcePath];
  if (!loader) throw new Error(`Built-in plugin is missing main.js: ${sourcePath}`);
  return loader();
}

async function loadBuiltinIcon(iconPath: string): Promise<string | undefined> {
  if (!iconPath) return undefined;
  const loader = builtinIconLoaders[iconPath];
  if (!loader) throw new Error(`Built-in plugin is missing icon: ${iconPath}`);
  return loader();
}

function decodeBase64(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1)
    bytes[index] = binary.charCodeAt(index);
  return bytes;
}

const PLUGIN_TRUST_WARNING =
  "Plugins run with full access to your computer, including your files, terminals, and agents. Only install plugins you trust.";

async function confirmPluginInstall(title: string, confirmLabel: string): Promise<boolean> {
  const choice = await showArcDialog({
    title,
    message: PLUGIN_TRUST_WARNING,
    buttons: [
      { label: "Cancel", value: "cancel" },
      { label: confirmLabel, value: "install", primary: true },
    ],
  });
  return choice === "install";
}

export function usePluginRuntime(
  workspace: string,
  notify: (message: string) => void,
  hostActions: PluginHostActions,
) {
  const [plugins, setPlugins] = useState<InstalledPlugin[]>([]);
  const [pluginReloadToken, setPluginReloadToken] = useState(0);
  const [pluginsLoading, setPluginsLoading] = useState(true);
  const reloadPlugins = useCallback(() => {
    setPluginsLoading(true);
    setPluginReloadToken((token) => token + 1);
  }, []);
  const [contributions, dispatchContribution] = useReducer(contributionsReducer, EMPTY_CONTRIBUTIONS);
  const { actions, toolbarGroups, contextMenuItems, commands, statusItems, panels, languages, keybindings, debugAdapters } = contributions;
  const setContribution = <K extends ContributionKind>(kind: K, update: (current: Contributions[K]) => Contributions[K]) => {
    dispatchContribution({ type: "set", kind, update: update as (current: ContributionEntry[]) => ContributionEntry[] });
  };
  const [providerVersion, setProviderVersion] = useState(0);
  const [iconRegistry, setIconRegistry] = useState<Record<string, string>>({});
  const [pluginDirectory, setPluginDirectory] = useState("");
  const pluginDirectoryRef = useRef("");
  const hostActionsRef = useRef(hostActions);
  const workspaceRef = useRef(workspace);
  useLayoutEffect(() => {
    pluginHost.configure({ hostActions, notify, workspace });
  }, [hostActions, notify, workspace]);
  const pluginsRef = useRef<InstalledPlugin[]>([]);
  const languagesRef = useRef<PluginLanguageContribution[]>([]);
  const providerDisposables = useRef<PluginDisposable | null>(null);
  const activeModules = useRef(new Map<string, ActivePlugin>());
  const commandRef = useRef(new Map<string, PluginCommand>());
  useLayoutEffect(() => {
    hostActionsRef.current = hostActions;
    workspaceRef.current = workspace;
    pluginsRef.current = plugins;
    languagesRef.current = languages;
    commandRef.current = new Map(commands.map((command) => [command.id, command]));
  }, [hostActions, workspace, plugins, languages, commands]);
  const pluginsChangedListeners = useRef(new Set<() => void>());
  const toggleTokens = useRef(new Map<string, number>());
  const setEnabledRef = useRef<(id: string, enabled: boolean) => Promise<void>>(async () => undefined);
  const installFromPluginRef = useRef<(files: unknown) => Promise<{ id: string; name: string } | null>>(async () => null);
  const configurationListeners = useRef(new Map<string, Set<(event: { key: string; value: unknown }) => void>>());

  useEffect(() => {
    let disposed = false;
    let opener: Monaco.IDisposable | null = null;
    void getMonaco().then((monaco) => {
      if (disposed) return;
      opener = monaco.editor.registerEditorOpener({
        openCodeEditor: async (_source, resource, selectionOrPosition) => {
          const path = uriToPath(resource.toString());
          if (!path) return false;
          await hostActionsRef.current.openFile(path);
          const editor = pluginHost.hostActions?.getEditor(path);
          const model = editor?.getModel();
          if (editor && model && selectionOrPosition) {
            const position = "startLineNumber" in selectionOrPosition
              ? { lineNumber: selectionOrPosition.startLineNumber, column: selectionOrPosition.startColumn }
              : selectionOrPosition;
            editor.setPosition(position);
            editor.revealPositionInCenter(position);
            editor.focus();
          }
          return true;
        },
      });
    });
    return () => {
      disposed = true;
      opener?.dispose();
    };
  }, []);

  const emitEvent = useCallback((event: string, payload?: unknown) => {
    pluginEventListeners.get(event)?.forEach((listener) => {
      try { listener(payload); } catch (error) { pluginHost.notify(`Plugin event listener failed: ${String(error)}`); }
    });
    window.dispatchEvent(new CustomEvent(`arc:${event}`, { detail: payload }));
  }, []);

  const refreshTimer = useRef<number | null>(null);
  const refreshWaiters = useRef<(() => void)[]>([]);
  const scheduleRefresh = useCallback(() => new Promise<void>((resolve) => {
    refreshWaiters.current.push(resolve);
    if (refreshTimer.current !== null) return;
    refreshTimer.current = window.setTimeout(() => {
      refreshTimer.current = null;
      // eslint-disable-next-line unicorn/consistent-function-scoping
      const finish = () => {
        const waiters = refreshWaiters.current;
        refreshWaiters.current = [];
        waiters.forEach((waiter) => waiter());
      };
      Promise.resolve(hostActionsRef.current.refreshWorkspace()).then(finish, finish);
    }, 40);
  }), []);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const root = await join(await appDataDir(), "plugins");
        await mkdir(root, { recursive: true });
        if (localStorage.getItem(prunedBuiltinsKey) !== "true") {
          for (const id of removedBuiltinPluginIds) {
            await remove(await join(root, id), { recursive: true }).catch(() => undefined);
          }
          localStorage.setItem(prunedBuiltinsKey, "true");
        }
        pluginDirectoryRef.current = root;
        if (!cancelled) setPluginDirectory(root);
        const seedBuiltins = localStorage.getItem(builtinsSeededKey) !== "true";
        for (const builtin of builtinPackages) {
          const folder = await join(root, builtin.manifest.id);
          const source = await loadBuiltinSource(builtin.sourcePath);
          let needsWrite = seedBuiltins;
          if (!needsWrite) {
            try {
              const installed: unknown = JSON.parse(
                await readTextFile(await join(folder, "plugin.json")),
              );
              needsWrite =
                JSON.stringify(installed) !== JSON.stringify(builtin.manifest) ||
                (await readTextFile(await join(folder, "main.js"))) !== source ||
                (!!builtin.manifest.icon && !(await exists(await join(folder, builtin.manifest.icon)))) ||
                !(await hasBuiltinExtraFiles(folder, builtin.extraFiles));
            } catch {
              needsWrite = true;
            }
          }
          if (needsWrite) {
            await writePluginFiles(folder, builtin.manifest, source, await loadBuiltinIcon(builtin.iconPath), builtin.extraFiles);
          }
        }
        if (seedBuiltins) localStorage.setItem(builtinsSeededKey, "true");
        const disabled = readDisabledIds();
        const entries = await readDir(root);
        const loaded: InstalledPlugin[] = [];
        for (const entry of entries) {
          if (!entry.isDirectory) continue;
          try {
            const folder = await join(root, entry.name);
            const manifestPath = await join(folder, "plugin.json");
            const sourcePath = await join(folder, "main.js");
            const parsed: unknown = JSON.parse(await readTextFile(manifestPath));
            const id = parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>).id : undefined;
            const isBuiltin = builtinPackages.some((builtin) => builtin.manifest.id === id);
            const manifest = parseManifest(parsed, isBuiltin);
            if (!(await exists(sourcePath))) throw new Error("Plugin is missing main.js.");
            const enabled = !disabled.has(manifest.id);
            const source = enabled ? await readTextFile(sourcePath) : undefined;
            const plugin: InstalledPlugin = { ...manifest, enabled, builtin: isBuiltin };
            if (source !== undefined) plugin.source = source;
            loaded.push(plugin);
          } catch (error) {
            notify(`Could not load plugin in ${entry.name}: ${String(error)}`);
          }
        }
        if (!cancelled) setPlugins(loaded);
      } catch (error) {
        if (!cancelled) notify(`Could not load plugins: ${String(error)}`);
      } finally {
        if (!cancelled) setPluginsLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [notify, pluginReloadToken]);

  const availableBuiltins = builtinPackages
    .filter((builtin) => !plugins.some((plugin) => plugin.id === builtin.manifest.id))
    .map((builtin) => builtin.manifest);

  useEffect(() => {
    const desired = new Map(plugins.filter((plugin) => plugin.enabled).map((plugin) => [plugin.id, plugin]));
    for (const [id, active] of activeModules.current) {
      const plugin = desired.get(id);
      if (plugin && plugin.source === active.source) continue;
      teardownActivePlugin(active, { shutdown: false });
      activeModules.current.delete(id);
      dispatchContribution({ type: "removePlugin", pluginId: id });
      pluginContextValues.delete(id);
      removePluginLanguageProvidersForPlugin(id);
      setProviderVersion((version) => version + 1);
    }

    for (const plugin of desired.values()) {
      if (activeModules.current.has(plugin.id)) continue;
      const source = plugin.source;
      if (source === undefined) {
        notify(`Could not activate ${plugin.name}: plugin source is not loaded.`);
        continue;
      }
      const styleToken = `${plugin.id}:${Date.now()}:${Math.random().toString(36).slice(2)}`;
      const active: ActivePlugin = {
        source,
        url: "",
        active: true,
        disposables: [],
        deactivateHandlers: [],
        shutdownHandlers: [],
        timers: new Set(),
        workers: new Set(),
        contexts: new Map(),
      };
      pluginStyleHandlers.set(styleToken, (css) => {
        if (!isLive(active, activeModules.current.get(plugin.id))) return;
        if (css.length > 100_000) throw new Error("Plugin stylesheet exceeds 100 KB.");
        const style = document.createElement("style");
        style.dataset.arcPlugin = plugin.id;
        style.textContent = css;
        document.head.append(style);
        track(active, () => style.remove());
      });
      active.disposables.push(() => { pluginStyleHandlers.delete(styleToken); });
      activeModules.current.set(plugin.id, active);
      void (async () => {
        try {
          const pluginRoot = await join(await appDataDir(), "plugins", plugin.id);
          const graph = await loadPluginModuleGraph({
            entryPath: plugin.main,
            entrySource: source,
            readText: async (relativePath) => {
              try {
                return await readTextFile(await join(pluginRoot, ...relativePath.split("/")));
              } catch {
                return null;
              }
            },
            createUrl: (moduleSource) => URL.createObjectURL(new Blob([moduleSource], { type: "text/javascript" })),
            revokeUrl: (url) => URL.revokeObjectURL(url),
            styleToken,
          });
          if (!isLive(active, activeModules.current.get(plugin.id))) {
            URL.revokeObjectURL(graph.entryUrl);
            graph.moduleUrls.forEach((url) => { if (url !== graph.entryUrl) URL.revokeObjectURL(url); });
            return;
          }
          active.url = graph.entryUrl;
          active.moduleUrls = graph.moduleUrls.filter((url) => url !== graph.entryUrl);
          const pluginModule = await import(/* @vite-ignore */ graph.entryUrl) as PluginModule;
          if (!isLive(active, activeModules.current.get(plugin.id))) return;
          if (typeof pluginModule.activate !== "function") throw new Error("main.js must export activate(api).");
          const validateId = (id: string) => {
            if (!/^[a-z0-9][a-z0-9._-]{0,63}$/.test(id)) throw new Error(`Plugin ${plugin.name} registered an invalid contribution ID.`);
          };
          const registerAction = (definition: PluginActionDefinition) => {
            if (!isLive(active, activeModules.current.get(plugin.id))) return;
            validateId(definition.id);
            if (!definition.label.trim() || typeof definition.onClick !== "function") throw new Error(`Plugin ${plugin.name} registered an invalid toolbar action.`);
            const action = { ...definition, id: `${plugin.id}:${definition.id}`, pluginId: plugin.id, pluginName: plugin.name };
            setContribution("actions", (current) => [...current.filter((entry) => entry.id !== action.id), action]);
          };
          const registerGroup = (definition: PluginToolbarGroupDefinition) => {
            if (!isLive(active, activeModules.current.get(plugin.id))) return;
            validateId(definition.id);
            if (!definition.label.trim() || !Array.isArray(definition.items) || definition.items.length === 0) throw new Error(`Plugin ${plugin.name} registered an invalid toolbar group.`);
            const seen = new Set<string>();
            const items: PluginToolbarAction[] = definition.items.map((item) => {
              if (!item || typeof item !== "object" || typeof item.id !== "string") throw new Error(`Plugin ${plugin.name} registered an invalid toolbar group item.`);
              validateId(item.id);
              if (seen.has(item.id)) throw new Error(`Plugin ${plugin.name} registered a duplicate toolbar group item "${item.id}".`);
              seen.add(item.id);
              if (!item.label.trim() || typeof item.onClick !== "function") throw new Error(`Plugin ${plugin.name} registered an invalid toolbar group item.`);
              return { ...item, id: `${plugin.id}:${item.id}`, pluginId: plugin.id, pluginName: plugin.name };
            });
            const group: PluginToolbarGroup = { id: `${plugin.id}:${definition.id}`, label: definition.label, items, pluginId: plugin.id, pluginName: plugin.name };
            setContribution("toolbarGroups", (current) => [...current.filter((entry) => entry.id !== group.id), group]);
          };
          const registerContextMenuItem = (definition: PluginContextMenuDefinition) => {
            if (!isLive(active, activeModules.current.get(plugin.id))) return;
            validateId(definition.id);
            if (!definition.label.trim() || typeof definition.onClick !== "function") throw new Error(`Plugin ${plugin.name} registered an invalid context menu item.`);
            const item = { ...definition, id: `${plugin.id}:${definition.id}`, pluginId: plugin.id, pluginName: plugin.name };
            setContribution("contextMenuItems", (current) => [...current.filter((entry) => entry.id !== item.id), item]);
          };
          const registerCommand = (definition: PluginCommandDefinition) => {
            if (!isLive(active, activeModules.current.get(plugin.id))) return;
            validateId(definition.id);
            if (!definition.title.trim() || typeof definition.run !== "function") throw new Error(`Plugin ${plugin.name} registered an invalid command.`);
            const command = { ...definition, id: `${plugin.id}:${definition.id}`, pluginId: plugin.id, pluginName: plugin.name };
            commandRef.current.set(command.id, command);
            setContribution("commands", (current) => [...current.filter((entry) => entry.id !== command.id), command]);
          };
          const registerStatusItem = (definition: PluginStatusItemDefinition) => {
            if (!isLive(active, activeModules.current.get(plugin.id))) return;
            validateId(definition.id);
            if (!definition.text.trim()) throw new Error(`Plugin ${plugin.name} registered an invalid status item.`);
            const item = { ...definition, id: `${plugin.id}:${definition.id}`, pluginId: plugin.id, pluginName: plugin.name };
            setContribution("statusItems", (current) => [...current.filter((entry) => entry.id !== item.id), item]);
          };
          const registerPanel = (definition: PluginPanelDefinition) => {
            if (!isLive(active, activeModules.current.get(plugin.id))) return;
            validateId(definition.id);
            if (!definition.title.trim() || typeof definition.mount !== "function") throw new Error(`Plugin ${plugin.name} registered an invalid panel.`);
            const panel = { ...definition, id: `${plugin.id}:${definition.id}`, pluginId: plugin.id, pluginName: plugin.name };
            setContribution("panels", (current) => [...current.filter((entry) => entry.id !== panel.id), panel]);
          };
          const registerView = (method: "sidebar" | "bottom" | "customTab") => (definition: PluginPanelDefinition & { icon?: string; order?: number }) => {
            const fullId = `${plugin.id}:${definition.id}`;
            const panelDefinition: PluginPanelDefinition = { id: definition.id, title: definition.title, mount: definition.mount };
            registerPanel(panelDefinition);
            active.contexts.set(`view:${method}:${fullId}`, definition);
            const dispose = () => setContribution("panels", (current) => current.filter((entry) => entry.id !== fullId));
            track(active, dispose);
            return dispose;
          };
          const registerLanguage = (definition: PluginLanguageDefinition) => {
            if (!isLive(active, activeModules.current.get(plugin.id))) return () => undefined;
            if (typeof (definition as { load?: unknown }).load === "function") {
              throw new Error("api.languages.register no longer accepts load(); provide monarch and configuration instead.");
            }
            validateId(definition.id);
            if (!definition.name?.trim() || (!definition.monarch && !definition.configuration)) throw new Error(`Plugin ${plugin.name} registered an invalid language.`);
            const contribution: PluginLanguageContribution = {
              ...definition,
              id: `${plugin.id}:${definition.id}`,
              pluginId: plugin.id,
              pluginName: plugin.name,
            };
            setContribution("languages", (current) => [...current.filter((entry) => entry.id !== contribution.id), contribution]);
            const dispose = () => setContribution("languages", (current) => current.filter((entry) => entry.id !== contribution.id));
            track(active, dispose);
            return dispose;
          };
          const registerProvider = (kind: PluginLanguageProviderKind) => (selector: PluginLanguageSelector, provider: unknown, options?: unknown) => {
            if (!isLive(active, activeModules.current.get(plugin.id))) return () => undefined;
            const entry: PluginLanguageProviderEntry = { kind, selector, provider, options, pluginId: plugin.id };
            addPluginLanguageProvider(entry);
            setProviderVersion((version) => version + 1);
            const dispose = () => {
              removePluginLanguageProvider(entry);
              setProviderVersion((version) => version + 1);
            };
            track(active, dispose);
            return dispose;
          };
          const createCollection = (name: string): PluginDiagnosticsCollection => {
            const diagnostics = new Map<string, PluginDiagnostic[]>();
            const owner = `${plugin.id}:${name}`;
            const apply = async (uri: string) => {
              const monaco = await getMonaco();
              if (!isLive(active, activeModules.current.get(plugin.id))) return;
              const model = pluginDiagnosticModel(monaco, uri);
              if (!model) return;
              monaco.editor.setModelMarkers(model, owner, (diagnostics.get(uri) ?? []).map((item) => diagnosticToMarker(item, model)));
            };
            const clearCollection = () => {
              const uris = [...diagnostics.keys()];
              diagnostics.clear();
              for (const uri of uris) void apply(uri);
              emitEvent("diagnostics:changed", { name, uri: null, items: [] });
            };
            track(active, clearCollection);
            const documentSubscription = subscribeRawEvent("document:opened", (payload) => {
              const path = (payload as { path?: string } | null)?.path;
              if (!path) return;
              diagnostics.forEach((_items, uri) => {
                if (uri === path || uri === pathToUri(path)) void apply(path);
              });
            }, active);
            return {
              set: (uri, items) => {
                diagnostics.set(uri, items);
                void apply(uri);
                emitEvent("diagnostics:changed", { name, uri, items });
              },
              delete: (uri) => {
                diagnostics.set(uri, []);
                void apply(uri);
                diagnostics.delete(uri);
                emitEvent("diagnostics:changed", { name, uri, items: null });
              },
              clear: () => {
                const uris = [...diagnostics.keys()];
                diagnostics.clear();
                for (const uri of uris) void apply(uri);
                emitEvent("diagnostics:changed", { name, uri: null, items: null });
              },
              dispose: () => {
                documentSubscription();
                clearCollection();
              },
            };
          };
          const emitCommandExecuted = (command: PluginCommand, success: boolean) => {
            emitEvent("command:executed", { id: command.id, pluginId: command.pluginId, success });
          };
          const resolveFilePath = (path: string, allowRoot = false) => pluginWorkspacePath(workspaceRef.current, path, allowRoot);
          const providerFor = (path: string) => {
            const match = /^([a-z][a-z0-9+.-]*):/i.exec(path);
            return match ? fileProviders.get(match[1]) ?? null : null;
          };
          const resolvePluginAsset = async (relativePath: string) => {
            const root = await join(await appDataDir(), "plugins", plugin.id);
            const resolved = pluginAssetPath(root, relativePath);
            return resolved;
          };
          const scopedStorageKey = (key: string) => `arc.plugin.${plugin.id}.${key}`;
          const workspaceStorageKey = (key: string) => `${scopedStorageKey("workspace")}.${encodeURIComponent(workspaceRef.current)}.${key}`;
          const getEditor = (path?: string) => hostActionsRef.current.getEditor(path);
          const runCommand = async (id: string) => {
            const command = commandRef.current.get(id.includes(":") ? id : `${plugin.id}:${id}`);
            if (!command) throw new Error(`Unknown plugin command: ${id}`);
            try {
              await command.run();
              emitCommandExecuted(command, true);
            } catch (error) {
              emitCommandExecuted(command, false);
              throw error;
            }
          };
          pluginCommandRunner = runCommand;
          let cachedTextDoc: Monaco.editor.ITextModel | null = null;
          let cachedText = "";
          activeLanguageContext = () => {
            const context = hostActionsRef.current.getEditorContext();
            if (!context) return null;
            const editor = hostActionsRef.current.getEditor(context.path);
            if (!editor) return null;
            const model = editor.getModel();
            const position = editor.getPosition();
            if (!model || !position) return null;
            const offset = model.getOffsetAt(position);
            const lineText = model.getLineContent(position.lineNumber);
            const lineFrom = model.getOffsetAt({ lineNumber: position.lineNumber, column: 1 });
            const lineTo = lineFrom + lineText.length;
            if (cachedTextDoc !== model) {
              cachedTextDoc = model;
              cachedText = model.getValue();
            }
            const text = cachedText;
            const word = /[A-Za-z0-9_$-]*$/.exec(lineText.slice(0, position.column - 1))?.[0] ?? "";
            return { path: context.path, language: context.language, text, offset, line: lineText, lineFrom, lineTo, word };
          };
          const outputChannels = new Map<string, PluginOutputChannel>();
          const makeOutputChannel = (name: string): PluginOutputChannel => {
            const chunks: string[] = [];
            let size = 0;
            let truncated = false;
            let publishTimer: number | null = null;
            const panelId = `${plugin.id}:output-${slugify(name)}`;
            const displayBuffer = () =>
              truncated ? `… earlier output truncated …\n${chunks.join("")}` : chunks.join("");
            const publish = () => setContribution("panels", (current) => [
              ...current.filter((entry) => entry.id !== panelId),
              {
                id: panelId,
                title: name,
                pluginId: plugin.id,
                pluginName: plugin.name,
                mount: (container: HTMLElement) => {
                  const pre = document.createElement("pre");
                  pre.className = "arc-plugin-output";
                  pre.textContent = displayBuffer();
                  container.replaceChildren(pre);
                  return () => container.replaceChildren();
                },
              },
            ]);
            const appendOutput = (text: string) => {
              chunks.push(text);
              size += text.length;
              while (size > pluginOutputBufferLimit && chunks.length) {
                const excess = size - pluginOutputBufferLimit;
                const first = chunks[0];
                if (first.length <= excess) {
                  chunks.shift();
                  size -= first.length;
                } else {
                  chunks[0] = first.slice(excess);
                  size -= excess;
                }
                truncated = true;
              }
              if (publishTimer !== null) return;
              publishTimer = window.setTimeout(() => {
                publishTimer = null;
                publish();
              }, 16);
            };
            const channel: PluginOutputChannel = {
              id: panelId,
              append: appendOutput,
              appendLine: (text) => appendOutput(`${text}\n`),
              show: () => hostActionsRef.current.openPluginPanel(panelId),
              clear: () => {
                chunks.length = 0;
                size = 0;
                truncated = false;
                if (publishTimer !== null) {
                  window.clearTimeout(publishTimer);
                  publishTimer = null;
                }
                publish();
              },
              dispose: () => {
                outputChannels.delete(name);
                if (publishTimer !== null) {
                  window.clearTimeout(publishTimer);
                  publishTimer = null;
                }
                setContribution("panels", (current) => current.filter((entry) => entry.id !== panelId));
              },
            };
            outputChannels.set(name, channel);
            publish();
            const dispose = () => channel.dispose();
            track(active, dispose);
            return channel;
          };
          const api: PluginApi = {
            plugin: { id: plugin.id, name: plugin.name, version: plugin.version },
            get workspace() { return workspaceRef.current; },
            platform: /win/i.test(navigator.platform) ? "windows" : /mac/i.test(navigator.platform) ? "macos" : "linux",
            invoke: async (command, args) => {
              assertPluginCommandAllowed(command);
              return invoke(command, args);
            },
            openUrl: (externalUrl) => openUrl(externalUrl),
            openPreview: (url) => hostActionsRef.current.openPreview(url),
            openTerminal: (command) => hostActionsRef.current.openTerminal(command),
            notify,
            supports: (capability) => SUPPORTED_CAPABILITIES.has(capability),
            disposables: {
              add: <T,>(resource: T) => {
                const dispose = toDisposer(resource);
                if (dispose) track(active, dispose);
                return dispose ?? (() => undefined);
              },
            },
            lifecycle: {
              onDeactivate: (handler) => {
                active.deactivateHandlers.push(handler);
                const dispose = () => {
                  const index = active.deactivateHandlers.indexOf(handler);
                  if (index >= 0) active.deactivateHandlers.splice(index, 1);
                };
                track(active, dispose);
                return dispose;
              },
              onShutdown: (handler) => {
                active.shutdownHandlers.push(handler);
                const dispose = () => {
                  const index = active.shutdownHandlers.indexOf(handler);
                  if (index >= 0) active.shutdownHandlers.splice(index, 1);
                };
                track(active, dispose);
                return dispose;
              },
            },
            timers: {
              setTimeout: (handler, delay) => {
                const timer = window.setTimeout(() => {
                  active.timers.delete(timer);
                  handler();
                }, delay);
                active.timers.add(timer);
                return timer;
              },
              setInterval: (handler, interval) => {
                const timer = window.setInterval(handler, interval);
                active.timers.add(timer);
                return timer;
              },
              clearTimeout: (id) => {
                active.timers.delete(id);
                window.clearTimeout(id);
              },
              clearInterval: (id) => {
                active.timers.delete(id);
                window.clearInterval(id);
              },
            },
            workers: {
              create: (scriptPath) => {
                if (typeof Worker === "undefined") throw new Error("Web Workers are not available.");
                const url = new URL(scriptPath, window.location.href);
                const worker = new Worker(url, { type: "module" });
                active.workers.add(worker);
                const originalTerminate = worker.terminate.bind(worker);
                worker.terminate = () => {
                  active.workers.delete(worker);
                  originalTerminate();
                };
                return worker;
              },
            },
            monaco: {
              load: () => getMonaco(),
            },
            app: {
              getState: () => hostActionsRef.current.getAppState(),
              openWorkspace: (path) => hostActionsRef.current.openWorkspace(path),
              openSettings: () => hostActionsRef.current.openSettings(),
              openGithub: () => hostActionsRef.current.openGithub(),
              openPlugins: () => hostActionsRef.current.openPlugins(),
              openPanel: (id) => hostActionsRef.current.openPluginPanel(id.includes(":") ? id : `${plugin.id}:${id}`),
              openAgents: async (target) => {
                const options = typeof target === "string" ? { threadId: target } : target;
                if (options?.threadId) {
                  const detail = await agentsApi.openThread(options.threadId);
                  return hostActionsRef.current.openAgents({ projectId: detail.thread.projectId, threadId: options.threadId });
                }
                return hostActionsRef.current.openAgents(options);
              },
              views: () => hostActionsRef.current.getViews(),
              creationGuide: async (kind) => (await import("./agent/kit")).creationGuide(kind),
              setView: (view, open) => {
                if (!PLUGIN_APP_VIEWS.includes(view)) throw new Error(`Unknown view: ${view}`);
                hostActionsRef.current.setView(view, open);
              },
              setTitle: (title) => hostActionsRef.current.setTitle(title),
            },
            agents: createPluginAgentsApi(plugin.id, {
              api: agentsApi,
              subscribe: subscribeAgents,
              ensureTrusted: ensureProjectTrusted,
              track: (dispose) => { track(active, dispose); },
            }),
            speech: createPluginSpeechApi({
              settings: () => {
                const settings = hostActionsRef.current.getAppState().settings;
                return {
                  enabled: settings.agentSpeechToTextEnabled,
                  model: settings.agentSpeechToTextModel,
                  activation: settings.agentSpeechToTextActivation,
                };
              },
              status: () => sttApi.status(),
              start: (modelId, onEvent) => sttApi.start(modelId, onEvent),
              stop: () => sttApi.stop(),
              cancel: () => sttApi.cancel(),
              track: (dispose) => { track(active, dispose); },
            }),
            files: {
              list: async (path = "") => {
                const provider = providerFor(path);
                if (provider?.list) {
                  const entries = await provider.list(path);
                  return entries.map((entry) => ({ name: entry.name, path: `${path.replace(/\/$/, "")}/${entry.name}`, kind: entry.kind }));
                }
                const directory = resolveFilePath(path, true);
                const entries = await readDir(directory);
                return entries.map((entry) => ({
                  name: entry.name,
                  path: path ? `${path.replaceAll('\\', "/").replace(/\/$/, "")}/${entry.name}` : entry.name,
                  kind: entry.isDirectory ? "directory" as const : "file" as const,
                }));
              },
              listRecursive: (path = "", options) => listWorkspaceFiles(hostActionsRef.current.getAppState().workspace, path, options),
              watch: (pattern, handler, options) => {
                let disposed = false;
                let unlisten: (() => void) | null = null;
                void listen<{ root: string; kind: string; paths: string[] }[]>("fs-changed", (event) => {
                  if (disposed) return;
                  const root = hostActionsRef.current.getAppState().workspace;
                  for (const change of event.payload) {
                    for (const absolute of change.paths) {
                      const relative = absolute.startsWith(root) ? absolute.slice(root.length).replace(/^[\\/]+/, "").replaceAll('\\', "/") : absolute.replaceAll('\\', "/");
                      if (!matchGlob(relative, pattern) || (options?.ignore ?? []).some((ignore) => matchGlob(relative, ignore))) continue;
                      handler({ kind: change.kind, path: relative });
                    }
                  }
                }).then((stop) => {
                  unlisten = stop;
                  if (disposed) stop();
                }).catch(() => undefined);
                const dispose = () => {
                  disposed = true;
                  unlisten?.();
                };
                track(active, dispose);
                return dispose;
              },
              find: async (pattern, options) => {
                const files = await listWorkspaceFiles(hostActionsRef.current.getAppState().workspace, "", { exclude: options?.exclude, maxResults: options?.maxResults ?? 5000 });
                return files.filter((entry) => entry.kind === "file" && matchGlob(entry.path, pattern)).map((entry) => entry.path);
              },
              searchText: (query, options) => searchWorkspaceText(hostActionsRef.current.getAppState().workspace, query, options),
              read: async (path) => {
                const provider = providerFor(path);
                return provider ? new TextDecoder().decode(await provider.read(path)) : readTextFile(resolveFilePath(path));
              },
              readBytes: async (path) => {
                const provider = providerFor(path);
                return provider ? provider.read(path) : readFile(resolveFilePath(path));
              },
              write: async (path, content) => {
                const provider = providerFor(path);
                if (provider?.write) { await provider.write(path, new TextEncoder().encode(content)); return; }
                const destination = resolveFilePath(path);
                await mkdir(parentDirectoryPath(destination), { recursive: true });
                if (hostActionsRef.current.getEditorSnapshot(path)) {
                  hostActionsRef.current.setEditorText(path, content);
                  if (!await hostActionsRef.current.saveFile(path)) throw new Error(`Could not save ${path}.`);
                } else {
                  await writeTextFile(destination, content);
                  emitEvent("file:saved", { path });
                }
                await scheduleRefresh();
              },
              writeBytes: async (path, bytes) => {
                const provider = providerFor(path);
                if (provider?.write) { await provider.write(path, bytes); return; }
                const destination = resolveFilePath(path);
                await mkdir(parentDirectoryPath(destination), { recursive: true });
                await writeFile(destination, bytes);
                await scheduleRefresh();
              },
              writeAtomic: async (path, content) => {
                const destination = resolveFilePath(path);
                await mkdir(parentDirectoryPath(destination), { recursive: true });
                const temporary = `${destination}.${Date.now()}.arc-tmp`;
                await writeTextFile(temporary, content);
                try {
                  await renameFile(temporary, destination);
                } catch (error) {
                  await remove(temporary).catch(() => undefined);
                  throw error;
                }
                await scheduleRefresh();
              },
              openReadStream: async (path) => {
                const file = await openFsFile(resolveFilePath(path), { read: true });
                let closed = false;
                return {
                  read: async (size = 64 * 1024) => {
                    if (closed) return null;
                    const buffer = new Uint8Array(Math.max(1, size));
                    const length = await file.read(buffer);
                    if (length === null) return null;
                    return buffer.slice(0, length);
                  },
                  close: async () => {
                    if (closed) return;
                    closed = true;
                    await file.close();
                  },
                };
              },
              openWriteStream: async (path) => {
                const destination = resolveFilePath(path);
                await mkdir(parentDirectoryPath(destination), { recursive: true });
                const file = await openFsFile(destination, { write: true, create: true, truncate: true });
                let closed = false;
                return {
                  write: async (bytes) => {
                    if (closed) throw new Error("Write stream is closed.");
                    await file.write(bytes);
                  },
                  close: async () => {
                    if (closed) return;
                    closed = true;
                    await file.close();
                    await scheduleRefresh();
                  },
                };
              },
              stat: async (path) => {
                const info = await statFile(resolveFilePath(path));
                const timestamps = info as FileInfoWithTimes;
                return {
                  isFile: info.isFile,
                  isDirectory: info.isDirectory,
                  isSymlink: info.isSymlink,
                  size: info.size,
                  mtime: timestamps.mtime ? new Date(timestamps.mtime).getTime() : null,
                  atime: timestamps.atime ? new Date(timestamps.atime).getTime() : null,
                  birthtime: timestamps.birthtime ? new Date(timestamps.birthtime).getTime() : null,
                };
              },
              exists: async (path) => {
                if (providerFor(path)) return true;
                return exists(resolveFilePath(path));
              },
              create: async (path, content = "") => {
                const destination = resolveFilePath(path);
                if (await exists(destination)) throw new Error(`File already exists: ${path}`);
                await mkdir(parentDirectoryPath(destination), { recursive: true });
                await writeTextFile(destination, content);
                await scheduleRefresh();
              },
              createDirectory: async (path) => {
                await mkdir(resolveFilePath(path), { recursive: true });
                await scheduleRefresh();
              },
              delete: async (path) => {
                resolveFilePath(path);
                await hostActionsRef.current.deleteFile(path);
              },
              rename: async (path, nextPath) => {
                resolveFilePath(path);
                resolveFilePath(nextPath);
                const oldParts = path.replaceAll('\\', "/").split("/");
                const nextParts = nextPath.replaceAll('\\', "/").split("/");
                if (oldParts.slice(0, -1).join("/") !== nextParts.slice(0, -1).join("/")) throw new Error("Rename cannot move files to another directory. Use move().");
                await hostActionsRef.current.renameFile(path, nextParts.at(-1) ?? "");
              },
              copy: async (path, destination) => {
                const source = resolveFilePath(path);
                const target = resolveFilePath(destination);
                await mkdir(parentDirectoryPath(target), { recursive: true });
                await copyFile(source, target);
                await scheduleRefresh();
              },
              move: async (sourcePath, destinationPath, options) => {
                const source = resolveFilePath(sourcePath);
                const destination = resolveFilePath(destinationPath);
                if (!options?.overwrite && await exists(destination)) throw new Error(`Destination already exists: ${destinationPath}`);
                if (options?.overwrite && await exists(destination)) await remove(destination, { recursive: true });
                await mkdir(parentDirectoryPath(destination), { recursive: true });
                await renameFile(source, destination);
                await scheduleRefresh();
              },
              trash: async (path) => {
                const absolute = resolveFilePath(path);
                await invoke("plugin_trash_path", { path: absolute });
                await scheduleRefresh();
              },
              open: async (path) => {
                resolveFilePath(path);
                await hostActionsRef.current.openFile(path);
              },
              refresh: () => hostActionsRef.current.refreshWorkspace(),
              registerProvider: (scheme, provider) => {
                fileProviders.set(scheme, provider);
                const dispose = () => fileProviders.delete(scheme);
                track(active, dispose);
                return dispose;
              },
              registerIcon: (options) => {
                if (!options || typeof options !== "object") throw new Error("File icon options are required.");
                const extensions = options.extensions ?? [];
                const filenames = options.filenames ?? [];
                if (
                  !Array.isArray(extensions) ||
                  extensions.some((value) => typeof value !== "string") ||
                  !Array.isArray(filenames) ||
                  filenames.some((value) => typeof value !== "string")
                ) {
                  throw new Error("File icon extensions and filenames must be string arrays.");
                }
                const svg = typeof options.svg === "string" && options.svg.trim()
                  ? sanitizeSvg(options.svg)
                  : options.icon
                    ? icons.get(`${plugin.id}:${options.icon}`) ?? null
                    : null;
                if (!svg) {
                  throw new Error(options.icon
                    ? `Unknown plugin icon "${options.icon}". Register it with api.icons.register first or pass svg.`
                    : "File icon requires an icon name or svg.");
                }
                const dispose = registerPluginFileIcon({ pluginId: plugin.id, extensions, filenames, svg });
                track(active, dispose);
                return dispose;
              },
            },
            paths: {
              join: (...parts) => joinNativePath(...parts),
              resolve: (...parts) => resolveNativePath(...parts),
              relative: (from, to) => relativeNativePath(from, to),
              toUri: (path) => pathToUri(path),
              fromUri: (uri) => uriToPath(uri),
              basename: (path) => basename(path),
              dirname: (path) => parentDirectoryPath(path),
              extname: (path) => {
                const name = path.replace(/[\\/]+$/, "").split(/[\\/]/).at(-1) ?? "";
                const index = name.lastIndexOf(".");
                return index <= 0 ? "" : name.slice(index);
              },
              normalize: (path) => path.replaceAll('\\', "/").replaceAll(/\/+/g, "/"),
            },
            editor: {
              getActive: () => hostActionsRef.current.getEditorSnapshot(),
              getContext: (path) => hostActionsRef.current.getEditorContext(path),
              getLastActive: () => hostActionsRef.current.getLastActiveContext(),
              getLanguage: (path) => hostActionsRef.current.getEditorContext(path)?.language ?? null,
              getCursor: (path) => hostActionsRef.current.getEditorContext(path)?.cursor ?? null,
              getSelections: (path) => hostActionsRef.current.getEditorContext(path)?.selections ?? [],
              getVisibleRanges: (path) => hostActionsRef.current.getEditorContext(path)?.visibleRanges ?? [],
              getText: (path) => getEditor(path)?.getModel()?.getValue() ?? hostActionsRef.current.getEditorSnapshot(path)?.text ?? null,
              setText: (text, path) => {
                const snapshot = hostActionsRef.current.getEditorSnapshot(path);
                if (!snapshot) throw new Error("No open editor matches that path.");
                hostActionsRef.current.setEditorText(snapshot.path, text);
              },
              insertText: (text, path) => {
                const editor = getEditor(path);
                if (editor) {
                  const model = editor.getModel();
                  const selection = editorSelectionOffsets(editor);
                  if (!model || !selection) throw new Error("No open editor matches that path.");
                  applyMonacoEdits(editor, [{ from: selection.from, to: selection.to, text }], selection.from + text.length);
                  return;
                }
                const snapshot = hostActionsRef.current.getEditorSnapshot(path);
                if (!snapshot) throw new Error("No open editor matches that path.");
                const updatedText = snapshot.text.slice(0, snapshot.selection.from) + text + snapshot.text.slice(snapshot.selection.to);
                hostActionsRef.current.setEditorText(snapshot.path, updatedText);
              },
              getSelection: (path) => editorSelectionOffsets(getEditor(path)),
              setSelection: (from, to = from, path) => {
                const editor = getEditor(path);
                const model = editor?.getModel();
                if (!editor || !model) throw new Error("No open editor matches that path.");
                const start = model.getPositionAt(from);
                const end = model.getPositionAt(to);
                editor.setSelection({ startLineNumber: start.lineNumber, startColumn: start.column, endLineNumber: end.lineNumber, endColumn: end.column });
                editor.focus();
              },
              replaceRange: (range, text, path) => {
                const editor = getEditor(path);
                if (!editor) throw new Error("No open editor matches that path.");
                applyMonacoEdits(editor, [{ from: range.from, to: range.to, text }], range.from + text.length);
              },
              applyEdits: (edits, path, expectedVersion) => {
                const editor = getEditor(path);
                const model = editor?.getModel();
                if (!editor || !model) throw new Error("No open editor matches that path.");
                if (expectedVersion !== undefined && model.getVersionId() !== expectedVersion) {
                  throw new Error("Editor document version does not match expectedVersion.");
                }
                applyMonacoEdits(editor, edits.map((edit) => ({ from: edit.range.from, to: edit.range.to, text: edit.text })));
              },
              applyWorkspaceEdit: async (edit) => {
                const entries: { path: string; edits: PluginEdit[]; version?: number }[] = [];
                if (edit.changes) for (const [path, edits] of Object.entries(edit.changes)) entries.push({ path, edits });
                if (edit.documentChanges) for (const change of edit.documentChanges) entries.push({ path: uriToPath(change.uri), edits: change.edits, version: change.version });
                for (const entry of entries) {
                  const editor = getEditor(entry.path);
                  if (!editor) throw new Error(`No open editor matches ${entry.path}.`);
                  if (entry.version !== undefined && entry.version !== editor.getModel()?.getVersionId()) throw new Error(`Document version mismatch for ${entry.path}.`);
                }
                for (const entry of entries) {
                  const editor = getEditor(entry.path);
                  const model = editor?.getModel();
                  if (!editor || !model) throw new Error(`No open editor matches ${entry.path}.`);
                  applyMonacoEdits(editor, entry.edits.map((item) => ({ from: item.range.from, to: item.range.to, text: item.text })));
                }
              },
              insertSnippet: (snippet, range, path) => {
                const editor = getEditor(path);
                if (!editor) throw new Error("No open editor matches that path.");
                const target = range ?? editorSelectionOffsets(editor);
                if (!target) throw new Error("No open editor matches that path.");
                const parsed = parseSnippet(snippet);
                applyMonacoEdits(editor, [{ from: target.from, to: target.to, text: parsed.text }], target.from + parsed.cursor);
              },
              revealRange: (range, path) => {
                const editor = getEditor(path);
                const model = editor?.getModel();
                if (!editor || !model) throw new Error("No open editor matches that path.");
                const start = model.getPositionAt(range.from);
                const end = model.getPositionAt(range.to);
                editor.revealRangeInCenter({ startLineNumber: start.lineNumber, startColumn: start.column, endLineNumber: end.lineNumber, endColumn: end.column });
                editor.focus();
              },
              openAt: async (path, line, column = 1) => {
                resolveFilePath(path);
                await hostActionsRef.current.openFile(path);
                await new Promise((resolve) => {
                  window.setTimeout(resolve, 40);
                });
                const editor = getEditor(path) ?? getEditor(hostActionsRef.current.getEditorContext(path)?.path);
                const model = editor?.getModel();
                if (!editor || !model) return;
                const target = { lineNumber: Math.max(1, Math.min(line, model.getLineCount())), column: Math.max(1, column) };
                editor.setPosition(target);
                editor.revealPositionInCenter(target);
                editor.focus();
              },
              setLanguage: (languageId, path) => {
                const snapshot = hostActionsRef.current.getEditorSnapshot(path);
                if (!snapshot) throw new Error("No open editor matches that path.");
                hostActionsRef.current.setEditorLanguage(snapshot.path, languageId);
              },
              registerDecorationType: (options) => {
                const typeId = `${plugin.id}:decoration-${++decorationCounter}`;
                const style = registerPluginDecorationStyle(typeId, options);
                decorationTypes.set(typeId, { ...options, ...style });
                const dispose = () => {
                  decorationTypes.delete(typeId);
                  style.dispose();
                  for (const key of pluginDecorationIds.keys()) {
                    if (key.endsWith(`\0${typeId}`)) pluginDecorationIds.delete(key);
                  }
                };
                track(active, dispose);
                return typeId;
              },
              setDecorations: (type, ranges, path) => {
                const options = decorationTypes.get(type);
                if (!options) throw new Error(`Unknown decoration type: ${type}`);
                const snapshot = hostActionsRef.current.getEditorSnapshot(path);
                const resolved = snapshot?.path ?? path;
                if (!resolved) throw new Error("No open editor matches that path.");
                const model = getModel(resolved);
                if (!model) return;
                const decorations = ranges.filter((range) => range.to > range.from).map((range) => {
                  const start = model.getPositionAt(Math.max(0, Math.min(range.from, model.getValueLength())));
                  const end = model.getPositionAt(Math.max(0, Math.min(range.to, model.getValueLength())));
                  return {
                    range: { startLineNumber: start.lineNumber, startColumn: start.column, endLineNumber: end.lineNumber, endColumn: end.column },
                    options: {
                      inlineClassName: options.inlineClassName,
                      linesDecorationsClassName: options.linesDecorationsClassName,
                      stickiness: 1,
                    },
                  };
                });
                const key = `${resolved}\0${type}`;
                const next = model.deltaDecorations(pluginDecorationIds.get(key) ?? [], decorations);
                if (next.length) pluginDecorationIds.set(key, next);
                else pluginDecorationIds.delete(key);
              },
              openDiff: (leftUri, rightUri, title) => showDiffOverlay(leftUri, rightUri, title),
              registerContentProvider: (scheme, provider) => {
                contentProviders.set(scheme, provider);
                const dispose = () => contentProviders.delete(scheme);
                track(active, dispose);
                return dispose;
              },
              registerCustomEditor: (filePattern, provider) => {
                customEditors.set(filePattern, provider);
                const dispose = () => customEditors.delete(filePattern);
                track(active, dispose);
                return dispose;
              },
              onWillSave: (handler) => {
                willSaveHandlers.set(`${plugin.id}:${++willSaveCounter}`, { pluginId: plugin.id, handler });
                const key = `${plugin.id}:${willSaveCounter}`;
                const dispose = () => willSaveHandlers.delete(key);
                track(active, dispose);
                return dispose;
              },
              onActiveChanged: (handler) => subscribeContextEvent("editor:active-changed", handler, active),
              onContextChanged: (handler) => subscribeContextEvent("editor:context-changed", handler, active),
              onSelectionChanged: (handler) => subscribeContextEvent("editor:selection-changed", handler, active),
              onDocumentOpened: (handler) => subscribeRawEvent("document:opened", handler as (payload: unknown) => void, active),
              onDocumentClosed: (handler) => subscribeRawEvent("document:closed", handler as (payload: unknown) => void, active),
              onDocumentChanged: (handler) => subscribeRawEvent("editor:changed", (payload) => { const event = payload as { path: string; content: string }; handler({ path: event.path, content: event.content, version: 0 }); }, active),
              onDocumentSaved: (handler) => subscribeRawEvent("file:saved", handler as (payload: unknown) => void, active),
              focus: (path) => getEditor(path)?.focus(),
              open: async (path) => {
                resolveFilePath(path);
                await hostActionsRef.current.openFile(path);
              },
              save: async (path) => {
                const active = hostActionsRef.current.getEditorSnapshot(path);
                return active ? hostActionsRef.current.saveFile(active.path) : false;
              },
              saveAll: () => hostActionsRef.current.saveAll(),
              format: async (path) => {
                const active = hostActionsRef.current.getEditorSnapshot(path);
                if (active) await hostActionsRef.current.formatFile(active.path);
              },
              close: (path) => {
                if (path) resolveFilePath(path);
                return hostActionsRef.current.closeEditor(path);
              },
              split: (direction = "right") => hostActionsRef.current.splitEditor(direction === "down" ? "down" : "right"),
            },
            languages: {
              register: registerLanguage,
              registerCompletionProvider: registerProvider("completion"),
              registerHoverProvider: registerProvider("hover"),
              registerDefinitionProvider: registerProvider("definition"),
              registerReferenceProvider: registerProvider("reference"),
              registerRenameProvider: registerProvider("rename"),
              registerFormattingProvider: registerProvider("formatting"),
              registerCodeActionProvider: registerProvider("codeAction"),
              registerCodeLensProvider: registerProvider("codeLens"),
              registerInlayHintsProvider: registerProvider("inlayHints"),
              registerSignatureHelpProvider: registerProvider("signatureHelp"),
              registerDocumentSymbolProvider: registerProvider("documentSymbol"),
              registerWorkspaceSymbolProvider: (provider) => registerProvider("workspaceSymbol")("*", provider),
              registerSemanticTokensProvider: (selector, provider, options) => registerProvider("semanticTokens")(selector, provider, options),
              registerFoldingProvider: registerProvider("folding"),
              registerSelectionRangeProvider: registerProvider("selectionRange"),
              startServer: async (options) => {
                const server = await startPluginLanguageServer(invoke, plugin.id, options);
                track(active, () => { void server.shutdown().catch(() => undefined); });
                return server;
              },
            },
            diagnostics: { createCollection },
            terminal: {
              open: (command) => hostActionsRef.current.openTerminal(command),
              list: () => hostActionsRef.current.getTerminals(),
              write: (id, data) => hostActionsRef.current.writeTerminal(id, data),
              resize: (id, cols, rows) => hostActionsRef.current.resizeTerminal(id, cols, rows),
              close: (id) => hostActionsRef.current.closeTerminal(id),
            },
            settings: {
              get: () => hostActionsRef.current.getAppState().settings,
              update: (patch) => hostActionsRef.current.updateSettings(patch),
              describe: () => describeSettings(hostActionsRef.current),
            },
            themes: {
              list: () => hostActionsRef.current.getThemes(),
              set: (id) => hostActionsRef.current.setTheme(id),
              install: (theme, options) => hostActionsRef.current.installTheme(theme, options),
              installAppTheme: (theme, options) => hostActionsRef.current.installAppTheme(theme?.manifest, typeof theme?.css === "string" ? theme.css : "", options),
              getColors: () => ({ ...hostActionsRef.current.getAppState().theme.colors }),
              onChanged: (handler) => subscribeRawEvent("settings:changed", (payload) => {
                const event = payload as { theme?: ThemeDefinition } | null;
                if (event?.theme) handler(event.theme);
              }, active),
            },
            dialogs: {
              openFile: async (options) => {
                const selected = await open({ directory: false, multiple: options?.multiple ?? false, filters: options?.filters });
                return typeof selected === "string" || Array.isArray(selected) ? selected : null;
              },
              openFolder: async () => {
                const selected = await open({ directory: true, multiple: false });
                return typeof selected === "string" ? selected : null;
              },
              saveFile: (options) => save(options),
            },
            clipboard: {
              readText: () => readClipboardText(),
              writeText: (text) => writeClipboardText(text),
              writeHtml: (html, fallbackText) => writeClipboardHtml(html, fallbackText),
            },
            window: {
              minimize: () => getCurrentWindow().minimize(),
              toggleMaximize: () => getCurrentWindow().toggleMaximize(),
              close: () => getCurrentWindow().close(),
              setSize: (width, height) => getCurrentWindow().setSize(new LogicalSize(width, height)),
              setFullscreen: (fullscreen) => getCurrentWindow().setFullscreen(fullscreen),
              setAlwaysOnTop: (alwaysOnTop) => getCurrentWindow().setAlwaysOnTop(alwaysOnTop),
              center: () => getCurrentWindow().center(),
              isFocused: () => getCurrentWindow().isFocused(),
              onFocusChanged: (handler) => {
                const stop = subscribeWindowFocus(handler);
                track(active, stop);
                return stop;
              },
              getVisibility: () => currentVisibility(),
              onVisibilityChanged: (handler) => {
                const stop = subscribeVisibility(handler);
                track(active, stop);
                return stop;
              },
              getIdleTime: () => pluginIdleTime(),
            },
            ui: {
              notify,
              confirm: (message) => window.confirm(message),
              prompt: (message, defaultValue) => window.prompt(message, defaultValue),
              registerAction,
              registerGroup,
              updateAction: (id, changes) => {
                const fullId = id.includes(":") ? id : `${plugin.id}:${id}`;
                setContribution("actions", (current) => current.map((action) => action.id === fullId ? { ...action, ...changes, id: fullId, pluginId: plugin.id, pluginName: plugin.name } : action));
              },
              registerContextMenuItem,
              registerMenuItem: (menu, item) => {
                const id = `${slugify(menu)}-${item.id}`;
                registerContextMenuItem({ ...item, id });
                const fullId = `${plugin.id}:${id}`;
                const dispose = () => setContribution("contextMenuItems", (current) => current.filter((entry) => entry.id !== fullId));
                track(active, dispose);
                return dispose;
              },
              registerStatusItem,
              updateStatusItem: (id, changes) => {
                const fullId = id.includes(":") ? id : `${plugin.id}:${id}`;
                setContribution("statusItems", (current) => current.map((item) => item.id === fullId ? { ...item, ...changes, id: fullId, pluginId: plugin.id, pluginName: plugin.name } : item));
              },
              registerCommand,
              registerPanel,
              registerSidebarView: registerView("sidebar"),
              registerBottomView: registerView("bottom"),
              registerTreeView: (options) => {
                const id = `${plugin.id}:${options.id}`;
                registerPanel({
                  id: options.id,
                  title: options.title,
                  mount: (container) => {
                    const list = document.createElement("div");
                    list.className = "arc-plugin-tree";
                    container.replaceChildren(list);
                    const renderChildren = async (parent: HTMLElement, element: unknown, depth: number) => {
                      const children = await options.getChildren(element);
                      for (const child of children) {
                        const node = child as { label?: string; name?: string; description?: string; children?: boolean; collapsible?: boolean; expanded?: boolean; element?: unknown; icon?: string; actions?: { label: string; run: () => unknown }[] };
                        const row = document.createElement("div");
                        row.className = "arc-plugin-tree-row";
                        row.style.paddingLeft = `${depth * 12}px`;
                        const button = document.createElement("button");
                        button.type = "button";
                        button.className = "arc-plugin-tree-item";
                        const expandable = Boolean(node.children || node.collapsible);
                        const marker = document.createElement("span");
                        marker.className = "arc-plugin-tree-marker";
                        marker.textContent = expandable ? "▸" : "";
                        const icon = document.createElement("span");
                        icon.className = "arc-plugin-tree-icon";
                        icon.textContent = node.icon ?? "";
                        const label = document.createElement("span");
                        label.textContent = node.label ?? node.name ?? String(node);
                        const description = document.createElement("small");
                        description.textContent = node.description ?? "";
                        button.append(marker, icon, label, description);
                        const childHost = document.createElement("div");
                        childHost.className = "arc-plugin-tree-children";
                        let expanded = false;
                        const toggle = async () => {
                          expanded = !expanded;
                          marker.textContent = expanded ? "▾" : "▸";
                          if (expanded) await renderChildren(childHost, node.element ?? child, depth + 1);
                          else childHost.replaceChildren();
                        };
                        button.addEventListener("click", () => {
                          options.onSelect?.(node.element ?? child);
                          if (expandable) void toggle();
                        });
                        row.append(button);
                        for (const action of node.actions ?? []) {
                          const actionButton = document.createElement("button");
                          actionButton.type = "button";
                          actionButton.className = "arc-plugin-tree-action";
                          actionButton.textContent = action.label;
                          actionButton.addEventListener("click", (event) => { event.stopPropagation(); void action.run(); });
                          row.append(actionButton);
                        }
                        parent.append(row, childHost);
                        if (node.expanded && expandable) void toggle();
                      }
                    };
                    void renderChildren(list, undefined, 0);
                    return () => container.replaceChildren();
                  },
                });
                active.contexts.set(`tree:${id}`, options);
                const dispose = () => setContribution("panels", (current) => current.filter((panel) => panel.id !== id));
                track(active, dispose);
                return dispose;
              },
              registerCustomTab: (options) => registerView("customTab")(options),
              setViewBadge: (viewId, badge) => {
                const id = viewId.includes(":") ? viewId : `${plugin.id}:${viewId}`;
                setContribution("statusItems", (current) => {
                  const existing = current.find((item) => item.id === id);
                  if (!badge && existing) return current.filter((item) => item.id !== id);
                  const next = { id, text: String(badge ?? ""), pluginId: plugin.id, pluginName: plugin.name };
                  return existing ? current.map((item) => item.id === id ? { ...item, ...next } : item) : [...current, next];
                });
              },
              showQuickPick: (items, options) => showQuickPickModal(items, options),
              showInputBox: (options) => showInputBoxModal(options),
              showProgress: async (options, task) => {
                notify(`${options.title}…`);
                try {
                  const result = await task((message) => notify(`${options.title}: ${message}`));
                  notify(`${options.title}: done`);
                  return result;
                } catch (error) {
                  notify(`${options.title}: ${String(error)}`);
                  throw error;
                }
              },
              showNotification: (message, options) => showNotificationToast(message, options),
              createOutputChannel: makeOutputChannel,
              setContext: (key, value) => {
                active.contexts.set(key, value);
                setPluginContextValue(plugin.id, key, value);
                emitEvent("context:changed", { key, value });
              },
              focusView: (id) => hostActionsRef.current.openPluginPanel(id.includes(":") ? id : `${plugin.id}:${id}`),
              closeView: (id) => hostActionsRef.current.closePluginPanel(id.includes(":") ? id : `${plugin.id}:${id}`),
              addStyles: (css) => {
                if (css.length > 100_000) throw new Error("Plugin stylesheet exceeds 100 KB.");
                const style = document.createElement("style");
                style.dataset.arcPlugin = plugin.id;
                style.textContent = css;
                document.head.append(style);
                const dispose = () => style.remove();
                track(active, dispose);
                return dispose;
              },
              controls: createPluginControlsApi((dispose) => { track(active, dispose); }),
            },
            commands: {
              list: () => [
                ...hostActionsRef.current.getAppCommands().map(({ id, title, description }) => ({ id: `${ARC_COMMAND_PREFIX}${id}`, title, description, pluginName: "Arc" })),
                ...[...commandRef.current.values()].map(({ id, title, description, pluginName }) => ({ id, title, description, pluginName })),
              ],
              execute: async (id) => {
                if (!id.startsWith(ARC_COMMAND_PREFIX)) return runCommand(id);
                const command = hostActionsRef.current.getAppCommands().find((entry) => `${ARC_COMMAND_PREFIX}${entry.id}` === id);
                if (!command) throw new Error(`Unknown Arc command: ${id}`);
                await command.run();
              },
              onExecuted: (handler) => subscribeRawEvent("command:executed", handler as (payload: unknown) => void, active),
            },
            keybindings: {
              register: (commandId, shortcut, condition) => {
                const binding: PluginKeybinding = {
                  commandId: commandId.includes(":") ? commandId : `${plugin.id}:${commandId}`,
                  shortcut,
                  condition,
                  pluginId: plugin.id,
                  pluginName: plugin.name,
                };
                setContribution("keybindings", (current) => [...current.filter((entry) => !(entry.commandId === binding.commandId && entry.shortcut === binding.shortcut)), binding]);
                const dispose = () => setContribution("keybindings", (current) => current.filter((entry) => entry !== binding));
                track(active, dispose);
                return dispose;
              },
              unregister: (commandId, shortcut) => {
                const fullId = commandId.includes(":") ? commandId : `${plugin.id}:${commandId}`;
                setContribution("keybindings", (current) => current.filter((entry) => !(entry.pluginId === plugin.id && entry.commandId === fullId && entry.shortcut === shortcut)));
              },
              matches: (event, shortcut) => matchesShortcut(event, shortcut),
              releases: (event, shortcut) => releasesShortcut(event, shortcut),
              format: (shortcut) => formatShortcut(shortcut),
            },
            events: {
              on: (event, listener) => subscribeRawEvent(event, listener, active),
              emit: (event, payload) => emitEvent(`plugin:${plugin.id}:${event}`, payload),
            },
            storage: {
              get: <T,>(key: string, fallback?: T) => readJsonStorage(scopedStorageKey(key), fallback),
              set: (key, value) => localStorage.setItem(scopedStorageKey(key), JSON.stringify(value)),
              remove: (key) => localStorage.removeItem(scopedStorageKey(key)),
              clear: () => Object.keys(localStorage).filter((key) => key.startsWith(scopedStorageKey("")) && !key.startsWith(scopedStorageKey("secret."))).forEach((key) => localStorage.removeItem(key)),
              workspace: {
                get: <T,>(key: string, fallback?: T) => readJsonStorage(workspaceStorageKey(key), fallback),
                set: (key, value) => localStorage.setItem(workspaceStorageKey(key), JSON.stringify(value)),
                remove: (key) => localStorage.removeItem(workspaceStorageKey(key)),
                clear: () => Object.keys(localStorage).filter((key) => key.startsWith(workspaceStorageKey(""))).forEach((key) => localStorage.removeItem(key)),
              },
            },
            configuration: {
              register: (schema) => {
                if (!isLive(active, activeModules.current.get(plugin.id))) return () => undefined;
                validateId(schema.id);
                if (!schema.properties || typeof schema.properties !== "object") throw new Error(`Plugin ${plugin.name} registered an invalid configuration schema.`);
                const contributionId = `${plugin.id}:${schema.id}`;
                configurationStore.set(contributionId, { schema, properties: schema.properties });
                const dispose = () => {
                  configurationStore.delete(contributionId);
                };
                track(active, dispose);
                return dispose;
              },
              get: <T,>(key: string, fallback?: T) => {
                const value = getConfigurationValue(plugin.id, key);
                return (value === undefined ? fallback : value) as T;
              },
              update: (key, value, scope) => {
                const storageKey = configurationStorageKey(plugin.id, key, scope);
                localStorage.setItem(storageKey, JSON.stringify(value));
                configurationListeners.current.get(plugin.id)?.forEach((listener) => listener({ key, value }));
              },
              onChanged: (handler) => {
                const pluginListeners = configurationListeners.current.get(plugin.id) ?? new Set();
                pluginListeners.add(handler);
                configurationListeners.current.set(plugin.id, pluginListeners);
                const dispose = () => {
                  pluginListeners.delete(handler);
                  if (!pluginListeners.size) configurationListeners.current.delete(plugin.id);
                };
                track(active, dispose);
                return dispose;
              },
            },
            secrets: {
              get: async (key) => {
                const legacyKey = scopedStorageKey(`secret.${key}`);
                const legacy = (() => {
                  try {
                    const value = localStorage.getItem(legacyKey);
                    return value === null ? null : atob(value);
                  } catch {
                    return null;
                  }
                })();
                let stored: string | null;
                try {
                  stored = await invoke<string | null>("plugin_secret_get", { pluginId: plugin.id, key });
                } catch (error) {
                  if (legacy !== null) return legacy;
                  throw error;
                }
                if (stored !== null) {
                  if (legacy !== null) localStorage.removeItem(legacyKey);
                  return stored;
                }
                if (legacy === null) return null;
                try {
                  await invoke("plugin_secret_set", { pluginId: plugin.id, key, value: legacy });
                  localStorage.removeItem(legacyKey);
                } catch { /* Keep the legacy value readable if the OS store is unavailable. */ }
                return legacy;
              },
              set: async (key, value) => {
                await invoke("plugin_secret_set", { pluginId: plugin.id, key, value });
                localStorage.removeItem(scopedStorageKey(`secret.${key}`));
              },
              delete: async (key) => {
                await invoke("plugin_secret_delete", { pluginId: plugin.id, key });
                localStorage.removeItem(scopedStorageKey(`secret.${key}`));
              },
            },
            workspaceFolders: {
              get: async () => hostActionsRef.current.getWorkspaceFolders(),
              onChanged: (handler) => subscribeRawEvent("workspace:changed", () => handler(hostActionsRef.current.getWorkspaceFolders()), active),
            },
            workspaceTrust: {
              isTrusted: () => hostActionsRef.current.isWorkspaceTrusted(),
              onChanged: (handler) => subscribeRawEvent("workspace:trust-changed", (payload) => handler(Boolean(payload)), active),
            },
            icons: {
              register: (name, svg) => {
                const key = `${plugin.id}:${name}`;
                const sanitized = sanitizeSvg(svg);
                icons.set(key, sanitized);
                setIconRegistry((current) => ({ ...current, [key]: sanitized }));
                const dispose = () => {
                  icons.delete(key);
                  setIconRegistry((current) => {
                    const next = { ...current };
                    delete next[key];
                    return next;
                  });
                };
                track(active, dispose);
                return dispose;
              },
              unregister: (name) => {
                const key = `${plugin.id}:${name}`;
                icons.delete(key);
                setIconRegistry((current) => {
                  const next = { ...current };
                  delete next[key];
                  return next;
                });
              },
              get: (name) => icons.get(`${plugin.id}:${name}`) ?? null,
            },
            assets: {
              url: async (relativePath) => {
                const resolved = await resolvePluginAsset(relativePath);
                const bytes = await readFile(resolved);
                const url = URL.createObjectURL(new Blob([bytes], { type: mimeForPath(resolved) }));
                track(active, () => URL.revokeObjectURL(url));
                return url;
              },
              readText: async (relativePath) => readTextFile(await resolvePluginAsset(relativePath)),
              readBytes: async (relativePath) => readFile(await resolvePluginAsset(relativePath)),
              resolvePath: resolvePluginAsset,
            },
            plugins: {
              list: () => pluginsRef.current.map(({ id, name, version, description, enabled, builtin }) => ({ id, name, version, description, enabled, builtin })),
              get: (id) => {
                const entry = pluginsRef.current.find((candidate) => candidate.id === id);
                return entry ? (({ name, version, description, enabled, builtin }) => ({ id, name, version, description, enabled, builtin }))(entry) : null;
              },
              setEnabled: async (id, enabled) => {
                if (!pluginsRef.current.some((candidate) => candidate.id === id)) throw new Error(`Unknown plugin: ${id}`);
                await setEnabledRef.current(id, Boolean(enabled));
              },
              install: (pluginFiles) => installFromPluginRef.current(pluginFiles?.files),
              whenAvailable: (id) => waitFor(() => Boolean(pluginsRef.current.find((candidate) => candidate.id === id && candidate.enabled)), pluginsChangedListeners.current),
              onChanged: (handler) => {
                pluginsChangedListeners.current.add(handler);
                const dispose = () => pluginsChangedListeners.current.delete(handler);
                track(active, dispose);
                return dispose;
              },
            },
            services: {
              register: (name, implementation) => {
                pluginServices.set(name, { pluginId: plugin.id, implementation });
                serviceListeners.forEach((listener) => listener());
                const dispose = () => {
                  pluginServices.delete(name);
                  serviceListeners.forEach((listener) => listener());
                };
                track(active, dispose);
                return dispose;
              },
              get: (name) => pluginServices.get(name)?.implementation ?? null,
              whenAvailable: async (name) => {
                await waitFor(() => pluginServices.has(name), serviceListeners);
                return pluginServices.get(name)?.implementation ?? null;
              },
            },
            process: {
              isRunning: (names) => invoke<boolean>("plugin_process_is_running", { names }),
              spawn: async (executable, args = [], options) => {
                const handle = await spawnPluginProcess(invoke, plugin.id, executable, args, options);
                track(active, () => { void handle.stop().catch(() => undefined); });
                return handle;
              },
              which: (executable) => invoke<string | null>("plugin_process_which", { executable }),
              exec: (executable, args = [], options) => invoke<{ stdout: string; stderr: string; code: number | null; signal: string | null }>("plugin_process_exec", { executable, args, cwd: options?.cwd ?? null, env: options?.env ?? null, timeoutMs: options?.timeoutMs ?? 30_000 }),
            },
            pty: {
              spawn: async (executable, args = [], options) => {
                const handle = await spawnPluginPty(invoke, plugin.id, executable, args, options);
                track(active, () => { void handle.stop().catch(() => undefined); });
                return handle;
              },
            },
            ipc: {
              connectUnix: (path, options) => connectPluginSocket(invoke, plugin.id, "unix", path, options?.timeoutMs),
              connectPipe: (name, options) => connectPluginSocket(invoke, plugin.id, "pipe", name, options?.timeoutMs),
            },
            net: {
              fetch: async (url, options) => {
                const { timeoutMs, signal, ...init } = options ?? {};
                if (!timeoutMs) return fetch(url, { ...init, signal });
                const controller = new AbortController();
                const timer = window.setTimeout(() => controller.abort(), timeoutMs);
                const abort = () => controller.abort();
                signal?.addEventListener("abort", abort);
                try {
                  return await fetch(url, { ...init, signal: controller.signal });
                } finally {
                  window.clearTimeout(timer);
                  signal?.removeEventListener("abort", abort);
                }
              },
              connectTcp: (host, port, options) => connectPluginSocket(invoke, plugin.id, "tcp", `${host}:${port}`, options?.timeoutMs),
              listenHttp: (handler, options) => listenPluginHttp(invoke, plugin.id, handler, options),
              connectWebSocket: async (url, options) => {
                const socket = new WebSocket(url, options?.protocols);
                await new Promise<void>((resolve, reject) => {
                  socket.addEventListener("open", () => resolve(), { once: true });
                  socket.addEventListener("error", () => reject(new Error(`WebSocket connection failed: ${url}`)), { once: true });
                });
                const dataListeners = new Set<(data: string | Uint8Array) => void>();
                const errorListeners = new Set<(error: string) => void>();
                const closeListeners = new Set<(event: { code: number; reason: string }) => void>();
                socket.binaryType = "arraybuffer";
                socket.addEventListener("message", (event) => {
                  const data = typeof event.data === "string" ? event.data : new Uint8Array(event.data as ArrayBuffer);
                  dataListeners.forEach((listener) => listener(data));
                });
                socket.addEventListener("error", () => errorListeners.forEach((listener) => listener("WebSocket error")));
                socket.addEventListener("close", (event) => closeListeners.forEach((listener) => listener({ code: event.code, reason: event.reason })));
                const handle: PluginWebSocketHandle = {
                  send: (data) => socket.send(data),
                  close: (code, reason) => socket.close(code, reason),
                  onMessage: (listener) => { dataListeners.add(listener); return () => dataListeners.delete(listener); },
                  onError: (listener) => { errorListeners.add(listener); return () => errorListeners.delete(listener); },
                  onClose: (listener) => { closeListeners.add(listener); return () => closeListeners.delete(listener); },
                };
                track(active, () => socket.close());
                return handle;
              },
              connectEventSource: (url, options) => {
                let source = new EventSource(url);
                const messageListeners = new Set<(event: { data: string; event: string; id: string }) => void>();
                const errorListeners = new Set<(error: string) => void>();
                const attach = (instance: EventSource) => {
                  instance.addEventListener("message", (event: MessageEvent<string>) => messageListeners.forEach((listener) => listener({ data: event.data, event: event.type, id: event.lastEventId })));
                  instance.addEventListener("error", () => {
                    if (options?.reconnect === false) {
                      errorListeners.forEach((listener) => listener("EventSource error"));
                    } else {
                      instance.close();
                      window.setTimeout(() => { source = new EventSource(url); attach(source); }, 1500);
                    }
                  });
                };
                attach(source);
                const close = () => source.close();
                track(active, close);
                return {
                  onMessage: (listener) => { messageListeners.add(listener); return () => messageListeners.delete(listener); },
                  onError: (listener) => { errorListeners.add(listener); return () => errorListeners.delete(listener); },
                  close,
                };
              },
              download: async (url, destination, options) => {
                const response = await fetch(url, { signal: options?.signal });
                if (!response.ok) throw new Error(`Download failed: ${response.status} ${response.statusText}`);
                const total = Number(response.headers.get("content-length") ?? 0) || null;
                const reader = response.body?.getReader();
                const chunks: Uint8Array[] = [];
                let received = 0;
                if (reader) {
                  for (;;) {
                    const { done, value } = await reader.read();
                    if (done) break;
                    if (value) {
                      chunks.push(value);
                      received += value.length;
                      options?.onProgress?.(received, total);
                    }
                  }
                }
                const merged = new Uint8Array(received);
                let offset = 0;
                for (const chunk of chunks) { merged.set(chunk, offset); offset += chunk.length; }
                const path = resolveFilePath(destination);
                await mkdir(parentDirectoryPath(path), { recursive: true });
                await writeFile(path, merged);
                await scheduleRefresh();
                return { path: destination, bytes: received };
              },
              isOnline: () => navigator.onLine,
              onOnlineChanged: (handler) => {
                const online = () => handler(true);
                const offline = () => handler(false);
                window.addEventListener("online", online);
                window.addEventListener("offline", offline);
                const dispose = () => {
                  window.removeEventListener("online", online);
                  window.removeEventListener("offline", offline);
                };
                track(active, dispose);
                return dispose;
              },
            },
            git: {
              getRepositories: async () => {
                try {
                  const status = await hostActionsRef.current.getGitStatus() as { isRepo?: boolean } | null;
                  return status?.isRepo ? [workspaceRef.current] : [];
                } catch {
                  return [];
                }
              },
              getStatus: async () => hostActionsRef.current.getGitStatus(),
              getBranch: async () => hostActionsRef.current.getGitBranch(),
              getDiff: (_repoPath, path, options) => hostActionsRef.current.getGitDiff(path, options?.staged),
              onChanged: (_repository, handler) => {
                const timer = window.setInterval(() => handler(), 2500);
                const dispose = () => window.clearInterval(timer);
                track(active, dispose);
                return dispose;
              },
            },
            tasks: {
              registerProvider: (type, provider) => {
                taskProviders.set(`${plugin.id}:${type}`, { pluginId: plugin.id, provider });
                const dispose = () => taskProviders.delete(`${plugin.id}:${type}`);
                track(active, dispose);
                return dispose;
              },
              run: async (task) => {
                const definition = task as { command?: string; executable?: string; args?: string[]; cwd?: string; env?: Record<string, string> };
                const id = `task-${Date.now()}-${++taskCounter}`;
                const process = await spawnPluginProcess(invoke, plugin.id, definition.executable ?? definition.command ?? "", definition.args ?? [], { cwd: definition.cwd ?? workspaceRef.current, env: definition.env });
                track(active, () => { void process.stop().catch(() => undefined); });
                emitEvent("task:started", { id, task });
                const exitListeners = new Set<(event: { code: number | null }) => void>();
                process.onExit((event) => {
                  exitListeners.forEach((listener) => listener({ code: event.code }));
                  emitEvent("task:finished", { id, code: event.code });
                });
                return {
                  id,
                  stop: () => process.stop(),
                  onExit: (handler) => { exitListeners.add(handler); return () => exitListeners.delete(handler); },
                };
              },
              onStarted: (handler) => subscribeRawEvent("task:started", handler as (payload: unknown) => void, active),
              onFinished: (handler) => subscribeRawEvent("task:finished", handler as (payload: unknown) => void, active),
            },
            tests: {
              createController: (id, label) => {
                const fullId = `${plugin.id}:${id}`;
                let items: unknown[] = [];
                const dispose = () => emitEvent("tests:changed", { id: fullId, items: [], label });
                track(active, dispose);
                return {
                  id: fullId,
                  label,
                  setItems: (next) => { items = next; emitEvent("tests:changed", { id: fullId, label, items }); },
                  reportResult: (item) => emitEvent("test:result", { id: fullId, item }),
                  dispose,
                };
              },
            },
            debug: {
              registerAdapter: (type, factory) => {
                if (!type.trim()) throw new Error("A debug adapter type is required.");
                if (typeof factory !== "function") throw new Error("A debug adapter factory is required.");
                const id = `${plugin.id}:${type}`;
                let disposed = false;
                const handle = registerDebugAdapter(plugin.id, type, factory);
                const dispose = () => {
                  disposed = true;
                  handle.dispose();
                  setContribution("debugAdapters", (current) => current.filter((entry) => entry.id !== id));
                };
                track(active, dispose);
                const publish = (descriptor: PluginDebugAdapterDescriptor) => {
                  if (disposed || !isLive(active, activeModules.current.get(plugin.id))) return;
                  const contribution: PluginDebugAdapterContribution = { id, type, pluginId: plugin.id, pluginName: plugin.name, descriptor };
                  setContribution("debugAdapters", (current) => [...current.filter((entry) => entry.id !== id), contribution]);
                };
                if (handle.descriptor) publish(handle.descriptor);
                else {
                  void handle.settled.then(
                    (descriptor) => publish(descriptor),
                    (error: unknown) => {
                      notify(`Could not register debug adapter ${type}: ${String(error)}`);
                    },
                  );
                }
                return dispose;
              },
              start: async (configuration) => {
                const config = (configuration ?? {}) as { type?: string };
                if (!config.type) throw new Error("Debug configuration requires a type.");
                const descriptor = await resolveDebugAdapter(config.type);
                const workspace = workspaceRef.current;
                if (!workspace) throw new Error("Open a workspace first.");
                const id = `debug-${Date.now()}-${++debugCounter}`;
                let breakpoints: unknown[];
                try {
                  const loaded: unknown = await invoke("debug_breakpoints_load", { workspace });
                  breakpoints = Array.isArray(loaded) ? (loaded as unknown[]) : [];
                } catch {
                  breakpoints = [];
                }
                await invoke("debug_start", {
                  request: {
                    id,
                    adapter: {
                      protocol: descriptor.protocol ?? "dap",
                      command: descriptor.command,
                      args: descriptor.args ?? [],
                      cwd: descriptor.cwd,
                      env: descriptor.env ?? {},
                    },
                    configuration,
                    cwd: workspace,
                    breakpoints,
                  },
                });
                activeDebugSession = { id, configuration, pluginId: plugin.id };
                emitEvent("debug:session-changed", { id, configuration, pluginId: plugin.id });
                return {
                  id,
                  stop: async () => {
                    await invoke("debug_stop", { id });
                    if (activeDebugSession?.id === id) {
                      activeDebugSession = null;
                      emitEvent("debug:session-changed", null);
                    }
                  },
                };
              },
              stop: async (sessionId) => {
                await invoke("debug_stop", { id: sessionId });
                if (activeDebugSession?.id === sessionId) {
                  activeDebugSession = null;
                  emitEvent("debug:session-changed", null);
                }
              },
              getActiveSession: () => activeDebugSession ? { id: activeDebugSession.id, configuration: activeDebugSession.configuration, pluginId: activeDebugSession.pluginId } : null,
              onSessionChanged: (handler) => {
                let closed = false;
                let unlisten: (() => void) | null = null;
                const dispose = () => {
                  closed = true;
                  unlisten?.();
                };
                track(active, dispose);
                void listen<{ id: string; status: string }>("debug:state", (event) => {
                  if (closed) return;
                  const state = event.payload;
                  if (state.status === "stopped") {
                    if (activeDebugSession?.id === state.id) activeDebugSession = null;
                    handler(null);
                  } else if (activeDebugSession?.id === state.id) {
                    handler({ id: state.id, status: state.status, configuration: activeDebugSession.configuration, pluginId: activeDebugSession.pluginId });
                  } else {
                    handler({ id: state.id, status: state.status });
                  }
                }).then((stop) => {
                  if (closed) stop();
                  else unlisten = stop;
                }).catch(() => undefined);
                return dispose;
              },
            },
            auth: {
              registerProvider: (id, provider) => {
                authProviders.set(`${plugin.id}:${id}`, provider);
                const dispose = () => authProviders.delete(`${plugin.id}:${id}`);
                track(active, dispose);
                return dispose;
              },
              getSession: async (providerId, scopes, options) => {
                const provider = authProviders.get(providerId.includes(":") ? providerId : `${plugin.id}:${providerId}`);
                if (!provider) throw new Error(`Unknown authentication provider: ${providerId}`);
                const existing = await provider.getSessions?.(scopes);
                if (existing) return existing;
                if (!options?.createIfNone) return null;
                return provider.createSession?.(scopes) ?? null;
              },
            },
            links: {
              registerUriHandler: (handler) => {
                linkHandlers.set(`${plugin.id}:${++linkCounter}`, { pluginId: plugin.id, handler });
                const key = `${plugin.id}:${linkCounter}`;
                const dispose = () => linkHandlers.delete(key);
                track(active, dispose);
                return dispose;
              },
              createCallbackUrl: (path) => `arc://plugin/${plugin.id}/${path.replace(/^\/+/, "")}`,
            },
            mcp: {
              registerServer: (id, definition) => {
                const key = id.includes(":") ? id : `${plugin.id}:${id}`;
                mcpServers.set(key, { pluginId: plugin.id, definition, state: "registered" });
                const dispose = () => {
                  void disconnectMcp(key);
                  mcpServers.delete(key);
                };
                track(active, dispose);
                return dispose;
              },
              unregisterServer: (id) => {
                const key = resolveKey(plugin.id, id);
                void disconnectMcp(key);
                mcpServers.delete(key);
              },
              listServers: () => [...mcpServers.entries()].flatMap(([id, entry]) => entry.pluginId === plugin.id ? [{ id, state: entry.state, definition: { ...entry.definition, env: undefined } }] : []),
              getServer: (id) => {
                const entry = mcpServers.get(resolveKey(plugin.id, id));
                return entry ? { id: resolveKey(plugin.id, id), state: entry.state, definition: { ...entry.definition, env: undefined } } : null;
              },
              connect: async (id, options) => {
                const key = resolveKey(plugin.id, id);
                const handle = await connectMcp(key, options?.timeoutMs);
                track(active, () => { void disconnectMcp(key).catch(() => undefined); });
                return handle;
              },
              disconnect: (id) => disconnectMcp(resolveKey(plugin.id, id)),
              restart: async (id) => {
                const key = resolveKey(plugin.id, id);
                await disconnectMcp(key);
                return connectMcp(key);
              },
              getCapabilities: (id) => mcpServers.get(resolveKey(plugin.id, id))?.capabilities ?? null,
              onServerChanged: (handler) => subscribeMcp("server", handler as (payload: unknown) => void, active),
              onLog: (handler) => subscribeMcp("log", handler as (payload: unknown) => void, active),
              setLogLevel: async (serverId, level) => { await mcpRequest(resolveKey(plugin.id, serverId), "logging/setLevel", { level }); },
              ping: async (serverId, options) => {
                try {
                  await withTimeout(mcpRequest(resolveKey(plugin.id, serverId), "ping", {}), options?.timeoutMs ?? 5000);
                  return true;
                } catch {
                  return false;
                }
              },
              listTools: (serverId, options) => mcpRequest(resolveKey(plugin.id, serverId), "tools/list", options ?? {}),
              callTool: (serverId, name, args, options) => withTimeout(mcpRequest(resolveKey(plugin.id, serverId), "tools/call", { name, arguments: args ?? {} }), options?.timeoutMs ?? 60_000),
              onToolsChanged: (serverId, handler) => {
                const key = resolveKey(plugin.id, serverId);
                return subscribeMcp("tools", (payload) => { if ((payload as { id?: string })?.id === key) handler(); }, active);
              },
              listResources: (serverId, options) => mcpRequest(resolveKey(plugin.id, serverId), "resources/list", options ?? {}),
              listResourceTemplates: (serverId, options) => mcpRequest(resolveKey(plugin.id, serverId), "resources/templates/list", options ?? {}),
              readResource: (serverId, uri) => mcpRequest(resolveKey(plugin.id, serverId), "resources/read", { uri }),
              subscribeResource: (serverId, uri, handler) => {
                const key = resolveKey(plugin.id, serverId);
                const listener = () => handler();
                const set = mcpResourceSubscriptions.get(key) ?? new Map<string, () => void>();
                set.set(uri, listener);
                mcpResourceSubscriptions.set(key, set);
                void mcpRequest(key, "resources/subscribe", { uri }).catch(() => undefined);
                const dispose = () => {
                  set.delete(uri);
                  void mcpRequest(key, "resources/unsubscribe", { uri }).catch(() => undefined);
                };
                track(active, dispose);
                return dispose;
              },
              onResourcesChanged: (serverId, handler) => {
                const key = resolveKey(plugin.id, serverId);
                return subscribeMcp("resources", (payload) => { if ((payload as { id?: string })?.id === key) handler(); }, active);
              },
              listPrompts: (serverId, options) => mcpRequest(resolveKey(plugin.id, serverId), "prompts/list", options ?? {}),
              getPrompt: (serverId, name, args) => mcpRequest(resolveKey(plugin.id, serverId), "prompts/get", { name, arguments: args ?? {} }),
              onPromptsChanged: (serverId, handler) => {
                const key = resolveKey(plugin.id, serverId);
                return subscribeMcp("prompts", (payload) => { if ((payload as { id?: string })?.id === key) handler(); }, active);
              },
              complete: (serverId, reference, argument) => mcpRequest(resolveKey(plugin.id, serverId), "completion/complete", { ref: reference, argument }),
              setRoots: async (serverId, roots) => {
                const key = resolveKey(plugin.id, serverId);
                const entry = mcpServers.get(key);
                if (!entry?.client) throw new Error("MCP server is not connected.");
                mcpRoots.set(key, roots);
                await entry.client.notify("notifications/roots/list_changed");
              },
              onSamplingRequest: (handler) => subscribeHostHandler(mcpHostHandlers.sampling, handler, active),
              onElicitationRequest: (handler) => subscribeHostHandler(mcpHostHandlers.elicitation, handler, active),
              onAuthorizationRequired: (handler) => subscribeHostHandler(mcpHostHandlers.authorization, handler, active),
              exposeTool: (definition, handler) => exposeMcp("tool", definition, handler, plugin.id, active),
              exposeResource: (definition, handler) => exposeMcp("resource", definition, handler, plugin.id, active),
              exposeResourceTemplate: (definition, handler) => exposeMcp("resourceTemplate", definition, handler, plugin.id, active),
              exposePrompt: (definition, handler) => exposeMcp("prompt", definition, handler, plugin.id, active),
              notifyResourceChanged: (uri) => {
                emitEvent("mcp:resource-changed", { uri });
                emitMcpEvent("exposure-changed", { pluginId: plugin.id, uri });
              },
              getExposure: () => {
                void ensureArcMcpServer();
                const own = [...mcpExposures.values()].filter((entry) => entry.pluginId === plugin.id);
                return {
                  tools: own.flatMap((entry) => entry.kind === "tool" ? [entry.definition] : []),
                  resources: own.flatMap((entry) => entry.kind === "resource" ? [entry.definition] : []),
                  resourceTemplates: own.flatMap((entry) => entry.kind === "resourceTemplate" ? [entry.definition] : []),
                  prompts: own.flatMap((entry) => entry.kind === "prompt" ? [entry.definition] : []),
                  serverUrl: arcMcpServerUrl,
                  pluginServerUrl: arcMcpServerUrl ? `${arcMcpServerUrl}/plugin/${encodeURIComponent(plugin.id)}` : "",
                  authorization: arcMcpServerUrl ? `Bearer ${arcMcpToken}` : null,
                };
              },
              onExposureChanged: (handler) => subscribeMcp("exposure-changed", (payload) => {
                if (!payload || (payload as { pluginId?: string }).pluginId === plugin.id) handler();
              }, active),
            },
            localServer: {
              start: (root, entry = "") => invoke<{ root: string; url: string }>("plugin_local_server_start", { pluginId: plugin.id, root, entry }),
              stop: () => invoke<boolean>("plugin_local_server_stop", { pluginId: plugin.id }),
            },
            registerAction,
            registerGroup,
            registerContextMenuItem,
          };
          const cleanup = await pluginModule.activate(api);
          if (typeof cleanup === "function") {
            if (isLive(active)) active.cleanup = cleanup;
            else cleanup();
          }
        } catch (error) {
          if (isLive(active)) notify(`Could not activate plugin ${plugin.name}: ${String(error)}`);
          teardownActivePlugin(active, { shutdown: false });
          if (activeModules.current.get(plugin.id) === active) activeModules.current.delete(plugin.id);
        }
      })();
    }
  }, [notify, plugins]);

  useEffect(() => () => {
    for (const active of activeModules.current.values()) teardownActivePlugin(active, { shutdown: true });
    activeModules.current.clear();
  }, []);

  useEffect(() => {
    pluginsChangedListeners.current.forEach((listener) => {
      try { listener(); } catch { /* Plugin listeners must not interrupt plugin state updates. */ }
    });
  }, [plugins]);

  const formatWithPlugins = useCallback(async (path: string, name: string, content: string): Promise<string | null> => {
    const extension = extensionOf(name);
    const languageContribution = languagesRef.current.find((entry) =>
      (entry.extensions ?? []).map((value) => value.toLowerCase()).includes(extension) ||
      (entry.filenames ?? []).some((value) => value.toLowerCase() === name.toLowerCase()),
    );
    const language = languageContribution?.id ?? extension;
    const providers = languageProvidersForKind("formatting").filter((entry) => selectorMatches(entry.selector, language, "file", path));
    for (const entry of providers) {
      const provider = entry.provider as PluginFormattingProvider;
      try {
        const formatted = await provider.provideFormatting({ path, language, text: content });
        if (typeof formatted === "string") return formatted;
      } catch (error) {
        notify(`Plugin formatter failed: ${String(error)}`);
      }
    }
    return null;
  }, [notify]);

  const applyWillSave = useCallback(async (path: string, content: string): Promise<string> => {
    let next = content;
    for (const { handler } of willSaveHandlers.values()) {
      try {
        const result = await handler({ path, content: next });
        if (typeof result === "string") next = result;
      } catch (error) {
        notify(`Plugin will-save handler failed: ${String(error)}`);
      }
    }
    return next;
  }, [notify]);

  const installPluginFromFiles = useCallback(async (
    files: Map<string, Uint8Array>,
    options: { preserveEnabledState?: boolean; enabled?: boolean; marketplace?: boolean } = {},
  ): Promise<PluginManifest> => {
    if (files.size === 0) throw new Error("Plugin contains no files.");
    for (const path of files.keys()) assertSafePluginFile(path);
    const manifestBytes = files.get("plugin.json");
    if (!manifestBytes) throw new Error("Plugin is missing plugin.json.");
    let parsed: unknown;
    try {
      parsed = JSON.parse(new TextDecoder().decode(manifestBytes));
    } catch {
      throw new Error("plugin.json is not valid JSON.");
    }
    const manifest = parseManifest(parsed);
    const sourceBytes = files.get(manifest.main);
    if (!sourceBytes) throw new Error("Plugin is missing main.js.");
    const source = new TextDecoder().decode(sourceBytes);

    const root = await join(await appDataDir(), "plugins");
    await mkdir(root, { recursive: true });
    const destination = await join(root, manifest.id);
    const replacing = await exists(destination);
    const staging = await join(
      await appDataDir(),
      `plugin-import-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    );
    try {
      await mkdir(staging, { recursive: true });
      for (const [path, bytes] of files) {
        if (path === "plugin.json") continue;
        const parts = path.split("/");
        if (parts.length > 1) {
          await mkdir(await join(staging, ...parts.slice(0, -1)), { recursive: true });
        }
        await writeFile(await join(staging, ...parts), bytes);
      }
      await writeTextFile(await join(staging, "plugin.json"), JSON.stringify(manifest, null, 2));
    } catch (error) {
      await remove(staging, { recursive: true }).catch(() => undefined);
      throw error;
    }
    if (replacing) {
      const backup = await join(
        await appDataDir(),
        `plugin-backup-${manifest.id}-${Date.now()}`,
      );
      await renameFile(destination, backup);
      try {
        await renameFile(staging, destination);
      } catch (error) {
        await renameFile(backup, destination).catch(() => undefined);
        await remove(staging, { recursive: true }).catch(() => undefined);
        throw error;
      }
      await remove(backup, { recursive: true }).catch(() => undefined);
    } else {
      await renameFile(staging, destination);
    }

    const disabled = readDisabledIds();
    const enabled = options.enabled ?? (options.preserveEnabledState ? !disabled.has(manifest.id) : true);
    if (enabled) disabled.delete(manifest.id);
    else disabled.add(manifest.id);
    localStorage.setItem(disabledStorageKey, JSON.stringify([...disabled]));
    const marketplace = readMarketplaceVersions();
    if (options.marketplace) marketplace[manifest.id] = manifest.version;
    else delete marketplace[manifest.id];
    writeMarketplaceVersions(marketplace);
    const nextPlugin: InstalledPlugin = { ...manifest, enabled, builtin: false };
    if (enabled) nextPlugin.source = source;
    setPlugins((current) => [
      ...current.filter((plugin) => plugin.id !== manifest.id),
      nextPlugin,
    ]);
    return manifest;
  }, []);

  const installFromPlugin = useCallback(async (files: unknown) => {
    if (!files || typeof files !== "object" || Array.isArray(files)) throw new Error("files must map paths to text, for example { \"plugin.json\": \"...\", \"main.js\": \"...\" }.");
    const encoder = new TextEncoder();
    const bytes = new Map<string, Uint8Array>();
    for (const [path, content] of Object.entries(files)) {
      if (typeof content !== "string") throw new Error(`${path} must be text.`);
      bytes.set(path, encoder.encode(content));
    }
    let manifest: PluginManifest;
    try {
      manifest = parseManifest(JSON.parse(new TextDecoder().decode(bytes.get("plugin.json") ?? new Uint8Array())));
    } catch (error) {
      throw new Error(`plugin.json is invalid: ${error instanceof Error ? error.message : String(error)}`, { cause: error });
    }
    if (builtinPackages.some((builtin) => builtin.manifest.id === manifest.id)) throw new Error(`The plugin ID ${manifest.id} is reserved by a built-in plugin.`);
    const replacing = pluginsRef.current.some((plugin) => plugin.id === manifest.id);
    if (!(await confirmPluginInstall(`${replacing ? "Replace" : "Install"} “${manifest.name}”?`, replacing ? "Replace" : "Install"))) return null;
    const installed = await installPluginFromFiles(bytes);
    return { id: installed.id, name: installed.name };
  }, [installPluginFromFiles]);
  useLayoutEffect(() => {
    installFromPluginRef.current = installFromPlugin;
  }, [installFromPlugin]);

  const importFromArchive = useCallback(async () => {
    const selected = await open({
      multiple: false,
      title: "Import plugin ZIP",
      filters: [{ name: "Plugin archive", extensions: ["zip"] }],
    });
    if (typeof selected !== "string") return;

    const archive = await JSZip.loadAsync(await readFile(selected));
    const entries = Object.values(archive.files);
    const manifestEntries = entries
      .filter((entry) => !entry.dir && /(^|\/)plugin\.json$/.test(entry.name))
      .sort((a, b) => a.name.split("/").length - b.name.split("/").length);
    const manifestEntry = manifestEntries[0];
    if (!manifestEntry) throw new Error("Plugin ZIP is missing plugin.json.");
    const base = manifestEntry.name.slice(0, manifestEntry.name.length - "plugin.json".length);
    if (base.startsWith("/") || /^[a-z]:/i.test(base) || base.split("/").some((part) => part === "..")) {
      throw new Error("Plugin ZIP contains an unsafe path.");
    }
    const manifest = parseManifest(JSON.parse(await manifestEntry.async("string")));
    if (!(await confirmPluginInstall(`Import “${manifest.name}”?`, "Import"))) return;

    const files = new Map<string, Uint8Array>();
    for (const entry of entries) {
      if (entry.dir || !entry.name.startsWith(base)) continue;
      const relative = entry.name.slice(base.length);
      if (!relative) continue;
      assertSafePluginFile(relative);
      files.set(relative, await entry.async("uint8array"));
    }
    if (!files.has("plugin.json")) throw new Error("Plugin ZIP is missing plugin.json.");
    if (!files.has("main.js")) throw new Error("Plugin ZIP is missing main.js.");

    const destination = await join(await appDataDir(), "plugins", manifest.id);
    if (await exists(destination) && !window.confirm(`Replace installed plugin “${manifest.name}”?`)) return;
    await installPluginFromFiles(files);
  }, [installPluginFromFiles]);

  const installFromMarketplace = useCallback(async (entry: MarketplaceEntry) => {
    const files = await fetchPluginFiles(entry);
    const manifestBytes = files.get("plugin.json");
    if (!manifestBytes) throw new Error("Plugin is missing plugin.json.");
    const manifest = parseManifest(JSON.parse(new TextDecoder().decode(manifestBytes)));
    if (manifest.version !== entry.version) {
      throw new Error(`Registry version for ${manifest.name} does not match plugin.json.`);
    }
    const installed = pluginsRef.current.find((plugin) => plugin.id === manifest.id);
    if (installed) {
      if (compareVersions(installed.version, manifest.version) >= 0) {
        throw new Error(`${manifest.name} is already installed.`);
      }
      if (!(await confirmPluginInstall(`Update “${manifest.name}” from ${installed.version} to ${manifest.version}?`, "Update"))) return null;
    } else if (!(await confirmPluginInstall(`Install “${manifest.name}”${entry.author ? ` by ${entry.author}` : ""}?`, "Install"))) {
      return null;
    }
    return installPluginFromFiles(files, { preserveEnabledState: true, marketplace: true });
  }, [installPluginFromFiles]);

  const installBuiltin = useCallback(async (id: string) => {
    const builtin = builtinPackages.find((plugin) => plugin.manifest.id === id);
    if (!builtin) throw new Error("Unknown built-in plugin.");
    const root = await join(await appDataDir(), "plugins");
    const folder = await join(root, id);
    if (await exists(folder)) return;
    const source = await loadBuiltinSource(builtin.sourcePath);
    await writePluginFiles(folder, builtin.manifest, source, await loadBuiltinIcon(builtin.iconPath), builtin.extraFiles);
    const disabled = readDisabledIds();
    disabled.delete(id);
    localStorage.setItem(disabledStorageKey, JSON.stringify([...disabled]));
    setPlugins((current) => [...current, { ...builtin.manifest, source, enabled: true, builtin: true }]);
  }, []);

  const setEnabled = useCallback(async (id: string, enabled: boolean) => {
    const token = (toggleTokens.current.get(id) ?? 0) + 1;
    toggleTokens.current.set(id, token);
    const plugin = pluginsRef.current.find((entry) => entry.id === id);
    if (!plugin) return;
    let source = plugin.source;
    if (enabled && source === undefined) {
      try {
        source = await readTextFile(await join(pluginDirectoryRef.current, plugin.id, plugin.main));
      } catch (error) {
        notify(`Could not load plugin ${plugin.name}: ${String(error)}`);
        return;
      }
      if (toggleTokens.current.get(id) !== token) return;
    }
    const disabled = readDisabledIds();
    if (enabled) disabled.delete(id);
    else disabled.add(id);
    localStorage.setItem(disabledStorageKey, JSON.stringify([...disabled]));
    setPlugins((current) => current.map((entry) => entry.id === id
      ? { ...entry, enabled, source: enabled ? source : undefined }
      : entry));
  }, [notify]);
  useLayoutEffect(() => {
    setEnabledRef.current = setEnabled;
  }, [setEnabled]);

  const uninstall = useCallback(async (id: string) => {
    const folder = await join(await appDataDir(), "plugins", id);
    await remove(folder, { recursive: true });
    setPlugins((current) => current.filter((plugin) => plugin.id !== id));
    const disabled = readDisabledIds();
    disabled.delete(id);
    localStorage.setItem(disabledStorageKey, JSON.stringify([...disabled]));
    const marketplace = readMarketplaceVersions();
    delete marketplace[id];
    writeMarketplaceVersions(marketplace);
  }, []);

  const getProfilePlugins = useCallback(() => {
    const marketplace = readMarketplaceVersions();
    const managed: ProfilePlugin[] = [];
    const localNames: string[] = [];
    for (const plugin of pluginsRef.current) {
      if (plugin.builtin) continue;
      if (Object.hasOwn(marketplace, plugin.id)) {
        managed.push({ id: plugin.id, version: plugin.version, enabled: plugin.enabled });
      } else {
        localNames.push(plugin.name);
      }
    }
    managed.sort((left, right) => left.id.localeCompare(right.id));
    localNames.sort((left, right) => left.localeCompare(right));
    return { managed, localNames };
  }, []);

  const applyProfilePlugins = useCallback(async (
    desired: ProfilePlugin[],
    options: { beforeApply?: () => Promise<void> } = {},
  ): Promise<string[]> => {
    if (!Array.isArray(desired)) throw new Error("Profile plugins must be a list.");
    const seen = new Set<string>();
    for (const target of desired) {
      if (
        !target ||
        typeof target.id !== "string" ||
        !/^[a-z0-9][a-z0-9._-]{1,63}$/.test(target.id) ||
        typeof target.version !== "string" ||
        !target.version.trim() ||
        typeof target.enabled !== "boolean" ||
        seen.has(target.id)
      ) {
        throw new Error("Profile plugins contain an invalid entry.");
      }
      seen.add(target.id);
      if (builtinPackages.some((builtin) => builtin.manifest.id === target.id)) {
        throw new Error(`Plugin ID ${target.id} is reserved by a built-in plugin.`);
      }
    }
    const localPluginNames = () => {
      const marketplace = readMarketplaceVersions();
      return pluginsRef.current
        .filter((plugin) => !plugin.builtin && !Object.hasOwn(marketplace, plugin.id))
        .map((plugin) => plugin.name)
        .sort((left, right) => left.localeCompare(right));
    };
    const assertNoLocalCollisions = () => {
      const local = pluginsRef.current.filter((plugin) => {
        if (plugin.builtin) return false;
        return !Object.hasOwn(readMarketplaceVersions(), plugin.id);
      });
      for (const target of desired) {
        const collision = local.find((plugin) => plugin.id === target.id);
        if (collision) {
          throw new Error(`Cannot apply plugin ${target.id}: local plugin “${collision.name}” uses the same ID.`);
        }
      }
    };
    assertNoLocalCollisions();
    const prepared: { desired: ProfilePlugin; files: Map<string, Uint8Array> }[] = [];
    if (desired.length > 0) {
      const { index } = await fetchRegistryIndex();
      const entries = new Map(
        index.plugins
          .filter((entry) => entry.type === "plugin")
          .map((entry) => [entry.id, entry]),
      );
      for (const target of desired) {
        const entry = entries.get(target.id);
        if (!entry) {
          throw new Error(`Plugin ${target.id} is not in the marketplace registry.`);
        }
        if (entry.version !== target.version) {
          throw new Error(
            `Marketplace version ${entry.version} does not match profile version ${target.version} for ${target.id}.`,
          );
        }
      }
      for (const target of desired) {
        const entry = entries.get(target.id) as MarketplaceEntry;
        const files = await fetchPluginFiles(entry);
        const manifestBytes = files.get("plugin.json");
        if (!manifestBytes) throw new Error(`Plugin ${target.id} is missing plugin.json.`);
        let parsed: unknown;
        try {
          parsed = JSON.parse(new TextDecoder().decode(manifestBytes));
        } catch {
          throw new Error(`Plugin ${target.id} has an invalid plugin.json.`);
        }
        const manifest = parseManifest(parsed);
        if (manifest.id !== target.id) {
          throw new Error(`Plugin ${target.id} plugin.json ID does not match the marketplace entry.`);
        }
        if (manifest.version !== target.version) {
          throw new Error(`Plugin ${target.id} plugin.json version does not match the profile.`);
        }
        if (!files.has(manifest.main)) throw new Error(`Plugin ${target.id} is missing main.js.`);
        prepared.push({ desired: target, files });
      }
    }
    assertNoLocalCollisions();
    const skippedLocalNames = localPluginNames();
    if (options.beforeApply) await options.beforeApply();
    for (const item of prepared) {
      await installPluginFromFiles(item.files, {
        enabled: item.desired.enabled,
        marketplace: true,
      });
    }
    const desiredIds = new Set(desired.map((plugin) => plugin.id));
    const marketplace = readMarketplaceVersions();
    for (const id of Object.keys(marketplace)) {
      if (desiredIds.has(id)) continue;
      const folder = await join(await appDataDir(), "plugins", id);
      if (await exists(folder)) await remove(folder, { recursive: true });
      setPlugins((current) => current.filter((plugin) => plugin.id !== id));
      const disabled = readDisabledIds();
      disabled.delete(id);
      localStorage.setItem(disabledStorageKey, JSON.stringify([...disabled]));
      const records = readMarketplaceVersions();
      delete records[id];
      writeMarketplaceVersions(records);
    }
    return skippedLocalNames;
  }, [installPluginFromFiles]);

  useEffect(() => {
    let disposed = false;
    void getMonaco().then((monaco) => {
      if (disposed) return;
      providerDisposables.current?.dispose();
      const languageDisposable = registerMonacoPluginLanguages(monaco, languages);
      const providerDisposable = registerMonacoPluginProviders({
        monaco,
        languages,
        providers: listLanguageProviders(),
        workspace,
        getModelByPath: getModel,
        runCommand: async (id) => {
          if (!pluginCommandRunner) throw new Error("Plugin commands are not ready.");
          await pluginCommandRunner(id);
        },
        notify,
      });
      providerDisposables.current = {
        dispose: () => {
          languageDisposable.dispose();
          providerDisposable.dispose();
        },
      };
    });
    return () => {
      disposed = true;
      providerDisposables.current?.dispose();
      providerDisposables.current = null;
    };
  }, [languages, providerVersion, workspace, notify]);

  return {
    plugins,
    actions,
    toolbarGroups,
    contextMenuItems,
    commands,
    statusItems,
    panels,
    languages,
    debugAdapters,
    conditionMatches: pluginConditionMatches,
    languageCommands: {
      workspaceSymbols: pluginWorkspaceSymbols,
    },
    keybindings,
    icons: iconRegistry,
    emitEvent,
    pluginDirectory,
    availableBuiltins,
    importFromArchive,
    reloadPlugins,
    pluginsLoading,
    installFromMarketplace,
    installBuiltin,
    setEnabled,
    uninstall,
    getProfilePlugins,
    applyProfilePlugins,
    formatWithPlugins,
    applyWillSave,
  };
}

function pluginWorkspacePath(root: string, path: string, allowRoot = false): string {
  if (!root) throw new Error("Open a workspace first.");
  const normalized = path.replaceAll('\\', "/");
  const parts = normalized.split("/").filter(Boolean);
  if (!allowRoot && !parts.length) throw new Error("Workspace path is required.");
  if (normalized.startsWith("/") || /^[a-z]:/i.test(normalized) || parts.some((part) => part === "." || part === "..")) {
    throw new Error("Plugin file paths must stay inside the workspace.");
  }
  const separator = root.includes("\\") ? "\\" : "/";
  return parts.length ? `${root.replace(/[\\/]$/, "")}${separator}${parts.join(separator)}` : root;
}

function parentDirectoryPath(path: string): string {
  return parentPath(path) || ".";
}

async function hasBuiltinExtraFiles(folder: string, extraFiles?: Record<string, string>): Promise<boolean> {
  for (const [relativePath, expected] of Object.entries(extraFiles ?? {})) {
    try {
      if ((await readTextFile(await join(folder, relativePath))) !== expected) return false;
    } catch {
      return false;
    }
  }
  return true;
}

async function writePluginFiles(folder: string, manifest: PluginManifest, source: string, iconSource?: string, extraFiles?: Record<string, string>) {
  await mkdir(folder, { recursive: true });
  await writeTextFile(await join(folder, "plugin.json"), JSON.stringify(manifest, null, 2));
  await writeTextFile(await join(folder, manifest.main), source);
  if (iconSource !== undefined && manifest.icon) {
    await writeTextFile(await join(folder, manifest.icon), iconSource);
  }
  for (const [relativePath, content] of Object.entries(extraFiles ?? {})) {
    assertSafePluginFile(relativePath);
    await writeTextFile(await join(folder, relativePath), content);
  }
}

function assertSafePluginFile(path: string) {
  if (
    !path ||
    path.startsWith("/") ||
    path.startsWith("\\") ||
    path.includes("\\") ||
    /^[a-z]:/i.test(path) ||
    path.split("/").some((part) => !part || part === "." || part === "..")
  ) {
    throw new Error("Plugin files must use safe relative paths.");
  }
}

const SUPPORTED_CAPABILITIES = new Set([
  "lifecycle", "timers", "workers", "editor.context", "editor.edits", "editor.decorations",
  "editor.diff", "editor.contentProvider", "editor.customEditor", "editor.willSave",
  "languages", "languages.providers", "languages.server", "diagnostics", "workspaceFolders",
  "workspaceTrust", "files", "files.streams", "files.watch", "files.search", "files.trash",
  "files.providers", "files.icons", "paths", "process", "process.spawn", "pty", "ipc", "net", "net.sockets",
  "net.http", "net.websocket", "net.eventsource", "net.download", "icons", "assets", "ui",
  "ui.quickpick", "ui.input", "ui.progress", "ui.notifications", "ui.output", "ui.menus",
  "ui.views", "configuration", "secrets", "storage.workspace", "commands", "keybindings",
  "plugins", "services", "themes", "window", "git", "tasks", "tests", "debug", "auth",
  "links", "mcp", "mcp.client", "mcp.exposure", "agents", "speech",
]);

type FileInfoWithTimes = {
  isFile: boolean;
  isDirectory: boolean;
  isSymlink: boolean;
  size: number;
  mtime?: string | number | Date | null;
  atime?: string | number | Date | null;
  birthtime?: string | number | Date | null;
};

type PluginFileProvider = {
  read: (path: string) => Promise<Uint8Array>;
  write?: (path: string, bytes: Uint8Array) => Promise<void>;
  list?: (path: string) => Promise<{ name: string; kind: "file" | "directory" }[]>;
};

const fileProviders = new Map<string, PluginFileProvider>();
const icons = new Map<string, string>();
const pluginServices = new Map<string, { pluginId: string; implementation: unknown }>();
const serviceListeners = new Set<() => void>();
const willSaveHandlers = new Map<string, { pluginId: string; handler: (event: { path: string; content: string }) => string | void | Promise<string | void> }>();
const contentProviders = new Map<string, { read: (uri: string) => string | Promise<string>; write?: (uri: string, content: string) => void | Promise<void> }>();
const customEditors = new Map<string, { mount: (container: HTMLElement, context: { path: string; read: () => Promise<string> }) => void | (() => void) }>();
const decorationTypes = new Map<string, { className?: string; style?: string; gutter?: boolean; inlineClassName?: string; linesDecorationsClassName?: string; disposeStyle?: () => void }>();
const pluginDecorationIds = new Map<string, string[]>();
const pluginLanguageProviders = new Map<PluginLanguageProviderKind, PluginLanguageProviderEntry[]>();
const noLanguageProviders: PluginLanguageProviderEntry[] = [];
const pluginContextValues = new Map<string, Map<string, unknown>>();

function addPluginLanguageProvider(entry: PluginLanguageProviderEntry) {
  const providers = pluginLanguageProviders.get(entry.kind);
  if (providers) providers.push(entry);
  else pluginLanguageProviders.set(entry.kind, [entry]);
}

function removePluginLanguageProvider(entry: PluginLanguageProviderEntry) {
  const providers = pluginLanguageProviders.get(entry.kind);
  if (!providers) return;
  const index = providers.indexOf(entry);
  if (index >= 0) providers.splice(index, 1);
  if (!providers.length) pluginLanguageProviders.delete(entry.kind);
}

function removePluginLanguageProvidersForPlugin(pluginId: string) {
  for (const [kind, providers] of pluginLanguageProviders) {
    const remaining = providers.filter((entry) => entry.pluginId !== pluginId);
    if (remaining.length) pluginLanguageProviders.set(kind, remaining);
    else pluginLanguageProviders.delete(kind);
  }
}

function languageProvidersForKind(kind: PluginLanguageProviderKind): PluginLanguageProviderEntry[] {
  return pluginLanguageProviders.get(kind) ?? noLanguageProviders;
}

function listLanguageProviders(): PluginLanguageProviderEntry[] {
  return [...pluginLanguageProviders.values()].flat();
}

function setPluginContextValue(pluginId: string, key: string, value: unknown) {
  const values = pluginContextValues.get(pluginId) ?? new Map<string, unknown>();
  values.set(key, value);
  pluginContextValues.set(pluginId, values);
}

function pluginConditionMatches(pluginId: string, condition?: string): boolean {
  if (!condition) return true;
  const values = pluginContextValues.get(pluginId);
  const evaluate = (expression: string): boolean => {
    const trimmed = expression.trim();
    if (!trimmed) return true;
    if (trimmed.includes("||")) return trimmed.split("||").some(evaluate);
    if (trimmed.includes("&&")) return trimmed.split("&&").every(evaluate);
    const negated = trimmed.startsWith("!");
    const body = negated ? trimmed.slice(1).trim() : trimmed;
    let result: boolean;
    const comparison = /^([\w.-]+)\s*(==|!=)\s*(.+)$/.exec(body);
    if (comparison) {
      const actual = values?.get(comparison[1]);
      const expected = comparison[3].replaceAll(/^['"]|['"]$/g, "");
      result = comparison[2] === "==" ? String(actual ?? "") === expected : String(actual ?? "") !== expected;
    } else {
      result = Boolean(values?.get(body));
    }
    return negated ? !result : result;
  };
  try { return evaluate(condition); } catch { return false; }
}
let decorationCounter = 0;
let willSaveCounter = 0;
let taskCounter = 0;
let debugCounter = 0;
let linkCounter = 0;
let activeDebugSession: { id: string; configuration: unknown; pluginId: string } | null = null;
const taskProviders = new Map<string, { pluginId: string; provider: { provideTasks: () => unknown[] | Promise<unknown[]>; resolveTask?: (task: unknown) => unknown } }>();

type DebugAdapterRegistryEntry = {
  id: string;
  type: string;
  descriptor?: PluginDebugAdapterDescriptor;
  pending?: Promise<PluginDebugAdapterDescriptor>;
};

const debugAdapterRegistry = new Map<string, DebugAdapterRegistryEntry>();

export type RegisteredDebugAdapter = {
  dispose: () => void;
  descriptor?: PluginDebugAdapterDescriptor;
  settled: Promise<PluginDebugAdapterDescriptor>;
};

export function registerDebugAdapter(
  pluginId: string,
  type: string,
  factory: PluginDebugAdapterFactory,
): RegisteredDebugAdapter {
  const id = `${pluginId}:${type}`;
  const entry: DebugAdapterRegistryEntry = { id, type };
  const dispose = () => {
    if (debugAdapterRegistry.get(id) === entry) debugAdapterRegistry.delete(id);
  };
  const result = factory();
  if (result && typeof (result as PromiseLike<unknown>).then === "function") {
    const pending = Promise.resolve(result).then((raw) => normalizeDebugAdapterDescriptor(type, raw));
    entry.pending = pending;
    debugAdapterRegistry.delete(id);
    debugAdapterRegistry.set(id, entry);
    const settled = pending.then(
      (descriptor) => {
        if (debugAdapterRegistry.get(id) !== entry) return descriptor;
        entry.descriptor = descriptor;
        entry.pending = undefined;
        return descriptor;
      },
      (error: unknown) => {
        if (debugAdapterRegistry.get(id) === entry) debugAdapterRegistry.delete(id);
        throw error;
      },
    );
    return { dispose, settled };
  }
  const descriptor = normalizeDebugAdapterDescriptor(type, result);
  entry.descriptor = descriptor;
  debugAdapterRegistry.delete(id);
  debugAdapterRegistry.set(id, entry);
  return { dispose, descriptor, settled: Promise.resolve(descriptor) };
}

export async function resolveDebugAdapter(
  type: string,
): Promise<PluginDebugAdapterDescriptor> {
  const entry = [...debugAdapterRegistry.values()].find(
    (candidate) => candidate.type === type,
  );
  if (!entry) throw new Error(`No debug adapter registered for type: ${type}`);
  const descriptor = entry.descriptor ?? (entry.pending ? await entry.pending : undefined);
  if (!descriptor || debugAdapterRegistry.get(entry.id) !== entry) {
    throw new Error(`No debug adapter registered for type: ${type}`);
  }
  return descriptor;
}

export function normalizeDebugAdapterDescriptor(type: string, value: unknown): PluginDebugAdapterDescriptor {
  const raw = value && typeof value === "object" ? value as Record<string, unknown> : {};
  const protocol = raw.protocol === undefined ? "dap" : raw.protocol;
  if (protocol !== "dap" && protocol !== "node-inspector") {
    throw new Error(`Debug adapter ${type} has an unsupported protocol.`);
  }
  const label = typeof raw.label === "string" && raw.label.trim() ? raw.label.trim() : undefined;
  const command = typeof raw.command === "string" && raw.command.trim() ? raw.command.trim() : undefined;
  if (protocol === "dap" && !command) throw new Error(`DAP debug adapter ${type} needs a command.`);
  const cwd = typeof raw.cwd === "string" && raw.cwd.trim() ? raw.cwd.trim() : undefined;
  const readStringList = (value: unknown, label: string): string[] => {
    if (!Array.isArray(value)) {
      throw new Error(`Debug adapter ${type} ${label} must be an array of strings.`);
    }
    const entries: string[] = [];
    for (const entry of value as unknown[]) {
      if (typeof entry !== "string") {
        throw new Error(`Debug adapter ${type} ${label} must be an array of strings.`);
      }
      entries.push(entry);
    }
    return entries;
  };
  const readEnv = (value: unknown): Record<string, string> => {
    if (!value || typeof value !== "object" || Array.isArray(value) || Object.values(value).some((entry) => typeof entry !== "string")) {
      throw new Error(`Debug adapter ${type} env must contain string values.`);
    }
    return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, String(entry)]));
  };
  let args: string[] | undefined;
  if (raw.args !== undefined) args = readStringList(raw.args, "args");
  let env: Record<string, string> | undefined;
  if (raw.env !== undefined) env = readEnv(raw.env);
  let extensions: string[] | undefined;
  if (raw.extensions !== undefined) extensions = readStringList(raw.extensions, "extensions");
  const descriptor: PluginDebugAdapterDescriptor = { protocol };
  if (label !== undefined) descriptor.label = label;
  if (command !== undefined) descriptor.command = command;
  if (args !== undefined) descriptor.args = args;
  if (cwd !== undefined) descriptor.cwd = cwd;
  if (env !== undefined) descriptor.env = env;
  if (extensions !== undefined) descriptor.extensions = extensions;
  return descriptor;
}
const authProviders = new Map<string, { getSessions?: (scopes: string[]) => unknown; createSession?: (scopes: string[]) => unknown; removeSession?: (sessionId: string) => unknown }>();
const linkHandlers = new Map<string, { pluginId: string; handler: (uri: string) => void }>();

type PluginLanguageContext = {
  path: string;
  language: string;
  text: string;
  offset: number;
  line: string;
  lineFrom: number;
  lineTo: number;
  word: string;
};

type PluginLanguageBase = { path: string; language: string };

let activeLanguageContext: () => PluginLanguageContext | null = () => null;

function pluginProviders(kind: PluginLanguageProviderKind, context: PluginLanguageBase): unknown[] {
  return languageProvidersForKind(kind)
    .filter((entry) => selectorMatches(entry.selector, context.language, "file", context.path))
    .map((entry) => entry.provider);
}


/** Latest host bridge. Written once per layout effect, never during render. */
const pluginHost = {
  hostActions: null as PluginHostActions | null,
  notifier: null as ((message: string) => void) | null,
  workspace: "",
  configure({ hostActions, notify, workspace }: {
    hostActions: PluginHostActions;
    notify: (message: string) => void;
    workspace: string;
  }) {
    this.hostActions = hostActions;
    this.notifier = notify;
    this.workspace = workspace;
  },
  notify(message: string) {
    this.notifier?.(message);
  },
};
let pluginCommandRunner: ((id: string) => Promise<void>) | null = null;

type PluginLocationLike = {
  path?: string;
  uri?: string;
  from?: number;
  to?: number;
  line?: number;
  column?: number;
  name?: string;
  label?: string;
  range?: { from?: number; to?: number; start?: { line?: number; character?: number }; end?: { line?: number; character?: number } };
  selectionRange?: { from?: number; to?: number; start?: { line?: number; character?: number } };
};

function pluginPathFromLocation(location: PluginLocationLike): string | null {
  if (typeof location.path === "string" && location.path) return location.path;
  if (typeof location.uri === "string" && location.uri) return uriToPath(location.uri);
  return null;
}

function normalizeLocation(value: PluginLocationLike): PluginLocationLike | null {
  if (!value || typeof value !== "object") return null;
  const path = pluginPathFromLocation(value);
  if (!path) return null;
  const range = value.range;
  const from = value.from ?? range?.from;
  const to = value.to ?? range?.to;
  const line = value.line ?? range?.start?.line;
  const column = value.column ?? range?.start?.character;
  return { ...value, path, from, to, line: line === undefined ? undefined : line + 1, column: column === undefined ? undefined : column + 1 };
}

function normalizeLocationList(value: unknown): PluginLocationLike[] {
  const values = Array.isArray(value) ? value : value == null ? [] : [value];
  return values.map((entry) => normalizeLocation(entry as PluginLocationLike)).filter((entry): entry is PluginLocationLike => Boolean(entry));
}

async function waitForPluginEditor(path: string, attempts = 30): Promise<Monaco.editor.IStandaloneCodeEditor | null> {
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const editor = pluginHost.hostActions?.getEditor(path);
    if (editor) return editor;
    await new Promise((resolve) => {
      window.setTimeout(resolve, 25);
    });
  }
  return null;
}

async function openPluginLocation(location: PluginLocationLike): Promise<boolean> {
  if (!pluginHost.hostActions) return false;
  const path = pluginPathFromLocation(location);
  if (!path) return false;
  await pluginHost.hostActions.openFile(path);
  const editor = await waitForPluginEditor(path);
  const model = editor?.getModel();
  if (!editor || !model) return false;
  let offset = location.from;
  if (offset === undefined && location.line !== undefined) {
    const line = Math.max(1, Math.min(location.line, model.getLineCount()));
    offset = model.getOffsetAt({ lineNumber: line, column: Math.max(1, location.column ?? 1) });
  }
  if (offset !== undefined) {
    const anchor = Math.max(0, Math.min(offset, model.getValueLength()));
    const head = location.to === undefined ? anchor : Math.max(anchor, Math.min(location.to, model.getValueLength()));
    const start = model.getPositionAt(anchor);
    const end = model.getPositionAt(head);
    editor.setSelection({ startLineNumber: start.lineNumber, startColumn: start.column, endLineNumber: end.lineNumber, endColumn: end.column });
    editor.revealPositionInCenter(start);
    editor.focus();
  }
  return true;
}

function pluginProviderContext(): PluginLanguageContext | null {
  return activeLanguageContext();
}

function locationLabel(location: PluginLocationLike): string {
  const name = location.name ?? location.label ?? pluginPathFromLocation(location) ?? "Location";
  if (location.line !== undefined) return `${name} — line ${location.line}${location.column ? `:${location.column}` : ""}`;
  if (location.from !== undefined) return `${name} — offset ${location.from}`;
  return name;
}

async function pluginWorkspaceSymbols(): Promise<void> {
  const context = pluginProviderContext();
  if (!context) return;
  const locations: PluginLocationLike[] = [];
  for (const provider of pluginProviders("workspaceSymbol", context) as PluginLocationProvider[]) {
    try {
      const result = await provider.provideLocations({ path: context.path, language: context.language, text: context.text, offset: context.offset, word: context.word });
      locations.push(...normalizeLocationList(result));
    } catch (error) {
      pluginHost.notify(`Plugin workspace symbol provider failed: ${String(error)}`);
    }
  }
  if (!locations.length) return;
  const picked = await showQuickPickModal(locations.map((location) => ({ label: locationLabel(location), value: location })), { placeHolder: "Go to workspace symbol" });
  if (picked) await openPluginLocation(picked);
}

function sanitizeSvg(svg: string): string {
  if (svg.length > 100_000) throw new Error("Plugin icon exceeds 100 KB.");
  const documentValue = new DOMParser().parseFromString(svg, "image/svg+xml");
  if (documentValue.querySelector("parsererror")) throw new Error("Plugin icon is not valid SVG.");
  documentValue.querySelectorAll("script, foreignObject").forEach((node) => node.remove());
  documentValue.querySelectorAll("*").forEach((node) => {
    for (const attribute of node.attributes) {
      if (/^on/i.test(attribute.name) || /javascript:/i.test(attribute.value)) node.removeAttribute(attribute.name);
    }
  });
  const root = documentValue.documentElement;
  if (!root || root.nodeName.toLowerCase() !== "svg") throw new Error("Plugin icon must have an <svg> root.");
  return new XMLSerializer().serializeToString(root);
}

function toDisposer(resource: unknown): (() => void) | null {
  if (typeof resource === "function") return resource as () => void;
  if (!resource || typeof resource !== "object") return null;
  const candidate = resource as { dispose?: () => void; unsubscribe?: () => void; close?: () => void; stop?: () => void };
  const method = candidate.dispose ?? candidate.unsubscribe ?? candidate.close ?? candidate.stop;
  return method ? () => method.call(resource) : null;
}

function readJsonStorage<T>(key: string, fallback?: T): T {
  try {
    const value = localStorage.getItem(key);
    return value === null ? fallback as T : JSON.parse(value) as T;
  } catch {
    return fallback as T;
  }
}


function configurationStorageKey(pluginId: string, key: string, scope?: "global" | "workspace"): string {
  return `arc.plugin.${pluginId}.config.${scope === "workspace" ? `workspace.${encodeURIComponent(pluginHost.workspace)}.` : ""}${key}`;
}

function getConfigurationValue(pluginId: string, key: string): unknown {
  const workspaceValue = readJsonStorage<unknown>(configurationStorageKey(pluginId, key, "workspace"), undefined);
  if (workspaceValue !== undefined) return workspaceValue;
  const stored = readJsonStorage<unknown>(configurationStorageKey(pluginId, key), undefined);
  if (stored !== undefined) return stored;
  for (const [id, configuration] of configurationEntries(pluginId)) {
    void id;
    const property = configuration.properties[key];
    if (property && "default" in property) return property.default;
  }
  return undefined;
}

function configurationEntries(pluginId: string): [string, { properties: Record<string, { default?: unknown }> }][] {
  return [...configurationStore.entries()].filter(([id]) => id.startsWith(`${pluginId}:`));
}

const configurationStore = new Map<string, { schema: PluginConfigurationSchema; properties: Record<string, { default?: unknown }> }>();

function slugify(value: string): string {
  return value.toLowerCase().replaceAll(/[^a-z0-9]+/g, "-").replaceAll(/^-|-$/g, "") || "output";
}

function pluginAssetPath(root: string, relativePath: string): string {
  const normalized = relativePath.replaceAll('\\', "/");
  const parts = normalized.split("/").filter(Boolean);
  if (normalized.startsWith("/") || /^[a-z]:/i.test(normalized) || parts.some((part) => part === "." || part === "..")) {
    throw new Error("Plugin asset paths must stay inside the plugin folder.");
  }
  const separator = root.includes("\\") ? "\\" : "/";
  return `${root.replace(/[\\/]$/, "")}${separator}${parts.join(separator)}`;
}

function mimeForPath(path: string): string {
  const extension = extensionOf(path);
  if (["html", "htm"].includes(extension)) return "text/html";
  if (extension === "css") return "text/css";
  if (["js", "mjs"].includes(extension)) return "text/javascript";
  if (extension === "json") return "application/json";
  if (extension === "svg") return "image/svg+xml";
  if (["png", "jpg", "jpeg", "gif", "webp"].includes(extension)) return `image/${extension === "jpg" ? "jpeg" : extension}`;
  return "application/octet-stream";
}

function parseSnippet(snippet: string) {
  let cursor = -1;
  let stripped = snippet.replaceAll(/\$\{(\d+)(?::([^}]*))?\}|\$(\d+)/g, (_match: string, first: string | undefined, placeholder: string | undefined, second: string | undefined) => {
    const index = Number(first ?? second);
    const text = placeholder ?? "";
    if (cursor < 0 && index !== 0) cursor = -1;
    return text;
  });
  const firstMatch = /\$\{(\d+)(?::([^}]*))?\}|\$(\d+)/.exec(snippet);
  cursor = 0;
  if (firstMatch) {
    const offset = firstMatch.index;
    const before = snippet.slice(0, offset).replaceAll(/\$\{(\d+)(?::([^}]*))?\}|\$(\d+)/g, (_m: string, _a: string | undefined, b: string | undefined) => b ?? "").length;
    const index = Number(firstMatch[1] ?? firstMatch[3]);
    cursor = index === 0 ? stripped.length : before + (firstMatch[2] ?? "").length;
  }
  stripped = stripped.replaceAll(/\$\{(\d+)(?::([^}]*))?\}|\$(\d+)/g, (_m: string, _a: string | undefined, b: string | undefined) => b ?? "");
  return { text: stripped, cursor: Math.max(0, Math.min(cursor, stripped.length)) };
}

function normalizePosix(path: string): string {
  const absolute = path.startsWith("/");
  const stack: string[] = [];
  for (const part of path.replaceAll('\\', "/").split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") stack.pop();
    else stack.push(part);
  }
  return `${absolute ? "/" : ""}${stack.join("/")}` || (absolute ? "/" : ".");
}

const hostSeparator = isWindowsHost ? "\\" : "/";

function joinNativePath(...parts: string[]): string {
  return parts.filter(Boolean).join(hostSeparator).replaceAll(/[\\/]+/g, hostSeparator);
}

function resolveNativePath(...parts: string[]): string {
  const combined = parts.filter(Boolean).join(hostSeparator);
  if (isWindowsHost) {
    const match = /^([a-zA-Z]:)[\\/]?/.exec(combined);
    const drive = match?.[1] ?? "";
    const rest = drive ? combined.slice(match?.[0]?.length ?? 0) : combined;
    const normalized = normalizePosix(rest);
    return drive ? `${drive}\\${normalized.replaceAll('/', "\\")}` : normalized.replaceAll('/', "\\");
  }
  return normalizePosix(combined);
}

function relativeNativePath(from: string, to: string): string {
  const normalizedFrom = from.replaceAll('\\', "/").replace(/\/$/, "").split("/").filter(Boolean);
  const normalizedTo = to.replaceAll('\\', "/").replace(/\/$/, "").split("/").filter(Boolean);
  let index = 0;
  while (index < normalizedFrom.length && index < normalizedTo.length && normalizedFrom[index] === normalizedTo[index]) index += 1;
  const up = Array.from({ length: normalizedFrom.length - index }, () => "..");
  const down = normalizedTo.slice(index);
  return [...up, ...down].join("/") || ".";
}

async function listWorkspaceFiles(
  root: string,
  path = "",
  options?: { exclude?: string[]; maxDepth?: number; maxResults?: number },
): Promise<{ path: string; name: string; kind: "file" | "directory" }[]> {
  if (!root) throw new Error("Open a workspace first.");
  const maxDepth = options?.maxDepth ?? 32;
  const maxResults = options?.maxResults ?? 10_000;
  const exclude = options?.exclude ?? ["node_modules", ".git", "dist", "build", "target", ".next", ".cache"];
  const results: { path: string; name: string; kind: "file" | "directory" }[] = [];
  const queue: { directory: string; prefix: string; depth: number }[] = [{ directory: joinNativePath(root, path), prefix: path, depth: 0 }];
  let head = 0;
  while (head < queue.length && results.length < maxResults) {
    const current = queue[head];
    head += 1;
    let entries: Awaited<ReturnType<typeof readDir>>;
    try {
      entries = await readDir(current.directory);
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (results.length >= maxResults) break;
      if (exclude.some((name) => entry.name === name || matchGlob(entry.name, name))) continue;
      const relative = current.prefix ? `${current.prefix}/${entry.name}` : entry.name;
      results.push({ path: relative, name: entry.name, kind: entry.isDirectory ? "directory" : "file" });
      if (entry.isDirectory && current.depth + 1 < maxDepth) queue.push({ directory: joinNativePath(current.directory, entry.name), prefix: relative, depth: current.depth + 1 });
    }
  }
  return results;
}

async function searchWorkspaceText(
  root: string,
  query: string | RegExp,
  options?: { exclude?: string[]; maxResults?: number; include?: string },
): Promise<{ path: string; line: number; column: number; preview: string }[]> {
  const results: { path: string; line: number; column: number; preview: string }[] = [];
  const maxResults = options?.maxResults ?? 500;
  const files = await listWorkspaceFiles(root, "", { exclude: options?.exclude, maxResults: 5000 });
  const regex = typeof query === "string" ? new RegExp(query.replaceAll(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i") : query;
  for (const file of files) {
    if (results.length >= maxResults) break;
    if (file.kind !== "file") continue;
    if (options?.include && !matchGlob(file.path, options.include)) continue;
    let text: string;
    try {
      text = await readTextFile(joinNativePath(root, file.path));
    } catch {
      continue;
    }
    const lines = text.split(/\r?\n/);
    for (let index = 0; index < lines.length && results.length < maxResults; index += 1) {
      const line = lines[index];
      const match = line.match(regex);
      if (!match) continue;
      results.push({ path: file.path, line: index + 1, column: (match.index ?? 0) + 1, preview: line.slice(0, 300) });
    }
  }
  return results;
}

function selectorMatches(selector: PluginLanguageSelector, language: string, scheme: string, path: string): boolean {
  const selectors = Array.isArray(selector) ? selector : [selector];
  return selectors.some((entry) => {
    if (typeof entry === "string") {
      if (entry === "*") return true;
      if (entry === language || entry === language.split(":").pop()) return true;
      const extension = extensionOf(path);
      return Boolean(extension) && entry.replace(/^\./, "").toLowerCase() === extension;
    }
    if (entry.language && entry.language !== language && entry.language !== language.split(":").pop()) return false;
    if (entry.scheme && entry.scheme !== scheme) return false;
    if (entry.pattern && !matchGlob(path, entry.pattern)) return false;
    return Boolean(entry.language || entry.scheme || entry.pattern);
  });
}

function subscribeRawEvent(event: string, handler: (payload: unknown) => void, active: ActivePlugin): () => void {
  const callbacks = pluginEventListeners.get(event) ?? new Set<(payload: unknown) => void>();
  callbacks.add(handler);
  pluginEventListeners.set(event, callbacks);
  const dispose = () => {
    callbacks.delete(handler);
    if (!callbacks.size) pluginEventListeners.delete(event);
  };
  track(active, dispose);
  return dispose;
}

const pluginEventListeners = new Map<string, Set<(payload: unknown) => void>>();

function subscribeContextEvent(event: string, handler: (context: PluginEditorContext | null) => void, active: ActivePlugin): () => void {
  return subscribeRawEvent(event, handler as (payload: unknown) => void, active);
}

let lastPluginActivity = Date.now();
let pluginActivityTracking = false;
function pluginIdleTime(): number {
  if (!pluginActivityTracking && typeof window !== "undefined") {
    pluginActivityTracking = true;
    const mark = () => { lastPluginActivity = Date.now(); };
    for (const eventName of ["pointerdown", "keydown", "mousemove", "wheel", "touchstart", "focus"]) window.addEventListener(eventName, mark, { passive: true });
  }
  return Math.max(0, Date.now() - lastPluginActivity);
}

function currentVisibility() {
  return { visible: document.visibilityState === "visible", minimized: document.visibilityState === "hidden", hidden: document.visibilityState === "hidden" };
}

function subscribeVisibility(handler: (visibility: { visible: boolean; minimized: boolean; hidden: boolean }) => void): () => void {
  const listener = () => handler(currentVisibility());
  document.addEventListener("visibilitychange", listener);
  return () => document.removeEventListener("visibilitychange", listener);
}

function subscribeWindowFocus(handler: (focused: boolean) => void): () => void {
  const focus = () => handler(true);
  const blur = () => handler(false);
  window.addEventListener("focus", focus);
  window.addEventListener("blur", blur);
  return () => {
    window.removeEventListener("focus", focus);
    window.removeEventListener("blur", blur);
  };
}

function showQuickPickModal(
  items: { label: string; description?: string; detail?: string; value?: unknown }[],
  options?: { placeHolder?: string; canPickMany?: boolean },
): Promise<unknown | unknown[] | null> {
  return new Promise((resolve) => {
    const overlay = document.createElement("div");
    overlay.className = "arc-plugin-overlay";
    const panel = document.createElement("div");
    panel.className = "arc-plugin-modal";
    const input = document.createElement("input");
    input.placeholder = options?.placeHolder ?? "Select an item";
    const list = document.createElement("div");
    list.className = "arc-plugin-pick-list";
    const close = (value: unknown | unknown[] | null) => {
      resolve(value);
      void runMotionExit(overlay).then(() => overlay.remove());
    };
    const selected = new Set<unknown>();
    const render = (filter: string) => {
      list.replaceChildren();
      for (const item of items.filter((entry) => entry.label.toLowerCase().includes(filter.toLowerCase()))) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "arc-plugin-pick-item";
        const strong = document.createElement("strong");
        const span = document.createElement("span");
        button.append(strong, span);
        strong.textContent = item.label;
        span.textContent = item.description ?? item.detail ?? "";
        button.addEventListener("click", () => {
          const value = item.value ?? item.label;
          if (options?.canPickMany) {
            if (selected.has(value)) selected.delete(value); else selected.add(value);
            button.classList.toggle("selected", selected.has(value));
          } else {
            close(value);
          }
        });
        list.append(button);
      }
    };
    input.addEventListener("input", () => render(input.value));
    input.addEventListener("keydown", (event) => {
      if (event.key === "Escape") close(null);
      if (event.key === "Enter" && options?.canPickMany) close([...selected]);
    });
    panel.append(input, list);
    overlay.append(panel);
    overlay.addEventListener("click", (event) => { if (event.target === overlay) close(null); });
    document.body.append(overlay);
    render("");
    input.focus();
  });
}

function showInputBoxModal(options?: { prompt?: string; value?: string; password?: boolean; placeHolder?: string; validate?: (value: string) => string | null | undefined }): Promise<string | null> {
  return new Promise((resolve) => {
    const overlay = document.createElement("div");
    overlay.className = "arc-plugin-overlay";
    const panel = document.createElement("div");
    panel.className = "arc-plugin-modal";
    const label = document.createElement("label");
    label.textContent = options?.prompt ?? "Enter a value";
    const input = document.createElement("input");
    input.type = options?.password ? "password" : "text";
    input.value = options?.value ?? "";
    input.placeholder = options?.placeHolder ?? "";
    const error = document.createElement("div");
    error.className = "arc-plugin-error";
    const close = (value: string | null) => {
      resolve(value);
      void runMotionExit(overlay).then(() => overlay.remove());
    };
    const submit = () => {
      const message = options?.validate?.(input.value);
      if (message) { error.textContent = message; return; }
      close(input.value);
    };
    input.addEventListener("keydown", (event) => {
      if (event.key === "Enter") submit();
      if (event.key === "Escape") close(null);
    });
    const confirm = document.createElement("button");
    confirm.textContent = "OK";
    confirm.addEventListener("click", submit);
    panel.append(label, input, error, confirm);
    overlay.append(panel);
    overlay.addEventListener("click", (event) => { if (event.target === overlay) close(null); });
    document.body.append(overlay);
    input.focus();
    input.select();
  });
}

function showNotificationToast(message: string, options?: { severity?: "info" | "warning" | "error"; actions?: { label: string; run: () => void }[]; progress?: boolean }): string {
  const id = `notification-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const { notificationsEnabled, notificationAutoDismiss, notificationDuration } = loadSettings();
  if (!notificationsEnabled) return id;
  const toast = document.createElement("div");
  toast.className = `arc-plugin-toast ${options?.severity ?? "info"}`;
  const text = document.createElement("span");
  text.textContent = message;
  toast.append(text);
  let dismissing = false;
  const dismissToast = () => {
    if (dismissing) return;
    dismissing = true;
    void runMotionExit(toast).then(() => toast.remove());
  };
  for (const action of options?.actions ?? []) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = action.label;
    button.addEventListener("click", () => { action.run(); dismissToast(); });
    toast.append(button);
  }
  const dismiss = document.createElement("button");
  dismiss.type = "button";
  dismiss.textContent = "×";
  dismiss.setAttribute("aria-label", "Dismiss notification");
  dismiss.addEventListener("click", dismissToast);
  toast.append(dismiss);
  document.body.append(toast);
  let timer = 0;
  const arm = (delay: number) => {
    window.clearTimeout(timer);
    if (!notificationAutoDismiss) return;
    timer = window.setTimeout(dismissToast, delay);
  };
  toast.addEventListener("mouseenter", () => window.clearTimeout(timer));
  toast.addEventListener("mouseleave", () => arm(Math.max(1, notificationDuration) * 1000));
  arm(Math.max(1, notificationDuration) * 1000);
  return id;
}

function pluginDiagnosticModel(monaco: typeof Monaco, uri: string) {
  const direct = getModel(uri);
  if (direct) return direct;
  const path = uriToPath(uri);
  return getModel(path) ?? monaco.editor.getModel(monaco.Uri.parse(uri));
}

function diffColumn(uri: string) {
  const pre = document.createElement("pre");
  pre.textContent = uri;
  if (uri.startsWith("file://")) {
    void readTextFile(uriToPath(uri)).then((text) => { pre.textContent = text; }).catch(() => undefined);
  }
  return pre;
}

function showDiffOverlay(leftUri: string, rightUri: string, title?: string): Promise<void> {
  return new Promise((resolve) => {
    const overlay = document.createElement("div");
    overlay.className = "arc-plugin-overlay";
    const panel = document.createElement("div");
    panel.className = "arc-plugin-diff";
    const heading = document.createElement("h3");
    heading.textContent = title ?? "Diff";
    const columns = document.createElement("div");
    columns.className = "arc-plugin-diff-columns";
    columns.append(diffColumn(leftUri), diffColumn(rightUri));
    const closeOverlay = () => {
      resolve();
      void runMotionExit(overlay).then(() => overlay.remove());
    };
    const close = document.createElement("button");
    close.textContent = "Close";
    close.addEventListener("click", closeOverlay);
    panel.append(heading, columns, close);
    overlay.append(panel);
    overlay.addEventListener("click", (event) => { if (event.target === overlay) closeOverlay(); });
    document.body.append(overlay);
  });
}

async function waitFor(condition: () => boolean, listeners: Set<() => void>): Promise<void> {
  if (condition()) return;
  await new Promise<void>((resolve) => {
    const listener = () => {
      if (!condition()) return;
      listeners.delete(listener);
      resolve();
    };
    listeners.add(listener);
  });
}

function resolveKey(pluginId: string, id: string): string {
  return id.includes(":") ? id : `${pluginId}:${id}`;
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error("Operation timed out.")), timeoutMs);
    promise.then((value) => { window.clearTimeout(timer); resolve(value); }, (error: unknown) => { window.clearTimeout(timer); reject(error); });
  });
}

function shellQuote(value: string): string {
  return `'${value.replaceAll('\'', "'\\''")}'`;
}

async function startPluginLanguageServer(
  invokeCommand: (command: string, args?: Record<string, unknown>) => Promise<unknown>,
  pluginId: string,
  options: { command: string; args?: string[]; cwd?: string; env?: Record<string, string>; language?: string; initializationOptions?: unknown },
): Promise<PluginLanguageServerHandle> {
  const process = await spawnPluginProcess(invokeCommand, pluginId, options.command, options.args ?? [], { cwd: options.cwd, env: options.env });
  const pending = new Map<number, { resolve: (value: unknown) => void; reject: (error: Error) => void; timer: number }>();
  const notificationListeners = new Set<(method: string, params: unknown) => void>();
  const requestListeners = new Set<(method: string, params: unknown) => unknown>();
  let nextId = 1;
  let buffer = "";
  const send = async (message: unknown) => {
    const body = JSON.stringify(message);
    await process.write(`Content-Length: ${new TextEncoder().encode(body).length}\r\n\r\n${body}`);
  };
  const respond = (id: number | string, result: unknown, error?: { code: number; message: string }) => {
    void send(error ? { jsonrpc: "2.0", id, error } : { jsonrpc: "2.0", id, result }).catch(() => undefined);
  };
  const handleMessage = (message: Record<string, unknown>) => {
    if (typeof message.id === "number" && ("result" in message || "error" in message)) {
      const request = pending.get(message.id);
      if (!request) return;
      pending.delete(message.id);
      window.clearTimeout(request.timer);
      if (message.error) request.reject(new Error(String((message.error as { message?: string }).message ?? "Language server request failed.")));
      else request.resolve(message.result);
      return;
    }
    const method = String(message.method ?? "");
    if (!method) return;
    if (message.id !== undefined) {
      void (async () => {
        try {
          let result: unknown = null; // eslint-disable-line quality/no-known-value-widening -- listeners return arbitrary JSON-RPC values.
          for (const listener of requestListeners) result = await listener(method, message.params) ?? result;
          respond(message.id as number | string, result);
        } catch (error) {
          respond(message.id as number | string, null, { code: -32603, message: String(error) });
        }
      })();
      return;
    }
    notificationListeners.forEach((listener) => listener(method, message.params));
  };
  const consume = (chunk: string) => {
    buffer += chunk;
    for (;;) {
      const headerEnd = buffer.indexOf("\r\n\r\n");
      if (headerEnd < 0) return;
      const header = buffer.slice(0, headerEnd);
      const lengthMatch = /Content-Length:\s*(\d+)/i.exec(header);
      if (!lengthMatch) { buffer = buffer.slice(headerEnd + 4); continue; }
      const length = Number(lengthMatch[1]);
      const start = headerEnd + 4;
      if (buffer.length < start + length) return;
      const body = buffer.slice(start, start + length);
      buffer = buffer.slice(start + length);
      try { handleMessage(JSON.parse(body) as Record<string, unknown>); } catch { /* Ignore malformed LSP payloads. */ }
    }
  };
  process.onStdout(consume);
  const server: PluginLanguageServerHandle = {
    ...process,
    request: (method, params, timeoutMs = 20_000) => new Promise((resolve, reject) => {
      const id = ++nextId;
      const timer = window.setTimeout(() => {
        pending.delete(id);
        reject(new Error(`Language server request timed out: ${method}`));
      }, timeoutMs);
      pending.set(id, { resolve, reject, timer });
      void send({ jsonrpc: "2.0", id, method, params: params ?? {} }).catch((error: unknown) => {
        window.clearTimeout(timer);
        pending.delete(id);
        reject(error);
      });
    }),
    notify: (method, params) => send({ jsonrpc: "2.0", method, params: params ?? {} }),
    onNotification: (handler) => {
      notificationListeners.add(handler);
      return () => notificationListeners.delete(handler);
    },
    onRequest: (handler) => {
      requestListeners.add(handler);
      return () => requestListeners.delete(handler);
    },
    shutdown: async () => {
      try { await server.request("shutdown", null, 3000); } catch { /* Server may already be gone. */ }
      await server.notify("exit").catch(() => undefined);
      await process.stop();
    },
  };
  const initialized = await server.request("initialize", {
    processId: null,
    rootUri: options.cwd ? pathToUri(options.cwd) : null,
    workspaceFolders: options.cwd ? [{ uri: pathToUri(options.cwd), name: basename(options.cwd) || "workspace" }] : null,
    capabilities: { textDocument: { synchronization: { dynamicRegistration: true } }, workspace: { workspaceFolders: true } },
    initializationOptions: options.initializationOptions ?? null,
  }) as { capabilities?: unknown };
  void initialized;
  await server.notify("initialized", {});
  return server;
}

type PluginProcessExit = { code: number | null; signal: string | null };
type PluginProcessSink = {
  stdout: Set<(chunk: string) => void>;
  stderr: Set<(chunk: string) => void>;
  exit: Set<(event: PluginProcessExit) => void>;
  error: Set<(error: string) => void>;
  pendingStdout: string[];
  pendingStderr: string[];
  pendingExit: PluginProcessExit[];
  pendingError: string[];
};
const pluginProcessSinks = new Map<string, PluginProcessSink>();
const pluginPendingOutputLimit = 256 * 1024;
const pluginProcessSinkGraceMs = 30_000;
let pluginProcessBusStarted = false;

function pushPendingChunk(list: string[], chunk: string) {
  list.push(chunk);
  let total = 0;
  for (let index = list.length - 1; index >= 0; index -= 1) {
    total += list[index].length;
    if (total > pluginPendingOutputLimit) {
      list.splice(0, index + 1);
      break;
    }
  }
}

function pluginProcessSink(id: string): PluginProcessSink {
  const existing = pluginProcessSinks.get(id);
  if (existing) return existing;
  const sink: PluginProcessSink = {
    stdout: new Set(),
    stderr: new Set(),
    exit: new Set(),
    error: new Set(),
    pendingStdout: [],
    pendingStderr: [],
    pendingExit: [],
    pendingError: [],
  };
  pluginProcessSinks.set(id, sink);
  return sink;
}

function schedulePluginProcessSinkCleanup(id: string) {
  window.setTimeout(() => {
    const sink = pluginProcessSinks.get(id);
    if (!sink) return;
    if (
      sink.stdout.size ||
      sink.stderr.size ||
      sink.exit.size ||
      sink.error.size
    )
      return;
    pluginProcessSinks.delete(id);
  }, pluginProcessSinkGraceMs);
}

function ensurePluginProcessBus() {
  if (pluginProcessBusStarted) return;
  pluginProcessBusStarted = true;
  const fail = () => { pluginProcessBusStarted = false; };
  void listen<{ id: string; stream: string; data: string }>("plugin-process-output", (event) => {
    const sink = pluginProcessSink(event.payload.id);
    const listeners = event.payload.stream === "stderr" ? sink.stderr : sink.stdout;
    if (listeners.size) listeners.forEach((listener) => listener(event.payload.data));
    else if (event.payload.stream === "stderr") pushPendingChunk(sink.pendingStderr, event.payload.data);
    else pushPendingChunk(sink.pendingStdout, event.payload.data);
  }).catch(fail);
  void listen<{ id: string; code: number | null; signal: string | null }>("plugin-process-exit", (event) => {
    const sink = pluginProcessSink(event.payload.id);
    const exit = { code: event.payload.code, signal: event.payload.signal };
    if (sink.exit.size) sink.exit.forEach((listener) => listener(exit));
    else sink.pendingExit = [exit];
    schedulePluginProcessSinkCleanup(event.payload.id);
  }).catch(fail);
  void listen<{ id: string; error: string }>("plugin-process-error", (event) => {
    const sink = pluginProcessSink(event.payload.id);
    if (sink.error.size) sink.error.forEach((listener) => listener(event.payload.error));
    else sink.pendingError = [event.payload.error];
  }).catch(fail);
}

async function spawnPluginProcess(
  invokeCommand: (command: string, args?: Record<string, unknown>) => Promise<unknown>,
  pluginId: string,
  executable: string,
  args: string[],
  options?: { cwd?: string; env?: Record<string, string> },
): Promise<PluginProcessHandle> {
  if (!executable) throw new Error("An executable is required.");
  ensurePluginProcessBus();
  const id = await invokeCommand("plugin_process_spawn", {
    pluginId,
    executable,
    args,
    cwd: options?.cwd ?? null,
    env: options?.env ?? null,
  }) as string;
  const sink = pluginProcessSink(id);
  let stopped = false;
  const replayStdout = (handler: (chunk: string) => void) => {
    if (!sink.pendingStdout.length) return;
    const pending = sink.pendingStdout.splice(0);
    pending.forEach(handler);
  };
  const replayStderr = (handler: (chunk: string) => void) => {
    if (!sink.pendingStderr.length) return;
    const pending = sink.pendingStderr.splice(0);
    pending.forEach(handler);
  };
  const replayExit = (handler: (event: PluginProcessExit) => void) => {
    if (!sink.pendingExit.length) return;
    const pending = sink.pendingExit.splice(0);
    pending.forEach(handler);
  };
  const replayError = (handler: (error: string) => void) => {
    if (!sink.pendingError.length) return;
    const pending = sink.pendingError.splice(0);
    pending.forEach(handler);
  };
  return {
    id,
    write: async (data) => {
      const text = typeof data === "string" ? data : new TextDecoder().decode(data);
      await invokeCommand("plugin_process_write", { id, data: text });
    },
    closeStdin: async () => { await invokeCommand("plugin_process_close_stdin", { id }); },
    onStdout: (handler) => { sink.stdout.add(handler); replayStdout(handler); return () => sink.stdout.delete(handler); },
    onStderr: (handler) => { sink.stderr.add(handler); replayStderr(handler); return () => sink.stderr.delete(handler); },
    onExit: (handler) => { sink.exit.add(handler); replayExit(handler); return () => sink.exit.delete(handler); },
    onError: (handler) => { sink.error.add(handler); replayError(handler); return () => sink.error.delete(handler); },
    stop: async (stopOptions) => {
      if (stopped) return;
      stopped = true;
      try {
        await invokeCommand("plugin_process_stop", { id, timeoutMs: stopOptions?.timeoutMs ?? 2000 });
      } finally {
        pluginProcessSinks.delete(id);
      }
    },
  };
}

async function spawnPluginPty(
  invokeCommand: (command: string, args?: Record<string, unknown>) => Promise<unknown>,
  _pluginId: string,
  executable: string,
  args: string[],
  options?: { cwd?: string; env?: Record<string, string> },
): Promise<PluginProcessHandle> {
  const id = `plugin-pty-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const command = [executable, ...args].map(shellQuote).join(" ");
  const envPrefix = Object.entries(options?.env ?? {}).map(([key, value]) => `${key}=${shellQuote(value)}`).join(" ");
  await invokeCommand("terminal_spawn", { id, cwd: options?.cwd ?? null, command: envPrefix ? `${envPrefix} ${command}` : command });
  const stdoutListeners = new Set<(chunk: string) => void>();
  const exitListeners = new Set<(event: { code: number | null; signal: string | null }) => void>();
  const unlisteners: (() => void)[] = [];
  let closed = false;
  const cleanup = () => {
    if (closed) return;
    closed = true;
    unlisteners.forEach((stop) => stop());
    unlisteners.length = 0;
  };
  const track = (stop: () => void) => {
    if (closed) stop();
    else unlisteners.push(stop);
  };
  void listen<{ id: string; data: string }>("terminal-output", (event) => {
    if (closed || event.payload.id !== id) return;
    stdoutListeners.forEach((listener) => listener(event.payload.data));
  }).then(track);
  void listen<{ id: string; code: number | null }>("terminal-exit", (event) => {
    if (closed || event.payload.id !== id) return;
    exitListeners.forEach((listener) => listener({ code: event.payload.code, signal: null }));
    cleanup();
  }).then(track);
  return {
    id,
    write: async (data) => {
      const text = typeof data === "string" ? data : new TextDecoder().decode(data);
      await invokeCommand("terminal_write", { id, data: text });
    },
    closeStdin: async () => { await invokeCommand("terminal_write", { id, data: "\u0004" }); },
    onStdout: (handler) => { stdoutListeners.add(handler); return () => stdoutListeners.delete(handler); },
    onStderr: () => () => undefined,
    onExit: (handler) => { exitListeners.add(handler); return () => exitListeners.delete(handler); },
    onError: () => () => undefined,
    stop: async () => {
      try { await invokeCommand("terminal_close", { id }); } finally { cleanup(); }
    },
  };
}

async function connectPluginSocket(
  invokeCommand: (command: string, args?: Record<string, unknown>) => Promise<unknown>,
  pluginId: string,
  transport: "unix" | "pipe" | "tcp",
  target: string,
  timeoutMs = 10_000,
): Promise<PluginSocketHandle> {
  const id = await invokeCommand("plugin_socket_connect", { pluginId, transport, target, timeoutMs }) as string;
  const dataListeners = new Set<(bytes: Uint8Array) => void>();
  const errorListeners = new Set<(error: string) => void>();
  const closeListeners = new Set<() => void>();
  const unlisteners: (() => void)[] = [];
  let closed = false;
  const cleanup = () => {
    if (closed) return;
    closed = true;
    unlisteners.forEach((stop) => stop());
    unlisteners.length = 0;
  };
  const track = (stop: () => void) => {
    if (closed) stop();
    else unlisteners.push(stop);
  };
  track(await listen<{ id: string; data: string }>("plugin-socket-data", (event) => {
    if (closed || event.payload.id !== id) return;
    const bytes = decodeBase64(event.payload.data);
    dataListeners.forEach((listener) => listener(bytes));
  }));
  track(await listen<{ id: string; error: string }>("plugin-socket-error", (event) => {
    if (closed || event.payload.id !== id) return;
    errorListeners.forEach((listener) => listener(event.payload.error));
  }));
  track(await listen<{ id: string }>("plugin-socket-close", (event) => {
    if (closed || event.payload.id !== id) return;
    closeListeners.forEach((listener) => listener());
    cleanup();
  }));
  return {
    write: async (bytes) => { await invokeCommand("plugin_socket_write", { id, data: [...bytes] }); },
    onData: (handler) => { dataListeners.add(handler); return () => dataListeners.delete(handler); },
    onError: (handler) => { errorListeners.add(handler); return () => errorListeners.delete(handler); },
    onClose: (handler) => { closeListeners.add(handler); return () => closeListeners.delete(handler); },
    close: async () => {
      try { await invokeCommand("plugin_socket_close", { id }); } finally { cleanup(); }
    },
  };
}

async function listenPluginHttp(
  invokeCommand: (command: string, args?: Record<string, unknown>) => Promise<unknown>,
  pluginId: string,
  handler: (request: { method: string; url: string; headers: Record<string, string>; body: Uint8Array }) => Promise<{ status?: number; headers?: Record<string, string>; body?: string | Uint8Array }>,
  options?: { port?: number; host?: string; replyTimeoutSecs?: number },
): Promise<{ url: string; close: () => Promise<void> }> {
  const info = await invokeCommand("plugin_http_server_start", { pluginId, host: options?.host ?? "127.0.0.1", port: options?.port ?? 0, replyTimeoutSecs: options?.replyTimeoutSecs ?? null }) as { id: string; url: string };
  const stop = await listen<{ id: string; requestId: string; method: string; url: string; headers: Record<string, string>; body: number[] }>("plugin-http-request", (event) => {
    if (event.payload.id !== info.id) return;
    void (async () => {
      try {
        const response = await handler({
          method: event.payload.method,
          url: event.payload.url,
          headers: event.payload.headers,
          body: new Uint8Array(event.payload.body),
        });
        const body = typeof response.body === "string" ? [...new TextEncoder().encode(response.body)] : [...(response.body ?? [])];
        await invokeCommand("plugin_http_respond", {
          id: info.id,
          requestId: event.payload.requestId,
          status: response.status ?? 200,
          headers: response.headers ?? {},
          body,
        });
      } catch (error) {
        await invokeCommand("plugin_http_respond", {
          id: info.id,
          requestId: event.payload.requestId,
          status: 500,
          headers: { "content-type": "text/plain" },
          body: [...new TextEncoder().encode(String(error))],
        }).catch(() => undefined);
      }
    })();
  });
  return {
    url: info.url,
    close: async () => {
      stop();
      await invokeCommand("plugin_http_server_stop", { id: info.id });
    },
  };
}

type McpServerEntry = {
  pluginId: string;
  definition: PluginMcpServerDefinition;
  state: string;
  capabilities?: Record<string, unknown>;
  serverInfo?: unknown;
  client?: McpClient;
};

type McpClient = {
  request: (method: string, params?: unknown, timeoutMs?: number) => Promise<unknown>;
  notify: (method: string, params?: unknown) => Promise<void>;
  close: () => Promise<void>;
};

const mcpServers = new Map<string, McpServerEntry>();
const mcpResourceSubscriptions = new Map<string, Map<string, () => void>>();
const mcpHostHandlers = {
  sampling: new Set<(request: unknown) => unknown>(),
  elicitation: new Set<(request: unknown) => unknown>(),
  authorization: new Set<(request: unknown) => unknown>(),
};
const mcpExposures = new Map<string, { pluginId: string; kind: string; definition: unknown; handler: unknown }>();
const mcpRoots = new Map<string, { uri: string; name?: string }[]>();

async function handleMcpHostRequest(key: string, method: string, params: unknown): Promise<unknown> {
  if (method === "roots/list") return { roots: mcpRoots.get(key) ?? [] };
  const handlers = method === "sampling/createMessage"
    ? mcpHostHandlers.sampling
    : method === "elicitation/create"
      ? mcpHostHandlers.elicitation
      : method === "notifications/authorization_required"
        ? mcpHostHandlers.authorization
        : null;
  if (!handlers) return null;
  for (const handler of handlers) {
    const result = await handler(params);
    if (result !== undefined) return result;
  }
  return null;
}

function emitMcpEvent(event: string, payload: unknown) {
  window.dispatchEvent(new CustomEvent(`arc:mcp:${event}`, { detail: payload }));
}

function subscribeMcp(channel: string, handler: (payload: unknown) => void, active: ActivePlugin): () => void {
  const listener = (event: Event) => handler((event as CustomEvent).detail);
  window.addEventListener(`arc:mcp:${channel}`, listener);
  const dispose = () => window.removeEventListener(`arc:mcp:${channel}`, listener);
  track(active, dispose);
  return dispose;
}

async function connectMcp(key: string, timeoutMs = 20_000): Promise<PluginMcpServerHandle> {
  const entry = mcpServers.get(key);
  if (!entry) throw new Error(`Unknown MCP server: ${key}`);
  if (entry.client) {
    return mcpHandle(key, entry);
  }
  entry.state = "connecting";
  emitMcpEvent("server", { id: key, state: entry.state });
  try {
    const definition = entry.definition;
    const isHttp = (definition.type ?? (definition.url ? "http" : "stdio")) === "http";
    const client = isHttp ? await createMcpHttpClient(definition, key, timeoutMs) : await createMcpStdioClient(definition, key, timeoutMs);
    const initialized = await client.request("initialize", {
      protocolVersion: "2025-06-18",
      capabilities: { roots: { listChanged: true }, sampling: {}, elicitation: {} },
      clientInfo: { name: "Arc", version: "0.1.2" },
    }, timeoutMs) as { capabilities?: Record<string, unknown>; serverInfo?: unknown };
    entry.client = client;
    entry.capabilities = initialized.capabilities ?? {};
    entry.serverInfo = initialized.serverInfo;
    entry.state = "connected";
    await client.notify("notifications/initialized");
    emitMcpEvent("server", { id: key, state: entry.state, capabilities: entry.capabilities });
    return mcpHandle(key, entry);
  } catch (error) {
    entry.state = "error";
    emitMcpEvent("server", { id: key, state: entry.state, error: String(error) });
    throw error;
  }
}

function mcpHandle(key: string, entry: McpServerEntry): PluginMcpServerHandle {
  return {
    id: key,
    serverInfo: entry.serverInfo,
    capabilities: entry.capabilities ?? {},
    call: (method, params) => mcpRequest(key, method, params),
    dispose: () => { void disconnectMcp(key); },
  };
}

async function disconnectMcp(key: string): Promise<void> {
  const entry = mcpServers.get(key);
  if (!entry?.client) return;
  await entry.client.close().catch(() => undefined);
  entry.client = undefined;
  entry.state = "registered";
  emitMcpEvent("server", { id: key, state: entry.state });
}

async function mcpRequest(key: string, method: string, params?: unknown): Promise<unknown> {
  const entry = mcpServers.get(key);
  if (!entry?.client) throw new Error(`MCP server is not connected: ${key}`);
  return entry.client.request(method, params);
}

async function createMcpStdioClient(definition: PluginMcpServerDefinition, key: string, timeoutMs: number): Promise<McpClient> {
  const process = await spawnPluginProcess(invoke, "mcp", definition.executable ?? definition.command ?? "", definition.args ?? [], { cwd: definition.cwd, env: definition.env });
  const pending = new Map<number, { resolve: (value: unknown) => void; reject: (error: Error) => void }>();
  let nextId = 0;
  let buffer = "";
  const handleMessage = (message: Record<string, unknown>) => {
    if (typeof message.id === "number" && ("result" in message || "error" in message)) {
      const request = pending.get(message.id);
      if (!request) return;
      pending.delete(message.id);
      if (message.error) request.reject(new Error(String((message.error as { message?: string }).message ?? "MCP request failed")));
      else request.resolve(message.result);
      return;
    }
    const method = String(message.method ?? "");
    if (!method) return;
    if (method === "notifications/tools/list_changed") emitMcpEvent("tools", { id: key });
    else if (method === "notifications/resources/list_changed") emitMcpEvent("resources", { id: key });
    else if (method === "notifications/resources/updated") {
      const uri = (message.params as { uri?: string })?.uri;
      emitMcpEvent("resources", { id: key, uri });
      if (uri) mcpResourceSubscriptions.get(key)?.get(uri)?.();
    }
    else if (method === "notifications/prompts/list_changed") emitMcpEvent("prompts", { id: key });
    else if (method === "notifications/message") emitMcpEvent("log", { serverId: key, ...(message.params as Record<string, unknown>) });
    else if (method === "roots/list" || method === "sampling/createMessage" || method === "elicitation/create" || method === "notifications/authorization_required") {
      if (message.id !== undefined) {
        void handleMcpHostRequest(key, method, message.params).then(
          (result) => send({ jsonrpc: "2.0", id: message.id, result }),
          (error: unknown) => send({ jsonrpc: "2.0", id: message.id, error: { code: -32601, message: String(error) } }),
        );
      }
    }
  };
  const send = async (message: unknown) => {
    await process.write(`${JSON.stringify(message)}\n`);
  };
  process.onStdout((chunk) => {
    buffer += chunk;
    for (;;) {
      const index = buffer.indexOf("\n");
      if (index < 0) break;
      const line = buffer.slice(0, index).trim();
      buffer = buffer.slice(index + 1);
      if (!line) continue;
      try { handleMessage(JSON.parse(line) as Record<string, unknown>); } catch { /* Ignore non-JSON protocol noise. */ }
    }
  });
  const client: McpClient = {
    request: (method, params, requestTimeout = timeoutMs) => new Promise((resolve, reject) => {
      const id = ++nextId;
      const timer = window.setTimeout(() => { pending.delete(id); reject(new Error(`MCP request timed out: ${method}`)); }, requestTimeout);
      pending.set(id, {
        resolve: (value) => { window.clearTimeout(timer); resolve(value); },
        reject: (error) => { window.clearTimeout(timer); reject(error); },
      });
      void send({ jsonrpc: "2.0", id, method, params: params ?? {} }).catch((error: unknown) => { window.clearTimeout(timer); pending.delete(id); reject(error); });
    }),
    notify: (method, params) => send({ jsonrpc: "2.0", method, params: params ?? {} }),
    close: () => process.stop(),
  };
  return client;
}

async function createMcpHttpClient(definition: PluginMcpServerDefinition, key: string, timeoutMs: number): Promise<McpClient> {
  if (!definition.url) throw new Error("MCP HTTP server requires a url.");
  const url = definition.url;
  let nextId = 0;
  let sessionId: string | null = null;
  const pending = new Map<number, { resolve: (value: unknown) => void; reject: (error: Error) => void }>();
  const handleMessage = (message: Record<string, unknown>) => {
    if (typeof message.id === "number" && ("result" in message || "error" in message)) {
      const request = pending.get(message.id);
      if (!request) return;
      pending.delete(message.id);
      if (message.error) request.reject(new Error(String((message.error as { message?: string }).message ?? "MCP request failed")));
      else request.resolve(message.result);
      return;
    }
    const method = String(message.method ?? "");
    if (method === "notifications/tools/list_changed") emitMcpEvent("tools", { id: key });
    else if (method === "notifications/resources/list_changed") emitMcpEvent("resources", { id: key });
    else if (method === "notifications/resources/updated") {
      const uri = (message.params as { uri?: string })?.uri;
      emitMcpEvent("resources", { id: key, uri });
      if (uri) mcpResourceSubscriptions.get(key)?.get(uri)?.();
    }
    else if (method === "notifications/prompts/list_changed") emitMcpEvent("prompts", { id: key });
    else if (method === "notifications/message") emitMcpEvent("log", { serverId: key, ...(message.params as Record<string, unknown>) });
    else if (method === "roots/list" || method === "sampling/createMessage" || method === "elicitation/create" || method === "notifications/authorization_required") {
      if (message.id !== undefined) {
        void handleMcpHostRequest(key, method, message.params).then((result) => {
          void post({ jsonrpc: "2.0", id: message.id, result });
        });
      }
    }
  };
  const headers = new Headers({
    "content-type": "application/json",
    accept: "application/json, text/event-stream",
  });
  if (sessionId) headers.set("mcp-session-id", sessionId);
  const post = async (message: unknown): Promise<Response> => fetch(url, {
    method: "POST",
    headers,
    body: JSON.stringify(message),
  });
  const client: McpClient = {
    request: (method, params, requestTimeout = timeoutMs) => new Promise((resolve, reject) => {
      const id = ++nextId;
      const timer = window.setTimeout(() => { pending.delete(id); reject(new Error(`MCP request timed out: ${method}`)); }, requestTimeout);
      pending.set(id, {
        resolve: (value) => { window.clearTimeout(timer); resolve(value); },
        reject: (error) => { window.clearTimeout(timer); reject(error); },
      });
      void (async () => {
        try {
          const response = await post({ jsonrpc: "2.0", id, method, params: params ?? {} });
          sessionId = response.headers.get("mcp-session-id") ?? sessionId;
          if (!response.ok) throw new Error(`MCP HTTP ${response.status}`);
          const text = await response.text();
          for (const line of text.split(/\r?\n/)) {
            if (!line.startsWith("data:")) continue;
            const data = line.slice(5).trim();
            if (!data) continue;
            try { handleMessage(JSON.parse(data) as Record<string, unknown>); } catch { /* Ignore malformed stream data. */ }
          }
          if (text.trim().startsWith("{")) {
            try { handleMessage(JSON.parse(text) as Record<string, unknown>); } catch { /* Ignore malformed body. */ }
          }
        } catch (error) {
          window.clearTimeout(timer);
          pending.delete(id);
          reject(error);
        }
      })();
    }),
    notify: async (method, params) => {
      const response = await post({ jsonrpc: "2.0", method, params: params ?? {} });
      sessionId = response.headers.get("mcp-session-id") ?? sessionId;
    },
    close: async () => { pending.clear(); },
  };
  return client;
}

let arcMcpServerUrl = "";
let arcMcpServerStarting: Promise<void> | null = null;
let arcMcpServerHandle: { url: string; close: () => Promise<void> } | null = null;
const arcMcpToken = (() => {
  try { return crypto.randomUUID(); } catch { return `${Date.now()}-${Math.random().toString(36).slice(2)}`; }
})();

function mcpExposureDefinition(entry: { pluginId: string; kind: string; definition: unknown }) {
  return (entry.definition ?? {}) as Record<string, unknown>;
}

function mcpExposureName(entry: { pluginId: string; kind: string; definition: unknown }, scope?: string): string {
  const definition = mcpExposureDefinition(entry);
  const raw = String(definition.name ?? definition.title ?? entry.kind);
  const name = raw.includes(":") ? raw : `${entry.pluginId}:${raw}`;
  return scope && name.startsWith(`${scope}:`) ? name.slice(scope.length + 1) : name;
}

/** `/mcp/plugin/<id>` serves only that plugin's entries, without the `<id>:` prefix. */
export function mcpScopeFromUrl(url: string): string | undefined {
  const path = url.split("?")[0] ?? "";
  const match = /\/mcp\/plugin\/([^/]+)\/?$/.exec(path);
  if (!match?.[1]) return undefined;
  try { return decodeURIComponent(match[1]); } catch { return undefined; }
}

function mcpTemplateMatches(template: string, uri: string): Record<string, string> | null {
  const escaped = template.replaceAll(/[.*+?^${}()|[\]\\]/g, "\\$&").replaceAll(/\\\{[^}]+\\\}/g, "([^/]+)");
  const match = new RegExp(`^${escaped}$`).exec(uri);
  if (!match) return null;
  const names = [...template.matchAll(/\{([^}]+)\}/g)].map((item) => item[1]);
  return Object.fromEntries(names.map((name, index) => [name, decodeURIComponent(match[index + 1] ?? "")]));
}

function mcpContentResult(value: unknown) {
  if (value && typeof value === "object" && Array.isArray((value as { content?: unknown }).content)) return value as never;
  const text = typeof value === "string" ? value : JSON.stringify(value ?? null, null, 2);
  return { content: [{ type: "text", text }], isError: Boolean((value as { isError?: boolean })?.isError), structuredContent: value };
}

async function handleArcMcpRequest(request: { method: string; url: string; headers: Record<string, string>; body: Uint8Array }): Promise<{ status?: number; headers?: Record<string, string>; body?: string | Uint8Array }> {
  const cors = {
    "access-control-allow-origin": "*",
    "access-control-allow-methods": "POST, OPTIONS",
    "access-control-allow-headers": "authorization, content-type, mcp-session-id",
    "access-control-expose-headers": "mcp-session-id",
  };
  if (request.method === "OPTIONS") return { status: 204, headers: cors, body: "" };
  const authorization = request.headers.authorization ?? request.headers.Authorization ?? "";
  if (authorization !== `Bearer ${arcMcpToken}`) return { status: 401, headers: { ...cors, "content-type": "text/plain" }, body: "Unauthorized" };
  if (request.method !== "POST") return { status: 405, headers: { ...cors, "content-type": "text/plain", allow: "POST" }, body: "Method not allowed" };
  let message: { id?: number | string; method?: string; params?: Record<string, unknown> };
  try {
    // eslint-disable-next-line typescript/no-unsafe-assignment -- JSON shape is checked below.
    message = JSON.parse(new TextDecoder().decode(request.body));
  }
  catch { return { status: 400, headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }) }; }
  const respond = (result: unknown) => ({ status: 200, headers: { ...cors, "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: message.id ?? null, result }) });
  const fail = (code: number, text: string) => ({ status: 200, headers: { ...cors, "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: message.id ?? null, error: { code, message: text } }) });
  const scope = mcpScopeFromUrl(request.url);
  const entries = [...mcpExposures.values()].filter((entry) => !scope || entry.pluginId === scope);
  const nameOf = (entry: { pluginId: string; kind: string; definition: unknown }) => mcpExposureName(entry, scope);
  const method = message.method ?? "";
  if (!method) return fail(-32600, "Invalid request");
  if (method.startsWith("notifications/")) return { status: 202, headers: cors, body: "" };
  try {
    if (method === "initialize") return respond({
      protocolVersion: "2025-06-18",
      capabilities: {
        tools: entries.some((entry) => entry.kind === "tool") ? { listChanged: false } : undefined,
        resources: entries.some((entry) => entry.kind === "resource" || entry.kind === "resourceTemplate") ? { subscribe: false, listChanged: false } : undefined,
        prompts: entries.some((entry) => entry.kind === "prompt") ? { listChanged: false } : undefined,
      },
      serverInfo: { name: "Arc", version: "0.1.2" },
    });
    if (method === "ping") return respond({});
    if (method === "tools/list") return respond({ tools: entries.flatMap((entry) => {
      if (entry.kind !== "tool") return [];
      const definition = mcpExposureDefinition(entry);
      return [{ name: nameOf(entry), title: definition.title, description: definition.description, inputSchema: definition.inputSchema ?? { type: "object" }, outputSchema: definition.outputSchema, annotations: definition.annotations }];
    }) });
    if (method === "tools/call") {
      const name = String(message.params?.name ?? "");
      const entry = entries.find((candidate) => candidate.kind === "tool" && nameOf(candidate) === name);
      if (!entry) return fail(-32602, `Unknown tool: ${name}`);
      const handler = entry.handler as (args: unknown) => unknown;
      return respond(mcpContentResult(await handler(message.params?.arguments ?? {})));
    }
    if (method === "resources/list") return respond({ resources: entries.flatMap((entry) => {
      if (entry.kind !== "resource") return [];
      const definition = mcpExposureDefinition(entry);
      return [{ uri: definition.uri, name: definition.name ?? definition.uri, description: definition.description, mimeType: definition.mimeType }];
    }) });
    if (method === "resources/templates/list") return respond({ resourceTemplates: entries.flatMap((entry) => {
      if (entry.kind !== "resourceTemplate") return [];
      const definition = mcpExposureDefinition(entry);
      return [{ uriTemplate: definition.uriTemplate ?? definition.uri, name: definition.name ?? definition.uriTemplate, description: definition.description, mimeType: definition.mimeType }];
    }) });
    if (method === "resources/read") {
      const uri = String(message.params?.uri ?? "");
      const resource = entries.find((entry) => entry.kind === "resource" && mcpExposureDefinition(entry).uri === uri);
      const template = entries.find((entry) => entry.kind === "resourceTemplate" && mcpTemplateMatches(String(mcpExposureDefinition(entry).uriTemplate ?? mcpExposureDefinition(entry).uri ?? ""), uri));
      if (!resource && !template) return fail(-32602, `Unknown resource: ${uri}`);
      const entry = resource ?? template;
      if (!entry) return fail(-32602, `Unknown resource: ${uri}`);
      const handler = entry.handler as (uri: string, variables?: Record<string, string>) => unknown;
      const value = await handler(uri, template ? mcpTemplateMatches(String(mcpExposureDefinition(template).uriTemplate ?? mcpExposureDefinition(template).uri ?? ""), uri) ?? undefined : undefined);
      const definition = mcpExposureDefinition(entry);
      const content = typeof value === "string" ? { uri, mimeType: definition.mimeType, text: value } : value && typeof value === "object" && "bytes" in (value as Record<string, unknown>) ? { uri, mimeType: definition.mimeType, blob: (value as { bytes: unknown }).bytes } : { uri, mimeType: definition.mimeType, text: JSON.stringify(value ?? null, null, 2) };
      return respond({ contents: [content] });
    }
    if (method === "prompts/list") return respond({ prompts: entries.flatMap((entry) => {
      if (entry.kind !== "prompt") return [];
      const definition = mcpExposureDefinition(entry);
      return [{ name: nameOf(entry), description: definition.description, arguments: definition.arguments }];
    }) });
    if (method === "prompts/get") {
      const name = String(message.params?.name ?? "");
      const entry = entries.find((candidate) => candidate.kind === "prompt" && nameOf(candidate) === name);
      if (!entry) return fail(-32602, `Unknown prompt: ${name}`);
      const value = await (entry.handler as (args: unknown) => unknown)(message.params?.arguments ?? {});
      const definition = mcpExposureDefinition(entry);
      return respond(value && typeof value === "object" && Array.isArray((value as { messages?: unknown }).messages)
        ? value
        : { description: definition.description, messages: [{ role: "user", content: { type: "text", text: typeof value === "string" ? value : JSON.stringify(value ?? null, null, 2) } }] });
    }
    return fail(-32601, `Method not found: ${method}`);
  } catch (error) {
    return fail(-32603, String(error));
  }
}

async function ensureArcMcpServer(): Promise<void> {
  if (arcMcpServerHandle) return;
  if (arcMcpServerStarting) return arcMcpServerStarting;
  arcMcpServerStarting = (async () => {
    try {
      arcMcpServerHandle = await listenPluginHttp(invoke, "arc-mcp", handleArcMcpRequest, { host: "127.0.0.1", port: 0, replyTimeoutSecs: 900 });
      arcMcpServerUrl = `${arcMcpServerHandle.url.replace(/\/$/, "")}/mcp`;
      emitMcpEvent("server", { id: "arc", state: "connected", url: arcMcpServerUrl });
    } catch (error) {
      pluginHost.notify(`Could not start Arc MCP server: ${String(error)}`);
    } finally {
      arcMcpServerStarting = null;
    }
  })();
  return arcMcpServerStarting;
}

function exposeMcp(kind: string, definition: unknown, handler: unknown, pluginId: string, active: ActivePlugin): () => void {
  const id = `${pluginId}:${kind}:${Math.random().toString(36).slice(2)}`;
  mcpExposures.set(id, { pluginId, kind, definition, handler });
  emitMcpEvent("exposure-changed", { pluginId });
  void ensureArcMcpServer();
  const dispose = () => {
    mcpExposures.delete(id);
    emitMcpEvent("exposure-changed", { pluginId });
  };
  track(active, dispose);
  return dispose;
}
