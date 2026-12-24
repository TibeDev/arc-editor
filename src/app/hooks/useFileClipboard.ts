import { invoke, isTauri } from "@tauri-apps/api/core";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { exists, remove, rename } from "@tauri-apps/plugin-fs";
import { useEffect, useRef, useState } from "react";
import type { Dispatch, DragEvent as ReactDragEvent, MutableRefObject, SetStateAction } from "react";
import { removeNestedEntries } from "../../lib/files";
import type { DiskFile } from "../../lib/files";
import { FILE_DRAG_TYPE, TREE_DIR_DRAG_TYPE } from "../../lib/splitLayout";
import { copyTreeEntry } from "../fileOps";
import { MOTION_HOLD_MS } from "../../lib/motion";
import { parentDirectory, pathRemap } from "../helpers";
import type { ContextMenuState, FileClipboard, ImportResult } from "../types";

export function useFileClipboard({
  workspace,
  files,
  refreshWorkspace,
  setMessage,
  messageHovered,
  fileClipboard,
  setFileClipboard,
  selectedPaths,
  setSelectedPaths,
  setSelectedPath,
  setSelectedDirectory,
  setSelectionAnchor,
  setExpanded,
  setContextMenu,
  remapPaths,
  zoomLevel,
}: {
  workspace: string;
  files: DiskFile[];
  refreshWorkspace: (rootPath: string) => Promise<void>;
  setMessage: (update: string | ((current: string) => string)) => void;
  messageHovered: MutableRefObject<boolean>;
  fileClipboard: FileClipboard | null;
  setFileClipboard: Dispatch<SetStateAction<FileClipboard | null>>;
  selectedPaths: Set<string>;
  setSelectedPaths: Dispatch<SetStateAction<Set<string>>>;
  setSelectedPath: Dispatch<SetStateAction<string>>;
  setSelectedDirectory: Dispatch<SetStateAction<string>>;
  setSelectionAnchor: (value: string) => void;
  setExpanded: Dispatch<SetStateAction<Set<string>>>;
  setContextMenu: Dispatch<SetStateAction<ContextMenuState | null>>;
  remapPaths: (remap: (path: string) => string) => void;
  zoomLevel: number;
}) {
  const [dropTargetPath, setDropTargetPath] = useState<string | null>(null);
  const osDropTimer = useRef<number | undefined>(undefined);
  const osDropPath = useRef<string | null>(null);

  const copyEntryToDirectory = async (
    entry: DiskFile,
    sourceWorkspace: string,
    destinationDirectory: string,
    verb: "Copied" | "Duplicated" = "Copied",
    refresh = true,
  ) => {
    if (!workspace) return;
    if (
      entry.kind === "directory" &&
      sourceWorkspace === workspace &&
      (destinationDirectory === entry.path ||
        destinationDirectory.startsWith(`${entry.path}/`))
    ) {
      setMessage("Cannot copy a folder into itself or one of its subfolders.");
      return;
    }
    const dot = entry.kind === "file" ? entry.name.lastIndexOf(".") : -1;
    const extension = dot > 0 ? entry.name.slice(dot) : "";
    const base = extension ? entry.name.slice(0, dot) : entry.name;
    let name = entry.name;
    let destination = destinationDirectory
      ? `${destinationDirectory}/${name}`
      : name;
    const mustRename =
      verb === "Duplicated" ||
      (sourceWorkspace === workspace &&
        parentDirectory(entry.path) === destinationDirectory);
    if (mustRename || (await exists(`${workspace}/${destination}`))) {
      let index = 1;
      do {
        const suffix = index === 1 ? " copy" : ` copy ${index}`;
        name = `${base}${suffix}${extension}`;
        destination = destinationDirectory
          ? `${destinationDirectory}/${name}`
          : name;
        index += 1;
      } while (await exists(`${workspace}/${destination}`));
    }

    const source = `${sourceWorkspace}/${entry.path}`;
    const absoluteDestination = `${workspace}/${destination}`;
    try {
      await copyTreeEntry(source, absoluteDestination, entry.kind);
      if (refresh) await refreshWorkspace(workspace);
      setSelectedPath(destination);
      setSelectedPaths(new Set([destination]));
      setSelectionAnchor(destination);
      if (entry.kind === "directory")
        setExpanded(
          (current) => new Set([...current, destinationDirectory, destination]),
        );
      setMessage(`${verb} ${entry.name} as ${name}`);
      window.setTimeout(
        () =>
          setMessage((current) =>
            !messageHovered.current && current.startsWith(`${verb} `)
              ? ""
              : current,
          ),
        MOTION_HOLD_MS,
      );
    } catch (error) {
      if (await exists(absoluteDestination).catch(() => false)) {
        await remove(absoluteDestination, {
          recursive: entry.kind === "directory",
        }).catch(() => undefined);
      }
      setMessage(`Could not copy ${entry.name}: ${String(error)}`);
    }
  };

  const copyEntry = (entry: DiskFile) => {
    const selected = files.filter((file) => selectedPaths.has(file.path));
    const entries = removeNestedEntries(
      selected.some((file) => file.path === entry.path) ? selected : [entry],
    );
    setFileClipboard({ entries, workspace });
    setSelectedPath(entry.path);
    if (!selectedPaths.has(entry.path)) setSelectedPaths(new Set([entry.path]));
    setContextMenu(null);
    setMessage(
      entries.length === 1
        ? `Copied ${entry.name}. Paste it with Ctrl+V.`
        : `Copied ${entries.length} items. Paste with Ctrl+V.`,
    );
  };

  const pasteEntry = async (destinationDirectory: string) => {
    if (!fileClipboard) return;
    for (const entry of fileClipboard.entries)
      await copyEntryToDirectory(
        entry,
        fileClipboard.workspace,
        destinationDirectory,
        "Copied",
        false,
      );
    if (workspace) await refreshWorkspace(workspace);
    setContextMenu(null);
  };

  const duplicateEntry = async (entry: DiskFile) => {
    const selected = files.filter((file) => selectedPaths.has(file.path));
    const entries = removeNestedEntries(
      selected.some((file) => file.path === entry.path) ? selected : [entry],
    );
    for (const selectedEntry of entries)
      await copyEntryToDirectory(
        selectedEntry,
        workspace,
        parentDirectory(selectedEntry.path),
        "Duplicated",
        false,
      );
    if (workspace) await refreshWorkspace(workspace);
    setContextMenu(null);
  };

  const moveEntry = async (
    path: string,
    destinationDirectory: string,
    refresh = true,
  ) => {
    const entry = files.find((file) => file.path === path);
    if (!entry || !workspace) return;
    if (
      entry.kind === "directory" &&
      (destinationDirectory === entry.path ||
        destinationDirectory.startsWith(`${entry.path}/`))
    ) {
      setMessage("Cannot move a folder into itself or one of its subfolders.");
      return;
    }
    if (parentDirectory(entry.path) === destinationDirectory) return;
    const destination = destinationDirectory
      ? `${destinationDirectory}/${entry.name}`
      : entry.name;
    try {
      if (await exists(`${workspace}/${destination}`)) {
        setMessage(`${entry.name} already exists in that folder.`);
        return;
      }
      await rename(`${workspace}/${entry.path}`, `${workspace}/${destination}`);
      const remap = pathRemap(
        entry.path,
        destination,
        entry.kind === "directory",
      );
      remapPaths(remap);
      setSelectedPath((current) => (current ? remap(current) : destination));
      setSelectedDirectory((current) =>
        current ? remap(current) : destinationDirectory,
      );
      if (destinationDirectory)
        setExpanded((current) => new Set([...current, destinationDirectory]));
      setDropTargetPath(null);
      setContextMenu(null);
      if (refresh) await refreshWorkspace(workspace);
      setMessage(`Moved ${entry.name}`);
    } catch (error) {
      setDropTargetPath(null);
      setMessage(`Could not move ${entry.name}: ${String(error)}`);
    }
  };

  const moveEntries = async (paths: string[], destinationDirectory: string) => {
    const requested = new Set(paths);
    const entries = removeNestedEntries(
      files.filter((entry) => requested.has(entry.path)),
    );
    for (const entry of entries)
      await moveEntry(entry.path, destinationDirectory, false);
    if (workspace) await refreshWorkspace(workspace);
  };

  const startTreeDrag = (
    event: ReactDragEvent<HTMLElement>,
    entry: DiskFile,
  ) => {
    const selected = selectedPaths.has(entry.path)
      ? files.filter((file) => selectedPaths.has(file.path))
      : [entry];
    const entries = removeNestedEntries(selected);
    if (!selectedPaths.has(entry.path)) {
      setSelectedPaths(new Set([entry.path]));
      setSelectedPath(entry.path);
      setSelectionAnchor(entry.path);
    }
    event.dataTransfer.setData(
      "application/x-arc-tree-entries",
      JSON.stringify(entries.map((item) => item.path)),
    );
    event.dataTransfer.setData("application/x-arc-tree-entry", entry.path);
    event.dataTransfer.setData(FILE_DRAG_TYPE, entry.path);
    if (entry.kind === "directory")
      event.dataTransfer.setData(TREE_DIR_DRAG_TYPE, entry.path);
    event.dataTransfer.effectAllowed = "copyMove";
  };

  const handleTreeDragOver = (
    event: ReactDragEvent<HTMLElement>,
    destination: string,
  ) => {
    if (
      !Array.from(event.dataTransfer.types).includes(
        "application/x-arc-tree-entries",
      ) &&
      !Array.from(event.dataTransfer.types).includes(
        "application/x-arc-tree-entry",
      )
    )
      return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    setDropTargetPath(destination);
  };

  const handleTreeDrop = (
    event: ReactDragEvent<HTMLElement>,
    destination: string,
  ) => {
    const encoded = event.dataTransfer.getData(
      "application/x-arc-tree-entries",
    );
    const single = event.dataTransfer.getData("application/x-arc-tree-entry");
    let paths: string[] = single ? [single] : [];
    try {
      if (encoded) paths = JSON.parse(encoded) as string[];
    } catch {
      paths = single ? [single] : [];
    }
    if (!paths.length) return;
    event.preventDefault();
    event.stopPropagation();
    setDropTargetPath(null);
    void moveEntries(paths, destination);
  };

  useEffect(() => {
    if (!isTauri() || !workspace) return;
    let unlisten: (() => void) | undefined;
    let disposed = false;
    const stopTimer = () => {
      window.clearTimeout(osDropTimer.current);
      osDropTimer.current = undefined;
      osDropPath.current = null;
    };
    const targetAt = (x: number, y: number) => {
      const element = document.elementFromPoint(x, y) as HTMLElement | null;
      if (!element?.closest("[data-file-tree]")) return null;
      const row = element.closest<HTMLElement>("[data-tree-path]");
      if (!row) return { destination: "", expand: null };
      const path = row.dataset.treePath ?? "";
      if (row.dataset.treeKind === "directory") {
        return { destination: path, expand: path };
      }
      return {
        destination: path.split("/").slice(0, -1).join("/"),
        expand: null,
      };
    };
    const hover = (target: { destination: string; expand: string | null }) => {
      setDropTargetPath(target.destination);
      if (!target.expand) {
        stopTimer();
        return;
      }
      if (
        osDropPath.current === target.expand &&
        osDropTimer.current !== undefined
      )
        return;
      stopTimer();
      const path = target.expand;
      osDropPath.current = path;
      osDropTimer.current = window.setTimeout(() => {
        osDropTimer.current = undefined;
        setExpanded((current) =>
          current.has(path) ? current : new Set([...current, path]),
        );
      }, 700);
    };
    void getCurrentWebview()
      .onDragDropEvent((event) => {
        if (event.payload.type === "leave") {
          stopTimer();
          setDropTargetPath(null);
          return;
        }
        const scale = /linux/i.test(navigator.platform)
          ? zoomLevel || 1
          : window.devicePixelRatio || 1;
        const target = targetAt(
          event.payload.position.x / scale,
          event.payload.position.y / scale,
        );
        if (!target) {
          stopTimer();
          setDropTargetPath(null);
          return;
        }
        if (event.payload.type === "enter" || event.payload.type === "over") {
          hover(target);
          return;
        }
        stopTimer();
        setDropTargetPath(null);
        const paths = event.payload.paths;
        if (!paths.length) return;
        setMessage(
          `Importing ${paths.length} item${paths.length === 1 ? "" : "s"}...`,
        );
        void invoke<ImportResult[]>("workspace_import_paths", {
          workspace,
          destination: target.destination,
          sources: paths,
        })
          .then(async (results) => {
            await refreshWorkspace(workspace);
            if (target.destination) {
              setExpanded(
                (current) => new Set([...current, target.destination]),
              );
            }
            const imported = results.filter((result) => result.path);
            const failed = results.filter((result) => !result.path);
            const first = imported[0]?.path;
            if (first) {
              setSelectedPath(first);
              setSelectedPaths(new Set([first]));
              setSelectionAnchor(first);
            }
            const warnings = imported.filter((result) => result.error);
            if (failed.length) {
              setMessage(
                `Could not import ${failed
                  .map(
                    (result) =>
                      `${result.name}: ${result.error ?? "Unknown error"}`,
                  )
                  .join("; ")}`,
              );
            } else if (warnings.length) {
              setMessage(
                `Imported ${imported.length} item${imported.length === 1 ? "" : "s"}. ${warnings
                  .map((result) => `${result.name}: ${result.error}`)
                  .join("; ")}`,
              );
            } else {
              setMessage(
                `Imported ${imported.length} item${imported.length === 1 ? "" : "s"}.`,
              );
            }
          })
          .catch((error: unknown) => {
            setMessage(`Could not import: ${String(error)}`);
          });
      })
      .then((stop) => {
        if (disposed) stop();
        else unlisten = stop;
      });
    return () => {
      disposed = true;
      unlisten?.();
      stopTimer();
    };
  }, [
    refreshWorkspace,
    zoomLevel,
    workspace,
    setDropTargetPath,
    setExpanded,
    setMessage,
    setSelectedPath,
    setSelectedPaths,
    setSelectionAnchor,
  ]);

  return {
    dropTargetPath,
    setDropTargetPath,
    copyEntry,
    copyEntryToDirectory,
    pasteEntry,
    duplicateEntry,
    moveEntry,
    moveEntries,
    startTreeDrag,
    handleTreeDragOver,
    handleTreeDrop,
  };
}
