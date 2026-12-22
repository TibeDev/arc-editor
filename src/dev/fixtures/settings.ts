import { BUILTIN_THEMES, DEFAULT_SETTINGS, DEFAULT_THEME } from '../../lib/settings';
import type { AppSettings, AppTheme, ThemeDefinition } from '../../lib/settings';
import { DEFAULT_GENERATE_OPTIONS, generateThemeColors } from "../../lib/themeGenerator";

export const LIGHT_THEME: ThemeDefinition = {
  id: "preview-light",
  name: "Preview Light",
  colors: generateThemeColors({
    ...DEFAULT_GENERATE_OPTIONS,
    background: "#f6f6f4",
    accent: "#2f6fdf",
  }),
};

export type PreviewThemeId = "classic" | "modern" | "sonoma" | "light";

export const PREVIEW_THEMES: Record<PreviewThemeId, { appTheme: AppTheme; theme: ThemeDefinition }> = {
  classic: { appTheme: "arc-classic", theme: DEFAULT_THEME },
  modern: {
    appTheme: "arc-modern",
    theme: BUILTIN_THEMES.find((theme) => theme.id === "obsidian") ?? DEFAULT_THEME,
  },
  sonoma: {
    appTheme: "arc-sonoma",
    theme: BUILTIN_THEMES.find((theme) => theme.id === "obsidian") ?? DEFAULT_THEME,
  },
  light: { appTheme: "arc-modern", theme: LIGHT_THEME },
};

export function previewSettings(themeId: PreviewThemeId): AppSettings {
  const { appTheme, theme } = PREVIEW_THEMES[themeId];
  return {
    ...DEFAULT_SETTINGS,
    appTheme,
    selectedTheme: theme.id,
    agentEnabledProviderIds: ["opencode-default", "claude-default", "codex-default", "freebuff-default"],
    agentSidebarHidden: false,
  };
}

export function previewThemes(): ThemeDefinition[] {
  return [...BUILTIN_THEMES, LIGHT_THEME];
}
