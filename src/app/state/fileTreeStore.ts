import { invoke, isTauri } from "@tauri-apps/api/core";
import { appDataDir, join } from "@tauri-apps/api/path";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { revealItemInDir } from "@tauri-apps/plugin-opener";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import {
  exists,
  mkdir,
  open as openFs,
  remove,
  rename,
} from "@tauri-apps/plugin-fs";
import type {
  DragEvent as ReactDragEvent,
  MouseEvent as ReactMouseEvent,
} from "react";
import { removeNestedEntries } from "../../lib/files";
import type { DiskFile } from "../../lib/files";
import { openFolder } from "../../lib/openFolder";
import type { PluginContextMenuItem } from "../../lib/pluginRuntime";
import { FILE_DRAG_TYPE, TREE_DIR_DRAG_TYPE } from "../../lib/splitLayout";
import { MOTION_HOLD_MS } from "../../lib/motion";
import { copyTreeEntry } from "../fileOps";
import { confirmDialog, parentDirectory, pathRemap } from "../helpers";
import type {
  ContextMenuState,
  DeletedEntry,
  FileClipboard,
  NewItemKind,
  UndoBatch,
} from "../types";
import { createStore } from "./store";
import type { Store } from "./store";
import type { EditorStore } from "./editorStore";
import type { WorkspaceStore } from "./workspaceStore";
import type { ShellStore } from "./shellStore";

export type FileTreeState = {
  selectedDirectory: string;
  selectedPath: string;
  selectedPaths: Set<string>;
  newItemKind: NewItemKind | null;
  newItemName: string;
  renamingPath: string;
  renameName: string;
  contextMenu: ContextMenuState | null;
  undoStack: UndoBatch[];
  fileClipboard: FileClipboard | null;
  dropTargetPath: string | null;
  viewerOpen: boolean;
  viewerPreviewWidth: number | null;
  searchOpen: boolean;
  filter: string;
  treeScrollTop: number;
  treeViewportHeight: number;
};

function osDropTargetAt(x: number, y: number) {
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
}

