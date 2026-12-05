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
  modelCache: vi.fn(),
  detectProviders: vi.fn(),
  reconcile: vi.fn(),
  listThreads: vi.fn(),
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
    api.modelCache.mockResolvedValue({});
    api.detectProviders.mockResolvedValue([]);
    api.reconcile.mockResolvedValue(undefined);
    api.listThreads.mockResolvedValue([]);
  });

  it("keeps models when an optional catalog call fails", async () => {
    api.skills.mockRejectedValue(new Error("skills unavailable"));
    const snapshot = await startedStore();
    expect(snapshot.models).toEqual([model]);
    expect(snapshot.modelsByProvider[provider.id]).toEqual([model]);
    expect(snapshot.skills).toEqual([]);
    expect(snapshot.error).toBe("");
  });

  it("shows models before slower catalog calls finish", async () => {
    let finishSkills: (value: unknown[]) => void = () => undefined;
    api.skills.mockReturnValue(
      new Promise((resolve) => {
        finishSkills = resolve;
      }),
    );
    vi.resetModules();
    const { store } = await import("./store");
    await store.refreshProjects();
    const starting = store.startProvider(provider.id);
    await vi.waitFor(() => expect(store.getSnapshot().models).toEqual([model]));
    finishSkills([]);
    await starting;
  });

  it("prefills cached models without asking the provider", async () => {
    api.providerStatus.mockResolvedValue({ running: false, instanceId: provider.id });
    api.modelCache.mockResolvedValue({ "claude-default": [model] });
    vi.resetModules();
    const { store } = await import("./store");
    await store.ensureLoaded();
    expect(store.getSnapshot().modelsByProvider["claude-default"]).toEqual([model]);
    await store.loadProviderModels("claude-default");
    expect(api.models).not.toHaveBeenCalled();
  });

  it("opens the install dialog when a provider binary is missing", async () => {
    api.providerStart.mockRejectedValue(
      new Error("claude-agent-acp was not found. Install Claude, or set its binary path in the provider instance."),
    );
    vi.resetModules();
    const { store } = await import("./store");
    await store.refreshProjects();
    const started = await store.startProvider("claude-default");
    expect(started).toBe(false);
    expect(store.getSnapshot().installProviderId).toBe("claude-default");
    expect(store.getSnapshot().error).toBe("");
  });

  it("reports a failed model list", async () => {
    api.models.mockRejectedValue(new Error("opencode was not found."));
    const snapshot = await startedStore();
    expect(snapshot.models).toEqual([]);
    expect(snapshot.error).toBe("opencode was not found.");
  });

  it("reports a failed reconcile on resync", async () => {
    api.reconcile.mockRejectedValue(new Error("Could not reconcile agents."));
    vi.resetModules();
    const { store } = await import("./store");
    await store.resync();
    expect(store.getSnapshot().error).toBe("Could not reconcile agents.");
    expect(api.listThreads).not.toHaveBeenCalled();
  });
});
