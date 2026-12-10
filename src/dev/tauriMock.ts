import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import { fixtureHandlers, fixtureMarker } from "./fixtures";

const reported = new Set<string>();

function unmockedCommands(): string[] {
  return [...reported].sort();
}

export function installTauriMock(): void {
  Object.assign(window, { isTauri: true });
  mockWindows("main");
  mockIPC(
    (command, payload) => {
      const handler = fixtureHandlers[command];
      if (handler) return handler(payload as Record<string, unknown> | undefined);
      if (!reported.has(command)) {
        reported.add(command);
        console.info(`[${fixtureMarker}] unmocked command: ${command}`);
      }
      return null;
    },
    { shouldMockEvents: true },
  );
  Object.assign(window, { __arcPreviewUnmocked: unmockedCommands });
}
