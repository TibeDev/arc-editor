const WINDOWS_DRIVE = /^[A-Za-z]:[\\/]/;
const WINDOWS_UNC = /^\\\\[^\\/]+[\\/][^\\/]+/;

function isWindowsPath(path: string): boolean {
  return WINDOWS_DRIVE.test(path) || WINDOWS_UNC.test(path);
}

export function normalizePathForCompare(path: string): string {
  const trimmed = path.trim();
  const windows = isWindowsPath(trimmed);
  let normalized = trimmed.replaceAll('\\', "/");
  while (
    normalized.length > 1 &&
    normalized.endsWith("/") &&
    !/^[A-Za-z]:\/$/.test(normalized)
  ) {
    normalized = normalized.slice(0, -1);
  }
  return windows ? normalized.toLowerCase() : normalized;
}

export function samePath(a: string, b: string): boolean {
  if (!a || !b) return false;
  return normalizePathForCompare(a) === normalizePathForCompare(b);
}

function pathFromFileUrl(line: string): string | null {
  try {
    const url = new URL(line);
    if (url.protocol !== "file:") return null;
    const path = decodeURIComponent(url.pathname);
    const host = url.hostname;
    if (host && host !== "localhost") {
      return `\\\\${host}${path.replaceAll('/', "\\")}`;
    }
    if (/^\/[A-Za-z]:/.test(path)) return path.slice(1).replaceAll('/', "\\");
    return path;
  } catch {
    return null;
  }
}

export function pathsFromUriList(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("#"))
    .flatMap((line) => {
      if (/^file:/i.test(line)) {
        const path = pathFromFileUrl(line);
        return path ? [path] : [];
      }
      if (line.startsWith("/") && !line.startsWith("//")) return [line];
      if (isWindowsPath(line)) return [line];
      return [];
    });
}
