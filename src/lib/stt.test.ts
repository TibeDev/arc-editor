import { describe, expect, it } from "vitest";
import {
  createSpeechController,
  IDLE_SPEECH,
  spacedDictation,
  speechReducer,
} from "./stt";
import type { SpeechAction, SpeechState, SpeechToTextAdapter, SttEvent } from "./stt";

function harness(overrides: Partial<SpeechToTextAdapter> = {}) {
  let state: SpeechState = IDLE_SPEECH;
  let emit: ((event: SttEvent) => void) | undefined;
  const inserted: string[] = [];
  const calls: string[] = [];
  const adapter: SpeechToTextAdapter = {
    activation: "push-to-talk",
    shortcut: "",
    start: async (onEvent) => {
      calls.push("start");
      emit = onEvent;
    },
    stop: async () => {
      calls.push("stop");
      return "tail words";
    },
    cancel: async () => {
      calls.push("cancel");
    },
    ...overrides,
  };
  const controller = createSpeechController(
    { current: adapter },
    { current: (text: string) => void inserted.push(text) },
    (action: SpeechAction) => {
      state = speechReducer(state, action);
    },
  );
  return {
    controller,
    inserted,
    calls,
    state: () => state,
    emit: (event: SttEvent) => emit?.(event),
  };
}

describe("speech controller", () => {
  it("moves idle -> recording -> partial -> final -> idle", async () => {
    const run = harness();
    await run.controller.start();
    expect(run.state().phase).toBe("recording");
    run.emit({ kind: "partial", text: "hello wor" });
    expect(run.state().partial).toBe("hello wor");
    run.emit({ kind: "final", text: "hello world" });
    expect(run.state().partial).toBe("");
    expect(run.inserted).toEqual(["hello world"]);
    await run.controller.stop();
    expect(run.inserted).toEqual(["hello world", "tail words"]);
    expect(run.state()).toEqual(IDLE_SPEECH);
  });

  it("cancel discards the utterance", async () => {
    const run = harness();
    await run.controller.start();
    run.emit({ kind: "partial", text: "never mind" });
    await run.controller.cancel();
    expect(run.calls).toEqual(["start", "cancel"]);
    expect(run.inserted).toEqual([]);
    expect(run.state()).toEqual(IDLE_SPEECH);
  });

  it("stops right after start when released early", async () => {
    let release: (() => void) | undefined;
    const run = harness({
      start: () =>
        new Promise<void>((resolve) => {
          release = resolve;
        }),
    });
    const starting = run.controller.start();
    expect(run.state().phase).toBe("starting");
    await run.controller.stop();
    release?.();
    await starting;
    expect(run.state().phase).toBe("idle");
    expect(run.inserted).toEqual(["tail words"]);
  });

  it("reports a start failure and returns to idle", async () => {
    const run = harness({
      start: async () => {
        throw new Error("No microphone found. Connect one and try again.");
      },
    });
    await run.controller.start();
    expect(run.state()).toEqual({
      phase: "idle",
      partial: "",
      level: 0,
      error: "No microphone found. Connect one and try again.",
    });
  });

  it("tracks clamped microphone level only while dictating", async () => {
    const run = harness();
    await run.controller.start();
    run.emit({ kind: "level", level: 0.42 });
    expect(run.state().level).toBe(0.42);
    run.emit({ kind: "level", level: 2 });
    expect(run.state().level).toBe(1);
    run.emit({ kind: "level", level: -1 });
    expect(run.state().level).toBe(0);
    await run.controller.stop();
    expect(run.state()).toEqual(IDLE_SPEECH);
  });

  it("keeps text and the error when the device fails mid-recording", async () => {
    const run = harness();
    await run.controller.start();
    run.emit({ kind: "error", message: "The microphone was disconnected." });
    await Promise.resolve();
    await Promise.resolve();
    expect(run.calls).toEqual(["start", "stop"]);
    expect(run.inserted).toEqual(["tail words"]);
    expect(run.state().phase).toBe("idle");
    expect(run.state().error).toBe("The microphone was disconnected.");
  });

  it("ignores start while already recording", async () => {
    const run = harness();
    await run.controller.start();
    await run.controller.start();
    expect(run.calls).toEqual(["start"]);
  });
});

describe("spacedDictation", () => {
  it("adds one space only when needed", () => {
    expect(spacedDictation(" hello ", "")).toBe("hello");
    expect(spacedDictation("world", "hello")).toBe(" world");
    expect(spacedDictation("world", "hello ")).toBe("world");
    expect(spacedDictation("  ", "hello")).toBe("");
  });
});
