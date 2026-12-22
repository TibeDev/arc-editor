
export type UpdateChannel = "stable" | "beta";

export type AppTheme = string;

export const APP_THEME_ID_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export type AppThemeDefinition = {
  id: string;
  name: string;
  description: string;
  tags: string[];
  interfaceFont: string;
  editorFont: string;
  terminalFont: string;
  defaultColorTheme: string;
  source: "builtin" | "custom";
  css?: string;
};

const UI_FONT_STACK =
  '"Allo", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
const CODE_FONT_STACK =
  '"JetBrains Mono", ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace';

export const APP_THEMES: AppThemeDefinition[] = [
  {
    id: "arc-modern",
    name: "Arc Modern",
    description: "Linear-inspired chrome with soft radii and quiet depth.",
    tags: ["Fluid", "Rounded", "Glass chrome"],
    interfaceFont: UI_FONT_STACK,
    editorFont: CODE_FONT_STACK,
    terminalFont: CODE_FONT_STACK,
    defaultColorTheme: "obsidian",
    source: "builtin",
  },
  {
    id: "arc-sonoma",
    name: "Arc Sonoma",
    description: "Floating panels, continuous corners, and borderless depth.",
    tags: ["Squircle", "Floating panels", "Borderless"],
    interfaceFont: UI_FONT_STACK,
    editorFont: CODE_FONT_STACK,
    terminalFont: CODE_FONT_STACK,
    defaultColorTheme: "obsidian",
    source: "builtin",
  },
  {
    id: "arc-classic",
    name: "Arc Classic",
    description: "The default Arc layout with flat chrome and tight spacing.",
    tags: ["Dense", "Square", "Minimal chrome"],
    interfaceFont: UI_FONT_STACK,
    editorFont: CODE_FONT_STACK,
    terminalFont: CODE_FONT_STACK,
    defaultColorTheme: "dark",
    source: "builtin",
  },
];

const appThemeRegistry: AppThemeDefinition[] = [];

export function setAppThemeRegistry(themes: AppThemeDefinition[]): void {
  appThemeRegistry.splice(0, appThemeRegistry.length, ...themes);
}

export type AppSettings = {
  prettierOnSave: boolean;
  lineNumbers: boolean;
  indentGuides: boolean;
  activeLine: boolean;
  wordWrap: boolean;
  autoCloseBrackets: boolean;
  bracketMatching: boolean;
  autocomplete: boolean;
  autoIndent: boolean;
  showHiddenFiles: boolean;
  sidebarWidth: number;
  resizeSmoothness: number;
  activatePaneOnHover: boolean;
  notificationsEnabled: boolean;
  notificationAutoDismiss: boolean;
  notificationDuration: number;
  terminalFontFamily: string;
  terminalFontSize: number;
  terminalCursorStyle: "block" | "underline" | "bar";
  terminalScrollback: number;
  terminalPadding: number;
  terminalSelectionColor: string;
  terminalShowTitle: boolean;
  interfaceFontFamily: string;
  fontFamily: string;
  fontSize: number;
  lineHeight: number;
  tabSize: number;
  zoomLevel: number;
  selectedTheme: string;
  appTheme: AppTheme;
  titleBarEnabled: boolean;
  editorGlassEnabled: boolean;
  nativeBackgroundBlurEnabled: boolean;
  themeTransitionEnabled: boolean;
  editorGlassTransparency: number;
  editorBackgroundImage: string;
  editorBackgroundTransparency: number;
  editorBackgroundBlur: number;
  glassAppTransparency: number;
  glassSidebarTransparency: number;
  glassTabsTransparency: number;
  glassTerminalTransparency: number;
  glassFloatingTransparency: number;
  glassSettingsTransparency: number;
  glassControlsTransparency: number;
  updateChannel: UpdateChannel;
  autoCheckUpdates: boolean;
  autoInstallUpdates: boolean;
  agentEnabledProviderIds: string[];
  agentHiddenModelIds: string[];
  agentSidebarWidth: number;
  agentSidebarHidden: boolean;
  agentOpenInEditor: "arc" | "vscode" | "cursor" | "zed";
  agentConfirmDirtyFiles: boolean;
  agentNotifications: boolean;
  agentSpeechToTextEnabled: boolean;
  agentSpeechToTextModel: SpeechToTextModelId;
  agentSpeechToTextActivation: SpeechToTextActivation;
  agentSpeechToTextShortcut: string;
  closeToTray: boolean;
  debugAutoOpenConsole: boolean;
  debugToolbarX: number;
  debugToolbarY: number;
};

