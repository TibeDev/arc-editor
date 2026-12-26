import { Suspense, lazy, useEffect, useRef, useState } from "react";
import { RotateCcw, SquareTerminal } from "lucide-react";
import type {
  AgentProject,
  AgentProviderInstance,
  AgentTerminalLaunch,
  AgentThread,
} from "../../../lib/agents/types";
import type { AppSettings, ThemeDefinition } from "../../../lib/settings";
import { errorMessage } from "../../../lib/errors";
import { store } from "../../../lib/agents/store";
import { ensureProjectTrusted } from "../../../lib/agents/trust";
import { Button, IconButton } from "../../../ui";
import AgentModelPicker from "../common/AgentModelPicker";
import ProviderIcon from "../../common/ProviderIcon";

const TerminalView = lazy(() => import("../../common/TerminalView"));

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
    const timer = window.setTimeout(
      () => void run(() => store.launchTerminal(thread.id)),
      0,
    );
    return () => window.clearTimeout(timer);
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
      <div className="agents-terminal-intro flex-1 flex flex-col items-center justify-center gap-sm px-xl py-3xl text-center text-app-secondary">
        <ProviderIcon driver={provider.driver} size={28} />
        <h2 className="m-0 text-xl font-medium leading-tight text-app-text">{provider.label}</h2>
        <p className="agents-terminal-path m-0 max-w-full min-w-0 font-code text-lg leading-normal text-app-muted overflow-hidden text-ellipsis whitespace-nowrap">
          {workingPath}
        </p>
        <p className="m-0 max-w-[calc(var(--space-xs)*105)] text-lg leading-normal">
          {provider.label} runs in its own terminal. Arc does not record its
          messages or send notifications for it.
        </p>
        {error ? (
          <p className="agents-terminal-error m-0 max-w-[calc(var(--space-xs)*105)] text-lg leading-normal text-app-error" role="alert">
            {error}
          </p>
        ) : null}
        <div className="agents-terminal-actions flex items-center gap-sm mt-sm">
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
    <div className="agents-terminal-pane flex-1 min-h-0 flex flex-col">
      <div className="agents-terminal-header flex items-center gap-sm min-h-control-md py-xs pl-xl pr-lg border-b border-app-border text-app-secondary">
        <ProviderIcon driver={provider.driver} size={15} />
        <span className="agents-terminal-label text-md font-medium text-app-text">{provider.label}</span>
        <span className="agents-terminal-path min-w-0 flex-1 truncate font-code text-sm text-app-muted">
          {launch.cwd}
        </span>
        {error ? (
          <span className="agents-terminal-error overflow-hidden text-ellipsis whitespace-nowrap text-app-error text-md" role="alert">
            {error}
          </span>
        ) : null}
        <IconButton
          label={`Restart ${provider.label}`}
          disabled={busy}
          onClick={() => restart(launch.sessionId)}
        >
          <RotateCcw size={15} />
        </IconButton>
      </div>
      <div className="agents-terminal-host relative flex-1 min-h-0 overflow-hidden [&_.terminal-view]:h-full">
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
