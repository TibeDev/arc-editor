import { LoaderCircle, Menu, RefreshCw, RotateCcw, Search, Trash2, X } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { open } from "@tauri-apps/plugin-dialog";
import { appThemeDefinition, DEFAULT_SETTINGS, DEFAULT_THEME, SETTINGS_LIMITS, TAB_SIZES } from '../lib/settings';
import type { AppSettings, AppThemeDefinition, SpeechToTextModelId, ThemeDefinition } from '../lib/settings';
import { formatModelSize } from "../lib/stt";
import { formatShortcut, isModifierKey, shortcutFromEvent } from "../lib/shortcuts";
import type { SttModelInfo } from "../lib/stt";
import { sttApi } from "../lib/sttCommands";
import type { UpdateInfo } from "../lib/updater";
import { remoteApi, useRemoteStatus } from "../lib/remote";
import { errorMessage } from "../lib/errors";
import { agentsApi } from "../lib/agents/api";
import type { AgentProviderInstance, PushStatus } from "../lib/agents/types";
import ProviderIcon from "./agents/ProviderIcon";
import type { PluginConfigurationContribution, PluginConfigurationProperty } from "../lib/pluginRuntime";
import ThemeColorPicker from "./ThemeColorPicker";
import { Badge, Button, Dialog, IconButton, Input, Select } from "../ui";
import "./SettingsPanel.css";

const TERMINAL_PROVIDER_NOTE = "Runs the CLI in the chat; no transcript or notifications.";

type SettingsCategoryId =
  | "appearance"
  | "editor"
  | "terminal"
  | "ai"
  | "files"
  | "remote"
  | "notifications"
  | "updates"
  | "plugins";

type SettingsCategoryDefinition = {
  id: SettingsCategoryId;
  label: string;
  description: string;
};

const settingsCategories: SettingsCategoryDefinition[] = [
  { id: "appearance", label: "Appearance", description: "Theme, colors, and app surfaces." },
  { id: "editor", label: "Editor", description: "Code display, editing, and formatting." },
  { id: "terminal", label: "Terminal", description: "Terminal appearance and behavior." },
  { id: "ai", label: "AI", description: "Agent providers, speech to text, and the default terminal agent." },
  { id: "files", label: "Files", description: "File viewer behavior." },
  { id: "remote", label: "Remote", description: "Remote server and Tailscale access." },
  { id: "notifications", label: "Notifications", description: "In-app status messages and plugin toasts." },
  { id: "updates", label: "Updates", description: "Release channel and automatic updates." },
  { id: "plugins", label: "Plugins", description: "Settings contributed by installed plugins." },
];

const SETTINGS_NAV_GROUPS: { label: string; categories: SettingsCategoryId[] }[] = [
  { label: "Personalize", categories: ["appearance", "editor", "terminal"] },
  { label: "Workspace", categories: ["ai", "files", "remote"] },
  { label: "Application", categories: ["notifications", "updates", "plugins"] },
];

const settingsCategoryStorageKey = "arc.settings.category";
const readSettingsCategory = (): SettingsCategoryId => {
  const saved = localStorage.getItem(settingsCategoryStorageKey);
  const migrated = saved === "typography" ? "appearance" : saved;
  return settingsCategories.some((category) => category.id === migrated) ? migrated as SettingsCategoryId : "appearance";
};
type FontOption = { label: string; value: string };

const interfaceFonts: FontOption[] = [
  { label: "Theme default", value: "" },
  { label: "Allo", value: '"Allo", system-ui, sans-serif' },
  { label: "System UI", value: "system-ui, sans-serif" },
  { label: "Inter", value: "Inter, sans-serif" },
  { label: "Roboto", value: "Roboto, sans-serif" },
  { label: "Noto Sans", value: "'Noto Sans', sans-serif" },
  { label: "Open Sans", value: "'Open Sans', sans-serif" },
  { label: "Lato", value: "Lato, sans-serif" },
  { label: "Ubuntu", value: "Ubuntu, sans-serif" },
  { label: "Segoe UI", value: "'Segoe UI', sans-serif" },
  { label: "Arial", value: "Arial, sans-serif" },
];

const editorFonts: FontOption[] = [
  { label: "JetBrains Mono", value: "'JetBrains Mono', 'SFMono-Regular', Consolas, monospace" },
  { label: "Fira Code", value: "'Fira Code', monospace" },
  { label: "Cascadia Code", value: "'Cascadia Code', monospace" },
  { label: "IBM Plex Mono", value: "'IBM Plex Mono', monospace" },
  { label: "Source Code Pro", value: "'Source Code Pro', monospace" },
  { label: "Iosevka", value: "Iosevka, monospace" },
  { label: "Inconsolata", value: "Inconsolata, monospace" },
  { label: "Hack", value: "Hack, monospace" },
  { label: "Ubuntu Mono", value: "'Ubuntu Mono', monospace" },
  { label: "SF Mono", value: "'SFMono-Regular', Consolas, monospace" },
  { label: "Menlo", value: "Menlo, monospace" },
  { label: "Consolas", value: "Consolas, monospace" },
  { label: "System monospace", value: "ui-monospace, monospace" },
];

const terminalFonts: FontOption[] = [
  { label: "JetBrains Mono", value: "'JetBrains Mono', monospace" },
  ...editorFonts.slice(1),
];

function fontNameFromStack(stack: string) {
  const value = stack.trim();
  const quote = value[0];
  if (quote !== "'" && quote !== '"') return value.split(",")[0].trim();
  let name = "";
  for (let index = 1; index < value.length; index += 1) {
    if (value[index] === "\\" && index + 1 < value.length) {
      name += value[index + 1];
      index += 1;
    } else if (value[index] === quote) {
      return name;
    } else {
      name += value[index];
    }
  }
  return name;
}

function fontStackFromName(name: string, fallback: string) {
  // eslint-disable-next-line no-control-regex -- Font names must not carry control characters.
  const safeName = name.replaceAll(/[\u0000-\u001f\u007f]/g, "").slice(0, 80);
  if (!safeName.trim()) return "";
  return `"${safeName.replaceAll('\\', "\\\\").replaceAll('"', "\\\"")}", ${fallback}`;
}

const genericFonts = new Set(["system-ui", "ui-monospace", "sans-serif", "serif", "monospace"]);
const fontAvailability = new Map<string, boolean>();

function isFontAvailable(stack: string) {
  const family = fontNameFromStack(stack);
  if (genericFonts.has(family.toLowerCase())) return true;
  const cached = fontAvailability.get(family);
  if (cached !== undefined) return cached;
  if (family === "Allo" && document.fonts.check('13px Allo')) {
    fontAvailability.set(family, true);
    return true;
  }
  const context = document.createElement("canvas").getContext("2d");
  if (!context) return false;
  const samples = ["mmmmmmmmmmlliWW", "0123456789", "Arc Editor"];
  const fallbackWidths = samples.map((sample) => ["monospace", "serif", "sans-serif"].map((fallback) => {
    context.font = `72px ${fallback}`;
    return context.measureText(sample).width;
  }));
  const available = samples.some((sample, index) => {
    context.font = `72px ${JSON.stringify(family)}, monospace`;
    const width = context.measureText(sample).width;
    return !fallbackWidths[index].includes(width);
  });
  fontAvailability.set(family, available);
  return available;
}

type SettingsIndexEntry = {
  id: string;
  label: string;
  description?: string;
  category: SettingsCategoryId;
  section: string;
  keywords?: string[];
  when?: (settings: AppSettings) => boolean;
};

