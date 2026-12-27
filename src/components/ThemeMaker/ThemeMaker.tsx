import { useEffect, useRef, useState } from "react";
import {
  ChevronDown,
  ChevronUp,
  FolderOpen,
  Palette,
  Plus,
  Save,
  Sparkles,
  X,
} from "lucide-react";
import { DEFAULT_GENERATE_OPTIONS, generateThemeColors } from '../../lib/themeGenerator';
import type { ThemeBackgroundStyle, ThemeColorfulness, ThemeContrast, ThemeGenerateOptions, ThemeSyntaxIntensity } from '../../lib/themeGenerator';
import { THEME_COLOR_GROUPS } from '../../lib/settings';
import type { ThemeColors, ThemeDefinition } from '../../lib/settings';
import ThemeColorPicker from "../common/ThemeColorPicker/ThemeColorPicker";
import { Button, Field, IconButton, Input, Select, usePopoverLayer } from "../../ui";
import "./ThemeMaker.css";

const COLOR_LABELS = (key: keyof ThemeColors) =>
  key === "invalidBackground"
    ? "Invalid background"
    : key.replaceAll(/[A-Z]/g, (letter) => ` ${letter.toLowerCase()}`);

const cloneTheme = (theme: ThemeDefinition): ThemeDefinition => ({
  ...theme,
  colors: { ...theme.colors },
});

const optionsForTheme = (theme: ThemeDefinition): ThemeGenerateOptions => ({
  ...DEFAULT_GENERATE_OPTIONS,
  background: theme.colors.background,
  accent: theme.colors.accent,
});

function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  return (
    <div className="theme-maker-control flex flex-col gap-xs mt-lg">
      <span className="theme-maker-control-label text-app-muted text-sm">
        {label}
      </span>
      <div
        className="theme-maker-segmented flex flex-wrap gap-xs"
        role="group"
        aria-label={label}
      >
        {options.map((option) => (
          <Button
            key={option.value}
            size="sm"
            variant={value === option.value ? "secondary" : "ghost"}
            aria-pressed={value === option.value}
            className="flex-auto aria-pressed:border-app-accent"
            onClick={() => onChange(option.value)}
          >
            {option.label}
          </Button>
        ))}
      </div>
    </div>
  );
}

