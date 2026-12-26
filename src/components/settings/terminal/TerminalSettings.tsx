import { appThemeDefinition, DEFAULT_THEME, SETTINGS_LIMITS } from "../../../lib/settings";
import type { AppSettings } from "../../../lib/settings";
import { Button, Select } from "../../../ui";
import ThemeColorPicker from "../../common/ThemeColorPicker/ThemeColorPicker";
import { useAppStores, usePreferences } from "../../../app/state/AppProviders";
import {
  FontFamilySetting,
  SettingRow,
  SettingsSection,
  SettingSlider,
  toggleSetting,
  useAvailableFonts,
} from "../common/shared";

export default function TerminalSettings() {
  const settings = usePreferences((state) => state.settings);
  const themes = usePreferences((state) => state.themes);
  const { preferences } = useAppStores();
  const onChange = preferences.updateSettings;
  const availableFonts = useAvailableFonts();
  const selectedTheme =
    themes.find((theme) => theme.id === settings.selectedTheme) ?? DEFAULT_THEME;
  const terminalSelectionColor =
    settings.terminalSelectionColor || selectedTheme.colors.selection.slice(0, 7);
  const toggle = (key: Parameters<typeof toggleSetting>[2]) =>
    toggleSetting(settings, onChange, key);
  return <>
              <SettingsSection title="Appearance">
                <FontFamilySetting id="terminalFontFamily" value={settings.terminalFontFamily} options={availableFonts.terminal} fallback="monospace" themeDefault={appThemeDefinition(settings.appTheme).terminalFont} onChange={(terminalFontFamily) => onChange({ terminalFontFamily })} />
                <SettingSlider id="terminalFontSize" value={settings.terminalFontSize} min={SETTINGS_LIMITS.terminalFontSize.min} max={SETTINGS_LIMITS.terminalFontSize.max} step={SETTINGS_LIMITS.terminalFontSize.step} display={`${settings.terminalFontSize}px`} onChange={(terminalFontSize) => onChange({ terminalFontSize })} />
                <SettingRow id="terminalCursorStyle">
                  <Select value={settings.terminalCursorStyle} ariaLabel="Cursor shape" onChange={(next) => onChange({ terminalCursorStyle: next as AppSettings["terminalCursorStyle"] })} options={[{ value: "block", label: "Block" }, { value: "underline", label: "Underline" }, { value: "bar", label: "Bar" }]} />
                </SettingRow>
                <SettingRow id="terminalSelectionColor">
                  <div className="settings-inline flex flex-wrap items-center gap-sm">
                    <ThemeColorPicker label="Selection color" value={terminalSelectionColor} onChange={(value) => onChange({ terminalSelectionColor: value })} align="start" />
                    {settings.terminalSelectionColor && <Button size="sm" variant="ghost" onClick={() => onChange({ terminalSelectionColor: "" })}>Use theme selection color</Button>}
                  </div>
                </SettingRow>
              </SettingsSection>
              <SettingsSection title="Behavior">
                {toggle("terminalShowTitle")}
                <SettingSlider id="terminalScrollback" value={settings.terminalScrollback} min={SETTINGS_LIMITS.terminalScrollback.min} max={SETTINGS_LIMITS.terminalScrollback.max} step={SETTINGS_LIMITS.terminalScrollback.step} display={String(settings.terminalScrollback)} onChange={(terminalScrollback) => onChange({ terminalScrollback })} />
                <SettingSlider id="terminalPadding" value={settings.terminalPadding} min={SETTINGS_LIMITS.terminalPadding.min} max={SETTINGS_LIMITS.terminalPadding.max} step={SETTINGS_LIMITS.terminalPadding.step} display={`${settings.terminalPadding}px`} onChange={(terminalPadding) => onChange({ terminalPadding })} />
              </SettingsSection>
              </>;
}
