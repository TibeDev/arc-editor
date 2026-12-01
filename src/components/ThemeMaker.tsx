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
import { AGENT_LABELS } from "../lib/agent/kit";
import {
  DEFAULT_GENERATE_OPTIONS,
  generateThemeColors,
  type ThemeBackgroundStyle,
  type ThemeColorfulness,
  type ThemeContrast,
  type ThemeGenerateOptions,
  type ThemeSyntaxIntensity,
} from "../lib/themeGenerator";
import {
  THEME_COLOR_GROUPS,
  type AppSettings,
  type ThemeColors,
  type ThemeDefinition,
} from "../lib/settings";
import ThemeColorPicker from "./ThemeColorPicker";
import { Button, Field, IconButton, Input, Select } from "../ui";
import "./ThemeMaker.css";

const COLOR_LABELS = (key: keyof ThemeColors) =>
  key === "invalidBackground"
    ? "Invalid background"
    : key.replace(/[A-Z]/g, (letter) => ` ${letter.toLowerCase()}`);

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
    <div className="theme-maker-control">
      <span className="theme-maker-control-label">{label}</span>
      <div className="theme-maker-segmented" role="group" aria-label={label}>
        {options.map((option) => (
          <Button
            key={option.value}
            size="sm"
            variant={value === option.value ? "secondary" : "ghost"}
            aria-pressed={value === option.value}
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
  settings,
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
  settings: AppSettings;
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
  const previewFrame = useRef<number | null>(null);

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
    <aside className="theme-maker-panel" aria-label="Theme maker">
      <header className="theme-maker-panel-header">
        <div className="theme-maker-panel-title">
          <Palette size={15} />
          <strong>Theme maker</strong>
        </div>
        <div className="theme-maker-panel-source">
          <span className="theme-maker-source-label">Based on</span>
          <Select
            ariaLabel="Base theme"
            title="Choose a theme to base this one on"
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
        <div className="theme-maker-panel-actions">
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
          <div className="theme-maker-panel-body">
            <div className="theme-maker-tabs" role="tablist" aria-label="Theme editor">
              <Button
                role="tab"
                id="theme-maker-tab-generate"
                aria-selected={tab === "generate"}
                aria-controls="theme-maker-panel-generate"
                variant={tab === "generate" ? "secondary" : "ghost"}
                size="sm"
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
                onClick={() => {
                  dismissError();
                  setTab("customize");
                }}
              >
                Customize
              </Button>
            </div>
            <div className="theme-maker-scroll">
              <section
                id="theme-maker-panel-generate"
                role="tabpanel"
                aria-labelledby="theme-maker-tab-generate"
                hidden={tab !== "generate"}
                className="theme-maker-tabpanel"
              >
                <div className="theme-maker-seed">
                  <span>Background</span>
                  <ThemeColorPicker
                    label="Background"
                    value={options.background}
                    onChange={(value) => changeOptions({ background: value })}
                  />
                </div>
                <div className="theme-maker-seed">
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
                <div className="theme-maker-control">
                  <label className="theme-maker-control-label" htmlFor="theme-maker-saturation">
                    Saturation
                  </label>
                  <div className="theme-maker-range">
                    <input
                      id="theme-maker-saturation"
                      type="range"
                      min="0"
                      max="100"
                      value={options.saturation}
                      onChange={(event) => changeOptions({ saturation: Number(event.target.value) })}
                    />
                    <span>{options.saturation}</span>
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
                  <section className="theme-color-group" key={group.name}>
                    <h2>{group.name}</h2>
                    {group.keys.map((key) => (
                      <div className="theme-color-row" key={key}>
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
          <footer className="theme-maker-panel-footer">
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
            <div className="theme-maker-footer-actions">
              <Button variant="primary" onClick={() => save(false)} disabled={!canSave}>
                <Save size={14} />
                Save
              </Button>
              <Button
                onClick={() => save(true)}
                disabled={!canSaveAsNew}
                title={createConflict ? "A theme with this name already exists." : undefined}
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
              className="theme-maker-build"
              onClick={onOpenBuilder}
              title={`Build a theme with ${AGENT_LABELS[settings.agentCli]}`}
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
