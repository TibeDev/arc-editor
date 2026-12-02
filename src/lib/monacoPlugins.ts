import type * as Monaco from "monaco-editor";
import { getModel, modelUri, pathForModel } from "./monaco";
import type {
  PluginCompletionItem,
  PluginDisposable,
  PluginDocumentSymbol,
  PluginEdit,
  PluginFoldingRange,
  PluginLanguageContribution,
  PluginLanguageProviderEntry,
  PluginLanguageProviderKind,
  PluginLanguageSelector,
  PluginWorkspaceEdit,
} from "./pluginRuntime";

const completionKinds: Record<string, number> = {
  text: 18,
  method: 0,
  function: 1,
  constructor: 2,
  field: 3,
  variable: 4,
  class: 5,
  interface: 7,
  module: 8,
  property: 9,
  unit: 12,
  value: 13,
  enum: 15,
  keyword: 17,
  snippet: 28,
  color: 19,
  file: 20,
  reference: 21,
  folder: 23,
  enumMember: 16,
  constant: 14,
  struct: 6,
  event: 10,
  operator: 11,
  typeParameter: 24,
};

const symbolKinds: Record<string, number> = {
  file: 0,
  module: 1,
  namespace: 2,
  package: 3,
  class: 4,
  method: 5,
  property: 6,
  field: 7,
  constructor: 8,
  enum: 9,
  interface: 10,
  function: 11,
  variable: 12,
  constant: 13,
  string: 14,
  number: 15,
  boolean: 16,
  array: 17,
  object: 18,
  key: 19,
  null: 20,
  enumMember: 21,
  struct: 22,
  event: 23,
  operator: 24,
  typeParameter: 25,
};

const severityValues: Record<string, number> = { hint: 1, info: 2, warning: 4, error: 8 };

const foldingKinds: Record<string, string> = { comment: "comment", imports: "imports", region: "region" };
const monacoRegisteredLanguages = new Set<string>();

type LanguageLike = {
  id: string;
  aliases?: string[];
  extensions?: string[];
  filenames?: string[];
};

type MonacoLanguageLike = {
  id: string;
  aliases?: string[];
  extensions?: string[];
};

const normalizeExtension = (value: string) => value.replace(/^\./, "").toLowerCase();

const languageMatches = (language: LanguageLike, target: string): boolean => {
  const value = target.replace(/^\./, "").toLowerCase();
  return (
    language.id === target ||
    language.id.split(":").pop() === target ||
    (language.aliases ?? []).some((alias) => alias.toLowerCase() === value) ||
    (language.extensions ?? []).some((extension) => normalizeExtension(extension) === value) ||
    (language.filenames ?? []).some((filename) => filename === target || matchGlob(target, filename))
  );
};

const allLanguageIds = (languages: LanguageLike[], monacoLanguages: MonacoLanguageLike[]): string[] => {
  const ids = new Set<string>();
  for (const language of languages) ids.add(language.id);
  for (const language of monacoLanguages) ids.add(language.id);
  return [...ids];
};

const resolveStringTarget = (
  selector: string,
  languages: LanguageLike[],
  monacoLanguages: MonacoLanguageLike[],
): string[] => {
  if (selector === "*") return allLanguageIds(languages, monacoLanguages);
  const pluginMatches = languages.filter((language) => languageMatches(language, selector)).map((language) => language.id);
  if (pluginMatches.length) return [...new Set(pluginMatches)];
  const value = selector.replace(/^\./, "").toLowerCase();
  const monacoMatches = monacoLanguages
    .filter(
      (language) =>
        language.id === selector ||
        (language.aliases ?? []).some((alias) => alias.toLowerCase() === value) ||
        (language.extensions ?? []).some((extension) => normalizeExtension(extension) === value),
    )
    .map((language) => language.id);
  return [...new Set(monacoMatches)];
};

export function resolveSelectorTargets(
  selector: PluginLanguageSelector,
  languages: LanguageLike[],
  monacoLanguages: MonacoLanguageLike[],
): string[] {
  const entries = Array.isArray(selector) ? selector : [selector];
  const targets = new Set<string>();
  for (const entry of entries) {
    if (typeof entry === "string") {
      for (const target of resolveStringTarget(entry, languages, monacoLanguages)) targets.add(target);
      continue;
    }
    if (entry.language) {
      for (const target of resolveStringTarget(entry.language, languages, monacoLanguages)) targets.add(target);
    } else {
      for (const target of allLanguageIds(languages, monacoLanguages)) targets.add(target);
    }
  }
  return [...targets];
}

const globCache = new Map<string, RegExp | null>();

