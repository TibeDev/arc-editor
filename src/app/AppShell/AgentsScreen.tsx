import { lazy, Suspense } from "react";
import type { ReactNode } from "react";
import { Settings as SettingsIcon } from "lucide-react";
import { IconButton } from "../../ui";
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

export default function AgentsScreen({
  visible,
  sidebarFooter,
}: {
  visible: boolean;
  sidebarFooter: ReactNode;
}) {
  const stores = useAppStores();
  const { editor, preferences, terminals, orchestrator, shell } = stores;
  const settings = usePreferences((state) => state.settings);
  const editorState = useEditor((state) => state);
  const workspacePath = useWorkspace((state) => state.workspace);
  const dockTerminalId = useTerminals((state) => state.agentsDockTerminalId);
  const dockFocusNonce = useTerminals((state) => state.agentsDockFocusNonce);
  const dockTerminal = useTerminals((state) =>
    state.terminals.find((terminal) => terminal.id === state.agentsDockTerminalId),
  );
  const theme = useActiveTheme();
  const updateSettings = preferences.updateSettings;
  const settingsButton = (
    <IconButton
      label="Settings (Ctrl+,)"
      onClick={() => shell.setSettingsOpen(true)}
    >
      <SettingsIcon size={14} />
    </IconButton>
  );
  return (
    <Suspense fallback={<div className="editor-empty" />}>
      <DesktopAgentsWorkspace
        visible={visible}
        editorWorkspace={workspacePath}
        editorDirtyPaths={editorState.openFiles
          .filter((file) => file.dirty)
          .map((file) => file.path)}
        confirmDirtyFiles={settings.agentConfirmDirtyFiles}
        onOpenProjectInEditor={(path) =>
          void orchestrator.openWorkspaceAtPath(path)
        }
        onRevealProject={(path) => {
          void import("../../lib/openFolder")
            .then((module) => module.openFolder(path))
            .catch(() => undefined);
        }}
        onSaveAllDirty={() => editor.saveDirtyRef.current()}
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
        onOpenInEditorChange={(value) =>
          updateSettings({ agentOpenInEditor: value })
        }
        theme={theme}
        terminalSettings={settings}
        onOpenTerminal={terminals.openAgentsDockTerminal}
        sidebarTopAction={settingsButton}
        sidebarFooter={sidebarFooter}
        renderTerminalDock={() =>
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
          ) : null
        }
      />
    </Suspense>
  );
}
