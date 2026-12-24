import { showArcDialog } from "../dialog";
import type { PluginManifest } from "../pluginRuntime";

const builtinManifestSources: Record<string, string> = import.meta.glob<string>("../../plugins/*/plugin.json", { eager: true, query: "?raw", import: "default" });
const builtinPluginSourceLoaders: Record<string, () => Promise<string>> = import.meta.glob<string>("../../plugins/*/main.js", { query: "?raw", import: "default" });
const builtinIconLoaders: Record<string, () => Promise<string>> = import.meta.glob<string>("../../plugins/*/icon.svg", { query: "?raw", import: "default" });

export const disabledStorageKey = "arc.plugins.disabled";
const marketplaceStorageKey = "arc.plugins.marketplace";
export const builtinsSeededKey = "arc.plugins.builtinsSeeded";
export const prunedBuiltinsKey = "arc.plugins.prunedBuiltins";
export const removedBuiltinPluginIds = ["xampp", "api-tester"];

export function assertSafePluginFile(path: string) {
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

export function readDisabledIds(): Set<string> {
  try {
    const values: unknown = JSON.parse(localStorage.getItem(disabledStorageKey) ?? "[]");
    return new Set(Array.isArray(values) ? values.filter((value): value is string => typeof value === "string") : []);
  } catch {
    return new Set();
  }
}

type MarketplaceVersions = Record<string, string>;

export function readMarketplaceVersions(): MarketplaceVersions {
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

export function writeMarketplaceVersions(records: Record<string, string>): void {
  localStorage.setItem(marketplaceStorageKey, JSON.stringify(records));
}

export function parseManifest(value: unknown, allowBuiltin = false): PluginManifest {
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

export const builtinPackages = Object.entries(builtinManifestSources).map(([manifestPath, manifestJson]) => {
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

export async function loadBuiltinSource(sourcePath: string): Promise<string> {
  const loader = builtinPluginSourceLoaders[sourcePath];
  if (!loader) throw new Error(`Built-in plugin is missing main.js: ${sourcePath}`);
  return loader();
}

export async function loadBuiltinIcon(iconPath: string): Promise<string | undefined> {
  if (!iconPath) return undefined;
  const loader = builtinIconLoaders[iconPath];
  if (!loader) throw new Error(`Built-in plugin is missing icon: ${iconPath}`);
  return loader();
}

export function decodeBase64(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1)
    bytes[index] = binary.charCodeAt(index);
  return bytes;
}

const PLUGIN_TRUST_WARNING =
  "Plugins run with full access to your computer, including your files, terminals, and agents. Only install plugins you trust.";

export async function confirmPluginInstall(title: string, confirmLabel: string): Promise<boolean> {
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

