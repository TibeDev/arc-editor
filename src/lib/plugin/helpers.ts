import { readDir, readTextFile } from "@tauri-apps/plugin-fs";
import { extensionOf, isWindowsHost, matchGlob } from "../paths";
import type { PluginLanguageSelector } from "../pluginRuntime";

export function sanitizeSvg(svg: string): string {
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

export function toDisposer(resource: unknown): (() => void) | null {
  if (typeof resource === "function") return resource as () => void;
  if (!resource || typeof resource !== "object") return null;
  const candidate = resource as { dispose?: () => void; unsubscribe?: () => void; close?: () => void; stop?: () => void };
  const method = candidate.dispose ?? candidate.unsubscribe ?? candidate.close ?? candidate.stop;
  return method ? () => method.call(resource) : null;
}

export function readJsonStorage<T>(key: string, fallback?: T): T {
  try {
    const value = localStorage.getItem(key);
    return value === null ? fallback as T : JSON.parse(value) as T;
  } catch {
    return fallback as T;
  }
}



export function slugify(value: string): string {
  return value.toLowerCase().replaceAll(/[^a-z0-9]+/g, "-").replaceAll(/^-|-$/g, "") || "output";
}

export function pluginAssetPath(root: string, relativePath: string): string {
  const normalized = relativePath.replaceAll('\\', "/");
  const parts = normalized.split("/").filter(Boolean);
  if (normalized.startsWith("/") || /^[a-z]:/i.test(normalized) || parts.some((part) => part === "." || part === "..")) {
    throw new Error("Plugin asset paths must stay inside the plugin folder.");
  }
  const separator = root.includes("\\") ? "\\" : "/";
  return `${root.replace(/[\\/]$/, "")}${separator}${parts.join(separator)}`;
}

export function mimeForPath(path: string): string {
  const extension = extensionOf(path);
  if (["html", "htm"].includes(extension)) return "text/html";
  if (extension === "css") return "text/css";
  if (["js", "mjs"].includes(extension)) return "text/javascript";
  if (extension === "json") return "application/json";
  if (extension === "svg") return "image/svg+xml";
  if (["png", "jpg", "jpeg", "gif", "webp"].includes(extension)) return `image/${extension === "jpg" ? "jpeg" : extension}`;
  return "application/octet-stream";
}

export function parseSnippet(snippet: string) {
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

export function joinNativePath(...parts: string[]): string {
  return parts.filter(Boolean).join(hostSeparator).replaceAll(/[\\/]+/g, hostSeparator);
}

export function resolveNativePath(...parts: string[]): string {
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

export function relativeNativePath(from: string, to: string): string {
  const normalizedFrom = from.replaceAll('\\', "/").replace(/\/$/, "").split("/").filter(Boolean);
  const normalizedTo = to.replaceAll('\\', "/").replace(/\/$/, "").split("/").filter(Boolean);
  let index = 0;
  while (index < normalizedFrom.length && index < normalizedTo.length && normalizedFrom[index] === normalizedTo[index]) index += 1;
  const up = Array.from({ length: normalizedFrom.length - index }, () => "..");
  const down = normalizedTo.slice(index);
  return [...up, ...down].join("/") || ".";
}

export async function listWorkspaceFiles(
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

export async function searchWorkspaceText(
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


export function selectorMatches(selector: PluginLanguageSelector, language: string, scheme: string, path: string): boolean {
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


export function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error("Operation timed out.")), timeoutMs);
    promise.then((value) => { window.clearTimeout(timer); resolve(value); }, (error: unknown) => { window.clearTimeout(timer); reject(error); });
  });
}


export function shellQuote(value: string): string {
  return `'${value.replaceAll('\'', "'\\''")}'`;
}
