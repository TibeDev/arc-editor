import type * as Monaco from "monaco-editor";

let monacoPromise: Promise<typeof Monaco> | null = null;
let configured = false;

const models = new Map<string, Monaco.editor.ITextModel>();

export const MAX_HOT_CLEAN_MODELS = 8;

const LANGUAGE_BY_EXTENSION: Record<string, string> = { // eslint-disable-line quality/no-known-value-widening -- extensions come from arbitrary workspace paths.
  html: "html",
  htm: "html",
  svg: "html",
  xml: "xml",
  xsl: "xml",
  xslt: "xml",
  xsd: "xml",
  xhtml: "xml",
  css: "css",
  scss: "scss",
  js: "javascript",
  mjs: "javascript",
  cjs: "javascript",
  jsx: "javascript",
  ts: "typescript",
  mts: "typescript",
  cts: "typescript",
  tsx: "typescript",
  json: "json",
  jsonc: "json",
  md: "markdown",
  mdx: "markdown",
  php: "php",
};

export function languageIdForPath(path: string): string {
  const extension = path.slice(path.lastIndexOf(".") + 1).toLowerCase();
  return LANGUAGE_BY_EXTENSION[extension] ?? "plaintext";
}

function joinWorkspacePath(workspaceRoot: string, path: string): string {
  if (!workspaceRoot) return path;
  const root = workspaceRoot.replace(/[\\/]+$/, "");
  return `${root}/${path.replace(/^[\\/]+/, "")}`;
}

export function modelUri(monaco: typeof Monaco, workspaceRoot: string, path: string): Monaco.Uri {
  if (workspaceRoot) return monaco.Uri.file(joinWorkspacePath(workspaceRoot, path));
  return monaco.Uri.parse(`inmemory://arc/${path.split("/").map(encodeURIComponent).join("/")}`);
}

export function getModel(path: string): Monaco.editor.ITextModel | undefined {
  return models.get(path);
}

export function pathForModel(model: Monaco.editor.ITextModel): string | undefined {
  for (const [path, entry] of models) if (entry === model) return path;
  return undefined;
}

export function getOrCreateModel(
  monaco: typeof Monaco,
  workspaceRoot: string,
  path: string,
  content: string,
  tabSize: number,
  languageId?: string,
): Monaco.editor.ITextModel {
  const existing = models.get(path);
  if (existing) {
    models.delete(path);
    models.set(path, existing);
    return existing;
  }
  const model = monaco.editor.createModel(content, languageId ?? languageIdForPath(path), modelUri(monaco, workspaceRoot, path));
  model.updateOptions({ tabSize, insertSpaces: true });
  models.set(path, model);
  return model;
}

export function cleanModelsToEvict(
  pathsInLruOrder: Iterable<string>,
  pinned: ReadonlySet<string>,
  maxClean = MAX_HOT_CLEAN_MODELS,
): string[] {
  const clean = [...pathsInLruOrder].filter((path) => !pinned.has(path));
  const overflow = clean.length - Math.max(0, maxClean);
  return overflow > 0 ? clean.slice(0, overflow) : [];
}

export function trimModels(
  pinned: ReadonlySet<string>,
  maxClean = MAX_HOT_CLEAN_MODELS,
): void {
  for (const path of cleanModelsToEvict(models.keys(), pinned, maxClean)) {
    disposeModel(path);
  }
}

export function disposeModel(path: string): void {
  const model = models.get(path);
  if (!model) return;
  models.delete(path);
  model.dispose();
}

export async function getMonaco(): Promise<typeof Monaco> {
  if (!monacoPromise) {
    monacoPromise = (async () => {
      const [monaco, editorWorker, jsonWorker, cssWorker, htmlWorker, tsWorker] = await Promise.all([
        import("monaco-editor"),
        import("monaco-editor/editor/editor.worker?worker"),
        import("monaco-editor/language/json/json.worker?worker"),
        import("monaco-editor/language/css/css.worker?worker"),
        import("monaco-editor/language/html/html.worker?worker"),
        import("monaco-editor/language/typescript/ts.worker?worker"),
      ]);
      self.MonacoEnvironment = {
        getWorker(_workerId, label) {
          if (label === "json") return new jsonWorker.default();
          if (label === "css" || label === "scss" || label === "less") return new cssWorker.default();
          if (label === "html" || label === "handlebars" || label === "razor") return new htmlWorker.default();
          if (label === "typescript" || label === "javascript") return new tsWorker.default();
          return new editorWorker.default();
        },
      };
      if (!configured) {
        configured = true;
        const compilerOptions = {
          jsx: monaco.typescript.JsxEmit.ReactJSX,
          target: monaco.typescript.ScriptTarget.ESNext,
          moduleResolution: monaco.typescript.ModuleResolutionKind.NodeJs,
          allowNonTsExtensions: true,
          allowJs: true,
        };
        monaco.typescript.typescriptDefaults.setCompilerOptions(compilerOptions);
        monaco.typescript.typescriptDefaults.setDiagnosticsOptions({
          noSemanticValidation: false,
          noSyntaxValidation: false,
          onlyVisible: true,
        });
        monaco.typescript.javascriptDefaults.setCompilerOptions(compilerOptions);
        monaco.typescript.javascriptDefaults.setDiagnosticsOptions({
          noSemanticValidation: true,
          noSyntaxValidation: false,
          onlyVisible: true,
        });
        monaco.json.jsonDefaults.setDiagnosticsOptions({ validate: true, allowComments: true });
      }
      return monaco;
    })();
  }
  return monacoPromise;
}