export const STT_MODEL_IDS = ["zipformer-20m-live", "zipformer-en-live", "whisper-tiny-en", "whisper-small-en", "whisper-medium-en", "whisper-large-v3"] as const;
export type SpeechToTextModelId = (typeof STT_MODEL_IDS)[number];
export type SpeechToTextActivation = "push-to-talk" | "toggle";

export const APP_SETTINGS_VERSION = 16;

const GLASS_BLUR = 18;

export type ThemeColors = {
  background: string;
  sidebar: string;
  editor: string;
  raised: string;
  border: string;
  text: string;
  secondaryText: string;
  muted: string;
  selected: string;
  hover: string;
  lineNumber: string;
  activeLine: string;
  cursor: string;
  selection: string;
  indentGuide: string;
  keyword: string;
  control: string;
  string: string;
  number: string;
  function: string;
  type: string;
  property: string;
  tag: string;
  attribute: string;
  comment: string;
  operator: string;
  meta: string;
  invalid: string;
  invalidBackground: string;
  accent: string;
  accentStrong?: string;
  accentText: string;
  highlight?: string;
  input: string;
  warning: string;
  error: string;
  success?: string;
};

export type ThemeDefinition = { id: string; name: string; colors: ThemeColors };

/** Shared bounds for stored settings and the controls that edit them. */
export const SETTINGS_LIMITS = {
  zoomLevel: { min: 0.5, max: 2, step: 0.05 },
  fontSize: { min: 8, max: 32, step: 1 },
  lineHeight: { min: 1.2, max: 2.2, step: 0.1 },
  terminalFontSize: { min: 10, max: 24, step: 1 },
  terminalScrollback: { min: 500, max: 5000, step: 500 },
  terminalPadding: { min: 0, max: 24, step: 2 },
  editorBackgroundBlur: { min: 0, max: 40, step: 1 },
  transparency: { min: 0, max: 100, step: 1 },
  notificationDuration: { min: 1, max: 30, step: 1 },
  sidebarWidth: { min: 140, max: 480 },
  resizeSmoothness: { min: 0, max: 100, step: 5 },
  agentSidebarWidth: { min: 200, max: 520 },
  debugToolbar: { min: -10000, max: 10000 },
} as const;

export const TAB_SIZES = [2, 4, 8] as const;

type SettingRule =
  | { kind: "bool" }
  | { kind: "num"; min: number; max: number }
  | { kind: "oneOf"; values: readonly (string | number)[] }
  | { kind: "str"; max: number }
  | { kind: "strArray" };

const bool = (): SettingRule => ({ kind: "bool" });
const num = (min: number, max: number): SettingRule => ({ kind: "num", min, max });
const oneOf = (values: readonly (string | number)[]): SettingRule => ({ kind: "oneOf", values });
const str = (max: number): SettingRule => ({ kind: "str", max });
const strArray = (): SettingRule => ({ kind: "strArray" });

