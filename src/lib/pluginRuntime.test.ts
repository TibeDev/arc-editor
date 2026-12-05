import { afterEach, describe, expect, it, vi } from "vitest";
import { teardownActivePlugin, type ActivePlugin } from "./pluginRuntime";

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
    const tick = vi.fn();
    active.timers.add(window.setInterval(tick, 10));
    const worker = { terminate: vi.fn() };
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
