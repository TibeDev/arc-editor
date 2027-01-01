import type {
  AgentApproval,
  AgentComputer,
  AgentFolder,
  AgentItem,
  AgentModel,
  AgentProject,
  AgentProviderInstance,
  AgentQuestion,
  AgentThread,
  AgentThreadDetail,
  AgentThreadSummary,
  AgentUsageEvent,
  AgentUsageRecord,
  AgentUsageSummary,
  GithubCliStatus,
  ProviderAvailability,
  ProviderStatus,
  ToolStatus,
} from "../../lib/agents/types";
import { minutesAgo } from "./time";
import { PREVIEW_HOME, PREVIEW_WORKSPACE } from "./workspace";

export const agentComputers: AgentComputer[] = [
  {
    id: "local-preview",
    name: "Studio desktop",
    direct: false,
    hidden: false,
    local: true,
  },
  {
    id: "env-peer",
    name: "Travel laptop",
    direct: true,
    hidden: false,
    local: false,
  },
  {
    id: "env-indirect",
    name: "Build server",
    direct: false,
    hidden: false,
    local: false,
  },
];

export const agentProjects: AgentProject[] = [  {
    id: "project-demo",
    path: PREVIEW_WORKSPACE,
    name: "arc-demo",
    trusted: true,
    createdAt: minutesAgo(60 * 24 * 7),
    updatedAt: minutesAgo(5),
  },
  {
    id: "project-docs",
    path: `${PREVIEW_HOME}/projects/handbook`,
    name: "handbook",
    trusted: false,
    createdAt: minutesAgo(60 * 24 * 3),
    updatedAt: minutesAgo(60 * 4),
  },
  {
    id: "peer:env-peer:project-api",
    path: "/home/me/projects/api",
    name: "api",
    trusted: true,
    sourceId: "env-peer",
    createdAt: minutesAgo(60 * 24 * 12),
    updatedAt: minutesAgo(25),
  },
  {
    id: "peer:env-indirect:project-infra",
    path: "/srv/infra",
    name: "infra",
    trusted: true,
    sourceId: "env-indirect",
    createdAt: minutesAgo(60 * 24 * 20),
    updatedAt: minutesAgo(120),
  },
];

export const agentFolders: AgentFolder[] = [
  {
    id: "folder-demo-tests",
    projectId: "project-demo",
    name: "Tests",
    sortOrder: 1024,
    createdAt: minutesAgo(60 * 24),
    updatedAt: minutesAgo(60 * 24),
  },
  {
    id: "peer:env-peer:folder-api-docs",
    projectId: "peer:env-peer:project-api",
    name: "Docs",
    sortOrder: 0,
    sourceId: "env-peer",
    createdAt: minutesAgo(60 * 6),
    updatedAt: minutesAgo(60 * 6),
  },
];

const providerRows: [string, string, string, AgentProviderInstance["kind"]][] = [
  ["opencode", "opencode-default", "OpenCode", "protocol"],
  ["codex", "codex-default", "Codex", "protocol"],
  ["claude", "claude-default", "Claude", "protocol"],
  ["freebuff", "freebuff-default", "Freebuff", "terminal"],
];

export const agentProviders: AgentProviderInstance[] = providerRows.map(([driver, id, label, kind]) => ({
  id,
  driver,
  label,
  kind,
  createdAt: minutesAgo(60 * 24 * 30),
}));

export const peerAgentProviders: AgentProviderInstance[] = [
  {
    id: "peer:env-peer:opencode-default",
    driver: "opencode",
    label: "Laptop OpenCode",
    kind: "protocol",
    sourceId: "env-peer",
    createdAt: minutesAgo(60 * 24 * 20),
  },
  {
    id: "peer:env-indirect:opencode-default",
    driver: "opencode",
    label: "Server OpenCode",
    kind: "protocol",
    sourceId: "env-indirect",
    createdAt: minutesAgo(60 * 24 * 20),
  },
];

export const providerStatus: ProviderStatus = {
  instanceId: "opencode-default",
  driver: "opencode",
  running: true,
  version: "1.19.5",
  activeRuns: 0,
  startedAt: minutesAgo(30),
};

export const peerProviderStatus: ProviderStatus = {
  instanceId: "peer:env-peer:opencode-default",
  driver: "opencode",
  running: true,
  version: "1.19.5",
  activeRuns: 1,
  sourceId: "env-peer",
  startedAt: minutesAgo(20),
};

