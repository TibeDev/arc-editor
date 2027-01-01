import { agentsApi, subscribeAgents } from "./api";
import {
  advanceThreadTerminals,
  clearLiveModels,
  closeThreadTerminals,
  hasLiveModel,
  markLiveModel,
} from "./actions";
import { errorMessage } from "../errors";
import { lastFolderFor } from "./folders";
import {
  lastActiveThreadId,
  lastModelPreference,
  lastPermissionMode,
  rememberActiveThreadId,
  rememberModelPreference,
  rememberPermissionMode,
} from "./preferences";
import type {
  AgentApproval,
  AgentAttachment,
  AgentComputer,
  AgentContextAttachment,
  AgentUsageEvent,
  AgentUsageRecord,
  AgentUsageSummary,
  AgentFolder,
  AgentItem,
  AgentModel,
  AgentModelRef,
  AgentOption,
  AgentPermissionMode,
  AgentProject,
  AgentProviderInstance,
  AgentQuestion,
  AgentRun,
  AgentSidebarEntry,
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

export type AgentCatalog = {
  agentOptions: AgentOption[];
  commands: ProviderCommand[];
  skills: ProviderSkill[];
};

export type AgentsState = {
  loaded: boolean;
  loading: boolean;
  error: string;
  computers: AgentComputer[];
  projects: AgentProject[];
  folders: AgentFolder[];
  providers: AgentProviderInstance[];
  threads: AgentThreadSummary[];
  activeProjectId: string | null;
  activeThreadId: string | null;
  activeSubagentId: string | null;
  detail: AgentThreadDetail | null;
  paneDetails: Record<string, AgentThreadDetail>;
  subagentDetail: AgentSubagentDetail | null;
  status: ProviderStatus | null;
  statusBySource: Record<string, ProviderStatus | null>;
  models: AgentModel[];
  modelsByProvider: Record<string, AgentModel[]>;
  agentOptions: AgentOption[];
  commands: ProviderCommand[];
  skills: ProviderSkill[];
  catalogs: Record<string, AgentCatalog>;
  availability: Record<string, ProviderAvailability>;
  installProviderId: string | null;
  chatSeed: IssueChatSeed | null;
  composerSeed: ComposerSeed | null;
};

const initialState: AgentsState = {
  loaded: false,
  loading: false,
  error: "",
  computers: [],
  projects: [],
  folders: [],
  providers: [],
  threads: [],
  activeProjectId: null,
  activeThreadId: null,
  activeSubagentId: null,
  detail: null,
  paneDetails: {},
  subagentDetail: null,
  status: null,
  statusBySource: {},
  models: [],
  modelsByProvider: {},
  agentOptions: [],
  commands: [],
  skills: [],
  catalogs: {},
  availability: {},
  installProviderId: null,
  chatSeed: null,
  composerSeed: null,
};

let state: AgentsState = initialState;

export function sourceOfId(id?: string | null): string | undefined {
  if (!id?.startsWith("peer:")) return undefined;
  const rest = id.slice("peer:".length);
  const split = rest.indexOf(":");
  return split > 0 ? rest.slice(0, split) : undefined;
}

function localComputerId(): string | undefined {
  return state.computers.find((computer) => computer.local)?.id;
}

function isLocalSource(source?: string): boolean {
  if (!source) return true;
  return source === localComputerId();
}

function projectSource(projectId?: string | null): string | undefined {
  if (!projectId) return undefined;
  const project = state.projects.find((entry) => entry.id === projectId);
  return project?.sourceId ?? sourceOfId(projectId) ?? sourceOfId(project?.id);
}

function threadSource(thread?: Pick<AgentThread, "id" | "projectId" | "sourceId"> | null): string | undefined {
  if (!thread) return undefined;
  return thread.sourceId ?? sourceOfId(thread.id) ?? sourceOfId(thread.projectId);
}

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

let composerSeedId = 0;

const subscribers = new Set<() => void>();
let listenersStarted: Promise<void> | null = null;
let listenerCleanup: (() => void) | null = null;
let ensureLoadedRequest: Promise<void> | null = null;
let refreshThreadsRequest: Promise<void> | null = null;
let refreshProjectsRequest: Promise<void> | null = null;
let detectProvidersRequest: Promise<ProviderAvailability[]> | null = null;
const threadOpenRequests = new Map<string, Promise<AgentThreadDetail>>();
const catalogRequests = new Map<string, Promise<void>>();

let restoringThreadId: string | null = null;
let refreshOpenedThreadId: string | null = null;

function setState(patch: Partial<AgentsState>) {
  const previousThreadId = state.activeThreadId;
  state = { ...state, ...patch };
  if (state.activeThreadId !== previousThreadId) {
    rememberActiveThreadId(state.activeThreadId);
  }
  for (const subscriber of subscribers) subscriber();
}

function sameModelRef(
  left: AgentModelRef | null | undefined,
  right: AgentModelRef | null | undefined,
): boolean {
  if (!left || !right) return left === right;
  return (
    left.providerID === right.providerID &&
    left.modelID === right.modelID &&
    (left.variant ?? "") === (right.variant ?? "")
  );
}

function upsertById<T extends { id: string }>(list: T[], value: T): T[] {
  return list.some((entry) => entry.id === value.id)
    ? list.map((entry) => (entry.id === value.id ? value : entry))
    : [...list, value];
}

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
  const sourceId = thread.sourceId ?? sourceOfId(thread.id) ?? sourceOfId(thread.projectId);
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
    closedAt: thread.closedAt,
    lastVisitedAt: thread.lastVisitedAt,
    folderId: thread.folderId,
    sortOrder: thread.sortOrder,
    sourceId,
    hasMessages:
      existing?.hasMessages ||
      (state.detail?.thread.id === thread.id &&
        threadHasMessages(thread.providerInstanceId, state.detail.items)) ||
      (thread.id in state.paneDetails &&
        threadHasMessages(thread.providerInstanceId, state.paneDetails[thread.id].items)),
    subagents: existing?.subagents ?? [],
    pendingApprovals: existing?.pendingApprovals ?? [],
    pendingQuestions: existing?.pendingQuestions ?? [],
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
  const threadId = item.threadId ?? state.detail?.thread.id;
  if (!threadId) return;
  if (item.subagentId) {
    if (state.subagentDetail?.subagent.id !== item.subagentId) {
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
    sourceId: subagent.sourceId ?? sourceOfId(subagent.id),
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
  const threads = state.threads.map((thread) =>
    thread.id === approval.threadId
      ? {
          ...thread,
          pendingApprovals: approval.decision
            ? thread.pendingApprovals.filter((entry) => entry.id !== approval.id)
            : upsertById(thread.pendingApprovals, approval),
        }
      : thread,
  );
  setState({
    threads,
    ...patchDetails(approval.threadId, (detail) => ({
      ...detail,
      approvals: upsertById(detail.approvals, approval),
    })),
  });
}

function upsertQuestion(question: AgentQuestion) {
  const threads = state.threads.map((thread) =>
    thread.id === question.threadId
      ? {
          ...thread,
          pendingQuestions:
            question.status === "pending"
              ? upsertById(thread.pendingQuestions, question)
              : thread.pendingQuestions.filter((entry) => entry.id !== question.id),
        }
      : thread,
  );
  setState({
    threads,
    ...patchDetails(question.threadId, (detail) => ({
      ...detail,
      questions: upsertById(detail.questions, question),
    })),
  });
}

const DELETED_ELSEWHERE = "This chat was deleted on another device.";
const pendingDeletes = new Set<string>();

function latestThreadIn(
  threads: AgentThreadSummary[],
  projectId: string | null,
): AgentThreadSummary | undefined {
  return threads
    .filter(
      (thread) =>
        thread.projectId === projectId && !thread.archivedAt && !thread.closedAt,
    )
    .sort((a, b) =>
      (b.lastVisitedAt ?? b.updatedAt).localeCompare(a.lastVisitedAt ?? a.updatedAt),
    )[0];
}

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

function mergeProviders(
  current: AgentProviderInstance[],
  incoming: AgentProviderInstance[],
  source?: string,
): AgentProviderInstance[] {
  const stamped = incoming.map((provider) => ({
    ...provider,
    sourceId: provider.sourceId ?? source ?? sourceOfId(provider.id),
  }));
  if (!source) {
    const incomingIds = new Set(stamped.map((provider) => provider.id));
    return [...current.filter((provider) => !incomingIds.has(provider.id)), ...stamped];
  }
  const prefix = `peer:${source}:`;
  const remaining = current.filter(
    (provider) => provider.sourceId !== source && !provider.id.startsWith(prefix),
  );
  return [...remaining, ...stamped];
}

function providersForSource(source?: string): AgentProviderInstance[] {
  if (isLocalSource(source)) {
    return state.providers.filter((provider) => !provider.sourceId && !sourceOfId(provider.id));
  }
  return state.providers.filter(
    (provider) =>
      provider.sourceId === source ||
      sourceOfId(provider.id) === source ||
      provider.id.startsWith(`peer:${source}:`),
  );
}

function statusForSource(source?: string): ProviderStatus | null {
  if (isLocalSource(source)) {
    const localId = localComputerId();
    return (localId ? state.statusBySource[localId] : null) ?? state.status;
  }
  return source ? (state.statusBySource[source] ?? null) : null;
}

function removeSourceData(source: string) {
  const prefix = `peer:${source}:`;
  const belongs = (entry: { sourceId?: string; id: string }) =>
    entry.sourceId === source || entry.id.startsWith(prefix);
  const projects = state.projects.filter((project) => !belongs(project));
  const removedProjectIds = new Set(
    state.projects.filter(belongs).map((project) => project.id),
  );
  const threads = state.threads.filter((thread) => {
    if (thread.sourceId === source || thread.id.startsWith(prefix)) return false;
    return !removedProjectIds.has(thread.projectId);
  });
  const removedThreadIds = new Set(
    state.threads
      .filter(
        (thread) =>
          thread.sourceId === source ||
          thread.id.startsWith(prefix) ||
          removedProjectIds.has(thread.projectId),
      )
      .map((thread) => thread.id),
  );
  const paneDetails = Object.fromEntries(
    Object.entries(state.paneDetails).filter(([id]) => !removedThreadIds.has(id)),
  );
  const providers = state.providers.filter(
    (provider) => provider.sourceId !== source && !provider.id.startsWith(prefix),
  );
  const folders = state.folders.filter((folder) => !belongs(folder));
  const modelsByProvider = Object.fromEntries(
    Object.entries(state.modelsByProvider).filter(([id]) => !id.startsWith(prefix)),
  );
  const catalogs = Object.fromEntries(
    Object.entries(state.catalogs).filter(([id]) => !id.startsWith(prefix)),
  );
  const availability = Object.fromEntries(
    Object.entries(state.availability).filter(([id]) => !id.startsWith(prefix)),
  );
  const statusBySource = { ...state.statusBySource };
  delete statusBySource[source];
  const activeProjectGone = state.activeProjectId ? removedProjectIds.has(state.activeProjectId) : false;
  const activeThreadGone = state.activeThreadId ? removedThreadIds.has(state.activeThreadId) : false;
  const detailGone = state.detail ? removedThreadIds.has(state.detail.thread.id) : false;
  let activeProjectId = activeProjectGone ? null : state.activeProjectId;
  if (!activeProjectId) {
    activeProjectId =
      projects.find((project) => project.sourceId === undefined && !sourceOfId(project.id))?.id ??
      projects[0]?.id ??
      null;
  }
  let activeThreadId = activeThreadGone || activeProjectGone ? null : state.activeThreadId;
  if (!activeThreadId) {
    activeThreadId = latestThreadIn(threads, activeProjectId)?.id ?? null;
  }
  const activeDetail = detailGone || activeThreadGone ? null : state.detail;
  const subagentDetail =
    state.subagentDetail &&
    (removedThreadIds.has(state.subagentDetail.subagent.threadId) ||
      state.subagentDetail.subagent.id.startsWith(prefix))
      ? null
      : state.subagentDetail;
  const activeSubagentId =
    state.activeSubagentId && subagentDetail === null ? null : state.activeSubagentId;
  setState({
    projects,
    threads,
    folders,
    paneDetails,
    providers,
    modelsByProvider,
    catalogs,
    availability,
    statusBySource,
    activeProjectId,
    activeThreadId,
    activeSubagentId,
    detail: activeDetail,
    subagentDetail,
  });
  if ((activeThreadGone || activeProjectGone || detailGone) && activeThreadId) {
    void store.openThread(activeThreadId);
  }
}

async function loadCatalog(providerId?: string, requestedSource?: string) {
  const provider = providerId
    ? state.providers.find((entry) => entry.id === providerId)
    : providersForSource(requestedSource).find(
        (entry) => entry.id === statusForSource(requestedSource)?.instanceId,
      ) ?? providersForSource(requestedSource)[0];
  if (!provider) return;
  const source = requestedSource ?? provider.sourceId ?? sourceOfId(provider.id);
  const status = statusForSource(source);
  if (!status?.running || status.instanceId !== provider.id) return;
  const key = `${provider.id}\u0000${source ?? ""}`;
  const pending = catalogRequests.get(key);
  if (pending) return pending;
  const request = (async () => {
    const modelsCall = source && !isLocalSource(source)
      ? agentsApi.models(provider.id, source)
      : agentsApi.models(provider.id);
  const cached = state.modelsByProvider[provider.id];
  if (cached?.length) {
    if (isLocalSource(source)) setState({ models: cached });
  }
  const models = modelsCall.then(
    (loaded) => {
      markLiveModel(provider.id);
      const keep = loaded.length === 0 && cached?.length ? cached : loaded;
      if (isLocalSource(source)) {
        setState({
          models: keep,
          modelsByProvider: { ...state.modelsByProvider, [provider.id]: keep },
        });
      } else {
        setState({
          modelsByProvider: { ...state.modelsByProvider, [provider.id]: keep },
        });
      }
    },
    (error: unknown) => {
      if (!cached?.length) {
        if (isLocalSource(source)) {
          setState({
            models: [],
            modelsByProvider: { ...state.modelsByProvider, [provider.id]: [] },
          });
        } else {
          setState({
            modelsByProvider: { ...state.modelsByProvider, [provider.id]: [] },
          });
        }
      }
      fail(error);
    },
  );
  const catalog: AgentCatalog = state.catalogs[provider.id] ?? {
    agentOptions: [],
    commands: [],
    skills: [],
  };
  const optional = <K extends keyof AgentCatalog>(
    load: Promise<AgentCatalog[K]>,
    key: K,
  ) =>
    load.then(
      (value) => {
        catalog[key] = value;
        const patch: Partial<AgentsState> = {
          catalogs: { ...state.catalogs, [provider.id]: { ...catalog } },
        };
        if (isLocalSource(source)) Object.assign(patch, { [key]: value });
        setState(patch);
      },
      () => {
        catalog[key] = [] as AgentCatalog[K];
        const patch: Partial<AgentsState> = {
          catalogs: { ...state.catalogs, [provider.id]: { ...catalog } },
        };
        if (isLocalSource(source)) Object.assign(patch, { [key]: [] });
        setState(patch);
      },
    );
  const peerSource = source && !isLocalSource(source) ? source : undefined;
  await Promise.all([
    models,
    optional(
      peerSource ? agentsApi.agents(provider.id, peerSource) : agentsApi.agents(provider.id),
      "agentOptions",
    ),
    optional(
      peerSource ? agentsApi.commands(provider.id, peerSource) : agentsApi.commands(provider.id),
      "commands",
    ),
    optional(
      peerSource ? agentsApi.skills(provider.id, peerSource) : agentsApi.skills(provider.id),
      "skills",
    ),
  ]);
  })();
  catalogRequests.set(key, request);
  try {
    await request;
  } finally {
    catalogRequests.delete(key);
  }
}

async function loadModelCache() {
  try {
    const cache = await agentsApi.modelCache();
    setState({ modelsByProvider: { ...cache, ...state.modelsByProvider } });
  } catch {
    // The cache is optional.
  }
}

async function loadSourceProviders(source: string) {
  if (isLocalSource(source)) return;
  try {
    const [providers, status, cache] = await Promise.all([
      agentsApi.listProviders(source),
      agentsApi.providerStatus(source).catch(() => null),
      agentsApi.modelCache(source).catch(() => ({})),
    ]);
    setState({
      providers: mergeProviders(state.providers, providers, source),
      statusBySource: !isLocalSource(source)
        ? { ...state.statusBySource, [source]: status }
        : state.statusBySource,
      modelsByProvider: { ...cache, ...state.modelsByProvider },
    });
  } catch {
    // A peer source can disappear while its catalog is loading.
  }
}

async function loadProjectsAndProviders() {
  const computersCall =
    typeof agentsApi.computers === "function"
      ? agentsApi.computers().catch(() => [] as AgentComputer[])
      : Promise.resolve([] as AgentComputer[]);
  const [projects, localProviders, computers] = await Promise.all([
    agentsApi.listProjects(),
    agentsApi.listProviders(),
    computersCall,
  ]);
  let providers = mergeProviders([], localProviders);
  let modelsByProvider = state.modelsByProvider;
  const statusBySource = { ...state.statusBySource };
  await Promise.all(
    computers
      .filter((computer) => !computer.local)
      .map(async (computer) => {
        try {
          const [peerProviders, peerStatus, cache] = await Promise.all([
            agentsApi.listProviders(computer.id),
            agentsApi.providerStatus(computer.id).catch(() => null),
            agentsApi.modelCache(computer.id).catch(() => ({})),
          ]);
          providers = mergeProviders(providers, peerProviders, computer.id);
          statusBySource[computer.id] = peerStatus;
          modelsByProvider = { ...cache, ...modelsByProvider };
        } catch {
          // Ignore a source that went offline during load.
        }
      }),
  );
  setState({
    computers,
    projects,
    providers,
    statusBySource,
    modelsByProvider,
    activeProjectId:
      state.activeProjectId && projects.some((p) => p.id === state.activeProjectId)
        ? state.activeProjectId
        : (projects[0]?.id ?? null),
  });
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
      onProviderStatus: (status) => {
        const source = status.sourceId ?? sourceOfId(status.instanceId);
        if (source && !isLocalSource(source)) {
          setState({ statusBySource: { ...state.statusBySource, [source]: status } });
        } else {
          const localId = localComputerId();
          setState({
            status,
            statusBySource: localId
              ? { ...state.statusBySource, [localId]: status }
              : state.statusBySource,
          });
        }
      },
      onNotice: () => {
        void store.refreshProjects();
        void store.refreshThreads();
      },
      onModelsUpdated: ({ providerInstanceId, models }) => {
        const modelsByProvider = {
          ...state.modelsByProvider,
          [providerInstanceId]: models,
        };
        const source = sourceOfId(providerInstanceId);
        if (!source || isLocalSource(source)) {
          if (state.status?.instanceId === providerInstanceId) {
            setState({ modelsByProvider, models });
          } else {
            setState({ modelsByProvider });
          }
        } else {
          setState({ modelsByProvider });
        }
      },
      onComputers: (update) => {
        if (update.computers) {
          void applyComputers(update.computers);
        } else {
          void store.refreshComputers();
        }
      },
      onSidebarChanged: ({ projectId }) => {
        void store.refreshThreads();
        void store.refreshFolders(projectId);
      },
      onUsage: (update: {
        threadId: string;
        usage: AgentUsageRecord[];
        usageEvents: AgentUsageEvent[];
        usageSummary: AgentUsageSummary;
      }) => {
        const patch = patchDetails(update.threadId, (detail) => ({
          ...detail,
          usage: update.usage,
          usageEvents: update.usageEvents,
          usageSummary: update.usageSummary,
        }));
        if (Object.keys(patch).length) setState(patch);
      },
    });
    listenerCleanup = unsubscribe;
  })();
  return listenersStarted;
}

