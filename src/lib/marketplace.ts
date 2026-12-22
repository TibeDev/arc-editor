const REGISTRY_REPO = "https://raw.githubusercontent.com/TibeDev/arc-marketplace/main";

const PLUGIN_REGISTRY_URL = `${REGISTRY_REPO}/registry.json`;
const PLUGIN_RAW_BASE = REGISTRY_REPO;
const CACHE_KEY = "arc.marketplace.index.v2";

const ID_PATTERN = /^[a-z0-9][a-z0-9._-]{1,63}$/;
const SHA256_PATTERN = /^[a-f0-9]{64}$/i;
const COMMIT_PATTERN = /^[a-f0-9]{40}$/i;
const REPOSITORY_PATTERN = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})\/[A-Za-z0-9._-]{1,100}$/;
const ICON_PATTERN = /\.(svg|png|webp)$/i;
const MAX_FILES = 100;
const MAX_FILE_BYTES = 2 * 1024 * 1024;
const MAX_TOTAL_BYTES = 5 * 1024 * 1024;
const MAX_README_BYTES = 512 * 1024;
const GITHUB_WEB_BASE = "https://github.com/TibeDev/arc-marketplace/tree/main";

export type MarketplaceFile = { path: string; size: number; sha256: string };

export type MarketplaceEntryType = "plugin" | "theme";

export type MarketplaceSource =
  | { kind: "marketplace"; path: string }
  | { kind: "github"; repository: string; ref: string; path?: string };

export type MarketplaceEntry = {
  id: string;
  type: MarketplaceEntryType;
  name: string;
  version: string;
  description: string;
  author?: string;
  repository?: string;
  source: MarketplaceSource;
  tags?: string[];
  icon?: string;
  iconGlyph?: string;
  iconColor?: string;
  files: MarketplaceFile[];
};

export type MarketplaceIndex = {
  schemaVersion: 1 | 2;
  generatedAt?: string;
  plugins: MarketplaceEntry[];
};

export type MarketplaceResult = {
  index: MarketplaceIndex;
  stale: boolean;
  savedAt?: number;
};

function asRecord(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`${label} must be an object.`);
  }
  return value as Record<string, unknown>;
}

function requiredString(value: unknown, label: string): string {
  if (typeof value !== "string" || !value.trim()) throw new Error(`${label} must be a non-empty string.`);
  return value;
}

function optionalString(value: unknown, label: string): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "string" || !value.trim()) throw new Error(`${label} must be a non-empty string.`);
  return value;
}

function assertSafePath(path: string, label: string) {
  if (
    !path ||
    path.startsWith("/") ||
    path.startsWith("\\") ||
    path.includes("\\") ||
    /^[a-z]:/i.test(path) ||
    path.split("/").some((part) => !part || part === "." || part === "..")
  ) {
    throw new Error(`${label} must be a safe relative path.`);
  }
}

function validateFile(value: unknown, label: string): MarketplaceFile {
  const file = asRecord(value, label);
  const path = requiredString(file.path, `${label}.path`);
  assertSafePath(path, `${label}.path`);
  if (typeof file.size !== "number" || !Number.isInteger(file.size) || file.size < 0) {
    throw new Error(`${label}.size must be a non-negative integer.`);
  }
  if (file.size > MAX_FILE_BYTES) throw new Error(`${label} exceeds the 2 MB file limit.`);
  const sha256 = requiredString(file.sha256, `${label}.sha256`);
  if (!SHA256_PATTERN.test(sha256)) throw new Error(`${label}.sha256 must be a SHA-256 hex digest.`);
  return { path, size: file.size, sha256: sha256.toLowerCase() };
}

