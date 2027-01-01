import { beforeEach, describe, expect, it, vi } from "vitest";
import { APP_SETTINGS_VERSION, DEFAULT_SETTINGS, DEFAULT_THEME, loadSettings, themeCss, validateSettings } from './settings';
import type { ThemeDefinition } from './settings';

const storage = new Map<string, string>();

beforeEach(() => {
  storage.clear();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => void storage.set(key, value),
    removeItem: (key: string) => void storage.delete(key),
    clear: () => storage.clear(),
    key: (index: number) => [...storage.keys()][index] ?? null,
    get length() {
      return storage.size;
    },
  });
});

const storeSettings = (value: unknown) =>
  storage.set("arc.settings", JSON.stringify(value));

describe("loadSettings", () => {
  it("returns defaults with empty storage", () => {
    expect(loadSettings()).toEqual(DEFAULT_SETTINGS);
    expect(DEFAULT_SETTINGS.activatePaneOnHover).toBe(true);
    expect(APP_SETTINGS_VERSION).toBe(21);
  });

  it("normalizes agent efficiency settings", () => {
    expect(DEFAULT_SETTINGS.agentLeanInstructions).toBe(true);
    expect(DEFAULT_SETTINGS.agentFreshMode).toBe("manual");
    storeSettings({
      version: 21,
      agentSideTaskModel: "  openai/gpt  ",
      agentFreshMode: "bad",
      agentFreshThreshold: 10,
      agentFreshCap: 99,
      agentTools: ["ripgrep", "", 4],
      agentOutputCompressor: "unknown",
    });
    const coerced = loadSettings();
    expect(coerced.agentSideTaskModel).toBe("  openai/gpt  ");
    expect(coerced.agentFreshMode).toBe("manual");
    expect(coerced.agentFreshThreshold).toBe(50);
    expect(coerced.agentFreshCap).toBe(20);
    expect(coerced.agentTools).toEqual(["ripgrep"]);
    expect(coerced.agentOutputCompressor).toBe("");
  });

  it("validates debug settings and defaults", () => {
    expect(DEFAULT_SETTINGS.debugAutoOpenConsole).toBe(true);
    expect(DEFAULT_SETTINGS.debugToolbarX).toBe(-1);
    expect(DEFAULT_SETTINGS.debugToolbarY).toBe(-1);
    storeSettings({ version: 16, debugAutoOpenConsole: "yes", debugToolbarX: 99999, debugToolbarY: -99999 });
    const clamped = loadSettings();
    expect(clamped.debugAutoOpenConsole).toBe(true);
    expect(clamped.debugToolbarX).toBe(10000);
    expect(clamped.debugToolbarY).toBe(-10000);
    storeSettings({ version: 16, debugAutoOpenConsole: false, debugToolbarX: 120, debugToolbarY: 80 });
    const saved = loadSettings();
    expect(saved.debugAutoOpenConsole).toBe(false);
    expect(saved.debugToolbarX).toBe(120);
    expect(saved.debugToolbarY).toBe(80);
  });

  it("migrates v14 settings with hover activation on by default", () => {
    storeSettings({ version: 14, showHiddenFiles: true });
    const migrated = loadSettings();
    expect(migrated.activatePaneOnHover).toBe(true);
    expect(migrated.showHiddenFiles).toBe(true);

    storeSettings({ version: 15, activatePaneOnHover: false });
    expect(loadSettings().activatePaneOnHover).toBe(false);
  });

  it("falls back to defaults for unreadable JSON", () => {
    storage.set("arc.settings", "{not json");
    expect(loadSettings()).toEqual(DEFAULT_SETTINGS);
  });

  it("keeps speech settings off for v12 users and rejects unknown values", () => {
    storeSettings({ version: 12, agentNotifications: false });
    const migrated = loadSettings();
    expect(migrated.agentSpeechToTextEnabled).toBe(false);
    expect(migrated.agentSpeechToTextModel).toBe("zipformer-en-live");
    expect(migrated.agentSpeechToTextActivation).toBe("push-to-talk");
    storeSettings({
      version: 13,
      agentSpeechToTextEnabled: true,
      agentSpeechToTextModel: "../evil",
      agentSpeechToTextActivation: "always",
    });
    const coerced = loadSettings();
    expect(coerced.agentSpeechToTextEnabled).toBe(true);
    expect(coerced.agentSpeechToTextModel).toBe("zipformer-en-live");
    expect(coerced.agentSpeechToTextActivation).toBe("push-to-talk");
  });

  it("maps legacy app theme ids", () => {
    storeSettings({ version: 12, appTheme: "classic" });
    expect(loadSettings().appTheme).toBe("arc-classic");
    storeSettings({ version: 12, appTheme: "t3" });
    expect(loadSettings().appTheme).toBe("arc-modern");
    storeSettings({ version: 19, appTheme: "arc-sonoma" });
    expect(loadSettings().appTheme).toBe("arc-modern");
  });

  it("maps legacy color theme ids", () => {
    storeSettings({ version: 12, selectedTheme: "t3-code" });
    expect(loadSettings().selectedTheme).toBe("obsidian");
    storeSettings({ version: 15, selectedTheme: "modern" });
    expect(loadSettings().selectedTheme).toBe("obsidian");
  });

  it("moves retired color themes to obsidian", () => {
    storeSettings({ version: 15, selectedTheme: "midnight" });
    expect(loadSettings().selectedTheme).toBe("obsidian");
    storeSettings({ version: 19, selectedTheme: "dark" });
    expect(loadSettings().selectedTheme).toBe("obsidian");
  });

  it("forces the modern app theme below version 3", () => {
    storeSettings({ version: 2, appTheme: "arc-classic" });
    expect(loadSettings().appTheme).toBe("arc-modern");
  });

  it("clamps stored numbers to their UI ranges", () => {
    storeSettings({
      version: 12,
      zoomLevel: 9,
      notificationDuration: 0,
      fontSize: 100,
      lineHeight: 0,
      terminalFontSize: 1,
      terminalScrollback: 1,
      terminalPadding: 100,
      editorBackgroundBlur: 99,
      agentSidebarWidth: 999,
      sidebarWidth: 1,
    });
    const settings = loadSettings();
    expect(settings.zoomLevel).toBe(2);
    expect(settings.notificationDuration).toBe(1);
    expect(settings.fontSize).toBe(32);
    expect(settings.lineHeight).toBe(1.2);
    expect(settings.terminalFontSize).toBe(10);
    expect(settings.terminalScrollback).toBe(500);
    expect(settings.terminalPadding).toBe(24);
    expect(settings.editorBackgroundBlur).toBe(40);
    expect(settings.agentSidebarWidth).toBe(520);
    expect(settings.sidebarWidth).toBe(140);
  });

  it("maps the legacy beta update channel to nightly", () => {
    storeSettings({ version: 18, updateChannel: "beta" });
    expect(loadSettings().updateChannel).toBe("nightly");
    expect(validateSettings({ ...DEFAULT_SETTINGS, updateChannel: "beta" }).updateChannel).toBe("nightly");
  });

  it("rejects unknown union values and keeps valid ones", () => {
    storeSettings({
      version: 12,
      updateChannel: "canary",
      terminalCursorStyle: "beam",
      agentOpenInEditor: "emacs",
      tabSize: 3,
    });
    const settings = loadSettings();
    expect(settings.updateChannel).toBe(DEFAULT_SETTINGS.updateChannel);
    expect(settings.terminalCursorStyle).toBe(DEFAULT_SETTINGS.terminalCursorStyle);
    expect(settings.agentOpenInEditor).toBe(DEFAULT_SETTINGS.agentOpenInEditor);
    expect(settings.tabSize).toBe(DEFAULT_SETTINGS.tabSize);
  });

  it("coerces wrong types and keeps non-empty provider ids", () => {
    storeSettings({
      version: 15,
      activatePaneOnHover: "yes",
      fontSize: "14",
      wordWrap: "yes",
      terminalFontFamily: 42,
      agentEnabledProviderIds: ["a", 3, "", "b"],
      agentHiddenModelIds: ["provider/model", 7, "", "other/model"],
      agentHtmlRenderData: "yes",
      agentSidebarWidth: "300",
      editorBackgroundImage: null,
      appTheme: "not a valid theme id",
    });
    const settings = loadSettings();
    expect(settings.activatePaneOnHover).toBe(DEFAULT_SETTINGS.activatePaneOnHover);
    expect(settings.fontSize).toBe(DEFAULT_SETTINGS.fontSize);
    expect(settings.wordWrap).toBe(DEFAULT_SETTINGS.wordWrap);
    expect(settings.terminalFontFamily).toBe(DEFAULT_SETTINGS.terminalFontFamily);
    expect(settings.agentEnabledProviderIds).toEqual(["a", "b"]);
    expect(settings.agentHiddenModelIds).toEqual(["provider/model", "other/model"]);
    expect(settings.agentHtmlRenderData).toBe(DEFAULT_SETTINGS.agentHtmlRenderData);
    expect(settings.agentSidebarWidth).toBe(DEFAULT_SETTINGS.agentSidebarWidth);
    expect(settings.editorBackgroundImage).toBe("");
    expect(settings.appTheme).toBe(DEFAULT_SETTINGS.appTheme);
  });

  it("drops retired fields", () => {
    storeSettings({
      version: 12,
      frameRateMode: "limited",
      frameRateLimit: 60,
      panelZoom: 2,
      agentCli: "claude",
      agentCommand: "x",
      themeTransitionEnabled: false,
    });
    const settings = loadSettings() as Record<string, unknown>;
    expect(settings.frameRateMode).toBeUndefined();
    expect(settings.frameRateLimit).toBeUndefined();
    expect(settings.panelZoom).toBeUndefined();
    expect(settings.agentCli).toBeUndefined();
    expect(settings.agentCommand).toBeUndefined();
    expect(settings.themeTransitionEnabled).toBeUndefined();
    expect(validateSettings({ ...DEFAULT_SETTINGS, themeTransitionEnabled: false })).toEqual(DEFAULT_SETTINGS);
  });

  it("truncates over-long strings", () => {
    storeSettings({ version: 12, terminalSelectionColor: "x".repeat(600) });
    expect(loadSettings().terminalSelectionColor).toHaveLength(64);
  });
});