/** One rule per stored field. Keep this in sync with `AppSettings`. */
const SETTING_RULES: Record<keyof AppSettings, SettingRule> = {
  prettierOnSave: bool(),
  lineNumbers: bool(),
  indentGuides: bool(),
  activeLine: bool(),
  wordWrap: bool(),
  autoCloseBrackets: bool(),
  bracketMatching: bool(),
  autocomplete: bool(),
  autoIndent: bool(),
  showHiddenFiles: bool(),
  sidebarWidth: num(SETTINGS_LIMITS.sidebarWidth.min, SETTINGS_LIMITS.sidebarWidth.max),
  resizeSmoothness: num(SETTINGS_LIMITS.resizeSmoothness.min, SETTINGS_LIMITS.resizeSmoothness.max),
  activatePaneOnHover: bool(),
  notificationsEnabled: bool(),
  notificationAutoDismiss: bool(),
  notificationDuration: num(SETTINGS_LIMITS.notificationDuration.min, SETTINGS_LIMITS.notificationDuration.max),
  terminalFontFamily: str(200),
  terminalFontSize: num(SETTINGS_LIMITS.terminalFontSize.min, SETTINGS_LIMITS.terminalFontSize.max),
  terminalCursorStyle: oneOf(["block", "underline", "bar"]),
  terminalScrollback: num(SETTINGS_LIMITS.terminalScrollback.min, SETTINGS_LIMITS.terminalScrollback.max),
  terminalPadding: num(SETTINGS_LIMITS.terminalPadding.min, SETTINGS_LIMITS.terminalPadding.max),
  terminalSelectionColor: str(64),
  terminalShowTitle: bool(),
  interfaceFontFamily: str(200),
  fontFamily: str(200),
  fontSize: num(SETTINGS_LIMITS.fontSize.min, SETTINGS_LIMITS.fontSize.max),
  lineHeight: num(SETTINGS_LIMITS.lineHeight.min, SETTINGS_LIMITS.lineHeight.max),
  tabSize: oneOf(TAB_SIZES),
  zoomLevel: num(SETTINGS_LIMITS.zoomLevel.min, SETTINGS_LIMITS.zoomLevel.max),
  selectedTheme: str(120),
  appTheme: str(120),
  titleBarEnabled: bool(),
  editorGlassEnabled: bool(),
  nativeBackgroundBlurEnabled: bool(),
  themeTransitionEnabled: bool(),
  editorGlassTransparency: num(SETTINGS_LIMITS.transparency.min, SETTINGS_LIMITS.transparency.max),
  editorBackgroundImage: str(4096),
  editorBackgroundTransparency: num(SETTINGS_LIMITS.transparency.min, SETTINGS_LIMITS.transparency.max),
  editorBackgroundBlur: num(SETTINGS_LIMITS.editorBackgroundBlur.min, SETTINGS_LIMITS.editorBackgroundBlur.max),
  glassAppTransparency: num(SETTINGS_LIMITS.transparency.min, SETTINGS_LIMITS.transparency.max),
  glassSidebarTransparency: num(SETTINGS_LIMITS.transparency.min, SETTINGS_LIMITS.transparency.max),
  glassTabsTransparency: num(SETTINGS_LIMITS.transparency.min, SETTINGS_LIMITS.transparency.max),
  glassTerminalTransparency: num(SETTINGS_LIMITS.transparency.min, SETTINGS_LIMITS.transparency.max),
  glassFloatingTransparency: num(SETTINGS_LIMITS.transparency.min, SETTINGS_LIMITS.transparency.max),
  glassSettingsTransparency: num(SETTINGS_LIMITS.transparency.min, SETTINGS_LIMITS.transparency.max),
  glassControlsTransparency: num(SETTINGS_LIMITS.transparency.min, SETTINGS_LIMITS.transparency.max),
  updateChannel: oneOf(["stable", "beta"]),
  autoCheckUpdates: bool(),
  autoInstallUpdates: bool(),
  agentEnabledProviderIds: strArray(),
  agentHiddenModelIds: strArray(),
  agentSidebarWidth: num(SETTINGS_LIMITS.agentSidebarWidth.min, SETTINGS_LIMITS.agentSidebarWidth.max),
  agentSidebarHidden: bool(),
  agentOpenInEditor: oneOf(["arc", "vscode", "cursor", "zed"]),
  agentConfirmDirtyFiles: bool(),
  agentNotifications: bool(),
  agentSpeechToTextEnabled: bool(),
  agentSpeechToTextModel: oneOf(STT_MODEL_IDS),
  agentSpeechToTextActivation: oneOf(["push-to-talk", "toggle"]),
  agentSpeechToTextShortcut: str(64),
  closeToTray: bool(),
  debugAutoOpenConsole: bool(),
  debugToolbarX: num(SETTINGS_LIMITS.debugToolbar.min, SETTINGS_LIMITS.debugToolbar.max),
  debugToolbarY: num(SETTINGS_LIMITS.debugToolbar.min, SETTINGS_LIMITS.debugToolbar.max),
};

