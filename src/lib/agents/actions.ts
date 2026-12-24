import { agentsApi } from "./api";
import type { AgentsState } from "./store";

const liveModels = new Set<string>();

export function clearLiveModels() {
  liveModels.clear();
}

export function markLiveModel(providerId: string) {
  liveModels.add(providerId);
}

export function hasLiveModel(providerId: string): boolean {
  return liveModels.has(providerId);
}

function terminalThreadIds(state: AgentsState, threadIds: string[]): string[] {
  return threadIds.filter((threadId) => {
    const thread = state.threads.find((entry) => entry.id === threadId);
    if (threadId.startsWith("peer:")) return false;
    const provider = state.providers.find(
      (entry) => entry.id === thread?.providerInstanceId,
    );
    return !thread || provider?.kind === "terminal";
  });
}

export async function closeThreadTerminals(
  state: AgentsState,
  threadIds: string[],
) {
  await Promise.all(
    terminalThreadIds(state, threadIds).map((threadId) =>
      agentsApi
        .terminalSession(threadId)
        .then((sessionId) => agentsApi.terminalClose(sessionId))
        .catch(() => undefined),
    ),
  );
}

export async function advanceThreadTerminals(
  state: AgentsState,
  threadIds: string[],
) {
  await Promise.all(
    terminalThreadIds(state, threadIds).map((threadId) =>
      agentsApi.terminalSession(threadId, true).catch(() => ""),
    ),
  );
}
