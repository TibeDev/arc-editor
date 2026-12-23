import { describe, expect, it } from "vitest";
import {
  bytesToBase64,
  createRemoteSpeechAdapter,
  effectiveSpeechMode,
  floatToPcm16,
  MAX_BATCH_SAMPLES,
  Resampler,
} from "./speech";
import type { OpenMic, RemoteSpeechCapability, SpeechInvoke } from "./speech";
import type { SttEvent } from "../lib/stt";

const liveHost: RemoteSpeechCapability = {
  enabled: true,
  modelId: "zipformer-20m-live",
  modelName: "Zipformer Small (live)",
  activation: "toggle",
  live: true,
  installed: true,
};

function fakeMic(sampleRate = 16_000) {
  let push: ((samples: Float32Array) => void) | undefined;
  let fail: ((message: string) => void) | undefined;
  let stopped = 0;
  const openMic: OpenMic = async (onSamples, onError) => {
    push = onSamples;
    fail = onError;
    return { sampleRate, stop: () => (stopped += 1) };
  };
  return {
    openMic,
    feed: (samples: number) => push?.(new Float32Array(samples).fill(0.25)),
    fail: (message: string) => fail?.(message),
    stopped: () => stopped,
  };
}

type Call = { command: string; args: Record<string, unknown> };

function fakeHost(handler: (call: Call) => unknown) {
  const calls: Call[] = [];
  const invoke = (async (command: string, args: Record<string, unknown>) => {
    const call = { command, args };
    calls.push(call);
    return handler(call);
  }) as SpeechInvoke;
  return { invoke, calls };
}

const flush = () =>
  new Promise((resolve) => {
    setTimeout(resolve, 0);
  });

describe("remote speech capability", () => {
  it("hides the mic when the host is off or the model is missing", () => {
    expect(createRemoteSpeechAdapter(undefined, "after-stop")).toBeUndefined();
    expect(
      createRemoteSpeechAdapter({ ...liveHost, enabled: false, installed: false }, "live"),
    ).toBeUndefined();
    const adapter = createRemoteSpeechAdapter(liveHost, "after-stop");
    expect(adapter?.activation).toBe("toggle");
    expect(adapter?.shortcut).toBe("");
  });

  it("forces after-stop when the host model is not live", () => {
    expect(effectiveSpeechMode(liveHost, "live")).toBe("live");
    expect(effectiveSpeechMode({ ...liveHost, live: false }, "live")).toBe("after-stop");
    expect(effectiveSpeechMode(undefined, "live")).toBe("after-stop");
  });
});

describe("audio helpers", () => {
  it("encodes clamped PCM16 little endian as base64", () => {
    const bytes = floatToPcm16(Float32Array.from([0, 1, -1, 2]));
    expect(Array.from(bytes)).toEqual([0, 0, 0xff, 0x7f, 0x00, 0x80, 0xff, 0x7f]);
    expect(bytesToBase64(Uint8Array.from([0, 1, 2]))).toBe("AAEC");
  });

  it("resamples 48 kHz to 16 kHz across chunks", () => {
    const resampler = new Resampler(48_000);
    const input = Float32Array.from({ length: 4800 }, (_, index) => index);
    const output: number[] = [];
    for (let offset = 0; offset < input.length; offset += 441) {
      output.push(...resampler.process(input.subarray(offset, offset + 441)));
    }
    expect(Math.abs(output.length - 1600)).toBeLessThanOrEqual(1);
    output.forEach((value, index) => expect(value).toBeCloseTo(index * 3, 3));
  });
});

describe("batch adapter", () => {
  it("sends one PCM16 clip on stop and returns the text", async () => {
    const mic = fakeMic(48_000);
    const host = fakeHost(() => ({ text: "hello arc" }));
    const empty = createRemoteSpeechAdapter(liveHost, "after-stop", {
      ...host,
      openMic: fakeMic().openMic,
    })!;
    await empty.start(() => undefined);
    expect(await empty.stop()).toBe("");
    const recorded = createRemoteSpeechAdapter(liveHost, "after-stop", {
      ...host,
      openMic: mic.openMic,
    })!;
    await recorded.start(() => undefined);
    mic.feed(4800);
    expect(await recorded.stop()).toBe("hello arc");
    expect(mic.stopped()).toBe(1);
    expect(host.calls).toHaveLength(1);
    const [call] = host.calls;
    expect(call.command).toBe("stt_transcribe");
    expect(call.args.format).toBe("pcm16");
    expect(call.args.sampleRate).toBe(16_000);
    const bytes = atob(String(call.args.audio)).length;
    expect(Math.abs(bytes - 3200)).toBeLessThanOrEqual(2);
  });

  it("drops audio on cancel and reports the length limit", async () => {
    const mic = fakeMic();
    const host = fakeHost(() => ({ text: "unused" }));
    const events: SttEvent[] = [];
    const adapter = createRemoteSpeechAdapter(liveHost, "after-stop", {
      ...host,
      openMic: mic.openMic,
    })!;
    await adapter.start((event) => events.push(event));
    mic.feed(MAX_BATCH_SAMPLES + 1);
    expect(events).toEqual([
      { kind: "level", level: 1 },
      { kind: "error", message: "Dictation reached the 4 minute limit." },
    ]);
    mic.feed(1600);
    await adapter.cancel();
    expect(mic.stopped()).toBe(1);
    expect(host.calls).toHaveLength(0);
  });
});