const SETTINGS_INDEX: SettingsIndexEntry[] = [
  { id: "appTheme", label: "App theme", description: "App style is independent of the editor color theme. App themes never change colors.", category: "appearance", section: "Theme", keywords: ["theme", "style", "dark mode", "light mode"] },
  { id: "selectedTheme", label: "Color theme", description: "Editor syntax colors.", category: "appearance", section: "Theme", keywords: ["theme", "colors", "dark mode", "light", "syntax"] },
  { id: "themeTransitionEnabled", label: "Theme switch animation", description: "Play a reveal animation when you change the theme.", category: "appearance", section: "Theme", keywords: ["theme", "animation", "transition", "motion", "reveal"] },
  { id: "interfaceFontFamily", label: "Interface font", description: "Font used across the app interface. Custom names must be installed on your system. App theme default follows the selected app theme.", category: "appearance", section: "Interface", keywords: ["font", "typeface", "ui"] },
  { id: "zoomLevel", label: "App zoom", description: "Scale the whole interface.", category: "appearance", section: "Interface", keywords: ["zoom", "scale", "size"] },
  { id: "titleBarEnabled", label: "Custom title bar", description: "Use Arc's title bar. Turn off to use the system window frame.", category: "appearance", section: "Interface", keywords: ["title bar", "window", "frame"] },
  { id: "editorGlassEnabled", label: "Transparency", description: "Apply transparency across app surfaces.", category: "appearance", section: "Effects", keywords: ["glass", "transparency", "blur"] },
  { id: "nativeBackgroundBlurEnabled", label: "Blur desktop background", description: "Use native OS blur when supported. Linux X11 is unsupported; system controls strength.", category: "appearance", section: "Effects", keywords: ["glass", "blur", "background"], when: (settings) => settings.editorGlassEnabled },
  { id: "glassAppTransparency", label: "Window background", category: "appearance", section: "Effects", keywords: ["glass", "transparency"], when: (settings) => settings.editorGlassEnabled },
  { id: "glassSidebarTransparency", label: "File viewer", category: "appearance", section: "Effects", keywords: ["glass", "transparency", "sidebar"], when: (settings) => settings.editorGlassEnabled },
  { id: "editorGlassTransparency", label: "Editor", category: "appearance", section: "Effects", keywords: ["glass", "transparency", "editor"], when: (settings) => settings.editorGlassEnabled },
  { id: "glassTabsTransparency", label: "Tabs and toolbars", category: "appearance", section: "Effects", keywords: ["glass", "transparency", "tabs"], when: (settings) => settings.editorGlassEnabled },
  { id: "glassTerminalTransparency", label: "Terminal", category: "appearance", section: "Effects", keywords: ["glass", "transparency", "terminal"], when: (settings) => settings.editorGlassEnabled },
  { id: "glassFloatingTransparency", label: "Menus and popovers", category: "appearance", section: "Effects", keywords: ["glass", "transparency", "menus"], when: (settings) => settings.editorGlassEnabled },
  { id: "glassControlsTransparency", label: "Inputs and controls", category: "appearance", section: "Effects", keywords: ["glass", "transparency", "controls"], when: (settings) => settings.editorGlassEnabled },
  { id: "resetTransparency", label: "Reset transparency", description: "Restore the default transparency for every surface.", category: "appearance", section: "Effects", keywords: ["glass", "transparency", "reset", "default"], when: (settings) => settings.editorGlassEnabled },
  { id: "editorBackgroundImage", label: "App background", description: "Show an image behind the whole app.", category: "appearance", section: "Background", keywords: ["wallpaper", "background image", "image"] },
  { id: "editorBackgroundTransparency", label: "Background transparency", category: "appearance", section: "Background", keywords: ["transparency", "background"], when: (settings) => Boolean(settings.editorBackgroundImage) && !settings.editorGlassEnabled },
  { id: "editorBackgroundBlur", label: "Background blur", category: "appearance", section: "Background", keywords: ["blur", "background"], when: (settings) => Boolean(settings.editorBackgroundImage) && !settings.editorGlassEnabled },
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
  { id: "agentEnabledProviderIds", label: "Agent providers", description: "Enabled providers appear in Agents. Arc starts the active provider so models load automatically.", category: "ai", section: "Agents", keywords: ["agent", "provider", "claude", "codex", "opencode", "cursor", "grok", "freepi", "freebuff", "terminal"] },
  { id: "agentSpeechToTextEnabled", label: "Speech to text", description: "Show a mic button in the Agents composer to dictate prompts.", category: "ai", section: "Speech to text", keywords: ["speech", "dictation", "voice", "microphone", "mic", "transcribe", "stt"] },
  { id: "agentSpeechToTextModel", label: "Speech model", category: "ai", section: "Speech to text", keywords: ["speech", "model", "whisper", "zipformer", "download"] },
  { id: "agentSpeechToTextActivation", label: "Mic button and shortcut", description: "Hold the button or shortcut while you speak, or press once to start and again to stop.", category: "ai", section: "Speech to text", keywords: ["push to talk", "toggle", "dictation", "mic", "shortcut"] },
  { id: "agentSpeechToTextShortcut", label: "Dictation shortcut", description: "Starts dictation while the Agents composer is open. Follows the mic button setting. Press Escape to cancel recording a shortcut.", category: "ai", section: "Speech to text", keywords: ["shortcut", "keybinding", "hotkey", "key", "dictation", "push to talk"] },
  { id: "agentCli", label: "Default agent", description: "The Build tab opens this agent in a terminal. The command must be installed and available on PATH.", category: "ai", section: "Terminal agent", keywords: ["agent", "cli", "terminal", "build"] },
  { id: "agentCommand", label: "Command template", description: "Use {prompt} where the prompt should go. Without it, Arc appends the prompt.", category: "ai", section: "Terminal agent", keywords: ["agent", "command", "prompt", "custom"], when: (settings) => settings.agentCli === "custom" },
  { id: "showHiddenFiles", label: "Show hidden files", description: "Include dotfiles and hidden folders in workspace tree.", category: "files", section: "Explorer", keywords: ["hidden files", "dotfiles", "hidden", "explorer"] },
  { id: "remotePort", label: "Port", description: "Port used by the remote server.", category: "remote", section: "Server", keywords: ["port", "remote server", "server", "network"] },
  { id: "remoteAutoStart", label: "Start automatically", description: "Start the remote server whenever Arc opens.", category: "remote", section: "Server", keywords: ["auto start", "remote server", "startup"] },
  { id: "remoteTailscale", label: "Show Tailscale link", category: "remote", section: "Tailscale", keywords: ["tailscale", "link", "remote", "network"] },
  { id: "notificationsEnabled", label: "Enable notifications", description: "Show status messages and plugin toasts.", category: "notifications", section: "Behavior", keywords: ["notifications", "toasts", "status"] },
  { id: "agentNotifications", label: "Agent notifications", description: "Show a system notification when a chat finishes while you are not looking at it.", category: "notifications", section: "Agent notifications", keywords: ["agent", "chat", "notification", "finished", "complete"] },
  { id: "closeToTray", label: "Keep Arc running in the tray", description: "Closing the window hides Arc. Agents and the remote server keep running. Quit from the tray to stop them.", category: "notifications", section: "Background", keywords: ["tray", "background", "close", "quit"] },
  { id: "notificationAutoDismiss", label: "Auto-dismiss notifications", description: "Close status messages and plugin toasts by themselves.", category: "notifications", section: "Behavior", keywords: ["notifications", "dismiss", "timer"], when: (settings) => settings.notificationsEnabled },
  { id: "notificationDuration", label: "Auto-dismiss after", category: "notifications", section: "Behavior", keywords: ["notifications", "duration", "timer"], when: (settings) => settings.notificationsEnabled && settings.notificationAutoDismiss },
  { id: "updateChannel", label: "Channel", description: "Choose between stable and beta releases.", category: "updates", section: "Version and channel", keywords: ["stable", "beta", "release", "channel"] },
  { id: "remoteVersion", label: "Version", description: "Current Arc version.", category: "updates", section: "Version and channel", keywords: ["version", "about", "release"] },
  { id: "autoCheckUpdates", label: "Check for updates", description: "Check GitHub Releases shortly after launch and every 6 hours.", category: "updates", section: "Automatic updates", keywords: ["update", "automatic", "check"] },
  { id: "autoInstallUpdates", label: "Install updates automatically", description: "Install updates found by automatic checks without asking.", category: "updates", section: "Automatic updates", keywords: ["update", "install", "automatic"] },
];

const SETTINGS_BY_ID = new Map(SETTINGS_INDEX.map((entry) => [entry.id, entry]));

function SettingsPage({ title, description, hidden, children }: {
  title: string;
  description: string;
  hidden: boolean;
  children: ReactNode;
}) {
  return <section className="settings-page" aria-label={title} hidden={hidden}>
    <header className="settings-page-header">
      <h2 className="settings-page-title">{title}</h2>
      <p className="settings-page-description">{description}</p>
    </header>
    {children}
  </section>;
}