function validateSource(
  value: unknown,
  type: MarketplaceEntryType,
  id: string,
  label: string,
): MarketplaceSource {
  const source = asRecord(value, `${label}.source`);
  const kind = requiredString(source.kind, `${label}.source.kind`);
  if (kind === "marketplace") {
    const path = requiredString(source.path, `${label}.source.path`);
    const expected = `${type === "theme" ? "themes" : "plugins"}/${id}`;
    if (path !== expected) throw new Error(`${label}.source.path must be "${expected}".`);
    return { kind: "marketplace", path };
  }
  if (kind === "github") {
    const repository = requiredString(source.repository, `${label}.source.repository`);
    if (
      !REPOSITORY_PATTERN.test(repository) ||
      repository.split("/").some((part) => part === "." || part === "..")
    ) {
      throw new Error(`${label}.source.repository must be a GitHub "owner/repo" name.`);
    }
    const ref = requiredString(source.ref, `${label}.source.ref`);
    if (!COMMIT_PATTERN.test(ref)) {
      throw new Error(`${label}.source.ref must be a full 40-character commit SHA.`);
    }
    if (source.path === undefined) {
      return { kind: "github", repository, ref: ref.toLowerCase() };
    }
    const path = requiredString(source.path, `${label}.source.path`);
    assertSafePath(path, `${label}.source.path`);
    return { kind: "github", repository, ref: ref.toLowerCase(), path };
  }
  throw new Error(`${label}.source.kind must be "marketplace" or "github".`);
}

function validateEntry(value: unknown, label: string, schemaVersion: 1 | 2): MarketplaceEntry {
  const entry = asRecord(value, label);
  const id = requiredString(entry.id, `${label}.id`);
  if (!ID_PATTERN.test(id)) throw new Error(`${label}.id is not a valid plugin ID.`);
  const type = entry.type === undefined ? "plugin" : entry.type;
  if (type !== "plugin" && type !== "theme") throw new Error(`${label}.type must be "plugin" or "theme".`);
  const name = requiredString(entry.name, `${label}.name`);
  const version = requiredString(entry.version, `${label}.version`);
  const description = requiredString(entry.description, `${label}.description`);
  const expectedPath = `${type === "theme" ? "themes" : "plugins"}/${id}`;
  let source: MarketplaceSource;
  if (schemaVersion === 1) {
    const path = requiredString(entry.path, `${label}.path`);
    if (path !== expectedPath) throw new Error(`${label}.path must be "${expectedPath}".`);
    source = { kind: "marketplace", path };
  } else {
    if (entry.path !== undefined) throw new Error(`${label}.path is not allowed in schema version 2.`);
    source = validateSource(entry.source, type, id, label);
  }

  const rawFiles = entry.files;
  if (!Array.isArray(rawFiles) || rawFiles.length === 0) throw new Error(`${label}.files must list the files.`);
  if (rawFiles.length > MAX_FILES) throw new Error(`${label} exceeds the ${MAX_FILES} file limit.`);
  const files = rawFiles.map((file, index) => validateFile(file, `${label}.files[${index}]`));
  const paths = new Set<string>();
  let total = 0;
  for (const file of files) {
    if (paths.has(file.path)) throw new Error(`${label}.files contains duplicate path "${file.path}".`);
    paths.add(file.path);
    total += file.size;
  }
  if (total > MAX_TOTAL_BYTES) throw new Error(`${label} exceeds the 5 MB package size limit.`);
  if (type === "theme") {
    if (!paths.has("theme.json")) throw new Error(`${label} is missing theme.json.`);
  } else {
    if (!paths.has("plugin.json")) throw new Error(`${label} is missing plugin.json.`);
    if (!paths.has("main.js")) throw new Error(`${label} is missing main.js.`);
  }

  const icon = optionalString(entry.icon, `${label}.icon`);
  if (icon !== undefined) {
    assertSafePath(icon, `${label}.icon`);
    if (!ICON_PATTERN.test(icon)) throw new Error(`${label}.icon must be SVG, PNG, or WebP.`);
    if (!paths.has(icon)) throw new Error(`${label}.icon must be listed in files.`);
  }

  const iconGlyph = optionalString(entry.iconGlyph, `${label}.iconGlyph`)?.trim();
  if (
    iconGlyph !== undefined &&
    (!iconGlyph || Array.from(iconGlyph).length > 8 || /\s/.test(iconGlyph))
  ) {
    throw new Error(`${label}.iconGlyph must be 1–8 non-whitespace characters.`);
  }
  const iconColor = optionalString(entry.iconColor, `${label}.iconColor`)?.trim();
  if (iconColor !== undefined) {
    if (!/^#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(iconColor)) {
      throw new Error(`${label}.iconColor must be a hex color.`);
    }
    if (!iconGlyph) throw new Error(`${label}.iconColor requires iconGlyph.`);
  }

  const repository = optionalString(entry.repository, `${label}.repository`);
  const author = optionalString(entry.author, `${label}.author`);
  const tags = entry.tags === undefined
    ? undefined
    : Array.isArray(entry.tags)
      ? entry.tags.filter((tag): tag is string => typeof tag === "string" && tag.trim().length > 0)
      : (() => { throw new Error(`${label}.tags must be an array of strings.`); })();

  const marketplaceEntry: MarketplaceEntry = {
    id,
    type,
    name,
    version,
    description,
    source,
    files,
  };
  if (author !== undefined) marketplaceEntry.author = author;
  if (repository !== undefined) marketplaceEntry.repository = repository;
  if (icon !== undefined) marketplaceEntry.icon = icon;
  if (iconGlyph !== undefined) marketplaceEntry.iconGlyph = iconGlyph;
  if (iconColor !== undefined) marketplaceEntry.iconColor = iconColor;
  if (tags !== undefined) marketplaceEntry.tags = tags;
  return marketplaceEntry;
}

