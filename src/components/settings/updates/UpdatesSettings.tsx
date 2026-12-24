import { LoaderCircle, RefreshCw } from "lucide-react";
import type { AppSettings } from "../../../lib/settings";
import { Button, IconButton, Select } from "../../../ui";
import { useAppStores, usePreferences, useShell } from "../../../app/state/AppProviders";
import { useUpdateContext } from "../../../app/state/UpdateProvider";
import {
  SettingRow,
  SettingsSection,
  toggleSetting,
} from "../common/shared";

export default function UpdatesSettings() {
  const settings = usePreferences((state) => state.settings);
  const appVersion = useShell((state) => state.appVersion);
  const { preferences } = useAppStores();
  const onChange = preferences.updateSettings;
  const {
    availableUpdate: updateAvailable,
    updateChecking,
    updateInstalling,
    updateProgress,
    updateError,
    checkForUpdates,
    installUpdate,
  } = useUpdateContext();
  const toggle = (key: Parameters<typeof toggleSetting>[2]) =>
    toggleSetting(settings, onChange, key);
  const updatePercent = updateProgress.total
    ? Math.min(100, Math.round((updateProgress.downloaded / updateProgress.total) * 100))
    : null;
  const onCheckForUpdates = () => void checkForUpdates(true);
  const onInstallUpdate = () => void installUpdate();
  return <>
              <SettingsSection title="Version and channel">
                <SettingRow id="updateChannel">
                  <Select value={settings.updateChannel} ariaLabel="Channel" onChange={(next) => onChange({ updateChannel: next as AppSettings["updateChannel"] })} options={[{ value: "stable", label: "Stable" }, { value: "beta", label: "Beta" }]} />
                </SettingRow>
                <SettingRow id="remoteVersion" label="Version" description={`Current version: ${appVersion || "unknown"}`}>
                  <div className="settings-inline">
                    <IconButton label="Check for updates" disabled={updateChecking || updateInstalling} onClick={onCheckForUpdates}>{updateChecking ? <LoaderCircle size={15} className="ui-motion-spin" /> : <RefreshCw size={15} />}</IconButton>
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
            
  </>;
}
