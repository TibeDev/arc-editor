import { errorMessage } from "../lib/errors";
import { invoke as transportInvoke } from "../lib/transport";
import type { SpeechToTextActivation } from "../lib/settings";
import type { SpeechToTextAdapter, SttEvent } from "../lib/stt";

export type RemoteSpeechCapability = {
  enabled: boolean;
  modelId: string;
  modelName: string;
  activation: SpeechToTextActivation;
  live: boolean;
  installed: boolean;
};

export type RemoteSpeechMode = "live" | "after-stop";

export const SPEECH_MODE_KEY = "arc.remote.speechMode";
export const TARGET_RATE = 16_000;
export const MAX_BATCH_SAMPLES = (8 * 1024 * 1024) / 2;
const LIVE_CHUNK_SAMPLES = TARGET_RATE / 4;
const LEVEL_INTERVAL_MS = 50;

export function speechAmplitude(samples: Float32Array): number {
  if (samples.length === 0) return 0;
  let sum = 0;
  for (const sample of samples) sum += sample * sample;
  return Math.max(0, Math.min(1, Math.sqrt(sum / samples.length) * 4));
}

export type MicCapture = { sampleRate: number; stop: () => void };

export type OpenMic = (
  onSamples: (samples: Float32Array) => void,
  onError: (message: string) => void,
) => Promise<MicCapture>;

export type SpeechInvoke = <T>(command: string, args: Record<string, unknown>) => Promise<T>;

type StreamUpdate = { partial: string | null; finals: string[] };

export function readSpeechMode(): RemoteSpeechMode {
  try {
    return localStorage.getItem(SPEECH_MODE_KEY) === "live" ? "live" : "after-stop";
  } catch {
    return "after-stop";
  }
}

export function saveSpeechMode(mode: RemoteSpeechMode) {
  try {
    localStorage.setItem(SPEECH_MODE_KEY, mode);
  } catch {
    return;
  }
}

export function effectiveSpeechMode(
  capability: RemoteSpeechCapability | undefined,
  mode: RemoteSpeechMode,
): RemoteSpeechMode {
  return capability?.live ? mode : "after-stop";
}

export function floatToPcm16(samples: Float32Array): Uint8Array {
  const bytes = new Uint8Array(samples.length * 2);
  const view = new DataView(bytes.buffer);
  samples.forEach((sample, index) => {
    const clamped = Math.max(-1, Math.min(1, sample));
    view.setInt16(index * 2, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
  });
  return bytes;
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  }
  return btoa(binary);
}

export function concatSamples(chunks: Float32Array[]): Float32Array {
  const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const merged = new Float32Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.length;
  }
  return merged;
}

export class Resampler {
  private readonly step: number;
  private position = 0;
  private previous: number | null = null;

  constructor(sourceRate: number) {
    this.step = sourceRate / TARGET_RATE;
  }

  process(input: Float32Array): Float32Array {
    if (this.step === 1 || input.length === 0) return input.slice();
    const frame = new Float32Array(input.length + (this.previous === null ? 0 : 1));
    if (this.previous !== null) frame[0] = this.previous;
    frame.set(input, this.previous === null ? 0 : 1);
    const last = frame.length - 1;
    const output: number[] = [];
    while (this.position <= last) {
      const base = Math.floor(this.position);
      const fraction = this.position - base;
      const left = frame[base];
      const right = base + 1 <= last ? frame[base + 1] : left;
      output.push(left + (right - left) * fraction);
      this.position += this.step;
    }
    this.position -= last;
    this.previous = frame[last];
    return Float32Array.from(output);
  }
}

export const openBrowserMic: OpenMic = async (onSamples, onError) => {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error("Dictation needs a secure connection. Open Arc through Tailscale (HTTPS).");
  }
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
    });
  } catch (error) {
    throw new Error(
      error instanceof DOMException && error.name === "NotAllowedError"
        ? "Microphone access was denied. Allow it in the browser settings."
        : "No microphone is available.",
      { cause: error },
    );
  }
  const context = new AudioContext();
  const source = context.createMediaStreamSource(stream);
  const processor = context.createScriptProcessor(4096, 1, 1);
  processor.onaudioprocess = (event) => {
    onSamples(new Float32Array(event.inputBuffer.getChannelData(0)));
  };
  source.connect(processor);
  processor.connect(context.destination);
  const track = stream.getAudioTracks()[0];
  if (track) track.onended = () => onError("The microphone was disconnected.");
  await context.resume();
  return {
    sampleRate: context.sampleRate,
    stop: () => {
      processor.onaudioprocess = null;
      if (track) track.onended = null;
      source.disconnect();
      processor.disconnect();
      for (const each of stream.getTracks()) each.stop();
      void context.close();
    },
  };
};

type AdapterOptions = {
  activation: SpeechToTextActivation;
  invoke?: SpeechInvoke;
  openMic?: OpenMic;
};

