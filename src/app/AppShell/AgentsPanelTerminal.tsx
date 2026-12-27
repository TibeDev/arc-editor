import { lazy, Suspense, useEffect } from "react";
import { useActiveTheme, useAppStores, usePreferences, useTerminals } from "../state/AppProviders";

const TerminalView = lazy(() => import("../../components/common/TerminalView"));

export default function AgentsPanelTerminal({
  workspace,
  active,
}: {
  workspace: string;
  active: boolean;
}) {
  const { terminals } = useAppStores();
  const settings = usePreferences((state) => state.settings);
  const theme = useActiveTheme();
  const terminalId = useTerminals((state) => state.agentsDockTerminalId);
  const terminal = useTerminals((state) =>
    state.terminals.find((entry) => entry.id === state.agentsDockTerminalId),
  );

  useEffect(() => {
    terminals.openAgentsDockTerminal(workspace);
  }, [terminals, workspace]);

  const session = terminal && terminal.id === terminalId ? terminal : null;
  if (!session) return <div className="flex-1 min-h-0 bg-app-canvas" />;

  return (
    <div className="agents-panel-terminal flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden bg-app-canvas">
      <div className="agents-panel-terminal-host relative flex-1 min-h-0 overflow-hidden [&_.terminal-view]:h-full">
        <Suspense fallback={<div className="terminal-view" />}>
          <TerminalView
            session={session}
            active={active}
            theme={theme}
            settings={settings}
            onTitleChange={terminals.updateTerminalTitle}
          />
        </Suspense>
      </div>
    </div>
  );
}
