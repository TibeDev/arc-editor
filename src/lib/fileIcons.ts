import { basename, extensionOf } from "./paths";

export type PluginFileIconInput = {
  pluginId: string;
  filenames?: readonly string[];
  extensions?: readonly string[];
  svg: string;
};

export type PluginFileIcon = {
  id: number;
  pluginId: string;
  filenames: readonly string[];
  extensions: readonly string[];
  svg: string;
};

let nextId = 0;
let icons: readonly PluginFileIcon[] = [];
const listeners = new Set<() => void>();

function notify() {
  for (const listener of listeners) listener();
}

function normalizeNames(values: readonly string[] | undefined, stripDot: boolean): string[] {
  const names = (values ?? [])
    .map((value) => value.trim().toLowerCase())
    .map((value) => (stripDot ? value.replace(/^\.+/, "") : value))
    .filter(Boolean);
  return [...new Set(names)];
}

export function registerPluginFileIcon(input: PluginFileIconInput): () => void {
  const filenames = normalizeNames(input.filenames, false);
  const extensions = normalizeNames(input.extensions, true);
  if (!filenames.length && !extensions.length) {
    throw new Error("File icon requires at least one extension or filename.");
  }
  if (!input.svg) throw new Error("File icon requires an SVG.");
  const entry: PluginFileIcon = {
    id: ++nextId,
    pluginId: input.pluginId,
    filenames,
    extensions,
    svg: input.svg,
  };
  icons = [...icons, entry];
  notify();
  let disposed = false;
  return () => {
    if (disposed) return;
    disposed = true;
    icons = icons.filter((icon) => icon.id !== entry.id);
    notify();
  };
}

export function resolvePluginFileIcon(
  name: string,
  rules: readonly PluginFileIcon[] = icons,
): string | null {
  const fileName = basename(name).toLowerCase();
  for (let index = rules.length - 1; index >= 0; index -= 1) {
    if (rules[index].filenames.includes(fileName)) return rules[index].svg;
  }
  const extension = extensionOf(fileName);
  if (!extension) return null;
  for (let index = rules.length - 1; index >= 0; index -= 1) {
    if (rules[index].extensions.includes(extension)) return rules[index].svg;
  }
  return null;
}

export function getPluginFileIcons(): readonly PluginFileIcon[] {
  return icons;
}

export function subscribePluginFileIcons(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
