import { errorMessage } from "../errors";
import type { SpeechToTextActivation, SpeechToTextModelId } from "../settings";
import type { SttEvent, SttStatus } from "../stt";

export type PluginSpeechStatus = {
  enabled: boolean;
  model: SpeechToTextModelId;
  installed: boolean;
  recording: boolean;
  activation: SpeechToTextActivation;
  /** Why speech cannot start right now, or null when it can. */
  reason: string | null;
};

export type PluginSpeechHandlers = {
  onPartial?: (text: string) => void;
  /** Called for each finished segment; segments add up to the transcript. */
  onFinal?: (text: string) => void;
  onError?: (message: string) => void;
  /** Microphone loudness from 0 to 1, about every 60 ms. */
  onLevel?: (level: number) => void;
  onEnd?: () => void;
};

export type PluginSpeechSession = {
  stop: () => Promise<void>;
  cancel: () => Promise<void>;
};

export type PluginSpeechApi = {
  status: () => Promise<PluginSpeechStatus>;
  start: (handlers?: PluginSpeechHandlers) => Promise<PluginSpeechSession>;
};

export type PluginSpeechDeps = {
  settings: () => { enabled: boolean; model: SpeechToTextModelId; activation: SpeechToTextActivation };
  status: () => Promise<SttStatus>;
  start: (modelId: SpeechToTextModelId, onEvent: (event: SttEvent) => void) => Promise<void>;
  stop: () => Promise<string>;
  cancel: () => Promise<void>;
  track: (dispose: () => void) => void;
};

let activeSession: { owner: symbol; cancel: () => Promise<void> } | null = null;

export function speechUnavailableReason(status: { enabled: boolean; installed: boolean; recording: boolean }): string | null {
  if (!status.enabled) return "Speech to text is off. Turn it on in Settings.";
  if (!status.installed) return "No speech model is installed. Install one in Settings.";
  if (status.recording) return "The microphone is already in use.";
  return null;
}

/** Speech for plugins on top of the desktop dictation engine and the user's speech settings. */
export function createPluginSpeechApi(deps: PluginSpeechDeps): PluginSpeechApi {
  const owner = Symbol("plugin-speech");

  const status = async (): Promise<PluginSpeechStatus> => {
    const settings = deps.settings();
    const engine = await deps.status();
    const base = {
      enabled: settings.enabled,
      model: settings.model,
      installed: engine.installed.includes(settings.model),
      recording: engine.recording,
      activation: settings.activation,
    };
    return { ...base, reason: speechUnavailableReason(base) };
  };

  deps.track(() => {
    if (activeSession?.owner === owner) void activeSession.cancel();
  });

  return {
    status,
    start: async (handlers = {}) => {
      const current = await status();
      if (current.reason) throw new Error(current.reason);
      if (activeSession) throw new Error("The microphone is already in use.");
      let open = true;
      const end = () => {
        if (!open) return;
        open = false;
        if (activeSession?.owner === owner) activeSession = null;
        handlers.onEnd?.();
      };
      const finish = async (mode: "stop" | "cancel") => {
        if (!open) return;
        try {
          if (mode === "stop") {
            const text = await deps.stop();
            if (text.trim()) handlers.onFinal?.(text);
          } else {
            await deps.cancel();
          }
        } catch (error) {
          handlers.onError?.(errorMessage(error));
        } finally {
          end();
        }
      };
      activeSession = { owner, cancel: () => finish("cancel") };
      try {
        await deps.start(current.model, (event) => {
          if (!open) return;
          if (event.kind === "partial") handlers.onPartial?.(event.text);
          else if (event.kind === "level") handlers.onLevel?.(event.level);
          else if (event.kind === "final") {
            if (event.text.trim()) handlers.onFinal?.(event.text);
          } else if (event.kind === "error") {
            handlers.onError?.(event.message);
            void finish("stop");
          }
        });
      } catch (error) {
        open = false;
        activeSession = null;
        throw new Error(errorMessage(error), { cause: error });
      }
      return { stop: () => finish("stop"), cancel: () => finish("cancel") };
    },
  };
}
