import { beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  listProjects: vi.fn(),
  listProviders: vi.fn(),
  providerStart: vi.fn(),
  providerStatus: vi.fn(),
  models: vi.fn(),
  agents: vi.fn(),
  commands: vi.fn(),
  skills: vi.fn(),
}));

vi.mock("./api", () => ({
  agentsApi: api,
  subscribeAgents: vi.fn(async () => () => undefined),
}));

const provider = {
  id: "opencode-default",
  driver: "opencode",
  label: "OpenCode",
  kind: "protocol",
  createdAt: "now",
};
const status = { running: true, instanceId: provider.id };
const model = { providerId: "anthropic", modelId: "sonnet", name: "Sonnet" };

async function startedStore() {
  vi.resetModules();
  const { store } = await import("./store");
  await store.refreshProjects();
  await store.startProvider(provider.id);
  return store.getSnapshot();
}

describe("agents catalog loading", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    api.listProjects.mockResolvedValue([]);
    api.listProviders.mockResolvedValue([provider]);
    api.providerStart.mockResolvedValue(status);
    api.providerStatus.mockResolvedValue(status);
    api.models.mockResolvedValue([model]);
    api.agents.mockResolvedValue([]);
    api.commands.mockResolvedValue([]);
    api.skills.mockResolvedValue([]);
  });

  it("keeps models when an optional catalog call fails", async () => {
    api.skills.mockRejectedValue(new Error("skills unavailable"));
    const snapshot = await startedStore();
    expect(snapshot.models).toEqual([model]);
    expect(snapshot.modelsByProvider[provider.id]).toEqual([model]);
    expect(snapshot.skills).toEqual([]);
    expect(snapshot.error).toBe("");
  });

  it("reports a failed model list", async () => {
    api.models.mockRejectedValue(new Error("opencode was not found."));
    const snapshot = await startedStore();
    expect(snapshot.models).toEqual([]);
    expect(snapshot.error).toBe("opencode was not found.");
  });
});