export default function ThemeMaker({
  initialTheme,
  themes,
  customThemeIds,
  onPreview,
  onSave,
  onCreate,
  onOpenFolder,
  onOpenBuilder,
  onClose,
  errorMessage,
}: {
  initialTheme: ThemeDefinition;
  themes: ThemeDefinition[];
  customThemeIds: Set<string>;
  onPreview: (theme: ThemeDefinition | null) => void;
  onSave: (theme: ThemeDefinition) => void;
  onCreate: (theme: ThemeDefinition, name: string) => void;
  onOpenFolder: (theme: ThemeDefinition) => void;
  onOpenBuilder: () => void;
  onClose: () => void;
  errorMessage: string;
}) {
  const [theme, setTheme] = useState<ThemeDefinition>(() => cloneTheme(initialTheme));
  const [name, setName] = useState(initialTheme.name);
  const [options, setOptions] = useState<ThemeGenerateOptions>(() => optionsForTheme(initialTheme));
  const [tab, setTab] = useState<"generate" | "customize">("generate");
  const [collapsed, setCollapsed] = useState(false);
  const [dismissedError, setDismissedError] = useState("");
  const panelRef = useRef<HTMLElement>(null);
  const previewFrame = useRef<number | null>(null);
  usePopoverLayer(panelRef);

  useEffect(() => {
    if (previewFrame.current !== null) cancelAnimationFrame(previewFrame.current);
    previewFrame.current = requestAnimationFrame(() => {
      previewFrame.current = null;
      onPreview(theme);
    });
    return () => {
      if (previewFrame.current !== null) cancelAnimationFrame(previewFrame.current);
    };
  }, [theme, onPreview]);

  useEffect(() => () => onPreview(null), [onPreview]);

  const changeOptions = (patch: Partial<ThemeGenerateOptions>) => {
    const next = { ...options, ...patch };
    setOptions(next);
    setTheme((current) => ({
      ...current,
      colors: generateThemeColors(next),
    }));
  };

  const dismissError = () => {
    if (errorMessage) setDismissedError(errorMessage);
  };

  const chooseSource = (id: string) => {
    const selected = themes.find((entry) => entry.id === id);
    if (!selected) return;
    dismissError();
    setTheme(cloneTheme(selected));
    setName(selected.name);
    setOptions(optionsForTheme(selected));
  };

  const startNew = () => {
    dismissError();
    const base = theme.id === "theme-draft" || !theme.name ? "Untitled theme" : `${theme.name} Custom`;
    let suggested = base;
    let suffix = 2;
    while (themes.some((entry) => entry.name.trim().toLowerCase() === suggested.toLowerCase())) {
      suggested = `${base} ${suffix++}`;
    }
    setTheme({
      ...cloneTheme(theme),
      id: "theme-draft",
      name: suggested,
    });
    setName(suggested);
    setOptions(optionsForTheme(theme));
  };

  const updateColor = (key: keyof ThemeColors, value: string) =>
    setTheme((current) => ({
      ...current,
      colors: { ...current.colors, [key]: value },
    }));

  const trimmedName = name.trim();
  const sameName = (entry: ThemeDefinition) =>
    entry.name.trim().toLowerCase() === trimmedName.toLowerCase();
  const savesInPlace = customThemeIds.has(theme.id);
  const updateConflict = themes.some(
    (entry) => entry.id !== theme.id && sameName(entry),
  );
  const createConflict = themes.some(sameName);
  const activeConflict = savesInPlace ? updateConflict : createConflict;
  const serverError =
    errorMessage && errorMessage !== dismissedError ? errorMessage : "";
  const nameError = trimmedName && activeConflict
    ? `A theme named “${trimmedName}” already exists.`
    : serverError;
  const canSave = Boolean(trimmedName) && !activeConflict;
  const canSaveAsNew = Boolean(trimmedName) && !createConflict;

  const save = (asNew: boolean) => {
    if (asNew ? !canSaveAsNew : !canSave) return;
    setDismissedError("");
    const next = { ...theme, name: trimmedName };
    if (!asNew && savesInPlace) onSave(next);
    else onCreate(next, trimmedName);
  };

  const close = () => {
    onPreview(null);
    onClose();
  };

  const sourceValue = themes.some((entry) => entry.id === theme.id) ? theme.id : "";

  return (
    <aside
      ref={panelRef}
      popover="manual"
      className="theme-maker-panel fixed right-xl bottom-xl z-popover flex flex-col overflow-hidden border border-app-border rounded-xl bg-app-surface text-app-text shadow-md text-md"
      aria-label="Theme maker"
    >
      <header className="theme-maker-panel-header flex-none flex items-center flex-wrap gap-sm min-h-control-lg px-lg py-sm border-b border-app-border bg-app-raised">
        <div className="theme-maker-panel-title flex items-center gap-xs flex-none text-md font-medium">
          <Palette size={15} />
          <strong>Theme maker</strong>
        </div>
        <div className="theme-maker-panel-source flex items-center justify-end gap-xs min-w-0">
          <Select
            ariaLabel="Base theme"
            size="sm"
            value={sourceValue}
            placeholder="New theme"
            options={themes.map((entry) => ({ value: entry.id, label: entry.name }))}
            onChange={chooseSource}
          />
          <IconButton label="New theme" size="sm" onClick={startNew}>
            <Plus size={15} />
          </IconButton>
        </div>
        <div className="theme-maker-panel-actions flex-none flex items-center gap-xs">
          <IconButton
            label={collapsed ? "Expand theme maker" : "Collapse theme maker"}
            size="sm"
            aria-expanded={!collapsed}
            onClick={() => setCollapsed((current) => !current)}
          >
            {collapsed ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
          </IconButton>
          <IconButton label="Close theme maker" size="sm" onClick={close}>
            <X size={15} />
          </IconButton>
        </div>
      </header>
      {!collapsed && (
        <>
          <div className="theme-maker-panel-body flex-auto min-h-0 flex flex-col overflow-hidden">
            <div
              className="theme-maker-tabs flex-none flex items-center gap-xs px-lg pt-sm pb-0 border-b border-app-border"
              role="tablist"
              aria-label="Theme editor"
            >
              <Button
                role="tab"
                id="theme-maker-tab-generate"
                aria-selected={tab === "generate"}
                aria-controls="theme-maker-panel-generate"
                variant={tab === "generate" ? "secondary" : "ghost"}
                size="sm"
                className="rounded-t-sm rounded-b-none"
                onClick={() => {
                  dismissError();
                  setTab("generate");
                }}
              >
                Generate
              </Button>
              <Button
                role="tab"
                id="theme-maker-tab-customize"
                aria-selected={tab === "customize"}
                aria-controls="theme-maker-panel-customize"
                variant={tab === "customize" ? "secondary" : "ghost"}
                size="sm"
                className="rounded-t-sm rounded-b-none"
                onClick={() => {
                  dismissError();
                  setTab("customize");
                }}
              >
                Customize
              </Button>
            </div>
            <div className="theme-maker-scroll flex-auto min-h-0 overflow-y-auto p-lg">
              <section
                id="theme-maker-panel-generate"
                role="tabpanel"
                aria-labelledby="theme-maker-tab-generate"
                hidden={tab !== "generate"}
                className="theme-maker-tabpanel"
              >
                <div className="theme-maker-seed grid items-center gap-sm min-h-control-md text-app-secondary text-sm">
                  <span>Background</span>
                  <ThemeColorPicker
                    label="Background"
                    value={options.background}
                    onChange={(value) => changeOptions({ background: value })}
                  />
                </div>
                <div className="theme-maker-seed grid items-center gap-sm min-h-control-md text-app-secondary text-sm">
                  <span>Accent</span>
                  <ThemeColorPicker
                    label="Accent"
                    value={options.accent}
                    onChange={(value) => changeOptions({ accent: value })}
                  />
                </div>
                <Segmented<ThemeContrast>
                  label="Contrast"
                  value={options.contrast}
                  options={[
                    { value: "low", label: "Low" },
                    { value: "balanced", label: "Balanced" },
                    { value: "high", label: "High" },
                  ]}
                  onChange={(value) => changeOptions({ contrast: value })}
                />
                <div className="theme-maker-control flex flex-col gap-xs mt-lg">
                  <label className="theme-maker-control-label text-app-muted text-sm" htmlFor="theme-maker-saturation">
                    Saturation
                  </label>
                  <div className="theme-maker-range flex items-center gap-sm">
                    <input
                      className="flex-auto w-full min-w-0 h-xs m-0 p-0 border-0 rounded-pill bg-app-border accent-app-accent appearance-none cursor-pointer"
                      id="theme-maker-saturation"
                      type="range"
                      min="0"
                      max="100"
                      value={options.saturation}
                      onChange={(event) => changeOptions({ saturation: Number(event.target.value) })}
                    />
                    <span className="text-app-muted text-sm text-right">{options.saturation}</span>
                  </div>
                </div>
                <Segmented<ThemeColorfulness>
                  label="Colorfulness"
                  value={options.colorfulness}
                  options={[
                    { value: "minimal", label: "Minimal" },
                    { value: "balanced", label: "Balanced" },
                    { value: "colorful", label: "Colorful" },
                  ]}
                  onChange={(value) => changeOptions({ colorfulness: value })}
                />
                <Segmented<ThemeSyntaxIntensity>
                  label="Syntax"
                  value={options.syntaxIntensity}
                  options={[
                    { value: "subtle", label: "Subtle" },
                    { value: "balanced", label: "Balanced" },
                    { value: "expressive", label: "Expressive" },
                  ]}
                  onChange={(value) => changeOptions({ syntaxIntensity: value })}
                />
                <Segmented<ThemeBackgroundStyle>
                  label="Background"
                  value={options.backgroundStyle}
                  options={[
                    { value: "flat", label: "Flat" },
                    { value: "layered", label: "Layered" },
                    { value: "deep", label: "Deep" },
                  ]}
                  onChange={(value) => changeOptions({ backgroundStyle: value })}
                />
              </section>
              <section
                id="theme-maker-panel-customize"
                role="tabpanel"
                aria-labelledby="theme-maker-tab-customize"
                hidden={tab !== "customize"}
                className="theme-maker-tabpanel"
              >
                {THEME_COLOR_GROUPS.map((group) => (
                  <section className="theme-color-group pt-sm pb-lg px-0 border-b border-app-border" key={group.name}>
                    <h2 className="mx-0 mt-0 mb-sm text-app-muted text-xs font-medium">{group.name}</h2>
                    {group.keys.map((key) => (
                      <div className="theme-color-row h-control-sm grid items-center gap-sm text-inherit text-sm capitalize select-none" key={key}>
                        <span>{COLOR_LABELS(key)}</span>
                        <ThemeColorPicker
                          label={key}
                          value={theme.colors[key] ?? theme.colors.accent}
                          onChange={(value) => updateColor(key, value)}
                        />
                      </div>
                    ))}
                  </section>
                ))}
              </section>
            </div>
          </div>
          <footer className="theme-maker-panel-footer flex-none flex flex-col gap-sm p-lg border-t border-app-border bg-app-raised">
            <Field
              label="Theme name"
              htmlFor="theme-maker-name"
              error={nameError || undefined}
              hint={!trimmedName ? "Enter a name to save." : undefined}
            >
              <Input
                id="theme-maker-name"
                value={name}
                invalid={Boolean(nameError)}
                onChange={(event) => {
                  dismissError();
                  setName(event.target.value);
                }}
              />
            </Field>
            <div className="theme-maker-footer-actions flex items-center gap-sm">
              <Button variant="primary" className="flex-auto" onClick={() => save(false)} disabled={!canSave}>
                <Save size={14} />
                Save
              </Button>
              <Button
                onClick={() => save(true)}
                disabled={!canSaveAsNew}
              >
                <Plus size={14} />
                Save as new
              </Button>
              <IconButton
                label="Open theme folder"
                onClick={() => onOpenFolder({ ...theme, name: trimmedName || theme.name })}
              >
                <FolderOpen size={15} />
              </IconButton>
            </div>
            <Button
              className="theme-maker-build w-full"
              onClick={onOpenBuilder}
            >
              <Sparkles size={14} />
              Build with agent
            </Button>
          </footer>
        </>
      )}
    </aside>
  );
}
