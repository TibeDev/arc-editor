import { invoke } from "@tauri-apps/api/core";
import {
  forgetTerminalOutput,
  subscribeTerminalOutput,
  terminalOutputReady,
} from "./terminalOutput";

const AUTH_COMMAND =
  "gh auth login --hostname github.com --git-protocol https --web && echo __ARC_GH_AUTH_DONE__ || echo __ARC_GH_AUTH_FAILED__";

export function stripAnsi(text: string): string {
  return text
    // eslint-disable-next-line no-control-regex -- ANSI escape sequences start with ESC.
    .replaceAll(/\u001b\[[0-?]*[ -/]*[@-~]/g, "")
    .replaceAll('\r', "\n");
}

export function parseGithubDeviceCode(text: string): string | null {
  const match =
    text.match(/one-time code\s*:\s*([A-Z0-9]{4}-[A-Z0-9]{4})/i) ??
    text.match(/\b([A-Z0-9]{4}-[A-Z0-9]{4})\b/i);
  return match ? match[1].toUpperCase() : null;
}

export type GithubDeviceAuthOptions = {
  cwd?: string | null;
  onCode: (code: string) => void;
  onFailed?: () => void;
};

export async function startGithubDeviceAuth({
  cwd = null,
  onCode,
  onFailed,
}: GithubDeviceAuthOptions): Promise<() => void> {
  const id = `github-auth-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  await terminalOutputReady();
  let output = "";
  let enterSent = false;
  let failedSent = false;
  let stopped = false;
  const unsubscribe = subscribeTerminalOutput(id, (data) => {
    if (stopped) return;
    output = `${output}${data}`.slice(-12000);
    const plain = stripAnsi(output);
    const code = parseGithubDeviceCode(plain);
    if (code) {
      onCode(code);
      if (!enterSent) {
        enterSent = true;
        void invoke("terminal_write", { id, data: "\r" });
      }
    }
    if (!failedSent && plain.includes("__ARC_GH_AUTH_FAILED__")) {
      failedSent = true;
      onFailed?.();
    }
  });
  const stop = () => {
    if (stopped) return;
    stopped = true;
    unsubscribe();
    void invoke("terminal_close", { id }).catch(() => undefined);
    forgetTerminalOutput(id);
  };
  try {
    await invoke("terminal_spawn", {
      id,
      cwd: cwd || null,
      command: AUTH_COMMAND,
    });
  } catch (error) {
    stop();
    throw error;
  }
  return stop;
}
