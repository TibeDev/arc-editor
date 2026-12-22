export const GITHUB_TAB_KEY = "internal:github";
export const ISSUES_TAB_KEY = "internal:issues";
export const AGENTS_TAB_KEY = "internal:agents";
export const PLUGIN_TAB_KEY = "internal:plugins";
export const REMOTE_TAB_KEY = "internal:remote";
export const PLUGIN_VIEW_PREFIX = "internal:plugin-view:";
export const BUILDER_TAB_KEY = "internal:builder";
export const RUN_DEBUG_TAB_KEY = "internal:run-debug";
export const DEBUG_CONSOLE_TAB_KEY = "internal:debug-console";
export const PREVIEW_PREFIX = "internal:preview:";
export const TERMINAL_PREFIX = "terminal:";
export const THEME_RULES =
  "Invalid theme: it needs an id matching ^[a-z0-9]+(?:-[a-z0-9]+)*$, a name, and colors with at least background, editor, text, border, sidebar, raised, muted, secondaryText, selected, and hover as hex strings.";
export const VIEW_TABS = {
  agents: AGENTS_TAB_KEY,
  github: GITHUB_TAB_KEY,
  issues: ISSUES_TAB_KEY,
  plugins: PLUGIN_TAB_KEY,
  builder: BUILDER_TAB_KEY,
  remote: REMOTE_TAB_KEY,
} as const;
export const MIN_VIEWER_WIDTH = 140;
