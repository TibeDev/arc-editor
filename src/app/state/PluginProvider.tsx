import { createContext, useContext, useEffect, useRef } from "react";
import type { Dispatch, ReactNode, SetStateAction } from "react";
import { usePluginHost } from "../hooks/usePluginHost";
import type { PluginCommandDefinition } from "../../lib/pluginRuntime";
import { useAppStores } from "./AppProviders";
import { useStoreSelector } from "./store";

type PluginHostValue = ReturnType<typeof usePluginHost>;

const PluginHostContext = createContext<PluginHostValue | null>(null);

export function PluginHostProvider({ children }: { children: ReactNode }) {
  const stores = useAppStores();
  const {
    shell,
    preferences,
    workspace,
    editor,
    terminals,
    fileTree,
    orchestrator,
    runtimeRef,
    lastActiveEditorPath,
  } = stores;
  const editorState = useStoreSelector(editor, (state) => state);
  const workspaceState = useStoreSelector(workspace, (state) => state);
  const terminalsState = useStoreSelector(terminals, (state) => state);
  const prefsState = useStoreSelector(preferences, (state) => state);
  const shellState = useStoreSelector(shell, (state) => state);
  const viewerOpen = useStoreSelector(fileTree, (state) => state.viewerOpen);
  const searchOpen = useStoreSelector(fileTree, (state) => state.searchOpen);
  const fileContentsRef = useRef(editorState.contents);
  const pluginEmitRef = useRef<(event: string, payload: unknown) => void>(
    () => undefined,
  );

  const setSettingsOpen: Dispatch<SetStateAction<boolean>> = (update) =>
    shell.setSettingsOpen(
      typeof update === "function"
        ? update(shell.getState().settingsOpen)
        : update,
    );
  const setThemeMakerOpen: Dispatch<SetStateAction<boolean>> = (update) =>
    shell.setThemeMakerOpen(
      typeof update === "function"
        ? update(shell.getState().themeMakerOpen)
        : update,
    );
  const setViewerOpen: Dispatch<SetStateAction<boolean>> = (update) =>
    fileTree.setViewerOpen(
      typeof update === "function"
        ? update(fileTree.getState().viewerOpen)
        : update,
    );
  const setSearchOpen: Dispatch<SetStateAction<boolean>> = (update) =>
    fileTree.setState({
      searchOpen:
        typeof update === "function"
          ? update(fileTree.getState().searchOpen)
          : update,
    });

  const savedTheme =
    prefsState.themes.find(
      (theme) => theme.id === prefsState.settings.selectedTheme,
    ) ?? prefsState.themes[0];
  const activeTheme =
    shellState.themeMakerOpen && prefsState.themePreview
      ? prefsState.themePreview
      : savedTheme;

  const host = usePluginHost({
    workspace: workspaceState.workspace,
    setMessage: shell.setMessage,
    openFiles: editorState.openFiles,
    groups: editorState.groups,
    activeGroupId: editorState.activeGroupId,
    setActiveTab: editor.setActiveTab,
    editorViews: editor.editorViews,
    fileContents: fileContentsRef,
    terminals: terminalsState.terminals,
    settings: prefsState.settings,
    activeTheme,
    themes: prefsState.themes,
    appThemes: prefsState.appThemes,
    saveThemeFile: preferences.saveThemeFile,
    applySettings: preferences.updateSettings,
    reloadAppThemeList: preferences.reloadAppThemeList,
    viewerOpen,
    searchOpen,
    settingsOpen: shellState.settingsOpen,
    themeMakerOpen: shellState.themeMakerOpen,
    setViewerOpen,
    setSearchOpen,
    setSettingsOpen,
    setThemeMakerOpen,
    openPreview: terminals.openPreview,
    openWorkspaceAtPath: orchestrator.openWorkspaceAtPath,
    openGithubPanel: orchestrator.openGithubPanel,
    openPluginPanel: orchestrator.openPluginPanel,
    openAgentsPanel: orchestrator.openAgentsPanel,
    openBuilderPanel: orchestrator.openBuilderPanel,
    openIssuesPanel: orchestrator.openIssuesPanel,
    openRemoteSettings: orchestrator.openRemoteSettings,
    openFile: editor.openFile,
    deleteEntries: fileTree.deleteEntries,
    renameEntry: fileTree.renameEntry,
    saveFile: editor.saveFile,
    formatFile: editor.formatFile,
    closeTab: editor.closeTab,
    createSplitGroup: editor.createSplitGroup,
    updateFile: editor.updateFile,
    refreshWorkspace: workspace.refreshWorkspace,
    files: workspaceState.files,
    openTerminal: terminals.openTerminal,
    pluginEmitRef,
    getAppCommands: () =>
      stores.appCommandsRef.current as PluginCommandDefinition[],
    showTab: editor.showTab,
    lastActiveEditorPath,
    showEditor: () => shell.setScreen("editor"),
    isAgentsScreen: () => shell.getState().screen === "agents",
  });

  useEffect(() => {
    fileContentsRef.current = editorState.contents;
  }, [editorState.contents]);
  useEffect(() => {
    runtimeRef.current = host.pluginRuntime;
  }, [host.pluginRuntime, runtimeRef]);

  return (
    <PluginHostContext.Provider value={host}>
      {children}
    </PluginHostContext.Provider>
  );
}


export function usePluginHostContext(): PluginHostValue {
  const value = useContext(PluginHostContext);
  if (!value) throw new Error("Plugin host requires PluginHostProvider.");
  return value;
}
