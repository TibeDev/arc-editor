//#region Import stuff
import {
  Fragment,
  lazy,
  Suspense,
  useCallback,
  useDeferredValue,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type {
  DragEvent as ReactDragEvent,
  MouseEvent as ReactMouseEvent,
  PointerEvent as ReactPointerEvent,
  CSSProperties,
  ReactNode,
  SetStateAction,
} from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { getVersion } from "@tauri-apps/api/app";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  exists,
  mkdir,
  readTextFile,
  remove,
  stat,
  writeTextFile,
} from "@tauri-apps/plugin-fs";
import {
  Bug,
  CircleDot,
  FolderOpen,
  GitBranch,
  MessagesSquare,
  Play,
  Puzzle,
  Settings as SettingsIcon,
  WandSparkles,
  Terminal as TerminalIcon,
} from "lucide-react";
import { ToolbarGroupButton } from "./app/ToolbarGroupButton";
import { ToolbarIconPicker } from "./app/ToolbarIconPicker";
import type { ToolbarIconPickerAnchor } from "./app/ToolbarIconPicker";
import { appDataDir, homeDir, join } from "@tauri-apps/api/path";
import TitleBar from "./components/TitleBar";
import { Button, IconButton, usePopoverLayer } from "./ui";
import "./styles/pluginExtensions.css";
import "./styles/layout-overrides.css";
import "./styles/app-themes.css";
import { forgetTerminalOutput } from "./lib/terminalOutput";
import { getModel, disposeModel, trimModels } from "./lib/monaco";
import { createResizeSmoother, setResizeCursor } from "./lib/resizeSmoother";
import type { ResizeSmoother } from "./lib/resizeSmoother";
import {
  groupToolbarItem,
  isToolbarGroupKey,
  moveToolbarEntry,
  newToolbarGroupId,
  parseToolbarLayout,
  removeToolbarGroup,
  renameToolbarGroup,
  setToolbarGroupIcon,
  TOOLBAR_GROUPS_KEY,
  TOOLBAR_ORDER_KEY,
  toolbarGroupForItem,
  toolbarGroupKey,
  ungroupToolbarItem,
} from "./app/toolbarGroups";
import type { ToolbarGroup, ToolbarLayout } from "./app/toolbarGroups";
import type {
  PluginStatusItem,
  PluginToolbarAction,
  PluginToolbarGroup,
} from "./lib/pluginRuntime";
import { resolveInterfaceFont } from "./lib/settings";
import { rememberSettingsCategory } from "./lib/settingsIndex";
import {
  contentFingerprint,
  extensionOf,
  prettierFormat,
  removeNestedEntries,
} from "./lib/files";
import type { DiskFile, TreeNode } from "./lib/files";
import { collectSplitIds } from "./lib/splitLayout";
import type { GroupId, LayoutNode, SplitPlacement } from "./lib/splitLayout";
import { AGENT_KIT_FILES, launchPrompt } from "./lib/agent/kit";
import type { BuilderLaunch } from "./components/BuildWizard";
import type { IssueChatSeed } from "./lib/agents/types";
import { store } from "./lib/agents/store";
import { openFolder } from "./lib/openFolder";
import { applyingExternalModelEdit, EditorPane } from "./app/EditorPane";
import { CommandPalette } from "./app/CommandPalette";
import { EditorArea } from "./app/EditorArea";
import { ProfileBar } from "./app/ProfileBar";
import { ContextMenus } from "./app/ContextMenus";
import { FileExplorer } from "./app/FileExplorer";
import { useCommandPalette } from "./app/hooks/useCommandPalette";
import { useDebugController } from "./app/hooks/useDebugController";
import { useEditorLayout } from "./app/hooks/useEditorLayout";
import { useFileClipboard } from "./app/hooks/useFileClipboard";
import { useFileTreeActions } from "./app/hooks/useFileTreeActions";
import { useKeyboard } from "./app/hooks/useKeyboard";
import { useMarketplaceDeepLinks } from "./app/hooks/useMarketplaceDeepLinks";
import { usePluginHost } from "./app/hooks/usePluginHost";
import { useProfileSync } from "./app/hooks/useProfileSync";
import { useSettings } from "./app/hooks/useSettings";
import { useTerminalsAndPreviews } from "./app/hooks/useTerminalsAndPreviews";
import { useThemes } from "./app/hooks/useThemes";
import { useUpdater } from "./app/hooks/useUpdater";
import { useWorkspaceFiles } from "./app/hooks/useWorkspaceFiles";
import { PluginToolbarIcon } from "./app/FileIcon";
import {
  EditorSessionGate,
  loadEditorSession,
  restoreEditorSession,
  saveEditorSession,
} from "./app/editorSession";
import { isLightTheme } from "./app/brand";
import { isPanelTabKey } from "./app/tabs";
import { requestWorkspaceAccess } from "./app/PluginViewHost";
import { SplitContainer } from "./app/SplitContainer";
import { UpdateBanner } from "./app/UpdateBanner";
import { WelcomeScreen } from "./app/WelcomeScreen";
import DebugToolbar from "./components/DebugToolbar";
import {
  AGENTS_TAB_KEY,
  BUILDER_TAB_KEY,
  DEBUG_CONSOLE_TAB_KEY,
  GITHUB_TAB_KEY,
  ISSUES_TAB_KEY,
  MIN_VIEWER_WIDTH,
  PLUGIN_TAB_KEY,
  PREVIEW_PREFIX,
  RUN_DEBUG_TAB_KEY,
} from "./app/constants";
import {
  isRemovedPath,
  planFsEvents,
  remapPathForRenames,
  remapSelectionPath,
  touchesRename,
} from "./app/fsEvents";
import {
  askDirtyChoice,
  editorFlushDelay,
  HIDDEN_TOOLBAR_ACTIONS_KEY,
  isImageName,
  parseHiddenToolbarActions,
  setHiddenToolbarAction,
} from "./app/helpers";
import type {
  EditorGroup,
  FileClipboard,
  FsEvent,
  OpenFile,
} from "./app/types";
// #endregion

const SettingsPanel = lazy(() => import("./components/SettingsPanel"));
const IssuesPanel = lazy(() =>
  import("./components/agents/DesktopAgentsWorkspace").then((module) => ({
    default: module.DesktopIssuesPanel,
  })),
);
const PluginPanel = lazy(() => import("./components/PluginPanel"));
const ThemeMaker = lazy(() => import("./components/ThemeMaker"));
const BuildWizard = lazy(() => import("./components/BuildWizard"));
const AgentsWorkspace = lazy(
  () => import("./components/agents/DesktopAgentsWorkspace"),
);
const RunDebugPanel = lazy(() => import("./components/RunDebugPanel"));
const DebugConsole = lazy(() => import("./components/DebugConsole"));

