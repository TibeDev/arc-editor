import { afterEach, describe, expect, it } from "vitest";
import {
  APP_THEME_ID_PATTERN,
  normalizeAppThemeDefinition,
  scopeAppThemeCssForPreview,
  setAppThemeRegistry,
  validateAppThemeCss,
} from "./appThemes";
import { APP_THEMES, appThemeDefinition } from "./settings";

const manifest = {
  id: "square-slate",
  name: "Square Slate",
  description: "Compact, square controls with quiet chrome.",
  tags: ["Compact", "Square", "Quiet"],
  interfaceFont: "",
  editorFont: "",
  terminalFont: "",
};

describe("normalizeAppThemeDefinition", () => {
  it("accepts a valid manifest and scoped CSS", () => {
    const css = ".app-theme-square-slate .tree-row { height: 24px; }";
    expect(normalizeAppThemeDefinition(manifest, css)).toEqual({
      ...manifest,
      defaultColorTheme: "",
      source: "custom",
      css,
    });
  });

  it("rejects an invalid id", () => {
    expect(normalizeAppThemeDefinition({ ...manifest, id: "Square Slate" }, "")).toBeNull();
    expect(APP_THEME_ID_PATTERN.test("square-slate")).toBe(true);
  });

  it("rejects more than three tags, long tags, and unsafe fonts", () => {
    expect(
      normalizeAppThemeDefinition({ ...manifest, tags: ["a", "b", "c", "d"] }, ""),
    ).toBeNull();
    expect(
      normalizeAppThemeDefinition({ ...manifest, tags: ["x".repeat(33)] }, ""),
    ).toBeNull();
    expect(
      normalizeAppThemeDefinition({ ...manifest, interfaceFont: "Inter; color: red" }, ""),
    ).toBeNull();
  });

  it("omits an empty css field", () => {
    expect(normalizeAppThemeDefinition(manifest, "   ")?.css).toBeUndefined();
  });
});

