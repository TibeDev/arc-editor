import { afterEach, describe, expect, it, vi } from "vitest";
import {
  getPluginFileIcons,
  registerPluginFileIcon,
  resolvePluginFileIcon,
  subscribePluginFileIcons,
} from "./fileIcons";

const disposables: (() => void)[] = [];

function register(input: Parameters<typeof registerPluginFileIcon>[0]) {
  const dispose = registerPluginFileIcon(input);
  disposables.push(dispose);
  return dispose;
}

afterEach(() => {
  while (disposables.length) disposables.pop()?.();
});

describe("plugin file icons", () => {
  it("matches extensions case-insensitively with or without a leading dot", () => {
    register({ pluginId: "test", extensions: [".NIFE"], svg: "<svg>nife</svg>" });
    expect(resolvePluginFileIcon("main.NIFE")).toBe("<svg>nife</svg>");
    expect(resolvePluginFileIcon("src/main.nife")).toBe("<svg>nife</svg>");
    expect(resolvePluginFileIcon("main.other")).toBeNull();
  });

  it("prefers an exact filename over an extension and lets newer rules win", () => {
    register({ pluginId: "test", extensions: ["nife"], svg: "<svg>extension</svg>" });
    register({ pluginId: "test", filenames: ["Nifefile"], svg: "<svg>filename</svg>" });
    register({ pluginId: "test", extensions: ["nife"], svg: "<svg>newer</svg>" });
    register({ pluginId: "test", filenames: ["nifefile"], svg: "<svg>newer-filename</svg>" });

    expect(resolvePluginFileIcon("Nifefile")).toBe("<svg>newer-filename</svg>");
    expect(resolvePluginFileIcon("other.nife")).toBe("<svg>newer</svg>");
  });

  it("notifies subscribers and removes a rule when disposed", () => {
    const listener = vi.fn();
    const unsubscribe = subscribePluginFileIcons(listener);
    const dispose = register({ pluginId: "test", extensions: ["nife"], svg: "<svg>nife</svg>" });
    expect(getPluginFileIcons()).toHaveLength(1);

    dispose();
    dispose();
    unsubscribe();

    expect(getPluginFileIcons()).toHaveLength(0);
    expect(resolvePluginFileIcon("main.nife")).toBeNull();
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it("requires at least one selector and an SVG", () => {
    expect(() => register({ pluginId: "test", svg: "<svg />" })).toThrow("at least one");
    expect(() => register({ pluginId: "test", extensions: ["nife"], svg: "" })).toThrow("SVG");
  });
});
