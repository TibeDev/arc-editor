import { beforeEach, describe, expect, it, vi } from "vitest";
import type {
  AgentApproval,
  AgentItem,
  AgentQuestion,
  AgentSubagent,
  AgentThread,
  AgentThreadDetail,
} from "./types";

const api = vi.hoisted(() => ({
  computers: vi.fn(),
  send: vi.fn(),
  providerStop: vi.fn(),
  providerRestart: vi.fn(),
  setProjectTrust: vi.fn(),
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
  listFolders: vi.fn(),
  createThread: vi.fn(),
  setThreadModel: vi.fn(),
  setThreadPermissionMode: vi.fn(),
  setThreadProvider: vi.fn(),
  createFolder: vi.fn(),
  renameFolder: vi.fn(),
  deleteFolder: vi.fn(),
  applySidebarOrder: vi.fn(),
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
    onComputers: (payload: { computers?: Array<{ id: string; name: string; direct: boolean; hidden: boolean; local: boolean }> }) => void;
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
  sortOrder: 0,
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
    pendingApprovals: [],
    pendingQuestions: [],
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
    localStorage.clear();
    vi.clearAllMocks();
    transport.handlers = null;
    api.computers.mockResolvedValue([{ id: "local-env", name: "This computer", direct: false, hidden: false, local: true }]);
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
    api.listFolders.mockResolvedValue([]);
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
    localStorage.clear();
    vi.clearAllMocks();
    transport.handlers = null;
    api.computers.mockResolvedValue([{ id: "local-env", name: "This computer", direct: false, hidden: false, local: true }]);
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
    api.listFolders.mockResolvedValue([]);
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

  it("updates thread summaries for pending prompts without loaded detail", async () => {
    const store = await openedStore();
    transport.handlers?.onThread({ ...summary(), id: "thread-2", title: "Other chat" });
    const approval: AgentApproval = {
      id: "approval-2",
      threadId: "thread-2",
      runId: "run-1",
      providerRequestId: "request-2",
      title: "Run command",
      detail: "npm test",
      createdAt: "1",
    };
    const question: AgentQuestion = {
      id: "question-2",
      threadId: "thread-2",
      runId: "run-1",
      providerRequestId: "request-3",
      questions: [],
      status: "pending",
      createdAt: "2",
    };

    transport.handlers?.onApprovalRequested(approval);
    transport.handlers?.onQuestionRequested(question);

    let snapshot = store.getSnapshot();
    expect(snapshot.detail?.approvals).toHaveLength(0);
    expect(snapshot.detail?.questions).toHaveLength(0);
    expect(
      snapshot.threads.find((entry) => entry.id === "thread-2")
        ?.pendingApprovals,
    ).toEqual([approval]);
    expect(
      snapshot.threads.find((entry) => entry.id === "thread-2")
        ?.pendingQuestions,
    ).toEqual([question]);

    transport.handlers?.onThread({
      ...summary(),
      id: "thread-2",
      title: "Renamed chat",
    });
    snapshot = store.getSnapshot();
    expect(
      snapshot.threads.find((entry) => entry.id === "thread-2")?.title,
    ).toBe("Renamed chat");
    expect(
      snapshot.threads.find((entry) => entry.id === "thread-2")
        ?.pendingApprovals,
    ).toEqual([approval]);
    expect(
      snapshot.threads.find((entry) => entry.id === "thread-2")
        ?.pendingQuestions,
    ).toEqual([question]);

    transport.handlers?.onApprovalResolved({ ...approval, decision: "once" });
    transport.handlers?.onQuestionResolved({ ...question, status: "answered" });
    snapshot = store.getSnapshot();
    expect(
      snapshot.threads.find((entry) => entry.id === "thread-2")
        ?.pendingApprovals,
    ).toEqual([]);
    expect(
      snapshot.threads.find((entry) => entry.id === "thread-2")
        ?.pendingQuestions,
    ).toEqual([]);
  });

  it("updates both the loaded detail and summary for the open chat prompts", async () => {
    const store = await openedStore();
    const approval: AgentApproval = {
      id: "approval-1",
      threadId: thread.id,
      runId: "run-1",
      providerRequestId: "request-1",
      title: "Run command",
      detail: "npm test",
      createdAt: "1",
    };
    transport.handlers?.onApprovalRequested(approval);
    expect(store.getSnapshot().detail?.approvals).toEqual([approval]);
    expect(store.getSnapshot().threads[0]?.pendingApprovals).toEqual([approval]);

    transport.handlers?.onApprovalResolved({ ...approval, decision: "reject" });
    expect(store.getSnapshot().detail?.approvals).toEqual([
      { ...approval, decision: "reject" },
    ]);
    expect(store.getSnapshot().threads[0]?.pendingApprovals).toEqual([]);
  });

  it("syncs summary pending prompts from loaded thread detail", async () => {
    const store = await openedStore();
    const pendingApproval: AgentApproval = {
      id: "approval-1",
      threadId: "thread-2",
      runId: "run-1",
      providerRequestId: "request-1",
      title: "Run command",
      detail: "npm test",
      createdAt: "1",
    };
    const resolvedApproval: AgentApproval = {
      ...pendingApproval,
      id: "approval-2",
      providerRequestId: "request-2",
      decision: "once",
      resolvedAt: "2",
    };
    const pendingQuestion: AgentQuestion = {
      id: "question-1",
      threadId: "thread-2",
      runId: "run-1",
      providerRequestId: "request-3",
      questions: [],
      status: "pending",
      createdAt: "2",
    };
    const answeredQuestion: AgentQuestion = {
      ...pendingQuestion,
      id: "question-2",
      providerRequestId: "request-4",
      status: "answered",
    };
    transport.handlers?.onThread({ ...summary(), id: "thread-2" });
    api.openThread.mockResolvedValueOnce({
      ...detail(),
      thread: { ...thread, id: "thread-2" },
      approvals: [pendingApproval, resolvedApproval],
      questions: [pendingQuestion, answeredQuestion],
    });

    await store.openThread("thread-2");

    const summary2 = store
      .getSnapshot()
      .threads.find((entry) => entry.id === "thread-2");
    expect(summary2?.pendingApprovals).toEqual([pendingApproval]);
    expect(summary2?.pendingQuestions).toEqual([pendingQuestion]);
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

describe("folders and project selection", () => {
  const project = {
    id: "project-1",
    path: "/tmp/one",
    name: "One",
    trusted: true,
    createdAt: "1",
    updatedAt: "1",
  };
  const folder = {
    id: "folder-1",
    projectId: project.id,
    name: "New folder",
    sortOrder: -1024,
    createdAt: "1",
    updatedAt: "1",
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.resetModules();
    transport.handlers = null;
    localStorage.clear();
    api.computers.mockResolvedValue([
      { id: "local-env", name: "This computer", direct: false, hidden: false, local: true },
    ]);
    api.listProjects.mockResolvedValue([project]);
    api.listProviders.mockResolvedValue([provider]);
    api.providerStatus.mockResolvedValue(status);
    api.providerStart.mockResolvedValue(status);
    api.models.mockResolvedValue([]);
    api.agents.mockResolvedValue([]);
    api.commands.mockResolvedValue([]);
    api.skills.mockResolvedValue([]);
    api.modelCache.mockResolvedValue({});
    api.detectProviders.mockResolvedValue([]);
    api.listThreads.mockResolvedValue([{ ...summary(), lastVisitedAt: "2" }]);
    api.listFolders.mockResolvedValue([]);
    api.openThread.mockResolvedValue(detail());
    api.createThread.mockResolvedValue({ ...thread, id: "thread-new" });
    api.applySidebarOrder.mockResolvedValue(undefined);
  });

  it("selects a project without opening its latest chat", async () => {
    const { store } = await import("./store");
    await store.ensureLoaded();
    await store.openThread(thread.id);
    api.listThreads.mockClear();
    api.openThread.mockClear();
    await store.selectProject("project-2");
    expect(api.listThreads).not.toHaveBeenCalled();
    expect(api.openThread).not.toHaveBeenCalled();
    expect(store.getSnapshot().activeProjectId).toBe("project-2");
    expect(store.getSnapshot().activeThreadId).toBeNull();
    expect(store.getSnapshot().detail).toBeNull();
  });

  it("creates a chat in the last touched folder and falls back to the root", async () => {
    localStorage.setItem(
      "arc.agentLastFolder",
      JSON.stringify({ [project.id]: folder.id }),
    );
    api.listFolders.mockResolvedValue([folder]);
    const { store } = await import("./store");
    await store.ensureLoaded();
    await store.createThreadFor(project.id, provider.id);
    expect(api.createThread).toHaveBeenLastCalledWith(
      project.id,
      provider.id,
      undefined,
      folder.id,
    );
    api.listFolders.mockResolvedValue([]);
    await store.refreshFolders();
    await store.createThreadFor(project.id, provider.id);
    expect(api.createThread).toHaveBeenLastCalledWith(
      project.id,
      provider.id,
      undefined,
      undefined,
    );
  });

  it("creates, renames, reorders, and deletes folders", async () => {
    api.createFolder.mockResolvedValue(folder);
    api.renameFolder.mockResolvedValue({ ...folder, name: "Renamed" });
    api.deleteFolder.mockResolvedValue(undefined);
    const { store } = await import("./store");
    await store.ensureLoaded();
    expect((await store.createFolder(project.id))?.id).toBe(folder.id);
    expect(store.getSnapshot().folders.map((entry) => entry.name)).toEqual([
      "New folder",
    ]);
    await store.renameFolder(folder.id, "Renamed");
    expect(store.getSnapshot().folders[0].name).toBe("Renamed");
    transport.handlers?.onThread({ ...thread, folderId: folder.id });
    const entries = [
      { kind: "folder" as const, id: folder.id },
      { kind: "thread" as const, id: thread.id },
    ];
    await store.applySidebarOrder(project.id, entries);
    expect(api.applySidebarOrder).toHaveBeenCalledWith(project.id, entries);
    expect(
      store.getSnapshot().threads.find((entry) => entry.id === thread.id)
        ?.sortOrder,
    ).toBe(1024);
    expect(
      store.getSnapshot().threads.find((entry) => entry.id === thread.id)
        ?.folderId,
    ).toBeUndefined();
    await store.deleteFolder(folder.id);
    expect(store.getSnapshot().folders).toEqual([]);
    expect(
      store.getSnapshot().threads.find((entry) => entry.id === thread.id)
        ?.folderId,
    ).toBeUndefined();
  });
});

describe("chat seeds", () => {
  beforeEach(() => {
    localStorage.clear();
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

describe("multi-computer sources", () => {
  const localComputer = {
    id: "local-env",
    name: "Studio desktop",
    direct: false,
    hidden: false,
    local: true,
  };
  const peerComputer = {
    id: "env-peer",
    name: "Travel laptop",
    direct: true,
    hidden: false,
    local: false,
  };
  const peerProvider = {
    ...provider,
    id: "peer:env-peer:opencode-default",
    label: "Laptop OpenCode",
    sourceId: "env-peer",
  };
  const localProject = {
    id: "project-local",
    path: "/work/local",
    name: "local",
    trusted: true,
    createdAt: "1",
    updatedAt: "1",
  };
  const peerProject = {
    id: "peer:env-peer:project-peer",
    path: "/work/peer",
    name: "peer-app",
    trusted: true,
    sourceId: "env-peer",
    createdAt: "1",
    updatedAt: "1",
  };
  const localSummary = {
    ...summary(),
    id: "thread-local",
    projectId: localProject.id,
    title: "Local chat",
  };
  const peerSummary = {
    ...summary(),
    id: "peer:env-peer:thread-peer",
    projectId: peerProject.id,
    providerInstanceId: peerProvider.id,
    title: "Peer chat",
    sourceId: "env-peer",
  };
  const peerStatus = {
    running: true,
    instanceId: peerProvider.id,
    driver: "opencode",
    activeRuns: 0,
    sourceId: "env-peer",
  };

  function setupMocks() {
    vi.clearAllMocks();
    transport.handlers = null;
    api.computers.mockResolvedValue([localComputer, peerComputer]);
    api.listProjects.mockResolvedValue([localProject, peerProject]);
    api.listThreads.mockResolvedValue([localSummary, peerSummary]);
    api.listProviders.mockImplementation(async (source?: string) =>
      source === "env-peer" ? [peerProvider] : [provider],
    );
    api.providerStatus.mockImplementation(async (source?: string) =>
      source === "env-peer" ? peerStatus : status,
    );
    api.modelCache.mockImplementation(async (source?: string) =>
      source === "env-peer" ? { [peerProvider.id]: [model] } : {},
    );
    api.models.mockResolvedValue([model]);
    api.agents.mockResolvedValue([]);
    api.commands.mockResolvedValue([{ name: "peer-command", description: "Owner command" }]);
    api.skills.mockResolvedValue([]);
    api.providerStart.mockResolvedValue(peerStatus);
    api.providerStop.mockResolvedValue({ ...peerStatus, running: false });
    api.providerRestart.mockResolvedValue(peerStatus);
    api.detectProviders.mockResolvedValue([]);
    api.reconcile.mockResolvedValue(undefined);
    api.send.mockResolvedValue("peer:env-peer:run-1");
    api.openThread.mockImplementation(async (threadId: string) => {
      if (threadId === peerSummary.id) {
        return {
          sourceId: "env-peer",
          thread: {
            ...thread,
            id: peerSummary.id,
            projectId: peerProject.id,
            providerInstanceId: peerProvider.id,
            sourceId: "env-peer",
            title: "Peer chat",
          },
          runs: [],
          items: [],
          approvals: [],
          questions: [],
          subagents: [],
        };
      }
      if (threadId === "peer:env-peer:thread-pane") {
        return {
          sourceId: "env-peer",
          thread: {
            ...thread,
            id: threadId,
            projectId: peerProject.id,
            providerInstanceId: peerProvider.id,
            sourceId: "env-peer",
            title: "Peer pane",
          },
          runs: [],
          items: [],
          approvals: [],
          questions: [],
          subagents: [],
        };
      }
      return {
        ...detail(),
        thread: { ...thread, id: threadId, title: "Local chat" },
      };
    });
  }

  beforeEach(() => {
    localStorage.clear();
    vi.resetModules();
    setupMocks();
  });

  it("loads a peer computer with its own providers, status, and model cache", async () => {
    const { store } = await import("./store");
    await store.ensureLoaded();
    const snapshot = store.getSnapshot();
    expect(snapshot.computers.map((computer) => computer.id)).toEqual([
      "local-env",
      "env-peer",
    ]);
    expect(snapshot.providers.some((entry) => entry.id === peerProvider.id && entry.sourceId === "env-peer")).toBe(true);
    expect(snapshot.statusBySource["env-peer"]?.instanceId).toBe(peerProvider.id);
    expect(snapshot.modelsByProvider[peerProvider.id]).toEqual([model]);
    expect(snapshot.projects.some((project) => project.id === peerProject.id && project.sourceId === "env-peer")).toBe(true);
  });

  it("routes peer catalog loading and sends through the qualified owner", async () => {
    const { store } = await import("./store");
    await store.ensureLoaded();
    await store.ensureModels(peerProvider.id, "env-peer");
    expect(api.models).toHaveBeenCalledWith(peerProvider.id, "env-peer");
    expect(api.commands).toHaveBeenCalledWith(peerProvider.id, "env-peer");
    expect(store.getSnapshot().catalogs[peerProvider.id]?.commands).toEqual([
      { name: "peer-command", description: "Owner command" },
    ]);
    await store.openThread(peerSummary.id);
    await store.send(peerSummary.id, "hello peer");
    expect(api.send).toHaveBeenCalledWith(
      peerSummary.id,
      "hello peer",
      undefined,
      undefined,
    );
  });

  it("forwards attachments on send and provider restart retry", async () => {
    const { store } = await import("./store");
    await store.ensureLoaded();
    await store.openThread("thread-local");
    const attachments = [
      { name: "shot.png", mime: "image/png", dataUrl: "data:image/png;base64,AAA" },
    ];
    api.send.mockRejectedValueOnce(new Error("provider not running"));
    api.providerRestart.mockResolvedValue(status);
    await store.send("thread-local", "see image", undefined, attachments);
    expect(api.send).toHaveBeenNthCalledWith(
      1,
      "thread-local",
      "see image",
      undefined,
      attachments,
    );
    expect(api.send).toHaveBeenNthCalledWith(
      2,
      "thread-local",
      "see image",
      undefined,
      attachments,
    );
  });

  it("starts a stopped provider on its owner computer", async () => {
    api.providerStatus.mockImplementation(async (source?: string) =>
      source === "env-peer"
        ? { ...peerStatus, running: false }
        : status,
    );
    const { store } = await import("./store");
    await store.ensureLoaded();
    await store.ensureModels(peerProvider.id, "env-peer");
    expect(api.providerStart).toHaveBeenCalledWith(peerProvider.id, "env-peer");
    expect(store.getSnapshot().statusBySource["env-peer"]?.running).toBe(true);
  });

  it("removes projects, chats, catalogs, details, and panes when a source goes offline or hidden", async () => {
    const { store } = await import("./store");
    await store.ensureLoaded();
    await store.openThread(peerSummary.id);
    transport.handlers?.onThread({
      ...peerSummary,
      id: "peer:env-peer:thread-pane",
      title: "Peer pane",
    });
    await store.syncPanes([peerSummary.id, "peer:env-peer:thread-pane"]);
    expect(store.getSnapshot().detail?.thread.id).toBe(peerSummary.id);
    expect(store.getSnapshot().paneDetails["peer:env-peer:thread-pane"]?.thread.id).toBe(
      "peer:env-peer:thread-pane",
    );
    api.computers.mockResolvedValue([localComputer]);
    api.listProjects.mockResolvedValue([localProject]);
    api.listThreads.mockResolvedValue([localSummary]);
    transport.handlers?.onComputers({ computers: [localComputer] });
    await vi.waitFor(() =>
      expect(store.getSnapshot().computers.map((computer) => computer.id)).toEqual([
        "local-env",
      ]),
    );
    await vi.waitFor(() => expect(store.getSnapshot().projects.every((project) => !project.id.startsWith("peer:"))).toBe(true));
    const snapshot = store.getSnapshot();
    expect(snapshot.threads.every((entry) => !entry.id.startsWith("peer:"))).toBe(true);
    expect(Object.keys(snapshot.paneDetails).filter((id) => id.startsWith("peer:"))).toEqual([]);
    expect(snapshot.providers.some((entry) => entry.sourceId === "env-peer")).toBe(false);
    expect(snapshot.catalogs[peerProvider.id]).toBeUndefined();
    expect(snapshot.modelsByProvider[peerProvider.id]).toBeUndefined();
    expect(snapshot.detail?.thread.id).toBe("thread-local");
    expect(snapshot.statusBySource["env-peer"]).toBeUndefined();
  });

  it("keeps local bare IDs and live peer event patches separate", async () => {
    const { store } = await import("./store");
    await store.ensureLoaded();
    await store.openThread("thread-local");
    transport.handlers?.onThread({
      ...thread,
      id: "peer:env-peer:thread-live",
      projectId: peerProject.id,
      providerInstanceId: peerProvider.id,
      sourceId: "env-peer",
      title: "Live peer chat",
    });
    transport.handlers?.onItem({
      ...item({ text: "from peer" }),
      id: "peer:env-peer:item-1",
      runId: "peer:env-peer:run-1",
      threadId: "peer:env-peer:thread-live",
      sourceId: "env-peer",
    });
    const snapshot = store.getSnapshot();
    expect(snapshot.detail?.thread.id).toBe("thread-local");
    expect(snapshot.threads.find((entry) => entry.id === "peer:env-peer:thread-live")?.sourceId).toBe(
      "env-peer",
    );
    expect(snapshot.threads.find((entry) => entry.id === "peer:env-peer:thread-live")?.hasMessages).toBe(true);
  });
});

describe("saved active chat and defaults", () => {
  const project = {
    id: "project-1",
    path: "/tmp/one",
    name: "One",
    trusted: true,
    createdAt: "1",
    updatedAt: "1",
  };
  const oldThread = { ...thread, id: "thread-old", title: "Old chat" };
  const newThread = {
    ...thread,
    id: "thread-new",
    title: "New chat",
    permissionMode: "supervised" as const,
  };
  const modelRef = { providerID: "anthropic", modelID: "sonnet", variant: "fast" };

  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
    vi.resetModules();
    transport.handlers = null;
    api.computers.mockResolvedValue([
      { id: "local-env", name: "This computer", direct: false, hidden: false, local: true },
    ]);
    api.listProjects.mockResolvedValue([project]);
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
    api.listFolders.mockResolvedValue([]);
    api.openThread.mockImplementation(async (threadId: string) => ({
      ...detail(),
      thread: threadId === newThread.id ? newThread : oldThread,
    }));
    api.createThread.mockResolvedValue(newThread);
    api.setThreadPermissionMode.mockImplementation(
      async (_threadId: string, mode: "supervised" | "smart" | "yolo") => ({
        ...newThread,
        permissionMode: mode,
      }),
    );
    api.setThreadProvider.mockImplementation(async (_threadId: string, providerId: string) => ({
      ...newThread,
      providerInstanceId: providerId,
    }));
    api.setThreadModel.mockImplementation(async (_threadId: string, ref: typeof modelRef | null) => ({
      ...newThread,
      model: ref ?? undefined,
    }));
  });

  it("restores the last chat on startup and persists the active chat", async () => {
    localStorage.setItem("arc.agentLastThread", oldThread.id);
    api.listThreads.mockResolvedValue([
      { ...summary(), id: oldThread.id, title: oldThread.title, hasMessages: true },
    ]);
    const { store } = await import("./store");
    await store.ensureLoaded();
    expect(api.openThread).toHaveBeenCalledWith(oldThread.id);
    expect(store.getSnapshot().activeThreadId).toBe(oldThread.id);
    expect(localStorage.getItem("arc.agentLastThread")).toBe(oldThread.id);
  });

  it("starts a fresh chat when the saved chat was deleted while away", async () => {
    localStorage.setItem("arc.agentLastThread", "thread-gone");
    api.listThreads.mockResolvedValue([
      { ...summary(), id: oldThread.id, title: oldThread.title, hasMessages: true },
    ]);
    const { store } = await import("./store");
    await store.ensureLoaded();
    expect(api.openThread).not.toHaveBeenCalledWith(oldThread.id);
    expect(api.createThread).toHaveBeenCalledWith(project.id, provider.id, undefined, undefined);
    expect(store.getSnapshot().activeThreadId).toBe(newThread.id);
    expect(store.getSnapshot().error).toBe("");
  });

  it("remembers the last set mode and model and applies them to new chats", async () => {
    localStorage.setItem("arc.agentLastPermissionMode", "yolo");
    localStorage.setItem(
      "arc.agentLastModel",
      JSON.stringify({ providerInstanceId: provider.id, model: modelRef }),
    );
    api.setThreadModel.mockImplementation(async (_threadId: string, ref: typeof modelRef | null) => ({
      ...newThread,
      permissionMode: "yolo",
      model: ref ?? undefined,
    }));
    const { store } = await import("./store");
    await store.ensureLoaded();
    expect(api.createThread).toHaveBeenCalledWith(project.id, provider.id, modelRef, undefined);
    expect(api.setThreadPermissionMode).toHaveBeenCalledWith(newThread.id, "yolo");
    expect(api.setThreadModel).toHaveBeenCalledWith(newThread.id, modelRef);
    expect(store.getSnapshot().detail?.thread.permissionMode).toBe("yolo");
    expect(store.getSnapshot().detail?.thread.model).toEqual(modelRef);
  });

  it("stores the mode and model the user sets", async () => {
    const { store } = await import("./store");
    await store.ensureLoaded();
    api.openThread.mockResolvedValueOnce(detail());
    await store.openThread(thread.id);
    api.setThreadPermissionMode.mockResolvedValueOnce({
      ...thread,
      permissionMode: "yolo",
    });
    await store.setThreadPermissionMode(thread.id, "yolo");
    expect(localStorage.getItem("arc.agentLastPermissionMode")).toBe("yolo");
    api.setThreadModel.mockResolvedValueOnce({ ...thread, model: modelRef });
    await store.setThreadModel(thread.id, modelRef);
    expect(JSON.parse(localStorage.getItem("arc.agentLastModel") ?? "null")).toEqual({
      providerInstanceId: provider.id,
      model: modelRef,
    });
  });
});
