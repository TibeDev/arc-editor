import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { readDir } from "@tauri-apps/plugin-fs";
import { makeTree } from "../../lib/files";
import { perfMark } from "../../lib/perf";
import type { DiskFile, TreeNode } from "../../lib/files";
import type { FsEvent } from "../types";
import { createStore } from "./store";
import type { Store } from "./store";

const READ_DIR_BATCH_SIZE = 16;

const unwatchPath = async (path: string) => {
  try {
    await invoke("unwatch_project", { root: path });
  } catch {
    // best effort
  }
};

export type WorkspaceState = {
  workspace: string;
  files: DiskFile[];
};

export function createWorkspaceStore({
  getShowHiddenFiles,
  setMessage,
  processFsEvents,
}: {
  getShowHiddenFiles: () => boolean;
  setMessage: (update: string | ((current: string) => string)) => void;
  processFsEvents: (events: FsEvent[]) => Promise<void>;
}) {
  const store: Store<WorkspaceState> = createStore<WorkspaceState>({
    workspace: "",
    files: [],
  });
  const watcherRoot = { current: "" };
  const activeWatchRoot = { current: "" };
  const watchGeneration = { current: 0 };
  const scanGeneration = { current: 0 };
  const scanningTree = { current: "" };
  const scannedTree = { current: "" };
  const allowedHiddenPaths = { current: new Set<string>() };
  const fsEventQueue = { current: [] as FsEvent[] };
  const fsApplyScheduled = { current: false };
  const cleanups: (() => void)[] = [];

  const refreshWorkspace = async (rootPath: string) => {
    const showHiddenFiles = getShowHiddenFiles();
    const generation = ++scanGeneration.current;
    const treeKey = `${rootPath}\u0000${showHiddenFiles}`;
    scanningTree.current = treeKey;
    const started = performance.now();
    perfMark("workspace_scan_start", { root: rootPath, showHiddenFiles });
    if (isTauri()) {
      try {
        const result = await invoke<{
          files: DiskFile[];
          hiddenGrants: { path: string; directory: boolean }[];
          reachedLimit: boolean;
        }>("workspace_scan_files", {
          root: rootPath,
          includeHidden: showHiddenFiles,
        });
        if (generation !== scanGeneration.current) return;
        const pendingGrants = result.hiddenGrants.filter(
          (grant) =>
            !allowedHiddenPaths.current.has(`${rootPath}:${grant.path}`),
        );
        if (pendingGrants.length) {
          await invoke("workspace_allow_hidden_paths", {
            root: rootPath,
            paths: pendingGrants,
          });
          if (generation !== scanGeneration.current) return;
          for (const grant of pendingGrants) {
            allowedHiddenPaths.current.add(`${rootPath}:${grant.path}`);
          }
        }
        scannedTree.current = treeKey;
        if (scanningTree.current === treeKey) scanningTree.current = "";
        store.setState({ files: result.files });
        perfMark("workspace_scan_end", {
          entries: result.files.length,
          ms: Math.round(performance.now() - started),
        });
        return;
      } catch (error) {
        void error;
      }
    }
    const collected: DiskFile[] = [];
    const ignored = new Set([
      "node_modules",
      ".git",
      "dist",
      "build",
      ".next",
      "target",
      "__pycache__",
      ".venv",
      "venv",
      ".cache",
    ]);
    const pending = [{ folder: rootPath, prefix: "" }];
    let pendingIndex = 0;
    while (
      generation === scanGeneration.current &&
      pendingIndex < pending.length &&
      collected.length < 5000
    ) {
      const batch = pending.slice(
        pendingIndex,
        pendingIndex + READ_DIR_BATCH_SIZE,
      );
      pendingIndex += batch.length;
      const contents = await Promise.all(
        batch.map(({ folder }) => readDir(folder)),
      );
      if (generation !== scanGeneration.current) return;
      const hiddenGrants: { path: string; directory: boolean }[] = [];
      for (let folderIndex = 0; folderIndex < batch.length; folderIndex += 1) {
        const folder = batch[folderIndex];
        for (const entry of contents[folderIndex]) {
          if (
            generation !== scanGeneration.current ||
            collected.length >= 5000
          )
            break;
          if (
            ignored.has(entry.name) ||
            (!showHiddenFiles && entry.name.startsWith("."))
          )
            continue;
          if (entry.name.startsWith(".")) {
            const hiddenPath = `${folder.folder}/${entry.name}`;
            const hiddenKey = `${rootPath}:${hiddenPath}`;
            if (!allowedHiddenPaths.current.has(hiddenKey)) {
              hiddenGrants.push({
                path: hiddenPath,
                directory: entry.isDirectory,
              });
            }
          }
          const relative = folder.prefix
            ? `${folder.prefix}/${entry.name}`
            : entry.name;
          if (entry.isDirectory) {
            collected.push({
              name: entry.name,
              path: relative,
              kind: "directory",
            });
            pending.push({
              folder: `${folder.folder}/${entry.name}`,
              prefix: relative,
            });
          } else {
            collected.push({
              name: entry.name,
              path: relative,
              kind: "file",
            });
          }
        }
      }
      if (hiddenGrants.length && generation === scanGeneration.current) {
        await invoke("workspace_allow_hidden_paths", {
          root: rootPath,
          paths: hiddenGrants,
        });
        if (generation !== scanGeneration.current) return;
        for (const grant of hiddenGrants) {
          allowedHiddenPaths.current.add(`${rootPath}:${grant.path}`);
        }
      }
    }
    if (generation === scanGeneration.current) {
      scannedTree.current = treeKey;
      if (scanningTree.current === treeKey) scanningTree.current = "";
      store.setState({ files: collected });
      perfMark("workspace_scan_end", {
        entries: collected.length,
        ms: Math.round(performance.now() - started),
      });
    }
  };

  const startWatcherListeners = () => {
    if (!isTauri() || cleanups.length) return;
    const unlistenAll = Promise.all([
      listen<FsEvent[]>("fs-changed", (event) => {
        for (const change of event.payload) fsEventQueue.current.push(change);
        if (fsApplyScheduled.current) return;
        fsApplyScheduled.current = true;
        const flush = () => {
          fsApplyScheduled.current = false;
          const events = fsEventQueue.current;
          fsEventQueue.current = [];
          if (!events.length) return;
          if (!watcherRoot.current) {
            fsEventQueue.current =
              events.length > 500 ? events.slice(-500) : events;
            fsApplyScheduled.current = true;
            window.setTimeout(flush, 120);
            return;
          }
          void processFsEvents(events);
        };
        window.requestAnimationFrame(flush);
      }),
      listen<string>("fs-watcher-error", (event) => {
        setMessage(event.payload);
      }),
    ]);
    cleanups.push(() => {
      void unlistenAll.then((unlisten) => unlisten.forEach((fn) => fn()));
    });
  };

  const syncWatcher = async (workspace: string) => {
    if (!isTauri()) return;
    const generation = ++watchGeneration.current;
    const previous = activeWatchRoot.current;
    if (previous) await unwatchPath(previous);
    if (!workspace) {
      watcherRoot.current = "";
      activeWatchRoot.current = "";
      return;
    }
    try {
      const watched = await invoke<string>("watch_project", { root: workspace });
      if (generation !== watchGeneration.current) return;
      watcherRoot.current = watched;
      activeWatchRoot.current = watched;
    } catch (error) {
      watcherRoot.current = "";
      activeWatchRoot.current = "";
      setMessage(`Live file updates unavailable: ${String(error)}`);
    }
  };

  const setWorkspace = (workspace: string) => {
    if (store.getState().workspace === workspace) return;
    store.setState({ workspace });
  };

  const setFiles = (update: DiskFile[] | ((current: DiskFile[]) => DiskFile[])) => {
    const current = store.getState().files;
    store.setState({
      files: typeof update === "function" ? update(current) : update,
    });
  };

  const getTree = (): TreeNode[] => makeTree(store.getState().files);

  return {
    ...store,
    watcherRoot,
    activeWatchRoot,
    watchGeneration,
    scanGeneration,
    scanningTree,
    scannedTree,
    allowedHiddenPaths,
    setWorkspace,
    setFiles,
    refreshWorkspace,
    getTree,
    startWatcherListeners,
    syncWatcher,
    cleanup() {
      for (const cleanup of cleanups) cleanup();
      cleanups.length = 0;
    },
  };
}

export type WorkspaceStore = ReturnType<typeof createWorkspaceStore>;
