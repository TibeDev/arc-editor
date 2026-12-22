export type PluginModuleSpecifier = {
  value: string;
  start: number;
  end: number;
};

const MODULE_EXTENSIONS = new Set(["js", "mjs", "css"]);

function isIdentifierStart(character: string): boolean {
  return /[A-Za-z_$]/.test(character);
}

function isIdentifierPart(character: string): boolean {
  return /[A-Za-z0-9_$]/.test(character);
}

function skipLineComment(source: string, index: number): number {
  const newline = source.indexOf("\n", index + 2);
  return newline < 0 ? source.length : newline + 1;
}

function skipBlockComment(source: string, index: number): number {
  const end = source.indexOf("*/", index + 2);
  return end < 0 ? source.length : end + 2;
}

function skipQuoted(source: string, index: number, quote: string): number {
  let cursor = index + 1;
  while (cursor < source.length) {
    if (source[cursor] === "\\") {
      cursor += 2;
      continue;
    }
    if (source[cursor] === quote) return cursor + 1;
    cursor += 1;
  }
  return source.length;
}

function skipTemplate(source: string, index: number): number {
  let cursor = index + 1;
  while (cursor < source.length) {
    if (source[cursor] === "\\") {
      cursor += 2;
      continue;
    }
    if (source[cursor] === "`") return cursor + 1;
    cursor += 1;
  }
  return source.length;
}

function skipTrivia(source: string, index: number): number {
  let cursor = index;
  while (cursor < source.length) {
    const character = source[cursor];
    if (/\s/.test(character)) {
      cursor += 1;
      continue;
    }
    if (character === "/" && source[cursor + 1] === "/") {
      cursor = skipLineComment(source, cursor);
      continue;
    }
    if (character === "/" && source[cursor + 1] === "*") {
      cursor = skipBlockComment(source, cursor);
      continue;
    }
    break;
  }
  return cursor;
}

function readQuotedSpecifier(source: string, quoteIndex: number): PluginModuleSpecifier | null {
  const quote = source[quoteIndex];
  if (quote !== "'" && quote !== '"') return null;
  const endQuote = skipQuoted(source, quoteIndex, quote);
  if (source[endQuote - 1] !== quote) return null;
  const raw = source.slice(quoteIndex + 1, endQuote - 1);
  if (raw.includes("\\")) return null;
  return { value: raw, start: quoteIndex + 1, end: endQuote - 1 };
}

function readIdentifier(source: string, index: number) {
  let cursor = index;
  while (cursor < source.length && isIdentifierPart(source[cursor])) cursor += 1;
  return { value: source.slice(index, cursor), end: cursor };
}

function findFromSpecifier(source: string, index: number): PluginModuleSpecifier | null {
  let cursor = index;
  while (cursor < source.length) {
    cursor = skipTrivia(source, cursor);
    const character = source[cursor];
    if (!character || character === ";") return null;
    if (character === "'" || character === '"') {
      cursor = skipQuoted(source, cursor, character);
      continue;
    }
    if (character === "`") {
      cursor = skipTemplate(source, cursor);
      continue;
    }
    if (isIdentifierStart(character)) {
      const identifier = readIdentifier(source, cursor);
      if (identifier.value === "from") {
        const quoteIndex = skipTrivia(source, identifier.end);
        return readQuotedSpecifier(source, quoteIndex);
      }
      cursor = identifier.end;
      continue;
    }
    cursor += 1;
  }
  return null;
}

/** Finds static/dynamic import and re-export specifiers while skipping comments and strings. */
export function findPluginModuleSpecifiers(source: string): PluginModuleSpecifier[] {
  const specifiers: PluginModuleSpecifier[] = [];
  let index = 0;
  while (index < source.length) {
    const character = source[index];
    if (character === "/" && source[index + 1] === "/") {
      index = skipLineComment(source, index);
      continue;
    }
    if (character === "/" && source[index + 1] === "*") {
      index = skipBlockComment(source, index);
      continue;
    }
    if (character === "'" || character === '"') {
      index = skipQuoted(source, index, character);
      continue;
    }
    if (character === "`") {
      index = skipTemplate(source, index);
      continue;
    }
    if (!isIdentifierStart(character)) {
      index += 1;
      continue;
    }
    const identifier = readIdentifier(source, index);
    index = identifier.end;
    if (identifier.value !== "import" && identifier.value !== "export") continue;

    let cursor = skipTrivia(source, identifier.end);
    if (identifier.value === "import") {
      if (source[cursor] === ".") continue;
      if (source[cursor] === "(") {
        cursor = skipTrivia(source, cursor + 1);
        const specifier = readQuotedSpecifier(source, cursor);
        if (specifier) specifiers.push(specifier);
        continue;
      }
      if (source[cursor] === "'" || source[cursor] === '"') {
        const specifier = readQuotedSpecifier(source, cursor);
        if (specifier) specifiers.push(specifier);
        continue;
      }
      const specifier = findFromSpecifier(source, cursor);
      if (specifier) specifiers.push(specifier);
      continue;
    }

    if (source[cursor] === "*" || source[cursor] === "{") {
      const specifier = findFromSpecifier(source, cursor);
      if (specifier) specifiers.push(specifier);
      continue;
    }
    const maybeType = isIdentifierStart(source[cursor]) ? readIdentifier(source, cursor) : null;
    if (maybeType?.value === "type") {
      cursor = skipTrivia(source, maybeType.end);
      if (source[cursor] === "*" || source[cursor] === "{") {
        const specifier = findFromSpecifier(source, cursor);
        if (specifier) specifiers.push(specifier);
      }
    }
  }
  return specifiers;
}