const matchGlob = (path: string, pattern: string): boolean => {
  let matcher = globCache.get(pattern);
  if (matcher === undefined) {
    const escaped = pattern
      .replace(/[.+^${}()|[\]\\]/g, "\\$&")
      .replace(/\*\*/g, "\u0000")
      .replace(/\*/g, "[^/]*")
      .replace(/\?/g, "[^/]")
      .replace(/\u0000/g, ".*");
    try {
      matcher = new RegExp(`^${escaped}$`);
    } catch {
      matcher = null;
    }
    if (globCache.size > 500) globCache.clear();
    globCache.set(pattern, matcher);
  }
  return matcher ? matcher.test(path.replace(/\\/g, "/")) : path.includes(pattern);
};

const schemeOfPath = (path: string) => {
  const match = /^([a-z][a-z0-9+.-]*):/i.exec(path);
  return match ? match[1].toLowerCase() : "file";
};

const pathFromUri = (uri: string): string => {
  if (!uri.startsWith("file://")) return decodeURIComponent(uri);
  return decodeURIComponent(uri.slice("file://".length));
};

export function selectorMatchesPath(
  selector: PluginLanguageSelector,
  context: { language: string; path: string; languages: LanguageLike[] },
): boolean {
  const entries = Array.isArray(selector) ? selector : [selector];
  return entries.some((entry) => {
    if (entry === "*") return true;
    if (typeof entry === "string") {
      const language = context.languages.find((item) => item.id === context.language);
      if (language && languageMatches(language, entry)) return true;
      const extension = context.path.includes(".") ? context.path.split("/").pop()?.split(".").pop()?.toLowerCase() : undefined;
      return entry === context.language || entry === context.language.split(":").pop() || (extension !== undefined && entry.replace(/^\./, "").toLowerCase() === extension);
    }
    if (entry.language) {
      const direct = entry.language === context.language || entry.language === context.language.split(":").pop();
      if (!direct && !resolveSelectorTargets(entry.language, context.languages, []).includes(context.language)) return false;
    }
    if (entry.scheme && entry.scheme !== schemeOfPath(context.path)) return false;
    if (entry.pattern && !matchGlob(context.path, entry.pattern)) return false;
    return Boolean(entry.language || entry.scheme || entry.pattern);
  });
}

const offsetRange = (model: Monaco.editor.ITextModel, range: { from?: number; to?: number }): Monaco.IRange => {
  const length = model.getValueLength();
  const from = Math.max(0, Math.min(range.from ?? 0, length));
  const to = Math.max(from, Math.min(range.to ?? from, length));
  const start = model.getPositionAt(from);
  const end = model.getPositionAt(to);
  return { startLineNumber: start.lineNumber, startColumn: start.column, endLineNumber: end.lineNumber, endColumn: end.column };
};

export function toMonacoCompletionItem(
  item: PluginCompletionItem,
  model: Monaco.editor.ITextModel,
  defaultRange: Monaco.IRange,
): Monaco.languages.CompletionItem {
  const converted: Monaco.languages.CompletionItem = {
    label: item.label,
    kind: completionKinds[item.kind ?? "text"] ?? 18,
    range: item.range ? offsetRange(model, item.range) : defaultRange,
    insertText: item.insertText ?? item.label,
    detail: item.detail,
    documentation: item.documentation === undefined ? undefined : { value: item.documentation },
    sortText: item.sortText,
    filterText: item.filterText,
    commitCharacters: item.commitCharacters,
  } as Monaco.languages.CompletionItem;
  if (item.snippet) converted.insertTextRules = 4;
  Object.defineProperty(converted, "__pluginItem", { value: item, enumerable: false });
  return converted;
}

export function toMonacoHover(result: unknown, model: Monaco.editor.ITextModel): Monaco.languages.Hover | null {
  if (typeof result === "string") return result.trim() ? { contents: [{ value: result }] } : null;
  if (!result || typeof result !== "object") return null;
  const entry = result as { text?: unknown; html?: unknown; contents?: unknown; range?: { from?: number; to?: number } };
  const parts = Array.isArray(entry.contents) ? entry.contents : entry.contents === undefined ? [] : [entry.contents];
  const text = [entry.text, entry.html, ...parts.map((part) => (typeof part === "string" ? part : (part as { value?: unknown })?.value))]
    .filter((part): part is string => typeof part === "string" && part.trim().length > 0)
    .join("\n\n");
  if (!text) return null;
  return {
    contents: [{ value: text }],
    range: entry.range ? offsetRange(model, entry.range) : undefined,
  };
}

type LocationLike = {
  path?: string;
  uri?: string;
  from?: number;
  to?: number;
  line?: number;
  column?: number;
  range?: { from?: number; to?: number; start?: { line?: number; character?: number }; end?: { line?: number; character?: number } };
};

