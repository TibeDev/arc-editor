import { readFile } from "@tauri-apps/plugin-fs";
import { useEffect, useRef, useState } from "react";
import { extensionOf } from "../../lib/files";
import { APP_SETTINGS_VERSION, loadSettings } from "../../lib/settings";
import type { AppSettings } from "../../lib/settings";
import { IMAGE_MIME } from "../helpers";

export function useSettings() {
  const [settings, setSettings] = useState<AppSettings>(loadSettings);
  const [editorBackgroundUrl, setEditorBackgroundUrl] = useState("");
  const settingsRef = useRef<AppSettings>(settings);

  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      localStorage.setItem(
        "arc.settings",
        JSON.stringify({
          ...settingsRef.current,
          version: APP_SETTINGS_VERSION,
        }),
      );
    }, 250);
    return () => window.clearTimeout(timer);
  }, [settings]);

  useEffect(() => {
    let cancelled = false;
    let objectUrl = "";
    // eslint-disable-next-line react/set-state-in-effect -- Clears the previous editor background before loading a new one.
    setEditorBackgroundUrl("");
    if (!settings.editorBackgroundImage || settings.editorGlassEnabled) return;
    void (async () => {
      try {
        const bytes = await readFile(settings.editorBackgroundImage);
        const mime =
          IMAGE_MIME[extensionOf(settings.editorBackgroundImage)] ??
          "application/octet-stream";
        objectUrl = URL.createObjectURL(new Blob([bytes], { type: mime }));
        if (!cancelled) setEditorBackgroundUrl(objectUrl);
      } catch {
        // Unreadable or missing image falls back to the theme background.
      }
    })();
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [settings.editorBackgroundImage, settings.editorGlassEnabled]);

  const updateSettings = (patch: Partial<AppSettings>) =>
    setSettings((current) => ({ ...current, ...patch }));

  return {
    settings,
    setSettings,
    settingsRef,
    editorBackgroundUrl,
    updateSettings,
  };
}
