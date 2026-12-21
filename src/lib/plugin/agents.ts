import type { agentsApi as AgentsApi, AgentsEventHandlers } from "../agents/api";
import type {
  AgentApproval,
  AgentItem,
  AgentModel,
  AgentModelRef,
  AgentPermissionMode,
  AgentProject,
  AgentProviderInstance,
  AgentQuestion,
  AgentRun,
  AgentThread,
  AgentThreadDetail,
  AgentThreadSummary,
  McpServerConfig,
  ProviderStatus,
} from "../agents/types";

export type PluginAgentsCreateOptions = {
  projectId: string;
  providerInstanceId: string;
  model?: AgentModelRef;
  instructions?: string;
  permissionMode?: AgentPermissionMode;
  /** Owned chats skip the empty-chat rule and the worktree. Defaults to true. */
  owned?: boolean;
};

export type PluginAgentsHandlers = {
  onItem?: (item: AgentItem) => void;
  onRun?: (run: AgentRun) => void;
  onApproval?: (approval: AgentApproval) => void;
  onQuestion?: (question: AgentQuestion) => void;
  onThread?: (thread: AgentThread) => void;
  onDeleted?: () => void;
};

export type PluginAgentsApi = {
  providers: () => Promise<AgentProviderInstance[]>;
  providerStatus: () => Promise<ProviderStatus>;
  startProvider: (providerInstanceId: string) => Promise<ProviderStatus>;
  models: (providerInstanceId: string) => Promise<AgentModel[]>;
  project: (path: string) => Promise<AgentProject | null>;
  projects: () => Promise<AgentProject[]>;
  threads: (projectId?: string) => Promise<AgentThreadSummary[]>;
  create: (options: PluginAgentsCreateOptions) => Promise<AgentThread>;
  open: (threadId: string) => Promise<AgentThreadDetail>;
  detail: (threadId: string) => Promise<AgentThreadDetail>;
  send: (threadId: string, text: string, model?: AgentModelRef) => Promise<string>;
  interrupt: (threadId: string) => Promise<void>;
  delete: (threadId: string) => Promise<void>;
  rename: (threadId: string, title: string) => Promise<void>;
  setPermissionMode: (threadId: string, mode: AgentPermissionMode) => Promise<AgentThread>;
  setInstructions: (threadId: string, instructions: string | null) => Promise<AgentThread>;
  setMcpServers: (threadId: string, servers: McpServerConfig[]) => Promise<void>;
  respondApproval: (approvalId: string, decision: "once" | "always" | "reject", feedback?: string) => Promise<void>;
  respondQuestion: (questionId: string, answers: unknown) => Promise<void>;
  rejectQuestion: (questionId: string) => Promise<void>;
  subscribe: (threadId: string, handlers: PluginAgentsHandlers) => () => void;
};

export type PluginAgentsDeps = {
  api: Pick<
    typeof AgentsApi,
    | "listProviders"
    | "providerStatus"
    | "providerStart"
    | "models"
    | "addProject"
    | "listProjects"
    | "listThreads"
    | "createThread"
    | "createOwnedThread"
    | "openThread"
    | "send"
    | "interrupt"
    | "deleteThread"
    | "renameThread"
    | "setThreadPermissionMode"
    | "setThreadInstructions"
    | "setThreadMcp"
    | "clearThreadMcp"
    | "respondApproval"
    | "respondQuestion"
    | "rejectQuestion"
  >;
  subscribe: (handlers: AgentsEventHandlers) => Promise<() => void>;
  ensureTrusted: (project: AgentProject) => Promise<boolean>;
  /** Registers cleanup with the plugin activation. */
  track: (dispose: () => void) => void;
};

/**
 * Agents access for one plugin. A plugin reaches only chats it created or
 * opened explicitly, and sees only those chats' events.
 */
