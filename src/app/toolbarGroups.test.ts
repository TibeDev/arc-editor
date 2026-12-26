import { describe, expect, it } from "vitest";
import {
  groupToolbarItem,
  isToolbarGroupKey,
  moveToolbarEntry,
  parseToolbarLayout,
  removeToolbarGroup,
  renameToolbarGroup,
  setToolbarGroupIcon,
  toolbarGroupForItem,
  toolbarGroupIdFromKey,
  toolbarGroupKey,
  ungroupToolbarItem,
} from "./toolbarGroups";

describe("parseToolbarLayout", () => {
  it("migrates the legacy toolbar order when no layout is stored", () => {
    expect(
      parseToolbarLayout(null, JSON.stringify(["terminal", "github", "plugins"])),
    ).toEqual({
      version: 1,
      groups: [],
      order: ["terminal", "github", "plugins"],
    });
  });

  it("falls back to an empty layout when stored data is malformed", () => {
    expect(parseToolbarLayout("not json", "also bad")).toEqual({
      version: 1,
      groups: [],
      order: [],
    });
  });

  it("keeps valid groups and order while dropping invalid entries", () => {
    const raw = JSON.stringify({
      version: 1,
      groups: [
        { id: "g:one", label: " Build ", items: ["plugins", "foo:build"] },
        { id: "g:empty", label: "Empty", items: [] },
        { id: "g:single", label: "Single", items: ["github"] },
        { id: "g:dup", label: "Dup", items: ["plugins"] },
      ],
      order: ["group:g:one", "group:g:single", "issues", "plugins"],
    });
    expect(parseToolbarLayout(raw, null)).toEqual({
      version: 1,
      groups: [{ id: "g:one", label: "Build", items: ["plugins", "foo:build"] }],
      order: ["group:g:one", "github", "issues"],
    });
  });

  it("adds stored groups missing from order at the end", () => {
    const raw = JSON.stringify({
      groups: [{ id: "g:one", label: "Build", items: ["plugins", "github"] }],
      order: [],
    });
    expect(parseToolbarLayout(raw, null).order).toEqual(["group:g:one"]);
  });

  it("strips the retired agents toolbar item from stored layouts", () => {
    const raw = JSON.stringify({
      version: 1,
      groups: [{ id: "g:one", label: "Views", items: ["agents", "github", "issues"] }],
      order: ["agents", "group:g:one", "terminal", "agents"],
    });
    expect(parseToolbarLayout(raw, null)).toEqual({
      version: 1,
      groups: [{ id: "g:one", label: "Views", items: ["github", "issues"] }],
      order: ["group:g:one", "terminal"],
    });
    expect(
      parseToolbarLayout(null, JSON.stringify(["terminal", "agents", "github"])).order,
    ).toEqual(["terminal", "github"]);
    expect(
      parseToolbarLayout(
        JSON.stringify({
          version: 1,
          groups: [{ id: "g:only", label: "Agents", items: ["agents"] }],
          order: ["group:g:only"],
        }),
        null,
      ),
    ).toEqual({ version: 1, groups: [], order: [] });
  });
});

