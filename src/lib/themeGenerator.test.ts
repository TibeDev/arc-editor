import { describe, expect, it } from "vitest";
import { normalizeThemeDefinition } from './settings';
import type { ThemeColors } from './settings';
import { monacoThemeBase } from "./monacoTheme";
import { DEFAULT_GENERATE_OPTIONS, generateThemeColors } from './themeGenerator';
import type { ThemeGenerateOptions } from './themeGenerator';

const THEME_KEYS: (keyof ThemeColors)[] = [
  "background",
  "sidebar",
  "editor",
  "raised",
  "border",
  "text",
  "secondaryText",
  "muted",
  "selected",
  "hover",
  "lineNumber",
  "activeLine",
  "cursor",
  "selection",
  "indentGuide",
  "keyword",
  "control",
  "string",
  "number",
  "function",
  "type",
  "property",
  "tag",
  "attribute",
  "comment",
  "operator",
  "meta",
  "invalid",
  "invalidBackground",
  "accent",
  "accentStrong",
  "accentText",
  "highlight",
  "input",
  "warning",
  "error",
  "success",
];

const HEX = /^#[0-9a-f]{6}([0-9a-f]{2})?$/i;

const options = (patch: Partial<ThemeGenerateOptions> = {}): ThemeGenerateOptions => ({
  ...DEFAULT_GENERATE_OPTIONS,
  ...patch,
});

function channels(hex: string) {
  const value = hex.slice(1, 7);
  return [0, 2, 4].map((offset) => Number.parseInt(value.slice(offset, offset + 2), 16));
}

function isGrey(hex: string) {
  const [r, g, b] = channels(hex);
  return r === g && g === b;
}

function luminanceChannel(channel: number) {
  const value = channel / 255;
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

function luminance(hex: string) {
  const [r, g, b] = channels(hex);
  return 0.2126 * luminanceChannel(r) + 0.7152 * luminanceChannel(g) + 0.0722 * luminanceChannel(b);
}

function contrast(a: string, b: string) {
  const first = luminance(a);
  const second = luminance(b);
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
}

describe("generateThemeColors", () => {
  it("returns every theme slot as valid hex", () => {
    const colors = generateThemeColors(options());
    for (const key of THEME_KEYS) {
      expect(colors[key], key).toBeTypeOf("string");
      expect(colors[key], key).toMatch(HEX);
    }
  });

  it("preserves the requested background and accent", () => {
    const colors = generateThemeColors(options({ background: "#101820", accent: "#ff7a59" }));
    expect(colors.background).toBe("#101820");
    expect(colors.editor).toBe("#101820");
    expect(colors.accent).toBe("#ff7a59");
  });

  it("raises text contrast from low to balanced to high", () => {
    const low = generateThemeColors(options({ background: "#101216", contrast: "low" }));
    const balanced = generateThemeColors(options({ background: "#101216", contrast: "balanced" }));
    const high = generateThemeColors(options({ background: "#101216", contrast: "high" }));
    const lowRatio = contrast(low.text, low.background);
    const balancedRatio = contrast(balanced.text, balanced.background);
    const highRatio = contrast(high.text, high.background);
    expect(balancedRatio).toBeGreaterThan(lowRatio);
    expect(highRatio).toBeGreaterThan(balancedRatio);
    expect(lowRatio).toBeGreaterThanOrEqual(5);
    expect(balancedRatio).toBeGreaterThanOrEqual(8);
    expect(highRatio).toBeGreaterThanOrEqual(12);
    expect(contrast(balanced.secondaryText, balanced.background)).toBeGreaterThanOrEqual(5.5);
    expect(contrast(balanced.muted, balanced.background)).toBeGreaterThanOrEqual(3.5);
  });

  it("dims line numbers below muted text", () => {
    const colors = generateThemeColors(options({ background: "#101216" }));
    expect(contrast(colors.lineNumber, colors.background)).toBeLessThan(
      contrast(colors.muted, colors.background),
    );
  });

  it("separates surfaces by background style", () => {
    const flat = generateThemeColors(options({ backgroundStyle: "flat" }));
    expect(flat.sidebar).toBe(flat.background);
    expect(flat.editor).toBe(flat.background);

    const layered = generateThemeColors(options({ backgroundStyle: "layered" }));
    const deep = generateThemeColors(options({ backgroundStyle: "deep" }));
    expect(layered.sidebar).not.toBe(layered.background);
    expect(deep.sidebar).not.toBe(deep.background);
    expect(contrast(deep.border, deep.background)).toBeGreaterThan(
      contrast(layered.border, layered.background),
    );
  });

  it("turns semantic and syntax colors grey at zero saturation", () => {
    const colors = generateThemeColors(options({ saturation: 0 }));
    for (const key of ["keyword", "control", "string", "number", "function", "type", "property", "tag", "attribute", "comment", "meta", "warning", "error", "success"] as const) {
      expect(isGrey(colors[key] ?? ""), key).toBe(true);
    }
    expect(colors.operator).toBe(colors.text);
  });

  it("produces light text on dark backgrounds and dark text on light backgrounds", () => {
    const dark = generateThemeColors(options({ background: "#0d0f12" }));
    const light = generateThemeColors(options({ background: "#f4f1ea" }));
    expect(luminance(dark.text)).toBeGreaterThan(luminance(dark.background));
    expect(luminance(light.text)).toBeLessThan(luminance(light.background));
  });

  it("falls back for invalid inputs without throwing", () => {
    const colors = generateThemeColors(options({ background: "nope", accent: "also-nope" }));
    expect(colors.background).toBe("#111315");
    expect(colors.accent).toBe("#61afef");
    for (const key of THEME_KEYS) expect(colors[key]).toMatch(HEX);
  });

  it("supports mid-grey backgrounds for every contrast level", () => {
    for (const level of ["low", "balanced", "high"] as const) {
      const colors = generateThemeColors(options({ background: "#808080", contrast: level }));
      for (const key of THEME_KEYS) expect(colors[key]).toMatch(HEX);
      expect(contrast(colors.text, colors.background)).toBeGreaterThan(1);
    }
  });

  it("is deterministic", () => {
    const first = generateThemeColors(options({ background: "#20242a", accent: "#c678dd" }));
    const second = generateThemeColors(options({ background: "#20242a", accent: "#c678dd" }));
    expect(second).toEqual(first);
  });

  it("keeps interface text at 4.5:1 on canvas and raised surfaces for every preset and background", () => {
    for (const background of ["#111315", "#101820", "#f6f6f4", "#f4f1ea"]) {
      for (const contrastLevel of ["low", "balanced", "high"] as const) {
        const colors = generateThemeColors(options({ background, contrast: contrastLevel }));
        const surfaces = [colors.background, colors.sidebar, colors.raised, colors.hover, colors.selected, colors.input];
        for (const surface of surfaces) {
          for (const token of ["text", "secondaryText", "muted"] as const) {
            expect(contrast(colors[token], surface), `${background} ${contrastLevel} ${token} on ${surface}`).toBeGreaterThanOrEqual(4.5);
          }
        }
      }
    }
  });

  it("stays compatible with the theme format and Monaco base", () => {
    const colors = generateThemeColors(options({ background: "#f4f1ea", accent: "#3b6fd8" }));
    const theme = normalizeThemeDefinition({ id: "test", name: "Test", colors });
    expect(theme).not.toBeNull();
    expect(["vs", "vs-dark"]).toContain(monacoThemeBase(colors.editor));
  });
});