export function parseMarketplaceIndex(value: unknown): MarketplaceIndex {
  const root = asRecord(value, "Registry");
  const schemaVersion = root.schemaVersion;
  if (schemaVersion !== 1 && schemaVersion !== 2) {
    throw new Error("Unsupported marketplace schema version.");
  }
  if (!Array.isArray(root.plugins)) throw new Error("Registry plugins must be an array.");
  const plugins = root.plugins.map((plugin, index) => validateEntry(plugin, `plugins[${index}]`, schemaVersion));
  const seen = new Set<string>();
  for (const plugin of plugins) {
    if (seen.has(plugin.id)) throw new Error(`Registry contains duplicate plugin ID "${plugin.id}".`);
    seen.add(plugin.id);
  }
  const generatedAt = typeof root.generatedAt === "string" ? root.generatedAt : undefined;
  const index: MarketplaceIndex = { schemaVersion, plugins };
  if (generatedAt !== undefined) index.generatedAt = generatedAt;
  return index;
}

function readCache(): { index: MarketplaceIndex; savedAt: number } | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const cached = JSON.parse(raw) as { savedAt?: unknown; index?: unknown };
    if (typeof cached.savedAt !== "number") return null;
    return { index: parseMarketplaceIndex(cached.index), savedAt: cached.savedAt };
  } catch {
    return null;
  }
}

export async function fetchRegistryIndex(): Promise<MarketplaceResult> {
  try {
    const response = await fetch(PLUGIN_REGISTRY_URL, { cache: "no-store" });
    if (!response.ok) throw new Error(`Marketplace request failed with status ${response.status}.`);
    const index = parseMarketplaceIndex(await response.json());
    const savedAt = Date.now();
    localStorage.setItem(CACHE_KEY, JSON.stringify({ savedAt, index }));
    return { index, stale: false, savedAt };
  } catch (error) {
    const cached = readCache();
    if (cached) return { index: cached.index, stale: true, savedAt: cached.savedAt };
    throw error;
  }
}