export const providerAvailability: ProviderAvailability[] = agentProviders.map((provider) => ({
  providerId: provider.id,
  driver: provider.driver,
  status: provider.driver === "freebuff" ? "missing" : "installed",
  missing: provider.driver === "freebuff" ? ["freebuff"] : [],
  install:
    provider.driver === "freebuff"
      ? { command: "npm install -g freebuff", shell: "sh", needsNpm: true }
      : undefined,
  npmMissing: false,
  docsUrl: "https://example.com/docs",
  nodeDocsUrl: "https://nodejs.org/en/download",
}));

export const agentModelsByProvider = {
  "opencode-default": [
    {
      providerID: "anthropic",
      modelID: "claude-sonnet",
      name: "Claude Sonnet",
      providerName: "Anthropic",
      contextWindow: 200000,
      variants: ["low", "medium", "high"],
    },
    {
      providerID: "openai",
      modelID: "gpt-5",
      name: "GPT-5",
      providerName: "OpenAI",
      contextWindow: 400000,
      variants: ["low", "high"],
    },
    {
      providerID: "google",
      modelID: "gemini-2.5-pro",
      name: "Gemini 2.5 Pro",
      providerName: "Google",
      contextWindow: 1000000,
    },
  ],
  "codex-default": [
    {
      providerID: "openai",
      modelID: "gpt-5",
      name: "GPT-5",
      providerName: "OpenAI",
      contextWindow: 400000,
      variants: ["low", "high"],
    },
    {
      providerID: "openai",
      modelID: "gpt-5-mini",
      name: "GPT-5 mini",
      providerName: "OpenAI",
      contextWindow: 200000,
      variants: ["low"],
    },
  ],
  "claude-default": [
    {
      providerID: "anthropic",
      modelID: "claude-sonnet",
      name: "Claude Sonnet",
      providerName: "Anthropic",
      contextWindow: 200000,
      variants: ["low", "medium", "high"],
    },
    {
      providerID: "anthropic",
      modelID: "claude-opus",
      name: "Claude Opus",
      providerName: "Anthropic",
      contextWindow: 200000,
      variants: ["high"],
    },
  ],
  "freebuff-default": [],
} satisfies Record<string, AgentModel[]>;

export const agentModels: AgentModel[] =
  agentModelsByProvider["opencode-default"];

export function agentModelsForProvider(providerId: string): AgentModel[] {
  switch (providerId) {
    case "opencode-default":
      return agentModelsByProvider["opencode-default"];
    case "codex-default":
      return agentModelsByProvider["codex-default"];
    case "claude-default":
      return agentModelsByProvider["claude-default"];
    case "freebuff-default":
      return agentModelsByProvider["freebuff-default"];
    default:
      return agentModels;
  }
}

export function agentModelCache() {
  return {
    "opencode-default": agentModelsByProvider["opencode-default"],
    "codex-default": agentModelsByProvider["codex-default"],
    "claude-default": agentModelsByProvider["claude-default"],
    "freebuff-default": agentModelsByProvider["freebuff-default"],
  };
}

const mainThread: AgentThread = {
  id: "thread-main",
  projectId: "project-demo",
  providerInstanceId: "opencode-default",
  title: "Add a greeting test",
  model: { providerID: "anthropic", modelID: "claude-sonnet", variant: "high" },
  permissionMode: "supervised",
  handoffPending: false,
  uiStatus: "needs-input",
  sortOrder: 0,
  createdAt: minutesAgo(40),
  updatedAt: minutesAgo(2),
  lastVisitedAt: minutesAgo(2),
  contextUsage: { used: 18400, size: 200000 },
  freshCount: 1,
  freshSessionPending: false,
  archiveSegments: [
    {
      id: "archive-preview",
      reason: "manual",
      nativeSessionId: "ses-preview-old",
      startedAt: minutesAgo(40),
      endedAt: minutesAgo(8),
      itemCount: 6,
    },
  ],
};

const secondThread: AgentThread = {
  ...mainThread,
  id: "thread-styles",
  title: "Tidy the stylesheet",
  uiStatus: "done",
  folderId: "folder-demo-tests",
  worktreePath: `${PREVIEW_HOME}/.local/share/dev.arc.ide/agent/worktrees/thread-styles`,
  createdAt: minutesAgo(200),
  updatedAt: minutesAgo(90),
  lastVisitedAt: minutesAgo(90),
};

const docsThread: AgentThread = {
  ...mainThread,
  id: "thread-docs",
  projectId: "project-docs",
  title: "Outline the onboarding page",
  uiStatus: "idle",
  createdAt: minutesAgo(400),
  updatedAt: minutesAgo(240),
  lastVisitedAt: minutesAgo(240),
};

