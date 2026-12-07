import { agentsApi, subscribeAgents } from "./api";
import { errorMessage } from "../errors";
import type {
  AgentApproval,
  AgentItem,
  AgentModel,
  AgentModelRef,
  AgentOption,
  AgentPermissionMode,
  AgentProject,
  AgentProviderInstance,
  AgentQuestion,
  AgentRun,
  AgentSubagent,
  AgentSubagentDetail,
  AgentSubagentSummary,
  AgentTerminalLaunch,
  AgentThread,
  ComposerSeed,
  AgentThreadDetail,
  AgentThreadSummary,
  IssueChatSeed,
  ProviderAvailability,
  ProviderCommand,
  ProviderSkill,
  ProviderStatus,
} from "./types";

export type AgentsState = {
  loaded: boolean;
  loading: boolean;
  error: string;
  projects: AgentProject[];
  providers: AgentProviderInstance[];
  threads: AgentThreadSummary[];
  activeProjectId: string | null;
  activeThreadId: string | null;
  activeSubagentId: string | null;
  detail: AgentThreadDetail | null;
  // Live details of chats shown in other split panes, keyed by thread id.
  paneDetails: Record<string, AgentThreadDetail>;
  subagentDetail: AgentSubagentDetail | null;
  status: ProviderStatus | null;
  models: AgentModel[];
  modelsByProvider: Record<string, AgentModel[]>;
  agentOptions: AgentOption[];
  commands: ProviderCommand[];
  skills: ProviderSkill[];
  availability: Record<string, ProviderAvailability>;
  installProviderId: string | null;
  chatSeed: IssueChatSeed | null;
  composerSeed: ComposerSeed | null;
};

const initialState: AgentsState = {
  loaded: false,
  loading: false,
  error: "",
  projects: [],
  providers: [],
  threads: [],
  activeProjectId: null,
  activeThreadId: null,
  activeSubagentId: null,
  detail: null,
  paneDetails: {},
  subagentDetail: null,
  status: null,
  models: [],
  modelsByProvider: {},
  agentOptions: [],
  commands: [],
  skills: [],
  availability: {},
  installProviderId: null,
  chatSeed: null,
  composerSeed: null,
};

let state: AgentsState = initialState;

function isTerminalProvider(providerId: string | undefined): boolean {
  return (
    state.providers.find((provider) => provider.id === providerId)?.kind ===
    "terminal"
  );
}

function threadHasMessages(providerId: string, items: AgentItem[]): boolean {
  return isTerminalProvider(providerId)
    ? items.length > 0
    : items.some((item) => item.kind === "user");
}

function terminalThreadIds(threadIds: string[]): string[] {
  return threadIds.filter((threadId) => {
    const thread = state.threads.find((entry) => entry.id === threadId);
    return !thread || isTerminalProvider(thread.providerInstanceId);
  });
}

async function closeTerminals(threadIds: string[]) {
  await Promise.all(
    terminalThreadIds(threadIds).map((threadId) =>
      agentsApi
        .terminalSession(threadId)
        .then((sessionId) => agentsApi.terminalClose(sessionId))
        .catch(() => undefined),
    ),
  );
}

async function advanceTerminals(threadIds: string[]) {
  await Promise.all(
    terminalThreadIds(threadIds).map((threadId) =>
      agentsApi.terminalSession(threadId, true).catch(() => ""),
    ),
  );
}

const liveModels = new Set<string>();
let composerSeedId = 0;

const subscribers = new Set<() => void>();
let listenersStarted: Promise<void> | null = null;

function setState(patch: Partial<AgentsState>) {
  state = { ...state, ...patch };
  for (const subscriber of subscribers) subscriber();
}

function upsertById<T extends { id: string }>(list: T[], value: T): T[] {
  return list.some((entry) => entry.id === value.id)
    ? list.map((entry) => (entry.id === value.id ? value : entry))
    : [...list, value];
}

