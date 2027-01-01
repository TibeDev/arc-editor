const TOKEN_FIELDS = [
  "inputTokens",
  "outputTokens",
  "reasoningTokens",
  "cacheReadTokens",
  "cacheWriteTokens",
  "totalTokens",
];

function sumField(samples, key) {
  const values = [];
  for (const sample of samples) {
    const value = sample?.[key];
    if (typeof value === "number" && Number.isFinite(value)) values.push(value);
  }
  if (values.length === 0) return null;
  return values.reduce((total, value) => total + value, 0);
}

export function normalizeUsage(samples = [], events = [], threadDetail = null) {
  const list = Array.isArray(samples) ? samples : [];
  const summary = {};
  for (const field of TOKEN_FIELDS) summary[field] = sumField(list, field);
  const present = TOKEN_FIELDS.filter((field) => summary[field] !== null);
  summary.reportedFields = present;
  summary.notReportedFields = TOKEN_FIELDS.filter((field) => !present.includes(field));
  const stepCount = list.filter((sample) => typeof sample?.totalTokens === "number" || typeof sample?.inputTokens === "number" || typeof sample?.outputTokens === "number").length;
  summary.billableTokens = summary.totalTokens;
  summary.providerSteps = stepCount;
  summary.turnRows = list.length;
  const costs = list
    .map((sample) => sample?.reportedCostUsd)
    .filter((value) => typeof value === "number" && Number.isFinite(value) && value >= 0);
  summary.reportedCostUsd = costs.length ? costs.reduce((total, value) => total + value, 0) : null;
  summary.costReported = costs.length > 0;
  summary.costComplete = list.length > 0 && costs.length === list.length;
  summary.reportedCostRows = costs.length;

  let contextUsedPeak = null;
  let contextSize = null;
  for (const sample of list) {
    if (typeof sample?.contextUsed === "number" && sample.contextUsed > 0) {
      contextUsedPeak = Math.max(contextUsedPeak ?? 0, sample.contextUsed);
    }
    if (typeof sample?.contextSize === "number" && sample.contextSize > 0) {
      contextSize = sample.contextSize;
    }
  }
  const threadUsage = threadDetail?.thread?.contextUsage;
  if (threadUsage && typeof threadUsage.used === "number") {
    contextUsedPeak = Math.max(contextUsedPeak ?? 0, threadUsage.used);
    if (typeof threadUsage.size === "number" && threadUsage.size > 0) contextSize = threadUsage.size;
  }
  summary.peakContextUsed = contextUsedPeak;
  summary.contextSize = contextSize;

  const compactionEvents = (events ?? []).filter((event) => event?.kind === "compaction");
  summary.compactions = compactionEvents.length;
  summary.events = (events ?? []).map((event) => ({
    kind: String(event.kind ?? "event"),
    provider: String(event.provider ?? ""),
    timestamp: String(event.timestamp ?? ""),
  }));
  return summary;
}

export function turnRows(samples = []) {
  return (samples ?? []).map((sample) => ({
    provider: sample.provider ?? "",
    key: sample.key ?? "",
    timestamp: sample.timestamp ?? "",
    inputTokens: sample.inputTokens ?? null,
    outputTokens: sample.outputTokens ?? null,
    reasoningTokens: sample.reasoningTokens ?? null,
    cacheReadTokens: sample.cacheReadTokens ?? null,
    cacheWriteTokens: sample.cacheWriteTokens ?? null,
    totalTokens: sample.totalTokens ?? null,
    contextUsed: sample.contextUsed ?? null,
    contextSize: sample.contextSize ?? null,
    reportedCostUsd: sample.reportedCostUsd ?? null,
  }));
}

export function addUsageSummaries(first, second) {
  const result = {};
  for (const field of TOKEN_FIELDS) {
    const a = first?.[field] ?? null;
    const b = second?.[field] ?? null;
    result[field] = a === null && b === null ? null : (a ?? 0) + (b ?? 0);
  }
  result.reportedCostUsd =
    first?.reportedCostUsd == null && second?.reportedCostUsd == null
      ? null
      : (first?.reportedCostUsd ?? 0) + (second?.reportedCostUsd ?? 0);
  result.peakContextUsed = Math.max(first?.peakContextUsed ?? 0, second?.peakContextUsed ?? 0) || null;
  result.contextSize = second?.contextSize ?? first?.contextSize ?? null;
  result.compactions = (first?.compactions ?? 0) + (second?.compactions ?? 0);
  result.providerSteps = (first?.providerSteps ?? 0) + (second?.providerSteps ?? 0);
  result.turnRows = (first?.turnRows ?? 0) + (second?.turnRows ?? 0);
  result.billableTokens = result.totalTokens;
  return result;
}
