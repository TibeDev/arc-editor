import { useEffect, useRef } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { getVersion } from "@tauri-apps/api/app";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { appDataDir, homeDir, join } from "@tauri-apps/api/path";
import { exists, mkdir, readTextFile, remove, writeTextFile } from "@tauri-apps/plugin-fs";
import { trimModels } from "../../lib/monaco";
import { contentFingerprint } from "../../lib/files";
import { useStoreSelector } from "./store";
import { store as agentsStore } from "../../lib/agents/store";
import { AGENT_KIT_FILES, launchPrompt } from "../../lib/agent/kit";
import type { BuilderLaunch } from "../../components/BuildWizard/BuildWizard";
import type { IssueChatSeed } from "../../lib/agents/types";
import { rememberSettingsCategory } from "../../lib/settingsIndex";
import { requestWorkspaceAccess } from "../PluginViewHost";
import {
  isRemovedPath,
  planFsEvents,
  remapPathForRenames,
  remapSelectionPath,
  touchesRename,
} from "../fsEvents";
import {
  BUILDER_TAB_KEY,
  GITHUB_TAB_KEY,
  ISSUES_TAB_KEY,
  PLUGIN_TAB_KEY,
} from "../constants";
import type { FsEvent } from "../types";
import type { ShellStore } from "./shellStore";
import type { PreferencesStore } from "./preferencesStore";
import type { WorkspaceStore } from "./workspaceStore";
import type { EditorStore } from "./editorStore";
import type { TerminalStore } from "./terminalStore";
import type { FileTreeStore } from "./fileTreeStore";

export type AppStores = {
  shell: ShellStore;
  preferences: PreferencesStore;
  workspace: WorkspaceStore;
  editor: EditorStore;
  terminals: TerminalStore;
  fileTree: FileTreeStore;
};