function toHex(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function encodePath(path: string): string {
  return path.split("/").map(encodeURIComponent).join("/");
}

export function marketplaceFileUrl(entry: MarketplaceEntry, file: Pick<MarketplaceFile, "path">): string {
  if (entry.source.kind === "marketplace") {
    return `${PLUGIN_RAW_BASE}/${encodePath(entry.source.path)}/${encodePath(file.path)}`;
  }
  const [owner, repo] = entry.source.repository.split("/");
  const base = `https://raw.githubusercontent.com/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/${encodeURIComponent(entry.source.ref)}`;
  const directory = entry.source.path ? `${base}/${encodePath(entry.source.path)}` : base;
  return `${directory}/${encodePath(file.path)}`;
}

function sourceBases(entry: MarketplaceEntry) {
  const safe = validateEntry(entry, entry.id, 2);
  if (safe.source.kind === "marketplace") {
    return {
      raw: `${PLUGIN_RAW_BASE}/${encodePath(safe.source.path)}/`,
      tree: `${GITHUB_WEB_BASE}/${encodePath(safe.source.path)}/`,
    };
  }
  const [owner, repo] = safe.source.repository.split("/");
  const ownerRepo = `${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
  const ref = encodeURIComponent(safe.source.ref);
  const rawRoot = `https://raw.githubusercontent.com/${ownerRepo}/${ref}/`;
  const treeRoot = `https://github.com/${ownerRepo}/tree/${ref}/`;
  if (!safe.source.path) return { raw: rawRoot, tree: treeRoot };
  const path = encodePath(safe.source.path);
  return { raw: `${rawRoot}${path}/`, tree: `${treeRoot}${path}/` };
}

export function marketplaceRawBase(entry: MarketplaceEntry): string {
  return sourceBases(entry).raw;
}

export function marketplaceTreeBase(entry: MarketplaceEntry): string {
  return sourceBases(entry).tree;
}

export function resolveMarketplaceUrl(value: string, base: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  try {
    const url = new URL(trimmed, base);
    return url.protocol === "http:" || url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
}

export function safeGithubRepositoryUrl(value: string | undefined): string | null {
  if (!value) return null;
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    return null;
  }
  if (
    url.protocol !== "https:" ||
    url.hostname !== "github.com" ||
    url.port ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  ) {
    return null;
  }
  const segments = url.pathname.split("/").filter(Boolean);
  if (segments.length !== 2) return null;
  const [owner, rawRepo] = segments;
  if (!/^[\w.-]+$/.test(owner) || !/^[\w.-]+$/.test(rawRepo)) return null;
  if (owner === "." || owner === ".." || rawRepo === "." || rawRepo === "..") return null;
  const repo = rawRepo.replace(/\.git$/i, "");
  if (!repo || repo === "." || repo === "..") return null;
  return `https://github.com/${owner}/${repo}`;
}

export type MarketplaceReadme = {
  text: string;
  rawBase: string;
  treeBase: string;
};

export async function fetchMarketplaceReadme(entry: MarketplaceEntry): Promise<MarketplaceReadme | null> {
  if (entry.type !== "plugin") return null;
  const safe = validateEntry(entry, entry.id, 2);
  const candidates = [sourceBases(safe)];
  if (safe.source.kind === "github" && safe.source.path) {
    const [owner, repo] = safe.source.repository.split("/");
    const ownerRepo = `${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
    const ref = encodeURIComponent(safe.source.ref);
    candidates.push({
      raw: `https://raw.githubusercontent.com/${ownerRepo}/${ref}/`,
      tree: `https://github.com/${ownerRepo}/tree/${ref}/`,
    });
  }
  let failure: Error | null = null;
  for (const base of candidates) {
    let response: Response;
    try {
      response = await fetch(`${base.raw}README.md`, { cache: "no-store" });
    } catch (error) {
      failure = error instanceof Error ? error : new Error(String(error));
      continue;
    }
    if (!response.ok) {
      if (response.status >= 500) {
        failure = new Error(`Could not download README for ${safe.id} (status ${response.status}).`);
      }
      continue;
    }
    const declared = response.headers.get("content-length");
    if (declared && Number(declared) > MAX_README_BYTES) {
      throw new Error(`README for ${safe.id} exceeds the 512 KiB limit.`);
    }
    const bytes = await response.arrayBuffer();
    if (bytes.byteLength > MAX_README_BYTES) {
      throw new Error(`README for ${safe.id} exceeds the 512 KiB limit.`);
    }
    const text = new TextDecoder().decode(bytes);
    if (!text.trim()) continue;
    return { text, rawBase: base.raw, treeBase: base.tree };
  }
  if (failure) throw failure;
  return null;
}

async function fetchVerifiedFile(entry: MarketplaceEntry, file: MarketplaceFile): Promise<Uint8Array> {
  const url = marketplaceFileUrl(entry, file);
  const response = await fetch(url, { cache: "no-store" });
  if (!response.ok) throw new Error(`Could not download ${entry.id}/${file.path} (status ${response.status}).`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.byteLength > MAX_FILE_BYTES) throw new Error(`${entry.id}/${file.path} exceeds the 2 MB file limit.`);
  if (bytes.byteLength !== file.size) throw new Error(`Size mismatch for ${entry.id}/${file.path}.`);
  const digest = toHex(await crypto.subtle.digest("SHA-256", bytes));
  if (digest !== file.sha256.toLowerCase()) throw new Error(`Checksum mismatch for ${entry.id}/${file.path}.`);
  return bytes;
}

