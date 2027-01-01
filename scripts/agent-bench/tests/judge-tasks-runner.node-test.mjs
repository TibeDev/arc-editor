import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import { BudgetGuard } from "../lib/budget.mjs";
import { buildJudgePrompt, judgeTask } from "../lib/judge.mjs";
import { parseModelRef, UsageTracker, runSingleRun } from "../lib/runner.mjs";
import { loadTasks, prepareFixture, runDeterministicChecks, validateTaskFixtures } from "../lib/tasks.mjs";

const TASKS = loadTasks();

function taskEntry(id) {
  return TASKS.find((entry) => entry.task.id === id);
}

void test("model reference parser handles provider, model, and variant", () => {
  assert.deepEqual(parseModelRef("anthropic/claude-sonnet-5"), { providerID: "anthropic", modelID: "claude-sonnet-5" });
  assert.deepEqual(parseModelRef("openai/gpt-5#high"), { providerID: "openai", modelID: "gpt-5", variant: "high" });
  assert.equal(parseModelRef(""), null);
  assert.throws(() => parseModelRef("missing-slash"));
});

void test("tasks load with two coding checks, one rubric-only review, and one long-chat", () => {
  assert.deepEqual(
    TASKS.map((entry) => entry.task.kind).sort((a, b) => a.localeCompare(b)),
    ["coding", "coding", "long-chat", "review"],
  );
  assert.deepEqual(validateTaskFixtures(TASKS), []);
  const review = taskEntry("review-search").task;
  assert.equal(review.check, undefined);
  assert.ok(review.rubric.criteria);
});

void test("hidden fixture checks do not live inside the fixture and catch the bug", () => {
  const entry = taskEntry("fix-slugify");
  const tempRoot = mkdtempSync(path.join(os.tmpdir(), "arc-bench-check-"));
  try {
    const workspace = prepareFixture({ taskDir: entry.taskDir, destination: path.join(tempRoot, "fixture") });
    assert.throws(() => readFileSync(path.join(workspace, "checks/check.mjs")));
    const resultPath = path.join(tempRoot, "result.json");
    writeFileSync(resultPath, JSON.stringify({ finalAnswer: "" }));
    const failing = runDeterministicChecks({ task: entry.task, taskDir: entry.taskDir, workspace, resultPath });
    assert.ok(failing.checks.some((check) => !check.pass));

    writeFileSync(
      path.join(workspace, "src/slugify.js"),
      'export function slugify(value) {\n  return String(value).toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");\n}\n',
    );
    const passing = runDeterministicChecks({ task: entry.task, taskDir: entry.taskDir, workspace, resultPath });
    assert.ok(passing.checks.every((check) => check.pass));
  } finally {
    rmSync(tempRoot, { recursive: true, force: true });
  }
});

void test("long-chat hidden check requires the middle fact", () => {
  const entry = taskEntry("long-chat");
  const tempRoot = mkdtempSync(path.join(os.tmpdir(), "arc-bench-long-"));
  try {
    const workspace = prepareFixture({ taskDir: entry.taskDir, destination: path.join(tempRoot, "fixture") });
    const resultPath = path.join(tempRoot, "result.json");
    writeFileSync(resultPath, JSON.stringify({ finalAnswer: "The code is AMBER-ORBIT-47." }));
    const passing = runDeterministicChecks({ task: entry.task, taskDir: entry.taskDir, workspace, resultPath });
    assert.ok(passing.checks.every((check) => check.pass));
    writeFileSync(resultPath, JSON.stringify({ finalAnswer: "No idea." }));
    const failing = runDeterministicChecks({ task: entry.task, taskDir: entry.taskDir, workspace, resultPath });
    assert.ok(failing.checks.some((check) => !check.pass));
  } finally {
    rmSync(tempRoot, { recursive: true, force: true });
  }
});

void test("judge prompt is blind to versions and randomizes result order", () => {
  const entry = taskEntry("review-search");
  const results = [
    { runIndex: 0, finalAnswer: "first answer", diff: "" },
    { runIndex: 1, finalAnswer: "second answer", diff: "" },
    { runIndex: 2, finalAnswer: "third answer", diff: "" },
  ];
  const first = buildJudgePrompt({ task: entry.task, results, seed: "seed-a" });
  const repeat = buildJudgePrompt({ task: entry.task, results, seed: "seed-a" });
  const other = buildJudgePrompt({ task: entry.task, results, seed: "seed-b" });
  assert.deepEqual(first, repeat);
  assert.deepEqual(first.entries.map((item) => item.runIndex).sort((a, b) => a - b), [0, 1, 2]);
  assert.ok(!first.system.includes("baseline"));
  assert.ok(!first.user.includes("baseline"));
  assert.ok(!first.user.toLowerCase().includes("candidate version"));
  assert.ok(first.user.includes("Result A:"));
  const orders = new Set();
  for (const seed of ["a", "b", "c", "d", "e", "f"]) {
    orders.add(buildJudgePrompt({ task: entry.task, results, seed }).entries.map((item) => item.runIndex).join(","));
  }
  assert.ok(orders.size > 1);
  void other;
});

