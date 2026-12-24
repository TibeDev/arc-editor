import { useMemo, useState } from "react";
import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { Bell, Bot, Code2, Globe, Mic, Palette, RefreshCw, SlidersHorizontal, Sparkles, SquareTerminal } from "lucide-react";
import type { AppSettings } from "../../../lib/settings";
import { SETTINGS_INDEX } from "../../../lib/settingsIndex";
import type { SettingsCategoryId } from "../../../lib/settingsIndex";
import { Input, Select } from "../../../ui";

export const TERMINAL_PROVIDER_NOTE = "Runs the CLI in the chat; no transcript or notifications.";
export const QR_SIZE = 132;





export type SettingsCategoryDefinition = {
  id: SettingsCategoryId;
  label: string;
  icon: LucideIcon;
};

export const settingsCategories: SettingsCategoryDefinition[] = [
  { id: "appearance", label: "Appearance", icon: Palette },
  { id: "effects", label: "Effects", icon: Sparkles },
  { id: "editor", label: "Editor", icon: Code2 },
  { id: "terminal", label: "Terminal", icon: SquareTerminal },
  { id: "ai", label: "Agents", icon: Bot },
  { id: "speech", label: "Speech", icon: Mic },
  { id: "remote", label: "Remote", icon: Globe },
  { id: "general", label: "General", icon: SlidersHorizontal },
  { id: "notifications", label: "Notifications", icon: Bell },
  { id: "updates", label: "Updates", icon: RefreshCw },
];

export const SETTINGS_NAV_GROUPS: { label: string; categories: SettingsCategoryId[] }[] = [
  { label: "Personalize", categories: ["appearance", "effects", "editor", "terminal"] },
  { label: "Workspace", categories: ["ai", "speech", "remote"] },
  { label: "Application", categories: ["general", "notifications", "updates"] },
];

export type FontOption = { label: string; value: string };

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
  if (family === "Allo" && document.fonts?.check?.('13px Allo')) {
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

export function SettingsPage({ title, hidden, children }: {
  title: string;
  hidden: boolean;
  children: ReactNode;
}) {
  return <section className="settings-page" aria-label={title} hidden={hidden}>
    {children}
  </section>;
}

export function SettingsSection({ title, description, action, hidden = false, children }: {
  title: string;
  description?: string;
  action?: ReactNode;
  hidden?: boolean;
  children: ReactNode;
}) {
  return <section className="settings-section" hidden={hidden}>
    <div className="settings-section-head">
      <h3 className="settings-section-title">{title}</h3>
      {action}
    </div>
    {description && <p className="settings-section-description">{description}</p>}
    <div className="settings-card">{children}</div>
  </section>;
}

export function SettingRow({ id, label, description, wide = false, children }: {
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

export function SettingsToggleInput({ checked, disabled = false, ariaLabel, onChange }: {
  checked: boolean;
  disabled?: boolean;
  ariaLabel?: string;
  onChange: (checked: boolean) => void;
}) {
  return <input type="checkbox" checked={checked} disabled={disabled} aria-label={ariaLabel} onChange={(event) => onChange(event.target.checked)} />;
}

export function SettingToggleRow({ id, label, description, checked, disabled = false, onChange }: {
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

export function SettingSlider({ id, value, min, max, step, display, onChange }: {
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

export function FontFamilySetting({ id, value, options, fallback, themeDefault, onChange }: {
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
  const [edit, setEdit] = useState<{ source: string; value: string } | null>(null);
  const customDraft = edit && edit.source === value ? edit.value : customName;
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
        setEdit({ source: value, value: event.target.value });
        if (event.target.value.trim()) onChange(fontStackFromName(event.target.value, fallback));
      }} onBlur={() => {
        setEdit(null);
        if (!customDraft.trim() && !preset) onChange("");
      }} />
      <div className="settings-font-preview" style={{ fontFamily: value || themeDefault }}>Aa Bb Cc 0123</div>
    </div>
  </SettingRow>;
}


export function useAvailableFonts() {
  return useMemo(
    () => ({
      interface: interfaceFonts.filter(
        (option) => !option.value || isFontAvailable(option.value),
      ),
      editor: editorFonts.filter((option) => isFontAvailable(option.value)),
      terminal: terminalFonts.filter((option) => isFontAvailable(option.value)),
    }),
    [],
  );
}

export function toggleSetting(
  settings: AppSettings,
  onChange: (patch: Partial<AppSettings>) => void,
  key: keyof AppSettings,
) {
  return (
    <SettingToggleRow
      key={key}
      id={key}
      checked={Boolean(settings[key])}
      onChange={(checked) => onChange({ [key]: checked })}
    />
  );
}
