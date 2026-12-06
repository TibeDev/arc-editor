import { Channel, invoke } from "@tauri-apps/api/core";
import type { SpeechToTextModelId } from "./settings";
import type { SttEvent, SttInstallEvent, SttModelInfo, SttStatus } from "./stt";

export const sttApi = {
  status: () => invoke<SttStatus>("stt_status"),
  models: () => invoke<SttModelInfo[]>("stt_models"),
  install: (modelId: SpeechToTextModelId, onEvent: (event: SttInstallEvent) => void) => {
    const channel = new Channel<SttInstallEvent>();
    channel.onmessage = onEvent;
    return invoke<void>("stt_model_install", { modelId, onEvent: channel });
  },
  remove: (modelId: SpeechToTextModelId) => invoke<void>("stt_model_remove", { modelId }),
  start: (modelId: SpeechToTextModelId, onEvent: (event: SttEvent) => void) => {
    const channel = new Channel<SttEvent>();
    channel.onmessage = onEvent;
    return invoke<void>("stt_start", { modelId, onEvent: channel });
  },
  stop: () => invoke<string>("stt_stop"),
  cancel: () => invoke<void>("stt_cancel"),
};
