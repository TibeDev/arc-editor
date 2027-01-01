import test from "node:test";
import assert from "node:assert/strict";

import { BudgetError, BudgetGuard, estimateCall, normalizeCaps, normalizePrices } from "../lib/budget.mjs";
import { bootstrapMeanCI, qualityGate, shuffleDeterministic } from "../lib/stats.mjs";
import { normalizeUsage } from "../lib/usage.mjs";
import { projectFullCost } from "../lib/report.mjs";

void test("caps require a positive USD cap and positive other caps", () => {
  assert.throws(() => normalizeCaps({ maxUsd: 0 }));
  assert.throws(() => normalizeCaps({ maxUsd: 1, maxTokens: 0 }));
  const caps = normalizeCaps({ maxUsd: 1 });
  assert.equal(caps.maxUsd, 1);
  assert.equal(caps.maxTurnsPerTask, 50);
});

void test("price normalization and conservative call estimate use worst cache price", () => {
  const prices = normalizePrices({ inputPerMtok: 2, outputPerMtok: 10, cacheWritePerMtok: 5 });
  assert.equal(prices.cacheReadPerMtok, 2);
  assert.equal(prices.cacheWritePerMtok, 5);
  const estimate = estimateCall({ inputTokens: 1000, maxOutputTokens: 100, prices });
  assert.equal(estimate.tokens, 1100);
  assert.ok(Math.abs(estimate.usd - (1000 * 5 + 100 * 10) / 1_000_000) < 1e-12);
});

void test("preflight fails closed without a price table for API USD cap", () => {
  const guard = new BudgetGuard({ maxUsd: 1 }, { billing: "api", prices: null });
  const result = guard.preflight({ inputTokens: 10, maxOutputTokens: 10 });
  assert.equal(result.ok, false);
  assert.equal(result.reason, "missing_price_table_for_usd_cap");
});

void test("usd cap blocks before crossing and records api spend", () => {
  const guard = new BudgetGuard({ maxUsd: 0.01 }, { billing: "api", prices: { inputPerMtok: 100, outputPerMtok: 100 } });
  const blocked = guard.preflight({ inputTokens: 1000, maxOutputTokens: 1000 });
  assert.equal(blocked.ok, false);
  assert.equal(blocked.reason, "usd_cap_preflight");
  const allowed = guard.preflight({ inputTokens: 10, maxOutputTokens: 10 });
  assert.equal(allowed.ok, true);
  guard.record({ tokens: 20, usd: 0.006 });
  assert.equal(guard.stopped, null);
  guard.record({ tokens: 20, usd: 0.006 });
  assert.equal(guard.stopped, "usd_cap_reached");
});

void test("subscription tracks tokens separately from USD", () => {
  const guard = new BudgetGuard({ maxUsd: 1, maxTokens: 1000 }, { billing: "subscription", prices: null });
  const preflight = guard.preflight({ inputTokens: 100, maxOutputTokens: 100 });
  assert.equal(preflight.ok, true);
  guard.record({ tokens: 150, usd: 0.75, billing: "subscription" });
  assert.equal(guard.spentUsd, 0);
  assert.equal(guard.reportedUsd, 0.75);
  assert.equal(guard.subscriptionTokens, 150);
});

void test("turn, output, and wall caps are checked", () => {
  const guard = new BudgetGuard(
    { maxUsd: 10, maxTokens: 10_000, maxTurnsPerTask: 2, maxOutputTokensPerTurn: 50, maxWallMsPerRun: 1000 },
    { billing: "subscription" },
  );
  guard.beginRun(1000);
  guard.startTurn();
  guard.record({ tokens: 10, outputTokens: 60, now: 1100 });
  assert.equal(guard.stopped, "output_token_cap_reached");

  const wall = new BudgetGuard({ maxUsd: 10, maxTokens: 10_000, maxWallMsPerRun: 1000 }, { billing: "subscription" });
  wall.beginRun(0);
  wall.check({ now: 1001 });
  assert.equal(wall.stopped, "wall_time_cap_reached");

  const turns = new BudgetGuard({ maxUsd: 10, maxTokens: 10_000, maxTurnsPerTask: 1 }, { billing: "subscription" });
  turns.startTurn();
  turns.beginTask();
  assert.equal(turns.turns, 0);
  turns.startTurn();
  assert.equal(turns.preflight({ inputTokens: 1, maxOutputTokens: 1 }).reason, "turn_cap_preflight");
});

void test("bootstrap CI is deterministic and shrinks around the mean", () => {
  const values = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
  const first = bootstrapMeanCI(values, { seed: "fixed" });
  const second = bootstrapMeanCI(values, { seed: "fixed" });
  assert.deepEqual(first, second);
  assert.ok(first.low < first.mean && first.mean < first.high);
  assert.ok(first.low > 0);
  const none = bootstrapMeanCI([]);
  assert.equal(none.n, 0);
  assert.equal(none.mean, null);
});

void test("shuffle is deterministic per seed and changes with seed", () => {
  const items = [1, 2, 3, 4, 5, 6, 7, 8];
  assert.deepEqual(shuffleDeterministic(items, "a"), shuffleDeterministic(items, "a"));
  assert.notDeepEqual(shuffleDeterministic(items, "a"), shuffleDeterministic(items, "b"));
});

