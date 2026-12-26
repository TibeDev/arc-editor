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

const SETTINGS_ROW_BASE_CLASSES = [
  "settings-row min-h-[calc(13*var(--space-xs))] grid",
  "[&+&]:border-t [&+&]:border-[color-mix(in_srgb,var(--app-border)_30%,transparent)]",
  "[&_.ui-input]:text-lg",
  "[&_.arc-select]:w-full",
  "[&_.arc-select-trigger]:h-control-md [&_.arc-select-trigger]:px-sm [&_.arc-select-trigger]:py-0 [&_.arc-select-trigger]:border-app-border [&_.arc-select-trigger]:rounded-sm [&_.arc-select-trigger]:bg-app-input [&_.arc-select-trigger]:text-app-text [&_.arc-select-trigger]:text-lg [&_.arc-select-trigger]:enabled:hover:border-app-focus-ring [&_.arc-select-trigger]:focus-visible:border-app-focus-ring [&_.arc-select-trigger]:focus-visible:outline-1 [&_.arc-select-trigger]:focus-visible:outline-app-focus-ring [&_.arc-select-trigger]:focus-visible:outline-offset-1",
  "[&_.theme-color-popover]:left-0 [&_.theme-color-popover]:right-auto!",
  "data-[setting-highlighted]:animate-[ui-flash_var(--motion-flash)_var(--ease-standard)_both] motion-reduce:data-[setting-highlighted]:animate-none motion-reduce:data-[setting-highlighted]:bg-app-selected",
].join(" ");

export const SETTINGS_ROW_CLASSES = [
  SETTINGS_ROW_BASE_CLASSES,
  "grid-cols-[minmax(calc(0*var(--space-xs)),1fr)_auto] items-center gap-2xl px-xl py-lg max-720:grid-cols-1 max-720:items-stretch max-720:gap-sm",
].join(" ");

export const SETTINGS_ROW_WIDE_CLASSES = [
  SETTINGS_ROW_BASE_CLASSES,
  "grid-cols-1 items-stretch gap-sm p-xl max-720:grid-cols-1 max-720:items-stretch max-720:gap-sm",
].join(" ");

export const SETTINGS_ROW_TOGGLE_CLASSES = [
  SETTINGS_ROW_BASE_CLASSES,
  "grid-cols-[minmax(calc(0*var(--space-xs)),1fr)_auto] cursor-pointer items-center gap-2xl px-xl py-lg",
].join(" ");

export const SETTINGS_ROW_LABEL_CLASSES = "settings-row-label min-w-0 flex flex-col gap-xs";
export const SETTINGS_ROW_TITLE_CLASSES = "settings-row-title text-app-text text-lg font-medium";
export const SETTINGS_ROW_DESCRIPTION_CLASSES = "settings-row-description text-app-muted text-md leading-normal max-w-[calc(60ch_-_0*var(--space-xs))]";

const SETTINGS_ROW_CONTROL_BASE_CLASSES = "settings-row-control min-w-0 flex items-center justify-end gap-sm";

export const SETTINGS_ROW_CONTROL_CLASSES = [
  SETTINGS_ROW_CONTROL_BASE_CLASSES,
  "w-[calc(6*var(--space-3xl)_+_var(--control-height-sm))] max-720:w-full max-720:justify-start",
].join(" ");

export const SETTINGS_ROW_CONTROL_WIDE_CLASSES = [
  SETTINGS_ROW_CONTROL_BASE_CLASSES,
  "w-full flex-col items-stretch justify-start",
].join(" ");

const SETTINGS_ROW_CONTROL_TOGGLE_CLASSES = [SETTINGS_ROW_CONTROL_BASE_CLASSES, "w-auto"].join(" ");

export const SETTINGS_NOTE_CLASSES = "settings-note mt-sm mb-0 text-app-muted text-md leading-normal";
export const SETTINGS_NOTE_ERROR_CLASSES = "settings-note settings-note-error mt-sm mb-0 text-app-error text-md leading-normal";
export const SETTINGS_KBD_CLASSES = "px-xs py-0.5 border border-app-border rounded-sm text-app-text font-code text-sm";

const SETTINGS_TOGGLE_INPUT_CLASSES = [
  "relative m-0 p-0 flex-none appearance-none w-[calc(8*var(--space-xs)_+_2px)] h-[calc(5*var(--space-xs))]",
  "border border-app-border rounded-pill bg-[color-mix(in_srgb,var(--app-border)_55%,transparent)] cursor-pointer",
  "transition-colors duration-fast ease-standard",
  "checked:border-app-accent checked:bg-app-accent",
  "after:content-[''] after:absolute after:top-0.5 after:left-0.5 after:w-[calc(var(--space-lg)_+_2px)] after:h-[calc(var(--space-lg)_+_2px)] after:rounded-circle after:bg-app-text after:transition-transform after:duration-fast after:ease-standard",
  "checked:after:bg-app-accent-text checked:after:translate-x-[calc(var(--space-lg)_+_2px)]",
  "focus-visible:outline-1 focus-visible:outline-app-focus-ring focus-visible:outline-offset-2",
].join(" ");

