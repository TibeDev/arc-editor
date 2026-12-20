import { describe, expect, it } from "vitest";
import {
  AGENTS_TAB_KEY,
  GITHUB_TAB_KEY,
  ISSUES_TAB_KEY,
  PLUGIN_TAB_KEY,
  PLUGIN_VIEW_PREFIX,
  PREVIEW_PREFIX,
  REMOTE_TAB_KEY,
  TERMINAL_PREFIX,
} from "./constants";
import {
  classifyTabKey,
  isPanelTabKey,
  isRestorableViewTab,
  tabLabel,
} from "./tabs";

describe("tab classification", () => {
  it("classifies every tab kind", () => {
    expect(classifyTabKey("src/app.ts")).toBe("file");
    expect(classifyTabKey(`${TERMINAL_PREFIX}1`)).toBe("terminal");
    expect(classifyTabKey(GITHUB_TAB_KEY)).toBe("internal");
    expect(classifyTabKey(`${PLUGIN_VIEW_PREFIX}clock`)).toBe("plugin-view");
    expect(classifyTabKey(`${PREVIEW_PREFIX}1`)).toBe("preview");
  });

  it("marks only ink tabs as non-file panel tabs", () => {
    expect(isPanelTabKey("src/app.ts")).toBe(false);
    expect(isPanelTabKey(ISSUES_TAB_KEY)).toBe(true);
    expect(isPanelTabKey(`${PLUGIN_VIEW_PREFIX}clock`)).toBe(true);
    expect(isPanelTabKey(`${PREVIEW_PREFIX}1`)).toBe(true);
  });

  it("restores internal views and plugin views only", () => {
    expect(isRestorableViewTab(GITHUB_TAB_KEY)).toBe(true);
    expect(isRestorableViewTab(ISSUES_TAB_KEY)).toBe(true);
    expect(isRestorableViewTab(AGENTS_TAB_KEY)).toBe(true);
    expect(isRestorableViewTab(PLUGIN_TAB_KEY)).toBe(true);
    expect(isRestorableViewTab(REMOTE_TAB_KEY)).toBe(true);
    expect(isRestorableViewTab(`${PLUGIN_VIEW_PREFIX}clock`)).toBe(true);
    expect(isRestorableViewTab(`${PREVIEW_PREFIX}1`)).toBe(false);
    expect(isRestorableViewTab(`${TERMINAL_PREFIX}1`)).toBe(false);
    expect(isRestorableViewTab("src/app.ts")).toBe(false);
  });
});

describe("tabLabel", () => {
  it("uses Git for the GitHub internal key while keeping the key stable", () => {
    expect(GITHUB_TAB_KEY).toBe("internal:github");
    expect(tabLabel({ key: GITHUB_TAB_KEY })).toBe("Git");
  });

  it("falls back to dynamic labels by tab kind", () => {
    expect(
      tabLabel({
        key: `${PLUGIN_VIEW_PREFIX}clock`,
        pluginViewTitle: "Clock",
      }),
    ).toBe("Clock");
    expect(
      tabLabel({
        key: `${PREVIEW_PREFIX}1`,
        previewTitle: "localhost:3000",
      }),
    ).toBe("localhost:3000");
    expect(
      tabLabel({
        key: `${TERMINAL_PREFIX}1`,
        terminalTitle: "zsh",
        showTerminalTitle: true,
      }),
    ).toBe("zsh");
    expect(
      tabLabel({
        key: `${TERMINAL_PREFIX}1`,
        terminalTitle: "zsh",
        showTerminalTitle: false,
      }),
    ).toBe("Terminal");
    expect(tabLabel({ key: "src/app.ts", fileName: "app.ts" })).toBe("app.ts");
  });
});