export const DEFAULT_SETTINGS: AppSettings = {
  prettierOnSave: true,
  lineNumbers: true,
  indentGuides: true,
  activeLine: true,
  wordWrap: false,
  autoCloseBrackets: true,
  bracketMatching: true,
  autocomplete: true,
  autoIndent: true,
  showHiddenFiles: false,
  sidebarWidth: 244,
  resizeSmoothness: 30,
  activatePaneOnHover: true,
  notificationsEnabled: true,
  notificationAutoDismiss: true,
  notificationDuration: 6,
  terminalFontFamily: "",
  terminalFontSize: 12,
  terminalCursorStyle: "block",
  terminalScrollback: 1000,
  terminalPadding: 8,
  terminalSelectionColor: "",
  terminalShowTitle: true,
  interfaceFontFamily: "",
  fontFamily: "",
  fontSize: 13,
  lineHeight: 1.7,
  tabSize: 2,
  zoomLevel: 1,
  selectedTheme: "dark",
  appTheme: "arc-modern",
  titleBarEnabled: true,
  editorGlassEnabled: true,
  nativeBackgroundBlurEnabled: true,
  themeTransitionEnabled: true,
  editorGlassTransparency: 100,
  editorBackgroundImage: "",
  editorBackgroundTransparency: 55,
  editorBackgroundBlur: 6,
  glassAppTransparency: 20,
  glassSidebarTransparency: 100,
  glassTabsTransparency: 100,
  glassTerminalTransparency: 100,
  glassFloatingTransparency: 100,
  glassSettingsTransparency: 12,
  glassControlsTransparency: 100,
  updateChannel: "stable",
  autoCheckUpdates: true,
  autoInstallUpdates: false,
  agentEnabledProviderIds: ["opencode-default"],
  agentHiddenModelIds: [],
  agentSidebarWidth: 258,
  agentOpenInEditor: "arc",
  agentSidebarHidden: false,
  agentConfirmDirtyFiles: true,
  agentNotifications: true,
  agentSpeechToTextEnabled: false,
  agentSpeechToTextModel: "zipformer-en-live",
  agentSpeechToTextActivation: "push-to-talk",
  agentSpeechToTextShortcut: "",
  closeToTray: true,
  debugAutoOpenConsole: true,
  debugToolbarX: -1,
  debugToolbarY: -1,
};

export function appThemeDefinition(id: AppTheme): AppThemeDefinition {
  return appThemeRegistry.find((theme) => theme.id === id)
    ?? APP_THEMES.find((theme) => theme.id === id)
    ?? APP_THEMES[0];
}

export function resolveInterfaceFont(settings: Pick<AppSettings, "interfaceFontFamily" | "appTheme">): string {
  return settings.interfaceFontFamily.trim() || appThemeDefinition(settings.appTheme).interfaceFont;
}

export function resolveEditorFont(settings: Pick<AppSettings, "fontFamily" | "appTheme">): string {
  return settings.fontFamily.trim() || appThemeDefinition(settings.appTheme).editorFont;
}

export function resolveTerminalFont(settings: Pick<AppSettings, "terminalFontFamily" | "appTheme">): string {
  return settings.terminalFontFamily.trim() || appThemeDefinition(settings.appTheme).terminalFont;
}

export const DEFAULT_THEME: ThemeDefinition = {
  id: "dark",
  name: "Dark",
  colors: {
    background: "#0b0d10",
    sidebar: "#111316",
    editor: "#0b0d10",
    raised: "#17191c",
    border: "#2f3134",
    text: "#d2d5da",
    secondaryText: "#b6bbc3",
    muted: "#949ca8",
    selected: "#212326",
    hover: "#17191c",
    lineNumber: "#7b828d",
    activeLine: "#d2d5da0d",
    cursor: "#d2d5da",
    selection: "#94bfc766",
    indentGuide: "#2f3134",
    keyword: "#9690df",
    control: "#dfbd90",
    string: "#df90c5",
    number: "#90abdf",
    function: "#90d3df",
    type: "#df9690",
    tag: "#dfd190",
    attribute: "#df90d3",
    meta: "#df909e",
    property: "#a0c8cf",
    comment: "#76a8b1",
    operator: "#d2d5da",
    invalid: "#111315",
    invalidBackground: "#e48981",
    accent: "#94bfc7",
    accentStrong: "#afcfd5",
    accentText: "#111315",
    highlight: "#d2d5da14",
    input: "#17191c",
    warning: "#e4bb81",
    error: "#e48981",
    success: "#81e4aa",
  },
};

const OBSIDIAN_THEME: ThemeDefinition = {
  id: "obsidian",
  name: "Obsidian",
  colors: {
    background: "#08090a",
    sidebar: "#0e0f11",
    editor: "#08090a",
    raised: "#0f1011",
    border: "#23252a",
    text: "#f7f8f8",
    secondaryText: "#d0d6e0",
    muted: "#9aa0a9",
    selected: "#232326",
    hover: "#141516",
    lineNumber: "#62666d",
    activeLine: "#ffffff06",
    cursor: "#f7f8f8",
    selection: "#5e6ad240",
    indentGuide: "#2b2c30",
    keyword: "#c792ea",
    control: "#eb5757",
    string: "#a5d6a7",
    number: "#f0bf00",
    function: "#8a94ec",
    type: "#7a7fad",
    property: "#d0d6e0",
    tag: "#eb5757",
    attribute: "#a5d6a7",
    comment: "#9aa0a9",
    operator: "#9aa0a9",
    meta: "#8a94ec",
    invalid: "#ffffff",
    invalidBackground: "#eb5757",
    accent: "#5e6ad2",
    accentStrong: "#8a94ec",
    accentText: "#ffffff",
    highlight: "rgb(255 255 255 / 0.08)",
    input: "#1c1c1f",
    warning: "#f0bf00",
    error: "#eb5757",
  },
};