const peerThread: AgentThread = {
  ...mainThread,
  id: "peer:env-peer:thread-api",
  projectId: "peer:env-peer:project-api",
  providerInstanceId: "peer:env-peer:opencode-default",
  title: "Add rate limit headers",
  sourceId: "env-peer",
  createdAt: minutesAgo(50),
  updatedAt: minutesAgo(8),
  lastVisitedAt: minutesAgo(8),
};

const indirectThread: AgentThread = {
  ...mainThread,
  id: "peer:env-indirect:thread-deploy",
  projectId: "peer:env-indirect:project-infra",
  providerInstanceId: "peer:env-indirect:opencode-default",
  title: "Review deploy script",
  sourceId: "env-indirect",
  createdAt: minutesAgo(180),
  updatedAt: minutesAgo(100),
  lastVisitedAt: minutesAgo(100),
};

const workingThread: AgentThread = {
  ...mainThread,
  id: "thread-working",
  title: "Refine project empty states",
  uiStatus: "working",
  sortOrder: 1,
  createdAt: minutesAgo(30),
  updatedAt: minutesAgo(1),
  lastVisitedAt: minutesAgo(1),
};

const freshThreads: AgentThread[] = [
  {
    ...mainThread,
    id: "thread-fresh",
    title: "New chat",
    createdAt: minutesAgo(600),
    updatedAt: minutesAgo(600),
    lastVisitedAt: minutesAgo(600),
    uiStatus: "idle",
  },
  {
    ...docsThread,
    id: "thread-docs-fresh",
    title: "New chat",
    createdAt: minutesAgo(600),
    updatedAt: minutesAgo(600),
    lastVisitedAt: minutesAgo(600),
    uiStatus: "idle",
  },
  {
    ...peerThread,
    id: "peer:env-peer:thread-api-fresh",
    title: "New chat",
    createdAt: minutesAgo(600),
    updatedAt: minutesAgo(600),
    lastVisitedAt: minutesAgo(600),
    uiStatus: "idle",
  },
  {
    ...indirectThread,
    id: "peer:env-indirect:thread-deploy-fresh",
    title: "New chat",
    createdAt: minutesAgo(600),
    updatedAt: minutesAgo(600),
    lastVisitedAt: minutesAgo(600),
    uiStatus: "idle",
  },
];

const freshThreadIds = new Set(freshThreads.map((thread) => thread.id));

const agentThreads: AgentThread[] = [
  mainThread,
  workingThread,
  secondThread,
  docsThread,
  peerThread,
  indirectThread,
  ...freshThreads,
];

const pendingApproval: AgentApproval = {
  id: "approval-1",
  threadId: workingThread.id,
  runId: "run-1",
  providerRequestId: "request-approval-1",
  title: "Run command?",
  detail: "npm test -- src/components/agents",
  createdAt: minutesAgo(1),
};

const pendingQuestion: AgentQuestion = {
  id: "question-1",
  threadId: mainThread.id,
  runId: "run-1",
  providerRequestId: "request-1",
  status: "pending",
  driver: "opencode",
  createdAt: minutesAgo(2),
  questions: [
    {
      id: "runner",
      header: "Test runner",
      question: "Which test runner should the project use?",
      kind: "select",
      required: true,
      allowCustom: true,
      options: [
        { label: "Vitest", description: "Matches the Vite setup" },
        { label: "Node test runner", description: "No extra dependency" },
      ],
    },
  ],
};

export function agentThreadFor(threadId: string): AgentThread {
  return agentThreads.find((thread) => thread.id === threadId) ?? mainThread;
}

export const agentThreadSummaries: AgentThreadSummary[] = agentThreads.map((thread) => ({
  id: thread.id,
  projectId: thread.projectId,
  providerInstanceId: thread.providerInstanceId,
  sourceId: thread.sourceId,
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
  hasMessages: !freshThreadIds.has(thread.id),
  subagents:
    thread.id === "thread-main"
      ? [
          {
            id: "subagent-explore",
            threadId: thread.id,
            title: "Explore test setup",
            agent: "explore",
            status: "running",
            lastActivity: "Read vite.config.ts",
            updatedAt: minutesAgo(10),
          },
        ]
      : [],
  pendingApprovals: thread.id === workingThread.id ? [pendingApproval] : [],
  pendingQuestions: thread.id === mainThread.id ? [pendingQuestion] : [],
}));

