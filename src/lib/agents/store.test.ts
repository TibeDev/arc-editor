import { beforeEach, describe, expect, it, vi } from "vitest";
import type {
  AgentItem,
  AgentSubagent,
  AgentThread,
  AgentThreadDetail,
} from "./types";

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
  openThread: vi.fn(),
  deleteThread: vi.fn(),
}));

const transport = vi.hoisted(() => ({
  handlers: null as null | {
    onThread: (thread: unknown) => void;
    onThreadDeleted: (deleted: { threadId: string; projectId: string }) => void;
    onRun: (run: unknown) => void;
    onItem: (item: unknown) => void;
    onApprovalRequested: (approval: unknown) => void;
    onApprovalResolved: (approval: unknown) => void;
    onQuestionRequested: (question: unknown) => void;
    onQuestionResolved: (question: unknown) => void;
    onSubagent: (subagent: unknown) => void;
    onProviderStatus: (status: unknown) => void;
    onNotice: () => void;
    onModelsUpdated: (payload: { providerInstanceId: string; models: unknown[] }) => void;
  },
}));

vi.mock("./api", () => ({
  agentsApi: api,
  subscribeAgents: vi.fn(
    async (handlers: NonNullable<typeof transport.handlers>) => {
      transport.handlers = handlers;
      return () => undefined;
    },
  ),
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

const thread: AgentThread = {
  id: "thread-1",
  projectId: "project-1",
  providerInstanceId: provider.id,
  title: "Chat",
  permissionMode: "smart",
  handoffPending: false,
  uiStatus: "idle",
  createdAt: "1",
  updatedAt: "1",
};

function detail(): AgentThreadDetail {
  return {
    thread,
    runs: [],
    items: [],
    approvals: [],
    questions: [],
    subagents: [],
  };
}

function summary() {
  return {
    id: thread.id,
    projectId: thread.projectId,
    providerInstanceId: thread.providerInstanceId,
    title: thread.title,
    uiStatus: thread.uiStatus,
    updatedAt: thread.updatedAt,
    hasMessages: false,
    subagents: [],
  };
}

async function openedStore() {
  vi.resetModules();
  api.openThread.mockResolvedValue(detail());
  const { store } = await import("./store");
  await store.ensureLoaded();
  transport.handlers?.onThread(summary());
  await store.openThread(thread.id);
  return store;
}

async function startedStore() {
  vi.resetModules();
  const { store } = await import("./store");
  await store.refreshProjects();
  await store.startProvider(provider.id);
  return store.getSnapshot();
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

function item(patch: Partial<AgentItem> = {}): AgentItem {
  return {
    id: "item-1",
    runId: "run-1",
    kind: "user",
    createdAt: "1",
    ...patch,
  };
}

describe("agents catalog loading", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    transport.handlers = null;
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
    api.openThread.mockResolvedValue(detail());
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
    let finishSkills!: (value: unknown[]) => void;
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

  it("loads the catalog when models are cached but the provider catalog is missing", async () => {
    api.providerStatus.mockResolvedValue({ running: false, instanceId: provider.id });
    api.commands.mockResolvedValue([{ name: "model" }]);
    vi.resetModules();
    const { store } = await import("./store");
    await store.ensureLoaded();
    await store.loadProviderModels(provider.id);
    api.providerStatus.mockResolvedValue(status);
    await store.refreshStatus();
    await store.ensureModels(provider.id);
    expect(api.commands).toHaveBeenCalledWith(provider.id);
    expect(store.getSnapshot().catalogs[provider.id].commands).toEqual([
      { name: "model" },
    ]);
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

describe("agents store reducers", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    transport.handlers = null;
    api.listProjects.mockResolvedValue([]);
    api.listProviders.mockResolvedValue([provider]);
    api.providerStart.mockResolvedValue(status);
    api.providerStatus.mockResolvedValue({ running: false, instanceId: provider.id });
    api.models.mockResolvedValue([]);
    api.agents.mockResolvedValue([]);
    api.commands.mockResolvedValue([]);
    api.skills.mockResolvedValue([]);
    api.modelCache.mockResolvedValue({});
    api.detectProviders.mockResolvedValue([]);
    api.reconcile.mockResolvedValue(undefined);
    api.listThreads.mockResolvedValue([]);
    api.openThread.mockResolvedValue(detail());
  });

  it("keeps split pane chats live and swaps focus without reloading", async () => {
    const store = await openedStore();
    const other = { ...thread, id: "thread-2", title: "Other" };
    transport.handlers?.onThread({ ...summary(), id: other.id, title: other.title });
    api.openThread.mockResolvedValueOnce({ ...detail(), thread: other });
    await store.syncPanes([thread.id, other.id]);
    expect(store.getSnapshot().paneDetails[other.id]?.thread.id).toBe(other.id);

    transport.handlers?.onItem(item({ threadId: other.id, text: "pane" }));
    expect(store.getSnapshot().paneDetails[other.id]?.items).toHaveLength(1);
    expect(store.getSnapshot().detail?.items).toHaveLength(0);

    api.openThread.mockReturnValueOnce(new Promise(() => {}));
    void store.focusPane(other.id);
    const snapshot = store.getSnapshot();
    expect(snapshot.activeThreadId).toBe(other.id);
    expect(snapshot.detail?.items).toHaveLength(1);
    expect(snapshot.paneDetails[thread.id]?.thread.id).toBe(thread.id);
    expect(snapshot.paneDetails[other.id]).toBeUndefined();
  });

  it("updates an item in place and marks the thread in one notification", async () => {
    const store = await openedStore();
    const notifications: number[] = [];
    store.subscribe(() => notifications.push(1));

    transport.handlers?.onItem(item({ text: "hello" }));
    transport.handlers?.onItem(item({ text: "hello edited" }));

    const snapshot = store.getSnapshot();
    expect(snapshot.detail?.items).toHaveLength(1);
    expect(snapshot.detail?.items[0]?.text).toBe("hello edited");
    expect(snapshot.threads[0]?.hasMessages).toBe(true);
    expect(notifications).toHaveLength(2);
  });

  it("keeps one summary per subagent without the detail-only startedAt", async () => {
    const store = await openedStore();
    const subagent: AgentSubagent = {
      id: "sub-1",
      threadId: thread.id,
      title: "Explore",
      status: "running",
      startedAt: "1",
      updatedAt: "1",
    };

    transport.handlers?.onSubagent(subagent);
    transport.handlers?.onSubagent({ ...subagent, title: "Explore code", status: "completed" });

    const snapshot = store.getSnapshot();
    expect(snapshot.threads[0]?.subagents).toHaveLength(1);
    expect(snapshot.threads[0]?.subagents[0]).toMatchObject({
      id: "sub-1",
      title: "Explore code",
      status: "completed",
    });
    expect(snapshot.detail?.subagents).toHaveLength(1);
    expect("startedAt" in (snapshot.detail?.subagents[0] ?? {})).toBe(false);
  });

  it("routes a live item to its own chat, not the open one", async () => {
    const store = await openedStore();
    transport.handlers?.onThread({ ...summary(), id: "thread-2" });

    transport.handlers?.onItem({ ...item({ text: "from phone" }), threadId: "thread-2" });

    const snapshot = store.getSnapshot();
    expect(snapshot.detail?.items).toHaveLength(0);
    expect(snapshot.threads.find((entry) => entry.id === "thread-2")?.hasMessages).toBe(true);
    expect(snapshot.threads.find((entry) => entry.id === thread.id)?.hasMessages).toBe(false);
  });

  it("ignores approvals and questions for another chat", async () => {
    const store = await openedStore();
    const approval = {
      id: "approval-1",
      threadId: "thread-2",
      runId: "run-1",
      providerRequestId: "request-1",
      title: "Approve",
      detail: "",
      createdAt: "1",
    };

    transport.handlers?.onApprovalRequested(approval);

    expect(store.getSnapshot().detail?.approvals).toHaveLength(0);
  });

  it("leaves a chat deleted on another device and says why", async () => {
    const store = await openedStore();
    const other = { ...detail(), thread: { ...thread, id: "thread-2" } };
    transport.handlers?.onThread({ ...summary(), id: "thread-2" });
    api.openThread.mockResolvedValue(other);

    transport.handlers?.onThreadDeleted({ threadId: thread.id, projectId: thread.projectId });
    await vi.waitFor(() => expect(store.getSnapshot().detail?.thread.id).toBe("thread-2"));

    const snapshot = store.getSnapshot();
    expect(snapshot.activeThreadId).toBe("thread-2");
    expect(snapshot.threads.some((entry) => entry.id === thread.id)).toBe(false);
    expect(snapshot.error).toBe("This chat was deleted on another device.");
  });

  it("deletes a chat locally without the other-device notice", async () => {
    const store = await openedStore();
    api.deleteThread.mockImplementation(async () => {
      transport.handlers?.onThreadDeleted({ threadId: thread.id, projectId: thread.projectId });
    });

    await store.deleteThread(thread.id);

    const snapshot = store.getSnapshot();
    expect(snapshot.detail).toBeNull();
    expect(snapshot.error).toBe("");
  });

  it("drops a late open response for a chat that is no longer active", async () => {
    const store = await openedStore();
    const late = deferred<AgentThreadDetail>();
    api.openThread.mockImplementationOnce(() => late.promise);
    const slow = store.openThread("thread-2");
    await store.openThread(thread.id);

    late.resolve({ ...detail(), thread: { ...thread, id: "thread-2" } });
    await slow;

    expect(store.getSnapshot().activeThreadId).toBe(thread.id);
    expect(store.getSnapshot().detail?.thread.id).toBe(thread.id);
  });

  it("keeps the thread message flag when a later thread update omits it", async () => {
    const store = await openedStore();
    transport.handlers?.onItem(item());

    transport.handlers?.onThread({ ...summary(), hasMessages: false });

    expect(store.getSnapshot().threads[0]?.hasMessages).toBe(true);
  });
});

describe("chat seeds", () => {
  beforeEach(() => {
    vi.resetModules();
  });

  it("hands a queued chat seed out once", async () => {
    const { store } = await import("./store");
    store.queueChatSeed({ projectId: "p1", prompt: "Fix it", autoSend: true });

    expect(store.takeChatSeed()?.prompt).toBe("Fix it");
    expect(store.takeChatSeed()).toBeNull();
  });

  it("gives a composer seed only to its thread and numbers each seed", async () => {
    const { store } = await import("./store");
    store.setComposerSeed({ threadId: "t1", text: "A", autoSend: false });

    expect(store.takeComposerSeed("t2")).toBeNull();
    const first = store.takeComposerSeed("t1");
    expect(first?.text).toBe("A");
    expect(store.takeComposerSeed("t1")).toBeNull();

    store.setComposerSeed({ threadId: "t1", text: "B", autoSend: false });
    expect(store.takeComposerSeed("t1")?.id).not.toBe(first?.id);
  });
});
