import { describe, expect, it, vi } from "vitest";
import type { AgentsEventHandlers } from "../agents/api";
import type { AgentItem, AgentThread, AgentThreadDetail } from "../agents/types";
import { createPluginAgentsApi } from "./agents";
import type { PluginAgentsDeps } from "./agents";

function thread(id: string, owner?: string): AgentThread {
  return {
    id,
    projectId: "project-1",
    providerInstanceId: "claude-default",
    title: "Chat",
    permissionMode: "supervised",
    handoffPending: false,
    uiStatus: "idle",
    sortOrder: 0,
    createdAt: "now",
    updatedAt: "now",
    owner,
  };
}

function detail(value: AgentThread): AgentThreadDetail {
  return { thread: value, runs: [], items: [], approvals: [], questions: [], subagents: [] };
}

function item(threadId: string, id: string): AgentItem {
  return { id, runId: "run", kind: "assistant", text: id, createdAt: "now", threadId };
}

function setup() {
  let handlers: AgentsEventHandlers = {};
  const disposers: (() => void)[] = [];
  const api = {
    listProviders: vi.fn(),
    providerStatus: vi.fn(),
    providerStart: vi.fn(),
    models: vi.fn(),
    addProject: vi.fn(),
    listProjects: vi.fn(),
    listThreads: vi.fn(),
    createThread: vi.fn(async () => thread("user-chat")),
    createOwnedThread: vi.fn(async () => thread("owned", "arc-assistant")),
    openThread: vi.fn(async (id: string) => detail(thread(id, id === "mine-later" ? "arc-assistant" : undefined))),
    send: vi.fn(async () => "run"),
    interrupt: vi.fn(),
    deleteThread: vi.fn(async () => undefined),
    renameThread: vi.fn(async () => undefined),
    setThreadPermissionMode: vi.fn(),
    setThreadInstructions: vi.fn(),
    setThreadMcp: vi.fn(async () => undefined),
    clearThreadMcp: vi.fn(async () => undefined),
    respondApproval: vi.fn(async () => undefined),
    respondQuestion: vi.fn(),
    rejectQuestion: vi.fn(),
  };
  const deps: PluginAgentsDeps = {
    api,
    subscribe: async (next: AgentsEventHandlers) => {
      handlers = next;
      return () => { handlers = {}; };
    },
    ensureTrusted: vi.fn(async () => true),
    track: (dispose: () => void) => { disposers.push(dispose); },
  };
  const agents = createPluginAgentsApi("arc-assistant", deps);
  return { agents, api, emit: () => handlers, teardown: () => disposers.forEach((dispose) => dispose()) };
}

describe("plugin agents api", () => {
  it("creates owned chats by default and plain chats on request", async () => {
    const { agents, api } = setup();
    await agents.create({ projectId: "project-1", providerInstanceId: "claude-default", instructions: "Be brief." });
    expect(api.createOwnedThread).toHaveBeenCalledWith("project-1", "claude-default", "arc-assistant", undefined, "Be brief.");
    await agents.create({ projectId: "project-1", providerInstanceId: "claude-default", owned: false });
    expect(api.createThread).toHaveBeenCalledWith("project-1", "claude-default", undefined);
  });

  it("refuses chats the plugin did not create or open", async () => {
    const { agents, api } = setup();
    expect(() => agents.send("someone-else", "hi")).toThrow("not created or opened");
    await expect(agents.detail("someone-else")).rejects.toThrow("not created or opened");
    await agents.detail("mine-later");
    await agents.send("mine-later", "hi");
    await agents.open("someone-else");
    await agents.send("someone-else", "hi");
    expect(api.send).toHaveBeenCalledTimes(2);
  });

  it("delivers only the subscribed chat's events", async () => {
    const { agents, emit } = setup();
    await agents.create({ projectId: "project-1", providerInstanceId: "claude-default" });
    const seen: string[] = [];
    const stop = agents.subscribe("owned", { onItem: (next) => seen.push(next.id) });
    await Promise.resolve();
    emit().onItem?.(item("owned", "a"));
    emit().onItem?.(item("other", "b"));
    stop();
    emit().onItem?.(item("owned", "c"));
    expect(seen).toEqual(["a"]);
  });

  it("answers approvals only for its chats", async () => {
    const { agents, emit, api } = setup();
    await agents.create({ projectId: "project-1", providerInstanceId: "claude-default" });
    agents.subscribe("owned", {});
    await Promise.resolve();
    expect(() => agents.respondApproval("approval-1", "once")).toThrow("does not belong");
    emit().onApprovalRequested?.({
      id: "approval-1", threadId: "owned", runId: "run", providerRequestId: "p", title: "t", detail: "d", createdAt: "now",
    });
    await agents.respondApproval("approval-1", "once");
    expect(api.respondApproval).toHaveBeenCalledWith("approval-1", "once", undefined);
  });

  it("renames only reachable chats", async () => {
    const { agents, api } = setup();
    await expect(agents.rename("someone-else", "New name")).rejects.toThrow("not created or opened");
    await agents.create({ projectId: "project-1", providerInstanceId: "claude-default", owned: false });
    await agents.rename("user-chat", "New name");
    expect(api.renameThread).toHaveBeenCalledWith("user-chat", "New name");
  });

  it("deletes only reachable chats", async () => {
    const { agents, api } = setup();
    await expect(agents.delete("someone-else")).rejects.toThrow("not created or opened");
    await agents.create({ projectId: "project-1", providerInstanceId: "claude-default" });
    await agents.delete("owned");
    expect(api.deleteThread).toHaveBeenCalledWith("owned");
    expect(() => agents.send("owned", "hi")).toThrow("not created or opened");
  });

  it("clears MCP servers on teardown", async () => {
    const { agents, api, teardown } = setup();
    await agents.create({ projectId: "project-1", providerInstanceId: "claude-default" });
    await agents.setMcpServers("owned", [{ name: "arc", type: "http", url: "http://127.0.0.1:1/mcp" }]);
    teardown();
    expect(api.clearThreadMcp).toHaveBeenCalledWith("owned");
  });
});