const items: AgentItem[] = [
  { id: "item-1", runId: "run-1", kind: "user", text: "Add a unit test for greet() and run it.", createdAt: minutesAgo(12) },
  {
    id: "item-2",
    runId: "run-1",
    kind: "assistant",
    text: "I'll add `src/greet.test.ts` with two cases, then run the test suite.",
    createdAt: minutesAgo(11),
  },
  {
    id: "item-3",
    runId: "run-1",
    kind: "tool",
    name: "write",
    input: { path: "src/greet.test.ts" },
    output: "Wrote 12 lines",
    status: "success",
    createdAt: minutesAgo(10),
  },
  {
    id: "item-4",
    runId: "run-1",
    kind: "tool",
    name: "bash",
    input: { command: "npm test" },
    status: "running",
    createdAt: minutesAgo(3),
  },
  {
    id: "item-visual",
    runId: "run-1",
    kind: "visual",
    name: "Revenue overview",
    text: "<div class=\"arc-grid\"><div class=\"arc-stat\"><span class=\"arc-stat-label\">Revenue</span><span class=\"arc-stat-value\">$48,230</span><span class=\"arc-stat-delta\" data-tone=\"success\">+18% this month</span></div><div class=\"arc-stat\"><span class=\"arc-stat-label\">Orders</span><span class=\"arc-stat-value\">1,284</span><span class=\"arc-stat-delta\" data-tone=\"muted\">+6% this month</span></div></div>",
    createdAt: minutesAgo(3),
  },
];

export const previewUsageRecords: AgentUsageRecord[] = [
  {
    id: "usage-1",
    threadId: "thread-main",
    runId: "run-1",
    stepId: "opencode:v2:ses-preview:msg-1:0",
    timestamp: minutesAgo(6),
    provider: "opencode",
    model: "anthropic/claude-sonnet",
    inputTokens: 12400,
    outputTokens: 820,
    reasoningTokens: 190,
    cacheReadTokens: 9100,
    cacheWriteTokens: 420,
    totalTokens: 13830,
    contextUsed: 13830,
    contextSize: 200000,
    reportedCostUsd: 0.042,
    costSource: "reported",
  },
  {
    id: "usage-2",
    threadId: "thread-main",
    runId: "run-1",
    stepId: "opencode:v2:ses-preview:msg-2:1",
    timestamp: minutesAgo(3),
    provider: "opencode",
    model: "anthropic/claude-sonnet",
    inputTokens: 2100,
    outputTokens: 640,
    reasoningTokens: 120,
    cacheReadTokens: 16800,
    cacheWriteTokens: 0,
    totalTokens: 19660,
    contextUsed: 18400,
    contextSize: 200000,
    reportedCostUsd: 0.018,
    costSource: "reported",
  },
];

export const previewUsageSummary: AgentUsageSummary = {
  inputTokens: 14500,
  outputTokens: 1460,
  reasoningTokens: 310,
  cacheReadTokens: 25900,
  cacheWriteTokens: 420,
  totalTokens: 33490,
  reportedCostUsd: 0.06,
  costReported: true,
  peakContextUsed: 18400,
  contextSize: 200000,
  providerSteps: 2,
  compactions: 1,
  freshSessions: 1,
};

export const previewUsageEvents: AgentUsageEvent[] = [
  {
    id: "usage-event-1",
    threadId: "thread-main",
    runId: "run-1",
    timestamp: minutesAgo(8),
    kind: "fresh-session",
    provider: "opencode",
    reason: "manual",
    beforeUsed: 171000,
  },
  {
    id: "usage-event-2",
    threadId: "thread-main",
    runId: "run-1",
    timestamp: minutesAgo(4),
    kind: "compaction",
    provider: "opencode",
    beforeUsed: 18400,
  },
];

