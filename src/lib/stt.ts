import { useEffect, useLayoutEffect, useReducer, useRef } from "react";
import { errorMessage } from "./errors";
import type { SpeechToTextActivation, SpeechToTextModelId } from "./settings";

export type SttModelInfo = {
  id: SpeechToTextModelId;
  label: string;
  mode: "live" | "afterStop";
  size: number;
  pros: string;
  cons: string;
  license: string;
  installed: boolean;
};

export type SttStatus = {
  recording: boolean;
  installing: SpeechToTextModelId | null;
  installed: SpeechToTextModelId[];
};

export type SttInstallEvent =
  | { kind: "progress"; downloaded: number; total: number }
  | { kind: "done" }
  | { kind: "error"; message: string };

export type SttEvent =
  | { kind: "partial"; text: string }
  | { kind: "final"; text: string }
  | { kind: "state"; recording: boolean }
  | { kind: "level"; level: number }
  | { kind: "error"; message: string };

export type SpeechToTextAdapter = {
  activation: SpeechToTextActivation;
  /** Keyboard shortcut that starts dictation, such as `ctrl+shift+space`. Empty when unset. */
  shortcut: string;
  start: (onEvent: (event: SttEvent) => void) => Promise<void>;
  stop: () => Promise<string>;
  cancel: () => Promise<void>;
};

export type SpeechPhase = "idle" | "starting" | "recording" | "stopping";

export type SpeechState = {
  phase: SpeechPhase;
  partial: string;
  error: string;
  level: number;
};

export type SpeechAction =
  | { type: "start" }
  | { type: "recording" }
  | { type: "partial"; text: string }
  | { type: "level"; level: number }
  | { type: "final" }
  | { type: "stopping" }
  | { type: "idle" }
  | { type: "error"; message: string }
  | { type: "dismiss" };

export const IDLE_SPEECH: SpeechState = { phase: "idle", partial: "", error: "", level: 0 };

export function speechReducer(state: SpeechState, action: SpeechAction): SpeechState {
  switch (action.type) {
    case "start":
      return { phase: "starting", partial: "", error: "", level: 0 };
    case "recording":
      return state.phase === "starting" ? { ...state, phase: "recording" } : state;
    case "partial":
      return state.phase === "recording" ? { ...state, partial: action.text } : state;
    case "level":
      if (state.phase !== "starting" && state.phase !== "recording") return state;
      return { ...state, level: Math.max(0, Math.min(1, action.level)) };
    case "final":
      return { ...state, partial: "", level: 0 };
    case "stopping":
      return { ...state, phase: "stopping", level: 0 };
    case "idle":
      return { ...state, phase: "idle", partial: "", level: 0 };
    case "error":
      return {
        ...state,
        phase: state.phase === "starting" ? "idle" : state.phase,
        error: action.message,
      };
    case "dismiss":
      return { ...state, error: "" };
  }
}

export function formatModelSize(bytes: number): string {
  return `${Math.round(bytes / 1_000_000)} MB`;
}

export function spacedDictation(text: string, before: string): string {
  const trimmed = text.trim();
  if (!trimmed) return "";
  return before && !/\s$/.test(before) ? ` ${trimmed}` : trimmed;
}

export type SpeechController = {
  start: () => Promise<void>;
  stop: () => Promise<void>;
  cancel: () => Promise<void>;
  dispose: () => void;
};

export function createSpeechController(
  adapterRef: { readonly current: SpeechToTextAdapter | undefined },
  onTextRef: { readonly current: (text: string) => void },
  dispatch: (action: SpeechAction) => void,
): SpeechController {
  const onText = (text: string) => onTextRef.current(text);
  let phase: SpeechPhase = "idle";
  let pending: "stop" | "cancel" | null = null;
  let adapter: SpeechToTextAdapter | undefined;

  const finish = async (mode: "stop" | "cancel") => {
    if (phase === "starting") {
      pending = mode;
      return;
    }
    if (phase !== "recording" || !adapter) return;
    phase = "stopping";
    dispatch({ type: "stopping" });
    try {
      if (mode === "stop") {
        const text = await adapter.stop();
        if (text.trim()) onText(text);
      } else {
        await adapter.cancel();
      }
    } catch (error) {
      dispatch({ type: "error", message: errorMessage(error) });
    } finally {
      phase = "idle";
      dispatch({ type: "idle" });
    }
  };

  const onEvent = (event: SttEvent) => {
    if (event.kind === "partial") dispatch({ type: "partial", text: event.text });
    else if (event.kind === "level") dispatch({ type: "level", level: event.level });
    else if (event.kind === "final") {
      if (event.text.trim()) onText(event.text);
      dispatch({ type: "final" });
    } else if (event.kind === "error") {
      dispatch({ type: "error", message: event.message });
      void finish("stop");
    }
  };

  return {
    start: async () => {
      if (phase !== "idle") return;
      adapter = adapterRef.current;
      if (!adapter) return;
      pending = null;
      phase = "starting";
      dispatch({ type: "start" });
      try {
        await adapter.start(onEvent);
      } catch (error) {
        phase = "idle";
        dispatch({ type: "error", message: errorMessage(error) });
        return;
      }
      phase = "recording";
      dispatch({ type: "recording" });
      if (pending) await finish(pending);
    },
    stop: () => finish("stop"),
    cancel: () => finish("cancel"),
    dispose: () => {
      if (phase === "recording" || phase === "starting") void finish("cancel");
    },
  };
}

export function useSpeechToText(
  adapter: SpeechToTextAdapter | undefined,
  onText: (text: string) => void,
) {
  const [state, dispatch] = useReducer(speechReducer, IDLE_SPEECH);
  const adapterRef = useRef(adapter);
  const onTextRef = useRef(onText);
  useLayoutEffect(() => {
    adapterRef.current = adapter;
    onTextRef.current = onText;
  });
  const controllerRef = useRef<SpeechController | null>(null);
  const controller = () =>
    (controllerRef.current ??= createSpeechController(adapterRef, onTextRef, dispatch));
  useEffect(() => () => controllerRef.current?.dispose(), []);
  return {
    state,
    start: () => controller().start(),
    stop: () => controller().stop(),
    cancel: () => controller().cancel(),
    dismissError: () => dispatch({ type: "dismiss" }),
  };
}
