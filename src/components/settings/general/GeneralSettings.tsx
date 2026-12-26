import { DEFAULT_SETTINGS } from "../../../lib/settings";
import type { StartupScreen } from "../../../lib/machinePreferences";
import { Button, Select } from "../../../ui";
import { useAppStores, usePreferences, useShell } from "../../../app/state/AppProviders";
import {
  SettingRow,
  SettingsSection,
  toggleSetting,
} from "../common/shared";

export default function GeneralSettings() {
  const settings = usePreferences((state) => state.settings);
  const startupScreen = useShell((state) => state.startupScreen);
  const { preferences, shell } = useAppStores();
  const onChange = preferences.updateSettings;
  const toggle = (key: Parameters<typeof toggleSetting>[2]) =>
    toggleSetting(settings, onChange, key);
  return <>
              <SettingsSection title="Startup">
                <SettingRow id="startupScreen">
                  <Select
                    ariaLabel="Startup screen"
                    value={startupScreen}
                    onChange={(value) =>
                      shell.setStartupScreen(value as StartupScreen)
                    }
                    options={[
                      { value: "editor", label: "Editor" },
                      { value: "agents", label: "Agents" },
                      { value: "last", label: "Last used" },
                    ]}
                  />
                </SettingRow>
              </SettingsSection>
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
