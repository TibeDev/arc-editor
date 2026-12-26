import { useState } from "react";
import { LoaderCircle } from "lucide-react";
import { formatModelSize } from "../../../lib/stt";
import type { AppSettings, SpeechToTextModelId } from "../../../lib/settings";
import { useAppStores, usePreferences } from "../../../app/state/AppProviders";
import { Button, Dialog, Select } from "../../../ui";
import ShortcutRecorder from "../../common/ShortcutRecorder";
import {
  SETTINGS_NOTE_CLASSES,
  SETTINGS_NOTE_ERROR_CLASSES,
  SettingRow,
  SettingsSection,
  SettingToggleRow,
} from "../common/shared";
import { useSpeechModels } from "./useSpeechModels";

export default function SpeechToTextSettings() {
  const settings = usePreferences((state) => state.settings);
  const { preferences } = useAppStores();
  const onChange = preferences.updateSettings;
  const { models, installing, progress, error, install, remove } =
    useSpeechModels();
  const [consentOpen, setConsentOpen] = useState(false);
  const selectedId = settings.agentSpeechToTextModel;
  const selected = models.find((model) => model.id === selectedId);
  const percent = progress?.total ? Math.min(100, Math.round((progress.downloaded / progress.total) * 100)) : null;
  const downloading = installing === selectedId;
  const fileStatus = selected?.installed
    ? "Installed. Works offline."
    : downloading
      ? percent === null ? "Downloading…" : `Downloading… ${percent}%`
      : selected
        ? `${formatModelSize(selected.size)} download from Hugging Face.`
        : "Not installed.";
  const modelOptions = models.length
    ? models.map((model) => ({ value: model.id, label: `${model.label}, ${formatModelSize(model.size)}` }))
    : [{ value: selectedId, label: selectedId }];

  return <>
    <SettingsSection title="Speech to text">
      <SettingToggleRow
        id="agentSpeechToTextEnabled"
        checked={settings.agentSpeechToTextEnabled}
        onChange={(enabled) => {
          if (!enabled || selected?.installed) onChange({ agentSpeechToTextEnabled: enabled });
          else setConsentOpen(true);
        }}
      />
      <SettingRow id="agentSpeechToTextModel" description={selected ? `${selected.pros} ${selected.cons}` : undefined}>
        <Select value={selectedId} ariaLabel="Speech model" options={modelOptions} onChange={(next) => onChange({ agentSpeechToTextModel: next as SpeechToTextModelId })} />
      </SettingRow>
      <SettingRow id="agentSpeechToTextModelFiles" label="Model files" description={fileStatus}>
        {selected?.installed
          ? <Button size="sm" variant="ghost" onClick={() => void remove(selectedId)}>Remove model</Button>
          : downloading
            ? <LoaderCircle size={15} className="ui-motion-spin" aria-hidden="true" />
            : <Button size="sm" disabled={installing !== null || !selected} onClick={() => void install(selectedId)}>Download model</Button>}
      </SettingRow>
      <SettingRow id="agentSpeechToTextActivation">
        <Select value={settings.agentSpeechToTextActivation} ariaLabel="Mic button and shortcut" onChange={(next) => onChange({ agentSpeechToTextActivation: next as AppSettings["agentSpeechToTextActivation"] })} options={[
          { value: "push-to-talk", label: "Hold to talk" },
          { value: "toggle", label: "Press to start and stop" },
        ]} />
      </SettingRow>
      <SettingRow id="agentSpeechToTextShortcut">
        <ShortcutRecorder value={settings.agentSpeechToTextShortcut} ariaLabel="Dictation shortcut" onChange={(next) => onChange({ agentSpeechToTextShortcut: next })} />
      </SettingRow>
      {error && <p className={SETTINGS_NOTE_ERROR_CLASSES}>{error}</p>}
    </SettingsSection>
    <p className={SETTINGS_NOTE_CLASSES}>Speech is transcribed on this computer. Audio and text never leave it. English only.</p>
    <Dialog
      open={consentOpen}
      title={`Download ${selected?.label ?? "the speech model"}?`}
      description="Arc downloads the model once from Hugging Face. Speech is transcribed on this computer and never leaves it."
      size="sm"
      closeOnBackdrop
      onClose={() => setConsentOpen(false)}
      footer={<>
        <Button variant="ghost" onClick={() => setConsentOpen(false)}>Cancel</Button>
        <Button disabled={!selected} onClick={() => {
          setConsentOpen(false);
          onChange({ agentSpeechToTextEnabled: true });
          void install(selectedId);
        }}>Download and turn on</Button>
      </>}
    >
      {selected && <dl className="settings-stt-facts grid grid-cols-[max-content_minmax(calc(0*var(--space-xs)),1fr)] gap-x-lg gap-y-sm m-0 text-md leading-normal [&_dt]:text-app-muted [&_dd]:m-0 [&_dd]:text-app-text">
        <dt>Size</dt>
        <dd>{formatModelSize(selected.size)}</dd>
        <dt>Strengths</dt>
        <dd>{selected.pros}</dd>
        <dt>Limits</dt>
        <dd>{selected.cons}</dd>
      </dl>}
    </Dialog>
  </>;
}
