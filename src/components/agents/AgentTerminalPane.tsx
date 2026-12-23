import { Suspense, lazy, useEffect, useRef, useState } from "react";
import { RotateCcw, SquareTerminal } from "lucide-react";
import type {
  AgentProject,
  AgentProviderInstance,
  AgentTerminalLaunch,
  AgentThread,
} from "../../lib/agents/types";
import type { AppSettings, ThemeDefinition } from "../../lib/settings";
import { errorMessage } from "../../lib/errors";
import { store } from "../../lib/agents/store";
import { ensureProjectTrusted } from "../../lib/agents/trust";
import { Button, IconButton } from "../../ui";
import AgentModelPicker from "./AgentModelPicker";
import ProviderIcon from "./ProviderIcon";

const TerminalView = lazy(() => import("../TerminalView"));

const ignoreTitle = () => undefined;

export default function AgentTerminalPane({
  thread,
  project,
  provider,
  providers,
  started,
  workingPath,
  visible,
  theme,
  terminalSettings,
  onProviderChange,
}: {
  thread: AgentThread;
  project: AgentProject;
  provider: AgentProviderInstance;
  providers: AgentProviderInstance[];
  started: boolean;
  workingPath: string;
  visible: boolean;
  theme: ThemeDefinition;
  terminalSettings: AppSettings;
  onProviderChange: (providerId: string) => void;
}) {
  const [launch, setLaunch] = useState<AgentTerminalLaunch | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [pickerOpen, setPickerOpen] = useState(false);
  const launchingRef = useRef(false);
  const committed = provider.id === thread.providerInstanceId;

  const run = async (action: () => Promise<AgentTerminalLaunch>) => {
    if (launchingRef.current) return;
    launchingRef.current = true;
    setBusy(true);
    setError("");
    try {
      setLaunch(await action());
    } catch (error_) {
      setError(errorMessage(error_));
      if (/was not found/i.test(errorMessage(error_))) {
        void store.detectProviders();
        store.requestInstall(provider.id);
      }
    } finally {
      launchingRef.current = false;
      setBusy(false);
    }
  };

  useEffect(() => {
    if (!started || !committed || launch) return;
  // eslint-disable-next-line react/set-state-in-effect -- Launching the terminal sets busy state before the async launch.
    void run(() => store.launchTerminal(thread.id));
  }, [started, committed, thread.id]);

  const start = () =>
    void run(async () => {
      if (!(await ensureProjectTrusted(project))) {
        throw new Error("Grant trust to this project before starting a terminal.");
      }
      if (!committed) await store.setThreadProvider(thread.id, provider.id);
      return store.launchTerminal(thread.id);
    });

  const reopen = () => void run(() => store.launchTerminal(thread.id));

  const restart = (sessionId: string) =>
    void run(() => store.restartTerminal(thread.id, sessionId));

  if (!launch) {
    return (
      <div className="agents-terminal-intro">
        <ProviderIcon driver={provider.driver} size={28} />
        <h2>{provider.label}</h2>
        <p className="agents-terminal-path" title={workingPath}>
          {workingPath}
        </p>
        <p>
          {provider.label} runs in its own terminal. Arc does not record its
          messages or send notifications for it.
        </p>
        {error ? (
          <p className="agents-terminal-error" role="alert">
            {error}
          </p>
        ) : null}
        <div className="agents-terminal-actions">
          {started ? (
            <Button variant="primary" disabled={busy} onClick={reopen}>
              <SquareTerminal size={16} />
              {busy ? "Opening..." : `Open ${provider.label}`}
            </Button>
          ) : (
            <>
              <Button variant="primary" disabled={busy} onClick={start}>
                <SquareTerminal size={16} />
                {busy ? "Starting..." : `Start ${provider.label}`}
              </Button>
              <AgentModelPicker
                providers={providers}
                providerId={provider.id}
                onProviderChange={onProviderChange}
                modelKey=""
                onModelChange={(selection) => {
                  if (!committed) onProviderChange(selection.providerId);
                }}
                providerRunning={false}
                open={pickerOpen}
                onOpenChange={setPickerOpen}
              />
            </>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="agents-terminal-pane">
      <div className="agents-terminal-header">
        <ProviderIcon driver={provider.driver} size={15} />
        <span className="agents-terminal-label">{provider.label}</span>
        <span className="agents-terminal-path" title={launch.cwd}>
          {launch.cwd}
        </span>
        {error ? (
          <span className="agents-terminal-error" role="alert">
            {error}
          </span>
        ) : null}
        <IconButton
          label={`Restart ${provider.label}`}
          title={`Restart ${provider.label}`}
          disabled={busy}
          onClick={() => restart(launch.sessionId)}
        >
          <RotateCcw size={15} />
        </IconButton>
      </div>
      <div className="agents-terminal-host">
        <Suspense fallback={<div className="terminal-view" />}>
          <TerminalView
            key={launch.sessionId}
            session={{
              id: launch.sessionId,
              cwd: launch.cwd,
              command: launch.command,
            }}
            active={visible}
            theme={theme}
            settings={terminalSettings}
            onTitleChange={ignoreTitle}
          />
        </Suspense>
      </div>
    </div>
  );
}