describe("themeCss", () => {
  it("emits canonical app tokens and legacy aliases once", () => {
    const css = themeCss(DEFAULT_THEME, DEFAULT_SETTINGS);
    expect(css).toContain(`--app-accent:${DEFAULT_THEME.colors.accent}`);
    expect(css).toContain(`--app-canvas:${DEFAULT_THEME.colors.background}`);
    expect(css).toContain(`--app-success:${DEFAULT_THEME.colors.success ?? DEFAULT_THEME.colors.string}`);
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

  it("emits opaque surfaces, a fixed overlay, and background controls", () => {
    const css = themeCss(DEFAULT_THEME, DEFAULT_SETTINGS);
    expect(css).toContain("--app-overlay:rgba(0,0,0,0.55)");
    expect(css).toContain(`--app-chrome:${DEFAULT_THEME.colors.background}`);
    expect(css).toContain("--editor-background-opacity:");
    expect(css).toContain("--editor-background-blur:6px");
    expect(css).not.toContain("--glass-");
    expect(css).not.toContain("--editor-glass");
    expect(css).not.toContain(":root {");
  });

  it("keeps the app background active whenever an image is set", () => {
    const css = themeCss(DEFAULT_THEME, { ...DEFAULT_SETTINGS, editorBackgroundImage: "/tmp/bg.png" });
    expect(css).toContain(`.editor-pane { background:transparent; color:${DEFAULT_THEME.colors.text}; }`);
    expect(css).toContain(`--app-chrome:${DEFAULT_THEME.colors.background}`);
  });
});
