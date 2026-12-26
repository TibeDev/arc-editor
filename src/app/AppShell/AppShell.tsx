import {
  Fragment,
  lazy,
  Suspense,
  useCallback,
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
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  Bug,
  CircleDot,
  FolderOpen,
  GitBranch,
  Play,
  Puzzle,
  Settings as SettingsIcon,
  WandSparkles,
  Terminal as TerminalIcon,
} from "lucide-react";
import { ToolbarGroupButton } from "./ToolbarGroupButton";
import type {
  PluginToolbarAction,
  PluginToolbarGroup,
} from "../../lib/pluginRuntime";
import { ToolbarIconPicker } from "./ToolbarIconPicker";
import type { ToolbarIconPickerAnchor } from "./ToolbarIconPicker";
import TitleBar from "./TitleBar";
import ScreenToggle from "./ScreenToggle";
import StartupChooser from "./StartupChooser";
import AgentsScreen from "./AgentsScreen";
import AppToast from "./AppToast";
import { useStartupGate } from "./useStartupGate";
import type { AppScreen } from "../../lib/machinePreferences";
import { Button, IconButton, usePopoverLayer } from "../../ui";
import "../../styles/pluginExtensions.css";
import "../../styles/layout-overrides.css";
import "../../styles/app-themes.css";
import { createResizeSmoother, setResizeCursor } from "../../lib/resizeSmoother";
import type { ResizeSmoother } from "../../lib/resizeSmoother";
import {
  groupToolbarItem,
  isToolbarGroupKey,
  moveToolbarEntry,
  newToolbarGroupId,
  removeToolbarGroup,
  renameToolbarGroup,
  setToolbarGroupIcon,
  toolbarGroupForItem,
  toolbarGroupKey,
  ungroupToolbarItem,
} from "../toolbarGroups";
import type { ToolbarGroup } from "../toolbarGroups";

import { resolveInterfaceFont, themeCss } from "../../lib/settings";




import { CommandPalette } from "./CommandPalette";
import { EditorArea } from "../EditorArea/EditorArea";
import { ProfileBar } from "./ProfileBar/ProfileBar";
import { ContextMenus } from "./ContextMenus";
import { FileExplorer } from "./FileExplorer";
import { useCommandPalette } from "./useCommandPalette";
import { perfMark } from "../../lib/perf";
import { useKeyboard } from "./useKeyboard";
import { useMarketplaceDeepLinks } from "./useMarketplaceDeepLinks";
import { useProfileSync } from "./useProfileSync";
import { PluginToolbarIcon } from "../FileIcon";
import { isLightTheme } from "../brand";

import { UpdateBanner } from "./UpdateBanner";
import { WelcomeScreen } from "./WelcomeScreen";
import DebugToolbar from "../../components/DebugToolbar/DebugToolbar";
import {
  BUILDER_TAB_KEY,
  MIN_VIEWER_WIDTH,
  PLUGIN_TAB_KEY,
} from "../constants";
import { usePreferences, useEditor, useWorkspace, useTerminals, useFileTree, useAppStores, useShell } from "../state/AppProviders";
import { usePluginHostContext } from "../state/PluginProvider";
import { useUpdateContext } from "../state/UpdateProvider";
import { useDebugContext } from "../state/DebugProvider";

const SettingsPanel = lazy(() => import("../../components/settings/SettingsPanel"));
const ThemeMaker = lazy(() => import("../../components/ThemeMaker/ThemeMaker"));

const TOOLBAR_LAUNCH_CLASS =
  "settings-launch relative z-content inline-grid place-items-center w-2xl h-2xl p-0 leading-none border-0 bg-transparent text-app-muted cursor-pointer *:block enabled:hover:bg-transparent! enabled:hover:text-app-text";