export function createPluginAgentsApi(pluginId: string, deps: PluginAgentsDeps): PluginAgentsApi {
  const { api } = deps;
  const reachable = new Set<string>();
  const mcpThreads = new Set<string>();
  const approvalThreads = new Map<string, string>();
  const questionThreads = new Map<string, string>();

  deps.track(() => {
    for (const threadId of mcpThreads) void api.clearThreadMcp(threadId).catch(() => undefined);
    mcpThreads.clear();
  });

  const allowed = (threadId: string) => {
    if (!reachable.has(threadId)) throw new Error("This chat was not created or opened by this plugin.");
  };

  const remember = (detail: AgentThreadDetail) => {
    reachable.add(detail.thread.id);
    for (const approval of detail.approvals) approvalThreads.set(approval.id, approval.threadId);
    for (const question of detail.questions) questionThreads.set(question.id, question.threadId);
    return detail;
  };

  return {
    providers: () => api.listProviders(),
    providerStatus: () => api.providerStatus(),
    startProvider: (providerInstanceId) => api.providerStart(providerInstanceId),
    models: (providerInstanceId) => api.models(providerInstanceId),
    project: async (path) => {
      const project = await api.addProject(path);
      return (await deps.ensureTrusted(project)) ? { ...project, trusted: true } : null;
    },
    projects: () => api.listProjects(),
    threads: (projectId) => api.listThreads(projectId),
    create: async (options) => {
      const thread = options.owned === false
        ? await api.createThread(options.projectId, options.providerInstanceId, options.model)
        : await api.createOwnedThread(options.projectId, options.providerInstanceId, pluginId, options.model, options.instructions);
      reachable.add(thread.id);
      if (options.permissionMode && options.permissionMode !== thread.permissionMode) {
        return api.setThreadPermissionMode(thread.id, options.permissionMode);
      }
      return thread;
    },
    open: async (threadId) => remember(await api.openThread(threadId)),
    detail: async (threadId) => {
      const detail = await api.openThread(threadId);
      if (!reachable.has(threadId) && detail.thread.owner !== pluginId) {
        throw new Error("This chat was not created or opened by this plugin.");
      }
      return remember(detail);
    },
    send: (threadId, text, model) => {
      allowed(threadId);
      return api.send(threadId, text, model);
    },
    interrupt: (threadId) => {
      allowed(threadId);
      return api.interrupt(threadId);
    },
    delete: async (threadId) => {
      allowed(threadId);
      mcpThreads.delete(threadId);
      reachable.delete(threadId);
      await api.deleteThread(threadId);
    },
    rename: async (threadId, title) => {
      allowed(threadId);
      return api.renameThread(threadId, title);
    },
    setPermissionMode: (threadId, mode) => {
      allowed(threadId);
      return api.setThreadPermissionMode(threadId, mode);
    },
    setInstructions: (threadId, instructions) => {
      allowed(threadId);
      return api.setThreadInstructions(threadId, instructions);
    },
    setMcpServers: async (threadId, servers) => {
      allowed(threadId);
      if (servers.length === 0) {
        mcpThreads.delete(threadId);
        await api.clearThreadMcp(threadId);
        return;
      }
      await api.setThreadMcp(threadId, servers);
      mcpThreads.add(threadId);
    },
    respondApproval: (approvalId, decision, feedback) => {
      const threadId = approvalThreads.get(approvalId);
      if (!threadId) throw new Error("This approval does not belong to this plugin's chats.");
      return api.respondApproval(approvalId, decision, feedback);
    },
    respondQuestion: (questionId, answers) => {
      if (!questionThreads.has(questionId)) throw new Error("This question does not belong to this plugin's chats.");
      return api.respondQuestion(questionId, answers);
    },
    rejectQuestion: (questionId) => {
      if (!questionThreads.has(questionId)) throw new Error("This question does not belong to this plugin's chats.");
      return api.rejectQuestion(questionId);
    },
    subscribe: (threadId, handlers) => {
      allowed(threadId);
      let stopped = false;
      let unsubscribe: (() => void) | null = null;
      const mine = (id: string | undefined) => !stopped && id === threadId;
      void deps.subscribe({
        onItem: (item) => { if (mine(item.threadId)) handlers.onItem?.(item); },
        onRun: (run) => { if (mine(run.threadId)) handlers.onRun?.(run); },
        onThread: (thread) => { if (mine(thread.id)) handlers.onThread?.(thread); },
        onThreadDeleted: (deleted) => {
          if (!mine(deleted.threadId)) return;
          reachable.delete(threadId);
          handlers.onDeleted?.();
        },
        onApprovalRequested: (approval) => {
          if (!mine(approval.threadId)) return;
          approvalThreads.set(approval.id, approval.threadId);
          handlers.onApproval?.(approval);
        },
        onApprovalResolved: (approval) => { if (mine(approval.threadId)) handlers.onApproval?.(approval); },
        onQuestionRequested: (question) => {
          if (!mine(question.threadId)) return;
          questionThreads.set(question.id, question.threadId);
          handlers.onQuestion?.(question);
        },
        onQuestionResolved: (question) => { if (mine(question.threadId)) handlers.onQuestion?.(question); },
      }).then((stop) => {
        if (stopped) stop();
        else unsubscribe = stop;
      });
      const stop = () => {
        stopped = true;
        unsubscribe?.();
        unsubscribe = null;
      };
      deps.track(stop);
      return stop;
    },
  };
}
