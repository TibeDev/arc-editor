type ParsedShortcut = {
  key: string;
  control: boolean;
  shift: boolean;
  alt: boolean;
};

const MODIFIER_NAMES = new Set(['ctrl', 'cmd', 'meta', 'shift', 'alt', 'option']);
const MODIFIER_KEYS = new Set(['control', 'meta', 'shift', 'alt', 'altgraph']);
const parsedShortcuts = new Map<string, ParsedShortcut>();

/** Lowercase key name as shortcuts store it. The space key is stored as `space` because `+` splitting trims it. */
export function shortcutKey(event: KeyboardEvent): string {
  const key = event.key.toLowerCase();
  return key === ' ' ? 'space' : key;
}

export function isModifierKey(event: KeyboardEvent): boolean {
  return MODIFIER_KEYS.has(event.key.toLowerCase());
}

function parseShortcut(shortcut: string): ParsedShortcut | null {
  const cached = parsedShortcuts.get(shortcut);
  if (cached) return cached;
  const parts = shortcut
    .toLowerCase()
    .split('+')
    .map((part) => part.trim());
  const key = parts.find((part) => !MODIFIER_NAMES.has(part));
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

export function matchesShortcut(
  event: KeyboardEvent,
  shortcut: string,
): boolean {
  const parsed = parseShortcut(shortcut);
  if (!parsed) return false;
  return (
    (event.ctrlKey || event.metaKey) === parsed.control &&
    event.shiftKey === parsed.shift &&
    event.altKey === parsed.alt &&
    shortcutKey(event) === parsed.key
  );
}

/** True when releasing this key ends a held shortcut: its main key or any modifier. */
export function releasesShortcut(
  event: KeyboardEvent,
  shortcut: string,
): boolean {
  const parsed = parseShortcut(shortcut);
  return Boolean(
    parsed && (isModifierKey(event) || shortcutKey(event) === parsed.key),
  );
}

/**
 * Builds a shortcut string such as `ctrl+shift+space` from a key press.
 * Returns null for a lone modifier, or for a plain key without Ctrl or Alt
 * (except F1 to F24), because that would break normal typing.
 */
export function shortcutFromEvent(event: KeyboardEvent): string | null {
  if (isModifierKey(event)) return null;
  const key = shortcutKey(event);
  const control = event.ctrlKey || event.metaKey;
  if (!control && !event.altKey && !/^f([1-9]|1\d|2[0-4])$/.test(key)) {
    return null;
  }
  return [
    control && 'ctrl',
    event.altKey && 'alt',
    event.shiftKey && 'shift',
    key,
  ]
    .filter(Boolean)
    .join('+');
}

export function formatShortcut(shortcut: string): string {
  return shortcut
    .split('+')
    .map((part) =>
      part.length === 1
        ? part.toUpperCase()
        : part.charAt(0).toUpperCase() + part.slice(1),
    )
    .join('+');
}