function makeReport({ judgeScores, tokens, checkPass = true, cost = 1 }) {
  const runs = [];
  for (let index = 0; index < 3; index += 1) {
    runs.push({
      runIndex: index,
      deterministic: { checks: [{ id: "check:main", pass: checkPass }] },
      judge: { score: judgeScores[index] },
      usage: { billableTokens: tokens[index], reportedCostUsd: cost },
    });
  }
  return { tasks: { "fix-slugify": { runs } } };
}

void test("quality gate passes with equal quality and token savings", () => {
  const baseline = makeReport({ judgeScores: [3, 4, 3], tokens: [1000, 1100, 1050], cost: 1 });
  const candidate = makeReport({ judgeScores: [3, 4, 3], tokens: [800, 850, 820], cost: 0.8 });
  const result = qualityGate(baseline, candidate, { seed: "test", iterations: 2000 });
  assert.equal(result.qualityGate.deterministic, "pass");
  assert.equal(result.qualityGate.judge, "pass");
  assert.equal(result.qualityGate.overall, "pass");
  assert.equal(result.tokenFindings[0].win, true);
  assert.equal(result.costFindings[0].win, true);
});

void test("quality gate fails on deterministic regression even when judge is equal", () => {
  const baseline = makeReport({ judgeScores: [3, 4, 3], tokens: [1000, 1000, 1000] });
  const candidate = makeReport({ judgeScores: [3, 4, 3], tokens: [800, 800, 800], checkPass: false });
  const result = qualityGate(baseline, candidate, { seed: "test", iterations: 1000 });
  assert.equal(result.qualityGate.deterministic, "fail");
  assert.equal(result.qualityGate.overall, "fail");
});

void test("a check failing in both baseline and candidate is unproven, not a regression", () => {
  const baseline = makeReport({ judgeScores: [3, 3, 3], tokens: [1000, 1000, 1000], checkPass: false });
  const candidate = makeReport({ judgeScores: [3, 3, 3], tokens: [900, 900, 900], checkPass: false });
  const result = qualityGate(baseline, candidate, { seed: "test", iterations: 500 });
  assert.equal(result.qualityGate.deterministic, "unproven");
  assert.equal(result.deterministicFindings[0].verdict, "unproven");
});

void test("quality gate fails judge below non-inferiority margin and marks missing judge unproven", () => {
  const baseline = makeReport({ judgeScores: [4, 4, 5], tokens: [1000, 1000, 1000] });
  const worse = makeReport({ judgeScores: [2, 2, 3], tokens: [900, 900, 900] });
  const failed = qualityGate(baseline, worse, { seed: "test", iterations: 1000 });
  assert.equal(failed.qualityGate.judge, "fail");
  assert.equal(failed.qualityGate.overall, "fail");

  const missing = makeReport({ judgeScores: [null, null, null], tokens: [900, 900, 900] });
  const unproven = qualityGate(baseline, missing, { seed: "test", iterations: 1000 });
  assert.equal(unproven.qualityGate.judge, "unproven");
  assert.equal(unproven.qualityGate.overall, "unproven");
});

void test("token win requires 95% interval excluding zero", () => {
  const baseline = makeReport({ judgeScores: [3, 3, 3], tokens: [1000, 1001, 999] });
  const noisy = makeReport({ judgeScores: [3, 3, 3], tokens: [1000, 1200, 800] });
  const result = qualityGate(baseline, noisy, { seed: "test", iterations: 2000 });
  assert.equal(result.tokenFindings[0].win, false);
});

void test("usage summary keeps missing fields null and uses thread context fallback", () => {
  const samples = [
    { key: "a", totalTokens: 100, inputTokens: 60, outputTokens: 40, reportedCostUsd: 0.01, contextUsed: 100, contextSize: 1000 },
    { key: "b", totalTokens: 50, inputTokens: 30, outputTokens: 20, reportedCostUsd: null, contextUsed: 150, contextSize: 1000 },
  ];
  const summary = normalizeUsage(samples, [{ kind: "compaction", provider: "opencode", timestamp: "t" }], {
    thread: { contextUsage: { used: 200, size: 1000 } },
  });
  assert.equal(summary.totalTokens, 150);
  assert.equal(summary.billableTokens, 150);
  assert.equal(summary.cacheReadTokens, null);
  assert.ok(summary.notReportedFields.includes("cacheReadTokens"));
  assert.equal(summary.reportedCostUsd, 0.01);
  assert.equal(summary.costReported, true);
  assert.equal(summary.costComplete, false);
  assert.equal(summary.peakContextUsed, 200);
  assert.equal(summary.compactions, 1);
});

void test("full cost projection scales by task weight and runs", () => {
  const projection = projectFullCost({
    pilotCostUsd: 0.5,
    pilotTokens: 1000,
    taskWeights: { a: 1, "long-chat": 2 },
    runsPerTask: 3,
    longChatMultiplier: 2,
    longChatAllOnRuns: 3,
  });
  const longChatRunWeight = 4;
  const perVersion = 3 + longChatRunWeight * 3;
  assert.equal(projection.baselineWeight, perVersion);
  assert.equal(projection.afterDefaultWeight, perVersion);
  assert.equal(projection.longChatAllOnWeight, longChatRunWeight * 3);
  assert.ok(Math.abs(projection.projectedUsd - 0.5 * (perVersion * 2 + longChatRunWeight * 3)) < 1e-9);
  assert.ok(Math.abs(projection.projectedTokens - 1000 * (perVersion * 2 + longChatRunWeight * 3)) < 1e-9);
});

void test("budget errors carry a reason", () => {
  const error = new BudgetError("token_cap_preflight", { estimate: { tokens: 1 } });
  assert.equal(error.reason, "token_cap_preflight");
});
