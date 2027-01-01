import type { AppSettings } from "./settings";

export type SettingsCategoryId =
  | "appearance"
  | "effects"
  | "editor"
  | "terminal"
  | "ai"
  | "tools"
  | "speech"
  | "general"
  | "remote"
  | "notifications"
  | "updates";

export const SETTINGS_CATEGORY_STORAGE_KEY = "arc.settings.category";
const SETTINGS_CATEGORY_IDS = new Set<SettingsCategoryId>([
  "appearance",
  "effects",
  "editor",
  "terminal",
  "ai",
  "tools",
  "speech",
  "general",
  "remote",
  "notifications",
  "updates",
]);

export function rememberSettingsCategory(category: SettingsCategoryId) {
  try {
    localStorage.setItem(SETTINGS_CATEGORY_STORAGE_KEY, category);
  } catch {
    // localStorage can be unavailable in restricted webviews.
  }
}

export function readRememberedSettingsCategory(): SettingsCategoryId | null {
  try {
    const saved = localStorage.getItem(SETTINGS_CATEGORY_STORAGE_KEY);
    const migrated = saved === "typography" ? "appearance" : saved === "files" ? "general" : saved;
    return SETTINGS_CATEGORY_IDS.has(migrated as SettingsCategoryId) ? migrated as SettingsCategoryId : null;
  } catch {
    return null;
  }
}

export type SettingsIndexEntry = {
  id: string;
  label: string;
  description?: string;
  category: SettingsCategoryId;
  section: string;
  keywords?: string[];
  when?: (settings: AppSettings) => boolean;
};