// Applies a change to every loaded detail of one chat: the open chat and any
// split pane showing it.
function patchDetails(
  threadId: string,
  change: (detail: AgentThreadDetail) => AgentThreadDetail,
): Partial<AgentsState> {
  const patch: Partial<AgentsState> = {};
  if (state.detail?.thread.id === threadId) patch.detail = change(state.detail);
  const pane = state.paneDetails[threadId];
  if (pane) patch.paneDetails = { ...state.paneDetails, [threadId]: change(pane) };
  return patch;
}

function hasDetail(threadId: string): boolean {
  return state.detail?.thread.id === threadId || threadId in state.paneDetails;
}

function setIdle(threadId: string) {
  setState({
    threads: state.threads.map((thread) =>
      thread.id === threadId ? { ...thread, uiStatus: "idle" } : thread,
    ),
    ...patchDetails(threadId, (detail) => ({
      ...detail,
      thread: { ...detail.thread, uiStatus: "idle" },
    })),
  });
}

export function providerNeedsInstall(
  availability: ProviderAvailability | undefined,
): boolean {
  return (
    availability?.status === "missing" ||
    availability?.status === "missingDependency"
  );
}

function isMissingProviderError(error: unknown): boolean {
  const message = errorMessage(error);
  return /was not found/i.test(message);
}

function fail(error: unknown) {
  const message = errorMessage(error);
  if (/provider disconnected/i.test(message)) return;
  setState({ error: message });
}

function upsertThread(thread: AgentThread) {
  const existing = state.threads.find((entry) => entry.id === thread.id);
  const summary: AgentThreadSummary = {
    id: thread.id,
    projectId: thread.projectId,
    providerInstanceId: thread.providerInstanceId,
    title: thread.title,
    model: thread.model,
    uiStatus: thread.uiStatus,
    worktreePath: thread.worktreePath,
    updatedAt: thread.updatedAt,
    archivedAt: thread.archivedAt,
    lastVisitedAt: thread.lastVisitedAt,
    hasMessages:
      existing?.hasMessages ||
      (state.detail?.thread.id === thread.id &&
        threadHasMessages(thread.providerInstanceId, state.detail.items)) ||
      (thread.id in state.paneDetails &&
        threadHasMessages(thread.providerInstanceId, state.paneDetails[thread.id].items)),
    subagents: existing?.subagents ?? [],
  };
  const exists = state.threads.some((entry) => entry.id === thread.id);
  const threads = exists
    ? state.threads.map((entry) => (entry.id === thread.id ? summary : entry))
    : [summary, ...state.threads];
  setState({ threads, ...patchDetails(thread.id, (detail) => ({ ...detail, thread })) });
}

function upsertRun(run: AgentRun) {
  if (!hasDetail(run.threadId)) return;
  setState(patchDetails(run.threadId, (detail) => ({ ...detail, runs: upsertById(detail.runs, run) })));
}

function markHasMessages(threadId: string): AgentThreadSummary[] {
  return state.threads.some((thread) => thread.id === threadId && !thread.hasMessages)
    ? state.threads.map((thread) =>
        thread.id === threadId ? { ...thread, hasMessages: true } : thread,
      )
    : state.threads;
}

function upsertItem(item: AgentItem) {
  // Older hosts send items without a thread id; treat those as the open chat.
  const threadId = item.threadId ?? state.detail?.thread.id;
  if (!threadId) return;
  if (item.subagentId) {
    if (
      state.subagentDetail?.subagent.id !== item.subagentId
    ) {
      return;
    }
    setState({
      subagentDetail: {
        ...state.subagentDetail,
        items: upsertById(state.subagentDetail.items, item),
      },
    });
    return;
  }
  const providerId = state.threads.find((thread) => thread.id === threadId)
    ?.providerInstanceId;
  const threads =
    item.kind === "user" || isTerminalProvider(providerId)
      ? markHasMessages(threadId)
      : state.threads;
  if (!hasDetail(threadId)) {
    if (threads !== state.threads) setState({ threads });
    return;
  }
  setState({
    ...patchDetails(threadId, (detail) => ({ ...detail, items: upsertById(detail.items, item) })),
    threads,
  });
}

