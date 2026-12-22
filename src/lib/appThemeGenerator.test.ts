import { describe, expect, it } from "vitest";
import { normalizeAppThemeDefinition, validateAppThemeCss } from "./appThemes";
import { appThemeBaseId, generateAppTheme } from "./appThemeGenerator";

describe("generateAppTheme", () => {
  it("builds a valid scoped manifest and CSS", () => {
    const generated = generateAppTheme("square-slate", {
      name: "Square Slate",
      feel: "Compact, square controls with quiet chrome.",
      base: "arc-modern",
      traits: ["Compact density", "Square corners", "Monospace interface", "Custom scrollbars"],
    });
    expect(appThemeBaseId("Square Slate")).toBe("square-slate");
    expect(generated.manifest.tags).toEqual(["Compact density", "Square corners", "Monospace interface"]);
    expect(generated.manifest.interfaceFont).toContain("JetBrains Mono");
    expect(validateAppThemeCss(generated.css, "square-slate")).toEqual({ ok: true });
    expect(normalizeAppThemeDefinition(generated.manifest, generated.css)).not.toBeNull();
    expect(generated.css).toContain(".app-theme-square-slate");
    expect(generated.css).not.toMatch(/#[\da-f]{3,8}\b/i);
    expect(generated.css).not.toContain("border-radius: 999px");
  });

  it("emits a fallback block when no traits are selected", () => {
    const generated = generateAppTheme("plain", {
      name: "Plain",
      feel: "",
      base: "arc-modern",
      traits: [],
    });
    expect(generated.css.trim().length).toBeGreaterThan(0);
    expect(validateAppThemeCss(generated.css, "plain")).toEqual({ ok: true });
  });

  it("supports every builder trait together", () => {
    const traits = [
      "Compact density",
      "Square corners",
      "Borderless chrome",
      "Uppercase labels",
      "Monospace interface",
      "Quiet transitions",
      "Custom scrollbars",
      "Glass chrome",
      "Minimal chrome",
    ];
    const generated = generateAppTheme("all-traits", {
      name: "All Traits",
      feel: "Everything on.",
      base: "arc-sonoma",
      traits,
    });
    expect(validateAppThemeCss(generated.css, "all-traits")).toEqual({ ok: true });
  });
});
