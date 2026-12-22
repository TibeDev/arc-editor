import { LoaderCircle, Menu, RefreshCw, RotateCcw, Search, Trash2, X } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent, ReactNode } from 'react';
import { open } from "@tauri-apps/plugin-dialog";
import { appThemeDefinition, DEFAULT_SETTINGS, DEFAULT_THEME, SETTINGS_LIMITS, TAB_SIZES } from '../lib/settings';
import type { AppSettings, AppThemeDefinition, SpeechToTextModelId, ThemeDefinition } from '../lib/settings';
import { formatModelSize } from "../lib/stt";
import ShortcutRecorder from "./ShortcutRecorder";
import type { SttModelInfo } from "../lib/stt";
import { sttApi } from "../lib/sttCommands";
import type { UpdateInfo } from "../lib/updater";
import { remoteApi, useRemoteStatus } from "../lib/remote";
import { errorMessage } from "../lib/errors";
import { agentsApi } from "../lib/agents/api";
import type { AgentModel, AgentProviderInstance, PushStatus } from "../lib/agents/types";
import ProviderIcon from "./agents/ProviderIcon";
import type { PluginConfigurationContribution, PluginConfigurationProperty } from "../lib/pluginRuntime";
import ThemeColorPicker from "./ThemeColorPicker";
import ProviderUsage from "./ProviderUsage";
import { Badge, Button, Dialog, EmptyState, IconButton, Input, Select } from "../ui";
import { SETTINGS_INDEX } from "../lib/settingsIndex";
import type { SettingsCategoryId, SettingsIndexEntry } from "../lib/settingsIndex";
import { showArcDialog } from "../lib/dialog";
import "./SettingsPanel.css";

const TERMINAL_PROVIDER_NOTE = "Runs the CLI in the chat; no transcript or notifications.";
const NO_MODELS: AgentModel[] = [];

function focusAfterRender(selector: string) {
  window.requestAnimationFrame(() => {
    document.querySelector<HTMLElement>(selector)?.focus();
  });
}

function keyTarget(
  event: ReactKeyboardEvent<HTMLButtonElement>,
  index: number,
  length: number,
): number | null {
  if (event.key === "ArrowRight" || event.key === "ArrowDown") {
    return index === length - 1 ? 0 : index + 1;
  }
  if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
    return index === 0 ? length - 1 : index - 1;
  }
  if (event.key === "Home") return 0;
  if (event.key === "End") return length - 1;
  return null;
}

type SettingsCategoryDefinition = {
  id: SettingsCategoryId;
  label: string;
  description: string;
};

const settingsCategories: SettingsCategoryDefinition[] = [
  { id: "appearance", label: "Appearance", description: "Themes, interface font, and zoom." },
  { id: "effects", label: "Effects", description: "Transparency, blur, and the app background." },
  { id: "editor", label: "Editor", description: "Code display, editing, and formatting." },
  { id: "terminal", label: "Terminal", description: "Terminal appearance and behavior." },
  { id: "ai", label: "Agents", description: "Providers, remaining usage, and forecasts." },
  { id: "speech", label: "Speech", description: "Dictation for the Agents composer." },
  { id: "remote", label: "Remote", description: "Remote server and Tailscale access." },
  { id: "general", label: "General", description: "File explorer, split panes, and background behavior." },
  { id: "notifications", label: "Notifications", description: "In-app status messages, chat alerts, and browser push." },
  { id: "updates", label: "Updates", description: "Release channel and automatic updates." },
  { id: "plugins", label: "Plugins", description: "Settings contributed by installed plugins." },
];

const SETTINGS_NAV_GROUPS: { label: string; categories: SettingsCategoryId[] }[] = [
  { label: "Personalize", categories: ["appearance", "effects", "editor", "terminal"] },
  { label: "Workspace", categories: ["ai", "speech", "remote"] },
  { label: "Application", categories: ["general", "notifications", "updates", "plugins"] },
];

