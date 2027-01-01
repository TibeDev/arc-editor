function hashSeed(seed) {
  const text = String(seed ?? "arc-agent-bench");
  let hash = 2166136261;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export function createRandom(seed = "arc-agent-bench") {
  let state = hashSeed(seed);
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

export function shuffleDeterministic(values, seed = "arc-agent-bench") {
  const random = createRandom(seed);
  const copy = [...values];
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(random() * (index + 1));
    [copy[index], copy[swap]] = [copy[swap], copy[index]];
  }
  return copy;
}

function quantile(sorted, probability) {
  if (sorted.length === 0) return null;
  if (sorted.length === 1) return sorted[0];
  const position = (sorted.length - 1) * probability;
  const lower = Math.floor(position);
  const upper = Math.ceil(position);
  if (lower === upper) return sorted[lower];
  const weight = position - lower;
  return sorted[lower] * (1 - weight) + sorted[upper] * weight;
}

export function bootstrapMeanCI(values, { iterations = 5000, alpha = 0.05, seed = "arc-agent-bench" } = {}) {
  const numbers = values.filter((value) => typeof value === "number" && Number.isFinite(value));
  if (numbers.length === 0) return { n: 0, mean: null, low: null, high: null };
  const mean = numbers.reduce((total, value) => total + value, 0) / numbers.length;
  if (numbers.length === 1) return { n: 1, mean, low: mean, high: mean };
  const random = createRandom(seed);
  const means = [];
  for (let iteration = 0; iteration < iterations; iteration += 1) {
    let total = 0;
    for (let draw = 0; draw < numbers.length; draw += 1) {
      total += numbers[Math.floor(random() * numbers.length)];
    }
    means.push(total / numbers.length);
  }
  means.sort((a, b) => a - b);
  return {
    n: numbers.length,
    mean,
    low: quantile(means, alpha / 2),
    high: quantile(means, 1 - alpha / 2),
  };
}

export function pairedValues(baselineByKey, candidateByKey, selector) {
  const differences = [];
  const pairs = [];
  for (const [key, baseline] of baselineByKey.entries()) {
    const candidate = candidateByKey.get(key);
    if (!candidate) continue;
    const a = selector(baseline);
    const b = selector(candidate);
    if (typeof a !== "number" || typeof b !== "number" || !Number.isFinite(a) || !Number.isFinite(b)) continue;
    differences.push(b - a);
    pairs.push({ key, baseline: a, candidate: b });
  }
  return { differences, pairs };
}

export function scoreKey(taskId, runIndex) {
  return `${taskId}:${runIndex}`;
}

export function collectRunMap(report, taskId) {
  const map = new Map();
  const task = report?.tasks?.[taskId];
  if (!task) return map;
  for (const run of task.runs ?? []) map.set(`${taskId}:${run.runIndex}`, run);
  return map;
}

export function qualityGate(baseline, candidate, { margin = 0.5, iterations = 5000, seed = "arc-agent-bench" } = {}) {
  const taskIds = [...new Set([...Object.keys(baseline?.tasks ?? {}), ...Object.keys(candidate?.tasks ?? {})])].sort((a, b) => a.localeCompare(b));
  const deterministicFindings = [];
  const judgeFindings = [];
  const tokenFindings = [];
  const costFindings = [];
  const allJudgeDiffs = [];
  let deterministicPass = true;
  let deterministicUnproven = false;
  let judgePass = true;
  let judgeUnproven = false;
  let judgeRuns = 0;

  for (const taskId of taskIds) {
    const baselineRuns = baseline?.tasks?.[taskId]?.runs ?? [];
    const candidateRuns = candidate?.tasks?.[taskId]?.runs ?? [];
    if (baselineRuns.length === 0 || candidateRuns.length === 0) {
      deterministicUnproven = true;
      judgeUnproven = true;
      judgeFindings.push({ taskId, verdict: "unproven", reason: "missing_runs" });
      continue;
    }
    const checkIds = [...new Set([...baselineRuns, ...candidateRuns].flatMap((run) => (run.deterministic?.checks ?? []).map((check) => check.id)))].sort((a, b) => a.localeCompare(b));
    for (const checkId of checkIds) {
      const baselineChecks = baselineRuns.map((run) => (run.deterministic?.checks ?? []).find((check) => check.id === checkId));
      const candidateChecks = candidateRuns.map((run) => (run.deterministic?.checks ?? []).find((check) => check.id === checkId));
      const baselineKnown = baselineChecks.filter(Boolean);
      const candidateKnown = candidateChecks.filter(Boolean);
      if (baselineKnown.length === 0 || candidateKnown.length === 0) {
        deterministicUnproven = true;
        deterministicFindings.push({ taskId, checkId, verdict: "unproven", reason: "missing_check" });
        continue;
      }
      const baselinePass = baselineKnown.every((check) => check.pass);
      const candidatePassCount = candidateKnown.filter((check) => check.pass).length;
      const candidateAllPass = candidatePassCount === candidateKnown.length;
      if (baselinePass && !candidateAllPass) {
        deterministicPass = false;
        deterministicFindings.push({
          taskId,
          checkId,
          verdict: "fail",
          baselinePass: baselineKnown.length,
          candidatePass: candidatePassCount,
          candidateRuns: candidateKnown.length,
        });
      } else if (!baselinePass && candidateAllPass) {
        deterministicFindings.push({ taskId, checkId, verdict: "improved", baselinePass: baselineKnown.filter((check) => check.pass).length, candidatePass: candidateKnown.length });
      } else if (!baselinePass && !candidateAllPass) {
        deterministicUnproven = true;
        deterministicFindings.push({
          taskId,
          checkId,
          verdict: "unproven",
          reason: "baseline_also_failed",
          baselinePass: baselineKnown.filter((check) => check.pass).length,
          candidatePass: candidatePassCount,
        });
      }
    }

    const baselineMap = new Map(baselineRuns.map((run) => [`${taskId}:${run.runIndex}`, run]));
    const candidateMap = new Map(candidateRuns.map((run) => [`${taskId}:${run.runIndex}`, run]));
    const judge = pairedValues(baselineMap, candidateMap, (run) => run.judge?.score);
    if (judge.differences.length > 0) {
      judgeRuns += judge.differences.length;
      allJudgeDiffs.push(...judge.differences);
      const ci = bootstrapMeanCI(judge.differences, { iterations, seed: `${seed}:judge:${taskId}` });
      const verdict = ci.low >= -margin ? "pass" : "fail";
      if (verdict === "fail") judgePass = false;
      judgeFindings.push({ taskId, verdict, ci, margin, pairs: judge.differences.length });
    } else {
      judgeUnproven = true;
      judgeFindings.push({ taskId, verdict: "unproven", reason: "no_judge_scores" });
    }

    const tokens = pairedValues(baselineMap, candidateMap, (run) => run.usage?.billableTokens);
    if (tokens.differences.length > 0) {
      const savings = tokens.pairs.map((pair) => pair.baseline - pair.candidate);
      const ci = bootstrapMeanCI(savings, { iterations, seed: `${seed}:tokens:${taskId}` });
      tokenFindings.push({
        taskId,
        ci,
        win: ci.low > 0,
        pairs: savings.length,
        baselineTotal: tokens.pairs.reduce((total, pair) => total + pair.baseline, 0),
        candidateTotal: tokens.pairs.reduce((total, pair) => total + pair.candidate, 0),
      });
    }
    const costs = pairedValues(baselineMap, candidateMap, (run) => run.usage?.reportedCostUsd);
    if (costs.differences.length > 0) {
      const savings = costs.pairs.map((pair) => pair.baseline - pair.candidate);
      const ci = bootstrapMeanCI(savings, { iterations, seed: `${seed}:cost:${taskId}` });
      costFindings.push({
        taskId,
        ci,
        win: ci.low > 0,
        pairs: savings.length,
        baselineCostUsd: costs.pairs.reduce((total, pair) => total + pair.baseline, 0),
        candidateCostUsd: costs.pairs.reduce((total, pair) => total + pair.candidate, 0),
      });
    }
  }

  let overallJudge = { verdict: "unproven", ci: null };
  if (judgeRuns > 0) {
    const ci = bootstrapMeanCI(allJudgeDiffs, { iterations, seed: `${seed}:judge:overall` });
    const verdict = ci.low >= -margin ? "pass" : "fail";
    overallJudge = { verdict, ci };
    if (verdict === "fail") judgePass = false;
  }
  const judgeVerdict = judgeRuns === 0 || judgeUnproven ? "unproven" : judgePass ? "pass" : "fail";
  const deterministicVerdict = deterministicUnproven && deterministicPass ? "unproven" : deterministicPass ? "pass" : "fail";
  const overall = deterministicVerdict !== "pass" || judgeVerdict !== "pass" ? (deterministicVerdict === "fail" || judgeVerdict === "fail" ? "fail" : "unproven") : "pass";
  return {
    margin,
    qualityGate: {
      deterministic: deterministicVerdict,
      judge: judgeVerdict,
      overall,
    },
    deterministicFindings,
    judgeFindings,
    overallJudge,
    tokenFindings,
    costFindings,
  };
}
