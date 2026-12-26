import { useMemo, useState } from "react";
import { FolderOpen, Plus, RefreshCw, Search, Trash2 } from "lucide-react";
import { appThemeDefinition, SETTINGS_LIMITS } from "../../../lib/settings";
import type { AppThemeDefinition, ThemeDefinition } from "../../../lib/settings";
import { showArcDialog } from "../../../lib/dialog";
import { Button, IconButton, Input } from "../../../ui";
import { useAppStores, usePreferences } from "../../../app/state/AppProviders";
import {
  FontFamilySetting,
  SettingRow,
  SettingsSection,
  SettingSlider,
  toggleSetting,
  useAvailableFonts,
} from "../common/shared";

const THEME_CHOICE_CLASSES = "theme-choice relative min-w-0 min-h-[calc(21*var(--space-xs))] flex items-center border rounded-sm hover:bg-app-hover";
const THEME_CHOICE_ACTIVE_CLASSES = "active border-app-accent bg-app-selected";
const THEME_CHOICE_IDLE_CLASSES = "border-app-border-subtle bg-app-raised";
const THEME_CHOICE_BUTTON_CLASSES = "min-w-0 flex-1 h-full flex flex-col items-start justify-center gap-sm py-sm px-lg border-0 bg-transparent text-app-secondary font-ui font-normal! text-lg! text-left cursor-pointer [&.action-button]:flex [&.action-button]:items-start [&.action-button]:justify-start [&.action-button]:text-app-secondary";
const APP_THEME_CHOICE_CONTENT_CLASSES = "[&_.ui-button-content]:w-full [&_.ui-button-content]:min-w-0 [&_.ui-button-content]:flex [&_.ui-button-content]:flex-col [&_.ui-button-content]:items-start [&_.ui-button-content]:gap-xs";