function upsertSubagent(subagent: AgentSubagent) {
  const summary: AgentSubagentSummary = {
    id: subagent.id,
    threadId: subagent.threadId,
    parentSubagentId: subagent.parentSubagentId,
    title: subagent.title,
    agent: subagent.agent,
    status: subagent.status,
    lastActivity: subagent.lastActivity,
    updatedAt: subagent.updatedAt,
  };
  const merge = (list: AgentSubagentSummary[]) => upsertById(list, summary);
  setState({
    threads: state.threads.map((thread) =>
      thread.id === subagent.threadId
        ? { ...thread, subagents: merge(thread.subagents) }
        : thread,
    ),
    ...patchDetails(subagent.threadId, (detail) => ({ ...detail, subagents: merge(detail.subagents) })),
    subagentDetail:
      state.subagentDetail?.subagent.id === subagent.id
        ? { ...state.subagentDetail, subagent }
        : state.subagentDetail,
  });
}

function upsertApproval(approval: AgentApproval) {
  if (!hasDetail(approval.threadId)) return;
  setState(patchDetails(approval.threadId, (detail) => ({
    ...detail,
    approvals: upsertById(detail.approvals, approval),
  })));
}

function upsertQuestion(question: AgentQuestion) {
  if (!hasDetail(question.threadId)) return;
  setState(patchDetails(question.threadId, (detail) => ({
    ...detail,
    questions: upsertById(detail.questions, question),
  })));
}

const DELETED_ELSEWHERE = "This chat was deleted on another device.";
const pendingDeletes = new Set<string>();

function latestThreadIn(
  threads: AgentThreadSummary[],
  projectId: string | null,
): AgentThreadSummary | undefined {
  return threads
    .filter((thread) => thread.projectId === projectId && !thread.archivedAt)
    .sort((a, b) =>
      (b.lastVisitedAt ?? b.updatedAt).localeCompare(a.lastVisitedAt ?? a.updatedAt),
    )[0];
}

// The open chat no longer exists. Clear it so the screen and activeThreadId
// agree, then open the project's latest chat.
function leaveMissingThread(threadId: string, next: string | null) {
  const notice = pendingDeletes.has(threadId) ? null : DELETED_ELSEWHERE;
  const patch: Partial<AgentsState> = {
    activeThreadId: next,
    activeSubagentId: null,
    detail: null,
    subagentDetail: null,
  };
  if (notice) patch.error = notice;
  setState(patch);
  if (!next) return;
  // openThread clears the error on success, so show the notice again after it.
  void store.openThread(next).then(() => {
    if (notice && state.activeThreadId === next && !state.error) {
      setState({ error: notice });
    }
  });
}

function removeThread({ threadId }: { threadId: string }) {
  const threads = state.threads.filter((thread) => thread.id !== threadId);
  const wasOpen =
    state.activeThreadId === threadId || state.detail?.thread.id === threadId;
  const { [threadId]: _removed, ...paneDetails } = state.paneDetails;
  setState({ threads, paneDetails });
  if (wasOpen) {
    leaveMissingThread(threadId, latestThreadIn(threads, state.activeProjectId)?.id ?? null);
  }
}