describe("toolbar group helpers", () => {
  const base = parseToolbarLayout(null, JSON.stringify(["plugins", "github", "issues"]));

  it("groups a source item onto a target item in place", () => {
    const next = groupToolbarItem(base, "issues", "github", {
      groupId: "g:one",
      label: "Group",
    });
    expect(next).toEqual({
      version: 1,
      groups: [{ id: "g:one", label: "Group", items: ["github", "issues"] }],
      order: ["plugins", "group:g:one"],
    });
    expect(toolbarGroupIdFromKey(toolbarGroupKey("g:one"))).toBe("g:one");
    expect(isToolbarGroupKey("group:g:one")).toBe(true);
    expect(toolbarGroupForItem(next, "issues")?.id).toBe("g:one");
  });

  it("ignores grouping a group or the same item onto itself", () => {
    const grouped = groupToolbarItem(base, "issues", "github", {
      groupId: "g:one",
    });
    expect(
      groupToolbarItem(grouped, "issues", "issues", { groupId: "g:two" }),
    ).toBe(grouped);
    expect(
      groupToolbarItem(grouped, "group:g:one", "plugins", { groupId: "g:two" }),
    ).toBe(grouped);
  });

  it("adds a source item into an existing group", () => {
    const grouped = groupToolbarItem(base, "issues", "github", {
      groupId: "g:one",
    });
    const next = groupToolbarItem(grouped, "plugins", "group:g:one", {
      groupId: "g:two",
    });
    expect(next).toEqual({
      version: 1,
      groups: [{ id: "g:one", label: "Group", items: ["github", "issues", "plugins"] }],
      order: ["group:g:one"],
    });
  });

  it("moves an item from one group to another", () => {
    const grouped = groupToolbarItem(base, "issues", "github", {
      groupId: "g:one",
    });
    const twoGroups = groupToolbarItem(
      { ...grouped, order: [...grouped.order, "terminal", "remote"] },
      "remote",
      "terminal",
      { groupId: "g:two" },
    );
    const next = groupToolbarItem(twoGroups, "issues", "group:g:two", {
      groupId: "g:three",
    });
    expect(next.groups).toEqual([
      { id: "g:two", label: "Group", items: ["terminal", "remote", "issues"] },
    ]);
    expect(next.order).toEqual(["plugins", "github", "group:g:two"]);
  });

  it("ungroups an item and dissolves a group with one member left", () => {
    const grouped = groupToolbarItem(base, "issues", "github", {
      groupId: "g:one",
    });
    expect(ungroupToolbarItem(grouped, "issues")).toEqual({
      version: 1,
      groups: [],
      order: ["plugins", "github", "issues"],
    });
    expect(ungroupToolbarItem(base, "issues")).toBe(base);
  });

  it("ungroups one item from a larger group after the group", () => {
    const grouped = groupToolbarItem(base, "issues", "github", {
      groupId: "g:one",
    });
    const bigger = groupToolbarItem(grouped, "plugins", "group:g:one", {
      groupId: "g:two",
    });
    expect(ungroupToolbarItem(bigger, "issues")).toEqual({
      version: 1,
      groups: [{ id: "g:one", label: "Group", items: ["github", "plugins"] }],
      order: ["group:g:one", "issues"],
    });
  });

  it("removes a group and restores its items at the group position", () => {
    const grouped = groupToolbarItem(base, "issues", "github", {
      groupId: "g:one",
    });
    expect(removeToolbarGroup(grouped, "g:one")).toEqual({
      version: 1,
      groups: [],
      order: ["plugins", "github", "issues"],
    });
    expect(removeToolbarGroup(grouped, "g:missing")).toBe(grouped);
  });

  it("renames a group and ignores blank labels", () => {
    const grouped = groupToolbarItem(base, "issues", "github", {
      groupId: "g:one",
    });
    expect(renameToolbarGroup(grouped, "g:one", "  Build tools ").groups[0].label).toBe(
      "Build tools",
    );
    expect(renameToolbarGroup(grouped, "g:one", "   ")).toBe(grouped);
  });

  it("stores and restores a group icon", () => {
    const grouped = groupToolbarItem(base, "issues", "github", {
      groupId: "g:one",
    });
    const withIcon = setToolbarGroupIcon(grouped, "g:one", " Rocket ");
    expect(withIcon.groups[0].icon).toBe("Rocket");
    expect(
      parseToolbarLayout(JSON.stringify(withIcon), null).groups[0].icon,
    ).toBe("Rocket");
    expect(setToolbarGroupIcon(grouped, "g:one", "  ")).toBe(grouped);
  });

  it("reorders top-level entries before and after a target", () => {
    expect(moveToolbarEntry(base, "issues", "plugins", false).order).toEqual([
      "issues",
      "plugins",
      "github",
    ]);
    expect(moveToolbarEntry(base, "plugins", "issues", true).order).toEqual([
      "github",
      "issues",
      "plugins",
    ]);
    expect(moveToolbarEntry(base, "plugins", "plugins", true)).toBe(base);
  });

  it("reorders a group as a single entry", () => {
    const grouped = groupToolbarItem(base, "issues", "github", {
      groupId: "g:one",
    });
    expect(
      moveToolbarEntry(grouped, "group:g:one", "plugins", true).order,
    ).toEqual(["plugins", "group:g:one"]);
  });
});
