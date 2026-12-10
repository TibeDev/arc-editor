import { invoke as tauriInvoke } from "@tauri-apps/api/core";
import { listen as tauriListen } from "@tauri-apps/api/event";
import { setTransport } from './transport';
import type { Transport } from './transport';

const tauriTransport: Transport = {
  invoke: <T,>(command: string, args?: Record<string, unknown>) =>
    tauriInvoke<T>(command, args),
  listen: async <T,>(event: string, handler: (payload: T) => void) =>
    tauriListen<T>(event, (message) => handler(message.payload)),
};

setTransport(tauriTransport);