function SettingsSection({ title, description, children }: {
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return <section className="settings-section">
    <h3 className="settings-section-title">{title}</h3>
    {description && <p className="settings-section-description">{description}</p>}
    <div className="settings-card">{children}</div>
  </section>;
}

function SettingRow({ id, label, description, wide = false, children }: {
  id: string;
  label?: ReactNode;
  description?: ReactNode;
  wide?: boolean;
  children: ReactNode;
}) {
  const meta = SETTINGS_BY_ID.get(id);
  const title = label ?? meta?.label ?? id;
  const detail = description ?? meta?.description;
  return <div className={`settings-row${wide ? " settings-row--wide" : ""}`} data-setting-id={id}>
    <div className="settings-row-label">
      <span className="settings-row-title">{title}</span>
      {detail && <span className="settings-row-description">{detail}</span>}
    </div>
    <div className="settings-row-control">{children}</div>
  </div>;
}

function SettingToggleRow({ id, label, description, checked, disabled = false, onChange }: {
  id: string;
  label?: string;
  description?: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}) {
  const meta = SETTINGS_BY_ID.get(id);
  const title = label ?? meta?.label ?? id;
  const detail = description ?? meta?.description;
  return <label className="settings-row settings-row--toggle" data-setting-id={id}>
    <span className="settings-row-label">
      <span className="settings-row-title">{title}</span>
      {detail && <span className="settings-row-description">{detail}</span>}
    </span>
    <span className="settings-row-control">
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(event) => onChange(event.target.checked)} />
    </span>
  </label>;
}

function SettingSlider({ id, value, min, max, step, display, onChange }: {
  id: string;
  value: number;
  min: number;
  max: number;
  step: number;
  display?: string;
  onChange: (value: number) => void;
}) {
  const label = SETTINGS_BY_ID.get(id)?.label ?? id;
  return <SettingRow
    id={id}
    label={<span className="settings-slider-heading"><span>{label}</span><b className="settings-slider-value">{display ?? value}</b></span>}
  >
    <input type="range" min={min} max={max} step={step} value={value} aria-label={label} onChange={(event) => onChange(Number(event.target.value))} />
  </SettingRow>;
}

function FontFamilySetting({ id, value, options, fallback, themeDefault, onChange }: {
  id: string;
  value: string;
  options: FontOption[];
  fallback: string;
  themeDefault: string;
  onChange: (value: string) => void;
}) {
  const label = SETTINGS_BY_ID.get(id)?.label ?? id;
  const allOptions = [{ value: "", label: "App theme default" }, ...options];
  const preset = allOptions.find((option) => option.value === value);
  const customName = preset ? "" : fontNameFromStack(value);
  const [customDraft, setCustomDraft] = useState(customName);
  // eslint-disable-next-line react/set-state-in-effect -- Syncs the custom font draft with saved settings.
  useEffect(() => setCustomDraft(customName), [value]);
  return <SettingRow
    id={id}
    label={label}
    wide
  >
    <div className="settings-font-controls">
      <Select
        value={preset ? value : "__custom"}
        ariaLabel={`${label} preset`}
        options={[
          ...(!preset ? [{ value: "__custom", label: "Custom font name below", disabled: true }] : []),
          ...allOptions.map((option) => ({ value: option.value, label: option.label })),
        ]}
        onChange={(next) => {
          const selected = allOptions.find((option) => option.value === next);
          if (selected) onChange(selected.value);
        }}
      />
      <Input type="text" value={customDraft} aria-label={`Custom ${label.toLowerCase()} family`} placeholder="Enter installed font name" onChange={(event) => {
        setCustomDraft(event.target.value);
        if (event.target.value.trim()) onChange(fontStackFromName(event.target.value, fallback));
      }} onBlur={() => {
        if (!customDraft.trim() && !preset) onChange("");
      }} />
      <div className="settings-font-preview" style={{ fontFamily: value || themeDefault }}>Aa Bb Cc 0123</div>
    </div>
  </SettingRow>;
}

function PluginConfigField({ id, label, property, value, onChange }: {
  id: string;
  label: string;
  property: PluginConfigurationProperty;
  value: unknown;
  onChange: (value: unknown) => void;
}) {
  const [draft, setDraft] = useState(() => typeof value === "object" && value !== null ? JSON.stringify(value, null, 2) : String(value ?? ""));
  const [error, setError] = useState("");
  useEffect(() => {
    if (property.type !== "object" && property.type !== "array") return;
  // eslint-disable-next-line react/set-state-in-effect -- Syncs the plugin JSON draft with saved plugins.
    setDraft(typeof value === "object" && value !== null ? JSON.stringify(value, null, 2) : String(value ?? ""));
  }, [property.type, value]);
  if (property.enum?.length) {
    const selected = property.enum.find((option) => option === value) ?? value;
    return <SettingRow id={id} label={label} description={property.description}>
      <Select
        value={String(selected ?? "")}
        ariaLabel={label}
        options={property.enum.map((option) => ({ value: String(option), label: String(option) }))}
        onChange={(next) => {
          const option = property.enum?.find((entry) => String(entry) === next);
          onChange(option);
        }}
      />
    </SettingRow>;
  }
  if (property.type === "boolean") {
    return <SettingToggleRow id={id} label={label} description={property.description} checked={Boolean(value)} onChange={onChange} />;
  }
  if (property.type === "number" || property.type === "integer") {
    return <SettingRow id={id} label={label} description={property.description}>
      <Input type="number" aria-label={label} value={typeof value === "number" ? value : 0} min={property.minimum} max={property.maximum} onChange={(event) => {
        const parsed = Number(event.target.value);
        onChange(Number.isFinite(parsed) ? (property.type === "integer" ? Math.trunc(parsed) : parsed) : 0);
      }} />
    </SettingRow>;
  }
  if (property.type === "object" || property.type === "array") {
    return <SettingRow id={id} label={label} description={property.description} wide>
      <textarea className="settings-textarea" value={draft} aria-label={label} spellCheck={false} onChange={(event) => {
        setDraft(event.target.value);
        try {
          onChange(JSON.parse(event.target.value));
          setError("");
        } catch {
          setError("Enter valid JSON.");
        }
      }} />
      {error && <span className="settings-note settings-note-error">{error}</span>}
    </SettingRow>;
  }
  return <SettingRow id={id} label={label} description={property.description}>
    <Input type="text" aria-label={label} value={typeof value === "string" ? value : value === undefined || value === null ? "" : String(value)} onChange={(event) => onChange(event.target.value)} />
  </SettingRow>;
}

function ShortcutRecorder({ value, ariaLabel, onChange }: {
  value: string;
  ariaLabel: string;
  onChange: (next: string) => void;
}) {
  const [recording, setRecording] = useState(false);
  const [hint, setHint] = useState("");
  return <>
    <Button
      size="sm"
      aria-label={ariaLabel}
      aria-pressed={recording}
      onClick={() => { setRecording(true); setHint(""); }}
      onBlur={() => setRecording(false)}
      onKeyDown={(event) => {
        if (!recording) return;
        event.preventDefault();
        event.stopPropagation();
        if (event.key === "Escape") { setRecording(false); return; }
        if (isModifierKey(event.nativeEvent)) return;
        const next = shortcutFromEvent(event.nativeEvent);
        if (!next) { setHint("Add Ctrl or Alt, or use F1 to F24."); return; }
        onChange(next);
        setRecording(false);
        setHint("");
      }}
    >
      {recording ? hint || "Press keys…" : value ? formatShortcut(value) : "Set shortcut"}
    </Button>
    {value && !recording && <Button size="sm" variant="ghost" onClick={() => onChange("")}>Clear</Button>}
  </>;
}

