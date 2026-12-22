import { describe, expect, it } from "vitest";
import { SETTINGS_INDEX } from "./settingsIndex";
import { BUILTIN_THEMES } from "./settings";

describe("SETTINGS_INDEX", () => {
  it("indexes every rendered settings row and has unique ids", () => {
    const ids = SETTINGS_INDEX.map((entry) => entry.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ["agentSpeechToTextModelFiles", "remoteLan", "agentNotificationTest", "browserPushTest"]) {
      expect(ids).toContain(id);
    }
  });
});

function linearChannel(channel: number) {
  const unit = channel / 255;
  return unit <= 0.04045 ? unit / 12.92 : ((unit + 0.055) / 1.055) ** 2.4;
}

function luminance(hex: string) {
  const value = hex.slice(1, 7);
  const channels = [0, 2, 4].map((offset) => Number.parseInt(value.slice(offset, offset + 2), 16));
  return 0.2126 * linearChannel(channels[0]) + 0.7152 * linearChannel(channels[1]) + 0.0722 * linearChannel(channels[2]);
}

function contrast(a: string, b: string) {
  const first = luminance(a);
  const second = luminance(b);
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
}

describe("built-in theme text contrast", () => {
  it("keeps readable text tokens at 4.5:1 on interface surfaces", () => {
    for (const theme of BUILTIN_THEMES) {
      const colors = theme.colors;
      const surfaces = [colors.background, colors.sidebar, colors.raised, colors.hover, colors.selected, colors.input];
      for (const surface of surfaces) {
        for (const token of [colors.text, colors.secondaryText, colors.muted]) {
          expect(contrast(token, surface), `${theme.id} ${token} on ${surface}`).toBeGreaterThanOrEqual(4.5);
        }
      }
    }
  });
});
