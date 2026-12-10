import { describe, expect, it, vi } from "vitest";
import type { SttEvent } from "../stt";
import { createPluginSpeechApi, speechUnavailableReason } from "./speech";
import type { PluginSpeechDeps } from "./speech";

function setup(options: { enabled?: boolean; installed?: boolean } = {}) {
  let onEvent: ((event: SttEvent) => void) | null = null;
  const disposers: (() => void)[] = [];
  const deps: PluginSpeechDeps = {
    settings: () => ({ enabled: options.enabled ?? true, model: "zipformer-en-live", activation: "toggle" }),
    status: async () => ({ recording: false, installing: null, installed: options.installed === false ? [] : ["zipformer-en-live"] }),
    start: vi.fn(async (_model, handler: (event: SttEvent) => void) => { onEvent = handler; }),
    stop: vi.fn(async () => " tail"),
    cancel: vi.fn(async () => undefined),
    track: (dispose) => { disposers.push(dispose); },
  };
  return { speech: createPluginSpeechApi(deps), deps, emit: (event: SttEvent) => onEvent?.(event), teardown: () => disposers.forEach((dispose) => dispose()) };
}

describe("plugin speech api", () => {
  it("explains why speech cannot start", async () => {
    expect(speechUnavailableReason({ enabled: false, installed: true, recording: false })).toContain("Settings");
    await expect(setup({ enabled: false }).speech.start()).rejects.toThrow("Speech to text is off");
    await expect(setup({ installed: false }).speech.start()).rejects.toThrow("No speech model");
  });

  it("streams partial and final text, then ends on stop", async () => {
    const { speech, emit } = setup();
    const events: string[] = [];
    const session = await speech.start({
      onPartial: (text) => events.push(`partial:${text}`),
      onFinal: (text) => events.push(`final:${text}`),
      onEnd: () => events.push("end"),
      onLevel: (level) => events.push(`level:${level}`),
    });
    emit({ kind: "level", level: 0.5 });
    emit({ kind: "partial", text: "hel" });
    emit({ kind: "final", text: "hello" });
    await session.stop();
    emit({ kind: "partial", text: "late" });
    expect(events).toEqual(["level:0.5", "partial:hel", "final:hello", "final: tail", "end"]);
  });

  it("allows one session at a time and cancels on teardown", async () => {
    const first = setup();
    const second = setup();
    await first.speech.start();
    await expect(second.speech.start()).rejects.toThrow("already in use");
    first.teardown();
    await Promise.resolve();
    expect(first.deps.cancel).toHaveBeenCalled();
    const session = await second.speech.start();
    await session.cancel();
  });
});
