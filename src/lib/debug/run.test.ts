import { describe, expect, it } from "vitest";
import {
  activeFileRunCommand,
  buildRunItems,
  detectPackageManager,
  isRunnableFile,
  parsePackageManifest,
  scriptRunCommand,
} from "./run";

describe("debug run helpers", () => {
  it("reads package scripts and ignores malformed manifests", () => {
    expect(parsePackageManifest('{"scripts":{"dev":"vite","test":"vitest run"}}').scripts).toEqual([
      { name: "dev", command: "vite" },
      { name: "test", command: "vitest run" },
    ]);
    expect(parsePackageManifest("{not json").scripts).toEqual([]);
    expect(parsePackageManifest('{"scripts":{"bad":3}}').scripts).toEqual([]);
    expect(parsePackageManifest(null).scripts).toEqual([]);
  });

  it("detects the package manager from lockfiles", () => {
    expect(detectPackageManager(["package.json"])).toBe("npm");
    expect(detectPackageManager(["build", "pnpm-lock.yaml"])).toBe("pnpm");
    expect(detectPackageManager(["yarn.lock"])).toBe("yarn");
    expect(detectPackageManager(["bun.lockb"])).toBe("bun");
    expect(detectPackageManager(["bun.lock"])).toBe("bun");
    expect(detectPackageManager(["pnpm-lock.yaml", "yarn.lock"])).toBe("pnpm");
  });

  it("builds active-file and script run commands", () => {
    expect(isRunnableFile("src/app.ts")).toBe(true);
    expect(isRunnableFile("src/app.tsx")).toBe(false);
    expect(activeFileRunCommand("src/app.js")).toBe("node src/app.js");
    expect(activeFileRunCommand("src/my app.js")).toBe("node 'src/my app.js'");
    expect(activeFileRunCommand("README.md")).toBeNull();
    expect(scriptRunCommand("pnpm", "dev")).toBe("pnpm run dev");
    expect(scriptRunCommand("npm", "test", ["--watch"])).toBe("npm run test --watch");
  });

  it("lists runnable items with active file first", () => {
    const items = buildRunItems("src/app.js", { scripts: [{ name: "dev", command: "vite" }] }, "npm");
    expect(items).toEqual([
      {
        id: "file:src/app.js",
        label: "Run app.js",
        kind: "file",
        command: "node src/app.js",
        file: "src/app.js",
      },
      {
        id: "script:dev",
        label: "npm run dev",
        kind: "script",
        command: "npm run dev",
        script: "dev",
      },
    ]);
    expect(buildRunItems(undefined, { scripts: [] }, "npm")).toEqual([]);
  });
});
