import { memo, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import type { ComponentProps } from "react";
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { appDataDir, join } from "@tauri-apps/api/path";
import { open } from "@tauri-apps/plugin-dialog";
import { mkdir, writeFile } from "@tauri-apps/plugin-fs";
import { revealItemInDir } from "@tauri-apps/plugin-opener";
import { agentsApi } from "../../../lib/agents/api";
import { copyText } from "../../../lib/agents/sanitize";
import { store } from "../../../lib/agents/store";
import { startGithubDeviceAuth } from "../../../lib/githubAuth";
import { sttApi } from "../../../lib/sttCommands";
import type { AppSettings, ThemeDefinition } from "../../../lib/settings";
import { isLightTheme } from "../../../app/brand";
import AgentTerminalPane from "./AgentTerminalPane";
import IssuesPanel from "../../IssuesPanel/IssuesPanel";
import AgentsWorkspace from "../AgentsWorkspace/AgentsWorkspace";
import type { AgentsHost, AgentsHostFiles } from "../host";

const desktopFiles: AgentsHostFiles = {
  saveImage: async (file, name) => {
    const directory = await join(await appDataDir(), "agent", "attachments");
    await mkdir(directory, { recursive: true });
    const safeName = name.replaceAll(/[^\w.-]+/g, "-");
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
  return startGithubDeviceAuth({ cwd: null, onCode });
}

const desktopAgentsHost: AgentsHost = {
  openExternalUrl: (url) => {
    void invoke("open_external_url", { url }).catch(() => copyText(url));
  },
  cloneProject: async (slug) => {
    const parent = await agentsApi.pickProject();
    if (!parent) return null;
    const path = await agentsApi.githubCloneRepo(slug, parent);
    return store.addProject(path);
  },
  pickProjectFolder: true,
  files: desktopFiles,
  startGithubAuth,
  workspaceFocus: () => agentsApi.getWorkspaceFocus(),
};

function useDesktopAgentsHost(
  theme: ThemeDefinition,
  terminalSettings: AppSettings,
  onOpenTerminal: (path: string) => void,
): AgentsHost {
  const openTerminalRef = useRef(onOpenTerminal);
  useLayoutEffect(() => {
    openTerminalRef.current = onOpenTerminal;
  }, [onOpenTerminal]);
  const {
    agentSpeechToTextEnabled,
    agentSpeechToTextModel,
    agentSpeechToTextActivation,
    agentSpeechToTextShortcut,
  } = terminalSettings;
  return useMemo(
    () => ({
      ...desktopAgentsHost,
      openTerminal: (path) => openTerminalRef.current(path),
      speechToText: agentSpeechToTextEnabled
        ? {
            activation: agentSpeechToTextActivation,
            shortcut: agentSpeechToTextShortcut,
            start: (onEvent) => sttApi.start(agentSpeechToTextModel, onEvent),
            stop: sttApi.stop,
            cancel: sttApi.cancel,
          }
        : undefined,
      renderTerminalPane: (props) => (
        <AgentTerminalPane
          {...props}
          theme={theme}
          terminalSettings={terminalSettings}
        />
      ),
    }),
    [
      theme,
      terminalSettings,
      agentSpeechToTextEnabled,
      agentSpeechToTextModel,
      agentSpeechToTextActivation,
      agentSpeechToTextShortcut,
    ],
  );
}

export function DesktopIssuesPanel(
  props: Omit<ComponentProps<typeof IssuesPanel>, "host">,
) {
  return <IssuesPanel {...props} host={desktopAgentsHost} />;
}

export default memo(function DesktopAgentsWorkspace({
  theme,
  terminalSettings,
  onOpenTerminal,
  currentFilePath = "",
  ...props
}: Omit<ComponentProps<typeof AgentsWorkspace>, "host"> & {
  theme: ThemeDefinition;
  terminalSettings: AppSettings;
  onOpenTerminal: (path: string) => void;
  currentFilePath?: string;
}) {
  const host = useDesktopAgentsHost(theme, terminalSettings, onOpenTerminal);
  const workspacePath = props.editorWorkspace;
  useEffect(() => {
    void invoke("agent_workspace_focus_set", {
      focus: {
        filePath: currentFilePath || null,
        gitRoot: workspacePath || null,
      },
    }).catch(() => undefined);
  }, [currentFilePath, workspacePath]);
  return (
    <AgentsWorkspace
      {...props}
      resizeSmoothness={terminalSettings.resizeSmoothness}
      host={host}
      lightSurface={isLightTheme(theme)}
      tokenReportEnabled={terminalSettings.agentTokenReport}
      contextAttachmentsEnabled={terminalSettings.agentContextAttachments}
    />
  );
});
