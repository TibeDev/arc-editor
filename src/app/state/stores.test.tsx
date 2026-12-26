import { beforeEach, describe, expect, it, vi } from "vitest";

const fsMocks = vi.hoisted(() => ({
  exists: vi.fn(async () => false),
  mkdir: vi.fn(async () => undefined),
  open: vi.fn(async () => ({ close: vi.fn(async () => undefined) })),
  readDir: vi.fn(async () => []),
  readFile: vi.fn(async () => new Uint8Array()),
  readTextFile: vi.fn(async () => "hello"),
  remove: vi.fn(async () => undefined),
  rename: vi.fn(async () => undefined),
  stat: vi.fn(async () => ({ size: 5, isFile: true })),
  writeFile: vi.fn(async () => undefined),
  writeTextFile: vi.fn(async () => undefined),
}));
const invokeMock = vi.hoisted(() =>
  vi.fn(async (command: string) => {
    if (command === "workspace_access_allowed") return true;
    if (command === "workspace_read_file") return { size: 5, content: "hello" };
    return null;
  }),
);

vi.mock("@tauri-apps/api/core", () => ({
  invoke: invokeMock,
  isTauri: () => false,
}));
vi.mock("@tauri-apps/api/event", () => ({
  listen: vi.fn(async () => () => undefined),
}));
vi.mock("@tauri-apps/api/path", () => ({
  appDataDir: vi.fn(async () => "/tmp"),
  homeDir: vi.fn(async () => "/tmp"),
  join: vi.fn(async (...parts: string[]) => parts.join("/")),
}));
vi.mock("@tauri-apps/api/webview", () => ({
  getCurrentWebview: vi.fn(() => ({
    setZoom: vi.fn(async () => undefined),
    onDragDropEvent: vi.fn(async () => () => undefined),
  })),
}));
vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: vi.fn(() => ({
    setDecorations: vi.fn(async () => undefined),
  })),
}));
vi.mock("@tauri-apps/plugin-fs", () => fsMocks);
vi.mock("@tauri-apps/plugin-clipboard-manager", () => ({
  writeText: vi.fn(async () => undefined),
}));
vi.mock("@tauri-apps/plugin-opener", () => ({
  revealItemInDir: vi.fn(async () => undefined),
}));
vi.mock("../../lib/monaco", () => ({
  getModel: vi.fn(() => null),
  disposeModel: vi.fn(),
  trimModels: vi.fn(),
  getMonaco: vi.fn(),
  getOrCreateModel: vi.fn(),
  languageIdForPath: vi.fn(() => "plaintext"),
}));
vi.mock("../../lib/appThemes", () => ({
  deleteAppTheme: vi.fn(async () => undefined),
  loadAppThemes: vi.fn(async () => []),
  normalizeAppThemeDefinition: vi.fn((value: unknown) => value),
  saveAppTheme: vi.fn(async () => undefined),
  setAppThemeRegistry: vi.fn(),
  validateAppThemeCss: vi.fn(() => ({ ok: true })),
}));

import { createAppStores } from "./appStores";
import type { DiskFile } from "../../lib/files";
import { createPreferencesStore } from "./preferencesStore";
import { createShellStore } from "./shellStore";
import { createTerminalStore } from "./terminalStore";

const file: DiskFile = {
  kind: "file",
  path: "src/a.txt",
  name: "a.txt",
};

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  fsMocks.stat.mockResolvedValue({ size: 5, isFile: true });
  fsMocks.readTextFile.mockResolvedValue("hello");
  fsMocks.open.mockResolvedValue({ close: vi.fn(async () => undefined) });
  invokeMock.mockImplementation(async (command: string) => {
    if (command === "workspace_access_allowed") return true;
    if (command === "workspace_read_file") return { size: 5, content: "hello" };
    return null;
  });
});