describe("validateAppThemeCss", () => {
  const id = "square-slate";

  it("accepts scoped tokens, color-mix, shadows, and media queries", () => {
    const css = `
      .app-theme-square-slate {
        --radius-xs: 0px;
        --space-sm: 6px;
        --titlebar-height: 28px;
      }
      .app-theme-square-slate .tree-row {
        height: 24px;
        border-radius: 0;
      }
      .app-theme-square-slate ::-webkit-scrollbar-thumb {
        background: color-mix(in srgb, var(--app-muted) 45%, transparent);
      }
      .app-theme-square-slate .action-button {
        box-shadow: 0 0 0 1px var(--app-highlight);
      }
      .app-theme-square-slate.app-shell {
        font-size: var(--font-lg);
      }
      .app-theme-square-slate .tree-row {
        background-size: cover;
        background-position: center;
      }
      @media (prefers-reduced-motion: reduce) {
        .app-theme-square-slate button {
          transition: none;
        }
      }
    `;
    expect(validateAppThemeCss(css, id)).toEqual({ ok: true });
  });

  it("rejects an unscoped selector", () => {
    const result = validateAppThemeCss(".tree-row { height: 24px; }", id);
    expect(result.ok).toBe(false);
  });

  it("rejects a selector that only shares the id prefix", () => {
    const result = validateAppThemeCss(".app-theme-square-slatex .tree-row { height: 24px; }", id);
    expect(result.ok).toBe(false);
  });

  it.each([
    ["hex", ".app-theme-square-slate { color: #fff; }"],
    ["rgb", ".app-theme-square-slate { color: rgb(1 2 3); }"],
    ["hsl", ".app-theme-square-slate { color: hsl(0 0% 0%); }"],
    ["named", ".app-theme-square-slate { color: red; }"],
  ])("rejects a %s literal color", (_name, css) => {
    expect(validateAppThemeCss(css, id).ok).toBe(false);
  });

  it.each([
    [".app-theme-square-slate { border: 1px solid red; }"],
    [".app-theme-square-slate { box-shadow: 0 0 0 1px var(--app-highlight), 0 0 0 2px red; }"],
    [".app-theme-square-slate { background: color-mix(in srgb, red 60%, transparent); }"],
    [".app-theme-square-slate { color: var(--app-text, red); }"],
    [".app-theme-square-slate { color: ButtonText; }"],
  ])("rejects a named color mixed with allowed values: %s", (css) => {
    expect(validateAppThemeCss(css, id).ok).toBe(false);
  });

  it("accepts non-color background properties and quoted color words", () => {
    const css = `
      .app-theme-square-slate {
        background-size: cover;
        background-position: center;
        font-family: "Red Hat Display";
        content: "/* not a comment */ { red }";
      }
    `;
    expect(validateAppThemeCss(css, id)).toEqual({ ok: true });
  });

  it("rejects an unscoped selector inside @media and @supports", () => {
    expect(
      validateAppThemeCss("@media (prefers-reduced-motion: reduce) { .tree-row { height: 24px; } }", id)
        .ok,
    ).toBe(false);
    expect(
      validateAppThemeCss("@supports (display: grid) { .tree-row { height: 24px; } }", id).ok,
    ).toBe(false);
  });

  it("rejects CSS escapes outside strings", () => {
    expect(
      validateAppThemeCss(".app-theme-square-slate { background-image: \\75rl(x.png); }", id).ok,
    ).toBe(false);
    expect(validateAppThemeCss("@\\69mport \"x.css\";", id).ok).toBe(false);
    expect(
      validateAppThemeCss('.app-theme-square-slate { content: "\\2014"; }', id).ok,
    ).toBe(true);
  });

  it.each([
    [".app-theme-square-slate { --app-accent: red; }"],
    [".app-theme-square-slate { --text: #fff; }"],
    [".app-theme-square-slate { --bg: #000; }"],
  ])("rejects a canonical color token assignment: %s", (css) => {
    expect(validateAppThemeCss(css, id).ok).toBe(false);
  });

  it("rejects @import and url(", () => {
    expect(validateAppThemeCss('@import "x.css";', id).ok).toBe(false);
    expect(
      validateAppThemeCss(".app-theme-square-slate { background-image: url(x.png); }", id).ok,
    ).toBe(false);
  });

  it("rejects @font-face and unknown at-rules", () => {
    expect(
      validateAppThemeCss(
        ".app-theme-square-slate { color: var(--app-text); } @font-face { font-family: x; }",
        id,
      ).ok,
    ).toBe(false);
    expect(
      validateAppThemeCss("@keyframes spin { to { transform: rotate(1turn); } }", id).ok,
    ).toBe(false);
    expect(validateAppThemeCss("@layer base;", id).ok).toBe(false);
  });
});

describe("scopeAppThemeCssForPreview", () => {
  it("prefixes selectors and adds the preview class to the theme root", () => {
    const css = `
      .app-theme-square-slate .tree-row { height: 24px; }
      .app-theme-square-slate.app-shell { font-size: var(--font-lg); }
      @media (prefers-reduced-motion: reduce) {
        .app-theme-square-slate button { transition: none; }
      }
    `;
    const scoped = scopeAppThemeCssForPreview(css, "square-slate");
    expect(scoped).toContain(
      ".theme-choice .app-theme-card-preview.app-theme-square-slate .tree-row{ height: 24px; }",
    );
    expect(scoped).toContain(
      ".theme-choice .app-theme-card-preview.app-theme-square-slate.app-shell{ font-size: var(--font-lg); }",
    );
    expect(scoped).toContain("@media (prefers-reduced-motion: reduce) {");
    expect(scoped).toContain(
      ".theme-choice .app-theme-card-preview.app-theme-square-slate button{ transition: none; }",
    );
  });
});

describe("appThemeDefinition registry", () => {
  afterEach(() => setAppThemeRegistry([]));

  it("looks in the registry before the built-ins", () => {
    const custom = {
      ...APP_THEMES[0],
      id: "square-slate",
      name: "Square Slate",
      source: "custom" as const,
    };
    setAppThemeRegistry([...APP_THEMES, custom]);
    expect(appThemeDefinition("square-slate").name).toBe("Square Slate");
    expect(appThemeDefinition("arc-classic").name).toBe("Arc Classic");
  });
});
