import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

function sanitizeUsage(usage) {
  if (!usage) return null;
  return {
    inputTokens: usage.inputTokens ?? null,
    outputTokens: usage.outputTokens ?? null,
    reasoningTokens: usage.reasoningTokens ?? null,
    cacheReadTokens: usage.cacheReadTokens ?? null,
    cacheWriteTokens: usage.cacheWriteTokens ?? null,
    totalTokens: usage.totalTokens ?? null,
    billableTokens: usage.billableTokens ?? null,
    providerSteps: usage.providerSteps ?? 0,
    turnRows: usage.turnRows ?? 0,
    peakContextUsed: usage.peakContextUsed ?? null,
    contextSize: usage.contextSize ?? null,
    reportedCostUsd: usage.reportedCostUsd ?? null,
    costReported: Boolean(usage.costReported),
    costComplete: Boolean(usage.costComplete),
    compactions: usage.compactions ?? 0,
    reportedFields: usage.reportedFields ?? [],
    notReportedFields: usage.notReportedFields ?? [],
    events: (usage.events ?? []).map((event) => ({
      kind: event.kind,
      provider: event.provider,
      timestamp: event.timestamp,
    })),
  };
}

function sanitizeRun(run) {
  return {
    runIndex: run.runIndex,
    variant: run.variant ?? "default",
    status: run.status,
    stopReason: run.stopReason ?? null,
    error: run.error ?? null,
    turns: run.turns ?? 0,
    toolCalls: run.toolCalls ?? 0,
    wallMs: run.wallMs ?? 0,
    deterministic: {
      checks: (run.deterministic?.checks ?? []).map((check) => ({ id: check.id, pass: Boolean(check.pass) })),
    },
    judge: { score: typeof run.judge?.score === "number" ? run.judge.score : null },
    usage: sanitizeUsage(run.usage),
    threshold: run.threshold ?? null,
    approvalsAutoApproved: run.approvalsAutoApproved ?? 0,
    questionsRejected: run.questionsRejected ?? 0,
    settings: run.settings ?? null,
  };
}

export function buildSanitizedReport({ mode, version, provider, model, tasks, judge, guard, extra = {} }) {
  const report = {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    mode,
    version,
    provider,
    model: model ?? null,
    budget: guard ? guard.snapshot() : null,
    judge: judge
      ? {
          model: judge.model ?? null,
          urlConfigured: Boolean(judge.url),
          requested: judge.requested ?? true,
          skippedReason: judge.skippedReason ?? null,
        }
      : { requested: false, skippedReason: "not_configured" },
    tasks: {},
    ...extra,
  };
  for (const [taskId, entry] of Object.entries(tasks)) {
    report.tasks[taskId] = {
      kind: entry.kind,
      title: entry.title,
      runs: (entry.runs ?? []).map(sanitizeRun),
    };
  }
  return report;
}

export function writeReport(filePath, report) {
  mkdirSync(path.dirname(path.resolve(filePath)), { recursive: true });
  writeFileSync(path.resolve(filePath), `${JSON.stringify(report, null, 2)}\n`);
}

export function projectFullCost({
  pilotCostUsd,
  pilotTokens,
  pilotTaskWeight = 1,
  taskWeights = { "fix-slugify": 1, "fix-parse-range": 1.1, "review-search": 0.7, "long-chat": 4 },
  runsPerTask = 3,
  longChatMultiplier = 4,
  judgeCostPerTask = 0,
  longChatAllOnRuns = 3,
}) {
  const pilotWeight = Math.max(0.01, pilotTaskWeight);
  const unitUsd = (pilotCostUsd ?? 0) / pilotWeight;
  const unitTokens = (pilotTokens ?? 0) / pilotWeight;
  const weights = Object.values(taskWeights);
  const baseWeightSum = weights.reduce((total, value) => total + value, 0);
  const longChatWeight = taskWeights["long-chat"] ?? 1;
  const longChatRunWeight = longChatWeight * Math.max(1, longChatMultiplier);
  const perVersionWeight = (baseWeightSum - longChatWeight) * runsPerTask + longChatRunWeight * runsPerTask;
  const baselineWeight = perVersionWeight;
  const afterDefaultWeight = perVersionWeight;
  const longChatAllOnWeight = longChatRunWeight * longChatAllOnRuns;
  const totalWeight = baselineWeight + afterDefaultWeight + longChatAllOnWeight;
  const judgeCalls = Object.keys(taskWeights).length * 2 + 1;
  return {
    assumptions: {
      runsPerTask,
      longChatMultiplier,
      longChatAllOnRuns,
      taskWeights,
      pilotTaskWeight,
      judgeCostPerTask,
      judgeCalls,
      basis: "pilot actual cost/tokens scaled by task weight; replace with measured per-task cost after the full baseline",
    },
    baselineUsd: unitUsd * baselineWeight,
    afterDefaultUsd: unitUsd * afterDefaultWeight,
    longChatAllOnUsd: unitUsd * longChatAllOnWeight,
    judgeUsd: judgeCostPerTask * judgeCalls,
    projectedUsd: unitUsd * totalWeight + judgeCostPerTask * judgeCalls,
    projectedTokens: unitTokens * totalWeight,
    totalWeight,
    baselineWeight,
    afterDefaultWeight,
    longChatAllOnWeight,
  };
}
