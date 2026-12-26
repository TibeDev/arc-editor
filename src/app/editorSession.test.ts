import { beforeEach, describe, expect, it, vi } from "vitest";
import { readTextFile, stat } from "@tauri-apps/plugin-fs";
import {
  EditorSessionGate,
  loadEditorSession,
  loadEditorSessionWithMigration,
  parseEditorSession,
  parseEditorSessionWithMigration,
  restoreEditorSession,
  saveEditorSession,
} from "./editorSession";
import type { EditorSession } from "./editorSession";

vi.mock("@tauri-apps/plugin-fs", () => ({
  readTextFile: vi.fn(),
  stat: vi.fn(),
}));

const storage = new Map<string, string>();

const mockStat = vi.mocked(stat);
const mockReadTextFile = vi.mocked(readTextFile);

beforeEach(() => {
  storage.clear();
  mockStat.mockReset();
  mockReadTextFile.mockReset();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => void storage.set(key, value),
    removeItem: (key: string) => void storage.delete(key),
    clear: () => storage.clear(),
    key: (index: number) => [...storage.keys()][index] ?? null,
    get length() {
      return storage.size;
    },
  });
});

const session: EditorSession = {
  version: 1,
  groups: [
    { id: "group-1", activePath: "src/app.ts", tabs: ["src/app.ts"] },
    { id: "group-2", activePath: "README.md", tabs: ["README.md"] },
  ],
  layout: {
    type: "split",
    id: "split-1",
    direction: "vertical",
    ratio: 0.5,
    first: { type: "group", groupId: "group-1" },
    second: { type: "group", groupId: "group-2" },
  },
  activeGroupId: "group-2",
};

describe("editor session storage", () => {
  it("round-trips a session", () => {
    saveEditorSession("/tmp/arc", session);
    expect(loadEditorSession("/tmp/arc")).toEqual(session);
  });

  it("rejects corrupt sessions and malformed layouts", () => {
    expect(parseEditorSession("{not json")).toBeNull();
    expect(
      parseEditorSession(
        JSON.stringify({
          ...session,
          layout: { type: "split", id: "split-1" },
        }),
      ),
    ).toBeNull();
  });

  it("drops tabs outside the layout and repairs the active group", () => {
    const restored = parseEditorSession(
      JSON.stringify({
        ...session,
        groups: [
          ...session.groups,
          { id: "group-3", activePath: "orphan.ts", tabs: ["orphan.ts"] },
        ],
        activeGroupId: "group-3",
      }),
    );
    expect(restored?.groups.map((group) => group.id)).toEqual([
      "group-1",
      "group-2",
    ]);
    expect(restored?.activeGroupId).toBe("group-1");
  });

  it("rejects sessions with no groups", () => {
    expect(
      parseEditorSession(
        JSON.stringify({
          ...session,
          groups: [],
        }),
      ),
    ).toBeNull();
  });

  it("removes an active legacy Agents tab and reports the Agents screen", () => {
    const legacy = {
      ...session,
      groups: [
        { id: "group-1", activePath: "src/app.ts", tabs: ["src/app.ts"] },
        {
          id: "group-2",
          activePath: "internal:agents",
          tabs: ["internal:agents", "internal:plugins"],
        },
      ],
    };
    const loaded = parseEditorSessionWithMigration(JSON.stringify(legacy));
    expect(loaded?.openAgentsScreen).toBe(true);
    expect(loaded?.migrated).toBe(true);
    expect(loaded?.session.groups[1]).toEqual({
      id: "group-2",
      activePath: "internal:plugins",
      tabs: ["internal:plugins"],
    });
    expect(JSON.stringify(loaded?.session)).not.toContain("internal:agents");
    expect(parseEditorSession(JSON.stringify(legacy))?.groups[1].tabs).toEqual([
      "internal:plugins",
    ]);
  });

  it("drops an inactive legacy Agents tab without opening Agents", () => {
    const legacy = {
      ...session,
      groups: [
        { id: "group-1", activePath: "src/app.ts", tabs: ["src/app.ts"] },
        {
          id: "group-2",
          activePath: "README.md",
          tabs: ["internal:agents", "README.md"],
        },
      ],
    };
    const loaded = parseEditorSessionWithMigration(JSON.stringify(legacy));
    expect(loaded?.openAgentsScreen).toBe(false);
    expect(loaded?.migrated).toBe(true);
    expect(loaded?.session.groups[1]).toEqual({
      id: "group-2",
      activePath: "README.md",
      tabs: ["README.md"],
    });
  });

  it("keeps an empty group when the legacy Agents tab was its only tab", () => {
    const legacy = {
      ...session,
      groups: [
        { id: "group-1", activePath: "internal:agents", tabs: ["internal:agents"] },
      ],
      layout: { type: "group", groupId: "group-1" },
      activeGroupId: "group-1",
    };
    const loaded = parseEditorSessionWithMigration(JSON.stringify(legacy));
    expect(loaded?.openAgentsScreen).toBe(true);
    expect(loaded?.session.groups).toEqual([
      { id: "group-1", activePath: "", tabs: [] },
    ]);
  });

  it("loads migration metadata from storage", () => {
    const legacy = {
      ...session,
      groups: [
        { id: "group-1", activePath: "src/app.ts", tabs: ["src/app.ts"] },
        { id: "group-2", activePath: "internal:agents", tabs: ["internal:agents"] },
      ],
    };
    saveEditorSession("/tmp/legacy", legacy);
    const loaded = loadEditorSessionWithMigration("/tmp/legacy");
    expect(loaded?.openAgentsScreen).toBe(true);
    expect(loaded?.session.groups[1].tabs).toEqual([]);
  });

  it("keeps separate split layouts and ratios per workspace", () => {
    const second: EditorSession = {
      ...session,
      groups: [
        { id: "group-1", activePath: "README.md", tabs: ["README.md"] },
        {
          id: "group-2",
          activePath: "internal:plugins",
          tabs: ["internal:plugins"],
        },
      ],
      layout: {
        type: "split",
        id: "split-1",
        direction: "horizontal",
        ratio: 0.3,
        first: { type: "group", groupId: "group-1" },
        second: { type: "group", groupId: "group-2" },
      },
      activeGroupId: "group-1",
    };
    saveEditorSession("/tmp/alpha", session);
    saveEditorSession("/tmp/beta", second);
    expect(loadEditorSession("/tmp/alpha")).toEqual(session);
    expect(loadEditorSession("/tmp/beta")).toEqual(second);
    expect(loadEditorSession("/tmp/alpha")).toEqual(session);
  });

  it("ignores stale restore tokens and blocks saves until the new workspace restores", () => {
    const gate = new EditorSessionGate();
    const alphaToken = gate.begin();
    expect(gate.complete("/tmp/alpha", alphaToken)).toBe(true);
    expect(gate.canSave("/tmp/alpha")).toBe(true);
    saveEditorSession("/tmp/alpha", session);

    const betaToken = gate.begin();
    expect(gate.canSave("/tmp/alpha")).toBe(false);
    expect(gate.isCurrent(alphaToken)).toBe(false);
    expect(gate.complete("/tmp/alpha", alphaToken)).toBe(false);
    expect(gate.canSave("/tmp/beta")).toBe(false);

    const beta: EditorSession = {
      ...session,
      activeGroupId: "group-1",
      layout: {
        type: "group",
        groupId: "group-1",
      },
      groups: [session.groups[0]],
    };
    expect(gate.complete("/tmp/beta", betaToken)).toBe(true);
    expect(gate.canSave("/tmp/beta")).toBe(true);
    expect(gate.complete("/tmp/alpha", alphaToken)).toBe(false);
    expect(gate.isCurrent(betaToken)).toBe(true);
    saveEditorSession("/tmp/beta", beta);
    expect(loadEditorSession("/tmp/alpha")).toEqual(session);
    expect(loadEditorSession("/tmp/beta")).toEqual(beta);
  });
});