function SpeechToTextSettings({ settings, onChange }: {
  settings: AppSettings;
  onChange: (settings: Partial<AppSettings>) => void;
}) {
  const [models, setModels] = useState<SttModelInfo[]>([]);
  const [installing, setInstalling] = useState<SpeechToTextModelId | null>(null);
  const [progress, setProgress] = useState<{ downloaded: number; total: number } | null>(null);
  const [error, setError] = useState("");
  const [consentOpen, setConsentOpen] = useState(false);
  const selectedId = settings.agentSpeechToTextModel;
  const selected = models.find((model) => model.id === selectedId);

  const refresh = () => Promise.all([sttApi.models(), sttApi.status()])
    .then(([nextModels, status]) => {
      setModels(nextModels);
      setInstalling(status.installing);
    })
    .catch(() => undefined);

  useEffect(() => {
    void refresh();
  }, []);

  useEffect(() => {
    if (!installing || progress) return;
    const timer = window.setInterval(() => void refresh(), 1500);
    return () => window.clearInterval(timer);
  }, [installing, progress]);

  const install = async (id: SpeechToTextModelId) => {
    setError("");
    setInstalling(id);
    setProgress({ downloaded: 0, total: models.find((model) => model.id === id)?.size ?? 0 });
    try {
      await sttApi.install(id, (event) => {
        if (event.kind === "progress") setProgress({ downloaded: event.downloaded, total: event.total });
      });
    } catch (installError) {
      setError(`Couldn't download the model. Check your connection and try again. ${errorMessage(installError)}`);
    } finally {
      setInstalling(null);
      setProgress(null);
      await refresh();
    }
  };

  const remove = async (id: SpeechToTextModelId) => {
    setError("");
    try {
      await sttApi.remove(id);
    } catch (removeError) {
      setError(errorMessage(removeError));
    }
    await refresh();
  };

  const percent = progress?.total ? Math.min(100, Math.round((progress.downloaded / progress.total) * 100)) : null;
  const downloading = installing === selectedId;
  const fileStatus = selected?.installed
    ? "Installed. Works offline."
    : downloading
      ? percent === null ? "Downloading…" : `Downloading… ${percent}%`
      : selected
        ? `${formatModelSize(selected.size)} download from Hugging Face.`
        : "Not installed.";
  const modelOptions = models.length
    ? models.map((model) => ({ value: model.id, label: `${model.label}, ${formatModelSize(model.size)}` }))
    : [{ value: selectedId, label: selectedId }];

  return <>
    <SettingsSection title="Speech to text">
      <SettingToggleRow
        id="agentSpeechToTextEnabled"
        checked={settings.agentSpeechToTextEnabled}
        onChange={(enabled) => {
          if (!enabled || selected?.installed) onChange({ agentSpeechToTextEnabled: enabled });
          else setConsentOpen(true);
        }}
      />
      <SettingRow id="agentSpeechToTextModel" description={selected ? `${selected.pros} ${selected.cons}` : undefined}>
        <Select value={selectedId} ariaLabel="Speech model" options={modelOptions} onChange={(next) => onChange({ agentSpeechToTextModel: next as SpeechToTextModelId })} />
      </SettingRow>
      <SettingRow id="agentSpeechToTextModelFiles" label="Model files" description={fileStatus}>
        {selected?.installed
          ? <Button size="sm" variant="ghost" onClick={() => void remove(selectedId)}>Remove model</Button>
          : downloading
            ? <LoaderCircle size={15} className="settings-spin" aria-hidden="true" />
            : <Button size="sm" disabled={installing !== null || !selected} onClick={() => void install(selectedId)}>Download model</Button>}
      </SettingRow>
      <SettingRow id="agentSpeechToTextActivation">
        <Select value={settings.agentSpeechToTextActivation} ariaLabel="Mic button and shortcut" onChange={(next) => onChange({ agentSpeechToTextActivation: next as AppSettings["agentSpeechToTextActivation"] })} options={[
          { value: "push-to-talk", label: "Hold to talk" },
          { value: "toggle", label: "Press to start and stop" },
        ]} />
      </SettingRow>
      <SettingRow id="agentSpeechToTextShortcut">
        <ShortcutRecorder value={settings.agentSpeechToTextShortcut} ariaLabel="Dictation shortcut" onChange={(next) => onChange({ agentSpeechToTextShortcut: next })} />
      </SettingRow>
      {error && <p className="settings-note settings-note-error">{error}</p>}
    </SettingsSection>
    <p className="settings-note">Speech is transcribed on this computer. Audio and text never leave it. English only.</p>
    <Dialog
      open={consentOpen}
      title={`Download ${selected?.label ?? "the speech model"}?`}
      description="Arc downloads the model once from Hugging Face. Speech is transcribed on this computer and never leaves it."
      size="sm"
      closeOnBackdrop
      onClose={() => setConsentOpen(false)}
      footer={<>
        <Button variant="ghost" onClick={() => setConsentOpen(false)}>Cancel</Button>
        <Button disabled={!selected} onClick={() => {
          setConsentOpen(false);
          onChange({ agentSpeechToTextEnabled: true });
          void install(selectedId);
        }}>Download and turn on</Button>
      </>}
    >
      {selected && <dl className="settings-stt-facts">
        <dt>Size</dt>
        <dd>{formatModelSize(selected.size)}</dd>
        <dt>Strengths</dt>
        <dd>{selected.pros}</dd>
        <dt>Limits</dt>
        <dd>{selected.cons}</dd>
      </dl>}
    </Dialog>
  </>;
}

