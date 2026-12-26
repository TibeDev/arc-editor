import { invoke } from "@tauri-apps/api/core";
import type * as Monaco from "monaco-editor";
import { collectSplitIds, insertSplit, pruneLayout, resizeLayout } from "../../lib/splitLayout";
import type { GroupId, LayoutNode, SplitPlacement } from "../../lib/splitLayout";
import {
  contentFingerprint,
  extensionOf,
  prettierFormat,
} from "../../lib/files";
import type { DiskFile } from "../../lib/files";
import { getModel, disposeModel } from "../../lib/monaco";
import type { AppSettings } from "../../lib/settings";
import { askDirtyChoice, editorFlushDelay, isImageName } from "../helpers";
import {
  EditorSessionGate,
  loadEditorSessionWithMigration,
  restoreEditorSession,
  saveEditorSession,
} from "../editorSession";
import { applyingExternalModelEdit } from "../EditorArea/EditorPane/EditorPane";
import { PREVIEW_PREFIX } from "../constants";
import { isPanelTabKey } from "../tabs";
import type { EditorFile, EditorGroup, OpenFile, TerminalSession } from "../types";
import { createStore } from "./store";
import type { Store } from "./store";

export type EditorPluginRuntime = {
  applyWillSave: (path: string, content: string) => Promise<string>;
  emitEvent: (event: string, payload: unknown) => void;
  formatWithPlugins: (
    path: string,
    name: string,
    content: string,
  ) => Promise<string | null>;
};

export type EditorState = {
  openFiles: OpenFile[];
  groups: EditorGroup[];
  layout: LayoutNode;
  activeGroupId: GroupId;
  diskConflicts: Set<string>;
  revealRequest: { path: string; line: number; nonce: number } | null;
  lastActiveEditorPathState: string;
  contents: Map<string, string>;
  lastDiskWrite: Map<string, string>;
  pendingEditorContent: Set<string>;
};

export type EditorStoreDeps = {
  getWorkspace: () => string;
  getSettings: () => AppSettings;
  getFiles: () => DiskFile[];
  setMessage: (update: string | ((current: string) => string)) => void;
  messageHovered: { current: boolean };
  getRuntime: () => EditorPluginRuntime | null;
  getTerminals: () => TerminalSession[];
  closeTerminalForTab: (key: string) => void;
  removePreview: (key: string) => void;
  onShowTab?: () => void;
  showEditor?: () => void;
  showAgentsScreen?: () => void;
};

