import type { AppSettings } from "./settings";

export type SettingsCategoryId =
  | "appearance"
  | "effects"
  | "editor"
  | "terminal"
  | "ai"
  | "speech"
  | "general"
  | "remote"
  | "notifications"
  | "updates";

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
  { id: "themeTransitionEnabled", label: "Theme switch animation", description: "Play a reveal animation when you change the theme.", category: "appearance", section: "Theme", keywords: ["theme", "animation", "transition", "motion", "reveal"] },
  { id: "interfaceFontFamily", label: "Interface font", description: "Font used across the app interface. Custom names must be installed on your system. App theme default follows the selected app theme.", category: "appearance", section: "Interface", keywords: ["font", "typeface", "ui"] },
  { id: "zoomLevel", label: "App zoom", description: "Scale the whole interface.", category: "appearance", section: "Interface", keywords: ["zoom", "scale", "size"] },
  { id: "titleBarEnabled", label: "Custom title bar", description: "Use Arc's title bar. Turn off to use the system window frame.", category: "appearance", section: "Interface", keywords: ["title bar", "window", "frame"] },
  { id: "resizeSmoothness", label: "Resize smoothing", description: "How far panel edges trail the pointer while you drag. Zero follows the pointer immediately.", category: "appearance", section: "Interface", keywords: ["resize", "drag", "smooth", "smoothing", "lag", "ease", "panel"] },
  { id: "editorGlassEnabled", label: "Transparency", description: "Apply transparency across app surfaces.", category: "effects", section: "Transparency", keywords: ["glass", "transparency", "blur"] },
  { id: "nativeBackgroundBlurEnabled", label: "Blur desktop background", description: "Use native OS blur when supported. Linux X11 is unsupported; system controls strength.", category: "effects", section: "Transparency", keywords: ["glass", "blur", "background"], when: (settings) => settings.editorGlassEnabled },
  { id: "glassAppTransparency", label: "Window background", category: "effects", section: "Transparency", keywords: ["glass", "transparency"], when: (settings) => settings.editorGlassEnabled },
  { id: "glassSidebarTransparency", label: "File viewer", category: "effects", section: "Transparency", keywords: ["glass", "transparency", "sidebar"], when: (settings) => settings.editorGlassEnabled },
  { id: "editorGlassTransparency", label: "Editor", category: "effects", section: "Transparency", keywords: ["glass", "transparency", "editor"], when: (settings) => settings.editorGlassEnabled },
  { id: "glassTabsTransparency", label: "Tabs and toolbars", category: "effects", section: "Transparency", keywords: ["glass", "transparency", "tabs"], when: (settings) => settings.editorGlassEnabled },
  { id: "glassTerminalTransparency", label: "Terminal", category: "effects", section: "Transparency", keywords: ["glass", "transparency", "terminal"], when: (settings) => settings.editorGlassEnabled },
  { id: "glassFloatingTransparency", label: "Menus and popovers", category: "effects", section: "Transparency", keywords: ["glass", "transparency", "menus"], when: (settings) => settings.editorGlassEnabled },
  { id: "glassControlsTransparency", label: "Inputs and controls", category: "effects", section: "Transparency", keywords: ["glass", "transparency", "controls"], when: (settings) => settings.editorGlassEnabled },
  { id: "resetTransparency", label: "Reset transparency", description: "Restore the default transparency for every surface.", category: "effects", section: "Transparency", keywords: ["glass", "transparency", "reset", "default"], when: (settings) => settings.editorGlassEnabled },
  { id: "editorBackgroundImage", label: "App background", description: "Show an image behind the whole app.", category: "effects", section: "Background", keywords: ["wallpaper", "background image", "image"] },
  { id: "editorBackgroundTransparency", label: "Background transparency", category: "effects", section: "Background", keywords: ["transparency", "background"], when: (settings) => Boolean(settings.editorBackgroundImage) && !settings.editorGlassEnabled },
  { id: "editorBackgroundBlur", label: "Background blur", category: "effects", section: "Background", keywords: ["blur", "background"], when: (settings) => Boolean(settings.editorBackgroundImage) && !settings.editorGlassEnabled },
  { id: "fontFamily", label: "Editor font", description: "Font used in the code editor. Custom names must be installed on your system. App theme default follows the selected app theme.", category: "editor", section: "Typography", keywords: ["font", "typeface", "code", "monospace"] },
  { id: "fontSize", label: "Font size", category: "editor", section: "Typography", keywords: ["font", "size", "text"] },
  { id: "lineHeight", label: "Line height", category: "editor", section: "Typography", keywords: ["line", "spacing", "text"] },
  { id: "lineNumbers", label: "Line numbers", description: "Show line numbers beside code.", category: "editor", section: "Display", keywords: ["numbers", "gutter"] },
  { id: "indentGuides", label: "Indent guides", description: "Show vertical guides for indented code.", category: "editor", section: "Display", keywords: ["indent", "guides"] },
  { id: "activeLine", label: "Highlight active line", description: "Highlight line under the caret.", category: "editor", section: "Display", keywords: ["line", "highlight", "caret"] },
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
  { id: "agentEnabledProviderIds", label: "Agent providers", description: "Enabled providers appear in Agents. Arc starts the active provider so models load automatically.", category: "ai", section: "Providers", keywords: ["agent", "provider", "claude", "codex", "opencode", "cursor", "grok", "freepi", "freebuff", "terminal"] },
  { id: "agentHiddenModelIds", label: "Model visibility", description: "Hidden models stay out of the Agents model picker. Open chats keep their current model.", category: "ai", section: "Models", keywords: ["agent", "model", "hide", "hidden", "picker", "list"] },
  { id: "providerUsage", label: "Provider usage", description: "Remaining quota, local history, and forecasts for each provider.", category: "ai", section: "Usage", keywords: ["usage", "quota", "limit", "forecast", "tokens", "cost", "provider"] },
  { id: "agentSpeechToTextEnabled", label: "Speech to text", description: "Show a mic button in the Agents composer to dictate prompts.", category: "speech", section: "Speech to text", keywords: ["speech", "dictation", "voice", "microphone", "mic", "transcribe", "stt"] },
  { id: "agentSpeechToTextModel", label: "Speech model", category: "speech", section: "Speech to text", keywords: ["speech", "model", "whisper", "zipformer", "download"] },
  { id: "agentSpeechToTextModelFiles", label: "Model files", description: "Download or remove the local speech model files.", category: "speech", section: "Speech to text", keywords: ["speech", "model", "files", "download", "remove", "whisper", "zipformer"] },
  { id: "agentSpeechToTextActivation", label: "Mic button and shortcut", description: "Hold the button or shortcut while you speak, or press once to start and again to stop.", category: "speech", section: "Speech to text", keywords: ["push to talk", "toggle", "dictation", "mic", "shortcut"] },
  { id: "agentSpeechToTextShortcut", label: "Dictation shortcut", description: "Starts dictation while the Agents composer is open. Follows the mic button setting. Press Escape to cancel recording a shortcut.", category: "speech", section: "Speech to text", keywords: ["shortcut", "keybinding", "hotkey", "key", "dictation", "push to talk"] },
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
  { id: "updateChannel", label: "Channel", description: "Choose between stable and beta releases.", category: "updates", section: "Version and channel", keywords: ["stable", "beta", "release", "channel"] },
  { id: "remoteVersion", label: "Version", description: "Current Arc version.", category: "updates", section: "Version and channel", keywords: ["version", "about", "release"] },
  { id: "autoCheckUpdates", label: "Check for updates", description: "Check GitHub Releases shortly after launch and every 6 hours.", category: "updates", section: "Automatic updates", keywords: ["update", "automatic", "check"] },
  { id: "autoInstallUpdates", label: "Install updates automatically", description: "Install updates found by automatic checks without asking.", category: "updates", section: "Automatic updates", keywords: ["update", "install", "automatic"] },
];
