import { appThemeDefinition, SETTINGS_LIMITS, TAB_SIZES } from "../../../lib/settings";
import { Select } from "../../../ui";
import { useAppStores, usePreferences } from "../../../app/state/AppProviders";
import {
  FontFamilySetting,
  SETTINGS_KBD_CLASSES,
  SETTINGS_NOTE_CLASSES,
  SettingRow,
  SettingsSection,
  SettingSlider,
  toggleSetting,
  useAvailableFonts,
} from "../common/shared";

export default function EditorSettings() {
  const settings = usePreferences((state) => state.settings);
  const { preferences } = useAppStores();
  const onChange = preferences.updateSettings;
  const availableFonts = useAvailableFonts();
  const toggle = (key: Parameters<typeof toggleSetting>[2]) =>
    toggleSetting(settings, onChange, key);
  return <>
              <SettingsSection title="Typography">
                <FontFamilySetting id="fontFamily" value={settings.fontFamily} options={availableFonts.editor} fallback="monospace" themeDefault={appThemeDefinition(settings.appTheme).editorFont} onChange={(fontFamily) => onChange({ fontFamily })} />
                <SettingSlider id="fontSize" value={settings.fontSize} min={SETTINGS_LIMITS.fontSize.min} max={SETTINGS_LIMITS.fontSize.max} step={SETTINGS_LIMITS.fontSize.step} display={`${settings.fontSize}px`} onChange={(fontSize) => onChange({ fontSize })} />
                <SettingSlider id="lineHeight" value={settings.lineHeight} min={SETTINGS_LIMITS.lineHeight.min} max={SETTINGS_LIMITS.lineHeight.max} step={SETTINGS_LIMITS.lineHeight.step} display={settings.lineHeight.toFixed(1)} onChange={(lineHeight) => onChange({ lineHeight })} />
              </SettingsSection>
              <SettingsSection title="Display">
                {toggle("lineNumbers")}
                {toggle("indentGuides")}
                {toggle("activeLine")}
                {toggle("smoothCaretAnimation")}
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
                <div className={SETTINGS_NOTE_CLASSES}>Format current file: <kbd className={SETTINGS_KBD_CLASSES}>Alt</kbd> + <kbd className={SETTINGS_KBD_CLASSES}>Shift</kbd> + <kbd className={SETTINGS_KBD_CLASSES}>F</kbd></div>
              </SettingsSection>
              <p className={SETTINGS_NOTE_CLASSES}><kbd className={SETTINGS_KBD_CLASSES}>Ctrl</kbd> <kbd className={SETTINGS_KBD_CLASSES}>+</kbd> / <kbd className={SETTINGS_KBD_CLASSES}>-</kbd> / <kbd className={SETTINGS_KBD_CLASSES}>0</kbd> zooms the app, or changes editor font size when a code editor is focused.</p>
              </>;
}
