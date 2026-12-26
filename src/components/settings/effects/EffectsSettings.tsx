import { open } from "@tauri-apps/plugin-dialog";
import { SETTINGS_LIMITS } from "../../../lib/settings";
import { Button } from "../../../ui";
import { useAppStores, usePreferences } from "../../../app/state/AppProviders";
import {
  SettingRow,
  SettingsSection,
  SettingSlider,
} from "../common/shared";

export default function EffectsSettings() {
  const settings = usePreferences((state) => state.settings);
  const { preferences } = useAppStores();
  const onChange = preferences.updateSettings;
  const editorBackgroundName =
    settings.editorBackgroundImage.split(/[\\/]/).pop() ?? "";
  const chooseEditorBackground = async () => {
    try {
      const selected = await open({
        multiple: false,
        directory: false,
        title: "Choose app background",
        filters: [
          {
            name: "Images",
            extensions: ["png", "jpg", "jpeg", "webp", "gif", "bmp", "avif"],
          },
        ],
      });
      if (typeof selected === "string")
        onChange({ editorBackgroundImage: selected });
    } catch {
      // Dialog is unavailable outside Tauri.
    }
  };
  return <>
              <SettingsSection title="Background">
                <SettingRow id="editorBackgroundImage" wide>
                  <div className="settings-inline flex flex-wrap items-center gap-sm">
                    <Button size="sm" onClick={() => void chooseEditorBackground()}>Choose image</Button>
                    {settings.editorBackgroundImage && <Button size="sm" variant="ghost" onClick={() => onChange({ editorBackgroundImage: "" })}>Remove</Button>}
                  </div>
                  {settings.editorBackgroundImage && <span className="settings-value min-w-0 overflow-hidden text-app-muted text-md text-ellipsis whitespace-nowrap">{editorBackgroundName}</span>}
                </SettingRow>
                {settings.editorBackgroundImage && <>
                  <SettingSlider id="editorBackgroundTransparency" value={settings.editorBackgroundTransparency} min={SETTINGS_LIMITS.transparency.min} max={SETTINGS_LIMITS.transparency.max} step={SETTINGS_LIMITS.transparency.step} display={`${settings.editorBackgroundTransparency}%`} onChange={(editorBackgroundTransparency) => onChange({ editorBackgroundTransparency })} />
                  <SettingSlider id="editorBackgroundBlur" value={settings.editorBackgroundBlur} min={SETTINGS_LIMITS.editorBackgroundBlur.min} max={SETTINGS_LIMITS.editorBackgroundBlur.max} step={SETTINGS_LIMITS.editorBackgroundBlur.step} display={`${settings.editorBackgroundBlur}px`} onChange={(editorBackgroundBlur) => onChange({ editorBackgroundBlur })} />
                </>}
              </SettingsSection>
              </>;
}
