
export type UpdateChannel = "stable" | "nightly";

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
    tags: ["Fluid", "Rounded"],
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
    defaultColorTheme: "obsidian",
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
  smoothCaretAnimation: boolean;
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
  editorBackgroundImage: string;
  editorBackgroundTransparency: number;
  editorBackgroundBlur: number;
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
  agentHtmlRenderData: boolean;
  agentSideTaskModel: string;
  agentLeanInstructions: boolean;
  agentContextAttachments: boolean;
  agentWorkspaceTool: boolean;
  agentTokenReport: boolean;
  agentIdleCompaction: boolean;
  agentFreshMode: "off" | "manual" | "auto";
  agentFreshThreshold: number;
  agentFreshCap: number;
  agentTools: string[];
  agentOutputCompressor: "" | "rtk" | "downshift" | "sift";
  agentOutputWrapper: boolean;
  agentToolAutoUpdate: boolean;
  agentSpeechToTextEnabled: boolean;
  agentSpeechToTextModel: SpeechToTextModelId;
  agentSpeechToTextActivation: SpeechToTextActivation;
  agentSpeechToTextShortcut: string;
  closeToTray: boolean;
  debugAutoOpenConsole: boolean;
  debugToolbarX: number;
  debugToolbarY: number;
};

const STT_MODEL_IDS = ["zipformer-20m-live", "zipformer-en-live", "whisper-tiny-en", "whisper-small-en", "whisper-medium-en", "whisper-large-v3"] as const;
export type SpeechToTextModelId = (typeof STT_MODEL_IDS)[number];
export type SpeechToTextActivation = "push-to-talk" | "toggle";

export const APP_SETTINGS_VERSION = 21;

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
  agentFreshThreshold: { min: 50, max: 95, step: 1 },
  agentFreshCap: { min: 1, max: 20, step: 1 },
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
  smoothCaretAnimation: bool(),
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
  editorBackgroundImage: str(4096),
  editorBackgroundTransparency: num(SETTINGS_LIMITS.transparency.min, SETTINGS_LIMITS.transparency.max),
  editorBackgroundBlur: num(SETTINGS_LIMITS.editorBackgroundBlur.min, SETTINGS_LIMITS.editorBackgroundBlur.max),
  updateChannel: oneOf(["stable", "nightly"]),
  autoCheckUpdates: bool(),
  autoInstallUpdates: bool(),
  agentEnabledProviderIds: strArray(),
  agentHiddenModelIds: strArray(),
  agentSidebarWidth: num(SETTINGS_LIMITS.agentSidebarWidth.min, SETTINGS_LIMITS.agentSidebarWidth.max),
  agentSidebarHidden: bool(),
  agentOpenInEditor: oneOf(["arc", "vscode", "cursor", "zed"]),
  agentConfirmDirtyFiles: bool(),
  agentNotifications: bool(),
  agentHtmlRenderData: bool(),
  agentSideTaskModel: str(300),
  agentLeanInstructions: bool(),
  agentContextAttachments: bool(),
  agentWorkspaceTool: bool(),
  agentTokenReport: bool(),
  agentIdleCompaction: bool(),
  agentFreshMode: oneOf(["off", "manual", "auto"]),
  agentFreshThreshold: num(SETTINGS_LIMITS.agentFreshThreshold.min, SETTINGS_LIMITS.agentFreshThreshold.max),
  agentFreshCap: num(SETTINGS_LIMITS.agentFreshCap.min, SETTINGS_LIMITS.agentFreshCap.max),
  agentTools: strArray(),
  agentOutputCompressor: oneOf(["", "rtk", "downshift", "sift"]),
  agentOutputWrapper: bool(),
  agentToolAutoUpdate: bool(),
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
  smoothCaretAnimation: true,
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
  selectedTheme: "obsidian",
  appTheme: "arc-modern",
  titleBarEnabled: true,
  editorBackgroundImage: "",
  editorBackgroundTransparency: 55,
  editorBackgroundBlur: 6,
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
  agentHtmlRenderData: false,
  agentSideTaskModel: "",
  agentLeanInstructions: true,
  agentContextAttachments: true,
  agentWorkspaceTool: true,
  agentTokenReport: true,
  agentIdleCompaction: true,
  agentFreshMode: "manual",
  agentFreshThreshold: 80,
  agentFreshCap: 5,
  agentTools: [],
  agentOutputCompressor: "",
  agentOutputWrapper: false,
  agentToolAutoUpdate: true,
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
  id: "obsidian",
  name: "Obsidian",
  colors: {
    background: "#08090b",
    sidebar: "#161a22",
    editor: "#08090b",
    raised: "#202530",
    border: "#404757",
    text: "#f7f8f8",
    secondaryText: "#d6dae2",
    muted: "#a3a9b5",
    selected: "#363d50",
    hover: "#2a303d",
    lineNumber: "#7d8492",
    activeLine: "#ffffff0c",
    cursor: "#f7f8f8",
    selection: "#5e6ad24d",
    indentGuide: "#3b4250",
    keyword: "#c792ea",
    control: "#eb5757",
    string: "#a5d6a7",
    number: "#f0bf00",
    function: "#8a94ec",
    type: "#7a7fad",
    property: "#d6dae2",
    tag: "#eb5757",
    attribute: "#a5d6a7",
    comment: "#a3a9b5",
    operator: "#a3a9b5",
    meta: "#8a94ec",
    invalid: "#ffffff",
    invalidBackground: "#eb5757",
    accent: "#5e6ad2",
    accentStrong: "#8a94ec",
    accentText: "#ffffff",
    highlight: "rgb(255 255 255 / 0.10)",
    input: "#1e232d",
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
  frameRateMode?: unknown;
  frameRateLimit?: unknown;
  panelZoom?: unknown;
  themeTransitionEnabled?: unknown;
};

