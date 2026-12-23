import { afterEach, describe, expect, it, vi } from "vitest";
import { isLive, subscribeHostHandler, track } from "./plugin/api";
import { describeSettings, mcpScopeFromUrl, normalizeDebugAdapterDescriptor, registerDebugAdapter, resolveDebugAdapter, teardownActivePlugin } from './pluginRuntime';
import type { ActivePlugin, PluginAppSnapshot, PluginDebugAdapterDescriptor } from './pluginRuntime';
import { DEFAULT_SETTINGS, DEFAULT_THEME } from './settings';

function activePlugin(): ActivePlugin {
  return {
    source: "",
    url: "blob:plugin",
    active: true,
    disposables: [],
    deactivateHandlers: [],
    shutdownHandlers: [],
    timers: new Set(),
    workers: new Set(),
    contexts: new Map(),
  };
}

describe("teardownActivePlugin", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("stops timers, workers and handlers", () => {
    vi.useFakeTimers();
    vi.stubGlobal("window", globalThis);
    const revoke = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
    const active = activePlugin();
    active.moduleUrls = ["blob:helper"];
    const tick = vi.fn();
    active.timers.add(window.setInterval(tick, 10));
    const worker = { terminate: vi.fn() };
    // eslint-disable-next-line quality/no-chained-type-assertions -- Test double for a plugin worker.
    active.workers.add(worker as unknown as Worker);
    const deactivate = vi.fn();
    const shutdown = vi.fn();
    const dispose = vi.fn(() => { throw new Error("plugin bug"); });
    const cleanup = vi.fn();
    active.deactivateHandlers.push(deactivate);
    active.shutdownHandlers.push(shutdown);
    active.disposables.push(dispose);
    active.cleanup = cleanup;

    teardownActivePlugin(active, { shutdown: false });
    vi.advanceTimersByTime(50);

    expect(active.active).toBe(false);
    expect(tick).not.toHaveBeenCalled();
    expect(active.timers.size).toBe(0);
    expect(worker.terminate).toHaveBeenCalled();
    expect(active.workers.size).toBe(0);
    expect(deactivate).toHaveBeenCalled();
    expect(shutdown).not.toHaveBeenCalled();
    expect(dispose).toHaveBeenCalled();
    expect(cleanup).toHaveBeenCalled();
    expect(revoke).toHaveBeenCalledWith("blob:plugin");
    expect(revoke).toHaveBeenCalledWith("blob:helper");
  });

  it("runs shutdown handlers on app shutdown", () => {
    vi.stubGlobal("window", globalThis);
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
    const active = activePlugin();
    const shutdown = vi.fn();
    active.shutdownHandlers.push(shutdown);
    teardownActivePlugin(active, { shutdown: true });
    expect(shutdown).toHaveBeenCalled();
  });
});

describe("plugin activation seams", () => {
  it("a fake activation leaves no timers, disposables or contributions after disable", () => {
    vi.useFakeTimers();
    vi.stubGlobal("window", globalThis);
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
    const active = activePlugin();
    const contributions = new Set<string>();
    const disposeContributions = () => contributions.clear();

    contributions.add("toolbar:run");
    active.timers.add(window.setInterval(() => undefined, 10));
    track(active, disposeContributions);

    teardownActivePlugin(active, { shutdown: false });
    vi.advanceTimersByTime(50);

    expect(active.timers.size).toBe(0);
    expect(active.disposables).toHaveLength(1);
    expect(contributions.size).toBe(0);
    expect(isLive(active)).toBe(false);
  });

  it("isLive rejects a replaced activation", () => {
    const stale = activePlugin();
    const current = activePlugin();
    expect(isLive(stale, current)).toBe(false);
    expect(isLive(current, current)).toBe(true);
    teardownActivePlugin(stale, { shutdown: false });
    expect(isLive(stale)).toBe(false);
  });

  it("removes MCP host handlers with the activation", () => {
    vi.stubGlobal("window", globalThis);
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
    const active = activePlugin();
    const handlers = new Set<(request: unknown) => unknown>();
    subscribeHostHandler(handlers, () => undefined, active);
    expect(handlers.size).toBe(1);
    teardownActivePlugin(active, { shutdown: false });
    expect(handlers.size).toBe(0);
  });
});

describe("mcpScopeFromUrl", () => {
  it("reads the plugin scope from the request path", () => {
    expect(mcpScopeFromUrl("/mcp/plugin/arc-assistant")).toBe("arc-assistant");
    expect(mcpScopeFromUrl("/mcp/plugin/arc-assistant/?x=1")).toBe("arc-assistant");
    expect(mcpScopeFromUrl("/mcp")).toBeUndefined();
    expect(mcpScopeFromUrl("/mcp/plugin/a/b")).toBeUndefined();
  });
});