export function createEditorStore(deps: EditorStoreDeps) {
  const store: Store<EditorState> = createStore<EditorState>({
    openFiles: [],
    groups: [{ id: "group-1", activePath: "", tabs: [] }],
    layout: { type: "group", groupId: "group-1" },
    activeGroupId: "group-1",
    diskConflicts: new Set<string>(),
    revealRequest: null,
    lastActiveEditorPathState: "",
    contents: new Map<string, string>(),
    lastDiskWrite: new Map<string, string>(),
    pendingEditorContent: new Set<string>(),
  });
  const editorViews = {
    current: new Map<string, Map<GroupId, Monaco.editor.IStandaloneCodeEditor>>(),
  };
  const sessionGate = new EditorSessionGate();
  const openingPaths = new Set<string>();
  let pendingEditorTimer: number | null = null;
  let groupCounter = 1;
  let splitCounter = 0;
  let revealNonce = 0;

  const setMessage = deps.setMessage;

  const normalizeGroups = (nextGroups: EditorGroup[], preferredId?: GroupId) => {
    const current = store.getState();
    const activeGroupId = current.activeGroupId;
    const populated = nextGroups.filter((group) => group.tabs.length > 0);
    const emptyFallback =
      nextGroups.find((group) => group.id === preferredId) ??
      nextGroups.find((group) => group.id === activeGroupId) ??
      nextGroups[0] ?? { id: `group-${++groupCounter}`, activePath: "", tabs: [] };
    const kept = populated.length ? populated : [emptyFallback];
    const keptIds = new Set(kept.map((group) => group.id));
    store.setState({
      groups: kept,
      layout:
        pruneLayout(current.layout, keptIds) ?? {
          type: "group",
          groupId: kept[0].id,
        },
      activeGroupId:
        preferredId && keptIds.has(preferredId)
          ? preferredId
          : keptIds.has(activeGroupId)
            ? activeGroupId
            : kept[0].id,
    });
  };

  const createSplitGroup = (
    targetId: GroupId,
    placement: SplitPlacement,
    ratio = 0.5,
  ) => {
    const newGroupId = `group-${++groupCounter}`;
    const splitId = `split-${++splitCounter}`;
    const current = store.getState();
    store.setState({
      groups: current.groups.some((group) => group.id === newGroupId)
        ? current.groups
        : [...current.groups, { id: newGroupId, activePath: "", tabs: [] }],
      layout: insertSplit(
        current.layout,
        targetId,
        newGroupId,
        placement,
        splitId,
        ratio,
      ),
      activeGroupId: newGroupId,
    });
    return newGroupId;
  };

  const setActiveTab = (groupId: GroupId, path: string) => {
    store.setState({
      groups: store
        .getState()
        .groups.map((group) =>
          group.id === groupId ? { ...group, activePath: path } : group,
        ),
      activeGroupId: groupId,
    });
  };

  const showTab = (key: string, groupId?: GroupId) => {
    const targetGroupId = groupId ?? store.getState().activeGroupId;
    deps.onShowTab?.();
    store.setState({
      groups: store.getState().groups.map((group) =>
        group.id === targetGroupId
          ? {
              ...group,
              activePath: key,
              tabs: group.tabs.includes(key) ? group.tabs : [...group.tabs, key],
            }
          : group,
      ),
      activeGroupId: targetGroupId,
    });
  };

  const resizeSplit = (splitId: string, ratio: number) => {
    store.setState({
      layout: resizeLayout(store.getState().layout, splitId, ratio),
    });
  };

  const setActiveGroupId = (
    update: GroupId | ((current: GroupId) => GroupId),
  ) => {
    const current = store.getState().activeGroupId;
    const groupId = typeof update === "function" ? update(current) : update;
    if (current !== groupId) store.setState({ activeGroupId: groupId });
  };

  const setGroups = (
    update: EditorGroup[] | ((current: EditorGroup[]) => EditorGroup[]),
  ) => {
    const current = store.getState().groups;
    store.setState({
      groups: typeof update === "function" ? update(current) : update,
    });
  };

  const setLayout = (layout: LayoutNode) => store.setState({ layout });

  const setOpenFiles = (
    update: OpenFile[] | ((current: OpenFile[]) => OpenFile[]),
  ) => {
    const current = store.getState().openFiles;
    store.setState({
      openFiles: typeof update === "function" ? update(current) : update,
    });
  };

  const removeDiskConflict = (path: string) => {
    const current = store.getState().diskConflicts;
    if (!current.has(path)) return;
    const next = new Set(current);
    next.delete(path);
    store.setState({ diskConflicts: next });
  };

  const resetWorkspaceEditor = () => {
    store.setState({
      openFiles: [],
      groups: [
        {
          id: "group-1",
          activePath: "",
          tabs: [],
        },
      ],
      layout: { type: "group", groupId: "group-1" },
      activeGroupId: "group-1",
      diskConflicts: new Set<string>(),
    });
    store.getState().contents.clear();
    store.getState().lastDiskWrite.clear();
    store.getState().pendingEditorContent.clear();
    groupCounter = 1;
    splitCounter = 0;
  };

  const openFile = async (
    file: DiskFile,
    targetGroupId?: GroupId,
    options: { keepSource?: boolean } = {},
  ) => {
    const workspace = deps.getWorkspace();
    if (file.kind !== "file" || !workspace) return;
    const current = store.getState();
    const groupId = targetGroupId ?? current.activeGroupId;
    const existing = current.openFiles.find((entry) => entry.path === file.path);
    const assignToGroup = () => {
      const groups = store.getState().groups;
      const currentGroups = groups.some((group) => group.id === groupId)
        ? groups
        : [...groups, { id: groupId, activePath: "", tabs: [] }];
      const nextGroups = currentGroups.map((group) => {
        if (group.id === groupId) {
          return {
            ...group,
            activePath: file.path,
            tabs: group.tabs.includes(file.path)
              ? group.tabs
              : [...group.tabs, file.path],
          };
        }
        if (options.keepSource) return group;
        if (!group.tabs.includes(file.path)) return group;
        const tabs = group.tabs.filter((tab) => tab !== file.path);
        return {
          ...group,
          tabs,
          activePath:
            group.activePath === file.path
              ? (tabs.at(-1) ?? "")
              : group.activePath,
        };
      });
      normalizeGroups(nextGroups, groupId);
    };
    if (existing || openingPaths.has(file.path)) {
      assignToGroup();
      deps.showEditor?.();
      setMessage("");
      return;
    }
    openingPaths.add(file.path);
    let addedPlaceholder = false;
    const removePlaceholder = () => {
      if (!addedPlaceholder) return;
      const state = store.getState();
      if (!state.openFiles.some((entry) => entry.path === file.path)) return;
      state.contents.delete(file.path);
      setOpenFiles((current) =>
        current.filter((entry) => entry.path !== file.path),
      );
      const nextGroups = state.groups.map((group) => {
        if (!group.tabs.includes(file.path)) return group;
        const tabs = group.tabs.filter((tab) => tab !== file.path);
        return {
          ...group,
          tabs,
          activePath:
            group.activePath === file.path
              ? (tabs.at(-1) ?? "")
              : group.activePath,
        };
      });
      normalizeGroups(nextGroups, groupId);
    };
    try {
      if (!store.getState().openFiles.some((entry) => entry.path === file.path)) {
        setOpenFiles((current) => [
          ...current,
          { path: file.path, name: file.name, revision: 0, dirty: false },
        ]);
        addedPlaceholder = true;
      }
      assignToGroup();
      deps.showEditor?.();
      setMessage("");
      const absolutePath = `${workspace}/${file.path}`;
      const loaded = isImageName(file.name)
        ? null
        : await invoke<{ size: number; content: string }>("workspace_read_file", {
            path: absolutePath,
          });
      const entry = store
        .getState()
        .openFiles.find((candidate) => candidate.path === file.path);
      if (!entry) return;
      if (
        loaded &&
        loaded.size > 5 * 1024 * 1024 &&
        !window.confirm(
          `${file.name} is ${(loaded.size / (1024 * 1024)).toFixed(1)} MB. Opening it may use substantial memory. Continue?`,
        )
      ) {
        removePlaceholder();
        return;
      }
      if (entry.dirty) return;
      if (loaded !== null) {
        store.getState().contents.set(file.path, loaded.content);
        setOpenFiles((current) =>
          current.map((candidate) =>
            candidate.path === file.path
              ? { ...candidate, revision: candidate.revision + 1 }
              : candidate,
          ),
        );
      }
      deps.showEditor?.();
      setMessage("");
    } catch (error) {
      removePlaceholder();
      setMessage(`Could not open ${file.name}: ${String(error)}`);
    } finally {
      openingPaths.delete(file.path);
    }
  };

  const flushPendingEditorContent = () => {
    const pending = store.getState().pendingEditorContent;
    const paths = [...pending];
    pending.clear();
    pendingEditorTimer = null;
    const changed: { path: string; content: string }[] = [];
    for (const path of paths) {
      const model = getModel(path);
      if (!model) continue;
      const content = model.getValue();
      if (store.getState().contents.get(path) === content) continue;
      store.getState().contents.set(path, content);
      changed.push({ path, content });
    }
    const runtime = deps.getRuntime();
    for (const entry of changed) runtime?.emitEvent("editor:changed", entry);
  };

  const saveFile = async (path: string): Promise<boolean> => {
    const workspace = deps.getWorkspace();
    const settings = deps.getSettings();
    const file = store.getState().openFiles.find((entry) => entry.path === path);
    if (!file || !workspace) return false;
    if (isImageName(file.name)) return false;
    if (store.getState().pendingEditorContent.size) flushPendingEditorContent();
    const currentContent = store.getState().contents.get(path) ?? "";
    let content: string;
    let formatFailed = false;
    const runtime = deps.getRuntime();
    try {
      const willSaveContent =
        (await runtime?.applyWillSave(path, currentContent)) ?? currentContent;
      content = willSaveContent;
      if (settings.prettierOnSave) {
        try {
          content =
            (await prettierFormat(file.name, willSaveContent)) ??
            willSaveContent;
        } catch {
          formatFailed = true;
        }
      }
    } catch (error) {
      setMessage(`Could not save ${file.name}: ${String(error)}`);
      return false;
    }
    try {
      const target = `${workspace}/${file.path}`;
      await invoke("workspace_save_file", { path: target, content });
      if (store.getState().pendingEditorContent.size) flushPendingEditorContent();
      const latestContent = store.getState().contents.get(path) ?? "";
      const editedDuringSave = latestContent !== currentContent;
      if (!editedDuringSave) store.getState().contents.set(path, content);
      store.getState().lastDiskWrite.set(path, contentFingerprint(content));
      removeDiskConflict(path);
      setOpenFiles((current) =>
        current.map((entry) =>
          entry.path === path
            ? editedDuringSave
              ? { ...entry, dirty: latestContent !== content }
              : {
                  ...entry,
                  revision:
                    entry.revision + (content === currentContent ? 0 : 1),
                  dirty: false,
                }
            : entry,
        ),
      );
      const savedMessage = formatFailed ? "Prettier couldn't format" : "Saved";
      setMessage(savedMessage);
      runtime?.emitEvent("file:saved", { path, content });
      window.setTimeout(
        () =>
          setMessage((current) =>
            !deps.messageHovered.current && current === savedMessage
              ? ""
              : current,
          ),
        1400,
      );
      return true;
    } catch (error) {
      setMessage(`Could not save ${file.name}: ${String(error)}`);
      return false;
    }
  };

  const saveDirtyFiles = async (
    matches: (path: string) => boolean = () => true,
  ): Promise<boolean> => {
    for (const file of store.getState().openFiles)
      if (file.dirty && matches(file.path) && !(await saveFile(file.path)))
        return false;
    return true;
  };
  const saveDirtyRef = { current: saveDirtyFiles };

  const guardDirtyFiles = async (
    matches: (path: string) => boolean = () => true,
  ): Promise<boolean> => {
    const dirty = store.getState().openFiles.filter(
      (file) => file.dirty && matches(file.path),
    );
    if (!dirty.length) return true;
    const label =
      dirty.length === 1 ? dirty[0].name : `${dirty.length} files`;
    const choice = await askDirtyChoice(label);
    if (choice === "cancel") return false;
    if (choice === "save") {
      for (const file of dirty)
        if (!(await saveFile(file.path))) return false;
    }
    return true;
  };
  const dirtyGuardRef = { current: guardDirtyFiles };

  const updateFile = (path: string, content?: string, replace = false) => {
    const pending = store.getState().pendingEditorContent;
    if (content === undefined) {
      pending.add(path);
      if (pendingEditorTimer === null) {
        const delay = editorFlushDelay(getModel(path)?.getValueLength() ?? 0);
        pendingEditorTimer = window.setTimeout(
          () => flushPendingEditorContent(),
          delay,
        );
      }
      setOpenFiles((current) => {
        const file = current.find((entry) => entry.path === path);
        if (!file || (file.dirty && !replace)) return current;
        return current.map((entry) =>
          entry.path === path ? { ...entry, dirty: true } : entry,
        );
      });
      return;
    }
    pending.delete(path);
    if (store.getState().contents.get(path) === content) return;
    const model = getModel(path);
    if (model && model.getValue() !== content) {
      applyingExternalModelEdit.active = true;
      try {
        model.applyEdits([{ range: model.getFullModelRange(), text: content }]);
      } finally {
        applyingExternalModelEdit.active = false;
      }
    }
    store.getState().contents.set(path, content);
    deps.getRuntime()?.emitEvent("editor:changed", { path, content });
    setOpenFiles((current) => {
      const file = current.find((entry) => entry.path === path);
      if (!file || (file.dirty && !replace)) return current;
      return current.map((entry) =>
        entry.path === path
          ? {
              ...entry,
              dirty: true,
              revision: entry.revision + (replace ? 1 : 0),
            }
          : entry,
      );
    });
  };

  const formatFile = async (path: string) => {
    const file = store.getState().openFiles.find((entry) => entry.path === path);
    if (!file) return;
    const content = store.getState().contents.get(path) ?? "";
    try {
      const pluginFormatted = await deps
        .getRuntime()
        ?.formatWithPlugins(path, file.name, content);
      const formatted =
        pluginFormatted ?? (await prettierFormat(file.name, content));
      if (formatted === null) {
        setMessage(
          `Prettier does not support .${extensionOf(file.name) || "txt"} files.`,
        );
        return;
      }
      updateFile(path, formatted, true);
      setMessage("Formatted");
      window.setTimeout(
        () =>
          setMessage((current) =>
            !deps.messageHovered.current && current === "Formatted"
              ? ""
              : current,
          ),
        1400,
      );
    } catch {
      setMessage("Prettier couldn't format");
    }
  };

  const reloadFromDisk = async (path: string) => {
    const workspace = deps.getWorkspace();
    if (!workspace) return;
    removeDiskConflict(path);
    const file = store
      .getState()
      .openFiles.find((entry) => entry.path === path);
    if (!file) return;
    try {
      const { content } = await invoke<{ size: number; content: string }>(
        "workspace_read_file",
        { path: `${workspace}/${path}` },
      );
      store.getState().contents.set(path, content);
      setOpenFiles((current) =>
        current.map((entry) =>
          entry.path === path
            ? { ...entry, revision: entry.revision + 1, dirty: false }
            : entry,
        ),
      );
    } catch (error) {
      setMessage(`Could not reload ${file.name}: ${String(error)}`);
    }
  };

  const keepBuffer = (path: string) => removeDiskConflict(path);

  const closeTab = async (groupId: GroupId, path: string) => {
    const state = store.getState();
    const group = state.groups.find((entry) => entry.id === groupId);
    if (!group) return;
    const otherGroupsStillUseFile = state.groups.some(
      (entry) => entry.id !== groupId && entry.tabs.includes(path),
    );
    const terminal = deps
      .getTerminals()
      .find((entry) => entry.key === path);
    const file = state.openFiles.find((entry) => entry.path === path);
    if (!otherGroupsStillUseFile && file?.dirty && !(await saveFile(path)))
      return;
    const nextGroups = state.groups.map((entry) => {
      if (entry.id !== groupId) return entry;
      const nextTabs = entry.tabs.filter((tab) => tab !== path);
      const nextActive =
        entry.activePath === path
          ? (nextTabs[Math.max(0, entry.tabs.indexOf(path) - 1)] ?? "")
          : entry.activePath;
      return { ...entry, tabs: nextTabs, activePath: nextActive };
    });
    normalizeGroups(nextGroups, groupId);
    if (!otherGroupsStillUseFile && terminal) deps.closeTerminalForTab(path);
    if (!otherGroupsStillUseFile && path.startsWith(PREVIEW_PREFIX))
      deps.removePreview(path);
    if (!otherGroupsStillUseFile && !terminal && !path.startsWith(PREVIEW_PREFIX)) {
      store.getState().contents.delete(path);
      store.getState().lastDiskWrite.delete(path);
      window.setTimeout(() => {
        if (!editorViews.current.has(path)) disposeModel(path);
      }, 0);
      removeDiskConflict(path);
      setOpenFiles((current) =>
        current.filter((entry) => entry.path !== path),
      );
    }
  };

  const sessionSnapshot = () => {
    const state = store.getState();
    return {
      version: 1 as const,
      groups: state.groups.map((group) => ({
        ...group,
        tabs: group.tabs.filter((tab) => tab !== "internal:agents"),
        activePath:
          group.activePath === "internal:agents" ? "" : group.activePath,
      })),
      layout: state.layout,
      activeGroupId: state.activeGroupId,
    };
  };

  const flushCurrentSession = () => {
    const workspace = deps.getWorkspace();
    if (!workspace || !sessionGate.canSave(workspace)) return;
    saveEditorSession(workspace, sessionSnapshot());
  };

  const saveSession = (workspace: string) => {
    if (!workspace || !sessionGate.canSave(workspace)) return;
    saveEditorSession(workspace, sessionSnapshot());
  };

  const restoreWorkspaceSession = async (workspace: string) => {
    const token = sessionGate.begin();
    if (!workspace) return;
    const loaded = loadEditorSessionWithMigration(workspace);
    const restored = loaded
      ? await restoreEditorSession(workspace, loaded.session)
      : null;
    if (!sessionGate.isCurrent(token)) return;
    if (loaded?.openAgentsScreen) deps.showAgentsScreen?.();
    if (restored) {
      store.setState({
        contents: restored.contents,
        openFiles: restored.openFiles,
        groups: restored.groups,
        layout: restored.layout,
        activeGroupId: restored.activeGroupId,
      });
      groupCounter = restored.groups.reduce(
        (max, group) =>
          group.id.startsWith("group-")
            ? Math.max(max, Number(group.id.slice("group-".length)) || 0)
            : max,
        1,
      );
      splitCounter = collectSplitIds(restored.layout).reduce(
        (max, id) =>
          id.startsWith("split-")
            ? Math.max(max, Number(id.slice("split-".length)) || 0)
            : max,
        0,
      );
    }
    if (sessionGate.complete(workspace, token) && loaded?.migrated) {
      saveEditorSession(workspace, loaded.session);
    }
  };

  const openDroppedFile = (
    groupId: GroupId,
    path: string,
    placement?: SplitPlacement,
    selfSoleTab = false,
  ) => {
    const state = store.getState();
    if (isPanelTabKey(path)) {
      const selfSplit = Boolean(placement && selfSoleTab);
      const targetGroup = placement
        ? createSplitGroup(groupId, placement)
        : groupId;
      const currentGroups = state.groups.some((group) => group.id === targetGroup)
        ? state.groups
        : [...state.groups, { id: targetGroup, activePath: "", tabs: [] }];
      normalizeGroups(
        currentGroups.map((group) => {
          if (group.id === targetGroup)
            return {
              ...group,
              activePath: path,
              tabs: group.tabs.includes(path)
                ? group.tabs
                : [...group.tabs, path],
            };
          if (selfSplit && group.id === groupId) return group;
          if (!group.tabs.includes(path)) return group;
          const tabs = group.tabs.filter((tab) => tab !== path);
          return {
            ...group,
            tabs,
            activePath:
              group.activePath === path ? (tabs.at(-1) ?? "") : group.activePath,
          };
        }),
        targetGroup,
      );
      return;
    }
    const file = deps
      .getFiles()
      .find((entry) => entry.path === path && entry.kind === "file");
    if (!file) return;
    const selfSplit = Boolean(placement && selfSoleTab);
    const targetGroup = placement
      ? createSplitGroup(groupId, placement)
      : groupId;
    void openFile(file, targetGroup, { keepSource: selfSplit });
  };

  const remapEditorPaths = (remap: (path: string) => string) => {
    const state = store.getState();
    const contents = new Map(
      [...state.contents].map(([path, content]) => [remap(path), content]),
    );
    state.contents.clear();
    for (const [path, content] of contents) state.contents.set(path, content);
    const lastWrites = new Map(
      [...state.lastDiskWrite].map(([path, content]) => [
        remap(path),
        content,
      ]),
    );
    state.lastDiskWrite.clear();
    for (const [path, content] of lastWrites)
      state.lastDiskWrite.set(path, content);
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
    store.setState({
      diskConflicts: new Set([...state.diskConflicts].map(remap)),
    });
  };

  const getActiveEditorPath = () => {
    const state = store.getState();
    const activePath = state.groups.find(
      (group) => group.id === state.activeGroupId,
    )?.activePath;
    return activePath && state.openFiles.some((file) => file.path === activePath)
      ? activePath
      : undefined;
  };

  const setRevealLine = (path: string, line: number) => {
    revealNonce += 1;
    store.setState({ revealRequest: { path, line, nonce: revealNonce } });
  };

  const activeFileForGroup = (groupId: GroupId): EditorFile | undefined => {
    const state = store.getState();
    const group = state.groups.find((entry) => entry.id === groupId);
    if (!group) return undefined;
    const file = state.openFiles.find(
      (entry) => entry.path === group.activePath,
    );
    return file
      ? { ...file, content: state.contents.get(group.activePath) ?? "" }
      : undefined;
  };

  const setLastActiveEditorPathState = (path: string) => {
    if (store.getState().lastActiveEditorPathState !== path)
      store.setState({ lastActiveEditorPathState: path });
  };

  return {
    ...store,
    editorViews,
    sessionGate,
    dirtyGuardRef,
    saveDirtyRef,
    groupCounterRef: {
      get current() {
        return groupCounter;
      },
      set current(value: number) {
        groupCounter = value;
      },
    },
    splitCounterRef: {
      get current() {
        return splitCounter;
      },
      set current(value: number) {
        splitCounter = value;
      },
    },
    normalizeGroups,
    createSplitGroup,
    setActiveTab,
    showTab,
    resizeSplit,
    setActiveGroupId,
    setGroups,
    setLayout,
    setOpenFiles,
    resetWorkspaceEditor,
    openFile,
    openDroppedFile,
    saveFile,
    saveDirtyFiles,
    guardDirtyFiles,
    updateFile,
    formatFile,
    reloadFromDisk,
    keepBuffer,
    closeTab,
    flushCurrentSession,
    saveSession,
    restoreWorkspaceSession,
    remapPaths: remapEditorPaths,
    getActiveEditorPath,
    setRevealLine,
    activeFileForGroup,
    setLastActiveEditorPathState,
  };
}

export type EditorStore = ReturnType<typeof createEditorStore>;
