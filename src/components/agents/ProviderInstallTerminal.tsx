import { Suspense, lazy, useEffect, useRef } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { AppSettings, ThemeDefinition } from "../../lib/settings";
import { forgetTerminalOutput } from "../../lib/terminalOutput";
import type { AgentInstallTerminalProps } from "./host";

const TerminalView = lazy(() => import("../TerminalView"));

const ignoreTitle = () => undefined;

export default function ProviderInstallTerminal({
  launch,
  onExit,
  theme,
  terminalSettings,
}: AgentInstallTerminalProps & {
  theme: ThemeDefinition;
  terminalSettings: AppSettings;
}) {
  const onExitRef = useRef(onExit);
  onExitRef.current = onExit;

  useEffect(() => {
    let disposed = false;
    let unlisten: (() => void) | undefined;
    void listen<{ id: string; code: number | null }>(
      "terminal-exit",
      (event) => {
        if (event.payload.id === launch.sessionId) {
          onExitRef.current(event.payload.code);
        }
      },
    ).then((stop) => {
      if (disposed) stop();
      else unlisten = stop;
    });
    return () => {
      disposed = true;
      unlisten?.();
      void invoke("terminal_close", { id: launch.sessionId }).catch(
        () => undefined,
      );
      forgetTerminalOutput(launch.sessionId);
    };
  }, [launch.sessionId]);

  return (
    <Suspense fallback={<div className="terminal-view" />}>
      <TerminalView
        key={launch.sessionId}
        session={{
          id: launch.sessionId,
          cwd: launch.cwd,
          command: launch.command,
        }}
        active
        theme={theme}
        settings={terminalSettings}
        onTitleChange={ignoreTitle}
      />
    </Suspense>
  );
}
