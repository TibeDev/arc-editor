import type {
  AgentComputer,
  AgentItem,
  AgentModel,
  AgentProject,
  AgentProviderInstance,
  AgentQuestion,
  AgentThread,
  AgentThreadDetail,
  AgentThreadSummary,
  GithubCliStatus,
  ProviderAvailability,
  ProviderStatus,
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

export const agentProjects: AgentProject[] = [
  {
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

export const agentModels: AgentModel[] = [
  { providerID: "anthropic", modelID: "claude-sonnet", name: "Claude Sonnet", providerName: "Anthropic", contextWindow: 200000 },
  { providerID: "openai", modelID: "gpt-5", name: "GPT-5", providerName: "OpenAI", contextWindow: 400000 },
];

const mainThread: AgentThread = {
  id: "thread-main",
  projectId: "project-demo",
  providerInstanceId: "opencode-default",
  title: "Add a greeting test",
  model: { providerID: "anthropic", modelID: "claude-sonnet" },
  permissionMode: "supervised",
  handoffPending: false,
  uiStatus: "needs-input",
  createdAt: minutesAgo(40),
  updatedAt: minutesAgo(2),
  lastVisitedAt: minutesAgo(2),
  contextUsage: { used: 18400, size: 200000 },
};

const secondThread: AgentThread = {
  ...mainThread,
  id: "thread-styles",
  title: "Tidy the stylesheet",
  uiStatus: "done",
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

const agentThreads: AgentThread[] = [mainThread, secondThread, docsThread, peerThread, indirectThread];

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
  lastVisitedAt: thread.lastVisitedAt,
  hasMessages: true,
  subagents:
    thread.id === "thread-main"
      ? [
          {
            id: "subagent-explore",
            threadId: thread.id,
            title: "Explore test setup",
            agent: "explore",
            status: "completed",
            lastActivity: "Read vite.config.ts",
            updatedAt: minutesAgo(10),
          },
        ]
      : [],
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
];

const pendingQuestion: AgentQuestion = {
  id: "question-1",
  threadId: "thread-main",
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

export function threadDetail(threadId: string): AgentThreadDetail {
  const thread = agentThreads.find((entry) => entry.id === threadId) ?? mainThread;
  const isMain = thread.id === mainThread.id;
  const isPeer = Boolean(thread.sourceId);
  return {
    thread,
    runs: [
      {
        id: "run-1",
        threadId: thread.id,
        status: isMain ? "waiting" : "completed",
        startedAt: minutesAgo(12),
        endedAt: isMain ? undefined : minutesAgo(80),
      },
    ],
    items: isMain
      ? items
      : items.slice(0, 3).map((item) => ({
          ...item,
          id: `${thread.id}-${item.id}`,
          runId: `${thread.id}-run-1`,
          threadId: thread.id,
          sourceId: isPeer ? thread.sourceId : undefined,
        })),
    approvals: [],
    questions: isMain ? [pendingQuestion] : [],
    subagents: [],
  };
}

export const githubCliStatus: GithubCliStatus = { gitInstalled: true, ghInstalled: true, authenticated: true };
