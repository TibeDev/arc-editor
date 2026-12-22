import { appDataDir, join } from "@tauri-apps/api/path";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { revealItemInDir } from "@tauri-apps/plugin-opener";
import {
  exists,
  mkdir,
  open as openFs,
  remove,
  rename,
} from "@tauri-apps/plugin-fs";
import { useCallback, useRef, useState } from "react";
import type { Dispatch, MutableRefObject, SetStateAction } from "react";
import { removeNestedEntries } from "../../lib/files";
import type { DiskFile } from "../../lib/files";
import { openFolder } from "../../lib/openFolder";
import type { PluginContextMenuItem } from "../../lib/pluginRuntime";
import type { GroupId } from "../../lib/splitLayout";
import type { EditorGroup } from "../types";
import { copyTreeEntry } from "../fileOps";
import { confirmDialog, parentDirectory, pathRemap } from "../helpers";
import type {
  ContextMenuState,
  DeletedEntry,
  FileClipboard,
  NewItemKind,
  OpenFile,
  UndoBatch,
} from "../types";

export function useFileTreeActions({
  workspace,
  refreshWorkspace,
  setMessage,
  messageHovered,
  fileContents,
  lastDiskWrite,
  setOpenFiles,
  saveDirtyRef,
  groups,
  setGroups,
  normalizeGroups,
  activeGroupId,
  setExpanded,
  setViewerOpen,
  setFileClipboard,
}: {
  workspace: string;
  refreshWorkspace: (rootPath: string) => Promise<void>;
  setMessage: (update: string | ((current: string) => string)) => void;
  messageHovered: MutableRefObject<boolean>;
  fileContents: MutableRefObject<Map<string, string>>;
  lastDiskWrite: MutableRefObject<Map<string, string>>;
  setOpenFiles: Dispatch<SetStateAction<OpenFile[]>>;
  saveDirtyRef: MutableRefObject<
    (matches?: (path: string) => boolean) => Promise<boolean>
  >;
  groups: EditorGroup[];
  setGroups: Dispatch<SetStateAction<EditorGroup[]>>;
  normalizeGroups: (nextGroups: EditorGroup[], preferredId?: GroupId) => void;
  activeGroupId: GroupId;
  setExpanded: Dispatch<SetStateAction<Set<string>>>;
  setViewerOpen: Dispatch<SetStateAction<boolean>>;
  setFileClipboard: Dispatch<SetStateAction<FileClipboard | null>>;
}) {
  const [selectedDirectory, setSelectedDirectory] = useState("");
  const [selectedPath, setSelectedPath] = useState("");
  const [selectedPaths, setSelectedPaths] = useState<Set<string>>(new Set());
  const selectionAnchor = useRef("");
  const [newItemKind, setNewItemKind] = useState<NewItemKind | null>(null);
  const [newItemName, setNewItemName] = useState("");
  const [renamingPath, setRenamingPath] = useState("");
  const [renameName, setRenameName] = useState("");
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [undoStack, setUndoStack] = useState<UndoBatch[]>([]);
  const trashCounter = useRef(0);
  const setSelectionAnchor = useCallback((value: string) => {
    selectionAnchor.current = value;
  }, []);

  const createFile = async (input: string) => {
    if (!workspace) {
      setMessage("Open a folder first.");
      return;
    }
    const name = input?.trim();
    if (!name) return;
    if (name === "." || name === ".." || /[\\/]/.test(name)) {
      setMessage("Enter a file name without a path.");
      return;
    }
    const path = selectedDirectory ? `${selectedDirectory}/${name}` : name;
    try {
      const handle = await openFs(`${workspace}/${path}`, {
        write: true,
        create: true,
        createNew: true,
      });
      await handle.close();
      await refreshWorkspace(workspace);
      fileContents.current.set(path, "");
      const newFile = { path, name, revision: 0, dirty: false };
      setOpenFiles((current) => [...current, newFile]);
      setSelectedPath(path);
      setSelectedPaths(new Set([path]));
      selectionAnchor.current = path;
      const targetGroupId = activeGroupId;
      setGroups((current) =>
        current.map((group) =>
          group.id === targetGroupId
            ? {
                ...group,
                activePath: path,
                tabs: group.tabs.includes(path)
                  ? group.tabs
                  : [...group.tabs, path],
              }
            : group,
        ),
      );
      setNewItemKind(null);
      setNewItemName("");
      setMessage("");
    } catch (error) {
      setMessage(`Could not create ${name}: ${String(error)}`);
    }
  };

  const createFolder = async (input: string) => {
    if (!workspace) {
      setMessage("Open a folder first.");
      return;
    }
    const name = input?.trim();
    if (!name) return;
    if (name === "." || name === ".." || /[\\/]/.test(name)) {
      setMessage("Enter a folder name without a path.");
      return;
    }
    const path = selectedDirectory ? `${selectedDirectory}/${name}` : name;
    try {
      await mkdir(`${workspace}/${path}`);
      await refreshWorkspace(workspace);
      setExpanded((current) => new Set([...current, selectedDirectory, path]));
      setSelectedDirectory(path);
      setSelectedPath(path);
      setSelectedPaths(new Set([path]));
      selectionAnchor.current = path;
      setNewItemKind(null);
      setNewItemName("");
      setMessage("");
    } catch (error) {
      setMessage(`Could not create folder ${name}: ${String(error)}`);
    }
  };

  const startCreating = (kind: NewItemKind, directory = selectedDirectory) => {
    if (!workspace) {
      setMessage("Open a folder first.");
      return;
    }
    setViewerOpen(true);
    if (directory) {
      setExpanded((current) => {
        const next = new Set(current);
        let ancestor = "";
        for (const segment of directory.split("/")) {
          ancestor = ancestor ? `${ancestor}/${segment}` : segment;
          next.add(ancestor);
        }
        return next;
      });
    }
    setNewItemKind(kind);
    setNewItemName("");
    setContextMenu(null);
    setMessage("");
  };

  const openContainingFolder = async (target?: DiskFile) => {
    if (!workspace) return;
    try {
      if (target) await revealItemInDir(`${workspace}/${target.path}`);
      else await openFolder(workspace);
      setContextMenu(null);
    } catch (error) {
      setMessage(`Could not open containing folder: ${String(error)}`);
    }
  };

  const runPluginContextMenuItem = async (
    item: PluginContextMenuItem,
    target?: DiskFile,
  ) => {
    setContextMenu(null);
    try {
      await item.onClick({
        workspace,
        target: target && {
          name: target.name,
          path: target.path,
          kind: target.kind,
        },
      });
    } catch (error) {
      setMessage(`Plugin ${item.pluginName} failed: ${String(error)}`);
    }
  };

  const copyPath = async (target: DiskFile, relative: boolean) => {
    try {
      await writeText(relative ? target.path : `${workspace}/${target.path}`);
      setContextMenu(null);
      setMessage(relative ? "Copied relative path" : "Copied path");
      window.setTimeout(
        () =>
          setMessage((current) =>
            !messageHovered.current && current.startsWith("Copied ")
              ? ""
              : current,
          ),
        1400,
      );
    } catch (error) {
      setMessage(`Could not copy path: ${String(error)}`);
    }
  };

  const startRename = (target: DiskFile) => {
    setContextMenu(null);
    setRenamingPath(target.path);
    setRenameName(target.name);
  };

  const remapPaths = (remap: (path: string) => string) => {
    const remappedContents = new Map(
      [...fileContents.current].map(([path, content]) => [
        remap(path),
        content,
      ]),
    );
    fileContents.current.clear();
    for (const [path, content] of remappedContents)
      fileContents.current.set(path, content);
    setOpenFiles((current) =>
      current.map((file) => {
        const path = remap(file.path);
        return path === file.path
          ? file
          : { ...file, path, name: path.split("/").pop() ?? file.name };
      }),
    );
    setGroups((current) =>
      current.map((group) => ({
        ...group,
        tabs: group.tabs.map(remap),
        activePath: group.activePath ? remap(group.activePath) : "",
      })),
    );
    setFileClipboard((current) =>
      current?.workspace === workspace
        ? {
            ...current,
            entries: current.entries.map((copied) => ({
              ...copied,
              path: remap(copied.path),
              name: remap(copied.path).split("/").pop() ?? copied.name,
            })),
          }
        : current,
    );
    setSelectedPaths((current) => new Set([...current].map(remap)));
    setExpanded((current) => new Set([...current].map(remap)));
    const remappedDiskWrites = new Map(
      [...lastDiskWrite.current].map(([path, content]) => [
        remap(path),
        content,
      ]),
    );
    lastDiskWrite.current.clear();
    for (const [path, content] of remappedDiskWrites)
      lastDiskWrite.current.set(path, content);
  };

  const renameEntry = async (target: DiskFile, input: string) => {
    const name = input.trim();
    if (!name || name === target.name) {
      setRenamingPath("");
      setRenameName("");
      return;
    }
    if (name === "." || name === ".." || /[\\/]/.test(name)) {
      setMessage("Enter a name without a path.");
      return;
    }
    const parent = target.path.split("/").slice(0, -1).join("/");
    const nextPath = parent ? `${parent}/${name}` : name;
    const oldAbsolute = `${workspace}/${target.path}`;
    const newAbsolute = `${workspace}/${nextPath}`;
    try {
      if (await exists(newAbsolute)) {
        setMessage(`${name} already exists.`);
        return;
      }
      await rename(oldAbsolute, newAbsolute);
      const remap = pathRemap(
        target.path,
        nextPath,
        target.kind === "directory",
      );
      remapPaths(remap);
      setSelectedPath(nextPath);
      selectionAnchor.current = nextPath;
      setSelectedDirectory((current) => (current ? remap(current) : ""));
      setRenamingPath("");
      setRenameName("");
      await refreshWorkspace(workspace);
      setMessage("");
    } catch (error) {
      setMessage(`Could not rename ${target.name}: ${String(error)}`);
    }
  };

  const deleteEntries = async (requestedEntries: DiskFile[]) => {
    if (!workspace || !requestedEntries.length) return;
    const entries = removeNestedEntries(requestedEntries);
    const selected = (path: string) =>
      entries.some(
        (entry) =>
          path === entry.path ||
          (entry.kind === "directory" && path.startsWith(`${entry.path}/`)),
      );
    if (!(await saveDirtyRef.current(selected))) return;
    const directoryCount = entries.filter(
      (entry) => entry.kind === "directory",
    ).length;
    if (
      directoryCount &&
      !(await confirmDialog(
        "This moves the folder and everything inside it to the trash. You can undo the deletion.",
        {
          title: directoryCount === 1 ? "Delete folder?" : `Delete ${directoryCount} folders?`,
          confirmLabel: directoryCount === 1 ? "Delete folder" : "Delete folders",
        },
      ))
    )
      return;
    const batch: DeletedEntry[] = [];
    let failure = "";
    try {
      const trashRoot = await join(await appDataDir(), "undo-trash");
      await mkdir(trashRoot, { recursive: true });
      for (const entry of entries) {
        const trashedPath = await join(
          trashRoot,
          `${Date.now()}-${++trashCounter.current}-${entry.name}`,
        );
        try {
          await copyTreeEntry(
            `${workspace}/${entry.path}`,
            trashedPath,
            entry.kind,
          );
          await remove(`${workspace}/${entry.path}`, {
            recursive: entry.kind === "directory",
          });
          batch.push({ originalPath: entry.path, trashedPath, entry });
        } catch (error) {
          if (await exists(trashedPath).catch(() => false))
            await remove(trashedPath, {
              recursive: entry.kind === "directory",
            }).catch(() => undefined);
          failure = `${entry.name}: ${String(error)}`;
        }
      }
    } catch (error) {
      setMessage(`Could not delete items: ${String(error)}`);
      return;
    }
    if (!batch.length) {
      if (failure) setMessage(`Could not delete ${failure}`);
      return;
    }
    const affected = (path: string) =>
      batch.some(
        ({ entry }) =>
          path === entry.path ||
          (entry.kind === "directory" && path.startsWith(`${entry.path}/`)),
      );
    setUndoStack((current) => [...current, { workspace, entries: batch }]);
    for (const path of fileContents.current.keys())
      if (affected(path)) {
        fileContents.current.delete(path);
        lastDiskWrite.current.delete(path);
      }
    setOpenFiles((current) => current.filter((file) => !affected(file.path)));
    const nextGroups = groups.map((group) => {
      const tabs = group.tabs.filter((path) => !affected(path));
      return {
        ...group,
        tabs,
        activePath: affected(group.activePath)
          ? (tabs.at(-1) ?? "")
          : group.activePath,
      };
    });
    normalizeGroups(nextGroups);
    setSelectedPaths(
      (current) => new Set([...current].filter((path) => !affected(path))),
    );
    setSelectedPath((current) => (affected(current) ? "" : current));
    setSelectedDirectory((current) => (affected(current) ? "" : current));
    setExpanded(
      (current) => new Set([...current].filter((path) => !affected(path))),
    );
    setFileClipboard((current) => {
      if (current?.workspace !== workspace) return current;
      const remaining = current.entries.filter(
        (entry) => !affected(entry.path),
      );
      return remaining.length ? { ...current, entries: remaining } : null;
    });
    if (affected(selectionAnchor.current)) selectionAnchor.current = "";
    setContextMenu(null);
    await refreshWorkspace(workspace);
    const itemCount = `${batch.length} item${batch.length === 1 ? "" : "s"}`;
    setMessage(
      failure
        ? `Deleted ${itemCount}. Some items failed: ${failure}`
        : `Deleted ${itemCount}. Press Ctrl+Z to undo.`,
    );
  };

  const undoDeletion = async () => {
    if (!workspace) return;
    let batchIndex = -1;
    for (let index = undoStack.length - 1; index >= 0; index -= 1) {
      if (undoStack[index].workspace === workspace) {
        batchIndex = index;
        break;
      }
    }
    if (batchIndex < 0) return;
    const batch = undoStack[batchIndex];
    const collision = await Promise.all(
      batch.entries.map(async (entry) =>
        (await exists(`${workspace}/${entry.originalPath}`))
          ? entry.originalPath
          : "",
      ),
    );
    const collidingPath = collision.find(Boolean);
    if (collidingPath) {
      setMessage(`Cannot undo: ${collidingPath} already exists.`);
      return;
    }
    const restored: DeletedEntry[] = [];
    let failure = "";
    for (const entry of batch.entries) {
      try {
        const parent = parentDirectory(entry.originalPath);
        if (parent) await mkdir(`${workspace}/${parent}`, { recursive: true });
        const destination = `${workspace}/${entry.originalPath}`;
        await copyTreeEntry(entry.trashedPath, destination, entry.entry.kind);
        restored.push(entry);
        await remove(entry.trashedPath, {
          recursive: entry.entry.kind === "directory",
        }).catch(() => undefined);
      } catch (error) {
        const destination = `${workspace}/${entry.originalPath}`;
        if (await exists(destination).catch(() => false))
          await remove(destination, {
            recursive: entry.entry.kind === "directory",
          }).catch(() => undefined);
        failure = String(error);
        break;
      }
    }
    if (!restored.length) {
      setMessage(`Could not undo deletion: ${failure}`);
      return;
    }
    const restoredPaths = new Set(restored.map((entry) => entry.originalPath));
    setUndoStack((current) =>
      current.flatMap((item, index) =>
        index !== batchIndex
          ? [item]
          : (() => {
              const remaining = item.entries.filter(
                (entry) => !restoredPaths.has(entry.originalPath),
              );
              return remaining.length ? [{ ...item, entries: remaining }] : [];
            })(),
      ),
    );
    await refreshWorkspace(workspace);
    setSelectedPaths(restoredPaths);
    setSelectedPath(restored.at(-1)?.originalPath ?? "");
    selectionAnchor.current = restored.at(-1)?.originalPath ?? "";
    setSelectedDirectory("");
    setExpanded((current) => {
      const next = new Set(current);
      for (const entry of restored) {
        const parent = parentDirectory(entry.originalPath);
        if (parent) next.add(parent);
      }
      return next;
    });
      setMessage(
      failure
        ? `Restored ${restored.length} item${restored.length === 1 ? "" : "s"}; undo incomplete: ${failure}`
        : `Restored ${restored.length} item${restored.length === 1 ? "" : "s"}.`,
    );
  };

  return {
    selectedDirectory,
    setSelectedDirectory,
    selectedPath,
    setSelectedPath,
    selectedPaths,
    setSelectedPaths,
    selectionAnchor,
    setSelectionAnchor,
    newItemKind,
    setNewItemKind,
    newItemName,
    setNewItemName,
    renamingPath,
    setRenamingPath,
    renameName,
    setRenameName,
    contextMenu,
    setContextMenu,
    undoStack,
    setUndoStack,
    createFile,
    createFolder,
    startCreating,
    openContainingFolder,
    runPluginContextMenuItem,
    copyPath,
    startRename,
    renameEntry,
    deleteEntries,
    undoDeletion,
    remapPaths,
  };
}
