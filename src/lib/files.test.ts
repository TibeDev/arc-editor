import { describe, expect, it } from "vitest";
import { makeTree, removeNestedEntries } from "./files";
import type { DiskFile } from "./files";

const files: DiskFile[] = [
  { name: "b.ts", path: "src/b.ts", kind: "file" },
  { name: "src", path: "src", kind: "directory" },
  { name: "a.ts", path: "src/a.ts", kind: "file" },
  { name: "deep", path: "src/deep", kind: "directory" },
  { name: "c.ts", path: "src/deep/c.ts", kind: "file" },
  { name: "README.md", path: "README.md", kind: "file" },
];

describe("files helpers", () => {
  it("builds a tree sorted by depth, directories before files, and name", () => {
    const tree = makeTree(files);
    expect(tree.map((node) => node.path)).toEqual(["src", "README.md"]);
    expect(tree[0]?.children?.map((node) => node.path)).toEqual([
      "src/deep",
      "src/a.ts",
      "src/b.ts",
    ]);
    expect(tree[0]?.children?.[0]?.children?.map((node) => node.path)).toEqual([
      "src/deep/c.ts",
    ]);
  });

  it("handles an empty list and removes nested entries", () => {
    expect(makeTree([])).toEqual([]);
    const nested = [
      { name: "src", path: "src", kind: "directory" as const },
      { name: "a.ts", path: "src/a.ts", kind: "file" as const },
      { name: "README.md", path: "README.md", kind: "file" as const },
    ];
    expect(removeNestedEntries(nested).map((entry) => entry.path)).toEqual([
      "src",
      "README.md",
    ]);
  });
});