const locationPath = (location: LocationLike): string | null => {
  if (typeof location.path === "string" && location.path) return location.path;
  if (typeof location.uri === "string" && location.uri) return pathFromUri(location.uri);
  return null;
};

const locationRange = (location: LocationLike, workspace: string, monaco: typeof Monaco): Monaco.IRange => {
  const path = locationPath(location);
  const model = path ? getModel(path) : undefined;
  if (model) {
    const from = location.from ?? location.range?.from;
    const to = location.to ?? location.range?.to;
    if (from !== undefined || to !== undefined) return offsetRange(model, { from, to });
  }
  const line = location.line ?? location.range?.start?.line ?? 0;
  const column = location.column ?? location.range?.start?.character ?? 0;
  const endLine = location.range?.end?.line ?? line;
  const endColumn = location.range?.end?.character ?? column;
  void workspace;
  void monaco;
  return {
    startLineNumber: line + 1,
    startColumn: column + 1,
    endLineNumber: endLine + 1,
    endColumn: endColumn + 1,
  };
};

export function toMonacoLocations(result: unknown, workspace: string, monaco: typeof Monaco): Monaco.languages.Location[] {
  const values = Array.isArray(result) ? result : result == null ? [] : [result];
  return values.flatMap((value) => {
    const location = value as LocationLike;
    if (!location || typeof location !== "object") return [];
    const path = locationPath(location);
    if (!path) return [];
    return [{ uri: modelUri(monaco, workspace, path), range: locationRange(location, workspace, monaco) }];
  });
}

const workspaceEntries = (edit: PluginWorkspaceEdit): { path: string; edits: PluginEdit[]; version?: number }[] => {
  const entries: { path: string; edits: PluginEdit[]; version?: number }[] = [];
  if (edit.changes) for (const [path, edits] of Object.entries(edit.changes)) entries.push({ path: pathFromUri(path), edits });
  if (edit.documentChanges) for (const change of edit.documentChanges) entries.push({ path: pathFromUri(change.uri), edits: change.edits, version: change.version });
  return entries;
};

export function toMonacoWorkspaceEdit(edit: PluginWorkspaceEdit, workspace: string, monaco: typeof Monaco): Monaco.languages.WorkspaceEdit {
  const edits: Monaco.languages.IWorkspaceTextEdit[] = [];
  for (const entry of workspaceEntries(edit)) {
    const model = getModel(entry.path);
    for (const change of entry.edits) {
      const range = model ? offsetRange(model, change.range) : { startLineNumber: 1, startColumn: 1, endLineNumber: 1, endColumn: 1 };
      edits.push({ resource: modelUri(monaco, workspace, entry.path), textEdit: { range, text: change.text }, versionId: entry.version });
    }
  }
  return { edits };
}

const documentSymbol = (value: unknown, model: Monaco.editor.ITextModel): Monaco.languages.DocumentSymbol | null => {
  if (!value || typeof value !== "object") return null;
  const entry = value as PluginDocumentSymbol & { from?: number; to?: number; rangeStart?: number; rangeEnd?: number };
  const name = typeof entry.name === "string" ? entry.name : undefined;
  if (!name) return null;
  const range = entry.range
    ? offsetRange(model, entry.range)
    : offsetRange(model, { from: entry.from ?? 0, to: entry.to ?? entry.from ?? 0 });
  const selectionRange = entry.selectionRange ? offsetRange(model, entry.selectionRange) : range;
  const kindValue = typeof entry.kind === "string" ? symbolKinds[entry.kind] : entry.kind;
  return {
    name,
    detail: entry.detail ?? "",
    kind: typeof kindValue === "number" ? kindValue : 11,
    tags: [],
    range,
    selectionRange,
    children: Array.isArray(entry.children)
      ? entry.children.map((child) => documentSymbol(child, model)).filter((child): child is Monaco.languages.DocumentSymbol => Boolean(child))
      : undefined,
  };
};

export function toMonacoDocumentSymbols(result: unknown, model: Monaco.editor.ITextModel): Monaco.languages.DocumentSymbol[] {
  const values = Array.isArray(result) ? result : result == null ? [] : [result];
  return values.map((value) => documentSymbol(value, model)).filter((value): value is Monaco.languages.DocumentSymbol => Boolean(value));
}