describe("app stores", () => {
  it("opens, saves, and closes an editor file", async () => {
    const stores = createAppStores();
    stores.workspace.setWorkspace("/ws");
    await stores.editor.openFile(file);
    expect(stores.editor.getState().openFiles).toHaveLength(1);
    expect(stores.editor.getState().contents.get(file.path)).toBe("hello");
    stores.editor.updateFile(file.path, "changed", true);
    expect(stores.editor.getState().openFiles[0].dirty).toBe(true);
    await expect(stores.editor.saveFile(file.path)).resolves.toBe(true);
    expect(invokeMock).toHaveBeenCalledWith("workspace_save_file", {
      path: "/ws/src/a.txt",
      content: "changed",
    });
    expect(stores.editor.getState().openFiles[0].dirty).toBe(false);
    await stores.editor.closeTab(stores.editor.getState().activeGroupId, file.path);
    expect(stores.editor.getState().openFiles).toHaveLength(0);
  });

  it("shows the tab before file content finishes loading", async () => {
    const stores = createAppStores();
    stores.workspace.setWorkspace("/ws");
    let resolveRead: ((value: { size: number; content: string }) => void) | undefined;
    invokeMock.mockImplementation(async (command: string) => {
      if (command === "workspace_access_allowed") return true as const;
      if (command === "workspace_read_file") {
        return new Promise<{ size: number; content: string }>((resolve) => {
          resolveRead = resolve;
        });
      }
      return null;
    });
    const opening = stores.editor.openFile(file);
    expect(stores.editor.getState().openFiles.map((entry) => entry.path)).toEqual([
      file.path,
    ]);
    expect(stores.editor.getState().groups[0].tabs).toContain(file.path);
    expect(stores.editor.getState().contents.has(file.path)).toBe(false);
    resolveRead?.({ size: 5, content: "hello" });
    await opening;
    expect(stores.editor.getState().contents.get(file.path)).toBe("hello");
    expect(stores.editor.getState().openFiles[0].revision).toBe(1);
  });

  it("restores a saved editor layout", async () => {
    const stores = createAppStores();
    localStorage.setItem(
      "arc.editorSession:/ws",
      JSON.stringify({
        version: 1,
        groups: [{ id: "group-1", activePath: "src/a.txt", tabs: ["src/a.txt"] }],
        layout: { type: "group", groupId: "group-1" },
        activeGroupId: "group-1",
      }),
    );
    await stores.editor.restoreWorkspaceSession("/ws");
    expect(stores.editor.getState().openFiles.map((entry) => entry.path)).toEqual([
      "src/a.txt",
    ]);
    expect(stores.editor.getState().groups[0].activePath).toBe("src/a.txt");
    expect(stores.editor.getState().contents.get("src/a.txt")).toBe("hello");
  });

  it("switches workspaces, closing terminals and resetting editor state", async () => {
    const stores = createAppStores();
    stores.workspace.setWorkspace("/ws1");
    await stores.editor.openFile(file);
    await stores.orchestrator.openWorkspaceAtPath("/ws2");
    expect(stores.workspace.getState().workspace).toBe("/ws2");
    expect(stores.editor.getState().openFiles).toHaveLength(0);
    expect(localStorage.getItem("arc.lastWorkspace")).toBe("/ws2");
  });

  it("creates a file in the file tree and opens it", async () => {
    const stores = createAppStores();
    stores.workspace.setWorkspace("/ws");
    stores.fileTree.setSelectedDirectory("src");
    await stores.fileTree.createFile("new.txt");
    expect(fsMocks.open).toHaveBeenCalledWith("/ws/src/new.txt", {
      write: true,
      create: true,
      createNew: true,
    });
    expect(stores.fileTree.getState().selectedPath).toBe("src/new.txt");
    expect(stores.editor.getState().openFiles[0].path).toBe("src/new.txt");
  });

  it("manages preview tab lifecycle", () => {
    const editor = createAppStores().editor;
    const terminals = createTerminalStore({
      getWorkspace: () => "/ws",
      getActiveGroupId: () => editor.getState().activeGroupId,
      getGroups: () => editor.getState().groups,
      showTab: editor.showTab,
      createSplitGroup: editor.createSplitGroup,
      emitEvent: vi.fn(),
      setMessage: vi.fn(),
    });
    terminals.openPreview("http://first.test");
    const preview = terminals.getState().previews[0];
    expect(preview.tabs).toHaveLength(1);
    terminals.addPreviewTab(preview.key, "http://second.test");
    expect(terminals.getState().previews[0].tabs).toHaveLength(2);
    const second = terminals.getState().previews[0].tabs[1];
    terminals.activatePreviewTab(preview.key, second.id);
    expect(terminals.getState().previews[0].activeId).toBe(second.id);
    terminals.updatePreview(preview.key, second.id, { title: "Second" });
    expect(terminals.getState().previews[0].tabs[1].title).toBe("Second");
    terminals.closePreviewTab(preview.key, second.id);
    expect(terminals.getState().previews[0].tabs).toHaveLength(1);
    terminals.removePreview(preview.key);
    expect(terminals.getState().previews).toHaveLength(0);
  });

  it("updates settings and theme preview state", () => {
    const shell = createShellStore();
    const preferences = createPreferencesStore(shell);
    preferences.updateSettings({ fontSize: 21, titleBarEnabled: false });
    expect(preferences.getState().settings.fontSize).toBe(21);
    expect(preferences.getState().settings.titleBarEnabled).toBe(false);
    const [theme] = preferences.getState().themes;
    preferences.setThemePreview(theme);
    expect(preferences.getState().themePreview?.id).toBe(theme.id);
    preferences.setThemePreview(null);
    expect(preferences.getState().themePreview).toBeNull();
  });

  it("persists machine-local screen preferences and screen changes", () => {
    const shell = createShellStore();
    expect(shell.getState().screen).toBe("editor");
    shell.setScreen("agents");
    expect(shell.getState().screen).toBe("agents");
    expect(shell.getState().lastScreen).toBe("agents");
    shell.toggleScreen();
    expect(shell.getState().screen).toBe("editor");
    shell.setStartupScreen("last");
    shell.setScreen("agents");
    const reloaded = createShellStore();
    expect(reloaded.getState().startupScreen).toBe("last");
    expect(reloaded.getState().lastScreen).toBe("agents");
    expect(reloaded.getState().screen).toBe("agents");
    reloaded.chooseStartupScreen("editor");
    expect(reloaded.getState().startupScreen).toBe("editor");
    expect(reloaded.getState().lastScreen).toBe("editor");
    expect(reloaded.getState().screen).toBe("editor");
    expect(JSON.parse(localStorage.getItem("arc.machine-preferences") ?? "null")).toEqual({
      version: 1,
      startupScreen: "editor",
      lastScreen: "editor",
    });
  });

  it("routes Agents actions and editor surface actions to matching screens", async () => {
    const stores = createAppStores();
    stores.shell.setScreen("editor");
    stores.orchestrator.openAgentsPanel();
    expect(stores.shell.getState().screen).toBe("agents");
    stores.orchestrator.openIssuesPanel();
    expect(stores.shell.getState().screen).toBe("editor");

    stores.shell.setScreen("agents");
    stores.workspace.setWorkspace("/ws");
    await stores.orchestrator.openWorkspaceAtPath("/ws");
    expect(stores.shell.getState().screen).toBe("editor");

    stores.shell.setScreen("agents");
    const blocked = createAppStores();
    blocked.shell.setScreen("agents");
    blocked.editor.saveDirtyRef.current = async () => false;
    await blocked.orchestrator.openWorkspaceAtPath("/other");
    expect(blocked.shell.getState().screen).toBe("agents");
    expect(blocked.workspace.getState().workspace).toBe("");

    stores.shell.setScreen("agents");
    stores.workspace.setWorkspace("/ws");
    await stores.editor.openFile(file);
    expect(stores.shell.getState().screen).toBe("editor");
  });

  it("migrates a restored active Agents tab to the Agents screen and drops the tab", async () => {
    const stores = createAppStores();
    localStorage.setItem(
      "arc.editorSession:/ws",
      JSON.stringify({
        version: 1,
        groups: [
          { id: "group-1", activePath: "src/a.txt", tabs: ["src/a.txt"] },
          { id: "group-2", activePath: "internal:agents", tabs: ["internal:agents"] },
        ],
        layout: {
          type: "split",
          id: "split-1",
          direction: "vertical",
          ratio: 0.5,
          first: { type: "group", groupId: "group-1" },
          second: { type: "group", groupId: "group-2" },
        },
        activeGroupId: "group-2",
      }),
    );
    await stores.editor.restoreWorkspaceSession("/ws");
    expect(stores.shell.getState().screen).toBe("agents");
    expect(stores.editor.getState().groups.map((group) => group.tabs)).toEqual([
      ["src/a.txt"],
    ]);
    expect(stores.editor.getState().groups[0].activePath).toBe("src/a.txt");
    const saved = localStorage.getItem("arc.editorSession:/ws") ?? "";
    expect(saved).not.toContain("internal:agents");
  });

  it("drops an inactive Agents tab from a restored session without switching screens", async () => {
    const stores = createAppStores();
    localStorage.setItem(
      "arc.editorSession:/ws",
      JSON.stringify({
        version: 1,
        groups: [
          { id: "group-1", activePath: "src/a.txt", tabs: ["src/a.txt", "internal:agents"] },
        ],
        layout: { type: "group", groupId: "group-1" },
        activeGroupId: "group-1",
      }),
    );
    await stores.editor.restoreWorkspaceSession("/ws");
    expect(stores.shell.getState().screen).toBe("editor");
    expect(stores.editor.getState().groups[0].tabs).toEqual(["src/a.txt"]);
    expect(localStorage.getItem("arc.editorSession:/ws")).not.toContain("internal:agents");
  });
});
