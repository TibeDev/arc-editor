import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AgentProject, AgentThreadSummary } from "../../lib/agents/types";

type StoreSnapshot = {
  activeProjectId: string | null;
  activeThreadId: string | null;
  availability: Record<string, unknown>;
  catalogs: Record<string, unknown>;
  chatSeed: unknown;
  composerSeed: unknown;
  computers: unknown[];
  detail: unknown;
  error: string;
  installProviderId: string | null;
  modelsByProvider: Record<string, unknown>;
  paneDetails: Record<string, unknown>;
  projects: AgentProject[];
  providers: unknown[];
  status: unknown;
  statusBySource: Record<string, unknown>;
  subagentDetail: unknown;
  threads: AgentThreadSummary[];
};

const sessionMocks = vi.hoisted(() => ({
  establishSession: vi.fn(),
  connectionListener: null as ((status: "open" | "closed") => void) | null,
  listenThread: null as (() => void) | null,
}));

const agentsStore = vi.hoisted(() => {
  const project: AgentProject = {
    id: "project-1",
    path: "/tmp/project",
    name: "Project One",
    trusted: true,
    createdAt: "now",
    updatedAt: "now",
  };
  const thread: AgentThreadSummary = {
    id: "thread-1",
    projectId: project.id,
    providerInstanceId: "p1",
    title: "Initial chat",
    uiStatus: "idle",
    updatedAt: "now",
    sortOrder: 0,
    hasMessages: true,
    subagents: [],
    pendingApprovals: [],
    pendingQuestions: [],
  };
  let snapshot: StoreSnapshot = {
    activeProjectId: project.id,
    activeThreadId: thread.id,
    availability: {},
    catalogs: {},
    chatSeed: null,
    composerSeed: null,
    computers: [],
    detail: null,
    error: "",
    installProviderId: null,
    modelsByProvider: {},
    paneDetails: {},
    projects: [project],
    providers: [],
    status: null,
    statusBySource: {},
    subagentDetail: null,
    threads: [thread],
  };
  const listeners = new Set<() => void>();
  return {
    getSnapshot: () => snapshot,
    setSnapshot: (patch: Partial<StoreSnapshot>) => {
      snapshot = { ...snapshot, ...patch };
      for (const listener of listeners) listener();
    },
    store: {
      subscribe: (listener: () => void) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      getSnapshot: () => snapshot,
      refreshProjects: vi.fn(async () => undefined),
      refreshThreads: vi.fn(async () => undefined),
      openThread: vi.fn(async () => undefined),
      renameThread: vi.fn(async () => undefined),
      ensureLoaded: vi.fn(async () => undefined),
      ensureModels: vi.fn(async () => undefined),
      loadProviderModels: vi.fn(async () => undefined),
      syncPanes: vi.fn(async () => undefined),
      openThreadForProject: vi.fn(async () => undefined),
      queueChatSeed: vi.fn(),
      takeChatSeed: vi.fn(() => null),
      takeComposerSeed: vi.fn(() => null),
      focusPane: vi.fn(async () => undefined),
      closeSubagent: vi.fn(),
      setThreadProvider: vi.fn(async () => undefined),
      setThreadModel: vi.fn(async () => undefined),
      setThreadPermissionMode: vi.fn(async () => undefined),
      send: vi.fn(async () => undefined),
      interrupt: vi.fn(async () => undefined),
      respondApproval: vi.fn(async () => undefined),
      respondQuestion: vi.fn(async () => undefined),
      rejectQuestion: vi.fn(async () => undefined),
      addProject: vi.fn(async () => project),
      selectProject: vi.fn(async () => undefined),
      removeProject: vi.fn(async () => undefined),
      deleteThread: vi.fn(async () => undefined),
      archiveThread: vi.fn(async () => undefined),
      openSubagent: vi.fn(async () => undefined),
      setError: vi.fn(),
      clearError: vi.fn(),
    },
  };
});

const pushMocks = vi.hoisted(() => ({
  pushAvailability: vi.fn(),
  enablePush: vi.fn(),
  disablePush: vi.fn(),
}));

vi.mock("../../lib/agents/store", () => ({
  store: agentsStore.store,
  sourceOfId: () => undefined,
}));
vi.mock("../../lib/agents/api", () => ({
  agentsApi: new Proxy({}, { get: () => vi.fn(async () => null) }),
}));
vi.mock("../../components/agents/AgentsWorkspace/AgentsWorkspace", () => ({
  default: () => <div>Agents view</div>,
}));
vi.mock("../../components/IssuesPanel/IssuesPanel", () => ({
  default: () => <div>Issues view</div>,
}));
vi.mock("./files/FileBrowser", () => ({
  default: () => <div>Files view</div>,
}));
vi.mock("../session", () => ({ establishSession: sessionMocks.establishSession }));
vi.mock("../transport", () => ({
  createWebSocketTransport: vi.fn((listener: (status: "open" | "closed") => void) => {
    sessionMocks.connectionListener = listener;
    return {};
  }),
}));
vi.mock("../../lib/transport", () => ({
  setTransport: vi.fn(),
  listen: vi.fn(async (event: string, callback: () => void) => {
    if (event === "remote://reconnected") sessionMocks.listenThread = callback;
    return () => undefined;
  }),
  invoke: vi.fn(async () => null),
}));
vi.mock("../notifications", () => ({
  pushAvailability: pushMocks.pushAvailability,
  enablePush: pushMocks.enablePush,
  disablePush: pushMocks.disablePush,
}));