export const SETTINGS_INDEX: SettingsIndexEntry[] = [
  { id: "appTheme", label: "App theme", description: "App style is independent of the editor color theme. App themes never change colors.", category: "appearance", section: "Theme", keywords: ["theme", "style", "dark mode", "light mode"] },
  { id: "selectedTheme", label: "Color theme", description: "Editor syntax colors.", category: "appearance", section: "Theme", keywords: ["theme", "colors", "dark mode", "light", "syntax"] },
  { id: "interfaceFontFamily", label: "Interface font", description: "Font used across the app interface. Custom names must be installed on your system. App theme default follows the selected app theme.", category: "appearance", section: "Interface", keywords: ["font", "typeface", "ui"] },
  { id: "zoomLevel", label: "App zoom", description: "Scale the whole interface.", category: "appearance", section: "Interface", keywords: ["zoom", "scale", "size"] },
  { id: "titleBarEnabled", label: "Custom title bar", description: "Use Arc's title bar. Turn off to use the system window frame.", category: "appearance", section: "Interface", keywords: ["title bar", "window", "frame"] },
  { id: "resizeSmoothness", label: "Resize smoothing", description: "How far panel edges trail the pointer while you drag. Zero follows the pointer immediately.", category: "appearance", section: "Interface", keywords: ["resize", "drag", "smooth", "smoothing", "lag", "ease", "panel"] },
  { id: "editorBackgroundImage", label: "App background", description: "Show an image behind the whole app.", category: "effects", section: "Background", keywords: ["wallpaper", "background image", "image"] },
  { id: "editorBackgroundTransparency", label: "Background transparency", category: "effects", section: "Background", keywords: ["transparency", "background"], when: (settings) => Boolean(settings.editorBackgroundImage) },
  { id: "editorBackgroundBlur", label: "Background blur", category: "effects", section: "Background", keywords: ["blur", "background"], when: (settings) => Boolean(settings.editorBackgroundImage) },
  { id: "fontFamily", label: "Editor font", description: "Font used in the code editor. Custom names must be installed on your system. App theme default follows the selected app theme.", category: "editor", section: "Typography", keywords: ["font", "typeface", "code", "monospace"] },
  { id: "fontSize", label: "Font size", category: "editor", section: "Typography", keywords: ["font", "size", "text"] },
  { id: "lineHeight", label: "Line height", category: "editor", section: "Typography", keywords: ["line", "spacing", "text"] },
  { id: "lineNumbers", label: "Line numbers", description: "Show line numbers beside code.", category: "editor", section: "Display", keywords: ["numbers", "gutter"] },
  { id: "indentGuides", label: "Indent guides", description: "Show vertical guides for indented code.", category: "editor", section: "Display", keywords: ["indent", "guides"] },
  { id: "activeLine", label: "Highlight active line", description: "Highlight line under the caret.", category: "editor", section: "Display", keywords: ["line", "highlight", "caret"] },
  { id: "smoothCaretAnimation", label: "Smooth caret animation", description: "Animate the caret as it moves between positions.", category: "editor", section: "Display", keywords: ["caret", "cursor", "smooth", "animation"] },
  { id: "wordWrap", label: "Word wrap", description: "Wrap long lines to editor width.", category: "editor", section: "Display", keywords: ["wrap", "line"] },
  { id: "autocomplete", label: "Autocomplete", description: "Show code completion suggestions.", category: "editor", section: "Editing", keywords: ["autocomplete", "intellisense", "completion", "suggestions"] },
  { id: "autoCloseBrackets", label: "Auto-close brackets", description: "Insert matching brackets and quotes.", category: "editor", section: "Editing", keywords: ["brackets", "quotes"] },
  { id: "bracketMatching", label: "Bracket matching", description: "Highlight matching brackets.", category: "editor", section: "Editing", keywords: ["brackets", "matching"] },
  { id: "autoIndent", label: "Auto indent", description: "Indent new lines based on surrounding code.", category: "editor", section: "Editing", keywords: ["indent", "tab"] },
  { id: "tabSize", label: "Tab size", category: "editor", section: "Editing", keywords: ["tab", "indent", "spaces"] },
  { id: "prettierOnSave", label: "Format on save", description: "Run Prettier when saving supported files.", category: "editor", section: "Formatting", keywords: ["format", "prettier"] },
  { id: "terminalFontFamily", label: "Terminal font", description: "Font used in terminal sessions. Custom names must be installed on your system. App theme default follows the selected app theme.", category: "terminal", section: "Appearance", keywords: ["font", "typeface", "terminal"] },
  { id: "terminalFontSize", label: "Terminal font size", category: "terminal", section: "Appearance", keywords: ["font", "size", "terminal"] },
  { id: "terminalCursorStyle", label: "Cursor shape", category: "terminal", section: "Appearance", keywords: ["cursor", "caret"] },
  { id: "terminalSelectionColor", label: "Selection color", category: "terminal", section: "Appearance", keywords: ["selection", "color", "terminal"] },
  { id: "terminalShowTitle", label: "Show shell title", description: "Use the title reported by the running shell in its tab.", category: "terminal", section: "Behavior", keywords: ["title", "shell", "tab"] },
  { id: "terminalScrollback", label: "Scrollback lines", category: "terminal", section: "Behavior", keywords: ["scrollback", "history", "lines"] },
  { id: "terminalPadding", label: "Padding", category: "terminal", section: "Behavior", keywords: ["padding", "spacing"] },
  { id: "agentHtmlRenderData", label: "Use HTML renders for data", description: "When an agent presents data, ask it to render charts, tables, and metrics as HTML visuals instead of plain text.", category: "ai", section: "Replies", keywords: ["agent", "html", "render", "visual", "chart", "table", "data", "dashboard", "metrics"] },
  { id: "agentSideTaskModel", label: "Side-task model", description: "Model used for side tasks such as fresh-session checklists. Same as chat uses the current chat model.", category: "ai", section: "Replies", keywords: ["agent", "side task", "model", "checklist", "fresh"] },
  { id: "agentLeanInstructions", label: "Lean instructions", description: "Use shorter Arc instructions, compact tool descriptions, and output-discipline rules.", category: "ai", section: "Efficiency", keywords: ["agent", "instructions", "tokens", "efficiency", "lean"] },
  { id: "agentContextAttachments", label: "Context attachments", description: "Show explicit context chips in the composer for files, selections, diffs, and terminal excerpts.", category: "ai", section: "Context", keywords: ["agent", "context", "attach", "files", "selection"] },
  { id: "agentWorkspaceTool", label: "Workspace context tool", description: "Let agents request open file, selection, git status, and project brief context on demand with arc_workspace.", category: "ai", section: "Context", keywords: ["agent", "workspace", "tool", "brief", "git status"] },
  { id: "agentTokenReport", label: "Token report", description: "Show the live token report from the composer context meter.", category: "ai", section: "Efficiency", keywords: ["agent", "tokens", "cost", "cache", "usage", "report"] },
  { id: "agentIdleCompaction", label: "Idle compaction", description: "Compact provider context just before a cache expiry when the provider supports it. Providers without an expiry hint stay inert.", category: "ai", section: "Efficiency", keywords: ["agent", "compact", "context", "cache", "idle"] },
  { id: "agentFreshMode", label: "Fresh session default", description: "Off disables automatic fresh sessions. Manual exposes the button. Auto starts a fresh session before a message at the threshold.", category: "ai", section: "Fresh sessions", keywords: ["agent", "fresh", "session", "handoff", "context"] },
  { id: "agentFreshThreshold", label: "Fresh session threshold", description: "Context usage percentage that triggers a fresh session.", category: "ai", section: "Fresh sessions", keywords: ["agent", "fresh", "threshold", "context"] },
  { id: "agentFreshCap", label: "Automatic fresh session cap", description: "Maximum automatic fresh sessions per chat.", category: "ai", section: "Fresh sessions", keywords: ["agent", "fresh", "cap", "limit"] },
  { id: "tool:ripgrep", label: "ripgrep", description: "Precise text search.", category: "tools", section: "Managed tools", keywords: ["tool", "ripgrep", "rg", "search"] },
  { id: "tool:ast-grep", label: "ast-grep", description: "Lazy structural code search.", category: "tools", section: "Managed tools", keywords: ["tool", "ast-grep", "structural", "codemod"] },
  { id: "tool:rtk", label: "rtk", description: "Command output compressor.", category: "tools", section: "Managed tools", keywords: ["tool", "rtk", "output", "compress"] },
  { id: "tool:downshift", label: "Downshift", description: "Command output compressor.", category: "tools", section: "Managed tools", keywords: ["tool", "downshift", "output", "compress"] },
  { id: "tool:sift", label: "Sift", description: "Command output compressor.", category: "tools", section: "Managed tools", keywords: ["tool", "sift", "output", "compress"] },
  { id: "agentOutputCompressor", label: "Output compressor", description: "Choose at most one installed compressor for noisy shell, test, and git output.", category: "tools", section: "Output", keywords: ["tool", "compressor", "rtk", "downshift", "sift", "output"] },
  { id: "agentOutputWrapper", label: "Output wrapper hook", description: "Configure a provider-scoped output wrapper where the provider supports one.", category: "tools", section: "Output", keywords: ["tool", "wrapper", "hook", "compressor", "output"] },
  { id: "agentToolAutoUpdate", label: "Automatic tool updates", description: "Check installed and enabled Arc-managed tools once per day.", category: "tools", section: "Updates", keywords: ["tool", "update", "automatic", "managed"] },
  { id: "agentEnabledProviderIds", label: "Agent providers", description: "Enabled providers appear in Agents. Arc starts the active provider so models load automatically.", category: "ai", section: "Providers", keywords: ["agent", "provider", "claude", "codex", "opencode", "cursor", "grok", "freepi", "freebuff", "terminal"] },
  { id: "agentHiddenModelIds", label: "Model visibility", description: "Hidden models stay out of the Agents model picker. Open chats keep their current model.", category: "ai", section: "Models", keywords: ["agent", "model", "hide", "hidden", "picker", "list"] },
  { id: "providerUsage", label: "Provider usage", description: "Remaining quota, local history, and forecasts for each provider.", category: "ai", section: "Usage", keywords: ["usage", "quota", "limit", "forecast", "tokens", "cost", "provider"] },
  { id: "agentSpeechToTextEnabled", label: "Speech to text", description: "Show a mic button in the Agents composer to dictate prompts.", category: "speech", section: "Speech to text", keywords: ["speech", "dictation", "voice", "microphone", "mic", "transcribe", "stt"] },
  { id: "agentSpeechToTextModel", label: "Speech model", category: "speech", section: "Speech to text", keywords: ["speech", "model", "whisper", "zipformer", "download"] },
  { id: "agentSpeechToTextModelFiles", label: "Model files", description: "Download or remove the local speech model files.", category: "speech", section: "Speech to text", keywords: ["speech", "model", "files", "download", "remove", "whisper", "zipformer"] },
  { id: "agentSpeechToTextActivation", label: "Mic button and shortcut", description: "Hold the button or shortcut while you speak, or press once to start and again to stop.", category: "speech", section: "Speech to text", keywords: ["push to talk", "toggle", "dictation", "mic", "shortcut"] },
  { id: "agentSpeechToTextShortcut", label: "Dictation shortcut", description: "Starts dictation while the Agents composer is open. Follows the mic button setting. Press Escape to cancel recording a shortcut.", category: "speech", section: "Speech to text", keywords: ["shortcut", "keybinding", "hotkey", "key", "dictation", "push to talk"] },
  { id: "startupScreen", label: "Startup screen", description: "Which screen Arc opens on launch. This setting is stored on this device only.", category: "general", section: "Startup", keywords: ["startup", "launch", "screen", "editor", "agents", "last used"] },
  { id: "showHiddenFiles", label: "Show hidden files", description: "Include dotfiles and hidden folders in workspace tree.", category: "general", section: "Explorer", keywords: ["hidden files", "dotfiles", "hidden", "explorer"] },
  { id: "activatePaneOnHover", label: "Activate pane on hover", description: "Make a split pane active and focus its editor when the pointer enters it.", category: "general", section: "Editor", keywords: ["hover", "pane", "split", "active", "focus", "pointer"] },
  { id: "remotePort", label: "Port", description: "Port used by the remote server.", category: "remote", section: "Server", keywords: ["port", "remote server", "server", "network"] },
  { id: "remoteAutoStart", label: "Start automatically", description: "Start the remote server whenever Arc opens.", category: "remote", section: "Server", keywords: ["auto start", "remote server", "startup"] },
  { id: "remoteLan", label: "Allow home network access", description: "Listen on every network interface instead of only this computer and Tailscale.", category: "remote", section: "Server", keywords: ["home network", "lan", "network", "remote server", "http"] },
  { id: "remoteTailscale", label: "Show Tailscale link", category: "remote", section: "Tailscale", keywords: ["tailscale", "link", "remote", "network"] },
  { id: "notificationsEnabled", label: "Enable notifications", description: "Show status messages and plugin toasts.", category: "notifications", section: "Behavior", keywords: ["notifications", "toasts", "status"] },
  { id: "agentNotifications", label: "Agent notifications", description: "Show a system notification when a chat finishes while you are not looking at it.", category: "notifications", section: "Agent notifications", keywords: ["agent", "chat", "notification", "finished", "complete"] },
  { id: "agentNotificationTest", label: "Send test notification", description: "Checks that Arc can reach the system notification service.", category: "notifications", section: "Agent notifications", keywords: ["agent", "notification", "test", "send"] },
  { id: "browserPushTest", label: "Send push test", description: "Send a browser push test to registered subscriptions.", category: "notifications", section: "Browser push", keywords: ["push", "browser", "notification", "test", "send"] },
  { id: "closeToTray", label: "Keep Arc running in the tray", description: "Closing the window hides Arc. Agents and the remote server keep running. Quit from the tray to stop them.", category: "general", section: "Background", keywords: ["tray", "background", "close", "quit"] },
  { id: "debugAutoOpenConsole", label: "Auto-open Debug Console", description: "Open the Debug Console tab when a debug session starts.", category: "general", section: "Debugging", keywords: ["debug", "console", "debugger", "run", "session"] },
  { id: "resetDebugToolbar", label: "Reset debug toolbar position", description: "Move the floating debug toolbar back to the bottom center.", category: "general", section: "Debugging", keywords: ["debug", "toolbar", "position", "reset", "debugger"] },
  { id: "notificationAutoDismiss", label: "Auto-dismiss notifications", description: "Close status messages and plugin toasts by themselves.", category: "notifications", section: "Behavior", keywords: ["notifications", "dismiss", "timer"], when: (settings) => settings.notificationsEnabled },
  { id: "notificationDuration", label: "Auto-dismiss after", category: "notifications", section: "Behavior", keywords: ["notifications", "duration", "timer"], when: (settings) => settings.notificationsEnabled && settings.notificationAutoDismiss },
  { id: "updateChannel", label: "Channel", description: "Choose between stable and nightly releases.", category: "updates", section: "Version and channel", keywords: ["stable", "nightly", "release", "channel"] },
  { id: "remoteVersion", label: "Version", description: "Current Arc version.", category: "updates", section: "Version and channel", keywords: ["version", "about", "release"] },
  { id: "autoCheckUpdates", label: "Check for updates", description: "Check GitHub Releases shortly after launch and every 6 hours.", category: "updates", section: "Automatic updates", keywords: ["update", "automatic", "check"] },
  { id: "autoInstallUpdates", label: "Install updates automatically", description: "Install updates found by automatic checks without asking.", category: "updates", section: "Automatic updates", keywords: ["update", "install", "automatic"] },
];