async function startListeners() {
  if (listenersStarted) return listenersStarted;
  listenersStarted = (async () => {
    const unsubscribe = await subscribeAgents({
      onThread: upsertThread,
      onThreadDeleted: removeThread,
      onRun: upsertRun,
      onItem: upsertItem,
      onApprovalRequested: upsertApproval,
      onApprovalResolved: upsertApproval,
      onQuestionRequested: upsertQuestion,
      onQuestionResolved: upsertQuestion,
      onSubagent: upsertSubagent,
      onProviderStatus: (status) => setState({ status }),
      onNotice: () => {
        void store.refreshProjects();
        void store.refreshThreads();
      },
      onModelsUpdated: ({ providerInstanceId, models }) => {
        const modelsByProvider = {
          ...state.modelsByProvider,
          [providerInstanceId]: models,
        };
        if (state.status?.instanceId === providerInstanceId) {
          setState({ modelsByProvider, models });
        } else {
          setState({ modelsByProvider });
        }
      },
    });
    // Intentionally keep the subscription for the lifetime of the module.
    void unsubscribe;
  })();
  return listenersStarted;
}

async function loadCatalog(providerId?: string) {
  const provider = providerId
    ? state.providers.find((entry) => entry.id === providerId)
    : (state.providers.find((entry) => entry.id === state.status?.instanceId) ??
      state.providers[0]);
  if (!provider || !state.status?.running) return;
  if (state.status.instanceId !== provider.id) return;
  const cached = state.modelsByProvider[provider.id];
  if (cached?.length) setState({ models: cached });
  const models = agentsApi.models(provider.id).then(
    (loaded) => {
      liveModels.add(provider.id);
      const keep = loaded.length === 0 && cached?.length ? cached : loaded;
      setState({
        models: keep,
        modelsByProvider: { ...state.modelsByProvider, [provider.id]: keep },
      });
    },
    (error: unknown) => {
      if (!cached?.length) {
        setState({
          models: [],
          modelsByProvider: { ...state.modelsByProvider, [provider.id]: [] },
        });
      }
      fail(error);
    },
  );
  const optional = <T,>(load: Promise<T[]>, key: "agentOptions" | "commands" | "skills") =>
    load.then(
      (value) => setState({ [key]: value }),
      () => setState({ [key]: [] }),
    );
  await Promise.all([
    models,
    optional(agentsApi.agents(provider.id), "agentOptions"),
    optional(agentsApi.commands(provider.id), "commands"),
    optional(agentsApi.skills(provider.id), "skills"),
  ]);
}

async function loadModelCache() {
  try {
    const cache = await agentsApi.modelCache();
    setState({ modelsByProvider: { ...cache, ...state.modelsByProvider } });
  } catch {
    // The cache is optional.
  }
}

async function loadProjectsAndProviders() {
  const [projects, providers] = await Promise.all([
    agentsApi.listProjects(),
    agentsApi.listProviders(),
  ]);
  setState({
    projects,
    providers,
    activeProjectId:
      state.activeProjectId && projects.some((p) => p.id === state.activeProjectId)
        ? state.activeProjectId
        : (projects[0]?.id ?? null),
  });
}

