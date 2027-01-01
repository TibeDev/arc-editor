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
  useWorkspace,
} from "../state/AppProviders";
import AgentsSidePanel from "./AgentsSidePanel";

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
  const currentFilePath = useEditor((state) => {
    const group = state.groups.find((entry) => entry.id === state.activeGroupId);
    return group?.activePath ?? "";
  });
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
  const renderAgentPanel = useCallback(
    ({
      workspace,
      onClose,
      initialTab,
    }: {
      workspace: string;
      onClose: () => void;
      initialTab?: "terminal";
    }) => (
      <AgentsSidePanel
        workspace={workspace}
        onClose={onClose}
        onStartChat={orchestrator.startIssueChat}
        initialTab={initialTab}
        onCloseTerminal={() => {
          terminals.closeAgentsDockTerminal();
        }}
      />
    ),
    [orchestrator, terminals],
  );
  return (
    <Suspense fallback={<div className="editor-empty" />}>
      <DesktopAgentsWorkspace
        visible={visible}
        editorWorkspace={workspacePath}
        currentFilePath={currentFilePath}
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
        renderAgentPanel={renderAgentPanel}
      />
    </Suspense>
  );
}

export default memo(AgentsScreen);
