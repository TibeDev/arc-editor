import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  loadEditorSession,
  parseEditorSession,
  saveEditorSession,
} from "./editorSession";
import type { EditorSession } from "./editorSession";

const storage = new Map<string, string>();

beforeEach(() => {
  storage.clear();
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
    { id: "group-2", activePath: "internal:agents", tabs: ["internal:agents"] },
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
});
