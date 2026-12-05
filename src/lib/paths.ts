export const isWindowsHost =
  typeof navigator !== "undefined" && /win/i.test(navigator.platform);

export function extensionOf(path: string): string {
  const index = path.lastIndexOf(".");
  if (index < 0) return "";
  const extension = path.slice(index + 1);
  return extension.includes("/") || extension.includes("\\")
    ? ""
    : extension.toLowerCase();
}

export function basename(path: string): string {
  const trimmed = path.replace(/[\\/]+$/, "");
  const index = Math.max(trimmed.lastIndexOf("/"), trimmed.lastIndexOf("\\"));
  return index < 0 ? trimmed : trimmed.slice(index + 1);
}

export function parentPath(path: string): string {
  const index = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
  return index < 1 ? "" : path.slice(0, index);
}

const globPatternCache = new Map<string, RegExp | null>();

export function matchGlob(path: string, pattern: string): boolean {
  let matcher = globPatternCache.get(pattern);
  if (matcher === undefined) {
    const escaped = pattern
      .replace(/[.+^${}()|[\]\\]/g, "\\$&")
      .replace(/\*\*/g, "\u0000")
      .replace(/\*/g, "[^/]*")
      .replace(/\?/g, "[^/]")
      // eslint-disable-next-line no-control-regex -- NUL is the globstar sentinel.
      .replace(/\u0000/g, ".*");
    try {
      matcher = new RegExp(`^${escaped}$`);
    } catch {
      matcher = null;
    }
    if (globPatternCache.size > 500) globPatternCache.clear();
    globPatternCache.set(pattern, matcher);
  }
  return matcher
    ? matcher.test(path.replace(/\\/g, "/"))
    : path.includes(pattern);
}

export function pathToUri(path: string): string {
  const normalized = path.replace(/\\/g, "/");
  const prefixed = normalized.startsWith("/") ? normalized : `/${normalized}`;
  return `file://${prefixed
    .split("/")
    .map((part) => encodeURIComponent(part))
    .join("/")}`;
}

export function uriToPath(uri: string): string {
  if (!uri.startsWith("file://")) return decodeURIComponent(uri);
  const raw = decodeURIComponent(uri.slice("file://".length));
  if (!isWindowsHost) return raw;
  if (/^\/[A-Za-z]:/.test(raw)) return raw.slice(1).replace(/\//g, "\\");
  if (raw.startsWith("/")) return raw.replace(/\//g, "\\");
  const [host, ...rest] = raw.split("/");
  return `\\\\${host}${rest.length ? `\\${rest.join("\\")}` : ""}`;
}
