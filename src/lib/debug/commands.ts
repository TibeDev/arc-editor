import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type {
  DebugBreakpointsEvent,
  DebugClientRequest,
  DebugOutputEvent,
  DebugPausedEvent,
  DebugResponse,
  DebugResumedEvent,
  DebugSessionInfo,
  DebugStartRequest,
  DebugStateEvent,
  SourceBreakpoints,
} from "./types";

function requireDesktop(): void {
  if (!isTauri()) throw new Error("Debugging is available in Arc desktop.");
}

export const debugApi = {
  start: (request: DebugStartRequest): Promise<DebugSessionInfo> => {
    requireDesktop();
    return invoke<DebugSessionInfo>("debug_start", { request });
  },
  stop: (id: string): Promise<void> => {
    requireDesktop();
    return invoke<void>("debug_stop", { id });
  },
  restart: (id: string): Promise<void> => {
    requireDesktop();
    return invoke<void>("debug_restart", { id });
  },
  request: (id: string, request: DebugClientRequest): Promise<DebugResponse> => {
    requireDesktop();
    return invoke<DebugResponse>("debug_request", { id, request });
  },
  loadBreakpoints: async (workspace: string): Promise<SourceBreakpoints[]> => {
    if (!workspace || !isTauri()) return [];
    const entries = await invoke<SourceBreakpoints[]>("debug_breakpoints_load", { workspace });
    return Array.isArray(entries) ? entries : [];
  },
  saveBreakpoints: async (
    workspace: string,
    breakpoints: SourceBreakpoints[],
  ): Promise<void> => {
    if (!workspace || !isTauri()) return;
    await invoke<void>("debug_breakpoints_save", { workspace, breakpoints });
  },
};

function listenDebugEvent<T>(
  event: string,
  handler: (payload: T) => void,
): Promise<() => void> {
  if (!isTauri()) return Promise.resolve(() => undefined);
  return listen<T>(event, (message) => handler(message.payload));
}

export const onDebugState = (handler: (event: DebugStateEvent) => void) =>
  listenDebugEvent("debug:state", handler);

export const onDebugOutput = (handler: (event: DebugOutputEvent) => void) =>
  listenDebugEvent("debug:output", handler);

export const onDebugPaused = (handler: (event: DebugPausedEvent) => void) =>
  listenDebugEvent("debug:paused", handler);

export const onDebugResumed = (handler: (event: DebugResumedEvent) => void) =>
  listenDebugEvent("debug:resumed", handler);

export const onDebugBreakpoints = (
  handler: (event: DebugBreakpointsEvent) => void,
) => listenDebugEvent("debug:breakpoints", handler);
