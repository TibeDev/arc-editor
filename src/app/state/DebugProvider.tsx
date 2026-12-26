import { createContext, useContext } from "react";
import type { ReactNode } from "react";
import { useDebugController } from "../hooks/useDebugController";
import { DEBUG_CONSOLE_TAB_KEY, RUN_DEBUG_TAB_KEY } from "../constants";
import { useAppStores, useEditor } from "./AppProviders";
import { usePluginHostContext } from "./PluginProvider";

export function DebugProvider({ children }: { children: ReactNode }) {
  const stores = useAppStores();
  const plugin = usePluginHostContext();
  const { editor, terminals, shell } = stores;
  const editorState = useEditor((state) => state);
  const workspacePath = useWorkspacePath();
  const settings = useSettingsValue();

  const lastActivePath = editorState.lastActiveEditorPathState;
  const activeFile =
    plugin.activeEditorPath() ??
    (editorState.openFiles.some((file) => file.path === lastActivePath)
      ? lastActivePath
      : undefined);
  const showEditorTab = (key: string) => {
    editor.showTab(key);
    shell.setScreen("editor");
  };
  const debug = useDebugController({
    workspace: workspacePath,
    activeFile,
    settings,
    debugAdapters: plugin.pluginRuntime.debugAdapters,
    showTab: showEditorTab,
    openTerminal: terminals.openRunTerminal,
    openFile: (file) => editor.openFile(file),
    revealLine: (relativePath, line) => editor.setRevealLine(relativePath, line),
    setMessage: shell.setMessage,
  });
  const openRunDebugPanel = () => {
    showEditorTab(RUN_DEBUG_TAB_KEY);
    void debug.refreshConfigs();
  };
  const openDebugConsole = () => showEditorTab(DEBUG_CONSOLE_TAB_KEY);
  const toggleBreakpointAtActiveLine = () => {
    const state = editor.getState();
    const group = state.groups.find(
      (entry) => entry.id === state.activeGroupId,
    );
    const path = group?.activePath;
    if (!path || !state.openFiles.some((file) => file.path === path)) {
      shell.setMessage("Open a file to toggle a breakpoint.");
      return;
    }
    const views = editor.editorViews.current.get(path);
    const editorInstance =
      views?.get(state.activeGroupId) ?? views?.values().next().value;
    const line = editorInstance?.getPosition()?.lineNumber ?? 1;
    debug.toggleBreakpoint(path, line);
  };
  return (
    <DebugContext.Provider
      value={{
        debug,
        openRunDebugPanel,
        openDebugConsole,
        toggleBreakpointAtActiveLine,
      }}
    >
      {children}
    </DebugContext.Provider>
  );
}

import { useWorkspace, usePreferences } from "./AppProviders";
function useWorkspacePath() {
  return useWorkspace((state) => state.workspace);
}
function useSettingsValue() {
  return usePreferences((state) => state.settings);
}

type DebugContextValue = {
  debug: ReturnType<typeof useDebugController>;
  openRunDebugPanel: () => void;
  openDebugConsole: () => void;
  toggleBreakpointAtActiveLine: () => void;
};

const DebugContext = createContext<DebugContextValue | null>(null);

export function useDebugContext(): DebugContextValue {
  const value = useContext(DebugContext);
  if (!value) throw new Error("Debug requires DebugProvider.");
  return value;
}