export async function fetchPluginFiles(entry: MarketplaceEntry): Promise<Map<string, Uint8Array>> {
  const safe = validateEntry(entry, entry.id, 2);
  const files = new Map<string, Uint8Array>();
  let total = 0;
  for (const file of safe.files) {
    const bytes = await fetchVerifiedFile(safe, file);
    total += bytes.byteLength;
    if (total > MAX_TOTAL_BYTES) throw new Error(`${safe.id} exceeds the 5 MB plugin size limit.`);
    files.set(file.path, bytes);
  }
  return files;
}

export type ThemeSwatches = [string, string, string, string];

export type ThemeColors = {
  background: string;
  editor: string;
  sidebar: string;
  border: string;
  text: string;
  keyword: string;
  string: string;
  function: string;
  number: string;
  type: string;
  comment: string;
  accent: string;
};

export const THEME_COLOR_KEYS = [
  "background",
  "editor",
  "sidebar",
  "border",
  "text",
  "keyword",
  "string",
  "function",
  "number",
  "type",
  "comment",
  "accent",
] as const satisfies readonly (keyof ThemeColors)[];

const THEME_COLOR_FALLBACKS: ThemeColors = {
  background: "#1c1714",
  editor: "#1a1512",
  sidebar: "#211a16",
  border: "#3a2e26",
  text: "#ece2d4",
  keyword: "#e0a45c",
  string: "#a8b56a",
  function: "#e6c07b",
  number: "#d47a5a",
  type: "#c9a06a",
  comment: "#937f67",
  accent: "#e6c07b",
};

const SWATCH_KEYS = ["background", "keyword", "string", "function"] as const;
const HEX_COLOR = /^#[\da-f]{6}(?:[\da-f]{2})?$/i;
const THEME_HEX_COLOR = /^#(?:[\da-f]{3}|[\da-f]{4}|[\da-f]{6}|[\da-f]{8})$/i;
const swatchesCache = new Map<string, ThemeSwatches | null>();
const themeColorsCache = new Map<string, ThemeColors>();

function safeThemeColor(value: unknown, fallback: string): string {
  return typeof value === "string" && THEME_HEX_COLOR.test(value.trim()) ? value.trim() : fallback;
}

export function extractThemeColors(value: unknown): ThemeColors {
  const colors = { ...THEME_COLOR_FALLBACKS };
  if (!value || typeof value !== "object" || Array.isArray(value)) return colors;
  const palette = (value as { colors?: unknown }).colors;
  if (!palette || typeof palette !== "object" || Array.isArray(palette)) return colors;
  const record = palette as Record<string, unknown>;
  for (const key of THEME_COLOR_KEYS) {
    colors[key] = safeThemeColor(record[key], THEME_COLOR_FALLBACKS[key]);
  }
  return colors;
}

export async function fetchThemeColors(entry: MarketplaceEntry): Promise<ThemeColors> {
  if (entry.type !== "theme") return { ...THEME_COLOR_FALLBACKS };
  const safe = validateEntry(entry, entry.id, 2);
  const file = safe.files.find((candidate) => candidate.path === "theme.json");
  if (!file) return { ...THEME_COLOR_FALLBACKS };
  const key = `${safe.id}:${file.sha256}`;
  const cached = themeColorsCache.get(key);
  if (cached) return cached;
  const bytes = await fetchVerifiedFile(safe, file);
  const content = new TextDecoder().decode(bytes);
  let colors: ThemeColors;
  try {
    colors = extractThemeColors(JSON.parse(content));
  } catch {
    colors = extractThemeColors(null);
  }
  themeColorsCache.set(key, colors);
  return colors;
}

export function extractThemeSwatches(value: unknown): ThemeSwatches | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const colors = (value as { colors?: unknown }).colors;
  if (!colors || typeof colors !== "object" || Array.isArray(colors)) return null;
  const record = colors as Record<string, unknown>;
  const colorsOut = SWATCH_KEYS.map((key) => record[key]);
  if (!colorsOut.every((color): color is string => typeof color === "string" && HEX_COLOR.test(color))) return null;
  return colorsOut as ThemeSwatches;
}