export const agentToolStatuses: ToolStatus[] = [
  {
    id: "ripgrep",
    name: "ripgrep",
    version: "16.0.0",
    summary: "Precise text search with targeted reads.",
    repo: "BurntSushi/ripgrep",
    homepage: "https://github.com/BurntSushi/ripgrep",
    license: "MIT",
    licenseUrl: "https://github.com/BurntSushi/ripgrep/blob/master/LICENSE-MIT",
    status: "system",
    source: "system",
    supported: true,
    platform: "linux-x86_64",
    installedVersion: "16.0.0",
    managedVersion: null,
    managedCurrent: null,
    managedPrevious: null,
    binaryPath: "/usr/bin/rg",
    systemBinaryPath: "/usr/bin/rg",
    enabled: true,
    updateAvailable: false,
    error: null,
  },
  {
    id: "ast-grep",
    name: "ast-grep",
    version: "0.51.4",
    summary: "Lazy structural code search, outline, and codemod preview.",
    repo: "ast-grep/ast-grep",
    homepage: "https://github.com/ast-grep/ast-grep",
    license: "MIT",
    licenseUrl: "https://github.com/ast-grep/ast-grep/blob/main/LICENSE",
    status: "arc-managed",
    source: "arc-managed",
    supported: true,
    platform: "linux-x86_64",
    installedVersion: "0.51.4",
    managedVersion: "0.51.4",
    managedCurrent: "0.51.4",
    managedPrevious: null,
    binaryPath: "/home/preview/.local/share/dev.arc.ide/tools/ast-grep/0.51.4/bin/ast-grep",
    systemBinaryPath: null,
    enabled: false,
    updateAvailable: false,
    error: null,
  },
  {
    id: "rtk",
    name: "rtk",
    version: "1.4.0",
    summary: "Command output compressor that keeps failures and exit codes.",
    repo: "rtk-ai/rtk",
    homepage: "https://github.com/rtk-ai/rtk",
    license: "Apache-2.0",
    licenseUrl: "https://github.com/rtk-ai/rtk/blob/master/LICENSE",
    status: "not-installed",
    source: "none",
    supported: true,
    platform: "linux-x86_64",
    installedVersion: null,
    managedVersion: null,
    managedCurrent: null,
    managedPrevious: null,
    binaryPath: null,
    systemBinaryPath: null,
    enabled: false,
    updateAvailable: false,
    error: null,
  },
  {
    id: "downshift",
    name: "Downshift",
    version: "0.52.2",
    summary: "Compacts noisy shell and test output before the agent reads it.",
    repo: "tiagovilasboas/downshift",
    homepage: "https://github.com/tiagovilasboas/downshift",
    license: "Apache-2.0",
    licenseUrl: "https://github.com/tiagovilasboas/downshift/blob/main/LICENSE",
    status: "update-available",
    source: "arc-managed",
    supported: true,
    platform: "linux-x86_64",
    installedVersion: "0.50.0",
    managedVersion: "0.50.0",
    managedCurrent: "0.50.0",
    managedPrevious: null,
    binaryPath: "/home/preview/.local/share/dev.arc.ide/tools/downshift/0.50.0/bin/downshift",
    systemBinaryPath: null,
    enabled: true,
    updateAvailable: true,
    error: null,
  },
  {
    id: "sift",
    name: "Sift",
    version: "0.4.0",
    summary: "Conservative deterministic compaction for tool output.",
    repo: "ctxrs/sift",
    homepage: "https://github.com/ctxrs/sift",
    license: "MIT",
    licenseUrl: "https://github.com/ctxrs/sift/blob/main/LICENSE",
    status: "unsupported",
    source: "none",
    supported: false,
    platform: "linux-x86_64",
    installedVersion: null,
    managedVersion: null,
    managedCurrent: null,
    managedPrevious: null,
    binaryPath: null,
    systemBinaryPath: null,
    enabled: false,
    updateAvailable: false,
    error: "Not available for this platform.",
  },
];

export function threadDetail(threadId: string): AgentThreadDetail {
  const thread = agentThreadFor(threadId);
  const isMain = thread.id === mainThread.id;
  const isWorking = thread.id === workingThread.id;
  const isPeer = Boolean(thread.sourceId);
  const isFresh = freshThreadIds.has(thread.id);
  return {
    thread,
    runs: isFresh
      ? []
      : [
          {
            id: "run-1",
            threadId: thread.id,
            status: isMain ? "waiting" : isWorking ? "running" : "completed",
            startedAt: minutesAgo(12),
            endedAt: isMain || isWorking ? undefined : minutesAgo(80),
          },
        ],
    items: isFresh
      ? []
      : isMain
        ? items
        : items.slice(0, 3).map((item) => ({
            ...item,
            id: `${thread.id}-${item.id}`,
            runId: `${thread.id}-run-1`,
            threadId: thread.id,
            sourceId: isPeer ? thread.sourceId : undefined,
          })),
    approvals: isWorking ? [pendingApproval] : [],
    questions: isMain ? [pendingQuestion] : [],
    subagents: [],
    usage: isMain ? previewUsageRecords.map((record) => ({ ...record, threadId: thread.id })) : [],
    usageSummary: isMain
      ? previewUsageSummary
      : isFresh
        ? { ...previewUsageSummary, providerSteps: 0, totalTokens: 0, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, reportedCostUsd: 0, compactions: 0, freshSessions: 0 }
        : undefined,
    usageEvents: isMain ? previewUsageEvents.map((event) => ({ ...event, threadId: thread.id })) : [],
  };
}

export const githubCliStatus: GithubCliStatus = { gitInstalled: true, ghInstalled: true, authenticated: true };