function AppShell() {
  const stores = useAppStores();
  const {
    shell,
    preferences,
    editor,
    fileTree,
  } = stores;

  const settings = usePreferences((state) => state.settings);
  const editorBackgroundUrl = usePreferences(
    (state) => state.editorBackgroundUrl,
  );
  const themes = usePreferences((state) => state.themes);
  const customThemeIds = usePreferences((state) => state.customThemeIds);
  const appThemes = usePreferences((state) => state.appThemes);
  const themesReady = usePreferences((state) => state.themesReady);
  const themePreview = usePreferences((state) => state.themePreview);

  const workspacePath = useWorkspace((state) => state.workspace);
  const files = useWorkspace((state) => state.files);
  const openFiles = useEditor((state) => state.openFiles);
  const groups = useEditor((state) => state.groups);
  const layout = useEditor((state) => state.layout);
  const activeGroupId = useEditor((state) => state.activeGroupId);
  const terminals = useTerminals((state) => state.terminals);
  const agentsDockTerminalId = useTerminals(
    (state) => state.agentsDockTerminalId,
  );

  const message = useShell((state) => state.message);
  const settingsOpen = useShell((state) => state.settingsOpen);
  const themeMakerOpen = useShell((state) => state.themeMakerOpen);
  const toolbarLayout = useShell((state) => state.toolbarLayout);
  const hiddenPluginActionIds = useShell(
    (state) => state.hiddenPluginActionIds,
  );
  const screen = useShell((state) => state.screen);
  const [agentsMounted, setAgentsMounted] = useState(screen === "agents");
  const {
    startupPhase,
    startupReady,
    chooserPending,
    chooserError,
    confirmStartupChoice,
    retryStartupChoice,
  } = useStartupGate(shell);

  const selectedDirectory = useFileTree((state) => state.selectedDirectory);
  const selectedPath = useFileTree((state) => state.selectedPath);
  const selectedPaths = useFileTree((state) => state.selectedPaths);
  const newItemKind = useFileTree((state) => state.newItemKind);
  const renamingPath = useFileTree((state) => state.renamingPath);
  const contextMenu = useFileTree((state) => state.contextMenu);
  const undoStack = useFileTree((state) => state.undoStack);
  const fileClipboard = useFileTree((state) => state.fileClipboard);
  const viewerOpen = useFileTree((state) => state.viewerOpen);
  const viewerPreviewWidth = useFileTree(
    (state) => state.viewerPreviewWidth,
  );

  const pluginHost = usePluginHostContext();
  const {
    pluginRuntime,
    openPluginView,
    activeEditorPath,
    runMonacoAction,
    getPluginEditorContext,
    getPluginEditorSnapshot,
    pluginLanguageOverrides,
    saveAll,
  } = pluginHost;
  const {
    debug,
    openRunDebugPanel,
    openDebugConsole,
    toggleBreakpointAtActiveLine,
  } = useDebugContext();
  const { orchestrator: actions } = stores;

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      perfMark("first_interactive_shell");
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);

  useEffect(() => {
    let idleId = 0;
    const preload = () => {
      void import("../../components/settings/SettingsPanel");
      void import("../../components/ThemeMaker/ThemeMaker");
    };
    const timer = window.setTimeout(() => {
      if (window.requestIdleCallback) {
        idleId = window.requestIdleCallback(preload, { timeout: 1000 });
      } else preload();
    }, 1000);
    return () => {
      window.clearTimeout(timer);
      if (idleId) window.cancelIdleCallback(idleId);
    };
  }, []);

  useEffect(() => {
    if (agentsMounted) return;
    let idleId = 0;
    const mount = () => setAgentsMounted(true);
    const timer = window.setTimeout(() => {
      if (window.requestIdleCallback) {
        idleId = window.requestIdleCallback(mount, { timeout: 800 });
      } else mount();
    }, 1000);
    return () => {
      window.clearTimeout(timer);
      if (idleId) window.cancelIdleCallback(idleId);
    };
  }, [agentsMounted]);

  const savedActiveTheme =
    themes.find((entry) => entry.id === settings.selectedTheme) ??
    themes[0];
  const activeTheme =
    themeMakerOpen && themePreview ? themePreview : savedActiveTheme;
  const activeAppTheme =
    appThemes.find((theme) => theme.id === settings.appTheme) ?? appThemes[0];
  const customAppThemeCss = useMemo(
    () =>
      appThemes
        .filter((theme) => theme.source === "custom" && theme.css)
        .map((theme) => theme.css)
        .join("\n"),
    [appThemes],
  );
  const dynamicThemeCssValue = useMemo(
    () => themeCss(activeTheme, settings),
    [activeTheme, settings],
  );

  const setSettingsOpen = useCallback(
    (update: SetStateAction<boolean>) => {
      shell.setSettingsOpen(
        typeof update === "function"
          ? update(shell.getState().settingsOpen)
          : update,
      );
    },
    [shell],
  );
  const setThemeMakerOpen = useCallback(
    (update: SetStateAction<boolean>) => {
      shell.setThemeMakerOpen(
        typeof update === "function"
          ? update(shell.getState().themeMakerOpen)
          : update,
      );
    },
    [shell],
  );
  const setViewerOpen = useCallback(
    (update: SetStateAction<boolean>) => {
      fileTree.setViewerOpen(
        typeof update === "function"
          ? update(fileTree.getState().viewerOpen)
          : update,
      );
    },
    [fileTree],
  );
  const setSearchOpen = useCallback(
    (update: SetStateAction<boolean>) => {
      fileTree.setState({
        searchOpen:
          typeof update === "function"
            ? update(fileTree.getState().searchOpen)
            : update,
      });
    },
    [fileTree],
  );
  const setSelectedPath = useCallback(
    (update: SetStateAction<string>) => {
      const next =
        typeof update === "function"
          ? update(fileTree.getState().selectedPath)
          : update;
      fileTree.setSelectedPath(next);
    },
    [fileTree],
  );
  const setSelectedPaths = useCallback(
    (update: SetStateAction<Set<string>>) => {
      const current = fileTree.getState().selectedPaths;
      fileTree.setSelectedPaths(
        typeof update === "function" ? update(current) : update,
      );
    },
    [fileTree],
  );
  const setSelectedDirectory = useCallback(
    (update: SetStateAction<string>) => {
      const current = fileTree.getState().selectedDirectory;
      fileTree.setSelectedDirectory(
        typeof update === "function" ? update(current) : update,
      );
    },
    [fileTree],
  );
  const setContextMenu = useCallback(
    (update: SetStateAction<typeof contextMenu>) => {
      const current = fileTree.getState().contextMenu;
      fileTree.setContextMenu(
        typeof update === "function" ? update(current) : update,
      );
    },
    [fileTree],
  );
  const setToolbarLayout = (update: Parameters<typeof shell.setToolbarLayout>[0]) =>
    shell.setToolbarLayout(update);
  const setHiddenToolbarActions = (
    update: Parameters<typeof shell.setHiddenPluginActionIds>[0],
  ) => shell.setHiddenPluginActionIds(update);

  const setMessage = shell.setMessage;
  const updateSettings = preferences.updateSettings;

  const {
    availableUpdate,
    dismissedUpdateVersion,
    setDismissedUpdateVersion,
    updateChecking,
    updateInstalling,
    updatePercent,
    installUpdate,
  } = useUpdateContext();

  const [openToolbarGroup, setOpenToolbarGroup] = useState<string | null>(null);
  const [toolbarDrag, setToolbarDrag] = useState<{
    sourceId: string;
    targetId: string;
    after: boolean;
    group: boolean;
  } | null>(null);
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
  const messageHovered = shell.messageHovered;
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
    messageHovered,
    setMessage,
    settings.notificationsEnabled,
    settings.notificationAutoDismiss,
    settings.notificationDuration,
  ]);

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
  const beginViewerResize = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      event.preventDefault();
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
    },
    [settings.sidebarWidth, viewerOpen],
  );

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
        fileTree.setState({ viewerPreviewWidth: drag.pendingWidth });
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
      fileTree.setState({
        viewerOpen: !drag.collapsed,
        viewerPreviewWidth: null,
      });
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
  }, [fileTree, settings.resizeSmoothness, updateSettings]);

  const profileSync = useProfileSync({
    settings,
    setSettings: preferences.setSettings,
    themes,
    appThemes,
    themesReady,
    replaceCustomThemes: preferences.replaceCustomThemes,
    replaceCustomAppThemes: preferences.replaceCustomAppThemes,
    pluginRuntime,
    toolbarLayout,
    setToolbarLayout,
    hiddenToolbarActions: hiddenPluginActionIds,
    setHiddenToolbarActions,
    setMessage,
  });

  const flushBeforeClose = profileSync.flushBeforeClose;
  useEffect(() => {
    if (!isTauri()) return;
    let unlisten: (() => void) | undefined;
    let disposed = false;
    void getCurrentWindow()
      .onCloseRequested(async (event) => {
        event.preventDefault();
        if (!(await editor.dirtyGuardRef.current())) return;
        await Promise.race([
          flushBeforeClose().catch(() => undefined),
          new Promise<void>((resolve) => {
            window.setTimeout(resolve, 5000);
          }),
        ]);
        try {
          await invoke(
            preferences.getState().settings.closeToTray
              ? "app_hide_to_tray"
              : "app_quit",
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
  }, [editor, flushBeforeClose, preferences]);

  useMarketplaceDeepLinks({
    openPluginPanel: actions.openPluginPanel,
    installPlugin: pluginRuntime.installFromMarketplace,
    installTheme: preferences.installMarketplaceTheme,
    notify: setMessage,
  });

  const setLastActiveEditorPath = stores.setLastActiveEditorPath;
  useEffect(() => {
    const path = activeEditorPath();
    if (path) {
      setLastActiveEditorPath(path);
      editor.setLastActiveEditorPathState(path);
    }
    const context = getPluginEditorContext();
    pluginRuntime.emitEvent("editor:active", getPluginEditorSnapshot());
    pluginRuntime.emitEvent("editor:active-changed", context);
  }, [
    activeEditorPath,
    activeGroupId,
    editor,
    getPluginEditorContext,
    getPluginEditorSnapshot,
    groups,
    openFiles,
    pluginRuntime,
    setLastActiveEditorPath,
  ]);
  useEffect(() => {
    pluginRuntime.emitEvent("editor:context-changed", getPluginEditorContext());
  }, [
    getPluginEditorContext,
    pluginRuntime,
    activeGroupId,
    groups,
    openFiles,
    pluginLanguageOverrides,
  ]);
  const pluginEmit = pluginRuntime.emitEvent;
  useEffect(() => {
    pluginEmit("settings:changed", { settings, theme: activeTheme });
  }, [pluginEmit, settings, activeTheme]);

  const {
    appCommands,
    commandPaletteOpen,
    setCommandPaletteOpen,
    commandQuery,
    setCommandQuery,
    commandItems,
    runPaletteCommand,
  } = useCommandPalette({
    openWorkspace: actions.openWorkspace,
    startCreating: fileTree.startCreating,
    openTerminal: () => {
      actions.openTerminal();
    },
    setSettingsOpen,
    openAgentsPanel: actions.openAgentsPanel,
    openPluginPanel: actions.openPluginPanel,
    openBuilderPanel: actions.openBuilderPanel,
    openGithubPanel: actions.openGithubPanel,
    openIssuesPanel: actions.openIssuesPanel,
    openRemoteSettings: actions.openRemoteSettings,
    openPreview: (url) => actions.openPreview(url),
    activeEditorPath,
    saveFile: editor.saveFile,
    formatFile: editor.formatFile,
    setViewerOpen,
    runMonacoAction,
    workspaceSymbols: () => pluginRuntime.languageCommands.workspaceSymbols(),
    saveAll,
    groups,
    activeGroupId,
    closeTab: editor.closeTab,
    createSplitGroup: editor.createSplitGroup,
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
  useEffect(() => {
    stores.setAppCommands(appCommands);
  }, [appCommands, stores]);

  useKeyboard({
    layout,
    groups,
    activeGroupId,
    setActiveGroupId: editor.setActiveGroupId,
    setActiveTab: editor.setActiveTab,
    editorViews: editor.editorViews,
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
    setSelectionAnchor: fileTree.setSelectionAnchor,
    selectedDirectory,
    files,
    settings,
    updateSettings,
    setViewerOpen,
    fileClipboard,
    undoStack,
    workspace: workspacePath,
    screen,
    pluginCommands: pluginRuntime.commands,
    pluginKeybindings: pluginRuntime.keybindings,
    conditionMatches: pluginRuntime.conditionMatches,
    runPaletteCommand,
    currentSelection: fileTree.currentSelection,
    deleteEntries: fileTree.deleteEntries,
    undoDeletion: fileTree.undoDeletion,
    copyEntry: fileTree.copyEntry,
    pasteEntry: fileTree.pasteEntry,
    startRename: fileTree.startRename,
    startCreating: fileTree.startCreating,
    formatFile: editor.formatFile,
    saveFile: editor.saveFile,
    closeTab: editor.closeTab,
    openWorkspace: actions.openWorkspace,
    openTerminal: () => {
      actions.openTerminal();
    },
    openPreview: actions.openPreview,
    toggleScreen: () => shell.toggleScreen(),
    enabled: startupReady,
    createSplitGroup: editor.createSplitGroup,
    onDebugStart: debug.startOrContinue,
    onDebugStop: () => void debug.stop(),
    onDebugRestart: () => void debug.restart(),
    onDebugStepOver: debug.stepOver,
    onDebugStepInto: debug.stepInto,
    onDebugStepOut: debug.stepOut,
    onDebugToggleBreakpoint: toggleBreakpointAtActiveLine,
  });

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
      return TOOLBAR_LAUNCH_CLASS;
    }
    const cue = toolbarDrag.group
      ? "toolbar-drop-group rounded-sm bg-app-hover shadow-[0_0_0_2px_var(--app-accent)]"
      : toolbarDrag.after
        ? "toolbar-drop-after after:content-[''] after:absolute after:top-1/2 after:-right-0.5 after:z-content after:w-0.5 after:h-xl after:rounded-xs after:bg-app-accent after:-translate-y-1/2"
        : "toolbar-drop-before before:content-[''] before:absolute before:top-1/2 before:-left-0.5 before:z-content before:w-0.5 before:h-xl before:rounded-xs before:bg-app-accent before:-translate-y-1/2";
    return `${TOOLBAR_LAUNCH_CLASS} ${cue}`;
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

  const pluginActionButton = (
    action: PluginToolbarAction,
    draggable: boolean,
  ) => (
    <button
      type="button"
      key={action.id}
      className={toolbarButtonClass(action.id)}
      data-toolbar-id={action.id}
      aria-label={action.label}
      onClick={() => void shell.runPluginAction(action)}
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
          onClick={actions.openPluginPanel}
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
          onClick={() => actions.openGithubPanel()}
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
          onClick={actions.openIssuesPanel}
          {...toolbarDragProps("issues")}
        >
          <CircleDot size={15} />
        </IconButton>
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
          onClick={actions.openBuilderPanel}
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
          onClick={() => actions.openTerminal()}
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
  const toolbarItemById = new Map(toolbarItems.map((item) => [item.id, item]));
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

  const themeMaker = themeMakerOpen ? (
    <Suspense fallback={null}>
      <ThemeMaker
        initialTheme={activeTheme}
        themes={themes}
        customThemeIds={customThemeIds}
        onPreview={(theme) => preferences.setThemePreview(theme)}
        onSave={(theme) =>
          void preferences.persistTheme(theme, customThemeIds.has(theme.id))
        }
        onCreate={(theme, name) => void preferences.createTheme(theme, name)}
        onOpenFolder={(theme) => void preferences.openThemeFolder(theme)}
        onOpenBuilder={actions.openBuilderForTheme}
        onClose={() => {
          preferences.setThemePreview(null);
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

  const lightTheme = isLightTheme(activeTheme);
  const renderSidebarFooter = useCallback(
    (forScreen: AppScreen) => (
      <div className="sidebar-footer-content flex-1 min-w-0 flex items-center gap-xs">
        <ProfileBar
          account={profileSync.account}
          accountLoading={profileSync.accountLoading}
          status={profileSync.status}
          error={profileSync.error}
          signInOpen={profileSync.signInOpen && screen === forScreen}
          userCode={profileSync.userCode}
          onSignIn={profileSync.signIn}
          onCancelSignIn={profileSync.cancelSignIn}
          onSignOut={profileSync.signOut}
          onSyncNow={profileSync.syncNow}
        />
        <ScreenToggle
          screen={screen}
          onChange={shell.setScreen}
          compact
        />
      </div>
    ),
    [
      profileSync.account,
      profileSync.accountLoading,
      profileSync.status,
      profileSync.error,
      profileSync.signInOpen,
      profileSync.userCode,
      profileSync.signIn,
      profileSync.cancelSignIn,
      profileSync.signOut,
      profileSync.syncNow,
      screen,
      shell,
    ],
  );
  const editorSidebarFooter = useMemo(
    () => renderSidebarFooter("editor"),
    [renderSidebarFooter],
  );
  const agentsSidebarFooter = useMemo(
    () => renderSidebarFooter("agents"),
    [renderSidebarFooter],
  );
  const editorTerminals = terminals.filter(
    (terminal) => terminal.id !== agentsDockTerminalId,
  );
  const editorEmpty =
    !workspacePath &&
    editorTerminals.length === 0 &&
    !groups.some(
      (group) =>
        group.tabs.includes(PLUGIN_TAB_KEY) ||
        group.tabs.includes(BUILDER_TAB_KEY),
    );
  return (
    <main
      className={`app-shell h-screen min-h-[420px] flex flex-col pt-titlebar bg-app-canvas app-theme-${activeAppTheme.id} ${editorBackgroundUrl ? "has-editor-background" : ""}       ${settings.titleBarEnabled ? "" : "titlebar-off"}`}
      style={
        {
          fontFamily: resolveInterfaceFont(settings),
          "--collapsed-file-explorer-width": "30px",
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
      <style>{dynamicThemeCssValue}</style>
      {customAppThemeCss && <style>{customAppThemeCss}</style>}
      {startupReady && (
        <UpdateBanner
          availableUpdate={availableUpdate}
          dismissedUpdateVersion={dismissedUpdateVersion}
          updateInstalling={updateInstalling}
          updatePercent={updatePercent}
          updateChecking={updateChecking}
          onInstall={() => void installUpdate()}
          onDismiss={setDismissedUpdateVersion}
        />
      )}
      {settings.titleBarEnabled && (
        <TitleBar
          light={lightTheme}
          center={
            startupReady && screen === "editor" && editorEmpty ? (
              <ScreenToggle
                screen={screen}
                onChange={(next) => shell.setScreen(next)}
              />
            ) : undefined
          }
        />
      )}
      {startupReady &&
        !settings.titleBarEnabled &&
        screen === "editor" &&
        editorEmpty && (
          <ScreenToggle
            screen={screen}
            onChange={(next) => shell.setScreen(next)}
            floating
          />
        )}
      {startupPhase === "chooser" ? (
        <StartupChooser
          pending={chooserPending}
          error={chooserError}
          onChoose={(choice) => void confirmStartupChoice(choice)}
          onRetry={retryStartupChoice}
        />
      ) : (
      <div className="app-body relative min-w-0 min-h-0 flex-1 flex bg-transparent">
        {startupReady && (
        <>
        <section
          className="app-screen app-screen-editor flex-1 min-w-0 min-h-0 flex aria-hidden:absolute aria-hidden:inset-0 aria-hidden:invisible aria-hidden:pointer-events-none"
          hidden={screen !== "editor"}
          inert={screen !== "editor"}
          aria-hidden={screen !== "editor" || undefined}
        >
        {editorEmpty ? (
          <WelcomeScreen
            light={lightTheme}
            onOpenTerminal={() => actions.openTerminal()}
            onOpenPlugins={actions.openPluginPanel}
            onOpenSettings={() => setSettingsOpen(true)}
            onOpenWorkspace={() => void actions.openWorkspace()}
          />
        ) : (
          <>
            <FileExplorer
              fileExplorerRef={fileExplorerRef}
              beginViewerResize={beginViewerResize}
              sidebarFooter={editorSidebarFooter}
            />
            {!workspacePath && (
              <div className="terminal-global-tools fixed z-tools top-[calc(var(--titlebar-height)+var(--space-sm)-1px)] right-sm flex gap-xs">
                <IconButton
                  className="settings-launch static inline-grid place-items-center w-2xl h-2xl p-0 leading-none bg-transparent text-app-muted border-0 *:block enabled:hover:bg-transparent! enabled:hover:text-app-text"
                  label="Open folder"
                  onClick={() => void actions.openWorkspace()}
                >
                  <FolderOpen size={15} />
                </IconButton>
                <IconButton
                  className="settings-launch static inline-grid place-items-center w-2xl h-2xl p-0 leading-none bg-transparent text-app-muted border-0 *:block enabled:hover:bg-transparent! enabled:hover:text-app-text"
                  label="New terminal (Ctrl+T)"
                  onClick={() => actions.openTerminal()}
                >
                  <TerminalIcon size={15} />
                </IconButton>
                <IconButton
                  className="settings-launch static inline-grid place-items-center w-2xl h-2xl p-0 leading-none bg-transparent text-app-muted border-0 *:block enabled:hover:bg-transparent! enabled:hover:text-app-text"
                  label="Open plugins"
                  onClick={actions.openPluginPanel}
                >
                  <Puzzle size={15} />
                </IconButton>
                <IconButton
                  className="settings-launch static inline-grid place-items-center w-2xl h-2xl p-0 leading-none bg-transparent text-app-muted border-0 *:block enabled:hover:bg-transparent! enabled:hover:text-app-text"
                  label="Open settings (Ctrl+,)"
                  onClick={() => setSettingsOpen(true)}
                >
                  <SettingsIcon size={15} />
                </IconButton>
              </div>
            )}
            <EditorArea
              pluginStatusItems={pluginRuntime.statusItems}
              runPluginStatusItem={(item) => shell.runPluginStatusItem(item)}
              toolbarDrag={toolbarDrag}
              setToolbarDrag={setToolbarDrag}
              orderedToolbarItems={orderedToolbarItems}
              dropToolbar={dropToolbar}
            />
            {pluginToolbarMenu && (
              <div
                ref={pluginToolbarMenuRef}
                popover="manual"
                className="context-menu ui-menu toolbar-context-menu left-0 top-0 invisible"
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
                    onClick={() => {
                      const target = pluginToolbarMenu.target;
                      if (target.kind !== "action") return;
                      shell.setPluginActionHidden(target.actionId, true);
                      setPluginToolbarMenu(null);
                    }}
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
                        shell.setPluginActionsHidden(
                          group ? group.items.map((item) => item.id) : [],
                          true,
                        );
                        setPluginToolbarMenu(null);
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
                  void fileTree.runPluginContextMenuItem(item, target)
                }
                onClose={() => setContextMenu(null)}
                onStartCreating={(kind, directory) => {
                  if (directory) setSelectedDirectory(directory);
                  fileTree.startCreating(kind, directory);
                }}
                onStartRename={fileTree.startRename}
                onDuplicate={(target) => void fileTree.duplicateEntry(target)}
                onCopy={fileTree.copyEntry}
                onPaste={(directory) => void fileTree.pasteEntry(directory)}
                onDeleteSelection={() =>
                  void fileTree.deleteEntries(fileTree.currentSelection())
                }
                onOpenContainingFolder={(target) =>
                  void fileTree.openContainingFolder(target)
                }
                onCopyPath={(target, relative) =>
                  void fileTree.copyPath(target, relative)
                }
              />
            )}
          </>
        )}
        </section>
        {(agentsMounted || screen === "agents") && (
          <section
            className="app-screen app-screen-agents flex-1 min-w-0 min-h-0 flex aria-hidden:absolute aria-hidden:inset-0 aria-hidden:invisible aria-hidden:pointer-events-none"
            hidden={screen !== "agents"}
            inert={screen !== "agents"}
            aria-hidden={screen !== "agents" || undefined}
          >
            <AgentsScreen
              visible={screen === "agents"}
              sidebarFooter={agentsSidebarFooter}
            />
          </section>
        )}
        <CommandPalette
          open={commandPaletteOpen}
          query={commandQuery}
          commandItems={commandItems}
          onQueryChange={setCommandQuery}
          onClose={() => setCommandPaletteOpen(false)}
          onRun={(command) => void runPaletteCommand(command)}
        />
        </>
        )}
      </div>
      )}
      {startupReady && (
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
      )}
      {startupReady && settingsOpen && (
        <Suspense fallback={null}>
          <SettingsPanel onClose={() => setSettingsOpen(false)} />
        </Suspense>
      )}
      {startupReady && themeMaker}
      {startupReady && (
        <AppToast
          message={message}
          notificationsEnabled={settings.notificationsEnabled}
          messageHoveredRef={messageHovered}
          setMessage={setMessage}
          onUndoDeletion={fileTree.undoDeletion}
        />
      )}
    </main>
  );
}


export default AppShell;
