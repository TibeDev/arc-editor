import { listen } from "@tauri-apps/api/event";
import { perfMark } from "./perf";
import { TerminalBuffer } from "./terminalBuffer";

type TerminalOutput = { id: string; data: string };
type Subscriber = { callback: (data: string, replay: boolean) => void; active: boolean };

const replayBatchLimit = 256 * 1024;
const subscribers = new Map<string, Set<Subscriber>>();
const output = new TerminalBuffer();
const closedSessions = new Set<string>();
const closedSessionOrder: string[] = [];
const markedOutputSessions = new Set<string>();
let listener: Promise<void> | undefined;

function ensureListener() {
  if (!listener) {
    listener = listen<TerminalOutput>("terminal-output", ({ payload }) => {
      if (closedSessions.has(payload.id)) return;
      if (!markedOutputSessions.has(payload.id)) {
        markedOutputSessions.add(payload.id);
        perfMark("terminal_first_output", { id: payload.id });
      }
      output.append(payload.id, payload.data);
      for (const subscriber of subscribers.get(payload.id) ?? []) {
        if (!subscriber.active) continue;
        try {
          subscriber.callback(payload.data, false);
        } catch {
          // One terminal view must not stop output for the others.
        }
      }
    }).then(() => undefined).catch((error: unknown) => {
      listener = undefined;
      throw error;
    });
  }
  return listener;
}

export function subscribeTerminalOutput(id: string, callback: (data: string, replay: boolean) => void) {
  const subscriber: Subscriber = { callback, active: false };
  const sessionSubscribers = subscribers.get(id) ?? new Set<Subscriber>();
  sessionSubscribers.add(subscriber);
  subscribers.set(id, sessionSubscribers);
  void ensureListener().then(() => {
    if (!sessionSubscribers.has(subscriber)) return;
    let batch = "";
    output.forEach(id, (chunk) => {
      if (!sessionSubscribers.has(subscriber)) return false;
      batch += chunk.data;
      if (batch.length >= replayBatchLimit) {
        callback(batch, true);
        batch = "";
      }
      return true;
    });
    if (batch) callback(batch, true);
    if (sessionSubscribers.has(subscriber)) subscriber.active = true;
  }).catch((error: unknown) => callback(`\r\nTerminal output listener failed: ${String(error)}\r\n`, false));

  return () => {
    subscriber.active = false;
    sessionSubscribers.delete(subscriber);
    if (!sessionSubscribers.size) subscribers.delete(id);
  };
}

export function terminalOutputReady() {
  return ensureListener();
}

export function forgetTerminalOutput(id: string) {
  if (!closedSessions.has(id)) {
    closedSessions.add(id);
    closedSessionOrder.push(id);
    if (closedSessionOrder.length > 128) {
      const oldest = closedSessionOrder.shift();
      if (oldest !== undefined) closedSessions.delete(oldest);
    }
  }
  output.forget(id);
  subscribers.delete(id);
}