function App() {
  // #region App state
  const {
    settings,
    setSettings,
    settingsRef,
    editorBackgroundUrl,
    updateSettings: commitSettings,
  } = useSettings();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [themeMakerOpen, setThemeMakerOpen] = useState(false);
  const [revealRequest, setRevealRequest] = useState<{
    path: string;
    line: number;
    nonce: number;
  } | null>(null);
  const revealNonceRef = useRef(0);
  const [builderInitialTarget, setBuilderInitialTarget] = useState<
    "plugin" | "theme" | "app-theme" | undefined
  >(undefined);
  const [builderIntentKey, setBuilderIntentKey] = useState(0);
  const [appVersion, setAppVersion] = useState(() => (isTauri() ? "" : "dev"));
  const [openFiles, setOpenFiles] = useState<OpenFile[]>([]);
  const fileContents = useRef(new Map<string, string>());
  const pendingEditorContent = useRef(new Set<string>());
  const pendingEditorTimer = useRef<number | null>(null);
  const [diskConflicts, setDiskConflicts] = useState<Set<string>>(new Set());
  const lastDiskWrite = useRef(new Map<string, string>());
  const openFilesRef = useRef<OpenFile[]>([]);
  const openingPaths = useRef(new Set<string>());
  const dirtyGuardRef = useRef<
    (matches?: (path: string) => boolean) => Promise<boolean>
  >(async () => true);
  const flushBeforeCloseRef = useRef<() => Promise<void>>(
    async () => undefined,
  );
  const saveDirtyRef = useRef<
    (matches?: (path: string) => boolean) => Promise<boolean>
  >(async () => true);
  const groupsRef = useRef<EditorGroup[]>([]);
  const sessionGate = useRef(new EditorSessionGate());
  const processFsEventsRef = useRef<(events: FsEvent[]) => Promise<void>>(
    async () => undefined,
  );
  const selectionEventAt = useRef(0);
  const lastActiveEditorPath = useRef("");
  const [lastActiveEditorPathState, setLastActiveEditorPathState] = useState("");
  const pluginEmitRef = useRef<(event: string, payload: unknown) => void>(
    () => undefined,
  );
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [fileClipboard, setFileClipboard] = useState<FileClipboard | null>(
    null,
  );
  const [viewerOpen, setViewerOpen] = useState(true);
  const [viewerPreviewWidth, setViewerPreviewWidth] = useState<number | null>(
    null,
  );
  const [searchOpen, setSearchOpen] = useState(false);
  const [filter, setFilter] = useState("");
  const [message, setMessage] = useState("");
  const {
    workspace,
    setWorkspace,
    files,
    setFiles,
    tree,
    refreshWorkspace,
    watcherRoot,
    allowedHiddenPaths,
  } = useWorkspaceFiles({
    showHiddenFiles: settings.showHiddenFiles,
    processFsEventsRef,
    setMessage,
  });
  const {
    themes,
    customThemeIds,
    appThemes,
    customAppThemeIds,
    activeTheme,
    activeAppTheme,
    customAppThemeCss,
    themesReady,
    dynamicThemeCss,
    handleThemePreview,
    updateSettings,
    refreshThemes,
    persistTheme,
    installMarketplaceTheme,
    createTheme,
    createAppTheme,
    deleteTheme,
    deleteAppTheme,
    openAppThemesFolder,
    openThemeFolder,
    saveThemeFile,
    replaceCustomThemes,
    replaceCustomAppThemes,
    reloadAppThemeList,
    setThemePreview,
  } = useThemes({
    settings,
    setSettings,
    commitSettings,
    themeMakerOpen,
    setThemeMakerOpen,
    setSettingsOpen,
    setMessage,
  });
  const {
    groups,
    setGroups,
    layout,
    setLayout,
    activeGroupId,
    setActiveGroupId,
    editorViews,
    normalizeGroups,
    createSplitGroup,
    setActiveTab,
    showTab,
    resizeSplit,
    groupCounter: groupCounterRef,
    splitCounter: splitCounterRef,
  } = useEditorLayout({ setSettingsOpen, setThemeMakerOpen, setMessage });
  const layoutRef = useRef(layout);
  const activeGroupIdRef = useRef(activeGroupId);
  const workspaceRef = useRef(workspace);
  const {
    terminals,
    setTerminals,
    previews,
    setPreviews,
    updateTerminalTitle,
    openTerminal,
    openRunTerminal,
    openProjectTerminal,
    openPreview,
    addPreviewTab,
    updatePreview,
    closePreviewTab,
    activatePreviewTab,
  } = useTerminalsAndPreviews({
    workspace,
    activeGroupId,
    groups,
    showTab,
    createSplitGroup,
    emitEvent: (event, payload) => pluginEmitRef.current(event, payload),
    setMessage,
  });
  const {
    availableUpdate,
    dismissedUpdateVersion,
    setDismissedUpdateVersion,
    updateChecking,
    updateInstalling,
    updateProgress,
    updatePercent,
    updateError,
    checkForUpdates,
    installUpdate,
  } = useUpdater({
    settings,
    settingsRef,
    openFilesRef,
    dirtyGuardRef,
    setMessage,
  });
  const [toolbarLayout, setToolbarLayout] = useState<ToolbarLayout>(() =>
    parseToolbarLayout(
      localStorage.getItem(TOOLBAR_GROUPS_KEY),
      localStorage.getItem(TOOLBAR_ORDER_KEY),
    ),
  );
  useEffect(() => {
    localStorage.setItem(TOOLBAR_GROUPS_KEY, JSON.stringify(toolbarLayout));
  }, [toolbarLayout]);
  const [openToolbarGroup, setOpenToolbarGroup] = useState<string | null>(null);
  const [toolbarDrag, setToolbarDrag] = useState<{
    sourceId: string;
    targetId: string;
    after: boolean;
    group: boolean;
  } | null>(null);
  const [hiddenPluginActionIds, setHiddenPluginActionIds] = useState<
    string[]
  >(() =>
    parseHiddenToolbarActions(
      localStorage.getItem(HIDDEN_TOOLBAR_ACTIONS_KEY),
    ),
  );
  const setHiddenToolbarActions = useCallback(
    (update: SetStateAction<string[]>) => {
      setHiddenPluginActionIds((current) => {
        const next = typeof update === "function" ? update(current) : update;
        localStorage.setItem(
          HIDDEN_TOOLBAR_ACTIONS_KEY,
          JSON.stringify(next),
        );
        return next;
      });
    },
    [],
  );
  const [pluginToolbarMenu, setPluginToolbarMenu] = useState<{
    target:
      | { kind: "action"; actionId: string }
      | { kind: "group"; groupId: string; plugin: boolean };
  } | null>(null);
  const [toolbarIconPicker, setToolbarIconPicker] = useState<{
    groupId: string;
    anchor: ToolbarIconPickerAnchor | null;
  } | null>(null);
  const pluginToolbarMenuRef = useRef<HTMLDivElement | null>(null);
  const pluginToolbarMenuTrigger = useRef<HTMLElement | null>(null);
  usePopoverLayer(pluginToolbarMenuRef, Boolean(pluginToolbarMenu));
  useLayoutEffect(() => {
    if (!pluginToolbarMenu) return;
    const menu = pluginToolbarMenuRef.current;
    const trigger = pluginToolbarMenuTrigger.current;
    if (!menu || !trigger) return;
    const rect = trigger.getBoundingClientRect();
    const width = menu.offsetWidth;
    const height = menu.offsetHeight;
    const left = Math.max(
      8,
      Math.min(rect.left + rect.width / 2 - width / 2, window.innerWidth - width - 8),
    );
    const above = rect.top - height - 8;
    const top =
      above >= 8
        ? above
        : Math.max(
            8,
            Math.min(rect.bottom + 8, window.innerHeight - height - 8),
          );
    menu.style.left = `${left}px`;
    menu.style.top = `${top}px`;
    menu.style.visibility = "visible";
  }, [pluginToolbarMenu]);
  const messageHovered = useRef(false);
  useEffect(() => {
    if (!pluginToolbarMenu) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setPluginToolbarMenu(null);
        pluginToolbarMenuTrigger.current?.focus();
      }
    };
    window.addEventListener("keydown", closeOnEscape);
    window.requestAnimationFrame(() => {
      document.querySelector<HTMLElement>(".context-menu[aria-label^='Toolbar'] .ui-menu-item")?.focus();
    });
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [pluginToolbarMenu]);
  useEffect(() => {
    if (
      !message ||
      !settings.notificationsEnabled ||
      !settings.notificationAutoDismiss
    )
      return;
    const timer = window.setTimeout(
      () => {
        if (messageHovered.current) return;
        setMessage((current) => (current === message ? "" : current));
      },
      Math.max(1, settings.notificationDuration) * 1000,
    );
    return () => window.clearTimeout(timer);
  }, [
    message,
    settings.notificationsEnabled,
    settings.notificationAutoDismiss,
    settings.notificationDuration,
  ]);
  const {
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
  } = useFileTreeActions({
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
  });
  const {
    dropTargetPath,
    setDropTargetPath,
    copyEntry,
    pasteEntry,
    duplicateEntry,
    startTreeDrag,
    handleTreeDragOver,
    handleTreeDrop,
  } = useFileClipboard({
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
    zoomLevel: settings.zoomLevel,
  });
  const [treeScrollTop, setTreeScrollTop] = useState(0);
  const [treeViewportHeight, setTreeViewportHeight] = useState(480);
  const folderDialogOpen = useRef(false);
  const historyRestoreStarted = useRef(false);
  const viewerDrag = useRef<{
    startX: number;
    startWidth: number;
    pointerId: number;
    pendingWidth: number;
    targetWidth: number;
    collapsed: boolean;
    mounted: boolean;
  } | null>(null);
  const fileExplorerRef = useRef<HTMLElement>(null);
  const applyViewerWidth = (width: number) => {
    const element = fileExplorerRef.current;
    if (!element) return;
    element.style.width = `${width}px`;
    element.style.flexBasis = `${width}px`;
    element.style.minWidth = width < MIN_VIEWER_WIDTH ? "0px" : "";
  };
  useLayoutEffect(() => {
    if (viewerPreviewWidth !== null) applyViewerWidth(viewerPreviewWidth);
  }, [viewerPreviewWidth]);
  const viewerSmoother = useRef<ResizeSmoother | null>(null);
  const treeScrollRef = useRef<HTMLDivElement>(null);
  const treeScrollFrame = useRef<number | null>(null);
  const pendingTreeScrollTop = useRef(0);
  const visibleTreeNodes = useMemo(() => {
    const visible: { node: TreeNode; depth: number }[] = [];
    const visit = (nodes: TreeNode[], depth: number) =>
      nodes.forEach((node) => {
        visible.push({ node, depth });
        if (node.kind === "directory" && expanded.has(node.path))
          visit(node.children ?? [], depth + 1);
      });
    visit(tree, 0);
    return visible;
  }, [expanded, tree]);
  const visibleTreeEntries = useMemo(
    () => visibleTreeNodes.map(({ node }) => node),
    [visibleTreeNodes],
  );
  const treeWindowStart = Math.max(0, Math.floor(treeScrollTop / 24) - 8);
  const treeWindowEnd = Math.min(
    visibleTreeNodes.length,
    treeWindowStart + Math.ceil(treeViewportHeight / 24) + 16,
  );
  useEffect(() => {
    if (!newItemKind) return;
    const container = treeScrollRef.current;
    if (!container) return;
    const index = selectedDirectory
      ? visibleTreeNodes.findIndex(
          ({ node }) => node.path === selectedDirectory,
        )
      : -1;
    const top = Math.max(0, index) * 24;
    if (
      top < container.scrollTop ||
      top + 48 > container.scrollTop + container.clientHeight
    ) {
      container.scrollTop = Math.max(0, top - 24);
    }
  }, [newItemKind, selectedDirectory, visibleTreeNodes]);
  // #endregion

  // #region Themes and updates
  useEffect(() => {
    if (!isTauri()) return;
    void invoke("agent_notification_prefs_set", {
      enabled: settings.agentNotifications,
    }).catch(() => undefined);
  }, [settings.agentNotifications]);

  useEffect(() => {
    if (!isTauri()) return;
    void getVersion()
      .then(setAppVersion)
      .catch(() => setAppVersion(""));
  }, []);

  useEffect(() => {
    if (!isTauri()) return;
    void (async () => {
      try {
        const trashRoot = await join(await appDataDir(), "undo-trash");
        if (await exists(trashRoot))
          await remove(trashRoot, { recursive: true });
      } catch {
        // Best effort: a stale trash folder must not block startup.
      }
    })();
  }, []);

  useEffect(() => {
    if (!isTauri()) return;
    void getCurrentWindow()
      .setDecorations(!settings.titleBarEnabled)
      .catch((error: unknown) =>
        setMessage(`Could not update window decorations: ${String(error)}`),
      );
  }, [settings.titleBarEnabled]);

  // #endregion

  // #region Plugin toolbar and status actions
  const runPluginAction = async (action: PluginToolbarAction) => {
    try {
      await action.onClick();
    } catch (error) {
      setMessage(`Plugin ${action.pluginName} failed: ${String(error)}`);
    }
  };

  const runPluginStatusItem = async (item: PluginStatusItem) => {
    try {
      await item.onClick?.();
    } catch (error) {
      setMessage(`Plugin ${item.pluginName} failed: ${String(error)}`);
    }
  };

  const setPluginActionHidden = (id: string, hidden: boolean) => {
    setHiddenPluginActionIds((current) => {
      const next = setHiddenToolbarAction(current, id, hidden);
      localStorage.setItem(HIDDEN_TOOLBAR_ACTIONS_KEY, JSON.stringify(next));
      return next;
    });
    setPluginToolbarMenu(null);
  };

  const setPluginActionsHidden = (ids: string[], hidden: boolean) => {
    setHiddenPluginActionIds((current) => {
      const next = ids.reduce(
        (result, id) => setHiddenToolbarAction(result, id, hidden),
        current,
      );
      localStorage.setItem(HIDDEN_TOOLBAR_ACTIONS_KEY, JSON.stringify(next));
      return next;
    });
    setPluginToolbarMenu(null);
  };

  useEffect(() => {
    if (isTauri()) {
      void getCurrentWebview()
        .setZoom(settings.zoomLevel)
        .catch((error: unknown) =>
          setMessage(`Could not set zoom: ${String(error)}`),
        );
    } else {
      document.documentElement.style.zoom = String(settings.zoomLevel);
    }
  }, [settings.zoomLevel]);

  // #endregion

  // #region Settings, viewer resize, and theme files
  const {
    agentSpeechToTextEnabled,
    agentSpeechToTextModel,
    agentSpeechToTextActivation,
  } = settings;
  useEffect(() => {
    invoke("remote_stt_sync", {
      enabled: agentSpeechToTextEnabled,
      modelId: agentSpeechToTextModel,
      activation: agentSpeechToTextActivation,
    }).catch((error: unknown) =>
      console.warn("Could not share dictation settings with Remote", error),
    );
  }, [
    agentSpeechToTextEnabled,
    agentSpeechToTextModel,
    agentSpeechToTextActivation,
  ]);

  const beginViewerResize = (event: ReactPointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    // Closed viewer shows a 30px rail; track the pointer from that edge.
    const startWidth = viewerOpen ? settings.sidebarWidth : 30;
    const collapsed = startWidth < MIN_VIEWER_WIDTH;
    viewerDrag.current = {
      startX: event.clientX,
      startWidth,
      pointerId: event.pointerId,
      pendingWidth: startWidth,
      targetWidth: collapsed ? 0 : startWidth,
      collapsed,
      mounted: viewerOpen,
    };
    viewerSmoother.current?.reset(collapsed ? 0 : startWidth);
    setResizeCursor("col-resize");
  };

  useEffect(() => {
    const resizeSmoother = createResizeSmoother(
      applyViewerWidth,
      settings.resizeSmoothness / 100,
    );
    viewerSmoother.current = resizeSmoother;
    const handlePointerMove = (event: PointerEvent) => {
      const drag = viewerDrag.current;
      if (!drag || drag.pointerId !== event.pointerId) return;
      event.preventDefault();
      const width = Math.round(drag.startWidth + event.clientX - drag.startX);
      drag.collapsed = width < MIN_VIEWER_WIDTH;
      drag.pendingWidth = Math.max(MIN_VIEWER_WIDTH, Math.min(480, width));
      drag.targetWidth = drag.collapsed ? 0 : drag.pendingWidth;
      if (!drag.mounted) {
        if (drag.collapsed) return;
        drag.mounted = true;
        resizeSmoother.reset(drag.pendingWidth);
        setViewerPreviewWidth(drag.pendingWidth);
        return;
      }
      resizeSmoother.setTarget(drag.targetWidth);
    };
    const finishResize = (event?: Event) => {
      const drag = viewerDrag.current;
      if (!drag) return;
      if (event instanceof PointerEvent && drag.pointerId !== event.pointerId)
        return;
      resizeSmoother.finish();
      viewerDrag.current = null;
      setResizeCursor(null);
      setViewerOpen(!drag.collapsed);
      setViewerPreviewWidth(null);
      if (!drag.collapsed) updateSettings({ sidebarWidth: drag.pendingWidth });
    };
    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", finishResize);
    window.addEventListener("pointercancel", finishResize);
    window.addEventListener("blur", finishResize);
    return () => {
      resizeSmoother.cancel();
      viewerSmoother.current = null;
      setResizeCursor(null);
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", finishResize);
      window.removeEventListener("pointercancel", finishResize);
      window.removeEventListener("blur", finishResize);
    };
  }, [settings.resizeSmoothness]);

  useEffect(() => {
    const preventWheelZoom = (event: WheelEvent) => {
      if (event.ctrlKey || event.metaKey) event.preventDefault();
    };
    const preventGestureZoom = (event: Event) => event.preventDefault();
    window.addEventListener("wheel", preventWheelZoom, {
      passive: false,
      capture: true,
    });
    window.addEventListener("gesturestart", preventGestureZoom, {
      passive: false,
      capture: true,
    });
    window.addEventListener("gesturechange", preventGestureZoom, {
      passive: false,
      capture: true,
    });
    window.addEventListener("gestureend", preventGestureZoom, {
      passive: false,
      capture: true,
    });
    return () => {
      window.removeEventListener("wheel", preventWheelZoom, true);
      window.removeEventListener("gesturestart", preventGestureZoom, true);
      window.removeEventListener("gesturechange", preventGestureZoom, true);
      window.removeEventListener("gestureend", preventGestureZoom, true);
    };
  }, []);

  // #endregion

  // #region Workspace watcher events
  const processFsEvents = async (events: FsEvent[]) => {
    if (!watcherRoot.current) return;
    const root = watcherRoot.current;
    const showHidden = settingsRef.current.showHiddenFiles;
    const { removals, created, renames, modified, rootGone } = planFsEvents(
      events,
      root,
      showHidden,
    );

    if (rootGone) {
      setFiles([]);
    } else if (removals.length > 0 || created.length > 0) {
      setFiles((current) => {
        const next = current.filter(
          (file) =>
            !removals.some(
              (relativePath) =>
                relativePath &&
                (file.path === relativePath ||
                  file.path.startsWith(`${relativePath}/`)),
            ),
        );
        const added: DiskFile[] = [];
        const seen = new Set(next.map((file) => file.path));
        for (const entry of created) {
          if (seen.has(entry.path)) continue;
          added.push(entry);
          seen.add(entry.path);
        }
        return added.length ? [...next, ...added] : next;
      });
    }

    const doomed = new Set<string>();
    for (const relativePath of removals) {
      if (!relativePath) continue;
      for (const file of openFilesRef.current) {
        if (
          (file.path === relativePath ||
            file.path.startsWith(`${relativePath}/`)) &&
          !file.dirty &&
          !touchesRename(file.path, renames)
        ) {
          doomed.add(file.path);
        }
      }
    }
    if (doomed.size) {
      for (const path of doomed) {
        fileContents.current.delete(path);
        lastDiskWrite.current.delete(path);
      }
      setOpenFiles((current) =>
        current.filter((file) => !doomed.has(file.path)),
      );
      normalizeGroups(
        groupsRef.current.map((group) => {
          const tabs = group.tabs.filter((tab) => !doomed.has(tab));
          return {
            ...group,
            tabs,
            activePath: doomed.has(group.activePath)
              ? (tabs.at(-1) ?? "")
              : group.activePath,
          };
        }),
      );
    }
    if (renames.size > 0) {
      const remap = remapPathForRenames(renames);
      remapPaths(remap);
      setDiskConflicts((current) => new Set([...current].map(remap)));
    }

    if (removals.length > 0 || renames.size > 0) {
      const remapSelection = (path: string) =>
        remapSelectionPath(path, renames, removals);
      if (selectedPath) setSelectedPath(remapSelection(selectedPath));
      if (selectedDirectory)
        setSelectedDirectory(remapSelection(selectedDirectory));
      if (selectedPaths.size)
        setSelectedPaths((current) => {
          const next = new Set<string>();
          for (const path of current) {
            if (!isRemovedPath(path, removals)) next.add(path);
          }
          return next;
        });
      setSelectionAnchor(remapSelection(selectionAnchor.current));
    }

    for (const relativePath of modified) {
      const open = openFilesRef.current.find(
        (file) => file.path === relativePath,
      );
      if (!open) continue;
      try {
        const content = await readTextFile(`${root}/${relativePath}`);
        const lastWritten = lastDiskWrite.current.get(relativePath);
        if (
          lastWritten !== undefined &&
          lastWritten === contentFingerprint(content)
        )
          continue;
        if (open.dirty) {
          setDiskConflicts((current) =>
            current.has(relativePath)
              ? current
              : new Set(current).add(relativePath),
          );
          continue;
        }
        fileContents.current.set(relativePath, content);
        setOpenFiles((current) =>
          current.map((file) =>
            file.path === relativePath
              ? { ...file, revision: file.revision + 1, dirty: false }
              : file,
          ),
        );
      } catch {
        // The file vanished; the follow-up remove event closes the tab.
      }
    }
  };
  // eslint-disable-next-line @nkzw/require-use-effect-arguments
  useEffect(() => {
    processFsEventsRef.current = processFsEvents;
  });

  useEffect(() => {
    openFilesRef.current = openFiles;
    groupsRef.current = groups;
    layoutRef.current = layout;
    activeGroupIdRef.current = activeGroupId;
    workspaceRef.current = workspace;
  }, [openFiles, groups, layout, activeGroupId, workspace]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const pinned = new Set<string>();
      for (const group of groupsRef.current) {
        if (group.activePath) pinned.add(group.activePath);
      }
      for (const file of openFilesRef.current) {
        if (file.dirty) pinned.add(file.path);
      }
      for (const path of pendingEditorContent.current) pinned.add(path);
      trimModels(pinned);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [groups, openFiles]);

  // #endregion

  // #region Terminals, panels, and previews
  const openGithubPanel = () => {
    if (!workspace) {
      setMessage("Open a folder first.");
      return;
    }
    showTab(GITHUB_TAB_KEY);
  };

  const openIssuesPanel = () => showTab(ISSUES_TAB_KEY);

  const openAgentsPanel = () => showTab(AGENTS_TAB_KEY);

  const startIssueChat = (seed: IssueChatSeed) => {
    store.queueChatSeed(seed);
    openAgentsPanel();
  };

  const openRemoteSettings = () => {
    rememberSettingsCategory("remote");
    setSettingsOpen(true);
  };

  const openPluginPanel = () => showTab(PLUGIN_TAB_KEY);

  const openBuilderPanel = () => {
    setBuilderInitialTarget(undefined);
    showTab(BUILDER_TAB_KEY);
  };

  const openBuilderForTheme = () => {
    openBuilderPanel();
    setBuilderInitialTarget("theme");
    setBuilderIntentKey((value) => value + 1);
  };

  const openBuilderForAppTheme = () => {
    setSettingsOpen(false);
    openBuilderPanel();
    setBuilderInitialTarget("app-theme");
    setBuilderIntentKey((value) => value + 1);
  };

  const launchBuilderAgent = async ({ target, id, brief }: BuilderLaunch) => {
    if (!isTauri())
      throw new Error("Build chats are available in Arc desktop.");
    const buildDir = await join(
      await homeDir(),
      "Arc Builds",
      `${target}-${id}`,
    );
    await mkdir(buildDir, { recursive: true });
    await writeTextFile(await join(buildDir, "brief.md"), brief);
    await Promise.all(
      Object.entries(AGENT_KIT_FILES).map(async ([name, content]) =>
        writeTextFile(await join(buildDir, name), content),
      ),
    );
    await store.ensureLoaded();
    const project = await store.addProject(buildDir);
    if (!project)
      throw new Error(
        store.getSnapshot().error ||
          "Could not add the build folder to Agents.",
      );
    store.queueChatSeed({
      projectId: project.id,
      prompt: launchPrompt(target),
      autoSend: false,
    });
    openAgentsPanel();
    setMessage(
      "Build instructions are ready in Agents. Pick a provider and model, then send.",
    );
  };

  // #endregion

  // #region Workspace refresh
  useEffect(() => {
    const element = treeScrollRef.current;
    if (!element) return;
    const updateHeight = () => setTreeViewportHeight(element.clientHeight);
    element.scrollTop = 0;
    setTreeScrollTop(0);
    updateHeight();
    const observer = new ResizeObserver(updateHeight);
    observer.observe(element);
    return () => observer.disconnect();
  }, [viewerOpen, workspace]);

  // #endregion

  // #region File copy and move
  useEffect(() => {
    if (historyRestoreStarted.current) return;
    historyRestoreStarted.current = true;
    const previousWorkspace = localStorage.getItem("arc.lastWorkspace");
    if (!previousWorkspace) return;
    void (async () => {
      try {
        if (!(await requestWorkspaceAccess(previousWorkspace))) {
          localStorage.removeItem("arc.lastWorkspace");
          setMessage("Folder access declined.");
          return;
        }
        await refreshWorkspace(previousWorkspace);
        void invoke("workspace_set_current", { root: previousWorkspace });
        setWorkspace(previousWorkspace);
        setMessage("");
      } catch {
        localStorage.removeItem("arc.lastWorkspace");
      }
    })();
  }, [refreshWorkspace, setWorkspace]);

  const flushCurrentSession = () => {
    const currentWorkspace = workspaceRef.current;
    if (!currentWorkspace || !sessionGate.current.canSave(currentWorkspace))
      return;
    saveEditorSession(currentWorkspace, {
      version: 1,
      groups: groupsRef.current,
      layout: layoutRef.current,
      activeGroupId: activeGroupIdRef.current,
    });
  };

  useEffect(() => {
    const token = sessionGate.current.begin();
    if (!workspace) return;
    let cancelled = false;
    void (async () => {
      const session = loadEditorSession(workspace);
      const restored = session
        ? await restoreEditorSession(workspace, session)
        : null;
      if (cancelled || !sessionGate.current.isCurrent(token)) return;
      if (restored) {
        fileContents.current = restored.contents;
        setOpenFiles(restored.openFiles);
        setGroups(restored.groups);
        setLayout(restored.layout);
        setActiveGroupId(restored.activeGroupId);
        groupCounterRef.current = restored.groups.reduce(
          (max, group) =>
            group.id.startsWith("group-")
              ? Math.max(
                  max,
                  Number(group.id.slice("group-".length)) || 0,
                )
              : max,
          1,
        );
        splitCounterRef.current = collectSplitIds(restored.layout).reduce(
          (max, id) =>
            id.startsWith("split-")
              ? Math.max(max, Number(id.slice("split-".length)) || 0)
              : max,
          0,
        );
      }
      sessionGate.current.complete(workspace, token);
    })();
    return () => {
      cancelled = true;
    };
  }, [workspace, setGroups, setLayout, setActiveGroupId]);

  useEffect(() => {
    if (!workspace || !sessionGate.current.canSave(workspace)) return;
    saveEditorSession(workspace, {
      version: 1,
      groups,
      layout,
      activeGroupId,
    });
  }, [workspace, groups, layout, activeGroupId]);

  // #endregion

  // #region Open, save, and close files
  const openWorkspaceAtPath = async (path?: string) => {
    const useDialog = path === undefined;
    if (useDialog) {
      if (folderDialogOpen.current) return;
      folderDialogOpen.current = true;
    }
    try {
      const selected = useDialog
        ? await invoke<string | null>("workspace_pick")
        : path;
      if (!selected) return;
      if (selected === workspace) {
        setMessage("");
        return;
      }
      if (!(await requestWorkspaceAccess(selected))) {
        setMessage("Folder access declined.");
        return;
      }
      if (!(await saveDirtyRef.current())) return;
      flushCurrentSession();
      await refreshWorkspace(selected);
      sessionGate.current.begin();
      localStorage.setItem("arc.lastWorkspace", selected);
      void invoke("workspace_set_current", { root: selected });
      terminals.forEach((terminal) => {
        forgetTerminalOutput(terminal.id);
        void invoke("terminal_close", { id: terminal.id });
      });
      setTerminals([]);
      setWorkspace(selected);
      const hadAgentsTab = groups.some((group) =>
        group.tabs.includes(AGENTS_TAB_KEY),
      );
      setOpenFiles([]);
      fileContents.current.clear();
      lastDiskWrite.current.clear();
      allowedHiddenPaths.current.clear();
      setDiskConflicts(new Set());
      for (const batch of undoStack)
        for (const entry of batch.entries)
          void remove(entry.trashedPath, {
            recursive: entry.entry.kind === "directory",
          }).catch(() => undefined);
      setUndoStack([]);
      setGroups([
        {
          id: "group-1",
          activePath: hadAgentsTab ? AGENTS_TAB_KEY : "",
          tabs: hadAgentsTab ? [AGENTS_TAB_KEY] : [],
        },
      ]);
      setLayout({ type: "group", groupId: "group-1" });
      setActiveGroupId("group-1");
      groupCounterRef.current = 1;
      splitCounterRef.current = 0;
      setExpanded(new Set());
      setSelectedDirectory("");
      setSelectedPaths(new Set());
      setSelectedPath("");
      setSelectionAnchor("");
      setNewItemKind(null);
      setNewItemName("");
      setRenamingPath("");
      setRenameName("");
      setContextMenu(null);
      setMessage("");
    } catch (error) {
      setMessage(`Could not open workspace: ${String(error)}`);
    } finally {
      if (useDialog) folderDialogOpen.current = false;
    }
  };

  const openWorkspace = () => openWorkspaceAtPath();

  const openFile = async (
    file: DiskFile,
    targetGroupId?: GroupId,
    options: { keepSource?: boolean } = {},
  ) => {
    if (file.kind !== "file" || !workspace) return;
    const groupId = targetGroupId ?? activeGroupId;
    const existing = openFiles.find((entry) => entry.path === file.path);
    const assignToGroup = () => {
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
    if (existing || openingPaths.current.has(file.path)) {
      assignToGroup();
      setMessage("");
      return;
    }
    openingPaths.current.add(file.path);
    try {
      const absolutePath = `${workspace}/${file.path}`;
      const metadata = await stat(absolutePath);
      if (
        metadata.size > 5 * 1024 * 1024 &&
        !window.confirm(
          `${file.name} is ${(metadata.size / (1024 * 1024)).toFixed(1)} MB. Opening it may use substantial memory. Continue?`,
        )
      )
        return;
      if (openFilesRef.current.some((entry) => entry.path === file.path)) {
        assignToGroup();
        setMessage("");
        return;
      }
      const content = isImageName(file.name)
        ? null
        : await readTextFile(absolutePath);
      if (content !== null) fileContents.current.set(file.path, content);
      setOpenFiles((current) => [
        ...current,
        { path: file.path, name: file.name, revision: 0, dirty: false },
      ]);
      assignToGroup();
      setMessage("");
    } catch (error) {
      setMessage(`Could not open ${file.name}: ${String(error)}`);
    } finally {
      openingPaths.current.delete(file.path);
    }
  };

  const flushPendingEditorContent = () => {
    const paths = [...pendingEditorContent.current];
    pendingEditorContent.current.clear();
    pendingEditorTimer.current = null;
    const changed: { path: string; content: string }[] = [];
    for (const path of paths) {
      const model = getModel(path);
      if (!model) continue;
      const content = model.getValue();
      if (fileContents.current.get(path) === content) continue;
      fileContents.current.set(path, content);
      changed.push({ path, content });
    }
    for (const entry of changed) pluginEmitRef.current("editor:changed", entry);
  };

  const saveFile = useCallback(
    async (path: string): Promise<boolean> => {
      const file = openFiles.find((entry) => entry.path === path);
      if (!file || !workspace) return false;
      if (isImageName(file.name)) return false;
      if (pendingEditorContent.current.size) flushPendingEditorContent();
      const currentContent = fileContents.current.get(path) ?? "";
      let content: string;
      let formatFailed = false;
      try {
        // eslint-disable-next-line react/immutability -- Plugin runtime is initialized below; this handler runs after render.
        const willSaveContent = await pluginRuntime.applyWillSave(
          path,
          currentContent,
        );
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
        if (pendingEditorContent.current.size) flushPendingEditorContent();
        const latestContent = fileContents.current.get(path) ?? "";
        const editedDuringSave = latestContent !== currentContent;
        if (!editedDuringSave) fileContents.current.set(path, content);
        lastDiskWrite.current.set(path, contentFingerprint(content));
        setDiskConflicts((current) => {
          if (!current.has(path)) return current;
          const next = new Set(current);
          next.delete(path);
          return next;
        });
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
        const savedMessage = formatFailed
          ? "Prettier couldn't format"
          : "Saved";
        setMessage(savedMessage);
        pluginRuntime.emitEvent("file:saved", { path, content });
        window.setTimeout(
          () =>
            setMessage((current) =>
              !messageHovered.current && current === savedMessage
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
    },
    [openFiles, settings.prettierOnSave, workspace],
  );

  const saveDirtyFiles = useCallback(
    async (
      matches: (path: string) => boolean = () => true,
    ): Promise<boolean> => {
      for (const file of openFilesRef.current)
        if (file.dirty && matches(file.path) && !(await saveFile(file.path)))
          return false;
      return true;
    },
    [saveFile],
  );

  const guardDirtyFiles = useCallback(
    async (
      matches: (path: string) => boolean = () => true,
    ): Promise<boolean> => {
      const dirty = openFilesRef.current.filter(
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
    },
    [saveFile],
  );

  useEffect(() => {
    saveDirtyRef.current = saveDirtyFiles;
    dirtyGuardRef.current = guardDirtyFiles;
  }, [guardDirtyFiles, saveDirtyFiles]);

  useEffect(() => {
    if (!isTauri()) return;
    let unlisten: (() => void) | undefined;
    let disposed = false;
    void getCurrentWindow()
      .onCloseRequested(async (event) => {
        event.preventDefault();
        if (!(await dirtyGuardRef.current())) return;
        await Promise.race([
          flushBeforeCloseRef.current().catch(() => undefined),
          new Promise<void>((resolve) => {
            window.setTimeout(resolve, 5000);
          }),
        ]);
        try {
          await invoke(
            settingsRef.current.closeToTray ? "app_hide_to_tray" : "app_quit",
          );
        } catch {
          await invoke("app_quit");
        }
      })
      .then((stop) => {
        if (disposed) stop();
        else unlisten = stop;
      });
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);

  const updateFile = useCallback(
    (path: string, content?: string, replace = false) => {
      if (content === undefined) {
        pendingEditorContent.current.add(path);
        if (pendingEditorTimer.current === null) {
          const delay = editorFlushDelay(getModel(path)?.getValueLength() ?? 0);
          pendingEditorTimer.current = window.setTimeout(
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
      pendingEditorContent.current.delete(path);
      if (fileContents.current.get(path) === content) return;
      const model = getModel(path);
      if (model && model.getValue() !== content) {
        applyingExternalModelEdit.active = true;
        try {
          model.applyEdits([
            { range: model.getFullModelRange(), text: content },
          ]);
        } finally {
          applyingExternalModelEdit.active = false;
        }
      }
      fileContents.current.set(path, content);
      pluginRuntime.emitEvent("editor:changed", { path, content });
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
    },
    [],
  );

  const formatFile = useCallback(
    async (path: string) => {
      const file = openFiles.find((entry) => entry.path === path);
      if (!file) return;
      const content = fileContents.current.get(path) ?? "";
      try {
        const pluginFormatted = await pluginRuntime.formatWithPlugins(
          path,
          file.name,
          content,
        );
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
              !messageHovered.current && current === "Formatted" ? "" : current,
            ),
          1400,
        );
      } catch {
        setMessage("Prettier couldn't format");
      }
    },
    [openFiles, updateFile],
  );

  const reloadFromDisk = useCallback(
    async (path: string) => {
      if (!workspace) return;
      setDiskConflicts((current) => {
        if (!current.has(path)) return current;
        const next = new Set(current);
        next.delete(path);
        return next;
      });
      const file = openFilesRef.current.find((entry) => entry.path === path);
      if (!file) return;
      try {
        const content = await readTextFile(`${workspace}/${path}`);
        fileContents.current.set(path, content);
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
    },
    [setMessage, workspace],
  );

  const keepBuffer = useCallback((path: string) => {
    setDiskConflicts((current) => {
      if (!current.has(path)) return current;
      const next = new Set(current);
      next.delete(path);
      return next;
    });
  }, []);

  const closeTab = useCallback(
    async (groupId: GroupId, path: string) => {
      const group = groups.find((entry) => entry.id === groupId);
      if (!group) return;
      const otherGroupsStillUseFile = groups.some(
        (entry) => entry.id !== groupId && entry.tabs.includes(path),
      );
      const terminal = terminals.find((entry) => entry.key === path);
      const file = openFiles.find((entry) => entry.path === path);
      if (!otherGroupsStillUseFile && file?.dirty && !(await saveFile(path)))
        return;
      const nextGroups = groups.map((entry) => {
        if (entry.id !== groupId) return entry;
        const nextTabs = entry.tabs.filter((tab) => tab !== path);
        const nextActive =
          entry.activePath === path
            ? (nextTabs[Math.max(0, entry.tabs.indexOf(path) - 1)] ?? "")
            : entry.activePath;
        return { ...entry, tabs: nextTabs, activePath: nextActive };
      });
      normalizeGroups(nextGroups, groupId);
      if (!otherGroupsStillUseFile && terminal) {
        setTerminals((current) =>
          current.filter((entry) => entry.id !== terminal.id),
        );
        forgetTerminalOutput(terminal.id);
        void invoke("terminal_close", { id: terminal.id }).catch(
          (error: unknown) =>
            setMessage(`Could not close terminal: ${String(error)}`),
        );
        pluginRuntime.emitEvent("terminal:closed", { id: terminal.id });
      }
      if (!otherGroupsStillUseFile && path.startsWith(PREVIEW_PREFIX)) {
        setPreviews((current) =>
          current.filter((preview) => preview.key !== path),
        );
      }
      if (
        !otherGroupsStillUseFile &&
        !terminal &&
        !path.startsWith(PREVIEW_PREFIX)
      ) {
        fileContents.current.delete(path);
        lastDiskWrite.current.delete(path);
        window.setTimeout(() => {
          if (!editorViews.current.has(path)) disposeModel(path);
        }, 0);
        setDiskConflicts((current) => {
          if (!current.has(path)) return current;
          const next = new Set(current);
          next.delete(path);
          return next;
        });
        setOpenFiles((current) =>
          current.filter((entry) => entry.path !== path),
        );
      }
    },
    [groups, normalizeGroups, openFiles, saveFile, terminals],
  );

  // #endregion

  // #region File tree create, rename, and delete
  const openDroppedFile = (
    groupId: GroupId,
    path: string,
    placement?: SplitPlacement,
    selfSoleTab = false,
  ) => {
    if (isPanelTabKey(path)) {
      const selfSplit = Boolean(placement && selfSoleTab);
      const targetGroup = placement
        ? createSplitGroup(groupId, placement)
        : groupId;
      const currentGroups = groups.some((group) => group.id === targetGroup)
        ? groups
        : [...groups, { id: targetGroup, activePath: "", tabs: [] }];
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
              group.activePath === path
                ? (tabs.at(-1) ?? "")
                : group.activePath,
          };
        }),
        targetGroup,
      );
      return;
    }
    const file = files.find(
      (entry) => entry.path === path && entry.kind === "file",
    );
    if (!file) return;
    const selfSplit = Boolean(placement && selfSoleTab);
    const targetGroup = placement
      ? createSplitGroup(groupId, placement)
      : groupId;
    void openFile(file, targetGroup, { keepSource: selfSplit });
  };

  // #endregion

  // #region Search and file tree rendering
  const deferredFilter = useDeferredValue(filter);
  const normalizedFilter = deferredFilter.trim().toLowerCase();
  const filteredFiles = useMemo(
    () =>
      normalizedFilter
        ? files.filter(
            (file) =>
              file.kind === "file" &&
              file.path.toLowerCase().includes(normalizedFilter),
          )
        : [],
    [files, normalizedFilter],
  );

  const currentSelection = () =>
    removeNestedEntries(
      files.filter(
        (file) => selectedPaths.has(file.path) || file.path === selectedPath,
      ),
    );

  const selectTreeEntry = (event: ReactMouseEvent, entry: DiskFile) => {
    if (event.shiftKey) {
      const visible = deferredFilter.trim()
        ? filteredFiles
        : visibleTreeEntries;
      const anchor = selectionAnchor.current || selectedPath;
      const from = visible.findIndex((item) => item.path === anchor);
      const to = visible.findIndex((item) => item.path === entry.path);
      const range = visible.slice(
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
    if (!selectedPaths.has(entry.path)) {
      setSelectedPaths(new Set([entry.path]));
      setSelectedPath(entry.path);
      setSelectionAnchor(entry.path);
    } else {
      setSelectedPath(entry.path);
    }
  };

  const createAnchorVisible = useMemo(
    () =>
      Boolean(selectedDirectory) &&
      visibleTreeNodes.some(
        ({ node }) =>
          node.kind === "directory" && node.path === selectedDirectory,
      ),
    [selectedDirectory, visibleTreeNodes],
  );

  // #endregion

  // #region Plugin host
  const {
    pluginRuntime,
    openPluginView,
    activeEditorPath,
    runMonacoAction,
    getPluginEditorContext,
    getPluginEditorSnapshot,
    editorLanguageForPath,
    pluginLanguageOverrides,
    saveAll,
  } = usePluginHost({
    workspace,
    setMessage,
    openFiles,
    groups,
    activeGroupId,
    setActiveTab,
    editorViews,
    fileContents,
    terminals,
    settings,
    activeTheme,
    themes,
    appThemes,
    saveThemeFile,
    applySettings: updateSettings,
    reloadAppThemeList,
    viewerOpen,
    searchOpen,
    settingsOpen,
    themeMakerOpen,
    setViewerOpen,
    setSearchOpen,
    setSettingsOpen,
    setThemeMakerOpen,
    openPreview,
    openWorkspaceAtPath,
    openGithubPanel,
    openPluginPanel,
    openAgentsPanel,
    openBuilderPanel,
    openIssuesPanel,
    openRemoteSettings,
    openFile,
    deleteEntries,
    renameEntry,
    saveFile,
    formatFile,
    closeTab,
    createSplitGroup,
    updateFile,
    refreshWorkspace,
    files,
    openTerminal,
    pluginEmitRef,
    getAppCommands: () => appCommands,
    showTab,
    lastActiveEditorPath,
  });

  const profileSync = useProfileSync({
    settings,
    setSettings,
    themes,
    appThemes,
    themesReady,
    replaceCustomThemes,
    replaceCustomAppThemes,
    pluginRuntime,
    toolbarLayout,
    setToolbarLayout,
    hiddenToolbarActions: hiddenPluginActionIds,
    setHiddenToolbarActions,
    setMessage,
  });
  useLayoutEffect(() => {
    flushBeforeCloseRef.current = profileSync.flushBeforeClose;
  }, [profileSync.flushBeforeClose]);

  const debug = useDebugController({
    workspace,
    activeFile:
      activeEditorPath() ??
      (openFiles.some((file) => file.path === lastActiveEditorPathState)
        ? lastActiveEditorPathState
        : undefined),
    settings,
    debugAdapters: pluginRuntime.debugAdapters,
    showTab,
    openTerminal: openRunTerminal,
    openFile: (file) => openFile(file),
    revealLine: (relativePath, line) => {
      revealNonceRef.current += 1;
      setRevealRequest({
        path: relativePath,
        line,
        nonce: revealNonceRef.current,
      });
    },
    setMessage,
  });

  const openRunDebugPanel = () => {
    showTab(RUN_DEBUG_TAB_KEY);
    void debug.refreshConfigs();
  };

  const openDebugConsole = () => showTab(DEBUG_CONSOLE_TAB_KEY);

  const toggleBreakpointAtActiveLine = () => {
    const group = groups.find((entry) => entry.id === activeGroupId);
    const path = group?.activePath;
    if (!path || !openFiles.some((file) => file.path === path)) {
      setMessage("Open a file to toggle a breakpoint.");
      return;
    }
    const views = editorViews.current.get(path);
    const editor = views?.get(activeGroupId) ?? views?.values().next().value;
    const line = editor?.getPosition()?.lineNumber ?? 1;
    debug.toggleBreakpoint(path, line);
  };

  useMarketplaceDeepLinks({
    openPluginPanel,
    installPlugin: pluginRuntime.installFromMarketplace,
    installTheme: installMarketplaceTheme,
    notify: setMessage,
  });

  useEffect(() => {
    const path = activeEditorPath();
    if (path) {
      lastActiveEditorPath.current = path;
      // eslint-disable-next-line react/set-state-in-effect -- Tracks the last editable file while a terminal group is active.
      setLastActiveEditorPathState(path);
    }
    const context = getPluginEditorContext();
    pluginRuntime.emitEvent("editor:active", getPluginEditorSnapshot());
    pluginRuntime.emitEvent("editor:active-changed", context);
  }, [pluginRuntime.emitEvent, activeGroupId, groups, openFiles]);
  useEffect(() => {
    pluginRuntime.emitEvent("editor:context-changed", getPluginEditorContext());
  }, [
    pluginRuntime.emitEvent,
    activeGroupId,
    groups,
    openFiles,
    pluginLanguageOverrides,
  ]);
  const pluginEmit = pluginRuntime.emitEvent;
  useEffect(() => {
    pluginEmit("settings:changed", {
      settings,
      theme: activeTheme,
    });
  }, [pluginEmit, settings, activeTheme]);

  // #endregion

  // #region Command palette
  const {
    appCommands,
    commandPaletteOpen,
    setCommandPaletteOpen,
    commandQuery,
    setCommandQuery,
    commandItems,
    runPaletteCommand,
  } = useCommandPalette({
    openWorkspace,
    startCreating,
    openTerminal,
    setSettingsOpen,
    openAgentsPanel,
    openPluginPanel,
    openBuilderPanel,
    openGithubPanel,
    openIssuesPanel,
    openRemoteSettings,
    openPreview,
    activeEditorPath,
    saveFile,
    formatFile,
    setViewerOpen,
    runMonacoAction,
    workspaceSymbols: () => pluginRuntime.languageCommands.workspaceSymbols(),
    saveAll,
    groups,
    activeGroupId,
    closeTab,
    createSplitGroup,
    setThemeMakerOpen,
    setSearchOpen,
    openPluginView,
    pluginCommands: pluginRuntime.commands,
    pluginPanels: pluginRuntime.panels,
    setMessage,
    runActiveFile: debug.runActiveFile,
    debugActiveFile: debug.debugActiveFile,
    openRunDebugPanel,
    openDebugConsole,
    toggleBreakpoint: toggleBreakpointAtActiveLine,
    stopDebugging: () => void debug.stop(),
    restartDebugging: () => void debug.restart(),
  });

  // #endregion

  useKeyboard({
    layout,
    groups,
    activeGroupId,
    setActiveGroupId,
    setActiveTab,
    editorViews,
    commandPaletteOpen,
    setCommandPaletteOpen,
    setCommandQuery,
    contextMenu,
    setContextMenu,
    settingsOpen,
    setSettingsOpen,
    themeMakerOpen,
    setThemeMakerOpen,
    renamingPath,
    newItemKind,
    selectedPath,
    selectedPaths,
    setSelectedPath,
    setSelectedPaths,
    setSelectedDirectory,
    setSelectionAnchor,
    selectedDirectory,
    files,
    settings,
    updateSettings,
    setViewerOpen,
    fileClipboard,
    undoStack,
    workspace,
    pluginCommands: pluginRuntime.commands,
    pluginKeybindings: pluginRuntime.keybindings,
    conditionMatches: pluginRuntime.conditionMatches,
    runPaletteCommand,
    currentSelection,
    deleteEntries,
    undoDeletion,
    copyEntry,
    pasteEntry,
    startRename,
    startCreating,
    formatFile,
    saveFile,
    closeTab,
    openWorkspace,
    openTerminal,
    openPreview,
    openAgentsPanel,
    createSplitGroup,
    onDebugStart: debug.startOrContinue,
    onDebugStop: () => void debug.stop(),
    onDebugRestart: () => void debug.restart(),
    onDebugStepOver: debug.stepOver,
    onDebugStepInto: debug.stepInto,
    onDebugStepOut: debug.stepOut,
    onDebugToggleBreakpoint: toggleBreakpointAtActiveLine,
  });

  // #region Editor layout rendering
  const agentsPanel = (visible: boolean) => (
    <Suspense fallback={<div className="editor-empty" />}>
      <AgentsWorkspace
        visible={visible}
        editorWorkspace={workspace}
        editorDirtyPaths={openFiles
          .filter((file) => file.dirty)
          .map((file) => file.path)}
        confirmDirtyFiles={settings.agentConfirmDirtyFiles}
        onOpenProjectInEditor={(path) => void openWorkspaceAtPath(path)}
        onRevealProject={(path) => void openFolder(path).catch(() => undefined)}
        onSaveAllDirty={() => saveDirtyRef.current()}
        enabledProviderIds={settings.agentEnabledProviderIds}
        hiddenModelIds={settings.agentHiddenModelIds}
        sidebarWidth={settings.agentSidebarWidth}
        sidebarHidden={settings.agentSidebarHidden}
        onSidebarWidthChange={(width) =>
          updateSettings({ agentSidebarWidth: width })
        }
        onSidebarHiddenChange={(hidden) =>
          updateSettings({ agentSidebarHidden: hidden })
        }
        openInEditor={settings.agentOpenInEditor}
        onOpenInEditorChange={(editor) =>
          updateSettings({ agentOpenInEditor: editor })
        }
        theme={activeTheme}
        terminalSettings={settings}
        onOpenTerminal={openProjectTerminal}
      />
    </Suspense>
  );

  const renderEditorGroup = (group: EditorGroup) => (
    <EditorPane
      key={group.id}
      group={group}
      file={(() => {
        const file = openFiles.find((entry) => entry.path === group.activePath);
        const content = fileContents.current.get(group.activePath) ?? "";
        return file ? { ...file, content } : undefined;
      })()}
      languageId={(() => {
        const file = openFiles.find((entry) => entry.path === group.activePath);
        return file ? editorLanguageForPath(file.path, file.name) : undefined;
      })()}
      activeTerminal={terminals.find(
        (terminal) => terminal.key === group.activePath,
      )}
      terminals={terminals}
      files={openFiles}
      onActivate={setActiveGroupId}
      onChange={updateFile}
      onClose={(id, path) => void closeTab(id, path)}
      onDropFile={openDroppedFile}
      canCreateSplit={group.tabs.length > 0}
      onSelect={setActiveTab}
      onTerminalTitleChange={updateTerminalTitle}
      workspace={workspace}
      groupActive={group.id === activeGroupId}
      diskConflict={diskConflicts.has(group.activePath)}
      onConflictReload={(path) => void reloadFromDisk(path)}
      onConflictKeep={keepBuffer}
      pluginViews={pluginRuntime.panels}
      previews={previews}
      onPreviewChange={updatePreview}
      onPreviewAddTab={addPreviewTab}
      onPreviewCloseTab={closePreviewTab}
      onPreviewActivateTab={activatePreviewTab}
      previewObscured={
        commandPaletteOpen ||
        settingsOpen ||
        themeMakerOpen ||
        Boolean(contextMenu)
      }
      editorViews={editorViews}
      onSelectionChange={(path) => {
        const now = performance.now();
        if (now - selectionEventAt.current < 80) return;
        selectionEventAt.current = now;
        const context = getPluginEditorContext(path);
        pluginRuntime.emitEvent("editor:selection-changed", context);
        pluginRuntime.emitEvent("editor:context-changed", context);
      }}
      breakpointLines={debug.breakpointLinesFor(group.activePath)}
      onToggleBreakpointAt={(path, line) => debug.toggleBreakpoint(path, line)}
      onDebugStart={debug.startOrContinue}
      onDebugStop={() => void debug.stop()}
      onDebugRestart={() => void debug.restart()}
      onDebugStepOver={debug.stepOver}
      onDebugStepInto={debug.stepInto}
      onDebugStepOut={debug.stepOut}
      revealRequest={revealRequest}
      runDebugPanel={
        <Suspense fallback={<div className="editor-empty" />}>
          <RunDebugPanel
            configs={debug.configs}
            launchError={debug.launchError}
            configsLoading={debug.configsLoading}
            status={debug.status}
            frames={debug.frames}
            selectedFrameId={debug.selectedFrameId}
            scopes={debug.scopes}
            variables={debug.variables}
            expandedVariables={debug.expandedVariables}
            breakpointRows={debug.breakpointRows}
            onRunConfig={debug.runConfig}
            onDebugConfig={debug.debugConfig}
            onEditLaunchJson={() => void debug.editLaunchConfig()}
            onRefreshConfigs={() => void debug.refreshConfigs()}
            onOpenBreakpoint={(source, line) =>
              void debug.openBreakpoint(source, line)
            }
            onRemoveBreakpoint={debug.toggleBreakpointSource}
            onSelectFrame={debug.selectFrame}
            onToggleVariable={(reference) => void debug.expandVariable(reference)}
          />
        </Suspense>
      }
      debugConsolePanel={
        <Suspense fallback={<div className="editor-empty" />}>
          <DebugConsole
            output={debug.output}
            status={debug.status}
            onEvaluate={debug.evaluate}
            onClear={debug.clearOutput}
          />
        </Suspense>
      }
      builderPanel={
        <Suspense fallback={<div className="editor-empty" />}>
          <BuildWizard
            key={builderIntentKey}
            initialTarget={builderInitialTarget}
            onLaunch={launchBuilderAgent}
            onCreateStarter={async (answers) => { await createAppTheme(answers); }}
          />
        </Suspense>
      }
      agentsPanel={agentsPanel}
      agentsVisible={
        group.id === activeGroupId && group.activePath === AGENTS_TAB_KEY
      }
      issuesPanel={
        <Suspense fallback={<div className="editor-empty" />}>
          <IssuesPanel workspace={workspace} onStartChat={startIssueChat} />
        </Suspense>
      }
      pluginPanel={
        <Suspense fallback={<div className="editor-empty" />}>
          <PluginPanel
            plugins={pluginRuntime.plugins}
            pluginDirectory={pluginRuntime.pluginDirectory}
            availableBuiltins={pluginRuntime.availableBuiltins}
            panels={pluginRuntime.panels}
            toolbarActions={[
              ...pluginRuntime.actions,
              ...pluginRuntime.toolbarGroups.flatMap((group) => group.items),
            ]}
            hiddenToolbarActionIds={hiddenPluginActionIds}
            onSetToolbarActionHidden={setPluginActionHidden}
            onInstallPlugin={pluginRuntime.importFromArchive}
            onInstallBuiltin={pluginRuntime.installBuiltin}
            onInstallMarketplace={pluginRuntime.installFromMarketplace}
            onInstallTheme={installMarketplaceTheme}
            installedThemeIds={themes.map((theme) => theme.id)}
            themes={themes}
            customThemeIds={customThemeIds}
            selectedThemeId={settings.selectedTheme}
            onSelectTheme={(id) => updateSettings({ selectedTheme: id })}
            onDeleteTheme={deleteTheme}
            onTogglePlugin={(id, enabled) =>
              void pluginRuntime.setEnabled(id, enabled)
            }
            onUninstallPlugin={pluginRuntime.uninstall}
            onOpenPanel={openPluginView}
            onReloadPlugins={pluginRuntime.reloadPlugins}
            pluginsLoading={pluginRuntime.pluginsLoading}
          />
        </Suspense>
      }
      settings={settings}
      theme={activeTheme}
    />
  );

  const renderLayout = (node: LayoutNode): ReactNode => {
    if (node.type === "split") {
      return (
        <SplitContainer
          key={node.id}
          node={node}
          onResize={resizeSplit}
          smoothness={settings.resizeSmoothness}
          first={renderLayout(node.first)}
          second={renderLayout(node.second)}
        />
      );
    }
    const group = groups.find((entry) => entry.id === node.groupId);
    if (!group) return null;
    return renderEditorGroup(group);
  };

  // #endregion

  // #region Toolbar
  const themeMaker = themeMakerOpen ? (
    <Suspense fallback={null}>
      <ThemeMaker
        initialTheme={activeTheme}
        themes={themes}
        customThemeIds={customThemeIds}
        onPreview={handleThemePreview}
        onSave={(theme) =>
          void persistTheme(theme, customThemeIds.has(theme.id))
        }
        onCreate={(theme, name) => void createTheme(theme, name)}
        onOpenFolder={(theme) => void openThemeFolder(theme)}
        onOpenBuilder={openBuilderForTheme}
        onClose={() => {
          setThemePreview(null);
          setThemeMakerOpen(false);
        }}
        errorMessage={
          message.startsWith("Could not") || message.startsWith("A theme named")
            ? message
            : ""
        }
      />
    </Suspense>
  ) : null;

  const toolbarDragProps = (id: string) => ({
    draggable: true,
    onDragStart: (event: ReactDragEvent<HTMLButtonElement>) => {
      event.dataTransfer.effectAllowed = "move";
      event.dataTransfer.setData("text/plain", id);
      window.setTimeout(() => setOpenToolbarGroup(null), 0);
      setToolbarDrag({ sourceId: id, targetId: "", after: false, group: false });
    },
    onDragEnd: () => {
      setToolbarDrag(null);
      setOpenToolbarGroup(null);
    },
  });

  const toolbarButtonClass = (id: string) => {
    if (
      !toolbarDrag ||
      toolbarDrag.targetId !== id ||
      toolbarDrag.targetId === toolbarDrag.sourceId
    ) {
      return "settings-launch";
    }
    const cue = toolbarDrag.group
      ? "toolbar-drop-group"
      : toolbarDrag.after
        ? "toolbar-drop-after"
        : "toolbar-drop-before";
    return `settings-launch ${cue}`;
  };

  const openToolbarMenu = (
    event: ReactMouseEvent<HTMLButtonElement>,
    target:
      | { kind: "action"; actionId: string }
      | { kind: "group"; groupId: string; plugin: boolean },
  ) => {
    event.preventDefault();
    event.stopPropagation();
    pluginToolbarMenuTrigger.current = event.currentTarget;
    setContextMenu(null);
    setOpenToolbarGroup(null);
    setToolbarIconPicker(null);
    setPluginToolbarMenu({ target });
  };

  const dropToolbar = (
    sourceId: string,
    targetId: string,
    after: boolean,
    group: boolean,
  ) => {
    setOpenToolbarGroup(null);
    if (!sourceId || !targetId || sourceId === targetId) return;
    setToolbarLayout((current) => {
      const sourceGroup = isToolbarGroupKey(sourceId)
        ? undefined
        : toolbarGroupForItem(current, sourceId);
      const targetGroup = isToolbarGroupKey(targetId)
        ? current.groups.find(
            (entry) => toolbarGroupKey(entry.id) === targetId,
          )
        : toolbarGroupForItem(current, targetId);
      const targetKey = targetGroup
        ? toolbarGroupKey(targetGroup.id)
        : targetId;
      if (group) {
        if (isToolbarGroupKey(sourceId)) return current;
        if (targetGroup) {
          return groupToolbarItem(
            current,
            sourceId,
            toolbarGroupKey(targetGroup.id),
            { groupId: newToolbarGroupId() },
          );
        }
        if (isToolbarGroupKey(targetId)) return current;
        return groupToolbarItem(current, sourceId, targetId, {
          groupId: newToolbarGroupId(),
          label: "Group",
        });
      }
      let next = current;
      if (sourceGroup) next = ungroupToolbarItem(next, sourceId);
      if (isToolbarGroupKey(targetKey) && !next.order.includes(targetKey)) {
        return current;
      }
      return moveToolbarEntry(next, sourceId, targetKey, after);
    });
  };

  const pluginActionButton = (
    action: PluginToolbarAction,
    draggable: boolean,
  ) => (
    <button
      type="button"
      className={toolbarButtonClass(action.id)}
      data-toolbar-id={action.id}
      aria-label={action.label}
      onClick={() => void runPluginAction(action)}
      onContextMenu={(event) =>
        openToolbarMenu(event, { kind: "action", actionId: action.id })
      }
      {...(draggable ? toolbarDragProps(action.id) : {})}
    >
      <PluginToolbarIcon
        name={action.icon}
        svg={
          action.icon
            ? pluginRuntime.icons[`${action.pluginId}:${action.icon}`]
            : undefined
        }
      />
    </button>
  );

  const toolbarItems: { id: string; node: ReactNode }[] = [
    {
      id: "run",
      node: (
        <IconButton
          className={toolbarButtonClass("run")}
          data-toolbar-id="run"
          label="Run"
          onClick={() => debug.runActiveFile()}
          {...toolbarDragProps("run")}
        >
          <Play size={15} />
        </IconButton>
      ),
    },
    {
      id: "debug",
      node: (
        <IconButton
          className={toolbarButtonClass("debug")}
          data-toolbar-id="debug"
          label="Open Run & Debug"
          onClick={openRunDebugPanel}
          {...toolbarDragProps("debug")}
        >
          <Bug size={15} />
        </IconButton>
      ),
    },
    {
      id: "plugins",
      node: (
        <button
          type="button"
          className={toolbarButtonClass("plugins")}
          data-toolbar-id="plugins"
          aria-label="Open plugins"
          onClick={openPluginPanel}
          {...toolbarDragProps("plugins")}
        >
          <Puzzle size={15} />
        </button>
      ),
    },
    {
      id: "github",
      node: (
        <button
          type="button"
          className={toolbarButtonClass("github")}
          data-toolbar-id="github"
          aria-label="Open Git"
          onClick={() => openGithubPanel()}
          {...toolbarDragProps("github")}
        >
          <GitBranch size={15} />
        </button>
      ),
    },
    {
      id: "issues",
      node: (
        <IconButton
          className={toolbarButtonClass("issues")}
          data-toolbar-id="issues"
          label="Open Issues"
          onClick={openIssuesPanel}
          {...toolbarDragProps("issues")}
        >
          <CircleDot size={15} />
        </IconButton>
      ),
    },
    {
      id: "agents",
      node: (
        <button
          type="button"
          className={toolbarButtonClass("agents")}
          data-toolbar-id="agents"
          aria-label="Open Agents"
          onClick={openAgentsPanel}
          {...toolbarDragProps("agents")}
        >
          <MessagesSquare size={15} />
        </button>
      ),
    },
    {
      id: "builder",
      node: (
        <button
          type="button"
          className={toolbarButtonClass("builder")}
          data-toolbar-id="builder"
          aria-label="Create plugin or theme"
          onClick={openBuilderPanel}
          {...toolbarDragProps("builder")}
        >
          <WandSparkles size={15} />
        </button>
      ),
    },
    {
      id: "terminal",
      node: (
        <button
          type="button"
          className={toolbarButtonClass("terminal")}
          data-toolbar-id="terminal"
          aria-label="New terminal (Ctrl+T)"
          onClick={() => openTerminal()}
          {...toolbarDragProps("terminal")}
        >
          <TerminalIcon size={15} />
        </button>
      ),
    },
    ...pluginRuntime.actions
      .filter((action) => !hiddenPluginActionIds.includes(action.id))
      .map((action) => ({
        id: action.id,
        node: pluginActionButton(action, true),
      })),
  ];

  const hiddenToolbarIds = new Set(hiddenPluginActionIds);
  const toolbarItemById = new Map(
    toolbarItems.map((item) => [item.id, item]),
  );
  const toolbarEntryNodes = new Map<string, ReactNode>();
  for (const item of toolbarItems) toolbarEntryNodes.set(item.id, item.node);

  const resolveUserGroupEntry = (group: ToolbarGroup) => {
    const key = toolbarGroupKey(group.id);
    if (toolbarEntryNodes.has(key) || hiddenToolbarIds.has(key)) return;
    const visible = group.items
      .map((id) => toolbarItemById.get(id))
      .filter(
        (item): item is { id: string; node: ReactNode } => item !== undefined,
      );
    if (visible.length === 0) return;
    if (visible.length === 1) {
      toolbarEntryNodes.set(key, visible[0].node);
      return;
    }
    toolbarEntryNodes.set(
      key,
      <ToolbarGroupButton
        id={key}
        label={group.label}
        icon={group.icon}
        count={visible.length}
        open={openToolbarGroup === key}
        buttonClass={toolbarButtonClass(key)}
        onOpenChange={(open) =>
          setOpenToolbarGroup((current) =>
            open ? key : current === key ? null : current,
          )
        }
        onContextMenu={(event) =>
          openToolbarMenu(event, {
            kind: "group",
            groupId: group.id,
            plugin: false,
          })
        }
        dragProps={toolbarDragProps(key)}
        items={visible.map((item) => (
          <Fragment key={item.id}>{item.node}</Fragment>
        ))}
      />,
    );
  };

  for (const group of toolbarLayout.groups) resolveUserGroupEntry(group);

  const renderPluginGroup = (group: PluginToolbarGroup) => {
    const key = toolbarGroupKey(group.id);
    if (hiddenToolbarIds.has(key)) return;
    const visible = group.items.filter(
      (action) => !hiddenToolbarIds.has(action.id),
    );
    if (visible.length === 0) return;
    toolbarEntryNodes.set(
      key,
      <ToolbarGroupButton
        id={key}
        label={group.label}
        count={visible.length}
        open={openToolbarGroup === key}
        buttonClass={toolbarButtonClass(key)}
        onOpenChange={(open) =>
          setOpenToolbarGroup((current) =>
            open ? key : current === key ? null : current,
          )
        }
        onContextMenu={(event) =>
          openToolbarMenu(event, {
            kind: "group",
            groupId: group.id,
            plugin: true,
          })
        }
        dragProps={toolbarDragProps(key)}
        items={visible.map((action) => (
          <Fragment key={action.id}>
            {pluginActionButton(action, false)}
          </Fragment>
        ))}
      />,
    );
  };

  for (const group of pluginRuntime.toolbarGroups) renderPluginGroup(group);

  const orderedToolbarItems: { key: string; node: ReactNode }[] = [];
  const seenToolbarKeys = new Set<string>();
  const addToolbarKey = (key: string) => {
    if (seenToolbarKeys.has(key) || !toolbarEntryNodes.has(key)) return;
    seenToolbarKeys.add(key);
    orderedToolbarItems.push({ key, node: toolbarEntryNodes.get(key) });
  };
  for (const key of toolbarLayout.order) addToolbarKey(key);
  for (const group of toolbarLayout.groups) {
    addToolbarKey(toolbarGroupKey(group.id));
  }
  for (const group of pluginRuntime.toolbarGroups) {
    addToolbarKey(toolbarGroupKey(group.id));
  }
  const groupedToolbarItems = new Set(
    toolbarLayout.groups.flatMap((group) => group.items),
  );
  for (const item of toolbarItems) {
    if (groupedToolbarItems.has(item.id)) continue;
    addToolbarKey(item.id);
  }

  // #endregion

  // #region Render: shell, sidebar, editor, context menus, dialogs
  const lightTheme = isLightTheme(activeTheme);
  return (
    <main
      className={`app-shell app-theme-${activeAppTheme.id} ${editorBackgroundUrl ? "has-editor-background" : ""}       ${settings.titleBarEnabled ? "" : "titlebar-off"}`}
      style={
        {
          fontFamily: resolveInterfaceFont(settings),
          "--editor-background-image": editorBackgroundUrl
            ? `url("${editorBackgroundUrl}")`
            : "none",
        } as CSSProperties
      }
      onClick={() => {
        if (contextMenu) setContextMenu(null);
        if (pluginToolbarMenu) setPluginToolbarMenu(null);
        if (openToolbarGroup) setOpenToolbarGroup(null);
      }}
    >
      <style>{dynamicThemeCss}</style>
      {customAppThemeCss && <style>{customAppThemeCss}</style>}
      <UpdateBanner
        availableUpdate={availableUpdate}
        dismissedUpdateVersion={dismissedUpdateVersion}
        updateInstalling={updateInstalling}
        updatePercent={updatePercent}
        updateChecking={updateChecking}
        onInstall={() => void installUpdate()}
        onDismiss={setDismissedUpdateVersion}
      />
      {settings.titleBarEnabled && <TitleBar light={lightTheme} />}
      <div className="app-body">
        {!workspace &&
        terminals.length === 0 &&
        !groups.some(
          (group) =>
            group.tabs.includes(PLUGIN_TAB_KEY) ||
            group.tabs.includes(BUILDER_TAB_KEY) ||
            group.tabs.includes(AGENTS_TAB_KEY),
        ) ? (
          <WelcomeScreen
            message={message}
            notificationsEnabled={settings.notificationsEnabled}
            light={lightTheme}
            onOpenTerminal={() => openTerminal()}
            onOpenPlugins={openPluginPanel}
            onOpenSettings={() => setSettingsOpen(true)}
            onOpenWorkspace={() => void openWorkspace()}
          />
        ) : (
          <>
            <FileExplorer
              workspace={workspace}
              viewerOpen={viewerOpen || viewerPreviewWidth !== null}
              viewerWidth={viewerPreviewWidth ?? settings.sidebarWidth}
              dragPreview={viewerPreviewWidth !== null}
              openWorkspace={openWorkspace}
              settings={settings}
              fileExplorerRef={fileExplorerRef}
              treeScrollRef={treeScrollRef}
              treeScrollTop={treeScrollTop}
              treeViewportHeight={treeViewportHeight}
              tree={tree}
              visibleTreeNodes={visibleTreeNodes}
              treeWindowStart={treeWindowStart}
              treeWindowEnd={treeWindowEnd}
              expanded={expanded}
              selectedPaths={selectedPaths}
              selectedPath={selectedPath}
              profileBar={
                <ProfileBar
                  account={profileSync.account}
                  accountLoading={profileSync.accountLoading}
                  status={profileSync.status}
                  error={profileSync.error}
                  signInOpen={profileSync.signInOpen}
                  userCode={profileSync.userCode}
                  onSignIn={profileSync.signIn}
                  onCancelSignIn={profileSync.cancelSignIn}
                  onSignOut={profileSync.signOut}
                  onSyncNow={profileSync.syncNow}
                />
              }
              selectedDirectory={selectedDirectory}
              dropTargetPath={dropTargetPath}
              newItemKind={newItemKind}
              renamingPath={renamingPath}
              renameName={renameName}
              newItemName={newItemName}
              filter={filter}
              deferredFilter={deferredFilter}
              searchOpen={searchOpen}
              filteredFiles={filteredFiles}
              createAnchorVisible={createAnchorVisible}
              pendingTreeScrollTopRef={pendingTreeScrollTop}
              treeScrollFrameRef={treeScrollFrame}
              selectionAnchorRef={selectionAnchor}
              setSettingsOpen={setSettingsOpen}
              setSearchOpen={setSearchOpen}
              setFilter={setFilter}
              startCreating={startCreating}
              setViewerOpen={setViewerOpen}
              beginViewerResize={beginViewerResize}
              updateSettings={updateSettings}
              handleTreeDragOver={handleTreeDragOver}
              handleTreeDrop={handleTreeDrop}
              startTreeDrag={startTreeDrag}
              setDropTargetPath={setDropTargetPath}
              selectContextEntry={selectContextEntry}
              setContextMenu={setContextMenu}
              selectTreeEntry={selectTreeEntry}
              openFile={openFile}
              setSelectedDirectory={setSelectedDirectory}
              setExpanded={setExpanded}
              renameEntry={renameEntry}
              setRenamingPath={setRenamingPath}
              setRenameName={setRenameName}
              setNewItemKind={setNewItemKind}
              setNewItemName={setNewItemName}
              createFile={createFile}
              createFolder={createFolder}
              setSelectedPaths={setSelectedPaths}
              setSelectedPath={setSelectedPath}
              setTreeScrollTop={setTreeScrollTop}
            />
            {!workspace && (
              <div className="terminal-global-tools">
                <IconButton
                  className="settings-launch"
                  label="Open folder"
                  onClick={() => void openWorkspace()}
                >
                  <FolderOpen size={15} />
                </IconButton>
                <IconButton
                  className="settings-launch"
                  label="New terminal (Ctrl+T)"
                  onClick={() => openTerminal()}
                >
                  <TerminalIcon size={15} />
                </IconButton>
                <IconButton
                  className="settings-launch"
                  label="Open plugins"
                  onClick={openPluginPanel}
                >
                  <Puzzle size={15} />
                </IconButton>
                <IconButton
                  className="settings-launch"
                  label="Open settings (Ctrl+,)"
                  onClick={() => setSettingsOpen(true)}
                >
                  <SettingsIcon size={15} />
                </IconButton>
              </div>
            )}
            <EditorArea
              layout={layout}
              renderLayout={renderLayout}
              pluginStatusItems={pluginRuntime.statusItems}
              runPluginStatusItem={runPluginStatusItem}
              toolbarDrag={toolbarDrag}
              setToolbarDrag={setToolbarDrag}
              orderedToolbarItems={orderedToolbarItems}
              dropToolbar={dropToolbar}
              message={message}
              notificationsEnabled={settings.notificationsEnabled}
              messageHoveredRef={messageHovered}
              setMessage={setMessage}
              onUndoDeletion={undoDeletion}
            />
            {pluginToolbarMenu && (
              <div
                ref={pluginToolbarMenuRef}
                popover="manual"
                className="context-menu ui-menu toolbar-context-menu"
                role="menu"
                aria-label={
                  pluginToolbarMenu.target.kind === "group"
                    ? "Toolbar group"
                    : "Toolbar action"
                }
                tabIndex={-1}
                onMouseLeave={() => setPluginToolbarMenu(null)}
              >
                {pluginToolbarMenu.target.kind === "group" &&
                  !pluginToolbarMenu.target.plugin && (
                    <>
                      <Button
                        variant="ghost"
                        role="menuitem"
                        className="ui-menu-item"
                        onClick={() => {
                          const target = pluginToolbarMenu.target;
                          if (target.kind !== "group") return;
                          const group = toolbarLayout.groups.find(
                            (entry) => entry.id === target.groupId,
                          );
                          setPluginToolbarMenu(null);
                          if (!group) return;
                          const label = window.prompt(
                            "Rename group",
                            group.label,
                          );
                          if (label?.trim()) {
                            setToolbarLayout((current) =>
                              renameToolbarGroup(
                                current,
                                target.groupId,
                                label,
                              ),
                            );
                          }
                        }}
                      >
                        Rename group
                      </Button>
                      <Button
                        variant="ghost"
                        role="menuitem"
                        className="ui-menu-item"
                        onClick={() => {
                          const target = pluginToolbarMenu.target;
                          if (target.kind !== "group") return;
                          const rect =
                            pluginToolbarMenuTrigger.current?.getBoundingClientRect();
                          const anchor = rect
                            ? {
                                left: rect.left,
                                top: rect.top,
                                width: rect.width,
                                height: rect.height,
                              }
                            : null;
                          setPluginToolbarMenu(null);
                          setToolbarIconPicker({
                            groupId: target.groupId,
                            anchor,
                          });
                        }}
                      >
                        Change icon
                      </Button>
                      <Button
                        variant="ghost"
                        role="menuitem"
                        className="ui-menu-item"
                        onClick={() => {
                          const target = pluginToolbarMenu.target;
                          setPluginToolbarMenu(null);
                          setOpenToolbarGroup(null);
                          if (target.kind !== "group") return;
                          setToolbarLayout((current) =>
                            removeToolbarGroup(current, target.groupId),
                          );
                        }}
                      >
                        Ungroup
                      </Button>
                    </>
                  )}
                {pluginToolbarMenu.target.kind === "action" && (
                  <Button
                    variant="ghost"
                    role="menuitem"
                    className="ui-menu-item"
                    onClick={() =>
                      setPluginActionHidden(
                        pluginToolbarMenu.target.kind === "action"
                          ? pluginToolbarMenu.target.actionId
                          : "",
                        true,
                      )
                    }
                  >
                    Hide icon
                  </Button>
                )}
                {pluginToolbarMenu.target.kind === "group" &&
                  pluginToolbarMenu.target.plugin && (
                    <Button
                      variant="ghost"
                      role="menuitem"
                      className="ui-menu-item"
                      onClick={() => {
                        const target = pluginToolbarMenu.target;
                        if (target.kind !== "group") return;
                        const group = pluginRuntime.toolbarGroups.find(
                          (entry) => entry.id === target.groupId,
                        );
                        setPluginActionsHidden(
                          group ? group.items.map((item) => item.id) : [],
                          true,
                        );
                      }}
                    >
                      Hide icon
                    </Button>
                  )}
              </div>
            )}
            {toolbarIconPicker && (
              <ToolbarIconPicker
                anchor={toolbarIconPicker.anchor}
                selected={
                  toolbarLayout.groups.find(
                    (entry) => entry.id === toolbarIconPicker.groupId,
                  )?.icon
                }
                onSelect={(icon) => {
                  const groupId = toolbarIconPicker.groupId;
                  setToolbarLayout((current) =>
                    setToolbarGroupIcon(current, groupId, icon),
                  );
                  setToolbarIconPicker(null);
                }}
                onClose={() => setToolbarIconPicker(null)}
              />
            )}
            {contextMenu && (
              <ContextMenus
                contextMenu={contextMenu}
                pluginContextMenuItems={pluginRuntime.contextMenuItems}
                fileClipboard={fileClipboard}
                onRunPluginContextMenuItem={(item, target) =>
                  void runPluginContextMenuItem(item, target)
                }
                onClose={() => setContextMenu(null)}
                onStartCreating={(kind, directory) => {
                  if (directory) setSelectedDirectory(directory);
                  startCreating(kind, directory);
                }}
                onStartRename={startRename}
                onDuplicate={(target) => void duplicateEntry(target)}
                onCopy={copyEntry}
                onPaste={(directory) => void pasteEntry(directory)}
                onDeleteSelection={() => void deleteEntries(currentSelection())}
                onOpenContainingFolder={(target) =>
                  void openContainingFolder(target)
                }
                onCopyPath={(target, relative) =>
                  void copyPath(target, relative)
                }
              />
            )}
          </>
        )}
        <CommandPalette
          open={commandPaletteOpen}
          query={commandQuery}
          commandItems={commandItems}
          onQueryChange={setCommandQuery}
          onClose={() => setCommandPaletteOpen(false)}
          onRun={(command) => void runPaletteCommand(command)}
        />
      </div>
      <DebugToolbar
        status={debug.status}
        x={settings.debugToolbarX}
        y={settings.debugToolbarY}
        onContinueOrPause={debug.continueOrPause}
        onStepOver={debug.stepOver}
        onStepInto={debug.stepInto}
        onStepOut={debug.stepOut}
        onRestart={() => void debug.restart()}
        onStop={() => void debug.stop()}
        onCommitPosition={(x, y) =>
          updateSettings({ debugToolbarX: x, debugToolbarY: y })
        }
      />
      {settingsOpen && (
        <Suspense fallback={null}>
          <SettingsPanel
            settings={settings}
            themes={themes}
            customThemeIds={customThemeIds}
            appThemes={appThemes}
            customAppThemeIds={customAppThemeIds}
            onChange={updateSettings}
            onClose={() => setSettingsOpen(false)}
            onOpenThemeMaker={() => {
              setSettingsOpen(false);
              setThemeMakerOpen(true);
            }}
            onOpenAppThemeBuilder={openBuilderForAppTheme}
            onOpenAppThemesFolder={() => void openAppThemesFolder()}
            onDeleteTheme={(id) => void deleteTheme(id)}
            onDeleteAppTheme={(id) => void deleteAppTheme(id)}
            onRefreshThemes={refreshThemes}
            appVersion={appVersion}
            updateAvailable={availableUpdate}
            updateChecking={updateChecking}
            updateInstalling={updateInstalling}
            updateProgress={updateProgress}
            updateError={updateError}
            onCheckForUpdates={() => void checkForUpdates(true)}
            onInstallUpdate={() => void installUpdate()}
          />
        </Suspense>
      )}
      {themeMaker}
    </main>
  );
  // #endregion
}

export default App;
