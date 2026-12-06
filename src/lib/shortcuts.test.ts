import { describe, expect, it } from "vitest";
import {
  formatShortcut,
  matchesShortcut,
  releasesShortcut,
  shortcutFromEvent,
} from "./shortcuts";

const key = (init: Partial<KeyboardEvent> & { key: string }) =>
  ({ ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, ...init }) as KeyboardEvent;

describe("shortcuts", () => {
  it("records a space shortcut and matches it back", () => {
    const event = key({ key: " ", ctrlKey: true, shiftKey: true });
    const shortcut = shortcutFromEvent(event);
    expect(shortcut).toBe("ctrl+shift+space");
    expect(matchesShortcut(event, shortcut!)).toBe(true);
    expect(matchesShortcut(key({ key: " ", ctrlKey: true }), shortcut!)).toBe(false);
    expect(formatShortcut(shortcut!)).toBe("Ctrl+Shift+Space");
  });

  it("refuses lone modifiers and plain typing keys", () => {
    expect(shortcutFromEvent(key({ key: "Control", ctrlKey: true }))).toBeNull();
    expect(shortcutFromEvent(key({ key: "d" }))).toBeNull();
    expect(shortcutFromEvent(key({ key: "d", shiftKey: true }))).toBeNull();
    expect(shortcutFromEvent(key({ key: "F9" }))).toBe("f9");
    expect(shortcutFromEvent(key({ key: "d", altKey: true }))).toBe("alt+d");
  });

  it("ends a held shortcut on its key or a modifier", () => {
    expect(releasesShortcut(key({ key: "d" }), "alt+d")).toBe(true);
    expect(releasesShortcut(key({ key: "Alt" }), "alt+d")).toBe(true);
    expect(releasesShortcut(key({ key: "x" }), "alt+d")).toBe(false);
  });
});
