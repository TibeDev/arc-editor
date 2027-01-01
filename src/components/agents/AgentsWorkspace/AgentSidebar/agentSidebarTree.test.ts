import { describe, expect, it } from "vitest";
import type {
  AgentFolder,
  AgentThreadSummary,
} from "../../../../lib/agents/types";
import {
  activeWorkingThreads,
  buildProjectTree,
  filterProjectTree,
  flattenOrder,
  moveFolder,
  moveThread,
} from "./agentSidebarTree";

function thread(
  id: string,
  overrides: Partial<AgentThreadSummary> = {},
): AgentThreadSummary {
  return {
    id,
    projectId: "project-1",
    providerInstanceId: "p1",
    title: id,
    uiStatus: "idle",
    updatedAt: "2026-01-01T00:00:00.000Z",
    sortOrder: 0,
    hasMessages: true,
    subagents: [],
    pendingApprovals: [],
    pendingQuestions: [],
    ...overrides,
  };
}

function folder(id: string, sortOrder = 0): AgentFolder {
  return {
    id,
    projectId: "project-1",
    name: id,
    sortOrder,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  };
}

describe("buildProjectTree", () => {
  it("mixes folders and root chats by manual order with recency ties", () => {
    const threads = [
      thread("older", { updatedAt: "2026-01-01T00:00:00.000Z" }),
      thread("newer", { updatedAt: "2026-01-02T00:00:00.000Z" }),
      thread("in-folder", { folderId: "folder-1" }),
    ];
    const tree = buildProjectTree("project-1", threads, [folder("folder-1", -1024)]);
    expect(tree.map((entry) => entry.kind === "folder" ? entry.folder.id : entry.thread.id)).toEqual([
      "folder-1",
      "newer",
      "older",
    ]);
  });

  it("hides archived, working, empty and other-project chats but keeps needs-input chats", () => {
    const threads = [
      thread("idle"),
      thread("archived", { archivedAt: "2026-01-02T00:00:00.000Z" }),
      thread("closed", { closedAt: "2026-01-02T00:00:00.000Z" }),
      thread("working", { uiStatus: "working" }),
      thread("waiting", { uiStatus: "needs-input" }),
      thread("empty", { hasMessages: false }),
      thread("other", { projectId: "project-2" }),
    ];
    const tree = buildProjectTree("project-1", threads, []);
    expect(tree.map((entry) => entry.kind === "thread" && entry.thread.id)).toEqual([
      "idle",
      "waiting",
    ]);
  });

  it("shows chats with a missing folder at the root", () => {
    const tree = buildProjectTree("project-1", [thread("orphan", { folderId: "gone" })], []);
    expect(tree).toHaveLength(1);
    expect(tree[0].kind === "thread" && tree[0].thread.id).toBe("orphan");
  });
});

describe("activeWorkingThreads", () => {
  it("keeps only working chats, newest first", () => {
    const threads = activeWorkingThreads([
      thread("working-old", { uiStatus: "working", updatedAt: "2026-01-01T00:00:00.000Z" }),
      thread("working-new", { uiStatus: "working", updatedAt: "2026-01-03T00:00:00.000Z" }),
      thread("waiting", { uiStatus: "needs-input" }),
      thread("idle"),
      thread("archived", { uiStatus: "working", archivedAt: "2026-01-02T00:00:00.000Z" }),
      thread("closed", { uiStatus: "working", closedAt: "2026-01-02T00:00:00.000Z" }),
    ]);
    expect(threads.map((entry) => entry.id)).toEqual(["working-new", "working-old"]);
  });
});

describe("flattenOrder", () => {
  it("lists folders before their chats, depth-first", () => {
    const tree = buildProjectTree(
      "project-1",
      [thread("root"), thread("child", { folderId: "folder-1" })],
      [folder("folder-1")],
    );
    expect(flattenOrder(tree)).toEqual([
      { kind: "folder", id: "folder-1" },
      { kind: "thread", id: "child", folderId: "folder-1" },
      { kind: "thread", id: "root" },
    ]);
  });
});

describe("filterProjectTree", () => {
  it("filters chats and folders by name", () => {
    const tree = buildProjectTree(
      "project-1",
      [thread("alpha", { title: "Alpha" }), thread("beta", { title: "Beta", folderId: "folder-1" })],
      [folder("folder-1")],
    );
    expect(filterProjectTree(tree, "alph")).toHaveLength(1);
    const byFolder = filterProjectTree(tree, "folder-1");
    expect(byFolder).toHaveLength(1);
    expect(byFolder[0].kind === "folder" && byFolder[0].threads).toHaveLength(1);
    expect(filterProjectTree(tree, "beta")).toEqual([
      { kind: "folder", folder: folder("folder-1"), threads: [thread("beta", { title: "Beta", folderId: "folder-1" })] },
    ]);
  });
});

describe("moveThread", () => {
  const tree = buildProjectTree(
    "project-1",
    [
      thread("one"),
      thread("two"),
      thread("three", { folderId: "folder-1" }),
    ],
    [folder("folder-1")],
  );

  it("inserts before and after a row", () => {
    const after = moveThread(tree, "three", { kind: "thread", threadId: "one", after: true });
    expect(flattenOrder(after).map((entry) => entry.id)).toEqual([
      "folder-1",
      "one",
      "three",
      "two",
    ]);
    const before = moveThread(tree, "two", { kind: "thread", threadId: "one", after: false });
    expect(flattenOrder(before).map((entry) => entry.id)).toEqual([
      "folder-1",
      "three",
      "two",
      "one",
    ]);
  });

  it("moves a chat to the top of a folder, inside a folder, or to the root end", () => {
    const intoFolder = moveThread(tree, "one", { kind: "folder", folderId: "folder-1" });
    expect(flattenOrder(intoFolder)[1]).toEqual({
      kind: "thread",
      id: "one",
      folderId: "folder-1",
    });
    const insideFolder = moveThread(tree, "two", { kind: "thread", threadId: "three", after: true });
    expect(flattenOrder(insideFolder).map((entry) => entry.id)).toEqual([
      "folder-1",
      "three",
      "two",
      "one",
    ]);
    const rootEnd = moveThread(tree, "three", { kind: "root-end" });
    expect(flattenOrder(rootEnd).map((entry) => entry.id)).toEqual([
      "folder-1",
      "one",
      "two",
      "three",
    ]);
  });

  it("ignores a drop on itself", () => {
    expect(moveThread(tree, "one", { kind: "thread", threadId: "one", after: true })).toBe(tree);
  });
});

describe("moveFolder", () => {
  it("reorders folders among root rows", () => {
    const tree = buildProjectTree(
      "project-1",
      [thread("one")],
      [folder("folder-1", -2048), folder("folder-2", 0)],
    );
    const moved = moveFolder(tree, "folder-1", { kind: "thread", threadId: "one", after: true });
    expect(moved.map((entry) => entry.kind === "folder" ? entry.folder.id : entry.thread.id)).toEqual([
      "folder-2",
      "one",
      "folder-1",
    ]);
  });
});