export function resolvePluginImport(fromPath: string, specifier: string): string | null {
  if (!specifier.startsWith("./") && !specifier.startsWith("../")) return null;
  if (specifier.includes("?") || specifier.includes("#")) {
    throw new Error(`Plugin import "${specifier}" from ${fromPath} cannot use a query or hash.`);
  }
  const base = fromPath.split("/").slice(0, -1);
  const parts = [...base];
  for (const segment of specifier.split("/")) {
    if (!segment || segment === ".") continue;
    if (segment === "..") {
      if (!parts.length) throw new Error(`Plugin import "${specifier}" from ${fromPath} leaves the plugin folder.`);
      parts.pop();
      continue;
    }
    if (segment.includes("\\")) throw new Error(`Plugin import "${specifier}" from ${fromPath} must use "/" paths.`);
    parts.push(segment);
  }
  const resolved = parts.join("/");
  if (!resolved) throw new Error(`Plugin import "${specifier}" from ${fromPath} is invalid.`);
  const extension = resolved.split(".").pop()?.toLowerCase() ?? "";
  if (!MODULE_EXTENSIONS.has(extension)) {
    throw new Error(`Plugin import "${specifier}" from ${fromPath} must point to a .js, .mjs, or .css file.`);
  }
  return resolved;
}

function cssModuleSource(css: string, styleToken: string): string {
  return `const css = ${JSON.stringify(css)};
const dispose = globalThis.__arcPluginStyle?.(${JSON.stringify(styleToken)}, css);
export default css;
export { dispose };
`;
}

function applySpecifierEdits(source: string, edits: { start: number; end: number; value: string }[]): string {
  let result = source;
  for (const edit of [...edits].sort((left, right) => right.start - left.start)) {
    result = `${result.slice(0, edit.start)}${edit.value}${result.slice(edit.end)}`;
  }
  return result;
}

export type LoadPluginModuleGraphOptions = {
  entryPath?: string;
  entrySource: string;
  readText: (path: string) => Promise<string | null>;
  createUrl: (source: string) => string;
  revokeUrl: (url: string) => void;
  styleToken: string;
};

export type PluginModuleGraph = {
  entryUrl: string;
  moduleUrls: string[];
};

export async function loadPluginModuleGraph({
  entryPath = "main.js",
  entrySource,
  readText,
  createUrl,
  revokeUrl,
  styleToken,
}: LoadPluginModuleGraphOptions): Promise<PluginModuleGraph> {
  const cache = new Map<string, string>();
  const stack = new Set<string>();
  const urls: string[] = [];

  const buildModule = async (modulePath: string, providedSource?: string): Promise<string> => {
    const cached = cache.get(modulePath);
    if (cached) return cached;
    if (stack.has(modulePath)) {
      throw new Error(`Circular plugin import: ${[...stack, modulePath].join(" -> ")}`);
    }
    stack.add(modulePath);
    const originalSource = providedSource ?? (await readText(modulePath));
    if (originalSource === null) {
      throw new Error(`Plugin module not found: ${modulePath}`);
    }
    const source = modulePath.endsWith(".css") ? cssModuleSource(originalSource, styleToken) : originalSource;
    const edits: { start: number; end: number; value: string }[] = [];
    for (const specifier of findPluginModuleSpecifiers(source)) {
      const targetPath = resolvePluginImport(modulePath, specifier.value);
      if (!targetPath) continue;
      const targetUrl = await buildModule(targetPath);
      edits.push({ start: specifier.start, end: specifier.end, value: targetUrl });
    }
    const url = createUrl(applySpecifierEdits(source, edits));
    cache.set(modulePath, url);
    urls.push(url);
    stack.delete(modulePath);
    return url;
  };

  try {
    const entryUrl = await buildModule(entryPath, entrySource);
    return { entryUrl, moduleUrls: urls };
  } catch (error) {
    urls.forEach((url) => revokeUrl(url));
    throw error;
  }
}