import RemoteApp from "./RemoteApp";

const session = {
  workspace: "/tmp/project",
  csrfToken: "token",
  version: "0.1.6",
  environmentId: "env-1",
  routes: [],
  providers: [],
  platform: "linux",
  providerStatus: null,
  speechToText: undefined,
};

function speakableSession() {
  return {
    ...session,
    speechToText: {
      enabled: true,
      modelId: "zipformer-en-live",
      modelName: "Zipformer",
      activation: "toggle",
      live: true,
      installed: true,
    },
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  sessionMocks.establishSession.mockResolvedValue(session);
  sessionMocks.connectionListener = null;
  sessionMocks.listenThread = null;
  window.history.replaceState({}, "", "/");
  pushMocks.pushAvailability.mockResolvedValue("available");
  pushMocks.enablePush.mockResolvedValue(undefined);
  pushMocks.disablePush.mockResolvedValue(undefined);
});

describe("RemoteApp", () => {
  it("bootstraps a session and switches between files, agents, issues, and settings", async () => {
    const user = userEvent.setup();
    render(<RemoteApp />);
    expect(screen.getByText("Connecting…")).toBeTruthy();
    expect(await screen.findByText("Agents view")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Files" }));
    expect(screen.getByText("Files view")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Issues" }));
    expect(screen.getByText("Issues view")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Settings" }));
    expect(screen.getByRole("heading", { name: "Connection" })).toBeTruthy();
  });

  it("shows the reconnect banner and refreshes on reconnect", async () => {
    render(<RemoteApp />);
    await screen.findByText("Agents view");
    act(() => sessionMocks.connectionListener?.("closed"));
    expect(screen.getByText("Reconnecting to Arc…")).toBeTruthy();
    act(() => sessionMocks.connectionListener?.("open"));
    expect(screen.queryByText("Reconnecting to Arc…")).toBeNull();
    expect(agentsStore.store.refreshProjects).toHaveBeenCalled();
    expect(agentsStore.store.refreshThreads).toHaveBeenCalled();
    act(() => sessionMocks.listenThread?.());
    expect(agentsStore.store.refreshProjects).toHaveBeenCalledTimes(2);
  });

  it("reports push errors and retries enabling notifications", async () => {
    const user = userEvent.setup();
    pushMocks.enablePush.mockRejectedValueOnce(new Error("push denied"));
    pushMocks.pushAvailability
      .mockResolvedValueOnce("available")
      .mockResolvedValueOnce("available")
      .mockResolvedValueOnce("subscribed");
    render(<RemoteApp />);
    await screen.findByText("Agents view");
    await user.click(screen.getByRole("button", { name: "Settings" }));
    const enable = await screen.findByRole("button", { name: "Enable notifications" });
    await waitFor(() => expect((enable as HTMLButtonElement).disabled).toBe(false));
    await user.click(enable);
    expect(await screen.findByRole("alert")).toHaveProperty("textContent", "push denied");
    await user.click(screen.getByRole("button", { name: "Enable notifications" }));
    expect(await screen.findByRole("button", { name: "Disable notifications" })).toBeTruthy();
  });

  it("changes dictation mode in remote settings", async () => {
    const user = userEvent.setup();
    sessionMocks.establishSession.mockResolvedValue(speakableSession());
    render(<RemoteApp />);
    await screen.findByText("Agents view");
    await user.click(screen.getByRole("button", { name: "Settings" }));
    const select = screen.getByRole("button", { name: "When dictated text appears" });
    await user.click(select);
    await user.click((await screen.findByText("While you speak")).closest("button")!);
    expect(localStorage.getItem("arc.remote.speechMode")).toBe("live");
  });

  it("opens a thread named in the URL and removes the query string", async () => {
    window.history.replaceState({}, "", "/?thread=thread-1&keep=1");
    render(<RemoteApp />);
    await screen.findByText("Agents view");
    await waitFor(() =>
      expect(agentsStore.store.openThread).toHaveBeenCalledWith("thread-1"),
    );
    expect(window.location.search).toBe("?keep=1");
  });

  it("renames the active chat and cancels with Escape", async () => {
    const user = userEvent.setup();
    render(<RemoteApp />);
    await screen.findByText("Agents view");
    await user.click(screen.getByRole("button", { name: "Rename chat" }));
    const input = screen.getByRole("textbox", { name: "Chat name" });
    await user.clear(input);
    await user.type(input, "Renamed chat{Enter}");
    expect(agentsStore.store.renameThread).toHaveBeenCalledWith("thread-1", "Renamed chat");
    await user.click(screen.getByRole("button", { name: "Rename chat" }));
    const cancelInput = screen.getByRole("textbox", { name: "Chat name" });
    await user.clear(cancelInput);
    await user.type(cancelInput, "Discarded{Escape}");
    expect(agentsStore.store.renameThread).toHaveBeenCalledTimes(1);
  });
});
