import { isTauri } from "@tauri-apps/api/core";
import { appDataDir, join } from "@tauri-apps/api/path";
import { exists, mkdir, readDir, readTextFile, remove, writeTextFile } from "@tauri-apps/plugin-fs";
import { APP_THEME_ID_PATTERN, APP_THEMES, setAppThemeRegistry } from './settings';
import type { AppThemeDefinition } from './settings';

export { APP_THEME_ID_PATTERN, setAppThemeRegistry };

const COLOR_TOKEN_PATTERN =
  /^--(?:app-[\w-]+|bg|panel|line|text|muted|subtle|selected|hover|secondary-text|accent[\w-]*|warning|error|string|ai-[\w-]+|editor-[\w-]+|glass-[\w-]+)$/;

const COLOR_PROPERTY_PATTERN =
  /^(?:--[\w-]+|color|background|border|outline|fill|stroke|box-shadow|text-shadow|text-decoration|text-emphasis|column-rule|scrollbar-color|caret-color|accent-color)(?:-|$)/;

const STORAGE_PREFIX = "arc.app-theme.";
const MAX_CSS_LENGTH = 60 * 1024;
const LITERAL_HEX = /#[\da-f]{3,8}\b/i;
const LITERAL_COLOR_FUNCTION =
  /\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color|light-dark|device-cmyk|color-contrast)\(/i;
const BRANDED_COLOR = /(?<![\w-])[a-z][a-z0-9-]*(?![\w-])/gi;
const NAMED_COLORS = new Set(
  `aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue
  blueviolet brown burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk
  crimson cyan darkblue darkcyan darkgoldenrod darkgray darkgreen darkgrey darkkhaki
  darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen
  darkslateblue darkslategray darkslategrey darkturquoise darkviolet deeppink deepskyblue
  dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite
  gold goldenrod gray green greenyellow grey honeydew hotpink indianred indigo ivory khaki
  lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan
  lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen
  lightskyblue lightslategray lightslategrey lightsteelblue lightyellow lime limegreen linen
  magenta maroon mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen
  mediumslateblue mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream
  mistyrose moccasin navajowhite navy oldlace olive olivedrab orange orangered orchid
  palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru pink plum
  powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown
  seagreen seashell sienna silver skyblue slateblue slategray slategrey snow springgreen
  steelblue tan teal thistle tomato turquoise violet wheat white whitesmoke yellow
  yellowgreen`
    .split(/\s+/)
    .filter(Boolean),
);
const SYSTEM_COLORS = new Set(
  `accentcolor accentcolortext activetext buttonborder buttonface buttontext canvas
  canvastext field fieldtext graytext highlight highlighttext linktext mark marktext
  selecteditem selecteditemtext visitedtext activeborder activecaption appworkspace
  background buttonhighlight buttonshadow captiontext inactiveborder inactivecaption
  inactivecaptiontext infobackground infotext menu menutext scrollbar threeddarkshadow
  threedface threedhighlight threedlightshadow threedshadow window windowframe windowtext`
    .split(/\s+/)
    .filter(Boolean),
);
const ALLOWED_COLOR_KEYWORDS = new Set(["transparent", "currentcolor", "inherit", "none"]);

function normalizeFont(value: unknown): string | null {
  if (value === undefined || value === null) return "";
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (trimmed.length > 200 || /[;{}]/.test(trimmed)) return null;
  return trimmed;
}

export function normalizeAppThemeDefinition(
  manifest: unknown,
  css: string,
): AppThemeDefinition | null {
  if (!manifest || typeof manifest !== "object") return null;
  const value = manifest as Record<string, unknown>;
  if (typeof value.id !== "string" || !APP_THEME_ID_PATTERN.test(value.id)) return null;
  const id = value.id;
  if (typeof value.name !== "string") return null;
  const name = value.name.trim();
  if (!name || name.length > 80) return null;
  if (typeof value.description !== "string") return null;
  const description = value.description.trim();
  if (description.length > 200) return null;
  const rawTags = value.tags;
  if (rawTags !== undefined && !Array.isArray(rawTags)) return null;
  const tags: string[] = [];
  for (const tag of rawTags ?? []) {
    if (typeof tag !== "string") return null;
    const trimmed = tag.trim();
    if (!trimmed || trimmed.length > 32) return null;
    tags.push(trimmed);
  }
  if (tags.length > 3) return null;
  const interfaceFont = normalizeFont(value.interfaceFont);
  const editorFont = normalizeFont(value.editorFont);
  const terminalFont = normalizeFont(value.terminalFont);
  if (interfaceFont === null || editorFont === null || terminalFont === null) return null;
  const defaultColorTheme =
    typeof value.defaultColorTheme === "string" ? value.defaultColorTheme.trim() : "";
  const cssText = typeof css === "string" ? css : "";
  const definition: AppThemeDefinition = {
    id,
    name,
    description,
    tags,
    interfaceFont,
    editorFont,
    terminalFont,
    defaultColorTheme,
    source: "custom",
  };
  if (cssText.trim()) definition.css = cssText;
  return definition;
}

function stripComments(css: string): string {
  let result = "";
  let index = 0;
  let quote: string | null = null;
  while (index < css.length) {
    const char = css[index];
    if (quote) {
      result += char;
      if (char === "\\") {
        result += css[index + 1] ?? "";
        index += 2;
      } else {
        if (char === quote) quote = null;
        index += 1;
      }
      continue;
    }
    if (char === '"' || char === "'") {
      quote = char;
      result += char;
      index += 1;
      continue;
    }
    if (char === "/" && css[index + 1] === "*") {
      const end = css.indexOf("*/", index + 2);
      index = end < 0 ? css.length : end + 2;
      continue;
    }
    result += char;
    index += 1;
  }
  return result;
}

function stripStrings(value: string): string {
  return value.replaceAll(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g, '""');
}

function hasUnquotedBackslash(value: string): boolean {
  let quote: string | null = null;
  for (let index = 0; index < value.length; index += 1) {
    const char = value[index];
    if (quote) {
      if (char === "\\") index += 1;
      else if (char === quote) quote = null;
      continue;
    }
    if (char === '"' || char === "'") {
      quote = char;
      continue;
    }
    if (char === "\\") return true;
  }
  return false;
}

function namedColor(value: string): string | null {
  for (const match of value.matchAll(BRANDED_COLOR)) {
    const word = match[0].toLowerCase();
    if (ALLOWED_COLOR_KEYWORDS.has(word)) continue;
    if (NAMED_COLORS.has(word) || SYSTEM_COLORS.has(word)) return match[0];
  }
  return null;
}

function escapeRegExp(value: string): string {
  return value.replaceAll(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function declarationError(declaration: string): string | null {
  const colon = declaration.indexOf(":");
  if (colon < 0) return null;
  const property = declaration.slice(0, colon).trim().toLowerCase();
  const value = declaration.slice(colon + 1).trim();
  if (!property) return null;
  if (property.startsWith("--") && COLOR_TOKEN_PATTERN.test(property)) {
    return `assigns the canonical color token ${property}`;
  }
  const scanned = stripStrings(value);
  if (LITERAL_HEX.test(scanned) || LITERAL_COLOR_FUNCTION.test(scanned)) {
    return `uses the literal color "${value}"`;
  }
  const keyword = COLOR_PROPERTY_PATTERN.test(property) ? namedColor(scanned) : null;
  if (keyword) return `uses the literal color "${keyword}" in "${value}"`;
  return null;
}

function splitTopLevel(value: string, separator: string): string[] {
  const parts: string[] = [];
  let current = "";
  let depth = 0;
  let quote: string | null = null;
  for (const char of value) {
    if (quote) {
      current += char;
      if (char === quote) quote = null;
      continue;
    }
    if (char === '"' || char === "'") {
      quote = char;
      current += char;
      continue;
    }
    if (char === "(" || char === "[") depth += 1;
    if (char === ")" || char === "]") depth = Math.max(0, depth - 1);
    if (char === separator && depth === 0) {
      parts.push(current);
      current = "";
      continue;
    }
    current += char;
  }
  parts.push(current);
  return parts.filter((part) => part.trim());
}

function splitDeclarations(value: string): string[] {
  return splitTopLevel(value, ";");
}

function selectorError(selector: string, id: string): string | null {
  const prefix = new RegExp(`^\\.app-theme-${escapeRegExp(id)}(?=$|[\\s.:>+~\\[,])`);
  if (!prefix.test(selector)) return `selector "${selector}" is not scoped to .app-theme-${id}`;
  return null;
}

function validateRulePrelude(prelude: string, id: string): string | null {
  if (!prelude) return "has an empty selector";
  if (prelude.startsWith("@")) return null;
  for (const selector of splitTopLevel(prelude, ",")) {
    const error = selectorError(selector.trim(), id);
    if (error) return error;
  }
  return null;
}

function validateDeclarations(value: string): string | null {
  for (const declaration of splitDeclarations(value)) {
    const error = declarationError(declaration);
    if (error) return error;
  }
  return null;
}

function validateBlock(css: string, id: string): string | null {
  let index = 0;
  let declarationStart = 0;
  while (index < css.length) {
    const char = css[index];
    if (char === '"' || char === "'") {
      index += 1;
      while (index < css.length && css[index] !== char) {
        if (css[index] === "\\") index += 1;
        index += 1;
      }
      index += 1;
      continue;
    }
    if (char === "{") {
      const prelude = css.slice(declarationStart, index);
      const lastSemicolon = prelude.lastIndexOf(";");
      const declarations = lastSemicolon >= 0 ? prelude.slice(0, lastSemicolon + 1) : "";
      const rulePrelude = (lastSemicolon >= 0 ? prelude.slice(lastSemicolon + 1) : prelude).trim();
      const declarationIssue = validateDeclarations(declarations);
      if (declarationIssue) return declarationIssue;
      const preludeIssue = validateRulePrelude(rulePrelude, id);
      if (preludeIssue) return preludeIssue;
      index += 1;
      const blockEnd = findBlockEnd(css, index);
      if (blockEnd < 0) return "has an unclosed block";
      const bodyIssue = validateBlock(css.slice(index, blockEnd), id);
      if (bodyIssue) return bodyIssue;
      index = blockEnd + 1;
      declarationStart = index;
      continue;
    }
    if (char === "}") return "has an unexpected closing brace";
    index += 1;
  }
  return validateDeclarations(css.slice(declarationStart));
}

function findBlockEnd(css: string, start: number): number {
  let depth = 1;
  let quote: string | null = null;
  for (let index = start; index < css.length; index += 1) {
    const char = css[index];
    if (quote) {
      if (char === "\\") index += 1;
      else if (char === quote) quote = null;
      continue;
    }
    if (char === '"' || char === "'") {
      quote = char;
      continue;
    }
    if (char === "{") depth += 1;
    if (char === "}") {
      depth -= 1;
      if (depth === 0) return index;
    }
  }
  return -1;
}

export function validateAppThemeCss(
  css: string,
  id: string,
): { ok: true } | { ok: false; reason: string } {
  if (css.length > MAX_CSS_LENGTH) return { ok: false, reason: "CSS is larger than 60 KB" };
  const cleaned = stripComments(css);
  if (hasUnquotedBackslash(cleaned)) {
    return { ok: false, reason: "CSS may not use escapes outside strings" };
  }
  const scanned = stripStrings(cleaned);
  if (/@import/i.test(scanned)) return { ok: false, reason: "CSS may not use @import" };
  if (/\b(?:url|image-set|-webkit-image-set|expression)\s*\(/i.test(scanned)) {
    return { ok: false, reason: "CSS may not load external resources" };
  }
  if (/javascript:/i.test(scanned)) return { ok: false, reason: "CSS may not contain javascript:" };
  for (const match of scanned.matchAll(/@([\w-]+)/g)) {
    const name = match[1].toLowerCase();
    if (name !== "media" && name !== "supports") {
      return { ok: false, reason: `CSS may not use @${name}` };
    }
  }
  const issue = validateBlock(cleaned, id);
  if (issue) return { ok: false, reason: `CSS ${issue}` };
  return { ok: true };
}

export async function loadAppThemes(): Promise<AppThemeDefinition[]> {
  const loaded: AppThemeDefinition[] = [];
  const seen = new Set<string>();
  if (!isTauri()) {
    for (const key of Object.keys(localStorage)) {
      if (!key.startsWith(STORAGE_PREFIX)) continue;
      try {
        const stored = JSON.parse(localStorage.getItem(key) ?? "null") as
          | { manifest?: unknown; css?: unknown }
          | null;
        const theme = normalizeAppThemeDefinition(
          stored?.manifest,
          typeof stored?.css === "string" ? stored.css : "",
        );
        if (!theme || key !== `${STORAGE_PREFIX}${theme.id}` || seen.has(theme.id)) continue;
        const validation = validateAppThemeCss(theme.css ?? "", theme.id);
        if (!validation.ok) {
          console.warn(`Skipping app theme ${key}: ${validation.reason}`);
          continue;
        }
        seen.add(theme.id);
        loaded.push(theme);
      } catch {
        // Ignore corrupt browser storage entries.
      }
    }
    return loaded;
  }
  const themesPath = await join(await appDataDir(), "app-themes");
  const entries = await readDir(themesPath).catch(() => []);
  for (const entry of entries) {
    if (!entry.isDirectory) continue;
    const folder = await join(themesPath, entry.name);
    const manifestPath = await join(folder, "app-theme.json");
    try {
      const manifest: unknown = JSON.parse(await readTextFile(manifestPath));
      const cssPath = await join(folder, "app-theme.css");
      const css = (await exists(cssPath)) ? await readTextFile(cssPath) : "";
      const theme = normalizeAppThemeDefinition(manifest, css);
      if (!theme) {
        console.warn(`Skipping app theme ${manifestPath}: invalid manifest`);
        continue;
      }
      if (theme.id !== entry.name) {
        console.warn(`Skipping app theme ${manifestPath}: folder name must match the manifest id`);
        continue;
      }
      if (seen.has(theme.id)) {
        console.warn(`Skipping app theme ${manifestPath}: duplicate id`);
        continue;
      }
      const validation = validateAppThemeCss(theme.css ?? "", theme.id);
      if (!validation.ok) {
        console.warn(`Skipping app theme ${manifestPath}: ${validation.reason}`);
        continue;
      }
      seen.add(theme.id);
      loaded.push(theme);
    } catch {
      console.warn(`Skipping app theme ${manifestPath}: could not read manifest`);
    }
  }
  return loaded;
}

/** Validates and stores a custom app theme. Throws a readable error when the manifest or CSS breaks a rule. */
export async function saveAppTheme(manifest: unknown, css: string): Promise<AppThemeDefinition> {
  const theme = normalizeAppThemeDefinition(manifest, css);
  if (!theme) {
    throw new Error(
      "Invalid app theme manifest: id must match ^[a-z0-9]+(?:-[a-z0-9]+)*$, name is 1-80 characters, description at most 200, at most three tags of up to 32 characters, and fonts contain no ; { or }.",
    );
  }
  if (APP_THEMES.some((builtin) => builtin.id === theme.id)) {
    throw new Error(`The app theme ID ${theme.id} is reserved by a built-in app theme.`);
  }
  const validation = validateAppThemeCss(theme.css ?? "", theme.id);
  if (!validation.ok) throw new Error(`Invalid app theme CSS: ${validation.reason}.`);
  const stored = {
    id: theme.id,
    name: theme.name,
    description: theme.description,
    tags: theme.tags,
    interfaceFont: theme.interfaceFont,
    editorFont: theme.editorFont,
    terminalFont: theme.terminalFont,
    defaultColorTheme: theme.defaultColorTheme,
  };
  if (!isTauri()) {
    localStorage.setItem(`${STORAGE_PREFIX}${theme.id}`, JSON.stringify({ manifest: stored, css: theme.css ?? "" }));
    return theme;
  }
  const folder = await join(await appDataDir(), "app-themes", theme.id);
  await mkdir(folder, { recursive: true });
  await writeTextFile(await join(folder, "app-theme.json"), JSON.stringify(stored, null, 2));
  const cssPath = await join(folder, "app-theme.css");
  if (theme.css) await writeTextFile(cssPath, theme.css);
  else if (await exists(cssPath)) await remove(cssPath);
  return theme;
}

export async function deleteAppTheme(id: string): Promise<void> {
  if (!APP_THEME_ID_PATTERN.test(id)) throw new Error(`Invalid app theme ID: ${id}`);
  if (!isTauri()) {
    localStorage.removeItem(`${STORAGE_PREFIX}${id}`);
    return;
  }
  await remove(await join(await appDataDir(), "app-themes", id), { recursive: true });
}