const DAYBREAK_THEME: ThemeDefinition = {
  id: "daybreak",
  name: "Daybreak",
  colors: {
    background: "#f4f7f8",
    sidebar: "#eef2f3",
    editor: "#f7f9fa",
    raised: "#e7ecee",
    border: "#cbd4d8",
    text: "#1a2226",
    secondaryText: "#3e4a50",
    muted: "#556169",
    selected: "#d8e2e5",
    hover: "#e6ecee",
    lineNumber: "#68767e",
    activeLine: "#1a22260d",
    cursor: "#1a2226",
    selection: "#94bfc766",
    indentGuide: "#d2dadd",
    keyword: "#635db8",
    control: "#a25a2a",
    string: "#a83f80",
    number: "#3b62b8",
    function: "#1f7585",
    type: "#a84d44",
    property: "#26707c",
    tag: "#806800",
    attribute: "#a83f90",
    comment: "#406f79",
    operator: "#1a2226",
    meta: "#a83f55",
    invalid: "#f7f9fa",
    invalidBackground: "#b83f36",
    accent: "#2b7784",
    accentStrong: "#246873",
    accentText: "#f7f9fa",
    highlight: "#94bfc722",
    input: "#e7ecee",
    warning: "#805300",
    error: "#b33a32",
    success: "#1d7549",
  },
};

export const BUILTIN_THEMES: ThemeDefinition[] = [
  DEFAULT_THEME,
  OBSIDIAN_THEME,
  DAYBREAK_THEME,
];

export const THEME_COLOR_GROUPS: { name: string; keys: (keyof ThemeColors)[] }[] = [
  { name: "Interface", keys: ["background", "sidebar", "editor", "raised", "border", "text", "secondaryText", "muted", "selected", "hover"] },
  { name: "Editor", keys: ["lineNumber", "activeLine", "cursor", "selection", "highlight", "indentGuide"] },
  { name: "Semantic", keys: ["accent", "accentStrong", "accentText", "input", "warning", "error", "success"] },
  { name: "Syntax", keys: ["keyword", "control", "string", "number", "function", "type", "property", "tag", "attribute", "comment", "operator", "meta", "invalid", "invalidBackground"] },
];

export function migrateStorageNamespace(): void {
  const marker = "arc.migratedGlasswingStorage";
  try {
    if (localStorage.getItem(marker) === "true") return;
    for (const key of Object.keys(localStorage)) {
      if (!key.startsWith("glasswing.")) continue;
      const arcKey = `arc.${key.slice("glasswing.".length)}`;
      if (localStorage.getItem(arcKey) === null) {
        const value = localStorage.getItem(key);
        if (value !== null) localStorage.setItem(arcKey, value);
      }
    }
    localStorage.setItem(marker, "true");
  } catch {
    // Keep legacy data intact if browser storage is unavailable or full.
  }
}

type StoredSettings = Partial<AppSettings> & {
  version?: number;
  editorGlassSaturation?: unknown;
  frameRateMode?: unknown;
  frameRateLimit?: unknown;
  panelZoom?: unknown;
};

/** Rename legacy ids and drop retired fields before validation. */
function migrateSettings(stored: StoredSettings): Partial<AppSettings> {
  const saved: StoredSettings = { ...stored };
  delete saved.version;
  delete saved.editorGlassSaturation;
  delete saved.frameRateMode;
  delete saved.frameRateLimit;
  delete saved.panelZoom;
  if (saved.appTheme === "classic") saved.appTheme = "arc-classic";
  else if (saved.appTheme === "modern" || saved.appTheme === "t3") saved.appTheme = "arc-modern";
  if (saved.selectedTheme === "t3-code" || saved.selectedTheme === "modern") saved.selectedTheme = "obsidian";
  if (saved.selectedTheme === "midnight") saved.selectedTheme = "dark";
  return saved;
}

