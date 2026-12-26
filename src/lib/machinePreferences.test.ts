import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_MACHINE_PREFERENCES,
  loadMachinePreferences,
  MACHINE_PREFERENCES_KEY,
  normalizeMachinePreferences,
  parseMachinePreferences,
  resolveStartupScreen,
  saveMachinePreferences,
} from "./machinePreferences";
import { DEFAULT_SETTINGS } from "./settings";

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

describe("machine preferences", () => {
  it("defaults to the editor when storage is missing or invalid", () => {
    expect(loadMachinePreferences()).toEqual(DEFAULT_MACHINE_PREFERENCES);
    storage.set(MACHINE_PREFERENCES_KEY, "{not json");
    expect(loadMachinePreferences()).toEqual(DEFAULT_MACHINE_PREFERENCES);
    expect(parseMachinePreferences("[]")).toEqual(DEFAULT_MACHINE_PREFERENCES);
  });

  it("falls back per field for unknown values", () => {
    expect(
      normalizeMachinePreferences({
        startupScreen: "agents",
        lastScreen: "bogus",
      }),
    ).toEqual({ startupScreen: "agents", lastScreen: "editor" });
    expect(
      normalizeMachinePreferences({
        startupScreen: "never",
        lastScreen: "agents",
      }),
    ).toEqual({ startupScreen: "editor", lastScreen: "agents" });
  });

  it("round-trips validated preferences with a versioned key", () => {
    saveMachinePreferences({ startupScreen: "last", lastScreen: "agents" });
    expect(JSON.parse(storage.get(MACHINE_PREFERENCES_KEY) ?? "null")).toEqual({
      version: 1,
      startupScreen: "last",
      lastScreen: "agents",
    });
    expect(loadMachinePreferences()).toEqual({
      startupScreen: "last",
      lastScreen: "agents",
    });
  });

  it("resolves fixed and last-used startup screens", () => {
    expect(resolveStartupScreen({ startupScreen: "editor", lastScreen: "agents" })).toBe("editor");
    expect(resolveStartupScreen({ startupScreen: "agents", lastScreen: "editor" })).toBe("agents");
    expect(resolveStartupScreen({ startupScreen: "last", lastScreen: "agents" })).toBe("agents");
  });

  it("stays outside AppSettings so profile sync cannot overwrite it", () => {
    expect("startupScreen" in DEFAULT_SETTINGS).toBe(false);
    expect("lastScreen" in DEFAULT_SETTINGS).toBe(false);
  });
});
