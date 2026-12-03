import { useMemo } from "react";
import type { ComponentProps } from "react";
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { appDataDir, join } from "@tauri-apps/api/path";
import { open } from "@tauri-apps/plugin-dialog";
import { mkdir, writeFile } from "@tauri-apps/plugin-fs";
import { revealItemInDir } from "@tauri-apps/plugin-opener";
import { agentsApi } from "../../lib/agents/api";
import { copyText } from "../../lib/agents/sanitize";
import { store } from "../../lib/agents/store";
import type { AppSettings, ThemeDefinition } from "../../lib/settings";
import {
  forgetTerminalOutput,
  subscribeTerminalOutput,
  terminalOutputReady,
} from "../../lib/terminalOutput";
import AgentTerminalPane from "./AgentTerminalPane";
import AgentsWorkspace from "./AgentsWorkspace";
import ProviderInstallTerminal from "./ProviderInstallTerminal";
import type { AgentsHost, AgentsHostFiles } from "./host";

const desktopFiles: AgentsHostFiles = {
  saveImage: async (file, name) => {
    const directory = await join(await appDataDir(), "agent", "attachments");
    await mkdir(directory, { recursive: true });
    const safeName = name.replace(/[^\w.-]+/g, "-");
    const suffix = Math.random().toString(36).slice(2, 8);
    const path = await join(directory, `${Date.now()}-${suffix}-${safeName}`);
    await writeFile(path, new Uint8Array(await file.arrayBuffer()));
    return path;
  },
  pickFiles: async () => {
    const selected = await open({
      title: "Attach files",
      multiple: true,
      directory: false,
    });
    const paths = Array.isArray(selected) ? selected : selected ? [selected] : [];
    return paths.filter((path): path is string => typeof path === "string");
  },
  reveal: (path) => {
    void revealItemInDir(path).catch(() => undefined);
  },
  onDropPaths: (handler) => {
    let unlisten: (() => void) | undefined;
    let disposed = false;
    void getCurrentWebview()
      .onDragDropEvent((event) => {
        if (event.payload.type !== "drop") return;
        const scale = window.devicePixelRatio || 1;
        handler(
          event.payload.paths,
          event.payload.position.x / scale,
          event.payload.position.y / scale,
        );
      })
      .then((stop) => {
        if (disposed) stop();
        else unlisten = stop;
      });
    return () => {
      disposed = true;
      unlisten?.();
    };
  },
};

async function startGithubAuth(onCode: (code: string) => void) {
  const id = `agent-github-auth-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  await terminalOutputReady();
  let output = "";
  let enterSent = false;
  let stopped = false;
  const unsubscribe = subscribeTerminalOutput(id, (data) => {
    output = `${output}${data}`.slice(-12000);
    const plain = output
      .replace(/\u001b\[[0-?]*[ -/]*[@-~]/g, "")
      .replace(/\r/g, "\n");
    const match =
      plain.match(/one-time code\s*:\s*([A-Z0-9]{4}-[A-Z0-9]{4})/i) ??
      plain.match(/\b([A-Z0-9]{4}-[A-Z0-9]{4})\b/i);
    if (!match || stopped) return;
    onCode(match[1].toUpperCase());
    if (!enterSent) {
      enterSent = true;
      void invoke("terminal_write", { id, data: "\r" });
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
      cwd: null,
      command:
        "gh auth login --hostname github.com --git-protocol https --web && echo __ARC_GH_AUTH_DONE__ || echo __ARC_GH_AUTH_FAILED__",
    });
  } catch (cause) {
    stop();
    throw cause;
  }
  return stop;
}

function useDesktopAgentsHost(
  theme: ThemeDefinition,
  terminalSettings: AppSettings,
): AgentsHost {
  return useMemo(
    () => ({
      openExternalUrl: (url) => {
        void invoke("open_external_url", { url }).catch(() => copyText(url));
      },
      cloneProject: async (slug) => {
        const parent = await agentsApi.pickProject();
        if (!parent) return null;
        const path = await agentsApi.githubCloneRepo(slug, parent);
        return store.addProject(path);
      },
      renderTerminalPane: (props) => (
        <AgentTerminalPane
          {...props}
          theme={theme}
          terminalSettings={terminalSettings}
        />
      ),
      renderInstallTerminal: (props) => (
        <ProviderInstallTerminal
          key={props.launch.sessionId}
          {...props}
          theme={theme}
          terminalSettings={terminalSettings}
        />
      ),
      files: desktopFiles,
      startGithubAuth,
    }),
    [theme, terminalSettings],
  );
}

export default function DesktopAgentsWorkspace({
  theme,
  terminalSettings,
  ...props
}: Omit<ComponentProps<typeof AgentsWorkspace>, "host"> & {
  theme: ThemeDefinition;
  terminalSettings: AppSettings;
}) {
  const host = useDesktopAgentsHost(theme, terminalSettings);
  return <AgentsWorkspace {...props} host={host} />;
}