/** Rename legacy ids and drop retired fields before validation. */
function migrateSettings(stored: StoredSettings): Partial<AppSettings> {
  const saved: StoredSettings = { ...stored };
  delete saved.version;
  delete saved.frameRateMode;
  delete saved.frameRateLimit;
  delete saved.panelZoom;
  delete saved.themeTransitionEnabled;
  if (saved.appTheme === "classic") saved.appTheme = "arc-classic";
  else if (saved.appTheme === "modern" || saved.appTheme === "t3" || saved.appTheme === "arc-sonoma") saved.appTheme = "arc-modern";
  if (saved.selectedTheme === "t3-code" || saved.selectedTheme === "modern" || saved.selectedTheme === "midnight" || saved.selectedTheme === "dark") saved.selectedTheme = "obsidian";
  const updateChannel: unknown = saved.updateChannel;
  if (updateChannel === "beta") saved.updateChannel = "nightly";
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

export function normalizeSettings(value: unknown): AppSettings {
  const settings = { ...DEFAULT_SETTINGS };
  if (!value || typeof value !== "object" || Array.isArray(value)) return settings;
  const saved = migrateSettings({ ...value });
  for (const key of Object.keys(SETTING_RULES) as (keyof AppSettings)[]) {
    Object.assign(settings, {
      [key]: coerceSetting(
        SETTING_RULES[key],
        saved[key],
        DEFAULT_SETTINGS[key],
      ),
    });
  }
  return settings;
}

function isValidSetting(rule: SettingRule, value: unknown): boolean {
  switch (rule.kind) {
    case "bool":
      return typeof value === "boolean";
    case "num":
      return (
        typeof value === "number" &&
        Number.isFinite(value) &&
        value >= rule.min &&
        value <= rule.max
      );
    case "oneOf":
      return rule.values.includes(value as string | number);
    case "str":
      return typeof value === "string" && value.length <= rule.max;
    case "strArray":
      return (
        Array.isArray(value) &&
        value.every((item) => typeof item === "string" && item.length > 0)
      );
  }
}

export function validateSettings(value: unknown): AppSettings {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("Profile settings must be an object.");
  }
  const stored = migrateSettings(value) as Record<string, unknown>;
  for (const key of Object.keys(stored)) {
    if (!(key in SETTING_RULES)) {
      throw new Error(`Profile settings contain unsupported field "${key}".`);
    }
  }
  const settings = { ...DEFAULT_SETTINGS };
  for (const key of Object.keys(SETTING_RULES) as (keyof AppSettings)[]) {
    if (!(key in stored)) {
      throw new Error(`Profile settings are missing "${key}".`);
    }
    const rule = SETTING_RULES[key];
    if (!isValidSetting(rule, stored[key])) {
      throw new Error(`Profile settings field "${key}" is invalid.`);
    }
    Object.assign(settings, { [key]: stored[key] });
  }
  if (!APP_THEME_ID_PATTERN.test(settings.appTheme)) {
    throw new Error("Profile settings appTheme is invalid.");
  }
  return settings;
}

