import { createHash } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  extractThemeSwatches,
  fetchPluginFiles,
  marketplaceFileUrl,
  parseMarketplaceIndex,
  parseMarketplaceInstallLink,
} from "./marketplace";

const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");

function pluginFiles(extra: string[] = []) {
  const contents = new Map<string, string>([
    ["plugin.json", "{}"],
    ["main.js", "export function activate() {}"],
  ]);
  for (const path of extra) contents.set(path, path);
  return [...contents].map(([path, value]) => ({
    path,
    size: Buffer.byteLength(value),
    sha256: sha256(value),
  }));
}

const pluginEntry = {
  id: "arc-nife",
  type: "plugin",
  name: "Nife",
  version: "0.1.1",
  description: "Nife plugin.",
  author: "DauphinDM",
  repository: "https://github.com/DauphinDM/arc-nife",
  tags: ["language"],
  icon: "icon.png",
  files: pluginFiles(["icon.png"]),
};

const themeEntry = {
  id: "coffee",
  type: "theme",
  name: "Coffee",
  version: "1.0.0",
  description: "Coffee theme.",
  files: [{ path: "theme.json", size: 2, sha256: sha256("{}") }],
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("parseMarketplaceIndex", () => {
  it("accepts v1 entries and normalizes them to marketplace sources", () => {
    const index = parseMarketplaceIndex({
      schemaVersion: 1,
      generatedAt: "2026-12-22T00:00:00.000Z",
      plugins: [{ ...pluginEntry, path: "plugins/arc-nife" }],
    });
    expect(index.schemaVersion).toBe(1);
    expect(index.generatedAt).toBe("2026-12-22T00:00:00.000Z");
    expect(index.plugins[0].source).toEqual({ kind: "marketplace", path: "plugins/arc-nife" });
    expect("path" in index.plugins[0]).toBe(false);
    expect(marketplaceFileUrl(index.plugins[0], { path: "icon.png" })).toBe(
      "https://raw.githubusercontent.com/TibeDev/arc-marketplace/main/plugins/arc-nife/icon.png",
    );
  });

  it("accepts v2 marketplace entries for plugins and themes", () => {
    const index = parseMarketplaceIndex({
      schemaVersion: 2,
      plugins: [
        { ...pluginEntry, source: { kind: "marketplace", path: "plugins/arc-nife" } },
        { ...themeEntry, source: { kind: "marketplace", path: "themes/coffee" } },
      ],
    });
    expect(index.schemaVersion).toBe(2);
    expect(index.plugins[0].source).toEqual({ kind: "marketplace", path: "plugins/arc-nife" });
    expect(index.plugins[1].source).toEqual({ kind: "marketplace", path: "themes/coffee" });
    expect(marketplaceFileUrl(index.plugins[0], { path: "main.js" })).toBe(
      "https://raw.githubusercontent.com/TibeDev/arc-marketplace/main/plugins/arc-nife/main.js",
    );
    expect(marketplaceFileUrl(index.plugins[1], { path: "theme.json" })).toBe(
      "https://raw.githubusercontent.com/TibeDev/arc-marketplace/main/themes/coffee/theme.json",
    );
  });

  it("accepts v2 github entries and builds pinned raw URLs", () => {
    const ref = "dacbead12a9dbf0e078ac51137d44543a108b6aa";
    const index = parseMarketplaceIndex({
      schemaVersion: 2,
      plugins: [
        {
          ...pluginEntry,
          source: { kind: "github", repository: "DauphinDM/arc-nife", ref, path: "plugin" },
        },
        {
          ...pluginEntry,
          id: "root-plugin",
          source: { kind: "github", repository: "DauphinDM/arc-nife", ref },
          files: pluginFiles(["assets/my icon.png"]),
          icon: "assets/my icon.png",
        },
      ],
    });
    expect(index.plugins[0].source).toEqual({
      kind: "github",
      repository: "DauphinDM/arc-nife",
      ref,
      path: "plugin",
    });
    expect(marketplaceFileUrl(index.plugins[0], { path: "main.js" })).toBe(
      `https://raw.githubusercontent.com/DauphinDM/arc-nife/${ref}/plugin/main.js`,
    );
    expect(marketplaceFileUrl(index.plugins[1], { path: "assets/my icon.png" })).toBe(
      `https://raw.githubusercontent.com/DauphinDM/arc-nife/${ref}/assets/my%20icon.png`,
    );
  });

  it("rejects unsupported schema versions and v2 entry paths", () => {
    expect(() => parseMarketplaceIndex({ schemaVersion: 3, plugins: [] })).toThrow(/schema version/);
    expect(() => parseMarketplaceIndex({
      schemaVersion: 2,
      plugins: [{
        ...pluginEntry,
        path: "plugins/arc-nife",
        source: { kind: "marketplace", path: "plugins/arc-nife" },
      }],
    })).toThrow(/path is not allowed/);
  });

  it("rejects v1 path mismatches and invalid v2 sources", () => {
    expect(() => parseMarketplaceIndex({
      schemaVersion: 1,
      plugins: [{ ...pluginEntry, path: "plugins/other" }],
    })).toThrow(/path must be/);
    expect(() => parseMarketplaceIndex({
      schemaVersion: 2,
      plugins: [{ ...pluginEntry }],
    })).toThrow(/source must be an object/);
    expect(() => parseMarketplaceIndex({
      schemaVersion: 2,
      plugins: [{
        ...pluginEntry,
        source: { kind: "gitlab", repository: "DauphinDM/arc-nife", ref: "a".repeat(40) },
      }],
    })).toThrow(/source\.kind/);
    expect(() => parseMarketplaceIndex({
      schemaVersion: 2,
      plugins: [{
        ...pluginEntry,
        source: { kind: "marketplace", path: "plugins/other" },
      }],
    })).toThrow(/source\.path/);
  });

  it("rejects non-GitHub repositories, mutable refs, and unsafe paths", () => {
    const ref = "a".repeat(40);
    for (const repository of [
      "https://github.com/DauphinDM/arc-nife",
      "gitlab.com/DauphinDM/arc-nife",
      "DauphinDM/arc-nife/extra",
      "../arc-nife",
      "DauphinDM/.",
      "DauphinDM/..",
    ]) {
      expect(() => parseMarketplaceIndex({
        schemaVersion: 2,
        plugins: [{
          ...pluginEntry,
          source: { kind: "github", repository, ref },
        }],
      })).toThrow(/GitHub "owner\/repo"/);
    }
    for (const badRef of ["main", "v1.0.0", "dacbead", "a".repeat(39), "g".repeat(40)]) {
      expect(() => parseMarketplaceIndex({
        schemaVersion: 2,
        plugins: [{
          ...pluginEntry,
          source: { kind: "github", repository: "DauphinDM/arc-nife", ref: badRef },
        }],
      })).toThrow(/40-character commit SHA/);
    }
    for (const badPath of ["../plugin", "/plugin", "plugin//sub", "plugin/./sub", "plugin/../sub", "C:/plugin", "plugin\\sub"]) {
      expect(() => parseMarketplaceIndex({
        schemaVersion: 2,
        plugins: [{
          ...pluginEntry,
          source: { kind: "github", repository: "DauphinDM/arc-nife", ref, path: badPath },
        }],
      })).toThrow(/safe relative path/);
    }
  });
});

describe("fetchPluginFiles", () => {
  it("downloads v1 entries from the marketplace path", async () => {
    const index = parseMarketplaceIndex({
      schemaVersion: 1,
      plugins: [{ ...pluginEntry, icon: undefined, path: "plugins/arc-nife", files: pluginFiles() }],
    });
    const urls: string[] = [];
    vi.stubGlobal("fetch", async (url: string) => {
      urls.push(url);
      const path = url.split("/").pop() ?? "";
      const body = path === "plugin.json" ? "{}" : "export function activate() {}";
      return new Response(body, { status: 200 });
    });
    const files = await fetchPluginFiles(index.plugins[0]);
    expect(urls).toEqual([
      "https://raw.githubusercontent.com/TibeDev/arc-marketplace/main/plugins/arc-nife/plugin.json",
      "https://raw.githubusercontent.com/TibeDev/arc-marketplace/main/plugins/arc-nife/main.js",
    ]);
    expect(new TextDecoder().decode(files.get("main.js"))).toBe("export function activate() {}");
  });

  it("downloads v2 github entries from the pinned commit and rejects checksum mismatches", async () => {
    const ref = "dacbead12a9dbf0e078ac51137d44543a108b6aa";
    const index = parseMarketplaceIndex({
      schemaVersion: 2,
      plugins: [{
        ...pluginEntry,
        icon: undefined,
        source: { kind: "github", repository: "DauphinDM/arc-nife", ref, path: "plugin" },
        files: pluginFiles(),
      }],
    });
    const urls: string[] = [];
    vi.stubGlobal("fetch", async (url: string) => {
      urls.push(url);
      const path = url.split("/").pop() ?? "";
      const body = path === "plugin.json" ? "{}" : "export function activate() {}";
      return new Response(body, { status: 200 });
    });
    const files = await fetchPluginFiles(index.plugins[0]);
    expect(urls).toEqual([
      `https://raw.githubusercontent.com/DauphinDM/arc-nife/${ref}/plugin/plugin.json`,
      `https://raw.githubusercontent.com/DauphinDM/arc-nife/${ref}/plugin/main.js`,
    ]);
    expect(files.size).toBe(2);

    const tampered = parseMarketplaceIndex({
      schemaVersion: 2,
      plugins: [{
        ...pluginEntry,
        icon: undefined,
        source: { kind: "github", repository: "DauphinDM/arc-nife", ref, path: "plugin" },
        files: pluginFiles().map((file) => file.path === "main.js" ? { ...file, sha256: "0".repeat(64) } : file),
      }],
    });
    await expect(fetchPluginFiles(tampered.plugins[0])).rejects.toThrow(/Checksum mismatch/);
  });
});

describe("parseMarketplaceInstallLink", () => {
  it("parses plugin and theme IDs", () => {
    expect(parseMarketplaceInstallLink("arc://install/arc-nife")).toEqual({
      id: "arc-nife",
    });
    expect(
      parseMarketplaceInstallLink("arc://install/theme.midnight_1"),
    ).toEqual({ id: "theme.midnight_1" });
  });

  it("rejects malformed hosts, paths, and extra segments", () => {
    expect(parseMarketplaceInstallLink("arc://install")).toBeNull();
    expect(parseMarketplaceInstallLink("arc://install/")).toBeNull();
    expect(parseMarketplaceInstallLink("arc://install/arc-nife/")).toBeNull();
    expect(parseMarketplaceInstallLink("arc://install/arc-nife/extra")).toBeNull();
    expect(parseMarketplaceInstallLink("arc://other/arc-nife")).toBeNull();
    expect(parseMarketplaceInstallLink("arc:///arc-nife")).toBeNull();
    expect(parseMarketplaceInstallLink("arc://install/a")).toBeNull();
    expect(parseMarketplaceInstallLink("arc://install/UPPER")).toBeNull();
    expect(parseMarketplaceInstallLink("not a url")).toBeNull();
  });

  it("rejects queries, hashes, and wrong schemes", () => {
    expect(parseMarketplaceInstallLink("arc://install/arc-nife?x=1")).toBeNull();
    expect(parseMarketplaceInstallLink("arc://install/arc-nife?")).toBeNull();
    expect(parseMarketplaceInstallLink("arc://install/arc-nife#top")).toBeNull();
    expect(parseMarketplaceInstallLink("arc://install/arc-nife#")).toBeNull();
    expect(parseMarketplaceInstallLink("https://install/arc-nife")).toBeNull();
  });

  it("ignores unrelated arc links", () => {
    expect(parseMarketplaceInstallLink("arc://plugin/callback")).toBeNull();
  });
});

describe("extractThemeSwatches", () => {
  it("returns the four preview colors", () => {
    expect(extractThemeSwatches({
      colors: {
        background: "#0b0d10",
        keyword: "#9690df",
        string: "#df90c5",
        function: "#90d3df",
      },
    })).toEqual(["#0b0d10", "#9690df", "#df90c5", "#90d3df"]);
  });

  it("rejects missing or unsafe colors", () => {
    expect(extractThemeSwatches({
      colors: {
        background: "#0b0d10",
        keyword: "red",
        string: "#df90c5",
        function: "#90d3df",
      },
    })).toBeNull();
    expect(extractThemeSwatches({ colors: { background: "#0b0d10" } })).toBeNull();
    expect(extractThemeSwatches(null)).toBeNull();
  });
});
