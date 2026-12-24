import { DEFAULT_SETTINGS } from "../../../lib/settings";
import { Button } from "../../../ui";
import { useAppStores, usePreferences } from "../../../app/state/AppProviders";
import {
  SettingRow,
  SettingsSection,
  toggleSetting,
} from "../common/shared";

export default function GeneralSettings() {
  const settings = usePreferences((state) => state.settings);
  const { preferences } = useAppStores();
  const onChange = preferences.updateSettings;
  const toggle = (key: Parameters<typeof toggleSetting>[2]) =>
    toggleSetting(settings, onChange, key);
  return <>
              <SettingsSection title="Editor">
                {toggle("activatePaneOnHover")}
              </SettingsSection>
              <SettingsSection title="Explorer">
                {toggle("showHiddenFiles")}
              </SettingsSection>
              <SettingsSection title="Background">
                {toggle("closeToTray")}
              </SettingsSection>
              <SettingsSection title="Debugging">
                {toggle("debugAutoOpenConsole")}
                <SettingRow id="resetDebugToolbar">
                  <Button size="sm" onClick={() => onChange({ debugToolbarX: DEFAULT_SETTINGS.debugToolbarX, debugToolbarY: DEFAULT_SETTINGS.debugToolbarY })}>Reset position</Button>
                </SettingRow>
              </SettingsSection>
              </>;
}