describe("restoreEditorSession", () => {
  it("restores splits, ratios, active group, and surviving files", async () => {
    mockStat.mockImplementation(async (path) => {
      if (path === "/tmp/project/src/app.ts") {
        return { isFile: true, size: 5 } as Awaited<
          ReturnType<typeof stat>
        >;
      }
      throw new Error("missing");
    });
    mockReadTextFile.mockResolvedValue("hello");
    const restored = await restoreEditorSession("/tmp/project", {
      ...session,
      groups: [
        {
          id: "group-1",
          activePath: "missing.ts",
          tabs: ["src/app.ts", "missing.ts"],
        },
        { id: "group-2", activePath: "internal:github", tabs: ["internal:github"] },
      ],
    });
    expect(restored).not.toBeNull();
    expect(restored?.groups[0].tabs).toEqual(["src/app.ts"]);
    expect(restored?.groups[0].activePath).toBe("src/app.ts");
    expect(restored?.groups[1].tabs).toEqual(["internal:github"]);
    expect(restored?.layout).toEqual(session.layout);
    expect(restored?.activeGroupId).toBe("group-2");
    expect(restored?.openFiles.map((file) => file.path)).toEqual([
      "src/app.ts",
    ]);
    expect(restored?.contents.get("src/app.ts")).toBe("hello");
  });

  it("prunes groups that only held missing files and repairs the layout", async () => {
    mockStat.mockRejectedValue(new Error("missing"));
    const restored = await restoreEditorSession("/tmp/project", {
      ...session,
      groups: [{ id: "group-1", activePath: "gone.ts", tabs: ["gone.ts"] }],
      layout: { type: "group", groupId: "group-1" },
      activeGroupId: "group-1",
    });
    expect(restored).toBeNull();
  });

  it("keeps a mix of internal and plugin views when files disappear", async () => {
    mockStat.mockRejectedValue(new Error("missing"));
    const restored = await restoreEditorSession("/tmp/project", {
      ...session,
      groups: [
        {
          id: "group-1",
          activePath: "gone.ts",
          tabs: ["gone.ts", "internal:plugin-view:clock"],
        },
        { id: "group-2", activePath: "internal:issues", tabs: ["internal:issues"] },
      ],
    });
    expect(restored?.groups.map((group) => group.id)).toEqual(["group-1", "group-2"]);
    expect(restored?.groups[0].tabs).toEqual([
      "internal:plugin-view:clock",
    ]);
    expect(restored?.layout).toEqual(session.layout);
    expect(restored?.activeGroupId).toBe("group-2");
  });
});
