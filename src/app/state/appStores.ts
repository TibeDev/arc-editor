import { createEditorStore } from "./editorStore";
import type { EditorPluginRuntime } from "./editorStore";
import { createFileTreeStore } from "./fileTreeStore";
import { createOrchestrator } from "./orchestrator";
import { createPreferencesStore } from "./preferencesStore";
import { createShellStore } from "./shellStore";
import { createTerminalStore } from "./terminalStore";
import { createWorkspaceStore } from "./workspaceStore";

export function createAppStores() {
  const shell = createShellStore();
  const preferences = createPreferencesStore(shell);
  const runtimeRef = { current: null as EditorPluginRuntime | null };
  const orchestratorRef = {
    current: null as ReturnType<typeof createOrchestrator> | null,
  };
  const workspace = createWorkspaceStore({
    getShowHiddenFiles: () =>
      preferences.getState().settings.showHiddenFiles,
    setMessage: shell.setMessage,
    processFsEvents: (events) =>
      orchestratorRef.current?.processFsEvents(events) ?? Promise.resolve(),
  });
  const terminalRef = {
    current: null as ReturnType<typeof createTerminalStore> | null,
  };
  const editor = createEditorStore({
    getWorkspace: () => workspace.getState().workspace,
    getSettings: () => preferences.getState().settings,
    getFiles: () => workspace.getState().files,
    setMessage: shell.setMessage,
    messageHovered: shell.messageHovered,
    getRuntime: () => runtimeRef.current,
    getTerminals: () => terminalRef.current?.getState().terminals ?? [],
    closeTerminalForTab: (key) => terminalRef.current?.closeTerminalForTab(key),
    removePreview: (key) => terminalRef.current?.removePreview(key),
    onShowTab: () => {
      shell.setSettingsOpen(false);
      shell.setThemeMakerOpen(false);
      shell.setMessage("");
    },
    showEditor: () => shell.setScreen("editor"),
    showAgentsScreen: () => shell.setScreen("agents"),
  });
  const terminals = createTerminalStore({
    getWorkspace: () => workspace.getState().workspace,
    getActiveGroupId: () => editor.getState().activeGroupId,
    getGroups: () => editor.getState().groups,
    showTab: editor.showTab,
    createSplitGroup: editor.createSplitGroup,
    emitEvent: (event, payload) => runtimeRef.current?.emitEvent(event, payload),
    setMessage: shell.setMessage,
    showEditor: () => shell.setScreen("editor"),
  });
  const fileTree = createFileTreeStore({
    workspace,
    editor,
    shell,
    getZoomLevel: () => preferences.getState().settings.zoomLevel,
  });
  terminalRef.current = terminals;
  const orchestrator = createOrchestrator({
    shell,
    preferences,
    workspace,
    editor,
    terminals,
    fileTree,
  });
  orchestratorRef.current = orchestrator;
  const appCommandsRef = { current: [] as unknown[] };
  const lastActiveEditorPath = { current: "" };
  return {
    shell,
    preferences,
    workspace,
    editor,
    terminals,
    fileTree,
    orchestrator,
    runtimeRef,
    appCommandsRef,
    lastActiveEditorPath,
    setAppCommands: (commands: unknown[]) => {
      appCommandsRef.current = commands;
    },
    setLastActiveEditorPath: (path: string) => {
      lastActiveEditorPath.current = path;
    },
  };
}

export type AppStoresResult = ReturnType<typeof createAppStores>;
