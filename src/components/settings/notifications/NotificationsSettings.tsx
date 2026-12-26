import { useEffect, useState } from "react";
import { agentsApi } from "../../../lib/agents/api";
import type { PushStatus } from "../../../lib/agents/types";
import { errorMessage } from "../../../lib/errors";
import { SETTINGS_LIMITS } from "../../../lib/settings";
import { Button } from "../../../ui";
import { useAppStores, usePreferences } from "../../../app/state/AppProviders";
import {
  SETTINGS_NOTE_CLASSES,
  SETTINGS_NOTE_ERROR_CLASSES,
  SettingRow,
  SettingsSection,
  SettingSlider,
  toggleSetting,
} from "../common/shared";

export default function NotificationsSettings({ active }: { active: boolean }) {
  const settings = usePreferences((state) => state.settings);
  const { preferences } = useAppStores();
  const onChange = preferences.updateSettings;
  const [pushStatus, setPushStatus] = useState<PushStatus | null>(null);
  const [pushError, setPushError] = useState("");
  const [notificationTestError, setNotificationTestError] = useState("");

  useEffect(() => {
    if (!active) return;
    void agentsApi
      .pushStatus()
      .then(setPushStatus)
      .catch(() => setPushStatus(null));
  }, [active]);

  const toggle = (key: Parameters<typeof toggleSetting>[2]) =>
    toggleSetting(settings, onChange, key);
  const sendTestNotification = async () => {
    setNotificationTestError("");
    try {
      await agentsApi.testNotification();
    } catch (error) {
      setNotificationTestError(errorMessage(error));
    }
  };
  const sendTestPush = async () => {
    setPushError("");
    try {
      await agentsApi.testPush();
    } catch (error) {
      setPushError(errorMessage(error));
    }
  };
  return <>
              <SettingsSection title="Agent notifications">
                {toggle("agentNotifications")}
                <SettingRow id="agentNotificationTest" label="Send test notification" description="Checks that Arc can reach the system notification service.">
                  <Button size="sm" onClick={() => void sendTestNotification()}>Send test</Button>
                </SettingRow>
                {notificationTestError && <p className={SETTINGS_NOTE_ERROR_CLASSES}>{notificationTestError}</p>}
              </SettingsSection>
              <SettingsSection title="Browser push">
                <SettingRow
                  id="browserPushTest"
                  label="Send push test"
                  description={pushStatus ? `${pushStatus.webSubscriptions} browser subscription(s) registered.` : "Push status is unavailable."}
                >
                  <Button size="sm" onClick={() => void sendTestPush()}>Send test</Button>
                </SettingRow>
                {pushError && <p className={SETTINGS_NOTE_ERROR_CLASSES}>{pushError}</p>}
              </SettingsSection>
              <SettingsSection title="Behavior">
                {toggle("notificationsEnabled")}
                {settings.notificationsEnabled && <>
                  {toggle("notificationAutoDismiss")}
                  {settings.notificationAutoDismiss && <SettingSlider id="notificationDuration" value={settings.notificationDuration} min={SETTINGS_LIMITS.notificationDuration.min} max={SETTINGS_LIMITS.notificationDuration.max} step={SETTINGS_LIMITS.notificationDuration.step} display={`${settings.notificationDuration}s`} onChange={(notificationDuration) => onChange({ notificationDuration })} />}
                </>}
              </SettingsSection>
              <p className={SETTINGS_NOTE_CLASSES}>Hover over a notification to pause its timer.</p>
              </>;
}
