import {
  AGENTS_TAB_KEY,
  BUILDER_TAB_KEY,
  GITHUB_TAB_KEY,
  ISSUES_TAB_KEY,
  PLUGIN_TAB_KEY,
  PLUGIN_VIEW_PREFIX,
  PREVIEW_PREFIX,
  DEBUG_CONSOLE_TAB_KEY,
  REMOTE_TAB_KEY,
  RUN_DEBUG_TAB_KEY,
  TERMINAL_PREFIX,
} from "./constants";

export type TabKind =
  | "file"
  | "terminal"
  | "internal"
  | "plugin-view"
  | "preview";

export type TabIconName =
  | "git"
  | "issues"
  | "agents"
  | "plugins"
  | "remote"
  | "builder"
  | "run-debug"
  | "debug-console";

export type TabDefinition = {
  key: string;
  kind: "internal";
  label: string;
  icon: TabIconName;
  restorable: boolean;
};

export const TAB_DEFINITIONS: readonly TabDefinition[] = [
  { key: GITHUB_TAB_KEY, kind: "internal", label: "Git", icon: "git", restorable: true },
  { key: ISSUES_TAB_KEY, kind: "internal", label: "Issues", icon: "issues", restorable: true },
  { key: AGENTS_TAB_KEY, kind: "internal", label: "Agents", icon: "agents", restorable: true },
  { key: PLUGIN_TAB_KEY, kind: "internal", label: "Plugins", icon: "plugins", restorable: true },
  { key: REMOTE_TAB_KEY, kind: "internal", label: "Remote", icon: "remote", restorable: true },
  { key: BUILDER_TAB_KEY, kind: "internal", label: "Build", icon: "builder", restorable: true },
  { key: RUN_DEBUG_TAB_KEY, kind: "internal", label: "Run & Debug", icon: "run-debug", restorable: false },
  { key: DEBUG_CONSOLE_TAB_KEY, kind: "internal", label: "Debug Console", icon: "debug-console", restorable: false },
];

export const TAB_BY_KEY = new Map(
  TAB_DEFINITIONS.map((definition) => [definition.key, definition]),
);

export function classifyTabKey(key: string): TabKind {
  if (TAB_BY_KEY.has(key)) return "internal";
  if (key.startsWith(PLUGIN_VIEW_PREFIX)) return "plugin-view";
  if (key.startsWith(PREVIEW_PREFIX)) return "preview";
  if (key.startsWith(TERMINAL_PREFIX)) return "terminal";
  return "file";
}

export function isPanelTabKey(key: string): boolean {
  return classifyTabKey(key) !== "file";
}

export function isRestorableViewTab(key: string): boolean {
  const definition = TAB_BY_KEY.get(key);
  return definition ? definition.restorable : key.startsWith(PLUGIN_VIEW_PREFIX);
}

export type TabLabelInput = {
  key: string;
  terminalTitle?: string;
  showTerminalTitle?: boolean;
  pluginViewTitle?: string;
  previewTitle?: string;
  fileName?: string;
};

export function tabLabel({
  key,
  terminalTitle,
  showTerminalTitle = true,
  pluginViewTitle,
  previewTitle,
  fileName,
}: TabLabelInput): string {
  const definition = TAB_BY_KEY.get(key);
  if (definition) return definition.label;
  switch (classifyTabKey(key)) {
    case "plugin-view":
      return pluginViewTitle?.trim() || "Plugin";
    case "preview":
      return previewTitle?.trim() || "Preview";
    case "terminal":
      return showTerminalTitle ? terminalTitle?.trim() || "Terminal" : "Terminal";
    default:
      return fileName ?? key;
  }
}