export function toMonacoFoldingRanges(result: unknown, model: Monaco.editor.ITextModel): Monaco.languages.FoldingRange[] {
  const values = Array.isArray(result) ? result : result == null ? [] : [result];
  const ranges: Monaco.languages.FoldingRange[] = [];
  const seen = new Set<string>();
  for (const value of values) {
    const entry = value as PluginFoldingRange;
    if (!entry || typeof entry !== "object") continue;
    const from = Math.max(0, Math.min(entry.from, model.getValueLength()));
    const to = Math.max(from, Math.min(entry.to, model.getValueLength()));
    if (to <= from) continue;
    const start = model.getPositionAt(from).lineNumber;
    const end = model.getPositionAt(to).lineNumber;
    if (end <= start) continue;
    const key = `${start}:${end}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const kind = entry.kind ? foldingKinds[entry.kind] : undefined;
    ranges.push({ start, end, kind: kind as unknown as Monaco.languages.FoldingRangeKind | undefined });
  }
  return ranges;
}

export function encodeSemanticTokens(
  result: unknown,
  model: Monaco.editor.ITextModel,
  legend: Monaco.languages.SemanticTokensLegend,
): Monaco.languages.SemanticTokens {
  const values = Array.isArray(result) ? result : result == null ? [] : [result];
  const tokens = values
    .map((value) => value as { from?: number; to?: number; length?: number; type?: string; modifiers?: string[] })
    .map((token) => ({
      from: Math.max(0, token.from ?? 0),
      to: Math.max(0, token.to ?? (token.from ?? 0) + (token.length ?? 0)),
      type: token.type ?? "",
      modifiers: token.modifiers ?? [],
    }))
    .filter((token) => token.to > token.from && legend.tokenTypes.includes(token.type))
    .sort((left, right) => left.from - right.from || left.to - right.to);
  const data: number[] = [];
  let previousLine = 0;
  let previousColumn = 0;
  for (const token of tokens) {
    const start = model.getPositionAt(token.from);
    const end = model.getPositionAt(Math.min(token.to, model.getValueLength()));
    const deltaLine = start.lineNumber - 1 - previousLine;
    const deltaColumn = deltaLine === 0 ? start.column - 1 - previousColumn : start.column - 1;
    let modifiers = 0;
    for (const modifier of token.modifiers) {
      const index = legend.tokenModifiers.indexOf(modifier);
      if (index >= 0) modifiers |= 1 << index;
    }
    data.push(deltaLine, deltaColumn, Math.max(1, end.column - start.column), legend.tokenTypes.indexOf(token.type), modifiers);
    previousLine = start.lineNumber - 1;
    previousColumn = start.column - 1;
  }
  return { data: new Uint32Array(data) };
}

export function diagnosticToMarker(item: unknown, model: Monaco.editor.ITextModel): Monaco.editor.IMarkerData {
  const entry = item as { severity?: string; message?: string; from?: number; to?: number; code?: string; source?: string };
  const range = offsetRange(model, { from: entry.from ?? 0, to: entry.to ?? entry.from ?? 0 });
  return {
    ...range,
    severity: severityValues[entry.severity ?? "error"] ?? 8,
    message: entry.message ?? "",
    code: entry.code,
    source: entry.source,
  };
}

const noDisposable: PluginDisposable = { dispose: () => undefined };

const safeCall = async <T>(notify: ((message: string) => void) | undefined, label: string, call: () => T | Promise<T>): Promise<T | null> => {
  try {
    return await call();
  } catch (error) {
    notify?.(`Plugin ${label} provider failed: ${String(error)}`);
    return null;
  }
};

const contextFromModel = (model: Monaco.editor.ITextModel, path: string, position: Monaco.IPosition) => {
  const line = model.getLineContent(position.lineNumber);
  const lineFrom = model.getOffsetAt({ lineNumber: position.lineNumber, column: 1 });
  const offset = model.getOffsetAt(position);
  const word = /[A-Za-z0-9_$-]*$/.exec(line.slice(0, position.column - 1))?.[0] ?? "";
  return {
    path,
    language: model.getLanguageId(),
    text: model.getValue(),
    offset,
    line,
    lineFrom,
    lineTo: lineFrom + line.length,
    word,
  };
};

const offsetPositionRange = (model: Monaco.editor.ITextModel, value: unknown): Monaco.IRange => {
  const entry = value as { from?: number; to?: number; range?: { from?: number; to?: number } };
  return offsetRange(model, { from: entry.from ?? entry.range?.from, to: entry.to ?? entry.range?.to });
};

type BridgeOptions = {
  monaco: typeof Monaco;
  languages: PluginLanguageContribution[];
  providers: PluginLanguageProviderEntry[];
  workspace: string;
  getModelByPath: (path: string) => Monaco.editor.ITextModel | undefined;
  runCommand: (id: string) => Promise<void>;
  notify?: (message: string) => void;
};

const commandBridgeIds = new Set<string>();
let actionCounter = 0;

const ensureCommand = (
  options: BridgeOptions,
  pluginId: string,
  commandId: string,
  disposables: Monaco.IDisposable[],
): string => {
  const id = `arc.plugin.${pluginId}.${commandId}`;
  if (!commandBridgeIds.has(id)) {
    commandBridgeIds.add(id);
    disposables.push(options.monaco.editor.registerCommand(id, () => { void options.runCommand(commandId); }));
  }
  return id;
};

const languageOptions = (options: BridgeOptions) => options.languages.map(({ id, aliases, extensions, filenames }) => ({ id, aliases, extensions, filenames }));

export function registerMonacoPluginLanguages(
  monaco: typeof Monaco,
  languages: PluginLanguageContribution[],
): PluginDisposable {
  const disposables: Monaco.IDisposable[] = [];
  for (const language of languages) {
    if (!monacoRegisteredLanguages.has(language.id)) {
      monacoRegisteredLanguages.add(language.id);
      monaco.languages.register({
        id: language.id,
        extensions: language.extensions,
        filenames: language.filenames,
        aliases: language.aliases,
      });
    }
    if (language.monarch) {
      disposables.push(monaco.languages.setMonarchTokensProvider(language.id, language.monarch as Monaco.languages.IMonarchLanguage));
    }
    const configuration = language.configuration ?? (language.monarch as { configuration?: unknown } | undefined)?.configuration;
    if (configuration) {
      disposables.push(monaco.languages.setLanguageConfiguration(language.id, configuration as Monaco.languages.LanguageConfiguration));
    }
  }
  return {
    dispose: () => {
      for (const disposable of disposables) disposable.dispose();
    },
  };
}

export function registerMonacoPluginProviders(options: BridgeOptions): PluginDisposable {
  const { monaco, providers, workspace } = options;
  if (!providers.length) return noDisposable;
  const disposables: Monaco.IDisposable[] = [];
  const monacoLanguages = monaco.languages.getLanguages();
  const languageList = languageOptions(options);
  const applies = (entry: PluginLanguageProviderEntry, path: string, language: string) =>
    selectorMatchesPath(entry.selector, { path, language, languages: languageList });
  const pathFor = (model: Monaco.editor.ITextModel) => pathForModel(model) ?? pathFromUri(model.uri.toString());
  const completionModels = new WeakMap<object, Monaco.editor.ITextModel>();

  for (const entry of providers) {
    if (entry.kind === "workspaceSymbol") continue;
    for (const target of resolveSelectorTargets(entry.selector, languageList, monacoLanguages)) {
      const provider = entry.provider as Record<string, (...args: any[]) => any>;
      switch (entry.kind as PluginLanguageProviderKind) {
        case "completion": {
          disposables.push(monaco.languages.registerCompletionItemProvider(target, {
            async provideCompletionItems(model, position) {
              const path = pathFor(model);
              if (!applies(entry, path, model.getLanguageId())) return { suggestions: [] };
              const line = model.getLineContent(position.lineNumber);
              const before = line.slice(0, position.column - 1);
              const wordStart = before.match(/[A-Za-z0-9_$-]*$/)?.[0].length ?? 0;
              const from = model.getOffsetAt(position) - wordStart;
              const to = model.getOffsetAt(position);
              const wordRange = offsetRange(model, { from, to });
              const result = await safeCall(options.notify, "completion", () => provider.provideCompletionItems({
                ...contextFromModel(model, path, position), offset: to, from, to,
              })) as unknown;
              const items = Array.isArray(result) ? result : (result as { items?: unknown[] } | null)?.items ?? [];
              const suggestions = (items as PluginCompletionItem[]).map((item) => {
                const converted = toMonacoCompletionItem(item, model, wordRange);
                completionModels.set(converted, model);
                return converted;
              });
              return { suggestions };
            },
            async resolveCompletionItem(item) {
              if (!provider.resolveCompletionItem) return item;
              const original = (item as { __pluginItem?: PluginCompletionItem }).__pluginItem;
              const itemModel = completionModels.get(item);
              if (!original || !itemModel) return item;
              const result = await safeCall(options.notify, "completion", () => provider.resolveCompletionItem?.(original));
              return result ? toMonacoCompletionItem(result as PluginCompletionItem, itemModel, item.range as Monaco.IRange) : item;
            },
          }));
          break;
        }
        case "hover": {
          disposables.push(monaco.languages.registerHoverProvider(target, {
            async provideHover(model, position) {
              const path = pathFor(model);
              if (!applies(entry, path, model.getLanguageId())) return null;
              const context = contextFromModel(model, path, position);
              const result = await safeCall(options.notify, "hover", () => provider.provideHover({
                path, language: context.language, text: context.text, offset: context.offset, line: context.line,
              }));
              return toMonacoHover(result, model);
            },
          }));
          break;
        }
        case "definition": {
          disposables.push(monaco.languages.registerDefinitionProvider(target, {
            async provideDefinition(model, position) {
              const path = pathFor(model);
              if (!applies(entry, path, model.getLanguageId())) return [];
              const context = contextFromModel(model, path, position);
              const result = await safeCall(options.notify, "definition", () => provider.provideLocations(context));
              return toMonacoLocations(result, workspace, monaco);
            },
          }));
          break;
        }
        case "reference": {
          disposables.push(monaco.languages.registerReferenceProvider(target, {
            async provideReferences(model, position) {
              const path = pathFor(model);
              if (!applies(entry, path, model.getLanguageId())) return [];
              const context = contextFromModel(model, path, position);
              const result = await safeCall(options.notify, "reference", () => provider.provideLocations(context));
              return toMonacoLocations(result, workspace, monaco);
            },
          }));
          break;
        }
        case "rename": {
          disposables.push(monaco.languages.registerRenameProvider(target, {
            async provideRenameEdits(model, position, newName) {
              const path = pathFor(model);
              if (!applies(entry, path, model.getLanguageId())) return { edits: [] };
              const context = contextFromModel(model, path, position);
              const result = await safeCall(options.notify, "rename", () => provider.provideRename
                ? provider.provideRename({ ...context, newName })
                : provider.provideLocations({ ...context, newName }));
              if (result && typeof result === "object" && ("changes" in result || "documentChanges" in result)) {
                return toMonacoWorkspaceEdit(result as PluginWorkspaceEdit, workspace, monaco);
              }
              const locations = toMonacoLocations(result, workspace, monaco);
              return {
                edits: locations.map((location) => ({
                  resource: location.uri,
                  textEdit: { range: location.range, text: newName },
                  versionId: undefined,
                })),
              };
            },
          }));
          break;
        }
        case "formatting": {
          disposables.push(monaco.languages.registerDocumentFormattingEditProvider(target, {
            async provideDocumentFormattingEdits(model) {
              const path = pathFor(model);
              if (!applies(entry, path, model.getLanguageId())) return [];
              const result = await safeCall(options.notify, "formatting", () => provider.provideFormatting({
                path, language: model.getLanguageId(), text: model.getValue(),
              }));
              const text = typeof result === "string" ? result : (result as { text?: string } | null)?.text;
              return typeof text === "string" && text !== model.getValue() ? [{ range: model.getFullModelRange(), text }] : [];
            },
          }));
          break;
        }
        case "folding": {
          disposables.push(monaco.languages.registerFoldingRangeProvider(target, {
            async provideFoldingRanges(model) {
              const path = pathFor(model);
              if (!applies(entry, path, model.getLanguageId())) return [];
              const batch = provider.provideFoldingRanges
                ? await safeCall(options.notify, "folding", () => provider.provideFoldingRanges({ path, language: model.getLanguageId(), text: model.getValue() }))
                : null;
              if (Array.isArray(batch)) return toMonacoFoldingRanges(batch, model);
              if (!provider.provideFoldingRange) return [];
              const ranges: unknown[] = [];
              const limit = Math.min(model.getLineCount(), 2000);
              for (let line = 1; line <= limit; line += 1) {
                const value = await safeCall(options.notify, "folding", () => provider.provideFoldingRange({ path, language: model.getLanguageId(), text: model.getValue(), line }));
                if (value) ranges.push(value);
              }
              return toMonacoFoldingRanges(ranges, model);
            },
          }));
          break;
        }
        case "selectionRange": {
          disposables.push(monaco.languages.registerSelectionRangeProvider(target, {
            async provideSelectionRanges(model, positions) {
              const path = pathFor(model);
              if (!applies(entry, path, model.getLanguageId())) return positions.map(() => []);
              return Promise.all(positions.map(async (position) => {
                const context = contextFromModel(model, path, position);
                const result = await safeCall(options.notify, "selectionRange", () => provider.provideRanges(context));
                const values = Array.isArray(result) ? result : result == null ? [] : [result];
                const ranges = values.map((value) => offsetPositionRange(model, value)).sort((left, right) => {
                  const leftSize = (left.endLineNumber - left.startLineNumber) * 100000 + left.endColumn - left.startColumn;
                  const rightSize = (right.endLineNumber - right.startLineNumber) * 100000 + right.endColumn - right.startColumn;
                  return leftSize - rightSize;
                });
                return ranges.map((range) => ({ range }));
              }));
            },
          }));
          break;
        }
        case "documentSymbol": {
          disposables.push(monaco.languages.registerDocumentSymbolProvider(target, {
            async provideDocumentSymbols(model) {
              const path = pathFor(model);
              if (!applies(entry, path, model.getLanguageId())) return [];
              const context = contextFromModel(model, path, { lineNumber: 1, column: 1 });
              const result = await safeCall(options.notify, "documentSymbol", () => provider.provideRanges(context));
              return toMonacoDocumentSymbols(result, model);
            },
          }));
          break;
        }
        case "codeAction": {
          disposables.push(monaco.languages.registerCodeActionProvider(target, {
            async provideCodeActions(model) {
              const path = pathFor(model);
              if (!applies(entry, path, model.getLanguageId())) return { actions: [], dispose: () => undefined };
              const context = contextFromModel(model, path, { lineNumber: 1, column: 1 });
              const result = await safeCall(options.notify, "codeAction", () => provider.provideRanges(context));
              const values = Array.isArray(result) ? result : result == null ? [] : [result];
              const actions = values.map((value) => {
                const action = value as { title?: string; label?: string; edit?: unknown; command?: { id?: string; title?: string; arguments?: unknown[] }; run?: () => unknown };
                let command: Monaco.languages.Command | undefined;
                if (action.command?.id) {
                  command = {
                    id: ensureCommand(options, entry.pluginId, action.command.id, disposables),
                    title: action.command.title ?? action.title ?? action.label ?? "Run command",
                    arguments: action.command.arguments,
                  };
                } else if (action.run) {
                  const id = `arc.plugin.${entry.pluginId}.action-${++actionCounter}`;
                  disposables.push(monaco.editor.registerCommand(id, () => { void action.run?.(); }));
                  command = { id, title: action.title ?? action.label ?? "Run action" };
                }
                return {
                  title: action.title ?? action.label ?? "Code action",
                  edit: action.edit ? toMonacoWorkspaceEdit(action.edit as PluginWorkspaceEdit, workspace, monaco) : undefined,
                  command,
                };
              });
              return { actions, dispose: () => undefined };
            },
          }));
          break;
        }
        case "codeLens": {
          disposables.push(monaco.languages.registerCodeLensProvider(target, {
            async provideCodeLenses(model) {
              const path = pathFor(model);
              if (!applies(entry, path, model.getLanguageId())) return { lenses: [], dispose: () => undefined };
              const context = contextFromModel(model, path, { lineNumber: 1, column: 1 });
              const result = await safeCall(options.notify, "codeLens", () => provider.provideRanges(context));
              const values = Array.isArray(result) ? result : result == null ? [] : [result];
              const lenses = values.map((value) => {
                const lens = value as { from?: number; range?: { from?: number }; label?: string; title?: string; command?: { id?: string; title?: string; arguments?: unknown[] } };
                const from = lens.from ?? lens.range?.from ?? 0;
                const title = lens.label ?? lens.title ?? lens.command?.title ?? "Run";
                return {
                  range: offsetRange(model, { from, to: from }),
                  command: lens.command?.id ? {
                    id: ensureCommand(options, entry.pluginId, lens.command.id, disposables),
                    title,
                    arguments: lens.command.arguments,
                  } : undefined,
                };
              });
              return { lenses, dispose: () => undefined };
            },
          }));
          break;
        }
        case "inlayHints": {
          disposables.push(monaco.languages.registerInlayHintsProvider(target, {
            async provideInlayHints(model) {
              const path = pathFor(model);
              if (!applies(entry, path, model.getLanguageId())) return { hints: [], dispose: () => undefined };
              const context = contextFromModel(model, path, { lineNumber: 1, column: 1 });
              const result = await safeCall(options.notify, "inlayHints", () => provider.provideRanges(context));
              const values = Array.isArray(result) ? result : result == null ? [] : [result];
              return {
                hints: values.flatMap((value) => {
                  const hint = value as { from?: number; position?: number | { line?: number; character?: number }; label?: string; text?: string; kind?: number };
                  const from = hint.from ?? (typeof hint.position === "number" ? hint.position : undefined);
                  if (from === undefined) return [];
                  const position = model.getPositionAt(Math.max(0, Math.min(from, model.getValueLength())));
                  return [{ position, label: hint.label ?? hint.text ?? "", kind: hint.kind }];
                }),
                dispose: () => undefined,
              };
            },
          }));
          break;
        }
        case "signatureHelp": {
          disposables.push(monaco.languages.registerSignatureHelpProvider(target, {
            async provideSignatureHelp(model, position) {
              const path = pathFor(model);
              if (!applies(entry, path, model.getLanguageId())) return null;
              const result = await safeCall(options.notify, "signatureHelp", () => provider.provideRanges(contextFromModel(model, path, position)));
              const values = Array.isArray(result) ? result : result == null ? [] : [result];
              const signatures = values.map((value) => {
                const signature = value as { label?: string; signature?: string; documentation?: string; parameters?: { label: string }[] };
                return {
                  label: signature.label ?? signature.signature ?? "",
                  documentation: signature.documentation,
                  parameters: signature.parameters ?? [],
                };
              });
              return signatures.length ? { value: { signatures, activeSignature: 0, activeParameter: 0 }, dispose: () => undefined } : null;
            },
          }));
          break;
        }
        case "semanticTokens": {
          const legend = entry.options as { legend?: Monaco.languages.SemanticTokensLegend } | undefined;
          const tokenTypes = legend?.legend?.tokenTypes ?? ["keyword", "string", "number", "comment", "function", "type", "property", "variable", "operator"];
          const tokenModifiers = legend?.legend?.tokenModifiers ?? [];
          const semanticLegend = { tokenTypes, tokenModifiers };
          disposables.push(monaco.languages.registerDocumentSemanticTokensProvider(target, {
            getLegend: () => semanticLegend,
            async provideDocumentSemanticTokens(model) {
              const path = pathFor(model);
              if (!applies(entry, path, model.getLanguageId())) return { data: new Uint32Array() };
              const context = contextFromModel(model, path, { lineNumber: 1, column: 1 });
              const result = await safeCall(options.notify, "semanticTokens", () => provider.provideRanges(context));
              return encodeSemanticTokens(result, model, semanticLegend);
            },
            releaseDocumentSemanticTokens: () => undefined,
          }));
          break;
        }
      }
    }
  }

  const workspaceProviders = providers.filter((entry) => entry.kind === "workspaceSymbol");
  const workspaceApi = monaco.languages as unknown as {
    registerWorkspaceSymbolProvider?: (provider: unknown) => Monaco.IDisposable;
  };
  if (workspaceProviders.length && workspaceApi.registerWorkspaceSymbolProvider) {
    disposables.push(workspaceApi.registerWorkspaceSymbolProvider({
      async provideWorkspaceSymbols(query: string) {
        const symbols: { name: string; kind: number; location: { uri: Monaco.Uri; range: Monaco.IRange } }[] = [];
        for (const entry of workspaceProviders) {
          const provider = entry.provider as { provideWorkspaceSymbols?: (value: { query: string }) => unknown; provideLocations?: (value: unknown) => unknown };
          const result = await safeCall(options.notify, "workspaceSymbol", () =>
            provider.provideWorkspaceSymbols ? provider.provideWorkspaceSymbols({ query }) : provider.provideLocations?.({ path: "", language: "", text: "", offset: 0, word: query }),
          );
          const values = Array.isArray(result) ? result : result == null ? [] : [result];
          for (const value of values) {
            const location = value as LocationLike & { name?: string; label?: string; kind?: string | number };
            const path = locationPath(location);
            if (!path) continue;
            const kindValue = typeof location.kind === "string" ? symbolKinds[location.kind] : location.kind;
            symbols.push({
              name: location.name ?? location.label ?? path,
              kind: typeof kindValue === "number" ? kindValue : 11,
              location: { uri: modelUri(monaco, workspace, path), range: locationRange(location, workspace, monaco) },
            });
          }
        }
        return symbols;
      },
    }));
  }

  return {
    dispose: () => {
      for (const disposable of disposables) disposable.dispose();
    },
  };
}

export function pluginDecorationClass(typeId: string): string {
  return `arc-plugin-decoration-${typeId.replace(/[^a-zA-Z0-9_-]+/g, "-")}`;
}

export function registerPluginDecorationStyle(
  typeId: string,
  options: { className?: string; style?: string; gutter?: boolean },
): { inlineClassName?: string; linesDecorationsClassName?: string; dispose: () => void } {
  if (typeof document === "undefined") return { inlineClassName: options.className, dispose: () => undefined };
  const styleClass = pluginDecorationClass(typeId);
  const gutterClass = `${styleClass}-gutter`;
  const styleId = `${styleClass}-style`;
  let element = document.getElementById(styleId) as HTMLStyleElement | null;
  if (!element) {
    element = document.createElement("style");
    element.id = styleId;
    document.head.appendChild(element);
  }
  element.textContent = options.style
    ? `.${styleClass} { ${options.style} }\n.${gutterClass} { ${options.style} }`
    : "";
  return {
    inlineClassName: [options.className, options.style ? styleClass : undefined].filter(Boolean).join(" ") || undefined,
    linesDecorationsClassName: options.gutter ? gutterClass : undefined,
    dispose: () => {
      element?.remove();
    },
  };
}