export function loadSettings(): AppSettings {
  try {
    const stored = JSON.parse(localStorage.getItem("arc.settings") ?? "null") as StoredSettings | null;
    if (!stored || typeof stored !== "object") return DEFAULT_SETTINGS;
    const settings = normalizeSettings(migrateSettings(stored));
    if ((stored.version ?? 0) < 3) {
      settings.appTheme = "arc-modern";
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
  const editorImageActive = Boolean(settings.editorBackgroundImage);
  const editorBackground = editorImageActive ? "transparent" : c.editor;
  const editorBackgroundOpacity = 1 - Math.max(0, Math.min(100, settings.editorBackgroundTransparency)) / 100;
  const editorBackgroundBlur = Math.max(0, Math.min(40, settings.editorBackgroundBlur));
  const editorFont = resolveEditorFont(settings);
  return `
    html, body, #root { background-color:${c.background}; }
    .app-shell { --bg:${c.background}; --panel:${c.sidebar}; --line:${c.border}; --muted:${c.muted}; --text:${c.text}; --subtle:${c.secondaryText}; --selected:${c.selected}; --hover:${c.hover}; --secondary-text:${c.secondaryText}; --bg-raised:${c.raised}; --fg:${c.text}; --fg-muted:${c.secondaryText}; --accent:${c.accent}; --accent-strong:${c.accentStrong ?? c.accent}; --accent-text:${c.accentText}; --warning:${c.warning}; --error:${c.error}; --string:${c.string}; --ai-danger:${c.error}; --ai-success:${c.success ?? c.string}; --app-accent:${c.accent}; --app-accent-strong:${c.accentStrong ?? c.accent}; --app-accent-text:${c.accentText}; --app-input:${c.input}; --app-warning:${c.warning}; --app-error:${c.error}; --app-success:${c.success ?? c.string}; --app-focus-ring:${c.accent}; --app-overlay:rgba(0,0,0,0.55); --app-shadow-sm:0 1px 2px rgba(0,0,0,0.25); --app-shadow-md:0 12px 32px rgba(0,0,0,0.45); --app-canvas:${c.background}; --app-surface:${c.sidebar}; --app-raised:${c.raised}; --app-border:${c.border}; --app-border-subtle:color-mix(in srgb, ${c.border} 65%, transparent); --app-text:${c.text}; --app-secondary:${c.secondaryText}; --app-muted:${c.muted}; --app-hover:${c.hover}; --app-selected:${c.selected}; --app-highlight:${c.highlight ?? themeColorWithOpacity(c.text, 0.07)}; --app-syntax-keyword:${c.keyword}; --app-syntax-control:${c.control}; --app-syntax-string:${c.string}; --app-syntax-number:${c.number}; --app-syntax-function:${c.function}; --app-syntax-type:${c.type}; --app-syntax-property:${c.property}; --app-syntax-tag:${c.tag}; --app-syntax-attribute:${c.attribute}; --app-syntax-comment:${c.comment}; --app-syntax-operator:${c.operator}; --app-syntax-meta:${c.meta}; --app-syntax-invalid:${c.invalid}; --app-syntax-invalid-bg:${c.invalidBackground}; --app-chrome:${c.background}; --editor-background-opacity:${editorBackgroundOpacity}; --editor-background-blur:${editorBackgroundBlur}px; background:${c.background}; color:${c.text}; }
    .settings-backdrop { background:rgba(0,0,0,0.55); }
    .file-explorer { background:${c.sidebar}; border-color:${c.border}; }
    .terminal-stack,.terminal-host,.terminal-view { background:${c.editor}; }
    .explorer-heading,.tab-strip,.editor-tab,.tree-edit-row,.search-row,.context-menu,.split-divider { border-color:${c.border}; }
    .explorer-heading,.empty-hint,.tree-row,.welcome-shortcuts>div { color:${c.secondaryText}; }
    .search-row,.tab-close,.show-file-explorer { color:${c.muted}; }
    .tree-row:hover { background:${c.hover}; }
    .editor-tab:hover,.welcome-open:hover { background:${c.hover}; }
    .context-menu button:hover { background:${c.hover}; }
    .split-divider:hover,.split-divider:active { background:${c.selected}; }
    .tree-row.selected { background:${c.selected}; color:${c.text}; }
    .tool-button.selected { background:${c.selected}; color:${c.text}; }
    .editor-pane { background:${editorBackground}; color:${c.text}; }
    .welcome-screen { background:${c.background}; color:${c.text}; }
    .tab-strip,.editor-tab { background:${c.raised}; }
    .editor-footer,.file-explorer-footer,.agents-sidebar-footer,.collapsed-file-explorer-footer,.agents-sidebar-rail-footer { background:${c.sidebar}; }
    .context-menu { background:${c.raised}; }
    .settings-panel,.settings-header { background:${c.background}; border-color:${c.border}; }
    .split-divider { background:${c.raised}; }
    .editor-tab { color:${c.secondaryText}; }
    .editor-tab.active,.tab-name,.context-menu button,.settings-panel { color:${c.text}; }
    .settings-section,.settings-header,.tree-edit-row,.search-row { border-color:${c.border}; }
    .settings-section h3,.setting-toggle strong,.setting-field>span { color:${c.secondaryText}; }
    .settings-action,.settings-reset,.welcome-open { background-color:${c.raised}; border-color:${c.border}; color:${c.text}; }
    .setting-field input[type=range] { accent-color:${c.accent}; background:${c.border}; }
    .setting-field input[type=range]::-webkit-slider-thumb { background:${c.accent}; border-color:${c.text}; }
    .setting-field input[type=range]::-moz-range-thumb { background:${c.accent}; border-color:${c.text}; }
    .theme-search,.theme-choice,.theme-choice button,.theme-list-empty { border-color:${c.border}; color:${c.secondaryText}; }
    .theme-search { background:${c.raised}; }
    .theme-search input { color:${c.text}; }
    .theme-choice.active,.theme-choice.active>button { background:${c.selected}; border-color:${c.accent}; color:${c.text}; }
    .theme-choice:hover,.theme-choice button:hover,.theme-remove:hover { background:${c.hover}; color:${c.text}; }
    .theme-remove { color:${c.muted}; }
    .context-menu { border:1px solid ${c.border}; }
    .context-menu kbd,.context-menu button kbd,.setting-note,.setting-toggle small { color:${c.muted}; }
    .menu-divider { background:${c.border}; }
    .tool-button,.tab-close { color:${c.muted}; }
    .tool-button:not(:disabled):hover,.tab-close:hover,.show-file-explorer:hover { color:${c.text}; }
    .tree-row.selected,.editor-tab.active { color:${c.text}; }
    .welcome-open { border:1px solid ${c.border}; }
    .welcome-shortcuts kbd { background:${c.raised}; border-color:${c.border}; color:${c.secondaryText}; }
    .tree-inline-input,.search-row .ui-input { color:${c.text}; }
    .tree-inline-input { background:${c.raised}; border-color:${c.border}; }
    .theme-choice-name small { color:${c.muted}; }
    .settings-launch { color:${c.muted}; }
    .settings-launch:hover { color:${c.text}; }
    .editor-root,.editor-empty { background:${c.background}; color:${c.secondaryText}; }
    .editor-pane .monaco-editor,.editor-pane .monaco-editor .margin,.editor-pane .monaco-editor .monaco-editor-background,.editor-pane .monaco-editor .minimap { background:transparent!important; }
    .editor-pane .monaco-editor { font-family:${editorFont}; }
    .settings-header span { color:${c.muted}; }
    .settings-action,.settings-reset,.welcome-open { border-color:${c.border}; }
  `;
}