const SETTINGS_SLIDER_INPUT_CLASSES = [
  "flex-1 min-w-0 w-full h-control-sm m-0 p-0 border-0 rounded-pill bg-transparent accent-app-accent appearance-none cursor-pointer",
  "[&::-webkit-slider-runnable-track]:h-xs [&::-webkit-slider-runnable-track]:rounded-pill [&::-webkit-slider-runnable-track]:bg-app-border",
  "[&::-webkit-slider-thumb]:w-xl [&::-webkit-slider-thumb]:h-xl [&::-webkit-slider-thumb]:mt-[calc((var(--space-xs)_-_var(--space-xl))/2)] [&::-webkit-slider-thumb]:border-2 [&::-webkit-slider-thumb]:border-app-text [&::-webkit-slider-thumb]:rounded-circle [&::-webkit-slider-thumb]:bg-app-accent [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:cursor-grab",
  "[&::-moz-range-track]:h-xs [&::-moz-range-track]:rounded-pill [&::-moz-range-track]:bg-app-border",
  "[&::-moz-range-thumb]:w-xl [&::-moz-range-thumb]:h-xl [&::-moz-range-thumb]:box-border [&::-moz-range-thumb]:border-2 [&::-moz-range-thumb]:border-app-text [&::-moz-range-thumb]:rounded-circle [&::-moz-range-thumb]:bg-app-accent [&::-moz-range-thumb]:cursor-grab",
  "focus-visible:outline-1 focus-visible:outline-app-focus-ring focus-visible:outline-offset-[calc(var(--space-xs))]",
].join(" ");

export function SettingsPage({ title, hidden, children }: {
  title: string;
  hidden: boolean;
  children: ReactNode;
}) {
  return <section className="settings-page max-w-[calc(24*var(--space-3xl)_-_var(--space-sm))] mx-auto [&[hidden]]:hidden" aria-label={title} hidden={hidden}>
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
  return <section className="settings-section [&+&]:mt-3xl" hidden={hidden}>
    <div className="settings-section-head flex items-center justify-between gap-lg mb-sm">
      <h3 className="settings-section-title m-0 text-app-secondary text-md font-medium">{title}</h3>
      {action}
    </div>
    {description && <p className="settings-section-description -mt-xs mb-sm text-app-muted text-md">{description}</p>}
    <div className="settings-card overflow-hidden border border-[color-mix(in_srgb,var(--app-border)_38%,transparent)] rounded-lg bg-app-surface [&>.settings-note]:px-xl [&>.settings-note]:pb-lg">{children}</div>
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
  return <div className={wide ? [SETTINGS_ROW_WIDE_CLASSES, "settings-row--wide"].join(" ") : SETTINGS_ROW_CLASSES} data-setting-id={id}>
    <div className={SETTINGS_ROW_LABEL_CLASSES}>
      <span className={SETTINGS_ROW_TITLE_CLASSES}>{title}</span>
      {detail && <span className={SETTINGS_ROW_DESCRIPTION_CLASSES}>{detail}</span>}
    </div>
    <div className={wide ? SETTINGS_ROW_CONTROL_WIDE_CLASSES : SETTINGS_ROW_CONTROL_CLASSES}>{children}</div>
  </div>;
}

export function SettingsToggleInput({ checked, disabled = false, ariaLabel, onChange }: {
  checked: boolean;
  disabled?: boolean;
  ariaLabel?: string;
  onChange: (checked: boolean) => void;
}) {
  return <input type="checkbox" className={SETTINGS_TOGGLE_INPUT_CLASSES} checked={checked} disabled={disabled} aria-label={ariaLabel} onChange={(event) => onChange(event.target.checked)} />;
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
  return <label className={[SETTINGS_ROW_TOGGLE_CLASSES, "settings-row--toggle"].join(" ")} data-setting-id={id}>
    <span className={SETTINGS_ROW_LABEL_CLASSES}>
      <span className={SETTINGS_ROW_TITLE_CLASSES}>{title}</span>
      {detail && <span className={SETTINGS_ROW_DESCRIPTION_CLASSES}>{detail}</span>}
    </span>
    <span className={SETTINGS_ROW_CONTROL_TOGGLE_CLASSES}>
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
    <input type="range" className={SETTINGS_SLIDER_INPUT_CLASSES} min={min} max={max} step={step} value={value} aria-label={label} aria-valuetext={display} onChange={(event) => onChange(Number(event.target.value))} />
    <output className="settings-slider-value flex-[0_0_calc(6ch_-_0*var(--space-xs))] text-app-muted text-md text-center font-normal tabular-nums">{display ?? value}</output>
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
    <div className="settings-font-controls flex flex-col gap-sm w-full">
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
      <div className="settings-font-preview p-xl overflow-hidden border border-app-border rounded-sm bg-app-raised text-app-text text-2xl text-ellipsis whitespace-nowrap" style={{ fontFamily: value || themeDefault }}>Aa Bb Cc 0123</div>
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