function coerceSetting(rule: SettingRule, value: unknown, fallback: unknown): unknown {
  switch (rule.kind) {
    case "bool":
      return typeof value === "boolean" ? value : fallback;
    case "num":
      return typeof value === "number" && Number.isFinite(value)
        ? Math.min(rule.max, Math.max(rule.min, value))
        : fallback;
    case "oneOf":
      return rule.values.includes(value as string | number) ? value : fallback;
    case "str":
      return typeof value === "string" ? value.slice(0, rule.max) : fallback;
    case "strArray":
      return Array.isArray(value)
        ? value.filter((item): item is string => typeof item === "string" && Boolean(item))
        : fallback;
  }
}

export function loadSettings(): AppSettings {
  try {
    const stored = JSON.parse(localStorage.getItem("arc.settings") ?? "null") as StoredSettings | null;
    if (!stored || typeof stored !== "object") return DEFAULT_SETTINGS;
    const saved = migrateSettings(stored);
    const settings = { ...DEFAULT_SETTINGS };
    for (const key of Object.keys(SETTING_RULES) as (keyof AppSettings)[]) {
      Object.assign(settings, {
        [key]: coerceSetting(
          SETTING_RULES[key],
          saved[key],
          DEFAULT_SETTINGS[key],
        ),
      });
    }
    if ((stored.version ?? 0) < 3) {
      settings.appTheme = "arc-modern";
    }
    if ((stored.version ?? 0) < 1 && stored.glassAppTransparency === 100) {
      settings.glassAppTransparency = DEFAULT_SETTINGS.glassAppTransparency;
    }
    if (!APP_THEME_ID_PATTERN.test(settings.appTheme)) {
      settings.appTheme = DEFAULT_SETTINGS.appTheme;
    }
    return settings;
  } catch {
    return DEFAULT_SETTINGS;
  }
}

function isHex(color: unknown): color is string {
  return typeof color === "string" && /^#[\da-f]{6}(?:[\da-f]{2})?$/i.test(color);
}

export function normalizeThemeDefinition(value: unknown): ThemeDefinition | null {
  if (!value || typeof value !== "object") return null;
  const theme = value as Partial<ThemeDefinition>;
  const colors = theme.colors as Record<string, unknown> | undefined;
  if (
    typeof theme.id !== "string" ||
    !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(theme.id) ||
    typeof theme.name !== "string" ||
    !colors ||
    typeof colors !== "object"
  ) {
    return null;
  }
  const core: (keyof ThemeColors)[] = [
    "background",
    "editor",
    "text",
    "border",
    "sidebar",
    "raised",
    "muted",
    "secondaryText",
    "selected",
    "hover",
  ];
  if (!core.every((key) => typeof colors[key] === "string")) return null;
  const merged = { ...DEFAULT_THEME.colors };
  const derived: Partial<Record<keyof ThemeColors, string>> = {
    accent: isHex(colors.function) ? colors.function : undefined,
    accentStrong: isHex(colors.accent)
      ? colors.accent
      : isHex(colors.function) ? colors.function : undefined,
    accentText: isHex(colors.background) ? colors.background : undefined,
    input: isHex(colors.raised) ? colors.raised : undefined,
    warning: isHex(colors.number) ? colors.number : undefined,
    error: isHex(colors.control) ? colors.control : undefined,
  };
  for (const key of Object.keys(merged) as (keyof ThemeColors)[]) {
    const color = colors[key];
    if (isHex(color)) {
      merged[key] = color;
    } else if (derived[key]) {
      merged[key] = derived[key];
    }
  }
  return { id: theme.id, name: theme.name, colors: merged };
}

export function themeColorWithOpacity(color: string, opacity: number): string {
  const match = /^#([\da-f]{6})([\da-f]{2})?$/i.exec(color);
  if (!match) return color;
  const channels = [0, 2, 4].map((offset) => Number.parseInt(match[1].slice(offset, offset + 2), 16));
  const baseOpacity = match[2] ? Number.parseInt(match[2], 16) / 255 : 1;
  const alpha = baseOpacity * Math.max(0, Math.min(1, opacity));
  return `rgba(${channels.join(",")},${alpha.toFixed(3)})`;
}

