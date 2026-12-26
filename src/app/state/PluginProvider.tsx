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
  const workspacePath = useStoreSelector(workspace, (state) => state.workspace);
  const files = useStoreSelector(workspace, (state) => state.files);
  const terminalSessions = useStoreSelector(terminals, (state) => state.terminals);
  const settings = useStoreSelector(preferences, (state) => state.settings);
  const themes = useStoreSelector(preferences, (state) => state.themes);
  const appThemes = useStoreSelector(preferences, (state) => state.appThemes);
  const themePreview = useStoreSelector(preferences, (state) => state.themePreview);
  const fileContentsRef = useRef(editor.getState().contents);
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
    themes.find((theme) => theme.id === settings.selectedTheme) ?? themes[0];
  const activeTheme =
    shell.getState().themeMakerOpen && themePreview
      ? themePreview
      : savedTheme;

  const host = usePluginHost({
    workspace: workspacePath,
    setMessage: shell.setMessage,
    getEditorState: () => editor.getState(),
    subscribeEditor: (listener) => editor.subscribe(listener),
    setActiveTab: editor.setActiveTab,
    editorViews: editor.editorViews,
    fileContents: fileContentsRef,
    terminals: terminalSessions,
    settings,
    activeTheme,
    themes,
    appThemes,
    saveThemeFile: preferences.saveThemeFile,
    applySettings: preferences.updateSettings,
    reloadAppThemeList: preferences.reloadAppThemeList,
    getViewValues: () => ({
      viewerOpen: fileTree.getState().viewerOpen,
      searchOpen: fileTree.getState().searchOpen,
      settingsOpen: shell.getState().settingsOpen,
      themeMakerOpen: shell.getState().themeMakerOpen,
    }),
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
    files,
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
    const sync = () => {
      fileContentsRef.current = editor.getState().contents;
    };
    sync();
    return editor.subscribe(sync);
  }, [editor]);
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
