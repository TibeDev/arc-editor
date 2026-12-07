import { createContext, useContext } from "react";
import type { ReactNode } from "react";
import { agentsApi } from "../../lib/agents/api";
import { store } from "../../lib/agents/store";
import type { SpeechToTextAdapter } from "../../lib/stt";
import type {
  AgentProject,
  AgentProviderInstance,
  AgentThread,
} from "../../lib/agents/types";

export type AgentTerminalPaneProps = {
  thread: AgentThread;
  project: AgentProject;
  provider: AgentProviderInstance;
  providers: AgentProviderInstance[];
  started: boolean;
  workingPath: string;
  visible: boolean;
  onProviderChange: (providerId: string) => void;
};

export type AgentsHostFiles = {
  saveImage: (file: File, name: string) => Promise<string | undefined>;
  pickFiles: () => Promise<string[]>;
  reveal: (path: string) => void;
  onDropPaths: (
    handler: (paths: string[], x: number, y: number) => void,
  ) => () => void;
};

export type AgentsHost = {
  openExternalUrl: (url: string) => void;
  cloneProject: (slug: string) => Promise<AgentProject | null>;
  renderTerminalPane?: (props: AgentTerminalPaneProps) => ReactNode;
  windowsPaths?: boolean;
  // True when store.addProject() can open a native folder picker.
  pickProjectFolder?: boolean;
  files?: AgentsHostFiles;
  startGithubAuth?: (onCode: (code: string) => void) => Promise<() => void>;
  speechToText?: SpeechToTextAdapter;
  openTerminal?: (path: string) => void;
};

export const browserAgentsHost: AgentsHost = {
  openExternalUrl: (url) => {
    window.open(url, "_blank", "noopener,noreferrer");
  },
  cloneProject: async (slug) => {
    const project = await agentsApi.githubCloneProject(slug);
    await store.refreshProjects();
    await store.selectProject(project.id);
    return project;
  },
};

const AgentsHostContext = createContext<AgentsHost>(browserAgentsHost);

export const AgentsHostProvider = AgentsHostContext.Provider;

export function useAgentsHost(): AgentsHost {
  return useContext(AgentsHostContext);
}
