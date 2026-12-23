import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { readDir } from "@tauri-apps/plugin-fs";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { makeTree } from "../../lib/files";
import type { DiskFile } from "../../lib/files";
import type { FsEvent } from "../types";

const READ_DIR_BATCH_SIZE = 16;

export function useWorkspaceFiles({
  showHiddenFiles,
  processFsEventsRef,
  setMessage,
}: {
  showHiddenFiles: boolean;
  processFsEventsRef: React.MutableRefObject<
    (events: FsEvent[]) => Promise<void>
  >;
  setMessage: (update: string | ((current: string) => string)) => void;
}) {
  const [workspace, setWorkspace] = useState("");
  const [files, setFiles] = useState<DiskFile[]>([]);
  const watcherRoot = useRef("");
  const activeWatchRoot = useRef("");
  const watchGeneration = useRef(0);
  const fsEventQueue = useRef<FsEvent[]>([]);
  const fsApplyScheduled = useRef(false);
  const scanGeneration = useRef(0);
  const scannedTree = useRef("");
  const allowedHiddenPaths = useRef(new Set<string>());
  const tree = useMemo(() => makeTree(files), [files]);

  const refreshWorkspace = useCallback(
    async (rootPath: string) => {
      const generation = ++scanGeneration.current;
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
        for (
          let folderIndex = 0;
          folderIndex < batch.length;
          folderIndex += 1
        ) {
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
        scannedTree.current = `${rootPath}\u0000${showHiddenFiles}`;
        setFiles(collected);
      }
    },
    [showHiddenFiles],
  );

  useEffect(() => {
    if (!isTauri()) return;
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
          void processFsEventsRef.current(events);
        };
        window.requestAnimationFrame(flush);
      }),
      listen<string>("fs-watcher-error", (event) => {
        setMessage(event.payload);
      }),
    ]);
    return () => {
      void unlistenAll.then((unlisten) => unlisten.forEach((fn) => fn()));
    };
  }, [processFsEventsRef, setMessage]);

  useEffect(() => {
    if (!isTauri()) return;
    const generation = ++watchGeneration.current;
    let cancelled = false;
    const unwatchPath = async (path: string) => {
      try {
        await invoke("unwatch_project", { root: path });
      } catch {
        // best effort
      }
    };
    void (async () => {
      const previous = activeWatchRoot.current;
      if (previous) await unwatchPath(previous);
      if (!workspace) {
        watcherRoot.current = "";
        activeWatchRoot.current = "";
        return;
      }
      try {
        const watched = await invoke<string>("watch_project", {
          root: workspace,
        });
        if (cancelled || generation !== watchGeneration.current) {
          return;
        }
        watcherRoot.current = watched;
        activeWatchRoot.current = watched;
      } catch (error) {
        if (cancelled) return;
        watcherRoot.current = "";
        activeWatchRoot.current = "";
        setMessage(`Live file updates unavailable: ${String(error)}`);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [setMessage, workspace]);

  useEffect(() => {
    if (!isTauri() || !workspace) return;
    const rescan = () => {
      if (document.visibilityState !== "visible") return;
      if (watcherRoot.current) return;
      void refreshWorkspace(workspace);
    };
    window.addEventListener("focus", rescan);
    document.addEventListener("visibilitychange", rescan);
    return () => {
      window.removeEventListener("focus", rescan);
      document.removeEventListener("visibilitychange", rescan);
    };
  }, [refreshWorkspace, workspace]);

  useEffect(() => {
    if (!workspace) return;
    if (scannedTree.current === `${workspace}\u0000${showHiddenFiles}`) return;
    void refreshWorkspace(workspace);
  }, [refreshWorkspace, showHiddenFiles, workspace]);

  return {
    workspace,
    setWorkspace,
    files,
    setFiles,
    tree,
    refreshWorkspace,
    watcherRoot,
    allowedHiddenPaths,
  };
}