export async function fetchThemeSwatches(entry: MarketplaceEntry): Promise<ThemeSwatches | null> {
  if (entry.type !== "theme") return null;
  const safe = validateEntry(entry, entry.id, 2);
  const file = safe.files.find((candidate) => candidate.path === "theme.json");
  if (!file) return null;
  const key = `${safe.id}:${file.sha256}`;
  if (swatchesCache.has(key)) return swatchesCache.get(key) ?? null;
  const bytes = await fetchVerifiedFile(safe, file);
  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    swatchesCache.set(key, null);
    return null;
  }
  const swatches = extractThemeSwatches(parsed);
  swatchesCache.set(key, swatches);
  return swatches;
}

const iconCache = new Map<string, string>();

export function toDataUrl(bytes: Uint8Array, path: string): string {
  const extension = path.split(".").pop()?.toLowerCase();
  const type = extension === "svg" ? "image/svg+xml" : extension === "png" ? "image/png" : "image/webp";
  let binary = "";
  for (let index = 0; index < bytes.length; index += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
  }
  return `data:${type};base64,${btoa(binary)}`;
}

export async function fetchPluginIcon(entry: MarketplaceEntry): Promise<string | null> {
  if (!entry.icon) return null;
  const safe = validateEntry(entry, entry.id, 2);
  const file = safe.files.find((candidate) => candidate.path === safe.icon);
  if (!file) return null;
  const key = `${safe.id}:${file.sha256}`;
  const cached = iconCache.get(key);
  if (cached) return cached;
  const dataUrl = toDataUrl(await fetchVerifiedFile(safe, file), file.path);
  iconCache.set(key, dataUrl);
  return dataUrl;
}

function parseVersion(value: string) {
  const trimmed = value.trim().replace(/^[v=]+/, "");
  const separator = trimmed.indexOf("-");
  const core = separator < 0 ? trimmed : trimmed.slice(0, separator);
  const prerelease = separator < 0 ? "" : trimmed.slice(separator + 1);
  const numbers = core.split(".").map((part) => {
    const parsed = Number.parseInt(part, 10);
    return Number.isFinite(parsed) ? parsed : 0;
  });
  return { numbers, prerelease };
}

function comparePrerelease(a: string, b: string): number {
  if (!a && !b) return 0;
  if (!a) return 1;
  if (!b) return -1;
  const left = a.split(".");
  const right = b.split(".");
  for (let index = 0; index < Math.max(left.length, right.length); index += 1) {
    const x = left[index];
    const y = right[index];
    if (x === undefined) return -1;
    if (y === undefined) return 1;
    const xNumber = /^\d+$/.test(x) ? Number(x) : null;
    const yNumber = /^\d+$/.test(y) ? Number(y) : null;
    if (xNumber !== null && yNumber !== null) {
      if (xNumber !== yNumber) return xNumber < yNumber ? -1 : 1;
    } else if (xNumber !== null) {
      return -1;
    } else if (yNumber !== null) {
      return 1;
    } else if (x !== y) {
      return x < y ? -1 : 1;
    }
  }
  return 0;
}

export function compareVersions(a: string, b: string): number {
  const left = parseVersion(a);
  const right = parseVersion(b);
  for (let index = 0; index < Math.max(left.numbers.length, right.numbers.length); index += 1) {
    const x = left.numbers[index] ?? 0;
    const y = right.numbers[index] ?? 0;
    if (x !== y) return x < y ? -1 : 1;
  }
  return comparePrerelease(left.prerelease, right.prerelease);
}

export function parseMarketplaceInstallLink(url: string): { id: string } | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.protocol !== "arc:" || parsed.hostname !== "install") return null;
  if (url.includes("?") || url.includes("#")) return null;
  if (parsed.username || parsed.password || parsed.port) return null;
  if (!parsed.pathname.startsWith("/")) return null;
  const segments = parsed.pathname.slice(1).split("/");
  if (segments.length !== 1) return null;
  const id = segments[0];
  if (!ID_PATTERN.test(id)) return null;
  return { id };
}