void test("judge calls a fake HTTP endpoint, honors budget, and maps shuffled scores", async () => {
  const entry = taskEntry("review-search");
  let receivedBody = null;
  const server = createServer((request, response) => {
    let body = "";
    request.on("data", (chunk) => (body += chunk));
    request.on("end", () => {
      receivedBody = JSON.parse(body);
      const content = receivedBody.messages[1].content;
      const labels = [...content.matchAll(/Result ([A-Z]+):/g)].map((match) => match[1]);
      const scores = {};
      labels.forEach((label, index) => {
        scores[label] = 1 + (index % 5);
      });
      response.writeHead(200, { "Content-Type": "application/json" });
      response.end(
        JSON.stringify({
          choices: [{ message: { content: JSON.stringify({ scores }) } }],
          usage: { prompt_tokens: 120, completion_tokens: 12 },
        }),
      );
    });
  });
  await new Promise((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });
  const { port } = server.address();
  try {
    const guard = new BudgetGuard(
      { maxUsd: 1, maxTokens: 10_000 },
      { billing: "subscription" },
    );
    const result = await judgeTask({
      task: entry.task,
      results: [
        { runIndex: 0, finalAnswer: "zero", diff: "" },
        { runIndex: 1, finalAnswer: "one", diff: "" },
        { runIndex: 2, finalAnswer: "two", diff: "" },
      ],
      judge: {
        url: `http://127.0.0.1:${port}/v1/chat/completions`,
        model: "judge-model",
        maxOutputTokens: 200,
      },
      budget: guard,
      seed: "judge-test",
    });
    assert.ok(receivedBody);
    assert.equal(receivedBody.model, "judge-model");
    assert.equal(receivedBody.messages[0].role, "system");
    assert.ok(receivedBody.messages[1].content.includes("Result A:"));
    assert.equal(Object.keys(result.scoresByRun).length, 3);
    for (const score of Object.values(result.scoresByRun)) assert.ok(score >= 1 && score <= 5);
    assert.equal(guard.tokens, 132);
    assert.equal(guard.subscriptionTokens, 132);
    assert.equal(guard.stopped, null);
  } finally {
    server.close();
  }
});

void test("judge preflight blocks before crossing the cap", async () => {
  const entry = taskEntry("review-search");
  const guard = new BudgetGuard({ maxUsd: 0.000001, maxTokens: 100 }, { billing: "api", prices: { inputPerMtok: 1, outputPerMtok: 1 } });
  await assert.rejects(
    () =>
      judgeTask({
        task: entry.task,
        results: [{ runIndex: 0, finalAnswer: "answer", diff: "" }],
        judge: { url: "http://127.0.0.1:1/never", model: "m", maxOutputTokens: 100 },
        budget: guard,
        fetchImpl: async () => {
          throw new Error("must not be called");
        },
      }),
    (error) => error.reason === "usd_cap_preflight" || error.reason === "token_cap_preflight",
  );
});

void test("usage tracker deduplicates cumulative updates without double counting", () => {
  const tracker = new UsageTracker();
  const first = tracker.update({
    samples: [
      { key: "a", inputTokens: 100, outputTokens: 10, totalTokens: 110, reportedCostUsd: 0.01 },
      { key: "b", inputTokens: 50, outputTokens: 5, totalTokens: 55, reportedCostUsd: 0.005 },
    ],
  });
  assert.equal(first.tokens, 165);
  assert.equal(first.usd, 0.015);
  const repeated = tracker.update({
    samples: [
      { key: "a", inputTokens: 100, outputTokens: 10, totalTokens: 110, reportedCostUsd: 0.01 },
      { key: "b", inputTokens: 50, outputTokens: 5, totalTokens: 55, reportedCostUsd: 0.005 },
    ],
  });
  assert.equal(repeated.tokens, 0);
  const grown = tracker.update({
    samples: [
      { key: "a", inputTokens: 100, outputTokens: 30, totalTokens: 130, reportedCostUsd: 0.01 },
      { key: "b", inputTokens: 50, outputTokens: 5, totalTokens: 55, reportedCostUsd: 0.005 },
    ],
  });
  assert.equal(grown.tokens, 20);
  assert.equal(grown.outputTokens, 20);
  assert.equal(grown.usd, 0);
});