describe("live adapter", () => {
  it("sends chunks in order and inserts only the finish tail", async () => {
    const mic = fakeMic();
    let resolveFirst: ((value: unknown) => void) | undefined;
    const order: number[] = [];
    let chunk = 0;
    const host = fakeHost(({ command }) => {
      if (command === "stt_stream_start") return { streamId: "s1", mode: "live" };
      if (command === "stt_stream_finish") return { text: "tail" };
      const index = chunk++;
      if (index === 0)
        return new Promise((resolve) => {
          resolveFirst = resolve;
        }).then(() => {
          order.push(0);
          return { partial: "hel", finals: [] };
        });
      order.push(index);
      return { partial: null, finals: ["hello there"] };
    });
    const events: SttEvent[] = [];
    const adapter = createRemoteSpeechAdapter(liveHost, "live", {
      ...host,
      openMic: mic.openMic,
    })!;
    await adapter.start((event) => events.push(event));
    mic.feed(4000);
    mic.feed(4000);
    await flush();
    expect(host.calls.filter((call) => call.command === "stt_stream_audio")).toHaveLength(1);
    resolveFirst?.(null);
    mic.feed(100);
    const text = await adapter.stop();
    expect(order).toEqual([0, 1, 2]);
    expect(text).toBe("tail");
    expect(events).toEqual([
      { kind: "level", level: 1 },
      { kind: "partial", text: "hel" },
      { kind: "final", text: "hello there" },
      { kind: "final", text: "hello there" },
    ]);
    expect(host.calls.map((call) => call.command)).toEqual([
      "stt_stream_start",
      "stt_stream_audio",
      "stt_stream_audio",
      "stt_stream_audio",
      "stt_stream_finish",
    ]);
    expect(host.calls.every((call) => call.command === "stt_stream_start" || call.args.streamId === "s1")).toBe(true);
  });

  it("cancels the host stream and stops the mic", async () => {
    const mic = fakeMic();
    const host = fakeHost(({ command }) =>
      command === "stt_stream_start" ? { streamId: "s2", mode: "live" } : {},
    );
    const adapter = createRemoteSpeechAdapter(liveHost, "live", {
      ...host,
      openMic: mic.openMic,
    })!;
    await adapter.start(() => undefined);
    mic.feed(1000);
    await adapter.cancel();
    expect(mic.stopped()).toBe(1);
    expect(host.calls.map((call) => call.command)).toEqual(["stt_stream_start", "stt_stream_cancel"]);
  });

  it("reports a transport error once and skips finish", async () => {
    const mic = fakeMic();
    const host = fakeHost(({ command }) => {
      if (command === "stt_stream_start") return { streamId: "s3", mode: "live" };
      throw new Error("Connection to Arc was lost.");
    });
    const events: SttEvent[] = [];
    const adapter = createRemoteSpeechAdapter(liveHost, "live", {
      ...host,
      openMic: mic.openMic,
    })!;
    await adapter.start((event) => events.push(event));
    mic.feed(4000);
    mic.feed(4000);
    await flush();
    expect(events).toEqual([
      { kind: "level", level: 1 },
      { kind: "error", message: "Connection to Arc was lost." },
    ]);
    expect(mic.stopped()).toBe(1);
    expect(await adapter.stop()).toBe("");
    expect(host.calls.map((call) => call.command)).toEqual(["stt_stream_start", "stt_stream_audio"]);
  });

  it("releases the mic when the host refuses to start", async () => {
    const mic = fakeMic();
    const host = fakeHost(() => {
      throw new Error("Another device is using speech to text. Try again shortly.");
    });
    const adapter = createRemoteSpeechAdapter(liveHost, "live", {
      ...host,
      openMic: mic.openMic,
    })!;
    await expect(adapter.start(() => undefined)).rejects.toThrow("Another device");
    expect(mic.stopped()).toBe(1);
  });
});
