import { describe, expect, it, vi } from "vitest";
import {
  findPluginModuleSpecifiers,
  loadPluginModuleGraph,
  resolvePluginImport,
} from "./pluginModules";

describe("plugin module specifiers", () => {
  it("finds static, dynamic, and re-export specifiers while skipping noise", () => {
    const source = [
      '// import "./ignore.js";',
      'const text = "import x from \\"./also-ignore.js\\"";',
      'import { helper } from "./helper.js";',
      'import type { Shape } from "../shared/shape.js";',
      'import "./styles.css";',
      'export { run } from "./run.js";',
      'const lazy = () => import("./lazy.js");',
      'export const label = "from";',
    ].join("\n");
    expect(findPluginModuleSpecifiers(source).map((entry) => entry.value)).toEqual([
      "./helper.js",
      "../shared/shape.js",
      "./styles.css",
      "./run.js",
      "./lazy.js",
    ]);
  });

  it("resolves relative imports inside the plugin and rejects escapes or bad extensions", () => {
    expect(resolvePluginImport("main.js", "./lib/helper.js")).toBe("lib/helper.js");
    expect(resolvePluginImport("lib/helper.js", "./styles.css")).toBe("lib/styles.css");
    expect(resolvePluginImport("main.js", "https://example.com/x.js")).toBeNull();
    expect(() => resolvePluginImport("main.js", "../outside.js")).toThrow(/leaves the plugin folder/);
    expect(() => resolvePluginImport("main.js", "./data.json")).toThrow(/must point to a \.js, \.mjs, or \.css file/);
  });
});

describe("loadPluginModuleGraph", () => {
  it("rewrites relative imports to generated module URLs and bundles CSS modules", async () => {
    const files = new Map<string, string>([
      ["main.js", 'import { helper } from "./lib/helper.js";\nimport "./styles.css";\nexport function activate() { return helper(); }'],
      ["lib/helper.js", 'export { value as helper } from "./value.mjs";'],
      ["lib/value.mjs", 'export const value = () => "ok";'],
      ["styles.css", ".panel { color: red; }"],
    ]);
    const urls: string[] = [];
    const generated = new Map<string, string>();
    const createUrl = vi.fn((source: string) => {
      const url = `blob:test-${urls.length}`;
      urls.push(url);
      generated.set(url, source);
      return url;
    });
    const revokeUrl = vi.fn();
    const graph = await loadPluginModuleGraph({
      entrySource: files.get("main.js") ?? "",
      readText: async (path) => files.get(path) ?? null,
      createUrl,
      revokeUrl,
      styleToken: "token-1",
    });
    expect(revokeUrl).not.toHaveBeenCalled();
    expect(graph.moduleUrls).toHaveLength(4);
    expect(generated.get(graph.entryUrl)).toContain('from "blob:test-1"');
    expect(generated.get(graph.entryUrl)).toContain('import "blob:test-2"');
    expect([...generated.values()].some((source) => source.includes('__arcPluginStyle?.("token-1", css)') && source.includes(".panel { color: red; }"))).toBe(true);
  });

  it("cleans up created URLs on partial failure and rejects circular imports", async () => {
    const revokeUrl = vi.fn();
    let count = 0;
    const createUrl = () => `blob:${count++}`;
    await expect(loadPluginModuleGraph({
      entrySource: 'import "./ok.js";\nimport "./missing.js";',
      readText: async (path) => path === "ok.js" ? "export const ok = 1;" : null,
      createUrl,
      revokeUrl,
      styleToken: "token",
    })).rejects.toThrow(/Plugin module not found: missing\.js/);
    expect(revokeUrl).toHaveBeenCalledWith("blob:0");

    revokeUrl.mockClear();
    await expect(loadPluginModuleGraph({
      entrySource: 'import "./a.js";',
      readText: async (path) => path === "a.js" ? 'import "./main.js";' : null,
      createUrl,
      revokeUrl,
      styleToken: "token",
    })).rejects.toThrow(/Circular plugin import/);
    expect(revokeUrl).not.toHaveBeenCalled();
  });
});