export default function AppearanceSettings() {
  const { preferences, shell, orchestrator } = useAppStores();
  const settings = usePreferences((state) => state.settings);
  const themes = usePreferences((state) => state.themes);
  const customThemeIds = usePreferences((state) => state.customThemeIds);
  const appThemes = usePreferences((state) => state.appThemes);
  const customAppThemeIds = usePreferences((state) => state.customAppThemeIds);
  const onChange = preferences.updateSettings;
  const [themeSearch, setThemeSearch] = useState("");
  const [appThemeSearch, setAppThemeSearch] = useState("");
  const [themesRefreshing, setThemesRefreshing] = useState(false);
  const availableFonts = useAvailableFonts();
  const filteredThemes = useMemo(
    () =>
      themes.filter((theme) =>
        theme.name.toLowerCase().includes(themeSearch.toLowerCase()),
      ),
    [themeSearch, themes],
  );
  const filteredAppThemes = useMemo(() => {
    const query = appThemeSearch.trim().toLowerCase();
    if (!query) return appThemes;
    return appThemes.filter((theme) =>
      `${theme.name} ${theme.description} ${theme.tags.join(" ")}`
        .toLowerCase()
        .includes(query),
    );
  }, [appThemeSearch, appThemes]);
  const refreshThemes = async () => {
    if (themesRefreshing) return;
    setThemesRefreshing(true);
    try {
      await preferences.refreshThemes();
    } finally {
      setThemesRefreshing(false);
    }
  };
  const toggle = (key: Parameters<typeof toggleSetting>[2]) =>
    toggleSetting(settings, onChange, key);
  const confirmDeleteTheme = async (theme: ThemeDefinition) => {
    const choice = await showArcDialog({
      title: `Remove theme ${theme.name}?`,
      message: "This removes the custom theme from Arc. It cannot be undone.",
      buttons: [
        { label: "Cancel", value: "cancel" },
        { label: "Remove", value: "remove", danger: true },
      ],
    });
    if (choice === "remove") void preferences.deleteTheme(theme.id);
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
    if (choice === "remove") void preferences.deleteAppTheme(theme.id);
  };
  const onOpenThemeMaker = () => {
    shell.setSettingsOpen(false);
    shell.setThemeMakerOpen(true);
  };
  const onOpenAppThemeBuilder = orchestrator.openBuilderForAppTheme;
  const onOpenAppThemesFolder = () => void preferences.openAppThemesFolder();

  return <>
              <SettingsSection title="Theme">
                <SettingRow id="appTheme" wide>
                  <Input className="settings-theme-search" leading={<Search size={14} />} value={appThemeSearch} onChange={(event) => setAppThemeSearch(event.target.value)} placeholder="Search app themes" aria-label="Search app themes" />
                  <div className="theme-list grid grid-cols-[repeat(auto-fit,minmax(min(calc(5*var(--space-3xl)),100%),1fr))] gap-sm max-h-[calc(8*var(--space-3xl)_+_var(--space-xs))] overflow-x-hidden overflow-y-auto" role="list" aria-label="App themes">
                    {filteredAppThemes.map((theme) => {
                      const active = settings.appTheme === theme.id;
                      return <div className={[THEME_CHOICE_CLASSES, "app-theme-choice", active ? THEME_CHOICE_ACTIVE_CLASSES : THEME_CHOICE_IDLE_CLASSES, APP_THEME_CHOICE_CONTENT_CLASSES].join(" ")} key={theme.id} role="listitem">
                        <Button type="button" aria-pressed={active} className={THEME_CHOICE_BUTTON_CLASSES} style={{ borderRadius: "inherit" }} onClick={() => onChange({ appTheme: theme.id })}>
                          <span className="theme-choice-name grid justify-items-start gap-0.5 max-w-full pr-2xl wrap-anywhere text-md text-left [&_small]:text-app-muted [&_small]:text-xs">{theme.name}<small>{customAppThemeIds.has(theme.id) ? "Custom" : "Built-in"}</small></span>
                          {theme.description && <span className="app-theme-choice-description w-full min-w-0 max-w-full line-clamp-3 text-app-muted text-sm leading-[calc(0.9*var(--leading-normal))] whitespace-normal wrap-anywhere">{theme.description}</span>}
                          {theme.tags.length > 0 && <span className="app-theme-choice-tags flex flex-wrap min-w-0 max-w-full gap-0.5">{theme.tags.map((tag) => <span className="max-w-full overflow-hidden text-ellipsis whitespace-nowrap px-xs py-px border border-app-border rounded-pill text-app-secondary text-xs" key={tag}>{tag}</span>)}</span>}
                        </Button>
                        {customAppThemeIds.has(theme.id) && <IconButton size="sm" className="theme-remove absolute top-xs right-xs" label={`Remove ${theme.name}`} onClick={() => void confirmDeleteAppTheme(theme)}><Trash2 size={15} /></IconButton>}
                      </div>;
                    })}
                    {!filteredAppThemes.length && <div className="theme-list-empty px-lg py-sm text-app-muted text-md">No matching app themes.</div>}
                  </div>
                  <div className="settings-inline flex flex-wrap items-center gap-sm">
                    <Button size="sm" onClick={onOpenAppThemeBuilder}><Plus size={14} /> New app theme</Button>
                    <Button size="sm" variant="ghost" onClick={onOpenAppThemesFolder}><FolderOpen size={14} /> Open folder</Button>
                    <Button size="sm" variant="ghost" loading={themesRefreshing} onClick={() => void refreshThemes()}><RefreshCw size={14} /> Refresh</Button>
                  </div>
                </SettingRow>
                <SettingRow id="selectedTheme" wide>
                  <Input className="settings-theme-search" leading={<Search size={14} />} value={themeSearch} onChange={(event) => setThemeSearch(event.target.value)} placeholder="Search color themes" aria-label="Search color themes" />
                  <div className="theme-list grid grid-cols-[repeat(auto-fit,minmax(min(calc(5*var(--space-3xl)),100%),1fr))] gap-sm max-h-[calc(8*var(--space-3xl)_+_var(--space-xs))] overflow-x-hidden overflow-y-auto" role="list" aria-label="Editor color themes">
                    {filteredThemes.map((theme) => <div className={[THEME_CHOICE_CLASSES, settings.selectedTheme === theme.id ? THEME_CHOICE_ACTIVE_CLASSES : THEME_CHOICE_IDLE_CLASSES].join(" ")} key={theme.id} role="listitem">
                      <button type="button" className={THEME_CHOICE_BUTTON_CLASSES} style={{ borderRadius: "inherit" }} aria-pressed={settings.selectedTheme === theme.id} onClick={() => onChange({ selectedTheme: theme.id })}>
                        <span className="theme-choice-name grid justify-items-start gap-0.5 max-w-full pr-2xl wrap-anywhere text-md text-left [&_small]:text-app-muted [&_small]:text-xs">{theme.name}<small>{customThemeIds.has(theme.id) ? "Custom" : "Built-in"}</small></span>
                        <span className="theme-swatches" aria-hidden="true">{[theme.colors.background, theme.colors.keyword, theme.colors.string, theme.colors.function].map((color, index) => <i key={index} style={{ background: color }} />)}</span>
                      </button>
                      {customThemeIds.has(theme.id) && <IconButton size="sm" className="theme-remove absolute top-xs right-xs" label={`Remove ${theme.name}`} onClick={() => void confirmDeleteTheme(theme)}><Trash2 size={15} /></IconButton>}
                    </div>)}
                    {!filteredThemes.length && <div className="theme-list-empty px-lg py-sm text-app-muted text-md">No matching themes.</div>}
                  </div>
                  <div className="settings-inline flex flex-wrap items-center gap-sm">
                    <Button size="sm" onClick={onOpenThemeMaker}>Open Theme Maker</Button>
                    <Button size="sm" variant="ghost" loading={themesRefreshing} onClick={() => void refreshThemes()}><RefreshCw size={14} /> Refresh</Button>
                  </div>
                </SettingRow>
              </SettingsSection>
              <SettingsSection title="Interface">
                <FontFamilySetting id="interfaceFontFamily" value={settings.interfaceFontFamily} options={availableFonts.interface} fallback="sans-serif" themeDefault={appThemeDefinition(settings.appTheme).interfaceFont} onChange={(interfaceFontFamily) => onChange({ interfaceFontFamily })} />
                <SettingSlider id="zoomLevel" value={settings.zoomLevel} min={SETTINGS_LIMITS.zoomLevel.min} max={SETTINGS_LIMITS.zoomLevel.max} step={SETTINGS_LIMITS.zoomLevel.step} display={`${Math.round(settings.zoomLevel * 100)}%`} onChange={(zoomLevel) => onChange({ zoomLevel })} />
                {toggle("titleBarEnabled")}
                <SettingSlider id="resizeSmoothness" value={settings.resizeSmoothness} min={SETTINGS_LIMITS.resizeSmoothness.min} max={SETTINGS_LIMITS.resizeSmoothness.max} step={SETTINGS_LIMITS.resizeSmoothness.step} display={`${settings.resizeSmoothness}%`} onChange={(resizeSmoothness) => onChange({ resizeSmoothness })} />
              </SettingsSection>
              </>;
}