export default function SettingsPanel({
  settings,
  themes,
  appThemes,
  onChange,
  onClose,
  onOpenThemeMaker,
  customThemeIds,
  customAppThemeIds,
  onDeleteTheme,
  onDeleteAppTheme,
  onRefreshThemes,
  pluginConfigurations,
  getPluginConfigValue,
  onUpdatePluginConfig,
  appVersion,
  updateAvailable,
  updateChecking,
  updateInstalling,
  updateProgress,
  updateError,
  onCheckForUpdates,
  onInstallUpdate,
}: {
  settings: AppSettings;
  themes: ThemeDefinition[];
  appThemes: AppThemeDefinition[];
  onChange: (settings: Partial<AppSettings>) => void;
  onClose: () => void;
  onOpenThemeMaker: () => void;
  customThemeIds: Set<string>;
  customAppThemeIds: Set<string>;
  onDeleteTheme: (id: string) => void;
  onDeleteAppTheme: (id: string) => void;
  onRefreshThemes: () => Promise<void>;
  pluginConfigurations?: PluginConfigurationContribution[];
  getPluginConfigValue?: (pluginId: string, key: string, fallback?: unknown) => unknown;
  onUpdatePluginConfig?: (pluginId: string, key: string, value: unknown, scope?: "global" | "workspace") => void;
  appVersion: string;
  updateAvailable: UpdateInfo | null;
  updateChecking: boolean;
  updateInstalling: boolean;
  updateProgress: { downloaded: number; total: number | null };
  updateError: string;
  onCheckForUpdates: () => void;
  onInstallUpdate: () => void;
}) {
  const [activeCategory, setActiveCategory] = useState<SettingsCategoryId>(readSettingsCategory);
  const [navOpen, setNavOpen] = useState(false);
  const [themeSearch, setThemeSearch] = useState("");
  const [appThemeSearch, setAppThemeSearch] = useState("");
  const [themesRefreshing, setThemesRefreshing] = useState(false);
  const [agentProviders, setAgentProviders] = useState<AgentProviderInstance[]>([]);
  const {
    status: remoteStatus,
    busy: remoteBusy,
    error: remoteError,
    run: runRemote,
  } = useRemoteStatus();
  const [pushStatus, setPushStatus] = useState<PushStatus | null>(null);
  const [pushError, setPushError] = useState("");
  const [notificationTestError, setNotificationTestError] = useState("");
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [activeResult, setActiveResult] = useState(0);
  const [pendingJump, setPendingJump] = useState<string | null>(null);
  const [highlightedSetting, setHighlightedSetting] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const searchWrapRef = useRef<HTMLDivElement>(null);
  const searchListId = useId();

  useEffect(() => {
    void agentsApi.listProviders().then(setAgentProviders).catch(() => {});
  }, []);
  useEffect(() => {
    localStorage.setItem(settingsCategoryStorageKey, activeCategory);
  }, [activeCategory]);
  useEffect(() => {
    if (activeCategory !== "notifications") return;
    void agentsApi.pushStatus().then(setPushStatus).catch(() => setPushStatus(null));
  }, [activeCategory]);
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "f") return;
      event.preventDefault();
      searchInputRef.current?.focus();
      searchInputRef.current?.select();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
  useEffect(() => {
    if (!searchOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      if (!searchWrapRef.current?.contains(event.target as Node)) setSearchOpen(false);
    };
    window.addEventListener("mousedown", onPointerDown);
    return () => window.removeEventListener("mousedown", onPointerDown);
  }, [searchOpen]);
  useEffect(() => {
    if (!pendingJump) return;
    const row = document.querySelector<HTMLElement>(`[data-setting-id="${CSS.escape(pendingJump)}"]`);
  // eslint-disable-next-line react/set-state-in-effect -- Applies a pending settings jump after render.
    setPendingJump(null);
    if (!row) return;
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    row.scrollIntoView({ block: "center", behavior: reducedMotion ? "auto" : "smooth" });
    row.querySelector<HTMLElement>('input:not([type="hidden"]), select, button, textarea, [tabindex="0"]')?.focus({ preventScroll: true });
    setHighlightedSetting(pendingJump);
  }, [pendingJump]);
  useEffect(() => {
    if (!highlightedSetting) return;
    const timer = window.setTimeout(() => setHighlightedSetting(null), 1200);
    return () => window.clearTimeout(timer);
  }, [highlightedSetting]);
  useEffect(() => {
    const rows = document.querySelectorAll<HTMLElement>("[data-setting-id]");
    if (!rows.length) return;
    for (const row of rows) row.removeAttribute("data-setting-highlighted");
    if (!highlightedSetting) return;
    document.querySelector<HTMLElement>(`[data-setting-id="${CSS.escape(highlightedSetting)}"]`)?.setAttribute("data-setting-highlighted", "true");
  }, [highlightedSetting]);

  const settingsIndex = useMemo<SettingsIndexEntry[]>(() => [
    ...SETTINGS_INDEX,
    {
      id: "updateAvailable",
      label: "Update available",
      description: "Install the downloaded update.",
      category: "updates",
      section: "Automatic updates",
      keywords: ["update", "install", "available"],
      when: () => Boolean(updateAvailable),
    },
    ...(pluginConfigurations ?? []).flatMap((contribution) => Object.entries(contribution.properties).map(([key, property]) => ({
      id: `${contribution.id}-${key}`,
      label: key,
      description: property.description,
      category: "plugins" as const,
      section: contribution.title,
      keywords: [contribution.pluginName],
    }))),
  ], [pluginConfigurations, updateAvailable]);

  useEffect(() => {
    if (!import.meta.env.DEV) return;
    const rendered = new Set(Array.from(document.querySelectorAll<HTMLElement>("[data-setting-id]"), (row) => row.dataset.settingId ?? ""));
    const expected = new Set(settingsIndex.filter((entry) => entry.when?.(settings) !== false).map((entry) => entry.id));
    for (const id of expected) if (!rendered.has(id)) console.warn(`[settings] Missing row for search entry "${id}".`);
    for (const id of rendered) if (!expected.has(id)) console.warn(`[settings] Row "${id}" is missing from the search index.`);
  }, [settings, settingsIndex]);

  const availableFonts = useMemo(() => ({
    interface: interfaceFonts.filter((option) => !option.value || isFontAvailable(option.value)),
    editor: editorFonts.filter((option) => isFontAvailable(option.value)),
    terminal: terminalFonts.filter((option) => isFontAvailable(option.value)),
  }), []);
  const filteredThemes = useMemo(() => themes.filter((theme) => theme.name.toLowerCase().includes(themeSearch.toLowerCase())), [themeSearch, themes]);
  const filteredAppThemes = useMemo(() => {
    const query = appThemeSearch.trim().toLowerCase();
    if (!query) return appThemes;
    return appThemes.filter((theme) =>
      `${theme.name} ${theme.description} ${theme.tags.join(" ")}`.toLowerCase().includes(query),
    );
  }, [appThemeSearch, appThemes]);
  const selectedTheme = themes.find((theme) => theme.id === settings.selectedTheme) ?? DEFAULT_THEME;
  const terminalSelectionColor = settings.terminalSelectionColor || selectedTheme.colors.selection.slice(0, 7);
  const refreshThemes = async () => {
    if (themesRefreshing) return;
    setThemesRefreshing(true);
    try {
      await onRefreshThemes();
    } finally {
      setThemesRefreshing(false);
    }
  };
  const updatePercent = updateProgress.total
    ? Math.min(100, Math.round((updateProgress.downloaded / updateProgress.total) * 100))
    : null;
  const searchResults = useMemo(() => {
    const tokens = searchQuery.toLowerCase().trim().split(/\s+/).filter(Boolean);
    if (!tokens.length) return [];
    return settingsIndex.filter((entry) => {
      if (entry.when?.(settings) === false) return false;
      const category = settingsCategories.find((item) => item.id === entry.category);
      const haystack = [entry.label, entry.description ?? "", category?.label ?? "", entry.section, ...(entry.keywords ?? [])].join(" ").toLowerCase();
      return tokens.every((token) => haystack.includes(token));
    });
  }, [searchQuery, settings, settingsIndex]);
  const activeResultIndex = searchResults.length ? Math.min(activeResult, searchResults.length - 1) : 0;
  const resultsOpen = searchOpen && searchQuery.trim().length > 0;

  const selectCategory = (id: SettingsCategoryId) => {
    setActiveCategory(id);
    setNavOpen(false);
    setPendingJump(null);
    setSearchOpen(false);
    scrollRef.current?.scrollTo({ top: 0 });
  };
  const selectSearchResult = (entry: SettingsIndexEntry) => {
    setSearchOpen(false);
    setSearchQuery("");
    setActiveResult(0);
    setActiveCategory(entry.category);
    setNavOpen(false);
    setPendingJump(entry.id);
  };
  const transparency = (key: "glassAppTransparency" | "glassSidebarTransparency" | "editorGlassTransparency" | "glassTabsTransparency" | "glassTerminalTransparency" | "glassFloatingTransparency" | "glassSettingsTransparency" | "glassControlsTransparency") => <SettingSlider
    key={key}
    id={key}
    value={settings[key]}
    min={SETTINGS_LIMITS.transparency.min}
    max={SETTINGS_LIMITS.transparency.max}
    step={SETTINGS_LIMITS.transparency.step}
    display={`${settings[key]}%`}
    onChange={(value) => onChange({ [key]: value })}
  />;
  const toggle = (key: keyof AppSettings) => <SettingToggleRow
    key={key}
    id={key}
    checked={Boolean(settings[key])}
    onChange={(checked) => onChange({ [key]: checked })}
  />;
  const editorBackgroundName = settings.editorBackgroundImage.split(/[\\/]/).pop() ?? "";
  const chooseEditorBackground = async () => {
    try {
      const selected = await open({
        multiple: false,
        directory: false,
        title: "Choose app background",
        filters: [{ name: "Images", extensions: ["png", "jpg", "jpeg", "webp", "gif", "bmp", "avif"] }],
      });
      if (typeof selected === "string") onChange({ editorBackgroundImage: selected });
    } catch {
      // Dialog is unavailable outside Tauri.
    }
  };

  const sendTestNotification = async () => {
    setNotificationTestError("");
    try {
      await agentsApi.testNotification();
    } catch (error) {
      setNotificationTestError(
        errorMessage(error),
      );
    }
  };

  const sendTestPush = async () => {
    setPushError("");
    try {
      await agentsApi.testPush();
    } catch (error) {
      setPushError(errorMessage(error));
    }
  };

  const changeRemotePort = async (port: number) => {
    if (!remoteStatus || !Number.isFinite(port) || port === remoteStatus.port) return;
    await runRemote(() =>
      remoteApi.configSet({
        enabled: remoteStatus.enabled,
        port,
        allowedHosts: remoteStatus.allowedHosts,
        publicHost: remoteStatus.publicHost,
      }),
    );
  };

  const setRemoteAutoStart = (enabled: boolean) =>
    runRemote(() => remoteApi.setAutoStart(enabled));

  const setRemoteLan = (enabled: boolean) =>
    runRemote(() => remoteApi.setLan(enabled));

  const setRemoteTailscale = (enabled: boolean) =>
    runRemote(() => remoteApi.setTailscale(enabled));

  return <Dialog open title="Settings" size="lg" className="settings-dialog" closeOnBackdrop onClose={onClose} initialFocusRef={searchInputRef}>
    <section className="settings-panel" aria-label="Settings">
      <header className="settings-header">
        <IconButton className="settings-nav-toggle" label="Toggle settings menu" aria-expanded={navOpen} onClick={() => setNavOpen((current) => !current)}>
          <Menu size={16} />
        </IconButton>
        <h2 className="settings-header-title">Settings</h2>
        <div className="settings-search-wrap" ref={searchWrapRef} onKeyDown={(event) => {
          if (event.key !== "Escape" || !searchQuery) return;
          event.preventDefault();
          event.stopPropagation();
          setSearchQuery("");
          setSearchOpen(false);
        }}>
          <Input
            ref={searchInputRef}
            className="settings-search-input"
            type="text"
            role="combobox"
            aria-label="Search settings"
            aria-expanded={resultsOpen}
            aria-controls={searchListId}
            aria-autocomplete="list"
            aria-activedescendant={resultsOpen && searchResults.length ? `${searchListId}-option-${activeResultIndex}` : undefined}
            placeholder="Search settings"
            leading={<Search size={14} />}
            value={searchQuery}
            onFocus={() => setSearchOpen(Boolean(searchQuery.trim()))}
            onChange={(event) => {
              const value = event.target.value;
              setSearchQuery(value);
              setSearchOpen(Boolean(value.trim()));
              setActiveResult(0);
            }}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                if (!searchQuery) return;
                event.preventDefault();
                event.stopPropagation();
                setSearchQuery("");
                setSearchOpen(false);
                return;
              }
              if (!resultsOpen || !searchResults.length) return;
              if (event.key === "ArrowDown") {
                event.preventDefault();
                setActiveResult((activeResultIndex + 1) % searchResults.length);
                return;
              }
              if (event.key === "ArrowUp") {
                event.preventDefault();
                setActiveResult((activeResultIndex - 1 + searchResults.length) % searchResults.length);
                return;
              }
              if (event.key === "Enter") {
                event.preventDefault();
                selectSearchResult(searchResults[activeResultIndex]);
              }
            }}
          />
          {resultsOpen && <div className="settings-search-results" id={searchListId} role={searchResults.length ? "listbox" : undefined} aria-label="Settings search results">
            {searchResults.map((entry, index) => {
              const category = settingsCategories.find((item) => item.id === entry.category);
              return <Button
                key={entry.id}
                id={`${searchListId}-option-${index}`}
                variant="ghost"
                role="option"
                aria-selected={index === activeResultIndex}
                className={`settings-search-result${index === activeResultIndex ? " is-active" : ""}`}
                onMouseEnter={() => setActiveResult(index)}
                onClick={() => selectSearchResult(entry)}
              >
                <span className="settings-search-result-label">{entry.label}</span>
                <span className="settings-search-result-path">{category?.label ?? entry.category} / {entry.section}</span>
              </Button>;
            })}
            {!searchResults.length && <div className="settings-search-empty">
              <p>No settings match &quot;{searchQuery}&quot;.</p>
              <div className="settings-search-suggestions">
                {(["appearance", "editor", "terminal"] as const).map((id) => {
                  const category = settingsCategories.find((item) => item.id === id);
                  return category ? <Button key={id} variant="ghost" onClick={() => selectCategory(id)}>{category.label}</Button> : null;
                })}
              </div>
            </div>}
          </div>}
        </div>
        <IconButton label="Close settings" onClick={onClose}><X size={16} /></IconButton>
      </header>
      <div className="settings-layout">
        {navOpen && <button type="button" className="settings-nav-scrim" aria-label="Close settings menu" onClick={() => setNavOpen(false)} />}
        <nav className={`settings-nav${navOpen ? " open" : ""}`} aria-label="Settings categories">
          <div className="settings-nav-list">
            {SETTINGS_NAV_GROUPS.map((group) => <div className="settings-nav-group" key={group.label}>
              <p className="settings-nav-caption">{group.label}</p>
              {group.categories.map((id) => {
                const category = settingsCategories.find((item) => item.id === id);
                return category ? <button type="button" key={id} className="settings-nav-button" aria-current={activeCategory === id ? "page" : undefined} onClick={() => selectCategory(id)}>{category.label}</button> : null;
              })}
            </div>)}
          </div>
          <div className="settings-nav-footer">
            <Button variant="ghost" className="settings-reset" title="Reset all settings" onClick={() => setResetConfirmOpen(true)}><RotateCcw size={15} /> Reset all settings</Button>
          </div>
        </nav>
        <section className="settings-main" aria-label="Settings content">
          <div className="settings-scroll" ref={scrollRef}>
            <SettingsPage title="Appearance" description="Theme, colors, and app surfaces." hidden={activeCategory !== "appearance"}>
              <SettingsSection title="Theme">
                <SettingRow id="appTheme" wide>
                  <Input className="settings-theme-search" leading={<Search size={14} />} value={appThemeSearch} onChange={(event) => setAppThemeSearch(event.target.value)} placeholder="Search app themes" aria-label="Search app themes" />
                  <div className="theme-list" role="list" aria-label="App themes">
                    {filteredAppThemes.map((theme) => {
                      const active = settings.appTheme === theme.id;
                      return <div className={`theme-choice app-theme-choice ${active ? "active" : ""}`} key={theme.id} role="listitem">
                        <Button type="button" aria-pressed={active} onClick={() => onChange({ appTheme: theme.id })}>
                          <span className="theme-choice-name">{theme.name}<small>{customAppThemeIds.has(theme.id) ? "Custom" : "Built-in"}</small></span>
                          {theme.description && <span className="app-theme-choice-description">{theme.description}</span>}
                          {theme.tags.length > 0 && <span className="app-theme-choice-tags">{theme.tags.map((tag) => <span key={tag}>{tag}</span>)}</span>}
                        </Button>
                        {customAppThemeIds.has(theme.id) && <IconButton size="sm" className="theme-remove" label={`Remove ${theme.name}`} onClick={() => onDeleteAppTheme(theme.id)}><Trash2 size={15} /></IconButton>}
                      </div>;
                    })}
                    {!filteredAppThemes.length && <div className="theme-list-empty">No matching app themes.</div>}
                  </div>
                  <div className="settings-inline"><Button size="sm" variant="ghost" loading={themesRefreshing} onClick={() => void refreshThemes()}><RefreshCw size={14} /> Refresh</Button></div>
                </SettingRow>
                <SettingRow id="selectedTheme" wide>
                  <Input className="settings-theme-search" leading={<Search size={14} />} value={themeSearch} onChange={(event) => setThemeSearch(event.target.value)} placeholder="Search color themes" aria-label="Search color themes" />
                  <div className="theme-list" role="list" aria-label="Editor color themes">
                    {filteredThemes.map((theme) => <div className={`theme-choice ${settings.selectedTheme === theme.id ? "active" : ""}`} key={theme.id} role="listitem">
                      <button type="button" aria-pressed={settings.selectedTheme === theme.id} onClick={() => onChange({ selectedTheme: theme.id })}>
                        <span className="theme-choice-name">{theme.name}<small>{customThemeIds.has(theme.id) ? "Custom" : "Built-in"}</small></span>
                        <span className="theme-swatches" aria-hidden="true">{[theme.colors.background, theme.colors.keyword, theme.colors.string, theme.colors.function].map((color, index) => <i key={index} style={{ background: color }} />)}</span>
                      </button>
                      {customThemeIds.has(theme.id) && <IconButton size="sm" className="theme-remove" label={`Remove ${theme.name}`} onClick={() => onDeleteTheme(theme.id)}><Trash2 size={15} /></IconButton>}
                    </div>)}
                    {!filteredThemes.length && <div className="theme-list-empty">No matching themes.</div>}
                  </div>
                  <div className="settings-inline">
                    <Button size="sm" onClick={onOpenThemeMaker}>Open Theme Maker</Button>
                    <Button size="sm" variant="ghost" loading={themesRefreshing} onClick={() => void refreshThemes()}><RefreshCw size={14} /> Refresh</Button>
                  </div>
                </SettingRow>
                {toggle("themeTransitionEnabled")}
              </SettingsSection>
              <SettingsSection title="Interface">
                <FontFamilySetting id="interfaceFontFamily" value={settings.interfaceFontFamily} options={availableFonts.interface} fallback="sans-serif" themeDefault={appThemeDefinition(settings.appTheme).interfaceFont} onChange={(interfaceFontFamily) => onChange({ interfaceFontFamily })} />
                <SettingSlider id="zoomLevel" value={settings.zoomLevel} min={SETTINGS_LIMITS.zoomLevel.min} max={SETTINGS_LIMITS.zoomLevel.max} step={SETTINGS_LIMITS.zoomLevel.step} display={`${Math.round(settings.zoomLevel * 100)}%`} onChange={(zoomLevel) => onChange({ zoomLevel })} />
                {toggle("titleBarEnabled")}
              </SettingsSection>
              <SettingsSection title="Effects">
                {toggle("editorGlassEnabled")}
                {settings.editorGlassEnabled && <>
                  {toggle("nativeBackgroundBlurEnabled")}
                  {transparency("glassAppTransparency")}
                  {transparency("glassSidebarTransparency")}
                  {transparency("editorGlassTransparency")}
                  {transparency("glassTabsTransparency")}
                  {transparency("glassTerminalTransparency")}
                  {transparency("glassFloatingTransparency")}
                  {transparency("glassControlsTransparency")}
                  <SettingRow id="resetTransparency">
                    <Button size="sm" onClick={() => onChange({
                      glassAppTransparency: DEFAULT_SETTINGS.glassAppTransparency,
                      glassSidebarTransparency: DEFAULT_SETTINGS.glassSidebarTransparency,
                      editorGlassTransparency: DEFAULT_SETTINGS.editorGlassTransparency,
                      glassTabsTransparency: DEFAULT_SETTINGS.glassTabsTransparency,
                      glassTerminalTransparency: DEFAULT_SETTINGS.glassTerminalTransparency,
                      glassFloatingTransparency: DEFAULT_SETTINGS.glassFloatingTransparency,
                      glassSettingsTransparency: DEFAULT_SETTINGS.glassSettingsTransparency,
                      glassControlsTransparency: DEFAULT_SETTINGS.glassControlsTransparency,
                    })}><RotateCcw size={14} /> Reset</Button>
                  </SettingRow>
                </>}
              </SettingsSection>
              <SettingsSection title="Background">
                <SettingRow id="editorBackgroundImage" wide>
                  <div className="settings-inline">
                    <Button size="sm" onClick={() => void chooseEditorBackground()}>Choose image</Button>
                    {settings.editorBackgroundImage && <Button size="sm" variant="ghost" onClick={() => onChange({ editorBackgroundImage: "" })}>Remove</Button>}
                  </div>
                  {settings.editorBackgroundImage && <span className="settings-value">{editorBackgroundName}</span>}
                  {settings.editorBackgroundImage && settings.editorGlassEnabled && <p className="settings-note">Disabled while transparency is enabled. Turn off Transparency above to use it.</p>}
                </SettingRow>
                {settings.editorBackgroundImage && !settings.editorGlassEnabled && <>
                  <SettingSlider id="editorBackgroundTransparency" value={settings.editorBackgroundTransparency} min={SETTINGS_LIMITS.transparency.min} max={SETTINGS_LIMITS.transparency.max} step={SETTINGS_LIMITS.transparency.step} display={`${settings.editorBackgroundTransparency}%`} onChange={(editorBackgroundTransparency) => onChange({ editorBackgroundTransparency })} />
                  <SettingSlider id="editorBackgroundBlur" value={settings.editorBackgroundBlur} min={SETTINGS_LIMITS.editorBackgroundBlur.min} max={SETTINGS_LIMITS.editorBackgroundBlur.max} step={SETTINGS_LIMITS.editorBackgroundBlur.step} display={`${settings.editorBackgroundBlur}px`} onChange={(editorBackgroundBlur) => onChange({ editorBackgroundBlur })} />
                </>}
              </SettingsSection>
            </SettingsPage>
            <SettingsPage title="Editor" description="Code display, editing, and formatting." hidden={activeCategory !== "editor"}>
              <SettingsSection title="Typography">
                <FontFamilySetting id="fontFamily" value={settings.fontFamily} options={availableFonts.editor} fallback="monospace" themeDefault={appThemeDefinition(settings.appTheme).editorFont} onChange={(fontFamily) => onChange({ fontFamily })} />
                <SettingSlider id="fontSize" value={settings.fontSize} min={SETTINGS_LIMITS.fontSize.min} max={SETTINGS_LIMITS.fontSize.max} step={SETTINGS_LIMITS.fontSize.step} display={`${settings.fontSize}px`} onChange={(fontSize) => onChange({ fontSize })} />
                <SettingSlider id="lineHeight" value={settings.lineHeight} min={SETTINGS_LIMITS.lineHeight.min} max={SETTINGS_LIMITS.lineHeight.max} step={SETTINGS_LIMITS.lineHeight.step} display={settings.lineHeight.toFixed(1)} onChange={(lineHeight) => onChange({ lineHeight })} />
              </SettingsSection>
              <SettingsSection title="Display">
                {toggle("lineNumbers")}
                {toggle("indentGuides")}
                {toggle("activeLine")}
                {toggle("wordWrap")}
              </SettingsSection>
              <SettingsSection title="Editing">
                {toggle("autocomplete")}
                {toggle("autoCloseBrackets")}
                {toggle("bracketMatching")}
                {toggle("autoIndent")}
                <SettingRow id="tabSize">
                  <Select value={String(settings.tabSize)} ariaLabel="Tab size" onChange={(next) => onChange({ tabSize: Number(next) })} options={TAB_SIZES.map((size) => ({ value: String(size), label: `${size} spaces` }))} />
                </SettingRow>
              </SettingsSection>
              <SettingsSection title="Formatting">
                {toggle("prettierOnSave")}
                <div className="settings-note">Format current file: <kbd>Alt</kbd> + <kbd>Shift</kbd> + <kbd>F</kbd></div>
              </SettingsSection>
              <p className="settings-note"><kbd>Ctrl</kbd> <kbd>+</kbd> / <kbd>-</kbd> / <kbd>0</kbd> zooms the app, or changes editor font size when a code editor is focused.</p>
            </SettingsPage>
            <SettingsPage title="Terminal" description="Terminal appearance and behavior." hidden={activeCategory !== "terminal"}>
              <SettingsSection title="Appearance">
                <FontFamilySetting id="terminalFontFamily" value={settings.terminalFontFamily} options={availableFonts.terminal} fallback="monospace" themeDefault={appThemeDefinition(settings.appTheme).terminalFont} onChange={(terminalFontFamily) => onChange({ terminalFontFamily })} />
                <SettingSlider id="terminalFontSize" value={settings.terminalFontSize} min={SETTINGS_LIMITS.terminalFontSize.min} max={SETTINGS_LIMITS.terminalFontSize.max} step={SETTINGS_LIMITS.terminalFontSize.step} display={`${settings.terminalFontSize}px`} onChange={(terminalFontSize) => onChange({ terminalFontSize })} />
                <SettingRow id="terminalCursorStyle">
                  <Select value={settings.terminalCursorStyle} ariaLabel="Cursor shape" onChange={(next) => onChange({ terminalCursorStyle: next as AppSettings["terminalCursorStyle"] })} options={[{ value: "block", label: "Block" }, { value: "underline", label: "Underline" }, { value: "bar", label: "Bar" }]} />
                </SettingRow>
                <SettingRow id="terminalSelectionColor">
                  <div className="settings-inline">
                    <ThemeColorPicker label="Selection color" value={terminalSelectionColor} onChange={(value) => onChange({ terminalSelectionColor: value })} />
                    {settings.terminalSelectionColor && <Button size="sm" variant="ghost" onClick={() => onChange({ terminalSelectionColor: "" })}>Use theme selection color</Button>}
                  </div>
                </SettingRow>
              </SettingsSection>
              <SettingsSection title="Behavior">
                {toggle("terminalShowTitle")}
                <SettingSlider id="terminalScrollback" value={settings.terminalScrollback} min={SETTINGS_LIMITS.terminalScrollback.min} max={SETTINGS_LIMITS.terminalScrollback.max} step={SETTINGS_LIMITS.terminalScrollback.step} display={String(settings.terminalScrollback)} onChange={(terminalScrollback) => onChange({ terminalScrollback })} />
                <SettingSlider id="terminalPadding" value={settings.terminalPadding} min={SETTINGS_LIMITS.terminalPadding.min} max={SETTINGS_LIMITS.terminalPadding.max} step={SETTINGS_LIMITS.terminalPadding.step} display={`${settings.terminalPadding}px`} onChange={(terminalPadding) => onChange({ terminalPadding })} />
              </SettingsSection>
            </SettingsPage>
            <SettingsPage title="AI" description="Agent providers, speech to text, and the default terminal agent." hidden={activeCategory !== "ai"}>
              <SettingsSection title="Agents">
                <SettingRow id="agentEnabledProviderIds" wide>
                  <div className="settings-provider-grid">
                    {agentProviders.map((provider) => {
                      const enabled = settings.agentEnabledProviderIds.includes(provider.id);
                      const terminal = provider.kind === "terminal";
                      return <Button
                        variant="ghost"
                        key={provider.id}
                        aria-pressed={enabled}
                        title={terminal ? TERMINAL_PROVIDER_NOTE : undefined}
                        className={`settings-provider-card${enabled ? " enabled" : ""}`}
                        onClick={() => onChange({
                          agentEnabledProviderIds: enabled
                            ? settings.agentEnabledProviderIds.filter((id) => id !== provider.id)
                            : [...settings.agentEnabledProviderIds, provider.id],
                        })}
                      >
                        <span className="settings-provider-title"><ProviderIcon driver={provider.driver} size={14} /><strong>{provider.label}</strong>{terminal && <Badge>Terminal</Badge>}</span>
                        <span className="settings-provider-switch" aria-hidden="true"><i /></span>
                      </Button>;
                    })}
                    {agentProviders.length === 0 && <p className="settings-note">Open Agents once to load providers.</p>}
                  </div>
                  {agentProviders.some((provider) => provider.kind === "terminal") && <p className="settings-note">Terminal providers: {TERMINAL_PROVIDER_NOTE}</p>}
                </SettingRow>
              </SettingsSection>
              <SpeechToTextSettings settings={settings} onChange={onChange} />
              <SettingsSection title="Terminal agent">
                <SettingRow id="agentCli">
                  <Select value={settings.agentCli} ariaLabel="Default agent" onChange={(next) => onChange({ agentCli: next as AppSettings["agentCli"] })} options={[
                    { value: "opencode", label: "OpenCode" },
                    { value: "claude", label: "Claude Code" },
                    { value: "codex", label: "Codex" },
                    { value: "custom", label: "Custom command" },
                  ]} />
                </SettingRow>
                {settings.agentCli === "custom" && <SettingRow id="agentCommand">
                  <Input type="text" aria-label="Command template" value={settings.agentCommand} placeholder={'my-agent --prompt "{prompt}"'} onChange={(event) => onChange({ agentCommand: event.target.value })} />
                </SettingRow>}
              </SettingsSection>
            </SettingsPage>
            <SettingsPage title="Files" description="File viewer behavior." hidden={activeCategory !== "files"}>
              <SettingsSection title="Explorer">
                {toggle("showHiddenFiles")}
              </SettingsSection>
            </SettingsPage>
            <SettingsPage title="Remote" description="Remote server and Tailscale access." hidden={activeCategory !== "remote"}>
              <SettingsSection title="Server">
                <SettingRow id="remotePort">
                  <Input type="number" aria-label="Port" min={1024} max={65535} defaultValue={remoteStatus?.port ?? 4780} key={remoteStatus?.port} disabled={!remoteStatus || remoteBusy} onBlur={(event) => void changeRemotePort(Number(event.target.value))} />
                </SettingRow>
                <SettingToggleRow id="remoteAutoStart" label="Start automatically" description="Start the remote server whenever Arc opens." checked={remoteStatus?.autoStart ?? false} disabled={!remoteStatus || remoteBusy} onChange={(enabled) => void setRemoteAutoStart(enabled)} />
                <p className="settings-note">{remoteStatus?.running ? "Server is running." : "Server is stopped. Start it from the Remote Development panel."}</p>
                <SettingToggleRow id="remoteLan" label="Allow home network access" description="Listen on every network interface instead of only this computer and Tailscale." checked={remoteStatus?.lanEnabled ?? false} disabled={!remoteStatus || remoteBusy} onChange={(enabled) => void setRemoteLan(enabled)} />
                {remoteStatus?.lanEnabled && <p className="settings-note settings-note-warning">Home network access uses unencrypted HTTP. Anyone on the network who sees the link can control agents on this computer. Use Tailscale when you can.</p>}
                {remoteError && <p className="settings-note settings-note-error">{remoteError}</p>}
              </SettingsSection>
              <SettingsSection title="Tailscale">
                <SettingToggleRow id="remoteTailscale" label="Show Tailscale link" checked={remoteStatus?.tailscaleEnabled ?? false} disabled={!remoteStatus || remoteBusy} onChange={(enabled) => void setRemoteTailscale(enabled)} />
              </SettingsSection>
            </SettingsPage>
            <SettingsPage title="Notifications" description="In-app status messages, chat completion alerts, and background behavior." hidden={activeCategory !== "notifications"}>
              <SettingsSection title="Background">
                {toggle("closeToTray")}
              </SettingsSection>
              <SettingsSection title="Agent notifications">
                {toggle("agentNotifications")}
                <SettingRow id="agentNotificationTest" label="Send test notification" description="Checks that Arc can reach the system notification service.">
                  <Button size="sm" onClick={() => void sendTestNotification()}>Send test</Button>
                </SettingRow>
                {notificationTestError && <p className="settings-note settings-note-error">{notificationTestError}</p>}
              </SettingsSection>
              <SettingsSection title="Browser push">
                <SettingRow
                  id="browserPushTest"
                  label="Send push test"
                  description={pushStatus ? `${pushStatus.webSubscriptions} browser subscription(s) registered.` : "Push status is unavailable."}
                >
                  <Button size="sm" onClick={() => void sendTestPush()}>Send test</Button>
                </SettingRow>
                {pushError && <p className="settings-note settings-note-error">{pushError}</p>}
              </SettingsSection>
              <SettingsSection title="Behavior">
                {toggle("notificationsEnabled")}
                {settings.notificationsEnabled && <>
                  {toggle("notificationAutoDismiss")}
                  {settings.notificationAutoDismiss && <SettingSlider id="notificationDuration" value={settings.notificationDuration} min={SETTINGS_LIMITS.notificationDuration.min} max={SETTINGS_LIMITS.notificationDuration.max} step={SETTINGS_LIMITS.notificationDuration.step} display={`${settings.notificationDuration}s`} onChange={(notificationDuration) => onChange({ notificationDuration })} />}
                </>}
              </SettingsSection>
              <p className="settings-note">Hover over a notification to pause its timer.</p>
            </SettingsPage>
            <SettingsPage title="Updates" description="Release channel and automatic updates." hidden={activeCategory !== "updates"}>
              <SettingsSection title="Version and channel">
                <SettingRow id="updateChannel">
                  <Select value={settings.updateChannel} ariaLabel="Channel" onChange={(next) => onChange({ updateChannel: next as AppSettings["updateChannel"] })} options={[{ value: "stable", label: "Stable" }, { value: "beta", label: "Beta" }]} />
                </SettingRow>
                <SettingRow id="remoteVersion" label="Version" description={`Current version: ${appVersion || "unknown"}`}>
                  <div className="settings-inline">
                    <IconButton label="Check for updates" disabled={updateChecking || updateInstalling} onClick={onCheckForUpdates}>{updateChecking ? <LoaderCircle size={15} className="settings-spin" /> : <RefreshCw size={15} />}</IconButton>
                  </div>
                </SettingRow>
              </SettingsSection>
              <SettingsSection title="Automatic updates">
                {toggle("autoCheckUpdates")}
                {toggle("autoInstallUpdates")}
                {updateAvailable && <SettingRow id="updateAvailable" label={`Arc ${updateAvailable.version} is available`} description={`You have ${updateAvailable.currentVersion}.`} wide>
                  {updateAvailable.notes && <p className="settings-note settings-update-notes">{updateAvailable.notes}</p>}
                  <div className="settings-inline"><Button size="sm" disabled={updateInstalling || updateChecking} onClick={onInstallUpdate}>Install update</Button></div>
                </SettingRow>}
              </SettingsSection>
              <p className="settings-note">Automatic checks run only in packaged builds.</p>
              {updateError && <p className="settings-note settings-note-error">{updateError}</p>}
              {updateInstalling && <p className="settings-note">{updatePercent === null ? "Downloading update…" : `Downloading update… ${updatePercent}%`}</p>}
            </SettingsPage>
            <SettingsPage title="Plugins" description="Settings contributed by installed plugins." hidden={activeCategory !== "plugins"}>
              {(!pluginConfigurations || pluginConfigurations.length === 0) && <SettingsSection title="Plugin settings">
                <p className="settings-empty">No installed plugin contributes settings.</p>
              </SettingsSection>}
              {pluginConfigurations?.map((contribution) => <SettingsSection title={contribution.title} description={contribution.pluginName} key={contribution.id}>
                {Object.entries(contribution.properties).map(([key, property]) => <PluginConfigField
                  key={key}
                  id={`${contribution.id}-${key}`}
                  label={key}
                  property={property}
                  value={getPluginConfigValue?.(contribution.pluginId, key, property.default) ?? property.default}
                  onChange={(value) => onUpdatePluginConfig?.(contribution.pluginId, key, value, property.scope)}
                />)}
              </SettingsSection>)}
            </SettingsPage>
          </div>
        </section>
      </div>
    </section>
    <Dialog
      open={resetConfirmOpen}
      title="Reset all settings?"
      description="Every app setting returns to its default. This cannot be undone."
      size="sm"
      closeOnBackdrop
      onClose={() => setResetConfirmOpen(false)}
      footer={<>
        <Button variant="ghost" onClick={() => setResetConfirmOpen(false)}>Cancel</Button>
        <Button variant="danger" onClick={() => {
          onChange({ ...DEFAULT_SETTINGS });
          setResetConfirmOpen(false);
        }}>Reset everything</Button>
      </>}
    />
  </Dialog>;
}
