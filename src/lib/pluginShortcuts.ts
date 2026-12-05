const parsedShortcuts = new Map<
  string,
  { key: string; control: boolean; shift: boolean; alt: boolean }
>();

export function parsePluginShortcut(shortcut: string) {
  const cached = parsedShortcuts.get(shortcut);
  if (cached) return cached;
  const parts = shortcut
    .toLowerCase()
    .split('+')
    .map((part) => part.trim());
  const key = parts.find(
    (part) => !['ctrl', 'cmd', 'meta', 'shift', 'alt', 'option'].includes(part),
  );
  const parsed = key
    ? {
        key,
        control: parts.some((part) => ['ctrl', 'cmd', 'meta'].includes(part)),
        shift: parts.includes('shift'),
        alt: parts.some((part) => ['alt', 'option'].includes(part)),
      }
    : null;
  if (parsed) parsedShortcuts.set(shortcut, parsed);
  return parsed;
}

export function matchesPluginShortcut(
  event: KeyboardEvent,
  shortcut: string,
): boolean {
  const parsed = parsePluginShortcut(shortcut);
  if (!parsed) return false;
  return (
    (event.ctrlKey || event.metaKey) === parsed.control &&
    event.shiftKey === parsed.shift &&
    event.altKey === parsed.alt &&
    event.key.toLowerCase() === parsed.key
  );
}
