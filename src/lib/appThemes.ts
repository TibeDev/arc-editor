import { isTauri } from "@tauri-apps/api/core";
import { appDataDir, join } from "@tauri-apps/api/path";
import {
  exists,
  mkdir,
  readDir,
  readTextFile,
  remove,
  writeTextFile,
} from "@tauri-apps/plugin-fs";
import {
  APP_THEME_ID_PATTERN,
  setAppThemeRegistry,
  type AppThemeDefinition,
} from "./settings";

export { APP_THEME_ID_PATTERN, setAppThemeRegistry };

export const COLOR_TOKEN_PATTERN =
  /^--(?:app-[\w-]+|bg|panel|line|text|muted|subtle|selected|hover|secondary-text|accent[\w-]*|warning|error|string|ai-[\w-]+|editor-[\w-]+|glass-[\w-]+)$/;

const STORAGE_PREFIX = "arc.app-theme.";
const MAX_CSS_LENGTH = 60 * 1024;
const SAFE_COLOR_VALUE = /var\(--app-|transparent|currentcolor|inherit|none/i;
const LITERAL_HEX = /#[\da-f]{3,8}\b/i;
const LITERAL_COLOR_FUNCTION = /\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\(/i;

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
  return {
    id,
    name,
    description,
    tags,
    interfaceFont,
    editorFont,
    terminalFont,
    defaultColorTheme,
    source: "custom",
    ...(cssText.trim() ? { css: cssText } : {}),
  };
}

function stripComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, "");
}

function stripStrings(value: string): string {
  return value.replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g, '""');
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function isColorProperty(property: string): boolean {
  return (
    property === "color" ||
    property.startsWith("background") ||
    /^border(?:-.*)?-color$/.test(property) ||
    property === "outline-color" ||
    property === "box-shadow" ||
    property === "text-shadow" ||
    property === "fill" ||
    property === "stroke" ||
    property === "caret-color" ||
    property === "accent-color" ||
    property === "scrollbar-color" ||
    property === "text-decoration-color" ||
    property === "column-rule-color"
  );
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
  if (isColorProperty(property) && !SAFE_COLOR_VALUE.test(value)) {
    return `sets ${property} without a --app-* color`;
  }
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
  if (/@import/i.test(cleaned)) return { ok: false, reason: "CSS may not use @import" };
  if (/url\(/i.test(cleaned)) return { ok: false, reason: "CSS may not load external resources" };
  if (/javascript:/i.test(cleaned)) return { ok: false, reason: "CSS may not contain javascript:" };
  for (const match of cleaned.matchAll(/@([\w-]+)/g)) {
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
        if (!theme) continue;
        const validation = validateAppThemeCss(theme.css ?? "", theme.id);
        if (!validation.ok) {
          console.warn(`Skipping app theme ${key}: ${validation.reason}`);
          continue;
        }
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
      const validation = validateAppThemeCss(theme.css ?? "", theme.id);
      if (!validation.ok) {
        console.warn(`Skipping app theme ${manifestPath}: ${validation.reason}`);
        continue;
      }
      loaded.push(theme);
    } catch {
      console.warn(`Skipping app theme ${manifestPath}: could not read manifest`);
    }
  }
  return loaded;
}

function manifestOf(theme: AppThemeDefinition) {
  return {
    id: theme.id,
    name: theme.name,
    description: theme.description,
    tags: theme.tags,
    interfaceFont: theme.interfaceFont,
    editorFont: theme.editorFont,
    terminalFont: theme.terminalFont,
  };
}

export async function persistAppTheme(theme: AppThemeDefinition): Promise<void> {
  const manifest = manifestOf(theme);
  if (!isTauri()) {
    localStorage.setItem(
      `${STORAGE_PREFIX}${theme.id}`,
      JSON.stringify({ manifest, css: theme.css ?? "" }),
    );
    return;
  }
  const folder = await join(await appDataDir(), "app-themes", theme.id);
  await mkdir(folder, { recursive: true });
  await writeTextFile(await join(folder, "app-theme.json"), JSON.stringify(manifest, null, 2));
  if (theme.css?.trim()) {
    await writeTextFile(await join(folder, "app-theme.css"), theme.css);
  }
}

export async function deleteAppTheme(id: string): Promise<void> {
  if (!APP_THEME_ID_PATTERN.test(id)) throw new Error(`Invalid app theme ID: ${id}`);
  if (!isTauri()) {
    localStorage.removeItem(`${STORAGE_PREFIX}${id}`);
    return;
  }
  await remove(await join(await appDataDir(), "app-themes", id), { recursive: true });
}