async function applyComputers(next: AgentComputer[]) {
  const previousPeerIds = state.computers
    .filter((computer) => !computer.local)
    .map((computer) => computer.id);
  const nextIds = new Set(next.map((computer) => computer.id));
  const previousIds = new Set(state.computers.map((computer) => computer.id));
  for (const removed of previousPeerIds.filter((id) => !nextIds.has(id))) {
    removeSourceData(removed);
  }
  setState({ computers: next });
  const added = next.filter(
    (computer) => !computer.local && !previousIds.has(computer.id),
  );
  for (const computer of added) {
    await loadSourceProviders(computer.id);
  }
  try {
    const [projects, threads] = await Promise.all([
      agentsApi.listProjects(),
      agentsApi.listThreads(),
    ]);
    setState({ projects, threads });
    await store.refreshFolders();
  } catch (error) {
    fail(error);
  }
}

export const store = {
  subscribe(subscriber: () => void) {
    subscribers.add(subscriber);
    return () => subscribers.delete(subscriber);
  },
  getSnapshot() {
    return state;
  },
  reset() {
    listenerCleanup?.();
    listenerCleanup = null;
    listenersStarted = null;
    ensureLoadedRequest = null;
    refreshThreadsRequest = null;
    refreshProjectsRequest = null;
    detectProvidersRequest = null;
    threadOpenRequests.clear();
    catalogRequests.clear();
    clearLiveModels();
    pendingDeletes.clear();
    restoringThreadId = null;
    refreshOpenedThreadId = null;
    state = initialState;
    for (const subscriber of subscribers) subscriber();
  },
  async refreshComputers() {
    if (typeof agentsApi.computers !== "function") return;
    try {
      const computers = await agentsApi.computers();
      await applyComputers(computers);
    } catch (error) {
      fail(error);
    }
  },
  async loadSourceProviders(source: string) {
    await loadSourceProviders(source);
  },
  ensureLoaded() {
    if (state.loaded) return Promise.resolve();
    if (ensureLoadedRequest) return ensureLoadedRequest;
    ensureLoadedRequest = (async () => {
      const rememberedThread = lastActiveThreadId();
      if (rememberedThread && !state.activeThreadId) {
        restoringThreadId = rememberedThread;
        setState({ activeThreadId: rememberedThread });
      }
      setState({ loading: true, error: "" });
      try {
        await startListeners();
        await Promise.all([
          loadProjectsAndProviders(),
          loadModelCache(),
          store.refreshStatus(),
        ]);
        await store.refreshFolders();
        void store.detectProviders();
        if (state.activeProjectId) {
          await store.refreshThreads();
          if (
            state.activeThreadId &&
            state.activeThreadId !== refreshOpenedThreadId
          ) {
            await store.openThread(state.activeThreadId);
          }
        }
        setState({ loaded: true, loading: false });
        restoringThreadId = null;
        const local = statusForSource(undefined);
        if (local?.running) void loadCatalog(local.instanceId);
      } catch (error) {
        setState({ loading: false, loaded: true });
        fail(error);
      } finally {
        ensureLoadedRequest = null;
      }
    })();
    return ensureLoadedRequest;
  },
  refreshProjects() {
    if (refreshProjectsRequest) return refreshProjectsRequest;
    refreshProjectsRequest = (async () => {
      try {
        await loadProjectsAndProviders();
        if (state.activeProjectId) await store.refreshThreads();
      } catch (error) {
        fail(error);
      } finally {
        refreshProjectsRequest = null;
      }
    })();
    return refreshProjectsRequest;
  },
  refreshThreads() {
    if (refreshThreadsRequest) return refreshThreadsRequest;
    refreshThreadsRequest = (async () => {
      try {
        const threads = await agentsApi.listThreads();
      const activeThreadId = state.activeThreadId;
      const restoring = restoringThreadId;
      restoringThreadId = null;
      refreshOpenedThreadId = null;
      const latest = latestThreadIn(threads, state.activeProjectId);
      const restoredMissing =
        restoring !== null && !threads.some((thread) => thread.id === restoring);
      const activeMissing =
        activeThreadId !== null &&
        !threads.some((thread) => thread.id === activeThreadId);
      const mergedThreads = threads.map((thread) => {
        const previous = state.threads.find((entry) => entry.id === thread.id);
        if (!previous) return thread;
        const merged = new Map(
          previous.subagents.map((subagent) => [subagent.id, subagent]),
        );
        for (const subagent of thread.subagents) {
          merged.set(subagent.id, subagent);
        }
        return { ...thread, subagents: [...merged.values()] };
      });
      if (restoredMissing) {
        setState({
          threads: mergedThreads,
          activeThreadId: null,
          activeSubagentId: null,
          detail: null,
          subagentDetail: null,
          error: "",
        });
        const activeProject = state.projects.find(
          (project) => project.id === state.activeProjectId,
        );
        if (
          activeProject &&
          isLocalSource(projectSource(activeProject.id)) &&
          activeProject.trusted
        ) {
          const draft = latestThreadIn(
            mergedThreads.filter((thread) => !thread.hasMessages),
            activeProject.id,
          );
          if (draft) {
            await store.openThread(draft.id);
            refreshOpenedThreadId = draft.id;
          } else {
            refreshOpenedThreadId = await store.createThreadFor(activeProject.id);
          }
        }
        return;
      }
      setState({
        threads: mergedThreads,
        activeThreadId:
          activeThreadId && !activeMissing ? activeThreadId : (latest?.id ?? null),
      });
      if (activeMissing) leaveMissingThread(activeThreadId, latest?.id ?? null);
      const activeProject = state.projects.find(
        (project) => project.id === state.activeProjectId,
      );
      if (!state.activeThreadId && activeProject && isLocalSource(projectSource(activeProject.id)) && activeProject.trusted) {
        refreshOpenedThreadId = await store.createThreadFor(activeProject.id);
      }
      } catch (error) {
        fail(error);
      } finally {
        refreshThreadsRequest = null;
      }
    })();
    return refreshThreadsRequest;
  },
  async refreshFolders(projectId?: string) {
    const projectIds = projectId
      ? [projectId]
      : state.projects.map((project) => project.id);
    if (!projectIds.length) {
      if (!projectId) setState({ folders: [] });
      return;
    }
    const results = await Promise.allSettled(
      projectIds.map((id) => agentsApi.listFolders(id)),
    );
    const replacements = new Map<string, AgentFolder[]>();
    results.forEach((result, index) => {
      if (result.status === "fulfilled") {
        replacements.set(projectIds[index], result.value);
      }
    });
    if (!replacements.size) return;
    setState({
      folders: [
        ...state.folders.filter((folder) => !replacements.has(folder.projectId)),
        ...[...replacements.values()].flat(),
      ],
    });
  },
  async createFolder(projectId: string, name = "New folder") {
    try {
      const folder = await agentsApi.createFolder(projectId, name);
      setState({ folders: upsertById(state.folders, folder), error: "" });
      return folder;
    } catch (error) {
      fail(error);
      return null;
    }
  },
  async renameFolder(folderId: string, name: string) {
    try {
      const folder = await agentsApi.renameFolder(folderId, name);
      setState({ folders: upsertById(state.folders, folder), error: "" });
    } catch (error) {
      fail(error);
    }
  },
  async deleteFolder(folderId: string) {
    try {
      await agentsApi.deleteFolder(folderId);
      setState({
        folders: state.folders.filter((folder) => folder.id !== folderId),
        threads: state.threads.map((thread) =>
          thread.folderId === folderId
            ? { ...thread, folderId: undefined }
            : thread,
        ),
        error: "",
      });
    } catch (error) {
      fail(error);
    }
  },
  async applySidebarOrder(projectId: string, entries: AgentSidebarEntry[]) {
    const previousThreads = state.threads;
    const previousFolders = state.folders;
    const threadOrders = new Map<
      string,
      { folderId?: string; sortOrder: number }
    >();
    const folderOrders = new Map<string, number>();
    let root = 0;
    const folderCounters = new Map<string, number>();
    for (const entry of entries) {
      if (entry.kind === "folder") {
        folderOrders.set(entry.id, root * 1024);
        root += 1;
      } else if (entry.folderId) {
        const count = folderCounters.get(entry.folderId) ?? 0;
        threadOrders.set(entry.id, {
          folderId: entry.folderId,
          sortOrder: count * 1024,
        });
        folderCounters.set(entry.folderId, count + 1);
      } else {
        threadOrders.set(entry.id, { folderId: undefined, sortOrder: root * 1024 });
        root += 1;
      }
    }
    setState({
      threads: state.threads.map((thread) => {
        const order = threadOrders.get(thread.id);
        return order ? { ...thread, ...order } : thread;
      }),
      folders: state.folders.map((folder) => {
        const order = folderOrders.get(folder.id);
        return order === undefined ? folder : { ...folder, sortOrder: order };
      }),
    });
    try {
      await agentsApi.applySidebarOrder(projectId, entries);
    } catch (error) {
      setState({ threads: previousThreads, folders: previousFolders });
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
    const source = projectSource(projectId);
    if (source && !isLocalSource(source) && !providersForSource(source).length) {
      await loadSourceProviders(source);
    }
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
      await closeThreadTerminals(state, threadIds);
      try {
        await agentsApi.removeProject(projectId);
      } catch (error) {
        await advanceThreadTerminals(state, threadIds);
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
          entry.id === project.id ? { ...project, sourceId: entry.sourceId ?? project.sourceId } : entry,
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
    const source = projectSource(projectId);
    if (providerId && source && !isLocalSource(source) && !providersForSource(source).some((p) => p.id === providerId)) {
      await loadSourceProviders(source);
    }
    const candidates = providersForSource(source);
    const modelPreference = lastModelPreference();
    const preferredProvider = modelPreference
      ? candidates.find((entry) => entry.id === modelPreference.providerInstanceId)
      : undefined;
    const selectedProviderId = providerId ?? preferredProvider?.id;
    const provider = selectedProviderId
      ? state.providers.find((entry) => entry.id === selectedProviderId)
      : (candidates.find((entry) => entry.id === statusForSource(source)?.instanceId) ??
        candidates[0]);
    if (!projectId || !provider) return null;
    const chosenModel =
      model ??
      (modelPreference && modelPreference.providerInstanceId === provider.id
        ? modelPreference.model
        : undefined);
    try {
      const remembered = lastFolderFor(projectId);
      const folder = remembered
        ? state.folders.find(
            (entry) => entry.id === remembered && entry.projectId === projectId,
          )
        : undefined;
      const thread = await agentsApi.createThread(
        projectId,
        provider.id,
        chosenModel,
        folder?.id,
      );
      upsertThread(thread);
      setState({ activeProjectId: projectId, activeThreadId: thread.id });
      await store.openThread(thread.id);
      await store.applyChatPreferences(thread.id);
      setState({ error: "" });
      return thread.id;
    } catch (error) {
      fail(error);
      return null;
    }
  },
  async applyChatPreferences(threadId: string) {
    const readThread = () =>
      state.detail?.thread.id === threadId ? state.detail.thread : null;
    let thread = readThread();
    if (!thread) return;
    const mode = lastPermissionMode();
    if (mode && thread.permissionMode !== mode) {
      await store.setThreadPermissionMode(threadId, mode);
      thread = readThread();
      if (!thread) return;
    }
    const preference = lastModelPreference();
    if (!preference) return;
    if (thread.providerInstanceId !== preference.providerInstanceId) {
      if (!state.providers.some((entry) => entry.id === preference.providerInstanceId)) return;
      try {
        await store.setThreadProvider(threadId, preference.providerInstanceId);
      } catch {
        return;
      }
      thread = readThread();
      if (!thread) return;
    }
    if (
      thread.providerInstanceId === preference.providerInstanceId &&
      !sameModelRef(thread.model, preference.model)
    ) {
      await store.setThreadModel(threadId, preference.model);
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
      let request = threadOpenRequests.get(threadId);
      if (!request) {
        request = agentsApi.openThread(threadId);
        threadOpenRequests.set(threadId, request);
        void request.finally(() => {
          if (threadOpenRequests.get(threadId) === request) {
            threadOpenRequests.delete(threadId);
          }
        }).catch(() => undefined);
      }
      const detail = await request;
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
                pendingApprovals: detail.approvals.filter(
                  (approval) => !approval.decision,
                ),
                pendingQuestions: detail.questions.filter(
                  (question) => question.status === "pending",
                ),
              }
            : thread,
        ),
      });
      const source = threadSource(detail.thread);
      void store.ensureModels(detail.thread.providerInstanceId, source);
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
      if (thread.model) {
        rememberModelPreference({
          providerInstanceId: thread.providerInstanceId,
          model: thread.model,
        });
      }
    } catch (error) {
      fail(error);
    }
  },
  async setThreadPermissionMode(threadId: string, mode: AgentPermissionMode) {
    try {
      const thread = await agentsApi.setThreadPermissionMode(threadId, mode);
      upsertThread(thread);
      rememberPermissionMode(thread.permissionMode);
    } catch (error) {
      fail(error);
    }
  },
  async setThreadProvider(threadId: string, providerId: string) {
    try {
      const thread = await agentsApi.setThreadProvider(threadId, providerId);
      upsertThread(thread);
      const source = sourceOfId(providerId) ?? threadSource(thread);
      if (isLocalSource(source)) {
        setState({ models: state.modelsByProvider[providerId] ?? [] });
      }
    } catch (error) {
      fail(error);
      throw error;
    }
  },
  async ensureModels(providerId: string, source?: string) {
    if (!providerId) return;
    if (isTerminalProvider(providerId)) return;
    const resolvedSource = source ?? sourceOfId(providerId) ?? state.providers.find((p) => p.id === providerId)?.sourceId;
    const peer = resolvedSource && !isLocalSource(resolvedSource) ? resolvedSource : undefined;
    if (hasLiveModel(providerId) && state.catalogs[providerId]) return;
    const status = statusForSource(peer);
    if (!status?.running || status.instanceId !== providerId) {
      await store.startProvider(providerId, peer, false);
      return;
    }
    await loadCatalog(providerId, peer);
  },
  async detectProviders(refresh = false, source?: string): Promise<ProviderAvailability[]> {
    if (detectProvidersRequest) return detectProvidersRequest;
    detectProvidersRequest = (async () => {
      try {
        const peer = source && !isLocalSource(source) ? source : undefined;
        const list = peer
          ? await agentsApi.detectProviders(refresh, peer)
          : await agentsApi.detectProviders(refresh);
        setState({
          availability: {
            ...state.availability,
            ...Object.fromEntries(list.map((entry) => [entry.providerId, entry])),
          },
        });
        return list;
      } catch {
        return [];
      } finally {
        detectProvidersRequest = null;
      }
    })();
    return detectProvidersRequest;
  },
  requestInstall(providerId: string) {
    setState({ installProviderId: providerId });
  },
  closeInstall() {
    setState({ installProviderId: null });
  },
  async loadProviderModels(providerId: string, source?: string) {
    if (!providerId || state.modelsByProvider[providerId]) return;
    if (isTerminalProvider(providerId)) return;
    const peer = source && !isLocalSource(source) ? source : sourceOfId(providerId);
    try {
      const models = peer
        ? await agentsApi.models(providerId, peer)
        : await agentsApi.models(providerId);
      markLiveModel(providerId);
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
        await closeThreadTerminals(state, [threadId]);
        await advanceThreadTerminals(state, [threadId]);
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
  async closeThread(threadId: string, closed: boolean) {
    try {
      await agentsApi.closeThread(threadId, closed);
      if (closed) {
        await closeThreadTerminals(state, [threadId]);
        await advanceThreadTerminals(state, [threadId]);
      }
      await store.refreshThreads();
      if (closed && state.activeThreadId === threadId) {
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
  async moveThread(threadId: string, projectId: string, folderId?: string) {
    const previousProjectId = state.threads.find((thread) => thread.id === threadId)?.projectId;
    try {
      await agentsApi.moveThread(threadId, projectId, folderId);
      await store.refreshThreads();
      await store.refreshFolders(projectId);
      if (previousProjectId && previousProjectId !== projectId) {
        await store.refreshFolders(previousProjectId);
      }
      if (
        state.activeThreadId === threadId &&
        previousProjectId &&
        previousProjectId !== projectId
      ) {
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
      await closeThreadTerminals(state, [threadId]);
      try {
        await agentsApi.deleteThread(threadId);
      } catch (error) {
        await advanceThreadTerminals(state, [threadId]);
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
  async startProvider(providerId?: string, source?: string, promptInstall = true): Promise<boolean> {
    const peer = source && !isLocalSource(source) ? source : undefined;
    try {
      const status = peer
        ? await agentsApi.providerStart(providerId, peer)
        : providerId
          ? await agentsApi.providerStart(providerId)
          : await agentsApi.providerStart();
      const statusSource = sourceOfId(status.instanceId) ?? peer;
      if (statusSource && !isLocalSource(statusSource)) {
        setState({
          statusBySource: { ...state.statusBySource, [statusSource]: status },
          error: "",
        });
      } else {
        const localId = localComputerId();
        const patch: Partial<AgentsState> = { status, error: "" };
        if (localId) {
          patch.statusBySource = { ...state.statusBySource, [localId]: status };
        }
        setState(patch);
      }
      await loadCatalog(status.instanceId, peer ?? statusSource);
      return true;
    } catch (error) {
      const target = providerId ?? statusForSource(peer)?.instanceId;
      if (target && isMissingProviderError(error)) {
        void store.detectProviders(false, peer);
        if (promptInstall) setState({ installProviderId: target });
      } else {
        fail(error);
      }
      try {
        const status = peer
          ? await agentsApi.providerStatus(peer)
          : await agentsApi.providerStatus();
        if (peer) {
          setState({ statusBySource: { ...state.statusBySource, [peer]: status } });
        } else {
          setState({ status });
        }
      } catch {
        // Keep the previous status.
      }
      return false;
    }
  },
  async stopProvider(source?: string) {
    const peer = source && !isLocalSource(source) ? source : undefined;
    try {
      const status = peer
        ? await agentsApi.providerStop(peer)
        : await agentsApi.providerStop();
      if (peer) {
        setState({
          statusBySource: { ...state.statusBySource, [peer]: status },
          error: "",
        });
      } else {
        setState({ status, error: "" });
      }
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
    await store.refreshComputers();
    await store.refreshStatus();
    await store.refreshThreads();
    if (state.activeThreadId) await store.openThread(state.activeThreadId);
  },
  async refreshStatus(source?: string) {
    const peer = source && !isLocalSource(source) ? source : undefined;
    try {
      const status = peer
        ? await agentsApi.providerStatus(peer)
        : await agentsApi.providerStatus();
      if (peer) {
        setState({ statusBySource: { ...state.statusBySource, [peer]: status } });
      } else {
        const localId = localComputerId();
        const patch: Partial<AgentsState> = { status };
        if (localId) {
          patch.statusBySource = { ...state.statusBySource, [localId]: status };
        }
        setState(patch);
      }
    } catch {
      // Keep the previous status.
    }
  },
  async restartProvider(providerId?: string, source?: string) {
    const peer = source && !isLocalSource(source) ? source : undefined;
    try {
      const status = peer
        ? await agentsApi.providerRestart(providerId, peer)
        : providerId
          ? await agentsApi.providerRestart(providerId)
          : await agentsApi.providerRestart();
      const statusSource = sourceOfId(status.instanceId) ?? peer;
      if (statusSource && !isLocalSource(statusSource)) {
        setState({
          statusBySource: { ...state.statusBySource, [statusSource]: status },
          error: "",
        });
      } else {
        setState({ status, error: "" });
      }
      await loadCatalog(status.instanceId, peer ?? statusSource);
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
  async send(
    threadId: string,
    text: string,
    model?: AgentModelRef,
    attachments?: AgentAttachment[],
    context?: AgentContextAttachment[],
  ) {
    const thread = state.threads.find((entry) => entry.id === threadId);
    if (isTerminalProvider(thread?.providerInstanceId)) {
      return;
    }
    setState({
      threads: state.threads.map((entry) =>
        entry.id === threadId ? { ...entry, uiStatus: "working" } : entry,
      ),
      ...patchDetails(threadId, (detail) => ({
        ...detail,
        thread: { ...detail.thread, uiStatus: "working" },
      })),
    });
    const providerId = thread?.providerInstanceId;
    const source = thread?.sourceId ?? sourceOfId(threadId) ?? sourceOfId(thread?.projectId);
    const peer = source && !isLocalSource(source) ? source : undefined;
    if (!peer) {
      const status = state.status;
      if (!status?.running || status.instanceId !== providerId) {
        const started = await store.startProvider(providerId);
        if (!started && providerId && state.installProviderId === providerId) {
          setIdle(threadId);
          return;
        }
      }
    } else {
      const status = statusForSource(peer);
      if (!status?.running || status.instanceId !== providerId) {
        const started = await store.startProvider(providerId, peer);
        if (!started && providerId && state.installProviderId === providerId) {
          setIdle(threadId);
          return;
        }
      }
    }
    try {
      if (context?.length) await agentsApi.send(threadId, text, model, attachments, context);
      else await agentsApi.send(threadId, text, model, attachments);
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
        const status = peer
          ? await agentsApi.providerRestart(providerId, peer)
          : providerId
            ? await agentsApi.providerRestart(providerId)
            : await agentsApi.providerRestart();
        if (peer) {
          setState({
            statusBySource: { ...state.statusBySource, [peer]: status },
          });
        } else {
          setState({ status });
        }
        await loadCatalog(status.instanceId, peer);
        if (context?.length) await agentsApi.send(threadId, text, model, attachments, context);
      else await agentsApi.send(threadId, text, model, attachments);
        setState({ error: "" });
      } catch (retryError) {
        setIdle(threadId);
        fail(retryError);
        throw retryError;
      }
    }
  },
  async setThreadPolicy(
    threadId: string,
    freshModeOverride: "off" | "manual" | "auto" | null,
    freshThresholdOverride: number | null,
  ) {
    try {
      const thread = await agentsApi.setThreadPolicy(
        threadId,
        freshModeOverride,
        freshThresholdOverride,
      );
      setState({
        threads: state.threads.map((entry) =>
          entry.id === threadId
            ? {
                ...entry,
                freshModeOverride: thread.freshModeOverride,
                freshThresholdOverride: thread.freshThresholdOverride,
              }
            : entry,
        ),
        ...patchDetails(threadId, (detail) => ({ ...detail, thread })),
      });
    } catch (error) {
      fail(error);
      throw error;
    }
  },
  async freshSession(threadId: string) {
    try {
      const thread = await agentsApi.freshSession(threadId);
      setState({
        threads: state.threads.map((entry) =>
          entry.id === threadId
            ? {
                ...entry,
                freshSessionPending: thread.freshSessionPending,
                freshCount: thread.freshCount,
                handoffPending: thread.handoffPending,
              }
            : entry,
        ),
        ...patchDetails(threadId, (detail) => ({ ...detail, thread })),
      });
    } catch (error) {
      fail(error);
      throw error;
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