const settingsCategoryStorageKey = "arc.settings.category";
const readSettingsCategory = (): SettingsCategoryId => {
  const saved = localStorage.getItem(settingsCategoryStorageKey);
  const migrated = saved === "typography" ? "appearance" : saved === "files" ? "general" : saved;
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

function SettingsSection({ title, description, hidden = false, children }: {
  title: string;
  description?: string;
  hidden?: boolean;
  children: ReactNode;
}) {
  return <section className="settings-section" hidden={hidden}>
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

function SettingsToggleInput({ checked, disabled = false, ariaLabel, onChange }: {
  checked: boolean;
  disabled?: boolean;
  ariaLabel?: string;
  onChange: (checked: boolean) => void;
}) {
  return <input type="checkbox" checked={checked} disabled={disabled} aria-label={ariaLabel} onChange={(event) => onChange(event.target.checked)} />;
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
      <SettingsToggleInput checked={checked} disabled={disabled} onChange={onChange} />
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
  return <SettingRow id={id}>
    <input type="range" min={min} max={max} step={step} value={value} aria-label={label} aria-valuetext={display} onChange={(event) => onChange(Number(event.target.value))} />
    <output className="settings-slider-value">{display ?? value}</output>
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
  const [agentModels, setAgentModels] = useState<Record<string, AgentModel[]>>({});
  const [agentModelsLoading, setAgentModelsLoading] = useState("");
  const [agentTab, setAgentTab] = useState("");
  const [agentModelQuery, setAgentModelQuery] = useState("");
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
  const navWasOpen = useRef(false);
  const searchListId = useId();

  useEffect(() => {
    if (navOpen === navWasOpen.current) return;
    navWasOpen.current = navOpen;
    if (navOpen) {
      window.requestAnimationFrame(() => {
        const target = document.querySelector<HTMLElement>(".settings-nav-button[aria-current='page']")
          ?? document.querySelector<HTMLElement>(".settings-nav-button");
        target?.focus();
      });
      const onKey = (event: KeyboardEvent) => {
        if (event.key !== "Escape") return;
        event.preventDefault();
        event.stopPropagation();
        setNavOpen(false);
      };
      document.addEventListener("keydown", onKey, true);
      return () => document.removeEventListener("keydown", onKey, true);
    }
    document.querySelector<HTMLElement>(".settings-nav-toggle")?.focus();
    return undefined;
  }, [navOpen]);

  useEffect(() => {
    void agentsApi.listProviders().then(setAgentProviders).catch(() => {});
  }, []);
  const enabledAgentProviders = useMemo(
    () => agentProviders.filter((provider) => settings.agentEnabledProviderIds.includes(provider.id)),
    [agentProviders, settings.agentEnabledProviderIds],
  );
  const selectedAgentProvider =
    agentProviders.find((provider) => provider.id === agentTab) ?? enabledAgentProviders[0] ?? agentProviders[0];
  const selectedAgentProviderId = selectedAgentProvider?.id ?? "";
  useEffect(() => {
    if (activeCategory !== "ai") return;
    void agentsApi
      .modelCache()
      .then((cache) => setAgentModels((current) => ({ ...cache, ...current })))
      .catch(() => {});
  }, [activeCategory]);
  useEffect(() => {
    if (
      activeCategory !== "ai" ||
      !selectedAgentProviderId ||
      selectedAgentProvider?.kind === "terminal" ||
      agentModels[selectedAgentProviderId]
    ) {
      return;
    }
    // eslint-disable-next-line react/set-state-in-effect -- Shows the loading state before the model fetch resolves.
    setAgentModelsLoading(selectedAgentProviderId);
    void agentsApi
      .models(selectedAgentProviderId)
      .then((models) =>
        setAgentModels((current) => ({ ...current, [selectedAgentProviderId]: models })),
      )
      .catch(() =>
        setAgentModels((current) => ({ ...current, [selectedAgentProviderId]: [] })),
      )
      .finally(() =>
        setAgentModelsLoading((current) =>
          current === selectedAgentProviderId ? "" : current,
        ),
      );
  }, [
    activeCategory,
    agentModels,
    selectedAgentProviderId,
    selectedAgentProvider?.kind,
  ]);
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

  const hiddenModelSet = new Set(settings.agentHiddenModelIds);
  const setProviderEnabled = (providerId: string, enabled: boolean) => {
    const ids = settings.agentEnabledProviderIds;
    onChange({
      agentEnabledProviderIds: enabled
        ? ids.includes(providerId) ? ids : [...ids, providerId]
        : ids.filter((id) => id !== providerId),
    });
  };
  const setModelVisible = (key: string, visible: boolean) => {
    onChange({
      agentHiddenModelIds: visible
        ? settings.agentHiddenModelIds.filter((id) => id !== key)
        : [...settings.agentHiddenModelIds.filter((id) => id !== key), key],
    });
  };
  const reloadAgentModels = (providerId: string) => {
    setAgentModels((current) => {
      const next = { ...current };
      delete next[providerId];
      return next;
    });
  };
  const selectAgentProvider = (providerId: string) => {
    setAgentTab(providerId);
    setAgentModelQuery("");
  };
  const handleAgentTabKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>, index: number) => {
    const next = keyTarget(event, index, agentProviders.length);
    const provider = next === null ? null : agentProviders[next];
    if (!provider) return;
    event.preventDefault();
    selectAgentProvider(provider.id);
    focusAfterRender(`[data-agent-tab="${CSS.escape(provider.id)}"]`);
  };
  const selectedAgentModels = selectedAgentProvider
    ? agentModels[selectedAgentProvider.id] ?? NO_MODELS
    : NO_MODELS;
  const selectedAgentModelsLoading = selectedAgentProvider
    ? agentModelsLoading === selectedAgentProvider.id
    : false;
  const modelQuery = agentModelQuery.trim().toLowerCase();
  const modelMatches = (model: AgentModel) =>
    !modelQuery ||
    `${model.name} ${model.providerName} ${model.modelID}`.toLowerCase().includes(modelQuery);
  const matchingModelCount = modelQuery
    ? selectedAgentModels.filter(modelMatches).length
    : selectedAgentModels.length;
  const setShownModelsVisible = (visible: boolean) => {
    const keys = selectedAgentModels
      .filter(modelMatches)
      .map((model) => `${model.providerID}/${model.modelID}`);
    if (!keys.length) return;
    const hidden = new Set(settings.agentHiddenModelIds);
    for (const key of keys) {
      if (visible) hidden.delete(key);
      else hidden.add(key);
    }
    onChange({ agentHiddenModelIds: [...hidden] });
  };

  const settingsIndex = useMemo<SettingsIndexEntry[]>(() => [
    ...SETTINGS_INDEX,
    ...Object.values(agentModels).flat().map((model) => ({
      id: `agentModel:${model.providerID}/${model.modelID}`,
      label: model.name,
      description: `${model.providerName} model in the Agents picker.`,
      category: "ai" as const,
      section: "Models",
      keywords: ["agent", "model", model.providerName],
    })),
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
  ], [pluginConfigurations, updateAvailable, agentModels]);

  useEffect(() => {
    if (!import.meta.env.DEV) return;
    const rendered = new Set(Array.from(document.querySelectorAll<HTMLElement>("[data-setting-id]"), (row) => row.dataset.settingId ?? ""));
    const providersPending = agentProviders.length === 0;
    const asyncIds = new Set(["agentEnabledProviderIds", "agentHiddenModelIds", "providerUsage"]);
    const expected = new Set(settingsIndex
      .filter((entry) => entry.when?.(settings) !== false)
      .filter((entry) => !(providersPending && asyncIds.has(entry.id)))
      .map((entry) => entry.id));
    const selectedPrefix = selectedAgentProviderId ? `agentModel:${selectedAgentProviderId}/` : null;
    for (const id of expected) {
      if (id.startsWith("agentModel:") && !id.startsWith(selectedPrefix ?? "")) continue;
      if (!rendered.has(id)) console.warn(`[settings] Missing row for search entry "${id}".`);
    }
    for (const id of rendered) {
      if (providersPending && asyncIds.has(id)) continue;
      if (!expected.has(id)) console.warn(`[settings] Row "${id}" is missing from the search index.`);
    }
  }, [settings, settingsIndex, selectedAgentProviderId, agentProviders.length]);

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
    if (entry.id === "agentHiddenModelIds") {
      setAgentModelQuery("");
    }
    if (entry.id.startsWith("agentModel:")) {
      setAgentModelQuery("");
      const providerId = entry.id.slice("agentModel:".length).split("/")[0];
      if (providerId && agentProviders.some((provider) => provider.id === providerId)) {
        setAgentTab(providerId);
      }
    }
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

  const confirmDeleteTheme = async (theme: ThemeDefinition) => {
    const choice = await showArcDialog({
      title: `Remove theme ${theme.name}?`,
      message: "This removes the custom theme from Arc. It cannot be undone.",
      buttons: [
        { label: "Cancel", value: "cancel" },
        { label: "Remove", value: "remove", danger: true },
      ],
    });
    if (choice === "remove") onDeleteTheme(theme.id);
  };
  const confirmDeleteAppTheme = async (theme: AppThemeDefinition) => {
    const choice = await showArcDialog({
      title: `Remove app theme ${theme.name}?`,
      message: "This removes the custom app theme from Arc. It cannot be undone.",
      buttons: [
        { label: "Cancel", value: "cancel" },
        { label: "Remove", value: "remove", danger: true },
      ],
    });
    if (choice === "remove") onDeleteAppTheme(theme.id);
  };
  return <Dialog open title="Settings" size="lg" className="settings-dialog" closeOnBackdrop onClose={onClose} initialFocusRef={searchInputRef}>
    <section className="settings-panel" aria-label="Settings">
      <header className="settings-header">
        <IconButton
          className="settings-nav-toggle"
          label="Toggle settings menu"
          aria-expanded={navOpen}
          aria-controls="settings-nav"
          onClick={() => setNavOpen((current) => !current)}
        >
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
        {navOpen && <div className="settings-nav-scrim" aria-hidden="true" onClick={() => setNavOpen(false)} />}
        <nav id="settings-nav" className={`settings-nav${navOpen ? " open" : ""}`} aria-label="Settings categories">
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
            <SettingsPage title="Appearance" description="Themes, interface font, and zoom." hidden={activeCategory !== "appearance"}>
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
                        {customAppThemeIds.has(theme.id) && <IconButton size="sm" className="theme-remove" label={`Remove ${theme.name}`} onClick={() => void confirmDeleteAppTheme(theme)}><Trash2 size={15} /></IconButton>}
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
                      {customThemeIds.has(theme.id) && <IconButton size="sm" className="theme-remove" label={`Remove ${theme.name}`} onClick={() => void confirmDeleteTheme(theme)}><Trash2 size={15} /></IconButton>}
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
                <SettingSlider id="resizeSmoothness" value={settings.resizeSmoothness} min={SETTINGS_LIMITS.resizeSmoothness.min} max={SETTINGS_LIMITS.resizeSmoothness.max} step={SETTINGS_LIMITS.resizeSmoothness.step} display={`${settings.resizeSmoothness}%`} onChange={(resizeSmoothness) => onChange({ resizeSmoothness })} />
              </SettingsSection>
            </SettingsPage>
            <SettingsPage title="Effects" description="Transparency, blur, and the app background." hidden={activeCategory !== "effects"}>
              <SettingsSection title="Transparency">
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
            <SettingsPage title="Agents" description="Providers, remaining usage, and model visibility." hidden={activeCategory !== "ai"}>
              <SettingsSection
                title="Providers"
                description={agentProviders.length > 0 ? `${enabledAgentProviders.length} of ${agentProviders.length} enabled. Select a provider to see its usage and models.` : undefined}
              >
                {agentProviders.length === 0 ? (
                  <p className="settings-note">Open Agents once to load providers.</p>
                ) : (
                  <div className="settings-agent-layout">
                    <div className="settings-agent-providers" role="tablist" aria-label="Agent providers" aria-orientation="vertical" data-setting-id="agentEnabledProviderIds">
                      {agentProviders.map((provider, index) => {
                        const enabled = settings.agentEnabledProviderIds.includes(provider.id);
                        const active = provider.id === selectedAgentProviderId;
                        const models = agentModels[provider.id];
                        const shown = models?.filter((model) => !hiddenModelSet.has(`${model.providerID}/${model.modelID}`)).length;
                        const meta = provider.kind === "terminal"
                          ? "Terminal provider"
                          : models
                            ? `${shown} of ${models.length} models shown`
                            : enabled ? "Models load on first use" : "Not enabled";
                        return <div key={provider.id} role="presentation" className={`settings-agent-provider-row${active ? " active" : ""}${enabled ? "" : " off"}`}>
                          <Button
                            id={`settings-agent-tab-${provider.id}`}
                            role="tab"
                            aria-selected={active}
                            tabIndex={active ? 0 : -1}
                            data-agent-tab={provider.id}
                            variant="ghost"
                            size="sm"
                            className="settings-agent-provider"
                            title={provider.kind === "terminal" ? TERMINAL_PROVIDER_NOTE : undefined}
                            onClick={() => selectAgentProvider(provider.id)}
                            onKeyDown={(event) => handleAgentTabKeyDown(event, index)}
                          >
                            <ProviderIcon driver={provider.driver} size={15} />
                            <span className="settings-agent-provider-text">
                              <strong>{provider.label}</strong>
                              <small>{meta}</small>
                            </span>
                          </Button>
                          <span className="settings-row--toggle settings-agent-provider-toggle">
                            <SettingsToggleInput
                              checked={enabled}
                              ariaLabel={`Enable ${provider.label}`}
                              onChange={(next) => {
                                setProviderEnabled(provider.id, next);
                                if (next) selectAgentProvider(provider.id);
                              }}
                            />
                          </span>
                        </div>;
                      })}
                    </div>
                    {selectedAgentProvider && (
                      <div className="settings-agent-detail" role="tabpanel" aria-labelledby={`settings-agent-tab-${selectedAgentProvider.id}`} tabIndex={0}>
                        <div className="settings-agent-detail-head">
                          <ProviderIcon driver={selectedAgentProvider.driver} size={16} />
                          <h4>{selectedAgentProvider.label}</h4>
                          {selectedAgentProvider.kind === "terminal" && <Badge>Terminal</Badge>}
                          {!settings.agentEnabledProviderIds.includes(selectedAgentProvider.id) && (
                            <Button size="sm" onClick={() => setProviderEnabled(selectedAgentProvider.id, true)}>Enable provider</Button>
                          )}
                        </div>
                        {settings.agentEnabledProviderIds.includes(selectedAgentProvider.id) ? (
                          <div data-setting-id="providerUsage">
                            <ProviderUsage enabledProviderIds={settings.agentEnabledProviderIds} providerId={selectedAgentProvider.id} />
                          </div>
                        ) : (
                          <p className="settings-note settings-agent-detail-note">
                            {selectedAgentProvider.label} is off. Enable it to see usage{selectedAgentProvider.kind === "terminal" ? "" : " and forecasts"}.
                          </p>
                        )}
                        <div className="settings-agent-models" data-setting-id="agentHiddenModelIds">
                          {selectedAgentProvider.kind === "terminal" ? (
                            <div className="settings-agent-model-state">
                              <p className="settings-note">{selectedAgentProvider.label} picks its model in its own terminal. {TERMINAL_PROVIDER_NOTE}</p>
                            </div>
                          ) : selectedAgentModelsLoading ? (
                            <div className="settings-agent-model-state">
                              <LoaderCircle size={15} className="settings-spin" aria-hidden="true" />
                              <span>Loading models…</span>
                            </div>
                          ) : selectedAgentModels.length === 0 ? (
                            <div className="settings-agent-empty">
                              <EmptyState
                                compact
                                title="No models loaded"
                                description="Open a chat with this provider to load its models."
                                action={<Button size="sm" onClick={() => reloadAgentModels(selectedAgentProvider.id)}>Retry</Button>}
                              />
                            </div>
                          ) : (
                            <>
                              <div className="settings-agent-models-actions">
                                <Button size="sm" variant="ghost" disabled={matchingModelCount === 0} onClick={() => setShownModelsVisible(true)}>Show all</Button>
                                <Button size="sm" variant="ghost" disabled={matchingModelCount === 0} onClick={() => setShownModelsVisible(false)}>Hide all</Button>
                                <div className="settings-agent-models-search">
                                  <Input
                                    type="search"
                                    leading={<Search size={14} />}
                                    value={agentModelQuery}
                                    onChange={(event) => setAgentModelQuery(event.target.value)}
                                    placeholder="Search models"
                                    aria-label={`Search ${selectedAgentProvider.label} models`}
                                  />
                                </div>
                              </div>
                              <div className="settings-agent-models-list">
                                {selectedAgentModels.map((model) => {
                                  const key = `${model.providerID}/${model.modelID}`;
                                  return <label
                                    key={key}
                                    hidden={!modelMatches(model)}
                                    className="settings-row--toggle settings-agent-model"
                                    data-setting-id={`agentModel:${key}`}
                                  >
                                    <span className="settings-agent-model-name">{model.name}</span>
                                    {model.contextWindow ? (
                                      <span className="settings-agent-model-meta">{Math.round(model.contextWindow / 1000)}k context</span>
                                    ) : null}
                                    <SettingsToggleInput
                                      checked={!hiddenModelSet.has(key)}
                                      ariaLabel={`Show ${model.name} in model picker`}
                                      onChange={(next) => setModelVisible(key, next)}
                                    />
                                  </label>;
                                })}
                                {matchingModelCount === 0 && (
                                  <p className="settings-note settings-agent-models-empty">No models match &ldquo;{agentModelQuery.trim()}&rdquo;.</p>
                                )}
                              </div>
                            </>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </SettingsSection>
            </SettingsPage>
            <SettingsPage title="Speech" description="Dictation for the Agents composer." hidden={activeCategory !== "speech"}>
              <SpeechToTextSettings settings={settings} onChange={onChange} />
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
            <SettingsPage title="General" description="File explorer, split panes, and background behavior." hidden={activeCategory !== "general"}>
              <SettingsSection title="Editor">
                {toggle("activatePaneOnHover")}
              </SettingsSection>
              <SettingsSection title="Explorer">
                {toggle("showHiddenFiles")}
              </SettingsSection>
              <SettingsSection title="Background">
                {toggle("closeToTray")}
              </SettingsSection>
            </SettingsPage>
            <SettingsPage title="Notifications" description="In-app status messages, chat alerts, and browser push." hidden={activeCategory !== "notifications"}>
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