describe("normalizeDebugAdapterDescriptor", () => {
  it("accepts DAP and node-inspector descriptors", () => {
    expect(normalizeDebugAdapterDescriptor("node", { protocol: "node-inspector", label: "Node.js", extensions: [".js"] })).toEqual({
      protocol: "node-inspector",
      label: "Node.js",
      extensions: [".js"],
    });
    expect(normalizeDebugAdapterDescriptor("custom", { command: "dap", args: ["--stdio"], env: { A: "1" } })).toEqual({
      protocol: "dap",
      command: "dap",
      args: ["--stdio"],
      env: { A: "1" },
    });
  });

  it("rejects missing commands and invalid fields", () => {
    expect(() => normalizeDebugAdapterDescriptor("custom", {})).toThrow("needs a command");
    expect(() => normalizeDebugAdapterDescriptor("custom", { protocol: "unknown", command: "x" })).toThrow("unsupported protocol");
    expect(() => normalizeDebugAdapterDescriptor("custom", { command: "x", args: [1] })).toThrow("array of strings");
    expect(() => normalizeDebugAdapterDescriptor("custom", { command: "x", env: { A: 1 } })).toThrow("string values");
    expect(() => normalizeDebugAdapterDescriptor("custom", { command: "x", extensions: [true] })).toThrow("array of strings");
  });
});

describe("debug adapter registry", () => {
  it("resolves a synchronous adapter immediately after registration", async () => {
    const registration = registerDebugAdapter("plugin-sync", "sync-type", () => ({
      protocol: "node-inspector",
      label: "Node.js",
    }));
    expect(registration.descriptor).toEqual({ protocol: "node-inspector", label: "Node.js" });
    await expect(resolveDebugAdapter("sync-type")).resolves.toEqual({
      protocol: "node-inspector",
      label: "Node.js",
    });
    registration.dispose();
  });

  it("waits for an async adapter factory before resolving", async () => {
    let resolveFactory!: (descriptor: PluginDebugAdapterDescriptor) => void;
    const pendingFactory = new Promise<PluginDebugAdapterDescriptor>((resolve) => {
      resolveFactory = resolve;
    });
    const registration = registerDebugAdapter("plugin-async", "async-type", () => pendingFactory);
    expect(registration.descriptor).toBeUndefined();
    const started = resolveDebugAdapter("async-type");
    resolveFactory({ command: "adapter", args: ["--stdio"] });
    await expect(started).resolves.toEqual({ protocol: "dap", command: "adapter", args: ["--stdio"] });
    registration.dispose();
  });

  it("fails after dispose and does not re-register an in-flight factory", async () => {
    let resolveFactory!: (descriptor: PluginDebugAdapterDescriptor) => void;
    const pendingFactory = new Promise<PluginDebugAdapterDescriptor>((resolve) => {
      resolveFactory = resolve;
    });
    const registration = registerDebugAdapter("plugin-dispose", "disposed-type", () => pendingFactory);
    const started = resolveDebugAdapter("disposed-type");
    registration.dispose();
    resolveFactory({ command: "adapter" });
    await expect(started).rejects.toThrow("No debug adapter registered for type: disposed-type");
    await expect(resolveDebugAdapter("disposed-type")).rejects.toThrow("No debug adapter registered for type: disposed-type");
  });
});

describe("describeSettings", () => {
  const host = {
    getAppState: (): PluginAppSnapshot => ({
      workspace: "",
      activeFile: "",
      openFiles: [],
      terminals: [],
      settings: { ...DEFAULT_SETTINGS, wordWrap: true },
      theme: DEFAULT_THEME,
    }),
    getThemes: () => [{ id: "dark", name: "Dark" }],
    getAppThemes: () => [{ id: "arc", name: "Arc" }],
  };

  it("labels settings with their current values", () => {
    const wordWrap = describeSettings(host).find((entry) => entry.id === "wordWrap");
    expect(wordWrap).toMatchObject({ label: expect.any(String), section: expect.any(String), value: true });
  });

  it("lists theme choices", () => {
    const described = describeSettings(host);
    expect(described.find((entry) => entry.id === "selectedTheme")?.options).toEqual([{ id: "dark", name: "Dark" }]);
    expect(described.find((entry) => entry.id === "appTheme")?.options).toEqual([{ id: "arc", name: "Arc" }]);
  });
});
