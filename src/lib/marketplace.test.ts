import { createHash } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  extractThemeColors,
  extractThemeSwatches,
  fetchMarketplaceReadme,
  fetchPluginFiles,
  fetchThemeColors,
  marketplaceFileUrl,
  marketplaceRawBase,
  marketplaceTreeBase,
  parseMarketplaceIndex,
  parseMarketplaceInstallLink,
  resolveMarketplaceUrl,
  safeGithubRepositoryUrl,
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

describe("theme colors", () => {
  const palette = {
    background: "#0b0d10",
    editor: "#101216",
    sidebar: "#14171c",
    border: "#2a2f38",
    text: "#e6e9ef",
    keyword: "#9690df",
    string: "#df90c5",
    function: "#90d3df",
    number: "#e6a17a",
    type: "#8fd3a0",
    comment: "#6f7785",
    accent: "#ffb86c",
  };

  const themeEntryBase = {
    type: "theme",
    name: "Palette",
    version: "1.0.0",
    description: "Palette theme.",
  };

  function themeEntry(id: string, content: string) {
    return parseMarketplaceIndex({
      schemaVersion: 2,
      plugins: [{
        ...themeEntryBase,
        id,
        source: { kind: "marketplace", path: `themes/${id}` },
        files: [{
          path: "theme.json",
          size: Buffer.byteLength(content),
          sha256: sha256(content),
        }],
      }],
    }).plugins[0];
  }

  it("reads all twelve website palette keys with safe hex validation and fallbacks", () => {
    expect(extractThemeColors({ colors: palette })).toEqual(palette);
    expect(extractThemeColors({
      colors: { ...palette, editor: "red", accent: "#12", comment: "#12" },
    })).toEqual({
      ...palette,
      editor: "#1a1512",
      accent: "#e6c07b",
      comment: "#937f67",
    });
    expect(extractThemeColors({ colors: {} })).toEqual({
      background: "#1c1714",
      editor: "#1a1512",
      sidebar: "#211a16",
      border: "#3a2e26",
      text: "#ece2d4",
      keyword: "#e0a45c",
      string: "#a8b56a",
      function: "#e6c07b",
      number: "#d47a5a",
      type: "#c9a06a",
      comment: "#937f67",
      accent: "#e6c07b",
    });
    expect(extractThemeColors(null)).toEqual(extractThemeColors({ colors: {} }));
  });

  it("fetches verified theme.json once per id and checksum", async () => {
    const content = JSON.stringify({ colors: palette });
    const entry = themeEntry("colors-cache", content);
    const fetchMock = vi.fn(async () => new Response(content, { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const first = await fetchThemeColors(entry);
    const second = await fetchThemeColors(entry);
    expect(first).toEqual(palette);
    expect(second).toEqual(first);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("falls back to website colors when theme.json is invalid", async () => {
    const content = "not json";
    const entry = themeEntry("colors-invalid", content);
    vi.stubGlobal("fetch", async () => new Response(content, { status: 200 }));
    expect(await fetchThemeColors(entry)).toEqual(extractThemeColors(null));
  });
});

describe("marketplace source URLs", () => {
  it("builds raw and tree bases for marketplace and pinned GitHub entries", () => {
    const ref = "dacbead12a9dbf0e078ac51137d44543a108b6aa";
    const index = parseMarketplaceIndex({
      schemaVersion: 2,
      plugins: [
        {
          ...pluginEntry,
          icon: undefined,
          source: { kind: "marketplace", path: "plugins/arc-nife" },
          files: pluginFiles(),
        },
        {
          ...pluginEntry,
          id: "github-plugin",
          icon: undefined,
          source: { kind: "github", repository: "DauphinDM/arc-nife", ref, path: "plugin" },
          files: pluginFiles(),
        },
        {
          ...pluginEntry,
          id: "github-root",
          icon: undefined,
          source: { kind: "github", repository: "DauphinDM/arc-nife", ref },
          files: pluginFiles(),
        },
      ],
    });
    expect(marketplaceRawBase(index.plugins[0])).toBe(
      "https://raw.githubusercontent.com/TibeDev/arc-marketplace/main/plugins/arc-nife/",
    );
    expect(marketplaceTreeBase(index.plugins[0])).toBe(
      "https://github.com/TibeDev/arc-marketplace/tree/main/plugins/arc-nife/",
    );
    expect(marketplaceRawBase(index.plugins[1])).toBe(
      `https://raw.githubusercontent.com/DauphinDM/arc-nife/${ref}/plugin/`,
    );
    expect(marketplaceRawBase(index.plugins[2])).toBe(
      `https://raw.githubusercontent.com/DauphinDM/arc-nife/${ref}/`,
    );
  });

  it("rejects unsafe or non-http markdown URLs", () => {
    expect(resolveMarketplaceUrl("docs/setup.md", "https://raw.githubusercontent.com/o/r/ref/")).toBe(
      "https://raw.githubusercontent.com/o/r/ref/docs/setup.md",
    );
    expect(resolveMarketplaceUrl("javascript:alert(1)", "https://github.com/o/r")).toBeNull();
    expect(resolveMarketplaceUrl("data:text/html,hi", "https://github.com/o/r")).toBeNull();
    expect(resolveMarketplaceUrl("   ", "https://github.com/o/r")).toBeNull();
    expect(resolveMarketplaceUrl("https://arc.example/docs", "https://github.com/o/r")).toBe(
      "https://arc.example/docs",
    );
  });

  it("accepts only https GitHub repository URLs for source links", () => {
    expect(safeGithubRepositoryUrl("https://github.com/DauphinDM/arc-nife")).toBe(
      "https://github.com/DauphinDM/arc-nife",
    );
    expect(safeGithubRepositoryUrl("https://github.com/DauphinDM/arc-nife.git/")).toBe(
      "https://github.com/DauphinDM/arc-nife",
    );
    expect(safeGithubRepositoryUrl("http://github.com/DauphinDM/arc-nife")).toBeNull();
    expect(safeGithubRepositoryUrl("javascript:alert(1)")).toBeNull();
    expect(safeGithubRepositoryUrl("https://gitlab.com/DauphinDM/arc-nife")).toBeNull();
    expect(safeGithubRepositoryUrl("https://github.com/DauphinDM/arc-nife/tree/main")).toBeNull();
    expect(safeGithubRepositoryUrl("https://github.com/DauphinDM")).toBeNull();
    expect(safeGithubRepositoryUrl(undefined)).toBeNull();
  });
});

describe("fetchMarketplaceReadme", () => {
  const ref = "dacbead12a9dbf0e078ac51137d44543a108b6aa";

  function readmeEntry() {
    return parseMarketplaceIndex({
      schemaVersion: 2,
      plugins: [
        {
          ...pluginEntry,
          icon: undefined,
          source: { kind: "marketplace", path: "plugins/arc-nife" },
          files: pluginFiles(),
        },
        {
          ...pluginEntry,
          id: "github-plugin",
          icon: undefined,
          source: { kind: "github", repository: "DauphinDM/arc-nife", ref, path: "plugin" },
          files: pluginFiles(),
        },
        {
          ...themeEntry,
          source: { kind: "marketplace", path: "themes/coffee" },
        },
      ],
    }).plugins;
  }

  it("fetches README.md from the marketplace and pinned GitHub source bases", async () => {
    const [marketplacePlugin, githubPlugin] = readmeEntry();
    const urls: string[] = [];
    vi.stubGlobal("fetch", async (url: string) => {
      urls.push(url);
      return new Response("# Arc Assistant\n\nDocs here.", { status: 200 });
    });
    const marketplaceReadme = await fetchMarketplaceReadme(marketplacePlugin);
    expect(urls).toEqual([
      "https://raw.githubusercontent.com/TibeDev/arc-marketplace/main/plugins/arc-nife/README.md",
    ]);
    expect(marketplaceReadme?.text).toContain("# Arc Assistant");
    expect(marketplaceReadme?.rawBase).toBe(
      "https://raw.githubusercontent.com/TibeDev/arc-marketplace/main/plugins/arc-nife/",
    );
    expect(marketplaceReadme?.treeBase).toBe(
      "https://github.com/TibeDev/arc-marketplace/tree/main/plugins/arc-nife/",
    );

    urls.length = 0;
    const githubReadme = await fetchMarketplaceReadme(githubPlugin);
    expect(urls).toEqual([
      `https://raw.githubusercontent.com/DauphinDM/arc-nife/${ref}/plugin/README.md`,
    ]);
    expect(githubReadme?.rawBase).toBe(
      `https://raw.githubusercontent.com/DauphinDM/arc-nife/${ref}/plugin/`,
    );
  });

  it("falls back to the GitHub repository root README when the subfolder has none", async () => {
    const [, githubPlugin] = readmeEntry();
    const urls: string[] = [];
    vi.stubGlobal("fetch", async (url: string) => {
      urls.push(url);
      if (url.includes("/plugin/README.md")) return new Response("", { status: 404 });
      return new Response("# Root readme", { status: 200 });
    });
    const readme = await fetchMarketplaceReadme(githubPlugin);
    expect(urls).toEqual([
      `https://raw.githubusercontent.com/DauphinDM/arc-nife/${ref}/plugin/README.md`,
      `https://raw.githubusercontent.com/DauphinDM/arc-nife/${ref}/README.md`,
    ]);
    expect(readme?.text).toBe("# Root readme");
    expect(readme?.rawBase).toBe(`https://raw.githubusercontent.com/DauphinDM/arc-nife/${ref}/`);
  });

  it("returns null for missing READMEs and non-plugin entries", async () => {
    const [marketplacePlugin, , theme] = readmeEntry();
    vi.stubGlobal("fetch", async () => new Response("", { status: 404 }));
    await expect(fetchMarketplaceReadme(marketplacePlugin)).resolves.toBeNull();
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    await expect(fetchMarketplaceReadme(theme)).resolves.toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects network errors, server errors, and oversized READMEs", async () => {
    const [marketplacePlugin] = readmeEntry();
    vi.stubGlobal("fetch", async () => { throw new Error("offline"); });
    await expect(fetchMarketplaceReadme(marketplacePlugin)).rejects.toThrow("offline");
    vi.stubGlobal("fetch", async () => new Response("nope", { status: 500 }));
    await expect(fetchMarketplaceReadme(marketplacePlugin)).rejects.toThrow(/status 500/);
    vi.stubGlobal("fetch", async () => new Response("x".repeat(512 * 1024 + 1), { status: 200 }));
    await expect(fetchMarketplaceReadme(marketplacePlugin)).rejects.toThrow(/512 KiB/);
  });
});
