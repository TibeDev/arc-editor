import { lazy, memo, Suspense, useCallback, useMemo } from "react";
import type { ReactNode } from "react";
import { Settings as SettingsIcon } from "lucide-react";
import { IconButton } from "../../ui";
import type { OpenInEditor } from "../../lib/agents/types";
import {
  useActiveTheme,
  useAppStores,
  useEditor,
  usePreferences,
  useTerminals,
  useWorkspace,
} from "../state/AppProviders";
import AgentsTerminalDock from "./AgentsTerminalDock";

const DesktopAgentsWorkspace = lazy(
  () =>
    import("../../components/agents/DesktopAgentsWorkspace/DesktopAgentsWorkspace"),
);

function AgentsScreen({
  visible,
  sidebarFooter,
}: {
  visible: boolean;
  sidebarFooter: ReactNode;
}) {
  const stores = useAppStores();
  const { editor, preferences, terminals, orchestrator, shell } = stores;
  const settings = usePreferences((state) => state.settings);
  const dirtyPathsKey = useEditor((state) =>
    state.openFiles
      .filter((file) => file.dirty)
      .map((file) => file.path)
      .join("\u0000"),
  );
  const workspacePath = useWorkspace((state) => state.workspace);
  const dockTerminalId = useTerminals((state) => state.agentsDockTerminalId);
  const dockFocusNonce = useTerminals((state) => state.agentsDockFocusNonce);
  const dockTerminal = useTerminals((state) =>
    state.terminals.find((terminal) => terminal.id === state.agentsDockTerminalId),
  );
  const theme = useActiveTheme();
  const updateSettings = preferences.updateSettings;
  const editorDirtyPaths = useMemo(
    () => (dirtyPathsKey ? dirtyPathsKey.split("\u0000") : []),
    [dirtyPathsKey],
  );
  const openProjectInEditor = useCallback(
    (path: string) => {
      void orchestrator.openWorkspaceAtPath(path);
    },
    [orchestrator],
  );
  const revealProject = useCallback((path: string) => {
    void import("../../lib/openFolder")
      .then((module) => module.openFolder(path))
      .catch(() => undefined);
  }, []);
  const saveAllDirty = useCallback(
    () => editor.saveDirtyRef.current(),
    [editor],
  );
  const changeSidebarWidth = useCallback(
    (width: number) => updateSettings({ agentSidebarWidth: width }),
    [updateSettings],
  );
  const changeSidebarHidden = useCallback(
    (hidden: boolean) => updateSettings({ agentSidebarHidden: hidden }),
    [updateSettings],
  );
  const changeOpenInEditor = useCallback(
    (value: OpenInEditor) => updateSettings({ agentOpenInEditor: value }),
    [updateSettings],
  );
  const settingsButton = useMemo(
    () => (
      <IconButton
        label="Settings (Ctrl+,)"
        onClick={() => shell.setSettingsOpen(true)}
      >
        <SettingsIcon size={14} />
      </IconButton>
    ),
    [shell],
  );
  const renderTerminalDock = useCallback(
    () =>
      dockTerminal && dockTerminal.id === dockTerminalId ? (
        <AgentsTerminalDock
          key={dockTerminal.id}
          session={dockTerminal}
          active={visible}
          focusToken={dockFocusNonce}
          theme={theme}
          settings={settings}
          onTitleChange={terminals.updateTerminalTitle}
          onClose={() => terminals.closeAgentsDockTerminal()}
        />
      ) : null,
    [
      dockFocusNonce,
      dockTerminal,
      dockTerminalId,
      settings,
      terminals,
      theme,
      visible,
    ],
  );
  return (
    <Suspense fallback={<div className="editor-empty" />}>
      <DesktopAgentsWorkspace
        visible={visible}
        editorWorkspace={workspacePath}
        editorDirtyPaths={editorDirtyPaths}
        confirmDirtyFiles={settings.agentConfirmDirtyFiles}
        onOpenProjectInEditor={openProjectInEditor}
        onRevealProject={revealProject}
        onSaveAllDirty={saveAllDirty}
        enabledProviderIds={settings.agentEnabledProviderIds}
        hiddenModelIds={settings.agentHiddenModelIds}
        sidebarWidth={settings.agentSidebarWidth}
        sidebarHidden={settings.agentSidebarHidden}
        onSidebarWidthChange={changeSidebarWidth}
        onSidebarHiddenChange={changeSidebarHidden}
        openInEditor={settings.agentOpenInEditor}
        onOpenInEditorChange={changeOpenInEditor}
        theme={theme}
        terminalSettings={settings}
        onOpenTerminal={terminals.openAgentsDockTerminal}
        sidebarTopAction={settingsButton}
        sidebarFooter={sidebarFooter}
        renderTerminalDock={renderTerminalDock}
      />
    </Suspense>
  );
}

export default memo(AgentsScreen);
