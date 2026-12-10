import { describe, expect, it } from "vitest";
import { APP_THEMES, BUILTIN_THEMES } from "../settings";
import { freeAiPromptFile } from "./kit";
import {
  APP_THEME_BASES,
  APP_THEME_TRAITS,
  THEME_BASES,
  appThemeBrief,
  artifactPath,
  emptyAppThemeAnswers,
} from "./builders";

describe("builder base lists", () => {
  it("derives color theme bases from BUILTIN_THEMES", () => {
    expect(THEME_BASES).toEqual(BUILTIN_THEMES.map(({ id, name }) => ({ id, label: name })));
    expect(THEME_BASES).toHaveLength(BUILTIN_THEMES.length);
  });

  it("derives app theme bases from APP_THEMES", () => {
    expect(APP_THEME_BASES).toEqual(APP_THEMES.map(({ id, name }) => ({ id, label: name })));
  });
});

describe("app theme artifacts", () => {
  it("uses a folder artifact", () => {
    expect(artifactPath("app-theme", "square-slate")).toBe("arc-app-theme-square-slate/");
  });

  it("builds an app theme brief with isolation rules", () => {
    const answers = {
      ...emptyAppThemeAnswers(),
      name: "Square Slate",
      feel: "Compact and quiet.",
      traits: [APP_THEME_TRAITS[0], APP_THEME_TRAITS[2]],
      notes: "Keep the tree tight.",
    };
    const brief = appThemeBrief(answers, "square-slate");
    expect(brief).toContain("Target: app theme");
    expect(brief).toContain("Output folder: arc-app-theme-square-slate/");
    expect(brief).toContain(".app-theme-square-slate");
    expect(brief).toContain("var(--app-*)");
    expect(brief).toContain("never change colors");
    expect(brief).toContain(APP_THEME_TRAITS[0]);
    expect(brief).toContain("Keep the tree tight.");
  });

  it("names the free-AI prompt file", () => {
    expect(freeAiPromptFile("app-theme", "square-slate")).toBe(
      "arc-app-theme-square-slate-prompt.md",
    );
  });
});