export function createFileTreeStore({
  workspace,
  editor,
  shell,
  getZoomLevel,
}: {
  workspace: WorkspaceStore;
  editor: EditorStore;
  shell: ShellStore;
  getZoomLevel: () => number;
}) {
  const store: Store<FileTreeState> = createStore<FileTreeState>({
    selectedDirectory: "",
    selectedPath: "",
    selectedPaths: new Set<string>(),
    newItemKind: null,
    newItemName: "",
    renamingPath: "",
    renameName: "",
    contextMenu: null,
    undoStack: [],
    fileClipboard: null,
    dropTargetPath: null,
    viewerOpen: true,
    viewerPreviewWidth: null,
    searchOpen: false,
    filter: "",
    treeScrollTop: 0,
    treeViewportHeight: 480,
  });
  const selectionAnchor = { current: "" };
  const trashCounter = { current: 0 };
  const osDropTimer = { current: undefined as number | undefined };
  const osDropPath = { current: null as string | null };
  let osDropCleanup: (() => void) | undefined;

  const getWorkspace = () => workspace.getState().workspace;
  const getFiles = () => workspace.getState().files;
  const setMessage = shell.setMessage;

  const setSelectedPath = (
    update: string | ((current: string) => string),
  ) => {
    const current = store.getState().selectedPath;
    const next = typeof update === "function" ? update(current) : update;
    if (next !== current) store.setState({ selectedPath: next });
  };
  const setSelectedPaths = (
    update: Set<string> | ((current: Set<string>) => Set<string>),
  ) => {
    const current = store.getState().selectedPaths;
    store.setState({
      selectedPaths: typeof update === "function" ? update(current) : update,
    });
  };
  const setSelectedDirectory = (
    update: string | ((current: string) => string),
  ) => {
    const current = store.getState().selectedDirectory;
    const next = typeof update === "function" ? update(current) : update;
    if (next !== current) store.setState({ selectedDirectory: next });
  };
  const expandedState = createExpandedStore();
  const setExpanded = (update: Set<string> | ((current: Set<string>) => Set<string>)) => {
    expandedState.setExpanded(update);
  };
  const setSelectionAnchor = (value: string) => {
    selectionAnchor.current = value;
  };
  const setContextMenu = (menu: ContextMenuState | null) => {
    store.setState({ contextMenu: menu });
  };
  const setDropTargetPath = (path: string | null) => {
    if (store.getState().dropTargetPath !== path)
      store.setState({ dropTargetPath: path });
  };
  const setViewerOpen = (open: boolean) => {
    if (store.getState().viewerOpen !== open)
      store.setState({ viewerOpen: open });
  };
  const setFileClipboard = (
    update: FileClipboard | null | ((current: FileClipboard | null) => FileClipboard | null),
  ) => {
    const current = store.getState().fileClipboard;
    store.setState({
      fileClipboard: typeof update === "function" ? update(current) : update,
    });
  };
  const setUndoStack = (
    update: UndoBatch[] | ((current: UndoBatch[]) => UndoBatch[]),
  ) => {
    const current = store.getState().undoStack;
    store.setState({
      undoStack: typeof update === "function" ? update(current) : update,
    });
  };

  const createFile = async (input: string) => {
    const workspacePath = getWorkspace();
    if (!workspacePath) {
      setMessage("Open a folder first.");
      return;
    }
    const name = input?.trim();
    if (!name) return;
    if (name === "." || name === ".." || /[\\/]/.test(name)) {
      setMessage("Enter a file name without a path.");
      return;
    }
    const selectedDirectory = store.getState().selectedDirectory;
    const path = selectedDirectory ? `${selectedDirectory}/${name}` : name;
    try {
      const handle = await openFs(`${workspacePath}/${path}`, {
        write: true,
        create: true,
        createNew: true,
      });
      await handle.close();
      await workspace.refreshWorkspace(workspacePath);
      editor.getState().contents.set(path, "");
      const newFile = { path, name, revision: 0, dirty: false };
      editor.setOpenFiles((current) => [...current, newFile]);
      setSelectedPath(path);
      setSelectedPaths(new Set([path]));
      selectionAnchor.current = path;
      const targetGroupId = editor.getState().activeGroupId;
      editor.setGroups((current) =>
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
      store.setState({ newItemKind: null, newItemName: "" });
      setMessage("");
    } catch (error) {
      setMessage(`Could not create ${name}: ${String(error)}`);
    }
  };

  const createFolder = async (input: string) => {
    const workspacePath = getWorkspace();
    if (!workspacePath) {
      setMessage("Open a folder first.");
      return;
    }
    const name = input?.trim();
    if (!name) return;
    if (name === "." || name === ".." || /[\\/]/.test(name)) {
      setMessage("Enter a folder name without a path.");
      return;
    }
    const selectedDirectory = store.getState().selectedDirectory;
    const path = selectedDirectory ? `${selectedDirectory}/${name}` : name;
    try {
      await mkdir(`${workspacePath}/${path}`);
      await workspace.refreshWorkspace(workspacePath);
      setExpanded((current) => new Set([...current, selectedDirectory, path]));
      setSelectedDirectory(path);
      setSelectedPath(path);
      setSelectedPaths(new Set([path]));
      selectionAnchor.current = path;
      store.setState({ newItemKind: null, newItemName: "" });
      setMessage("");
    } catch (error) {
      setMessage(`Could not create folder ${name}: ${String(error)}`);
    }
  };

  const startCreating = (
    kind: NewItemKind,
    directory = store.getState().selectedDirectory,
  ) => {
    if (!getWorkspace()) {
      setMessage("Open a folder first.");
      return;
    }
    shell.setScreen("editor");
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
    store.setState({
      newItemKind: kind,
      newItemName: "",
      contextMenu: null,
    });
    setMessage("");
  };

  const openContainingFolder = async (target?: DiskFile) => {
    const workspacePath = getWorkspace();
    if (!workspacePath) return;
    try {
      if (target) await revealItemInDir(`${workspacePath}/${target.path}`);
      else await openFolder(workspacePath);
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
        workspace: getWorkspace(),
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
      await writeText(
        relative ? target.path : `${getWorkspace()}/${target.path}`,
      );
      setContextMenu(null);
      setMessage(relative ? "Copied relative path" : "Copied path");
      window.setTimeout(
        () =>
          setMessage((current) =>
            !shell.messageHovered.current && current.startsWith("Copied ")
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
    store.setState({
      contextMenu: null,
      renamingPath: target.path,
      renameName: target.name,
    });
  };

  const remapPaths = (remap: (path: string) => string) => {
    editor.remapPaths(remap);
    const workspacePath = getWorkspace();
    setFileClipboard((current) =>
      current?.workspace === workspacePath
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
  };

  const renameEntry = async (target: DiskFile, input: string) => {
    const workspacePath = getWorkspace();
    const name = input.trim();
    if (!name || name === target.name) {
      store.setState({ renamingPath: "", renameName: "" });
      return;
    }
    if (name === "." || name === ".." || /[\\/]/.test(name)) {
      setMessage("Enter a name without a path.");
      return;
    }
    const parent = target.path.split("/").slice(0, -1).join("/");
    const nextPath = parent ? `${parent}/${name}` : name;
    const oldAbsolute = `${workspacePath}/${target.path}`;
    const newAbsolute = `${workspacePath}/${nextPath}`;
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
      store.setState({ renamingPath: "", renameName: "" });
      await workspace.refreshWorkspace(workspacePath);
      setMessage("");
    } catch (error) {
      setMessage(`Could not rename ${target.name}: ${String(error)}`);
    }
  };

  const deleteEntries = async (requestedEntries: DiskFile[]) => {
    const workspacePath = getWorkspace();
    if (!workspacePath || !requestedEntries.length) return;
    const entries = removeNestedEntries(requestedEntries);
    const selected = (path: string) =>
      entries.some(
        (entry) =>
          path === entry.path ||
          (entry.kind === "directory" && path.startsWith(`${entry.path}/`)),
      );
    if (!(await editor.dirtyGuardRef.current(selected))) return;
    const directoryCount = entries.filter(
      (entry) => entry.kind === "directory",
    ).length;
    if (
      directoryCount &&
      !(await confirmDialog(
        "This moves the folder and everything inside it to the trash. You can undo the deletion.",
        {
          title:
            directoryCount === 1
              ? "Delete folder?"
              : `Delete ${directoryCount} folders?`,
          confirmLabel:
            directoryCount === 1 ? "Delete folder" : "Delete folders",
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
            `${workspacePath}/${entry.path}`,
            trashedPath,
            entry.kind,
          );
          await remove(`${workspacePath}/${entry.path}`, {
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
    setUndoStack((current) => [...current, { workspace: workspacePath, entries: batch }]);
    const editorState = editor.getState();
    for (const path of editorState.contents.keys())
      if (affected(path)) {
        editorState.contents.delete(path);
        editorState.lastDiskWrite.delete(path);
      }
    editor.setOpenFiles((current) => current.filter((file) => !affected(file.path)));
    const nextGroups = editorState.groups.map((group) => {
      const tabs = group.tabs.filter((path) => !affected(path));
      return {
        ...group,
        tabs,
        activePath: affected(group.activePath)
          ? (tabs.at(-1) ?? "")
          : group.activePath,
      };
    });
    editor.normalizeGroups(nextGroups);
    setSelectedPaths(
      (current) => new Set([...current].filter((path) => !affected(path))),
    );
    setSelectedPath((current) => (affected(current) ? "" : current));
    setSelectedDirectory((current) => (affected(current) ? "" : current));
    setExpanded(
      (current) => new Set([...current].filter((path) => !affected(path))),
    );
    setFileClipboard((current) => {
      if (current?.workspace !== workspacePath) return current;
      const remaining = current.entries.filter((entry) => !affected(entry.path));
      return remaining.length ? { ...current, entries: remaining } : null;
    });
    if (affected(selectionAnchor.current)) selectionAnchor.current = "";
    setContextMenu(null);
    await workspace.refreshWorkspace(workspacePath);
    const itemCount = `${batch.length} item${batch.length === 1 ? "" : "s"}`;
    setMessage(
      failure
        ? `Deleted ${itemCount}. Some items failed: ${failure}`
        : `Deleted ${itemCount}. Press Ctrl+Z to undo.`,
    );
  };

  const undoDeletion = async () => {
    const workspacePath = getWorkspace();
    if (!workspacePath) return;
    const undoStack = store.getState().undoStack;
    let batchIndex = -1;
    for (let index = undoStack.length - 1; index >= 0; index -= 1) {
      if (undoStack[index].workspace === workspacePath) {
        batchIndex = index;
        break;
      }
    }
    if (batchIndex < 0) return;
    const batch = undoStack[batchIndex];
    const collision = await Promise.all(
      batch.entries.map(async (entry) =>
        (await exists(`${workspacePath}/${entry.originalPath}`))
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
        if (parent) await mkdir(`${workspacePath}/${parent}`, { recursive: true });
        const destination = `${workspacePath}/${entry.originalPath}`;
        await copyTreeEntry(entry.trashedPath, destination, entry.entry.kind);
        restored.push(entry);
        await remove(entry.trashedPath, {
          recursive: entry.entry.kind === "directory",
        }).catch(() => undefined);
      } catch (error) {
        const destination = `${workspacePath}/${entry.originalPath}`;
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
    await workspace.refreshWorkspace(workspacePath);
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

  const copyEntryToDirectory = async (
    entry: DiskFile,
    sourceWorkspace: string,
    destinationDirectory: string,
    verb: "Copied" | "Duplicated" = "Copied",
    refresh = true,
  ) => {
    const workspacePath = getWorkspace();
    if (!workspacePath) return;
    if (
      entry.kind === "directory" &&
      sourceWorkspace === workspacePath &&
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
      (sourceWorkspace === workspacePath &&
        parentDirectory(entry.path) === destinationDirectory);
    if (mustRename || (await exists(`${workspacePath}/${destination}`))) {
      let index = 1;
      do {
        const suffix = index === 1 ? " copy" : ` copy ${index}`;
        name = `${base}${suffix}${extension}`;
        destination = destinationDirectory
          ? `${destinationDirectory}/${name}`
          : name;
        index += 1;
      } while (await exists(`${workspacePath}/${destination}`));
    }
    const source = `${sourceWorkspace}/${entry.path}`;
    const absoluteDestination = `${workspacePath}/${destination}`;
    try {
      await copyTreeEntry(source, absoluteDestination, entry.kind);
      if (refresh) await workspace.refreshWorkspace(workspacePath);
      setSelectedPath(destination);
      setSelectedPaths(new Set([destination]));
      selectionAnchor.current = destination;
      if (entry.kind === "directory")
        setExpanded(
          (current) => new Set([...current, destinationDirectory, destination]),
        );
      setMessage(`${verb} ${entry.name} as ${name}`);
      window.setTimeout(
        () =>
          setMessage((current) =>
            !shell.messageHovered.current && current.startsWith(`${verb} `)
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
    const files = getFiles();
    const selectedPaths = store.getState().selectedPaths;
    const selected = files.filter((file) => selectedPaths.has(file.path));
    const entries = removeNestedEntries(
      selected.some((file) => file.path === entry.path) ? selected : [entry],
    );
    setFileClipboard({ entries, workspace: getWorkspace() });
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
    const fileClipboard = store.getState().fileClipboard;
    if (!fileClipboard) return;
    for (const entry of fileClipboard.entries)
      await copyEntryToDirectory(
        entry,
        fileClipboard.workspace,
        destinationDirectory,
        "Copied",
        false,
      );
    if (getWorkspace()) await workspace.refreshWorkspace(getWorkspace());
    setContextMenu(null);
  };

  const duplicateEntry = async (entry: DiskFile) => {
    const files = getFiles();
    const selectedPaths = store.getState().selectedPaths;
    const selected = files.filter((file) => selectedPaths.has(file.path));
    const entries = removeNestedEntries(
      selected.some((file) => file.path === entry.path) ? selected : [entry],
    );
    for (const selectedEntry of entries)
      await copyEntryToDirectory(
        selectedEntry,
        getWorkspace(),
        parentDirectory(selectedEntry.path),
        "Duplicated",
        false,
      );
    if (getWorkspace()) await workspace.refreshWorkspace(getWorkspace());
    setContextMenu(null);
  };

  const moveEntry = async (
    path: string,
    destinationDirectory: string,
    refresh = true,
  ) => {
    const files = getFiles();
    const workspacePath = getWorkspace();
    const entry = files.find((file) => file.path === path);
    if (!entry || !workspacePath) return;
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
      if (await exists(`${workspacePath}/${destination}`)) {
        setMessage(`${entry.name} already exists in that folder.`);
        return;
      }
      await rename(`${workspacePath}/${entry.path}`, `${workspacePath}/${destination}`);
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
      if (refresh) await workspace.refreshWorkspace(workspacePath);
      setMessage(`Moved ${entry.name}`);
    } catch (error) {
      setDropTargetPath(null);
      setMessage(`Could not move ${entry.name}: ${String(error)}`);
    }
  };

  const moveEntries = async (paths: string[], destinationDirectory: string) => {
    const requested = new Set(paths);
    const entries = removeNestedEntries(
      getFiles().filter((entry) => requested.has(entry.path)),
    );
    for (const entry of entries)
      await moveEntry(entry.path, destinationDirectory, false);
    if (getWorkspace()) await workspace.refreshWorkspace(getWorkspace());
  };

  const startTreeDrag = (
    event: ReactDragEvent<HTMLElement>,
    entry: DiskFile,
  ) => {
    const files = getFiles();
    const selectedPaths = store.getState().selectedPaths;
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

  const stopOsDropTimer = () => {
    window.clearTimeout(osDropTimer.current);
    osDropTimer.current = undefined;
    osDropPath.current = null;
  };
  const hover = (target: { destination: string; expand: string | null }) => {
    setDropTargetPath(target.destination);
    if (!target.expand) {
      stopOsDropTimer();
      return;
    }
    if (
      osDropPath.current === target.expand &&
      osDropTimer.current !== undefined
    )
      return;
    stopOsDropTimer();
    const path = target.expand;
    osDropPath.current = path;
    osDropTimer.current = window.setTimeout(() => {
      osDropTimer.current = undefined;
      setExpanded((current) =>
        current.has(path) ? current : new Set([...current, path]),
      );
    }, 700);
  };

  const startOsDropListener = () => {
    const workspacePath = getWorkspace();
    if (!isTauri() || !workspacePath || osDropCleanup) return;
    let unlisten: (() => void) | undefined;
    let disposed = false;
    const zoomLevel = getZoomLevel();
    void getCurrentWebview()
      .onDragDropEvent((event) => {
        if (event.payload.type === "leave") {
          stopOsDropTimer();
          setDropTargetPath(null);
          return;
        }
        const scale = /linux/i.test(navigator.platform)
          ? zoomLevel || 1
          : window.devicePixelRatio || 1;
        const target = osDropTargetAt(
          event.payload.position.x / scale,
          event.payload.position.y / scale,
        );
        if (!target) {
          stopOsDropTimer();
          setDropTargetPath(null);
          return;
        }
        if (event.payload.type === "enter" || event.payload.type === "over") {
          hover(target);
          return;
        }
        stopOsDropTimer();
        setDropTargetPath(null);
        const paths = event.payload.paths;
        if (!paths.length) return;
        setMessage(
          `Importing ${paths.length} item${paths.length === 1 ? "" : "s"}...`,
        );
        void invoke<
          { name: string; path: string | null; error: string | null }[]
        >("workspace_import_paths", {
          workspace: workspacePath,
          destination: target.destination,
          sources: paths,
        })
          .then(async (results) => {
            await workspace.refreshWorkspace(workspacePath);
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
    osDropCleanup = () => {
      disposed = true;
      unlisten?.();
      stopOsDropTimer();
    };
  };

  const stopOsDropListener = () => {
    osDropCleanup?.();
    osDropCleanup = undefined;
  };

  const currentSelection = () => {
    const files = getFiles();
    const { selectedPaths, selectedPath } = store.getState();
    return removeNestedEntries(
      files.filter(
        (file) => selectedPaths.has(file.path) || file.path === selectedPath,
      ),
    );
  };

  const selectTreeEntry = (
    event: ReactMouseEvent,
    entry: DiskFile,
    visibleEntries: DiskFile[],
  ) => {
    const { selectedPaths, selectedPath } = store.getState();
    if (event.shiftKey) {
      const anchor = selectionAnchor.current || selectedPath;
      const from = visibleEntries.findIndex((item) => item.path === anchor);
      const to = visibleEntries.findIndex((item) => item.path === entry.path);
      const range = visibleEntries.slice(
        Math.min(from < 0 ? to : from, to),
        Math.max(from < 0 ? to : from, to) + 1,
      );
      const next =
        event.ctrlKey || event.metaKey
          ? new Set(selectedPaths)
          : new Set<string>();
      range.forEach((item) => next.add(item.path));
      setSelectedPaths(next);
      setSelectedPath(entry.path);
      return false;
    }
    if (event.ctrlKey || event.metaKey) {
      const next = new Set(
        selectedPaths.size ? selectedPaths : selectedPath ? [selectedPath] : [],
      );
      if (next.has(entry.path)) next.delete(entry.path);
      else next.add(entry.path);
      setSelectedPaths(next);
      setSelectedPath(
        next.has(entry.path) ? entry.path : ([...next].at(-1) ?? ""),
      );
      if (!next.size) setSelectedDirectory("");
      if (!selectionAnchor.current) setSelectionAnchor(entry.path);
      return false;
    }
    setSelectedPaths(new Set([entry.path]));
    setSelectedPath(entry.path);
    setSelectionAnchor(entry.path);
    return true;
  };

  const selectContextEntry = (entry: DiskFile) => {
    const { selectedPaths } = store.getState();
    if (!selectedPaths.has(entry.path)) {
      setSelectedPaths(new Set([entry.path]));
      setSelectedPath(entry.path);
      setSelectionAnchor(entry.path);
    } else {
      setSelectedPath(entry.path);
    }
  };

  const resetForWorkspace = () => {
    store.setState({
      selectedDirectory: "",
      selectedPaths: new Set(),
      selectedPath: "",
      newItemKind: null,
      newItemName: "",
      renamingPath: "",
      renameName: "",
      contextMenu: null,
      undoStack: [],
      dropTargetPath: null,
      searchOpen: false,
      filter: "",
    });
    expandedState.reset();
    selectionAnchor.current = "";
  };

  const remapSelection = (remap: (path: string) => string) => {
    const { selectedPath, selectedDirectory, selectedPaths } = store.getState();
    if (selectedPath) setSelectedPath(remap(selectedPath));
    if (selectedDirectory) setSelectedDirectory(remap(selectedDirectory));
    if (selectedPaths.size)
      setSelectedPaths((current) => {
        const next = new Set<string>();
        for (const path of current) next.add(remap(path));
        return next;
      });
    selectionAnchor.current = remap(selectionAnchor.current);
  };

  return {
    ...store,
    expanded: expandedState,
    selectionAnchor,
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
    copyEntry,
    pasteEntry,
    duplicateEntry,
    moveEntry,
    moveEntries,
    startTreeDrag,
    handleTreeDragOver,
    handleTreeDrop,
    startOsDropListener,
    stopOsDropListener,
    currentSelection,
    selectTreeEntry,
    selectContextEntry,
    resetForWorkspace,
    remapSelection,
    setSelectedPath,
    setSelectedPaths,
    setSelectedDirectory,
    setExpanded,
    setSelectionAnchor,
    setContextMenu,
    setDropTargetPath,
    setViewerOpen,
    setFileClipboard,
    setUndoStack,
  };
}

function createExpandedStore() {
  const store = createStore<{ expanded: Set<string> }>({ expanded: new Set<string>() });
  return {
    ...store,
    setExpanded(
      update: Set<string> | ((current: Set<string>) => Set<string>),
    ) {
      const current = store.getState().expanded;
      const next = typeof update === "function" ? update(current) : update;
      if (next !== current) store.setState({ expanded: next });
    },
    reset() {
      store.setState({ expanded: new Set<string>() });
    },
  };
}

export type FileTreeStore = ReturnType<typeof createFileTreeStore>;
