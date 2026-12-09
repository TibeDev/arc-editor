import { describe, expect, it } from "vitest";
import {
  isRemovedPath,
  planFsEvents,
  remapPathForRenames,
  remapSelectionPath,
  touchesRename,
} from "./fsEvents";

const root = "/workspace";

describe("planFsEvents", () => {
  it("plans created, removed, renamed, and modified paths", () => {
    const plan = planFsEvents(
      [
        { root, kind: "created", paths: [`${root}/src/index.ts`] },
        {
          root,
          kind: "created",
          paths: [`${root}/src/components`],
          isDir: true,
        },
        { root, kind: "removed", paths: [`${root}/old.ts`] },
        {
          root,
          kind: "renamed",
          paths: [`${root}/src`, `${root}/lib`],
          isDir: true,
        },
        { root, kind: "modified", paths: [`${root}/src/app.ts`] },
      ],
      root,
      false,
    );

    expect(plan.created).toEqual([
      { name: "index.ts", path: "src/index.ts", kind: "file" },
      { name: "components", path: "src/components", kind: "directory" },
      { name: "lib", path: "lib", kind: "directory" },
    ]);
    expect(plan.removals).toEqual(["old.ts", "src"]);
    expect(plan.renames.get("src")).toBe("lib");
    expect(plan.modified).toEqual(["src/app.ts"]);
    expect(plan.rootGone).toBe(false);
  });

  it("ignores hidden paths and events for another root", () => {
    const plan = planFsEvents(
      [
        { root, kind: "created", paths: [`${root}/.env`] },
        { root, kind: "created", paths: [`${root}/src/.hidden/file.ts`] },
        {
          root: "/other",
          kind: "created",
          paths: ["/other/visible.ts"],
        },
      ],
      root,
      false,
    );

    expect(plan.created).toEqual([]);
    expect(plan.removals).toEqual([]);
  });

  it("includes hidden paths when the setting is enabled", () => {
    const plan = planFsEvents(
      [{ root, kind: "created", paths: [`${root}/.env`] }],
      root,
      true,
    );

    expect(plan.created).toEqual([
      { name: ".env", path: ".env", kind: "file" },
    ]);
  });

  it("marks the root gone", () => {
    const plan = planFsEvents(
      [{ root, kind: "removed", paths: [root] }],
      root,
      false,
    );

    expect(plan.removals).toEqual([""]);
    expect(plan.rootGone).toBe(true);
  });
});

describe("rename remapping", () => {
  it("remaps exact paths and descendants", () => {
    const remap = remapPathForRenames(new Map([["src", "lib"]]));

    expect(remap("src")).toBe("lib");
    expect(remap("src/app.ts")).toBe("lib/app.ts");
    expect(remap("other/app.ts")).toBe("other/app.ts");
  });

  it("chains renames in insertion order", () => {
    const remap = remapPathForRenames(
      new Map([
        ["a", "b"],
        ["b", "c"],
      ]),
    );

    expect(remap("a/file.ts")).toBe("c/file.ts");
  });

  it("detects paths under a rename source", () => {
    const renames = new Map([["src", "lib"]]);

    expect(touchesRename("src/app.ts", renames)).toBe(true);
    expect(touchesRename("lib/app.ts", renames)).toBe(false);
  });
});

describe("selection remapping", () => {
  it("blanks removed paths after applying renames", () => {
    const renames = new Map([["old", "new"]]);

    expect(remapSelectionPath("old/app.ts", renames, ["new/app.ts"])).toBe("");
    expect(remapSelectionPath("old/app.ts", renames, ["other"])).toBe(
      "new/app.ts",
    );
  });

  it("detects removed paths", () => {
    expect(isRemovedPath("src/app.ts", ["src"])).toBe(true);
    expect(isRemovedPath("src", ["src"])).toBe(true);
    expect(isRemovedPath("src2/app.ts", ["src"])).toBe(false);
  });
});