export const store = {
  subscribe(subscriber: () => void) {
    subscribers.add(subscriber);
    return () => subscribers.delete(subscriber);
  },
  getSnapshot() {
    return state;
  },
  async ensureLoaded() {
    if (state.loaded || state.loading) return;
    setState({ loading: true, error: "" });
    try {
      await startListeners();
      await Promise.all([
        loadProjectsAndProviders(),
        loadModelCache(),
        store.refreshStatus(),
      ]);
      void store.detectProviders();
      if (state.activeProjectId) {
        await store.refreshThreads();
        if (state.activeThreadId) await store.openThread(state.activeThreadId);
      }
      setState({ loaded: true, loading: false });
      if (state.status?.running) void loadCatalog(state.status.instanceId);
    } catch (error) {
      setState({ loading: false, loaded: true });
      fail(error);
    }
  },
  async refreshProjects() {
    try {
      await loadProjectsAndProviders();
      if (state.activeProjectId) await store.refreshThreads();
    } catch (error) {
      fail(error);
    }
  },
  async refreshThreads() {
    try {
      const threads = await agentsApi.listThreads();
      const activeThreadId = state.activeThreadId;
      const latest = latestThreadIn(threads, state.activeProjectId);
      const activeMissing =
        activeThreadId !== null &&
        !threads.some((thread) => thread.id === activeThreadId);
      setState({
        threads: threads.map((thread) => {
          const previous = state.threads.find((entry) => entry.id === thread.id);
          if (!previous) return thread;
          const merged = new Map(
            previous.subagents.map((subagent) => [subagent.id, subagent]),
          );
          for (const subagent of thread.subagents) {
            merged.set(subagent.id, subagent);
          }
          return { ...thread, subagents: [...merged.values()] };
        }),
        activeThreadId:
          activeThreadId && !activeMissing ? activeThreadId : (latest?.id ?? null),
      });
      if (activeMissing) leaveMissingThread(activeThreadId, latest?.id ?? null);
      const activeProject = state.projects.find(
        (project) => project.id === state.activeProjectId,
      );
      if (!state.activeThreadId && activeProject?.trusted) {
        await store.createThreadFor(activeProject.id);
      }
    } catch (error) {
      fail(error);
    }
  },
  async selectProject(projectId: string) {
    if (state.activeProjectId === projectId) return;
    setState({
      activeProjectId: projectId,
      activeThreadId: null,
      activeSubagentId: null,
      detail: null,
      subagentDetail: null,
    });
    await store.refreshThreads();
    if (state.activeThreadId) await store.openThread(state.activeThreadId);
  },
  async addProject(path?: string): Promise<AgentProject | null> {
    try {
      const selected = path ?? (await agentsApi.pickProject());
      if (!selected) return null;
      const project = await agentsApi.addProject(selected);
      await store.refreshProjects();
      await store.selectProject(project.id);
      setState({ error: "" });
      return project;
    } catch (error) {
      fail(error);
      return null;
    }
  },
  async removeProject(projectId: string) {
    try {
      const threadIds = state.threads
        .filter((thread) => thread.projectId === projectId)
        .map((thread) => thread.id);
      await closeTerminals(threadIds);
      try {
        await agentsApi.removeProject(projectId);
      } catch (error) {
        await advanceTerminals(threadIds);
        throw error;
      }
      await store.refreshProjects();
      if (state.activeProjectId === projectId) {
        setState({
          activeProjectId: null,
          activeThreadId: null,
          activeSubagentId: null,
          detail: null,
          subagentDetail: null,
        });
      }
      setState({ error: "" });
    } catch (error) {
      fail(error);
    }
  },
  async setTrust(projectId: string, trusted: boolean): Promise<boolean> {
    try {
      const project = await agentsApi.setProjectTrust(projectId, trusted);
      setState({
        projects: state.projects.map((entry) =>
          entry.id === project.id ? project : entry,
        ),
        error: "",
      });
      return true;
    } catch (error) {
      fail(error);
      return false;
    }
  },
  async createThreadFor(
    projectId: string,
    providerId?: string,
    model?: AgentModelRef,
  ): Promise<string | null> {
    const provider = providerId
      ? state.providers.find((entry) => entry.id === providerId)
      : (state.providers.find((entry) => entry.id === state.status?.instanceId) ??
        state.providers[0]);
    if (!projectId || !provider) return null;
    try {
      const thread = await agentsApi.createThread(projectId, provider.id, model);
      upsertThread(thread);
      setState({ activeProjectId: projectId, activeThreadId: thread.id });
      await store.openThread(thread.id);
      setState({ error: "" });
      return thread.id;
    } catch (error) {
      fail(error);
      return null;
    }
  },
  async createThread(providerId?: string, model?: AgentModelRef) {
    if (!state.activeProjectId) return;
    await store.createThreadFor(state.activeProjectId, providerId, model);
  },
  async openThreadForProject(projectId: string, threadId: string) {
    setState({
      activeProjectId: projectId,
      activeThreadId: threadId,
      activeSubagentId: null,
      detail: null,
      subagentDetail: null,
    });
    await store.openThread(threadId);
  },
  async openThread(threadId: string) {
    setState({
      activeThreadId: threadId,
      activeSubagentId: null,
      subagentDetail: null,
    });
    try {
      const detail = await agentsApi.openThread(threadId);
      // A newer open, delete, or switch won the race; drop this response.
      if (state.activeThreadId !== threadId) return;
      setState({
        activeProjectId: detail.thread.projectId,
        detail,
        error: "",
        threads: state.threads.map((thread) =>
          thread.id === threadId
            ? {
                ...thread,
                hasMessages: threadHasMessages(
                  detail.thread.providerInstanceId,
                  detail.items,
                ),
              }
            : thread,
        ),
      });
      void store.ensureModels(detail.thread.providerInstanceId);
    } catch (error) {
      if (state.activeThreadId === threadId) fail(error);
    }
  },
  async openSubagent(subagentId: string) {
    try {
      const subagentDetail = await agentsApi.openSubagent(subagentId);
      const threadId = subagentDetail.subagent.threadId;
      if (state.activeThreadId !== threadId) {
        const thread = state.threads.find((entry) => entry.id === threadId);
        if (thread) setState({ activeProjectId: thread.projectId });
        await store.openThread(threadId);
      }
      setState({ activeSubagentId: subagentId, subagentDetail, error: "" });
    } catch (error) {
      fail(error);
    }
  },
  closeSubagent() {
    setState({ activeSubagentId: null, subagentDetail: null });
  },
  // Keeps live details for the chats shown in split panes other than the
  // open chat. Loads missing ones and drops ones no longer shown.
  async syncPanes(threadIds: string[]) {
    const wanted = new Set(threadIds.filter((id) => id !== state.activeThreadId));
    const kept = Object.fromEntries(
      Object.entries(state.paneDetails).filter(([id]) => wanted.has(id)),
    );
    if (Object.keys(kept).length !== Object.keys(state.paneDetails).length) {
      setState({ paneDetails: kept });
    }
    const missing = [...wanted].filter((id) => !(id in state.paneDetails));
    await Promise.all(
      missing.map(async (id) => {
        if (state.detail?.thread.id === id) {
          setState({ paneDetails: { ...state.paneDetails, [id]: state.detail } });
          return;
        }
        try {
          const detail = await agentsApi.openThread(id);
          const stillWanted =
            state.activeThreadId !== id &&
            state.threads.some((thread) => thread.id === id);
          if (stillWanted) {
            setState({ paneDetails: { ...state.paneDetails, [id]: detail } });
          }
        } catch (error) {
          fail(error);
        }
      }),
    );
  },
  // Moves focus to another split pane. The pane's live detail becomes the open
  // chat right away; openThread then refreshes it.
  async focusPane(threadId: string) {
    if (state.activeThreadId === threadId) return;
    const paneDetails = { ...state.paneDetails };
    const next = paneDetails[threadId];
    delete paneDetails[threadId];
    if (state.detail) paneDetails[state.detail.thread.id] = state.detail;
    setState({
      paneDetails,
      activeThreadId: threadId,
      activeSubagentId: null,
      subagentDetail: null,
      detail: next ?? null,
    });
    await store.openThread(threadId);
  },
  async setThreadModel(threadId: string, model: AgentModelRef | null) {
    try {
      const thread = await agentsApi.setThreadModel(threadId, model);
      upsertThread(thread);
    } catch (error) {
      fail(error);
    }
  },
  async setThreadPermissionMode(threadId: string, mode: AgentPermissionMode) {
    try {
      const thread = await agentsApi.setThreadPermissionMode(threadId, mode);
      upsertThread(thread);
    } catch (error) {
      fail(error);
    }
  },
  async setThreadProvider(threadId: string, providerId: string) {
    try {
      const thread = await agentsApi.setThreadProvider(threadId, providerId);
      upsertThread(thread);
      setState({ models: state.modelsByProvider[providerId] ?? [] });
    } catch (error) {
      fail(error);
      throw error;
    }
  },
  async ensureModels(providerId: string) {
    if (!providerId || liveModels.has(providerId)) return;
    if (isTerminalProvider(providerId)) return;
    if (!state.status?.running || state.status.instanceId !== providerId) {
      await store.startProvider(providerId, false);
      return;
    }
    await loadCatalog(providerId);
  },
  async detectProviders(refresh = false): Promise<ProviderAvailability[]> {
    try {
      const list = await agentsApi.detectProviders(refresh);
      setState({
        availability: Object.fromEntries(
          list.map((entry) => [entry.providerId, entry]),
        ),
      });
      return list;
    } catch {
      return [];
    }
  },
  requestInstall(providerId: string) {
    setState({ installProviderId: providerId });
  },
  closeInstall() {
    setState({ installProviderId: null });
  },
  async loadProviderModels(providerId: string) {
    if (!providerId || state.modelsByProvider[providerId]) return;
    if (isTerminalProvider(providerId)) return;
    try {
      const models = await agentsApi.models(providerId);
      liveModels.add(providerId);
      setState({
        modelsByProvider: { ...state.modelsByProvider, [providerId]: models },
      });
    } catch (error) {
      fail(error);
    }
  },
  async renameThread(threadId: string, title: string) {
    try {
      await agentsApi.renameThread(threadId, title);
      await store.refreshThreads();
    } catch (error) {
      fail(error);
    }
  },
  async archiveThread(threadId: string, archived: boolean) {
    try {
      await agentsApi.archiveThread(threadId, archived);
      if (archived) {
        await closeTerminals([threadId]);
        await advanceTerminals([threadId]);
      }
      await store.refreshThreads();
      if (archived && state.activeThreadId === threadId) {
        setState({
          activeThreadId: null,
          activeSubagentId: null,
          detail: null,
          subagentDetail: null,
        });
      }
    } catch (error) {
      fail(error);
    }
  },
  async deleteThread(threadId: string) {
    pendingDeletes.add(threadId);
    try {
      await closeTerminals([threadId]);
      try {
        await agentsApi.deleteThread(threadId);
      } catch (error) {
        await advanceTerminals([threadId]);
        throw error;
      }
      removeThread({ threadId });
      await store.refreshThreads();
    } catch (error) {
      fail(error);
    } finally {
      pendingDeletes.delete(threadId);
    }
  },
  async startProvider(providerId?: string, promptInstall = true): Promise<boolean> {
    try {
      const status = await agentsApi.providerStart(providerId);
      setState({ status, error: "" });
      await loadCatalog(status.instanceId);
      return true;
    } catch (error) {
      const target = providerId ?? state.status?.instanceId;
      if (target && isMissingProviderError(error)) {
        void store.detectProviders();
        if (promptInstall) setState({ installProviderId: target });
      } else {
        fail(error);
      }
      try {
        setState({ status: await agentsApi.providerStatus() });
      } catch {
        // Keep the previous status.
      }
      return false;
    }
  },
  async stopProvider() {
    try {
      setState({ status: await agentsApi.providerStop(), error: "" });
    } catch (error) {
      fail(error);
    }
  },
  async resync() {
    void store.detectProviders();
    try {
      await agentsApi.reconcile();
    } catch (error) {
      fail(error);
      return;
    }
    await store.refreshStatus();
    await store.refreshThreads();
    if (state.activeThreadId) await store.openThread(state.activeThreadId);
  },
  async refreshStatus() {
    try {
      setState({ status: await agentsApi.providerStatus() });
    } catch {
      // Keep the previous status.
    }
  },
  async restartProvider(providerId?: string) {
    try {
      const status = await agentsApi.providerRestart(providerId);
      setState({ status, error: "" });
      await loadCatalog(status.instanceId);
    } catch (error) {
      fail(error);
    }
  },
  async launchTerminal(
    threadId: string,
    fresh = false,
  ): Promise<AgentTerminalLaunch> {
    const launch = await agentsApi.terminalLaunch(threadId, fresh);
    setState({
      error: "",
      threads: state.threads.map((thread) =>
        thread.id === threadId && !thread.hasMessages
          ? { ...thread, hasMessages: true }
          : thread,
      ),
    });
    return launch;
  },
  async restartTerminal(
    threadId: string,
    sessionId: string,
  ): Promise<AgentTerminalLaunch> {
    await agentsApi.terminalClose(sessionId).catch(() => undefined);
    await agentsApi.terminalSession(threadId, true);
    return store.launchTerminal(threadId, true);
  },
  async send(threadId: string, text: string, model?: AgentModelRef) {
    if (isTerminalProvider(
      state.threads.find((thread) => thread.id === threadId)?.providerInstanceId,
    )) {
      return;
    }
    setState({
      threads: state.threads.map((thread) =>
        thread.id === threadId ? { ...thread, uiStatus: "working" } : thread,
      ),
      ...patchDetails(threadId, (detail) => ({
        ...detail,
        thread: { ...detail.thread, uiStatus: "working" },
      })),
    });
    const providerId = state.threads.find((thread) => thread.id === threadId)
      ?.providerInstanceId;
    if (!state.status?.running || state.status.instanceId !== providerId) {
      const started = await store.startProvider(providerId);
      if (!started && providerId && state.installProviderId === providerId) {
        setIdle(threadId);
        return;
      }
    }
    try {
      await agentsApi.send(threadId, text, model);
      setState({ error: "" });
    } catch (error) {
      const message = errorMessage(error);
      const providerFailure =
        /not running|unavailable|connection refused|health check|disconnected/i.test(
          message,
        );
      if (!providerFailure) {
        setIdle(threadId);
        fail(error);
        throw error;
      }
      try {
        const status = await agentsApi.providerRestart(providerId);
        setState({ status });
        await loadCatalog(status.instanceId);
        await agentsApi.send(threadId, text, model);
        setState({ error: "" });
      } catch (retryError) {
        setIdle(threadId);
        fail(retryError);
        throw retryError;
      }
    }
  },
  async interrupt(threadId: string) {
    try {
      await agentsApi.interrupt(threadId);
    } catch (error) {
      fail(error);
    }
  },
  async respondApproval(
    approvalId: string,
    decision: "once" | "always" | "reject",
  ) {
    try {
      await agentsApi.respondApproval(approvalId, decision);
    } catch (error) {
      fail(error);
    }
  },
  async respondQuestion(questionId: string, answers: unknown) {
    try {
      await agentsApi.respondQuestion(questionId, answers);
    } catch (error) {
      fail(error);
    }
  },
  async rejectQuestion(questionId: string) {
    try {
      await agentsApi.rejectQuestion(questionId);
    } catch (error) {
      fail(error);
    }
  },
  setError(error: string) {
    setState({ error });
  },
  // Queues a chat request from outside Agents (the Issues panel). The workspace
  // takes it once, creates the chat, then hands the text to that thread's
  // conversation through composerSeed.
  queueChatSeed(seed: IssueChatSeed) {
    setState({ chatSeed: seed });
  },
  takeChatSeed(): IssueChatSeed | null {
    const seed = state.chatSeed;
    if (seed) setState({ chatSeed: null });
    return seed;
  },
  setComposerSeed(seed: Omit<ComposerSeed, "id">) {
    composerSeedId += 1;
    setState({ composerSeed: { ...seed, id: composerSeedId } });
  },
  takeComposerSeed(threadId: string): ComposerSeed | null {
    const seed = state.composerSeed;
    if (seed?.threadId !== threadId) return null;
    setState({ composerSeed: null });
    return seed;
  },
  clearError() {
    setState({ error: "" });
  },
};