export function createOrchestrator(stores: AppStores) {
  const { shell, preferences, workspace, editor, terminals, fileTree } = stores;

  const showEditor = () => shell.setScreen("editor");
  const openGithubPanel = () => {
    if (!workspace.getState().workspace) {
      shell.setMessage("Open a folder first.");
      return;
    }
    editor.showTab(GITHUB_TAB_KEY);
    showEditor();
  };
  const openIssuesPanel = () => {
    editor.showTab(ISSUES_TAB_KEY);
    showEditor();
  };
  const openAgentsPanel = () => shell.setScreen("agents");
  const startIssueChat = (seed: IssueChatSeed) => {
    agentsStore.queueChatSeed(seed);
    openAgentsPanel();
  };
  const openRemoteSettings = () => {
    rememberSettingsCategory("remote");
    shell.setSettingsOpen(true);
  };
  const openPluginPanel = () => {
    editor.showTab(PLUGIN_TAB_KEY);
    showEditor();
  };
  const openBuilderPanel = () => {
    shell.setBuilderIntent(undefined, true);
    editor.showTab(BUILDER_TAB_KEY);
    showEditor();
  };
  const openBuilderForTheme = () => {
    openBuilderPanel();
    shell.setBuilderIntent("theme", true);
  };
  const openBuilderForAppTheme = () => {
    shell.setSettingsOpen(false);
    openBuilderPanel();
    shell.setBuilderIntent("app-theme", true);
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
    await agentsStore.ensureLoaded();
    const project = await agentsStore.addProject(buildDir);
    if (!project)
      throw new Error(
        agentsStore.getSnapshot().error ||
          "Could not add the build folder to Agents.",
      );
    agentsStore.queueChatSeed({
      projectId: project.id,
      prompt: launchPrompt(target),
      autoSend: false,
    });
    openAgentsPanel();
    shell.setMessage(
      "Build instructions are ready in Agents. Pick a provider and model, then send.",
    );
  };

  const processFsEvents = async (events: FsEvent[]) => {
    const root = workspace.watcherRoot.current;
    if (!root) return;
    const showHidden = preferences.getState().settings.showHiddenFiles;
    const { removals, created, renames, modified, rootGone } = planFsEvents(
      events,
      root,
      showHidden,
    );
    if (rootGone) {
      workspace.setFiles([]);
    } else if (removals.length > 0 || created.length > 0) {
      workspace.setFiles((current) => {
        const next = current.filter(
          (file) =>
            !removals.some(
              (relativePath) =>
                relativePath &&
                (file.path === relativePath ||
                  file.path.startsWith(`${relativePath}/`)),
            ),
        );
        const added: typeof next = [];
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
      for (const file of editor.getState().openFiles) {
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
      const editorState = editor.getState();
      for (const path of doomed) {
        editorState.contents.delete(path);
        editorState.lastDiskWrite.delete(path);
      }
      editor.setOpenFiles((current) =>
        current.filter((file) => !doomed.has(file.path)),
      );
      editor.normalizeGroups(
        editor.getState().groups.map((group) => {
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
      fileTree.remapPaths(remap);
    }
    if (removals.length > 0 || renames.size > 0) {
      const remapSelection = (path: string) =>
        remapSelectionPath(path, renames, removals);
      const selection = fileTree.getState();
      if (selection.selectedPath)
        fileTree.setSelectedPath(remapSelection(selection.selectedPath));
      if (selection.selectedDirectory)
        fileTree.setSelectedDirectory(remapSelection(selection.selectedDirectory));
      if (selection.selectedPaths.size)
        fileTree.setSelectedPaths((current) => {
          const next = new Set<string>();
          for (const path of current) {
            if (!isRemovedPath(path, removals)) next.add(path);
          }
          return next;
        });
      fileTree.setSelectionAnchor(remapSelection(fileTree.selectionAnchor.current));
    }
    for (const relativePath of modified) {
      const open = editor
        .getState()
        .openFiles.find((file) => file.path === relativePath);
      if (!open) continue;
      try {
        const content = await readTextFile(`${root}/${relativePath}`);
        const lastWritten = editor.getState().lastDiskWrite.get(relativePath);
        if (
          lastWritten !== undefined &&
          lastWritten === contentFingerprint(content)
        )
          continue;
        if (open.dirty) {
          editor.setState({
            diskConflicts: new Set([
              ...editor.getState().diskConflicts,
              relativePath,
            ]),
          });
          continue;
        }
        editor.getState().contents.set(relativePath, content);
        editor.setOpenFiles((current) =>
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

  const openWorkspaceAtPath = async (path?: string) => {
    const useDialog = path === undefined;
    if (useDialog) {
      if (folderDialogOpen) return;
      folderDialogOpen = true;
    }
    try {
      const selected = useDialog
        ? await invoke<string | null>("workspace_pick")
        : path;
      if (!selected) return;
      if (selected === workspace.getState().workspace) {
        showEditor();
        shell.setMessage("");
        return;
      }
      if (!(await requestWorkspaceAccess(selected))) {
        shell.setMessage("Folder access declined.");
        return;
      }
      if (!(await editor.saveDirtyRef.current())) return;
      showEditor();
      editor.flushCurrentSession();
      editor.sessionGate.begin();
      localStorage.setItem("arc.lastWorkspace", selected);
      void invoke("workspace_set_current", { root: selected });
      terminals.closeAllTerminals();
      workspace.setWorkspace(selected);
      workspace.setFiles([]);
      editor.resetWorkspaceEditor();
      workspace.allowedHiddenPaths.current.clear();
      for (const batch of fileTree.getState().undoStack)
        for (const entry of batch.entries)
          void remove(entry.trashedPath, {
            recursive: entry.entry.kind === "directory",
          }).catch(() => undefined);
      fileTree.resetForWorkspace();
      shell.setMessage("");
      void workspace.refreshWorkspace(selected).catch((error: unknown) => {
        shell.setMessage(`Could not open workspace: ${String(error)}`);
      });
    } catch (error) {
      shell.setMessage(`Could not open workspace: ${String(error)}`);
    } finally {
      if (useDialog) folderDialogOpen = false;
    }
  };

  const openWorkspace = () => openWorkspaceAtPath();
  const openTerminal = terminals.openTerminal;
  const openPreview = terminals.openPreview;

  return {
    openGithubPanel,
    openIssuesPanel,
    openAgentsPanel,
    startIssueChat,
    openRemoteSettings,
    openPluginPanel,
    openBuilderPanel,
    openBuilderForTheme,
    openBuilderForAppTheme,
    launchBuilderAgent,
    processFsEvents,
    openWorkspaceAtPath,
    openWorkspace,
    openTerminal,
    openPreview,
    flushCurrentSession: editor.flushCurrentSession,
  };
}

let folderDialogOpen = false;

export function useOrchestratorEffects(stores: AppStores) {
  const { shell, preferences, workspace, editor, fileTree } = stores;

  useEffect(() => {
    workspace.startWatcherListeners();
    return () => workspace.cleanup();
  }, [workspace]);

  const workspacePath = useStoreValue(workspace, (state) => state.workspace);
  const showHiddenFiles = useStoreValue(
    preferences,
    (state) => state.settings.showHiddenFiles,
  );
  const zoomLevel = useStoreValue(
    preferences,
    (state) => state.settings.zoomLevel,
  );

  useEffect(() => {
    void workspace.syncWatcher(workspacePath);
  }, [workspace, workspacePath]);

  useEffect(() => {
    if (!isTauri() || !workspacePath) return;
    const rescan = () => {
      if (document.visibilityState !== "visible") return;
      if (workspace.watcherRoot.current) return;
      void workspace.refreshWorkspace(workspacePath);
    };
    window.addEventListener("focus", rescan);
    document.addEventListener("visibilitychange", rescan);
    return () => {
      window.removeEventListener("focus", rescan);
      document.removeEventListener("visibilitychange", rescan);
    };
  }, [workspace, workspacePath]);

  useEffect(() => {
    if (!workspacePath) return;
    const key = `${workspacePath}\u0000${showHiddenFiles}`;
    if (
      workspace.scannedTree.current === key ||
      workspace.scanningTree.current === key
    )
      return;
    void workspace.refreshWorkspace(workspacePath);
  }, [workspace, showHiddenFiles, workspacePath]);

  useEffect(() => {
    const onDrop = () => fileTree.startOsDropListener();
    onDrop();
    return () => fileTree.stopOsDropListener();
  }, [fileTree, workspacePath, zoomLevel]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      await editor.restoreWorkspaceSession(workspacePath);
      if (cancelled) return;
    })();
    return () => {
      cancelled = true;
    };
  }, [editor, workspacePath]);

  const groups = useStoreValue(editor, (state) => state.groups);
  const layout = useStoreValue(editor, (state) => state.layout);
  const activeGroupId = useStoreValue(editor, (state) => state.activeGroupId);
  const openFiles = useStoreValue(editor, (state) => state.openFiles);
  const agentNotifications = useStoreValue(
    preferences,
    (state) => state.settings.agentNotifications,
  );
  const agentHtmlRenderData = useStoreValue(
    preferences,
    (state) => state.settings.agentHtmlRenderData,
  );
  const allSettings = useStoreValue(preferences, (state) => state.settings);

  useEffect(() => {
    editor.saveSession(workspacePath);
  }, [editor, workspacePath, groups, layout, activeGroupId]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const state = editor.getState();
      const pinned = new Set<string>();
      for (const group of state.groups) {
        if (group.activePath) pinned.add(group.activePath);
      }
      for (const file of state.openFiles) {
        if (file.dirty) pinned.add(file.path);
      }
      for (const path of state.pendingEditorContent) pinned.add(path);
      trimModels(pinned);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [editor, groups, openFiles]);

  useEffect(() => {
    if (!isTauri()) return;
    void invoke("agent_notification_prefs_set", {
      enabled: agentNotifications,
    }).catch(() => undefined);
  }, [agentNotifications]);

  useEffect(() => {
    if (!isTauri()) return;
    void invoke("agent_html_render_prefs_set", {
      enabled: agentHtmlRenderData,
    }).catch(() => undefined);
  }, [agentHtmlRenderData]);

  useEffect(() => {
    if (!isTauri()) return;
    void invoke("agent_efficiency_prefs_set", {
      prefs: {
        leanInstructions: allSettings.agentLeanInstructions,
        contextAttachments: allSettings.agentContextAttachments,
        workspaceTool: allSettings.agentWorkspaceTool,
        tokenReport: allSettings.agentTokenReport,
        idleCompaction: allSettings.agentIdleCompaction,
        freshMode: allSettings.agentFreshMode,
        freshThreshold: allSettings.agentFreshThreshold,
        freshCap: allSettings.agentFreshCap,
        tools: allSettings.agentTools,
        outputCompressor: allSettings.agentOutputCompressor,
        outputWrapper: allSettings.agentOutputWrapper,
        toolAutoUpdate: allSettings.agentToolAutoUpdate,
        sideTaskModel: allSettings.agentSideTaskModel,
      },
    }).catch(() => undefined);
  }, [
    allSettings.agentLeanInstructions,
    allSettings.agentContextAttachments,
    allSettings.agentWorkspaceTool,
    allSettings.agentTokenReport,
    allSettings.agentIdleCompaction,
    allSettings.agentFreshMode,
    allSettings.agentFreshThreshold,
    allSettings.agentFreshCap,
    allSettings.agentTools,
    allSettings.agentOutputCompressor,
    allSettings.agentOutputWrapper,
    allSettings.agentToolAutoUpdate,
    allSettings.agentSideTaskModel,
  ]);

  useEffect(() => {
    if (!isTauri()) return;
    void getVersion()
      .then((version) => shell.setState({ appVersion: version }))
      .catch(() => shell.setState({ appVersion: "" }));
  }, [shell]);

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

  const titleBarEnabled = useStoreValue(
    preferences,
    (state) => state.settings.titleBarEnabled,
  );
  useEffect(() => {
    if (!isTauri()) return;
    void getCurrentWindow()
      .setDecorations(!titleBarEnabled)
      .catch((error: unknown) =>
        shell.setMessage(`Could not update window decorations: ${String(error)}`),
      );
  }, [shell, titleBarEnabled]);

  useEffect(() => {
    if (isTauri()) {
      void getCurrentWebview()
        .setZoom(zoomLevel)
        .catch((error: unknown) =>
          shell.setMessage(`Could not set zoom: ${String(error)}`),
        );
    } else {
      document.documentElement.style.zoom = String(zoomLevel);
    }
  }, [shell, zoomLevel]);

  const {
    agentSpeechToTextEnabled,
    agentSpeechToTextModel,
    agentSpeechToTextActivation,
  } = useStoreValue(preferences, (state) => state.settings);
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

  const historyRestoreStarted = useRef(false);
  useEffect(() => {
    if (historyRestoreStarted.current) return;
    historyRestoreStarted.current = true;
    const previousWorkspace = localStorage.getItem("arc.lastWorkspace");
    if (!previousWorkspace) return;
    void (async () => {
      try {
        if (!(await requestWorkspaceAccess(previousWorkspace))) {
          localStorage.removeItem("arc.lastWorkspace");
          shell.setMessage("Folder access declined.");
          return;
        }
        workspace.setWorkspace(previousWorkspace);
        void invoke("workspace_set_current", { root: previousWorkspace });
        shell.setMessage("");
        void workspace.refreshWorkspace(previousWorkspace).catch(() => {
          localStorage.removeItem("arc.lastWorkspace");
        });
      } catch {
        localStorage.removeItem("arc.lastWorkspace");
      }
    })();
  }, [historyRestoreStarted, shell, workspace]);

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
}

function useStoreValue<T extends object, S>(
  store: { getState: () => T; subscribe: (listener: () => void) => () => void },
  selector: (state: T) => S,
): S {
  return useStoreSelector(store as never, selector);
}
