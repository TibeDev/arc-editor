import { useEffect, useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import type { AppScreen } from "../../lib/machinePreferences";
import type { ShellStore } from "../state/shellStore";

export type StartupPhase = "checking" | "chooser" | "ready";

export function useStartupGate(shell: ShellStore) {
  const [startupPhase, setStartupPhase] = useState<StartupPhase>(() =>
    isTauri() ? "checking" : "ready",
  );
  const [chooserPending, setChooserPending] = useState<AppScreen | null>(null);
  const [chooserRetryChoice, setChooserRetryChoice] = useState<AppScreen | null>(
    null,
  );
  const [chooserError, setChooserError] = useState("");

  useEffect(() => {
    if (!isTauri()) return;
    let cancelled = false;
    void invoke<boolean>("startup_screen_check")
      .then((required) => {
        if (cancelled) return;
        setStartupPhase(required ? "chooser" : "ready");
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        shell.setMessage(`Could not check startup screen: ${String(error)}`);
        setStartupPhase("ready");
      });
    return () => {
      cancelled = true;
    };
  }, [shell]);

  const confirmStartupChoice = async (choice: AppScreen) => {
    if (chooserPending) return;
    setChooserPending(choice);
    setChooserError("");
    try {
      await invoke("startup_screen_confirm");
      shell.chooseStartupScreen(choice);
      setChooserRetryChoice(null);
      setStartupPhase("ready");
    } catch (error: unknown) {
      setChooserPending(null);
      setChooserRetryChoice(choice);
      setChooserError(
        `Could not save your choice: ${String(error)}. Try again.`,
      );
    }
  };

  const retryStartupChoice = () => {
    if (chooserRetryChoice) void confirmStartupChoice(chooserRetryChoice);
  };

  return {
    startupPhase,
    startupReady: startupPhase === "ready",
    chooserPending,
    chooserError,
    confirmStartupChoice,
    retryStartupChoice,
  };
}
