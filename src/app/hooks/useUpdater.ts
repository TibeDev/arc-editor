import { Channel, invoke, isTauri } from "@tauri-apps/api/core";
import { useCallback, useEffect, useRef, useState } from "react";
import type {
  AppSettings,
  UpdateChannel,
} from "../../lib/settings";
import type { UpdateDownloadEvent, UpdateInfo } from "../../lib/updater";

export function useUpdater({
  settings,
  settingsRef,
  openFilesRef,
  dirtyGuardRef,
  setMessage,
}: {
  settings: AppSettings;
  settingsRef: { current: AppSettings };
  openFilesRef: { current: { dirty: boolean }[] };
  dirtyGuardRef: { current: () => Promise<boolean> };
  setMessage: (update: string | ((current: string) => string)) => void;
}) {
  const [availableUpdate, setAvailableUpdate] = useState<
    (UpdateInfo & { channel: UpdateChannel; manual: boolean }) | null
  >(null);
  const [dismissedUpdateVersion, setDismissedUpdateVersion] = useState("");
  const [updateChecking, setUpdateChecking] = useState(false);
  const [updateInstalling, setUpdateInstalling] = useState(false);
  const [updateProgress, setUpdateProgress] = useState<{
    downloaded: number;
    total: number | null;
  }>({ downloaded: 0, total: null });
  const [updateError, setUpdateError] = useState("");
  const updateCheckInFlight = useRef(false);
  const updateInstallingRef = useRef(false);

  const installUpdate = useCallback(
    async (automatic = false) => {
      if (!isTauri() || updateInstallingRef.current) return;
      if (openFilesRef.current.some((file) => file.dirty)) {
        if (automatic) return;
        if (!(await dirtyGuardRef.current())) return;
      }
      updateInstallingRef.current = true;
      setUpdateInstalling(true);
      setUpdateError("");
      setUpdateProgress({ downloaded: 0, total: null });
      try {
        const onEvent = new Channel<UpdateDownloadEvent>();
        onEvent.onmessage = (event) => {
          if (event.event === "started") {
            setUpdateProgress({
              downloaded: 0,
              total: event.data.contentLength ?? null,
            });
          } else if (event.event === "progress") {
            setUpdateProgress((current) => ({
              ...current,
              downloaded: current.downloaded + event.data.chunkLength,
            }));
          }
        };
        await invoke("updater_install", { onEvent });
        setAvailableUpdate(null);
        setMessage("Update installed. Restart Arc to finish.");
      } catch (error) {
        const reason = String(error);
        setUpdateError(reason);
        setMessage(`Could not install update: ${reason}`);
        setAvailableUpdate(null);
      } finally {
        updateInstallingRef.current = false;
        setUpdateInstalling(false);
      }
    },
    [dirtyGuardRef, openFilesRef, setMessage],
  );

  const checkForUpdates = useCallback(
    async (
      manual = false,
      allowDowngrade = false,
      channelOverride?: UpdateChannel,
    ) => {
      if (!isTauri()) {
        if (manual)
          setMessage("Updates are only available in the desktop app.");
        return;
      }
      const channel = channelOverride ?? settingsRef.current.updateChannel;
      if (!manual && import.meta.env.DEV) return;
      if (updateCheckInFlight.current || updateInstallingRef.current) return;
      updateCheckInFlight.current = true;
      setUpdateChecking(true);
      setUpdateError("");
      if (manual) setDismissedUpdateVersion("");
      try {
        const info = await invoke<UpdateInfo | null>("updater_check", {
          channel,
          allowDowngrade: manual || allowDowngrade,
        });
        if (settingsRef.current.updateChannel !== channel) return;
        setAvailableUpdate(info ? { ...info, channel, manual } : null);
        return info ?? null;
      } catch (error) {
        const reason = String(error);
        if (settingsRef.current.updateChannel !== channel) return;
        setUpdateError(reason);
        if (manual) setMessage(`Could not check for updates: ${reason}`);
      } finally {
        updateCheckInFlight.current = false;
        setUpdateChecking(false);
      }
    },
    [setMessage, settingsRef],
  );

  useEffect(() => {
    if (!isTauri() || import.meta.env.DEV) return;
    if (!settings.autoCheckUpdates) return;
    const initial = window.setTimeout(() => void checkForUpdates(), 5000);
    const interval = window.setInterval(
      () => void checkForUpdates(),
      6 * 60 * 60 * 1000,
    );
    return () => {
      window.clearTimeout(initial);
      window.clearInterval(interval);
    };
  }, [checkForUpdates, settings.autoCheckUpdates, settings.updateChannel]);

  const previousUpdateChannel = useRef(settings.updateChannel);
  useEffect(() => {
    if (previousUpdateChannel.current === settings.updateChannel) return;
    previousUpdateChannel.current = settings.updateChannel;
    setAvailableUpdate(null);
    setDismissedUpdateVersion("");
    setUpdateError("");
    void (async () => {
      const info = await checkForUpdates(false, true, settings.updateChannel);
      if (!info || settingsRef.current.updateChannel !== settings.updateChannel)
        return;
      await installUpdate();
    })();
  }, [checkForUpdates, installUpdate, settings.updateChannel]);

  useEffect(() => {
    if (import.meta.env.DEV) return;
    if (!availableUpdate || !settings.autoInstallUpdates) return;
    if (availableUpdate.channel !== settings.updateChannel) return;
    if (availableUpdate.manual) return;
    // eslint-disable-next-line react/set-state-in-effect -- Auto-installs a downloaded update.
    void installUpdate(true);
  }, [
    availableUpdate,
    settings.autoInstallUpdates,
    settings.updateChannel,
    installUpdate,
  ]);

  const updatePercent = updateProgress.total
    ? Math.min(
        100,
        Math.round((updateProgress.downloaded / updateProgress.total) * 100),
      )
    : null;

  return {
    availableUpdate,
    dismissedUpdateVersion,
    setDismissedUpdateVersion,
    updateChecking,
    updateInstalling,
    updateProgress,
    updatePercent,
    updateError,
    checkForUpdates,
    installUpdate,
  };
}