export function createBatchAdapter({
  activation,
  invoke = transportInvoke,
  openMic = openBrowserMic,
}: AdapterOptions): SpeechToTextAdapter {
  let mic: MicCapture | null = null;
  let chunks: Float32Array[] = [];
  let samples = 0;
  let full = false;
  let levelAt = 0;

  const release = () => {
    mic?.stop();
    mic = null;
  };

  return {
    activation,
    shortcut: "",
    start: async (onEvent) => {
      chunks = [];
      samples = 0;
      full = false;
      levelAt = 0;
      let resampler: Resampler | null = null;
      mic = await openMic(
        (input) => {
          const now = performance.now();
          if (now - levelAt >= LEVEL_INTERVAL_MS) {
            levelAt = now;
            onEvent({ kind: "level", level: speechAmplitude(input) });
          }
          if (full || !resampler) return;
          const next = resampler.process(input);
          if (samples + next.length > MAX_BATCH_SAMPLES) {
            full = true;
            onEvent({ kind: "error", message: "Dictation reached the 4 minute limit." });
            return;
          }
          chunks.push(next);
          samples += next.length;
        },
        (message) => onEvent({ kind: "error", message }),
      );
      resampler = new Resampler(mic.sampleRate);
    },
    stop: async () => {
      release();
      const audio = concatSamples(chunks);
      chunks = [];
      if (audio.length === 0) return "";
      const result = await invoke<{ text: string }>("stt_transcribe", {
        audio: bytesToBase64(floatToPcm16(audio)),
        format: "pcm16",
        sampleRate: TARGET_RATE,
      });
      return result.text;
    },
    cancel: async () => {
      release();
      chunks = [];
    },
  };
}

export function createLiveAdapter({
  activation,
  invoke = transportInvoke,
  openMic = openBrowserMic,
}: AdapterOptions): SpeechToTextAdapter {
  let mic: MicCapture | null = null;
  let streamId: string | null = null;
  let pending: Float32Array[] = [];
  let pendingSamples = 0;
  let queue: Promise<void> = Promise.resolve();
  let failed = false;
  let emit: ((event: SttEvent) => void) | null = null;
  let levelAt = 0;

  const release = () => {
    mic?.stop();
    mic = null;
  };

  const fail = (message: string) => {
    if (failed) return;
    failed = true;
    release();
    emit?.({ kind: "error", message });
  };

  const send = (audio: Float32Array) => {
    const id = streamId;
    if (!id || audio.length === 0) return;
    queue = queue.then(async () => {
      if (failed) return;
      try {
        const update = await invoke<StreamUpdate>("stt_stream_audio", {
          streamId: id,
          audio: bytesToBase64(floatToPcm16(audio)),
          sampleRate: TARGET_RATE,
        });
        if (failed) return;
        for (const text of update.finals) emit?.({ kind: "final", text });
        if (update.partial !== null) emit?.({ kind: "partial", text: update.partial });
      } catch (error) {
        fail(errorMessage(error));
      }
    });
  };

  const flush = () => {
    const audio = concatSamples(pending);
    pending = [];
    pendingSamples = 0;
    send(audio);
  };

  const reset = () => {
    streamId = null;
    pending = [];
    pendingSamples = 0;
  };

  return {
    activation,
    shortcut: "",
    start: async (onEvent) => {
      emit = onEvent;
      failed = false;
      queue = Promise.resolve();
      levelAt = 0;
      reset();
      let resampler: Resampler | null = null;
      mic = await openMic(
        (input) => {
          const now = performance.now();
          if (now - levelAt >= LEVEL_INTERVAL_MS) {
            levelAt = now;
            emit?.({ kind: "level", level: speechAmplitude(input) });
          }
          if (failed || !resampler) return;
          const next = resampler.process(input);
          pending.push(next);
          pendingSamples += next.length;
          if (streamId && pendingSamples >= LIVE_CHUNK_SAMPLES) flush();
        },
        fail,
      );
      resampler = new Resampler(mic.sampleRate);
      try {
        const started = await invoke<{ streamId: string }>("stt_stream_start", {
          sampleRate: TARGET_RATE,
        });
        streamId = started.streamId;
      } catch (error) {
        release();
        throw error;
      }
    },
    stop: async () => {
      release();
      if (!failed) flush();
      await queue;
      const id = streamId;
      reset();
      if (!id || failed) return "";
      const result = await invoke<{ text: string }>("stt_stream_finish", { streamId: id });
      return result.text;
    },
    cancel: async () => {
      release();
      const id = streamId;
      failed = true;
      reset();
      await queue;
      if (id) await invoke("stt_stream_cancel", { streamId: id }).catch(() => undefined);
    },
  };
}

export function createRemoteSpeechAdapter(
  capability: RemoteSpeechCapability | undefined,
  mode: RemoteSpeechMode,
  options: Omit<AdapterOptions, "activation"> = {},
): SpeechToTextAdapter | undefined {
  if (!capability?.enabled) return undefined;
  const settings = { ...options, activation: capability.activation };
  return effectiveSpeechMode(capability, mode) === "live"
    ? createLiveAdapter(settings)
    : createBatchAdapter(settings);
}
