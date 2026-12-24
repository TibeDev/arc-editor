import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  loadAgentPaneLayouts,
  maxAgentSplitCounter,
  saveAgentPaneLayouts,
} from "./agentPanes";
import type { LayoutNode } from "../../../lib/splitLayout";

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

const layout: LayoutNode = {
  type: "split",
  id: "agent-split-7",
  direction: "horizontal",
  ratio: 0.5,
  first: { type: "group", groupId: "thread-a" },
  second: { type: "group", groupId: "thread-b" },
};

describe("agent pane layout storage", () => {
  it("round-trips layouts and derives the split counter", () => {
    saveAgentPaneLayouts({ project: layout });
    expect(loadAgentPaneLayouts()).toEqual({ project: layout });
    expect(maxAgentSplitCounter({ project: layout })).toBe(7);
  });

  it("drops malformed layouts", () => {
    storage.set(
      "arc.agentPaneLayouts",
      `{"valid":${JSON.stringify(layout)},"invalid":{"type":"split","id":"agent-split-1"},"__proto__":${JSON.stringify(layout)}}`,
    );
    expect(loadAgentPaneLayouts()).toEqual({ valid: layout });
  });
});
