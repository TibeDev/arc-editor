import { invoke as tauriInvoke } from "@tauri-apps/api/core";
import { listen as tauriListen } from "@tauri-apps/api/event";

export type Transport = {
  invoke<T>(command: string, args?: Record<string, unknown>): Promise<T>;
  listen<T>(event: string, handler: (payload: T) => void): Promise<() => void>;
};

function tauriTransport(): Transport {
  return {
    invoke: <T,>(command: string, args?: Record<string, unknown>) =>
      tauriInvoke<T>(command, args),
    listen: async <T,>(event: string, handler: (payload: T) => void) => {
      const unlisten = await tauriListen<T>(event, (message) =>
        handler(message.payload),
      );
      return unlisten;
    },
  };
}

let current: Transport | null = null;

function transport(): Transport {
  if (!current) current = tauriTransport();
  return current;
}

export function setTransport(next: Transport): void {
  current = next;
}

export function invoke<T>(
  command: string,
  args?: Record<string, unknown>,
): Promise<T> {
  return transport().invoke<T>(command, args);
}

export function listen<T>(
  event: string,
  handler: (payload: T) => void,
): Promise<() => void> {
  return transport().listen<T>(event, handler);
}