function fakeClient({ approval = false } = {}) {
  const state = { calls: [], interrupted: false };
  let opened = 0;
  const client = {
    async call(cmd, params = {}) {
      state.calls.push({ cmd, params });
      if (cmd === "hello") return { capabilities: [] };
      if (cmd === "project_add") return { id: "project-1", path: params.path };
      if (cmd === "provider_start") return { running: true };
      if (cmd === "thread_create") return { id: "thread-1" };
      if (cmd === "thread_send") return { runId: "run-1" };
      if (cmd === "thread_interrupt") {
        state.interrupted = true;
        return {};
      }
      if (cmd === "usage") {
        if (opened === 0) return { samples: [], events: [] };
        return {
          samples: [
            {
              provider: "opencode",
              key: "sample-1",
              session: "s",
              timestamp: "t",
              inputTokens: 60,
              outputTokens: 40,
              totalTokens: 6000,
              reportedCostUsd: 0.001,
            },
          ],
          events: [],
        };
      }
      if (cmd === "thread_open") {
        opened += 1;
        if (opened === 1) {
          return {
            thread: { id: "thread-1" },
            runs: [{ id: "run-1", status: "running" }],
            items: [],
            approvals: approval ? [{ id: "approval-1", decision: null }] : [],
            questions: [],
          };
        }
        return {
          thread: { id: "thread-1", contextUsage: { used: 100, size: 1000 } },
          runs: [{ id: "run-1", status: state.interrupted ? "stopped" : "completed" }],
          items: [
            { id: "u1", kind: "user", text: "prompt" },
            { id: "t1", kind: "tool", name: "Read", status: "success" },
            { id: "a1", kind: "assistant", text: "Done." },
          ],
          approvals: [],
          questions: [],
        };
      }
      if (cmd === "shutdown") return {};
      return {};
    },
  };
  return { client, state };
}

void test("single run auto-approves approvals, records usage, and stops on token cap", async () => {
  const entry = taskEntry("review-search");
  const tempRoot = mkdtempSync(path.join(os.tmpdir(), "arc-bench-run-"));
  try {
    const harness = fakeClient({ approval: true });
    const guard = new BudgetGuard(
      { maxUsd: 1, maxTokens: 5000, maxTurnsPerTask: 4, maxOutputTokensPerTurn: 1000, maxWallMsPerRun: 60_000 },
      { billing: "api", prices: { inputPerMtok: 1, outputPerMtok: 1 } },
    );
    const { run, raw } = await runSingleRun({
      binary: "unused",
      root: process.cwd(),
      task: entry.task,
      taskDir: entry.taskDir,
      runIndex: 0,
      runDir: path.join(tempRoot, "run"),
      guard,
      options: { billing: "api" },
      pollMs: 0,
      sleep: async () => {},
      now: (() => {
        let time = 1000;
        return () => (time += 10);
      })(),
      client: harness.client,
    });
    assert.equal(raw.finalAnswer, "Done.");
    assert.equal(run.toolCalls, 1);
    assert.equal(run.approvalsAutoApproved, 1);
    assert.equal(guard.tokens, 6000);
    assert.equal(guard.stopped, "token_cap_reached");
    assert.equal(run.stopReason, "token_cap_reached");
    assert.equal(harness.state.interrupted, true);
    assert.ok(harness.state.calls.some((call) => call.cmd === "approval_respond" && call.params.decision === "once"));
  } finally {
    rmSync(tempRoot, { recursive: true, force: true });
  }
});

void test("single run preflight blocks a call before sending when cap would be crossed", async () => {
  const entry = taskEntry("review-search");
  const tempRoot = mkdtempSync(path.join(os.tmpdir(), "arc-bench-preflight-"));
  try {
    const harness = fakeClient(entry.task);
    const guard = new BudgetGuard(
      { maxUsd: 0.000001, maxTokens: 100_000, maxTurnsPerTask: 4, maxOutputTokensPerTurn: 8192, maxWallMsPerRun: 60_000 },
      { billing: "api", prices: { inputPerMtok: 10, outputPerMtok: 10 } },
    );
    const { run } = await runSingleRun({
      binary: "unused",
      root: process.cwd(),
      task: entry.task,
      taskDir: entry.taskDir,
      runIndex: 0,
      runDir: path.join(tempRoot, "run"),
      guard,
      options: { billing: "api" },
      pollMs: 0,
      sleep: async () => {},
      client: harness.client,
    });
    assert.equal(run.turns, 0);
    assert.equal(run.stopReason, "usd_cap_preflight");
    assert.ok(!harness.state.calls.some((call) => call.cmd === "thread_send"));
  } finally {
    rmSync(tempRoot, { recursive: true, force: true });
  }
});
