import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS, DEFAULT_THEME, themeCss, type ThemeDefinition } from "./settings";

describe("themeCss", () => {
  it("emits canonical app tokens and legacy aliases once", () => {
    const css = themeCss(DEFAULT_THEME, DEFAULT_SETTINGS);
    expect(css).toContain(`--app-accent:${DEFAULT_THEME.colors.accent}`);
    expect(css).toContain(`--app-canvas:${DEFAULT_THEME.colors.background}`);
    expect(css).toContain(`--app-success:${DEFAULT_THEME.colors.string}`);
    expect(css).toContain("--app-focus-ring:");
    expect(css).toContain("--app-overlay:");
    expect(css).toContain("--app-shadow-sm:");
    expect(css).toContain("--app-shadow-md:");
    expect(css).toContain(`--bg:${DEFAULT_THEME.colors.background}`);
    expect(css).not.toContain("--settings-");
    expect(css).not.toContain("--bw-");
    expect(css).not.toContain("--macos-");
  });

  it("uses an explicit success color when the theme provides one", () => {
    const theme: ThemeDefinition = {
      ...DEFAULT_THEME,
      colors: { ...DEFAULT_THEME.colors, success: "#00ff00" },
    };
    expect(themeCss(theme, DEFAULT_SETTINGS)).toContain("--app-success:#00ff00");
  });
});