export function themeCss(theme: ThemeDefinition, settings: AppSettings): string {
  const c = theme.colors;
  const transparency = (value: number) => settings.editorGlassEnabled ? Math.max(0, Math.min(100, value)) : 0;
  const glass = (color: string, value: number) => themeColorWithOpacity(color, 1 - transparency(value) / 100);
  const appBackground = glass(c.background, settings.glassAppTransparency);
  const sidebarBackground = glass(c.sidebar, settings.glassSidebarTransparency);
  const editorImageActive = !settings.editorGlassEnabled && Boolean(settings.editorBackgroundImage);
  const editorBackground = editorImageActive ? "transparent" : glass(c.editor, settings.editorGlassTransparency);
  const editorBackgroundOpacity = 1 - Math.max(0, Math.min(100, settings.editorBackgroundTransparency)) / 100;
  const editorBackgroundBlur = Math.max(0, Math.min(40, settings.editorBackgroundBlur));
  const terminalBackground = glass(c.editor, settings.glassTerminalTransparency);
  const tabsBackground = glass(c.raised, settings.glassTabsTransparency);
  const floatingBackground = glass(c.raised, settings.glassFloatingTransparency);
  const settingsBackground = c.background;
  const controlsBackground = glass(c.raised, settings.glassControlsTransparency);
  const editorFont = resolveEditorFont(settings);
  const glassFilters = settings.editorGlassEnabled
    ? `--glass-chrome-filter:blur(12px) saturate(1.2);--glass-surface-filter:blur(${GLASS_BLUR}px) saturate(130%);--glass-settings-filter:blur(26px) saturate(140%);--glass-overlay-filter:blur(4px);`
    : "--glass-chrome-filter:none;--glass-surface-filter:none;--glass-settings-filter:none;--glass-overlay-filter:none;";
  const overlayAlpha = settings.editorGlassEnabled
    ? 0.35 + 0.2 * (1 - transparency(settings.glassFloatingTransparency) / 100)
    : 0.55;
  return `
    html, body, #root { background-color:${c.background}; }
    :root { ${glassFilters} }
    .app-shell { --bg:${c.background}; --panel:${c.sidebar}; --line:${c.border}; --muted:${c.muted}; --text:${c.text}; --subtle:${c.secondaryText}; --selected:${c.selected}; --hover:${c.hover}; --secondary-text:${c.secondaryText}; --bg-raised:${c.raised}; --fg:${c.text}; --fg-muted:${c.secondaryText}; --accent:${c.accent}; --accent-strong:${c.accentStrong ?? c.accent}; --accent-text:${c.accentText}; --warning:${c.warning}; --error:${c.error}; --string:${c.string}; --ai-danger:${c.error}; --ai-success:${c.success ?? c.string}; --app-accent:${c.accent}; --app-accent-strong:${c.accentStrong ?? c.accent}; --app-accent-text:${c.accentText}; --app-input:${c.input}; --app-warning:${c.warning}; --app-error:${c.error}; --app-success:${c.success ?? c.string}; --app-focus-ring:${c.accent}; --app-overlay:rgba(0,0,0,${overlayAlpha}); --app-shadow-sm:0 1px 2px rgba(0,0,0,0.25); --app-shadow-md:0 12px 32px rgba(0,0,0,0.45); --app-canvas:${c.background}; --app-surface:${c.sidebar}; --app-raised:${c.raised}; --app-border:${c.border}; --app-border-subtle:color-mix(in srgb, ${c.border} 65%, transparent); --app-text:${c.text}; --app-secondary:${c.secondaryText}; --app-muted:${c.muted}; --app-hover:${c.hover}; --app-selected:${c.selected}; --app-highlight:${c.highlight ?? themeColorWithOpacity(c.text, 0.07)}; --app-chrome:${glass(c.background, settings.glassTabsTransparency)}; --editor-background-opacity:${editorBackgroundOpacity}; --editor-background-blur:${editorBackgroundBlur}px; --editor-glass-blur:${GLASS_BLUR}px; --glass-app-transparency:${transparency(settings.glassAppTransparency)}%; --glass-sidebar-transparency:${transparency(settings.glassSidebarTransparency)}%; --glass-tabs-transparency:${transparency(settings.glassTabsTransparency)}%; --glass-terminal-transparency:${transparency(settings.glassTerminalTransparency)}%; --glass-floating-transparency:${transparency(settings.glassFloatingTransparency)}%; --glass-settings-transparency:${transparency(settings.glassSettingsTransparency)}%; --glass-controls-transparency:${transparency(settings.glassControlsTransparency)}%; --glass-overlay-alpha:${overlayAlpha}; background:${appBackground}; color:${c.text}; }
    .settings-backdrop { background:rgba(0,0,0,${overlayAlpha}); }
    .file-explorer { background:${sidebarBackground}; border-color:${c.border}; }
    .terminal-stack,.terminal-host,.terminal-view { background:${terminalBackground}; }
    .explorer-heading,.tab-strip,.editor-tab,.tree-edit-row,.search-row,.context-menu,.split-divider { border-color:${c.border}; }
    .explorer-heading,.empty-hint,.tree-row,.welcome-shortcuts>div { color:${c.secondaryText}; }
    .search-row,.tab-close,.show-file-explorer { color:${c.muted}; }
    .tree-row:hover { background:${glass(c.hover, settings.glassSidebarTransparency)}; }
    .tool-button:hover,.tool-button.selected,.editor-tab:hover,.welcome-open:hover { background:${glass(c.hover, settings.glassControlsTransparency)}; }
    .context-menu button:hover { background:${glass(c.hover, settings.glassFloatingTransparency)}; }
    .editor-tab .tab-close:hover { background:${c.accent}; color:${c.accentText}; }
    .split-divider:hover,.split-divider:active { background:${glass(c.selected, settings.glassTabsTransparency)}; }
    .tree-row.selected { background:${glass(c.selected, settings.glassSidebarTransparency)}; color:${c.text}; }
    .tool-button.selected { background:${glass(c.selected, settings.glassControlsTransparency)}; color:${c.text}; }
    .editor-pane { background:${editorBackground}; color:${c.text}; }
    .welcome-screen { background:${appBackground}; color:${c.text}; }
    .tab-strip,.editor-tab { background:${tabsBackground}; }
    .editor-footer { background:${glass(c.sidebar, settings.glassTabsTransparency)}; }
    .context-menu { background:${floatingBackground}; }
    .settings-panel,.settings-header { background:${settingsBackground}; border-color:${c.border}; }
    .split-divider { background:${tabsBackground}; }
    .editor-tab { color:${c.secondaryText}; }
    .editor-tab.active,.tab-name,.context-menu button,.settings-panel { color:${c.text}; }
    .settings-section,.settings-header,.tree-edit-row,.search-row { border-color:${c.border}; }
    .settings-section h3,.setting-toggle strong,.setting-field>span { color:${c.secondaryText}; }
    .settings-action,.settings-reset,.welcome-open { background-color:${controlsBackground}; border-color:${c.border}; color:${c.text}; }
    .setting-field input[type=range] { accent-color:${c.accent}; background:${glass(c.border, settings.glassControlsTransparency)}; }
    .setting-field input[type=range]::-webkit-slider-thumb { background:${c.accent}; border-color:${c.text}; }
    .setting-field input[type=range]::-moz-range-thumb { background:${c.accent}; border-color:${c.text}; }
    .theme-search,.theme-choice,.theme-choice button,.theme-list-empty { border-color:${c.border}; color:${c.secondaryText}; }
    .theme-search { background:${controlsBackground}; }
    .theme-search input { color:${c.text}; }
    .theme-choice.active,.theme-choice.active>button { background:${c.selected}; border-color:${c.accent}; color:${c.text}; }
    .theme-choice:hover,.theme-choice button:hover,.theme-remove:hover { background:${glass(c.hover, settings.glassControlsTransparency)}; color:${c.text}; }
    .theme-remove { color:${c.muted}; }
    .context-menu { border:1px solid ${c.border}; }
    .context-menu kbd,.context-menu button kbd,.setting-note,.setting-toggle small { color:${c.muted}; }
    .menu-divider { background:${c.border}; }
    .tool-button,.tab-close { color:${c.muted}; }
    .tree-row.selected,.editor-tab.active { color:${c.text}; }
    .welcome-open { border:1px solid ${c.border}; }
    .welcome-shortcuts kbd { background:${controlsBackground}; border-color:${c.border}; color:${c.secondaryText}; }
    .tree-inline-input,.search-row .ui-input { color:${c.text}; }
    .tree-inline-input { background:${controlsBackground}; border-color:${c.border}; }
    .theme-choice-name small { color:${c.muted}; }
    .settings-launch { color:${c.muted}; }
    .settings-launch:hover { color:${c.text}; }
    .editor-root,.editor-empty { background:${appBackground}; color:${c.secondaryText}; }
    .editor-pane .monaco-editor,.editor-pane .monaco-editor .margin,.editor-pane .monaco-editor .monaco-editor-background,.editor-pane .monaco-editor .minimap { background:transparent!important; }
    .editor-pane .monaco-editor { font-family:${editorFont}; }
    .settings-header span { color:${c.muted}; }
    .settings-action,.settings-reset,.welcome-open { border-color:${c.border}; }
  `;
}
