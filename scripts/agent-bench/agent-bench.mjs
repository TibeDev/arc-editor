#!/usr/bin/env node
import { existsSync, mkdirSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";

import { BudgetError, BudgetGuard, normalizeCaps, normalizePrices } from "./lib/budget.mjs";
import { judgeTask } from "./lib/judge.mjs";
import { buildSanitizedReport, projectFullCost, writeReport } from "./lib/report.mjs";
import { ensureRunnerBinary, parseModelRef, runSingleRun } from "./lib/runner.mjs";
import { qualityGate } from "./lib/stats.mjs";
import { loadTasks, TASKS_DIR, validateTaskFixtures } from "./lib/tasks.mjs";

const root = path.resolve(import.meta.dirname, "../..");
const args = process.argv.slice(2);
const mode = args[0] && !args[0].startsWith("--") ? args[0] : "help";

function flag(name, fallback = undefined) {
  const index = args.indexOf(`--${name}`);
  if (index < 0) return fallback;
  const next = args[index + 1];
  if (next === undefined || next.startsWith("--")) return true;
  return next;
}

function numberFlag(name, fallback) {
  const value = flag(name, fallback);
  if (value === undefined || value === null || value === "") return fallback;
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) throw new Error(`--${name} must be a number`);
  return parsed;
}

function fail(message) {
  console.error(`agent-bench: ${message}`);
  process.exit(1);
}

function log(message) {
  console.log(`agent-bench: ${message}`);
}

const TASKS = loadTasks(TASKS_DIR);

function selectedTasks() {
  const filter = flag("task");
  if (typeof filter === "string" && filter) {
    const chosen = TASKS.filter((entry) => entry.task.id === filter);
    if (chosen.length === 0) throw new Error(`Unknown task: ${filter}`);
    return chosen;
  }
  return TASKS;
}

function normalizeJudgeUrl(value) {
  const trimmed = value.trim().replace(/\/+$/, "");
  return trimmed.endsWith("/chat/completions") ? trimmed : `${trimmed}/chat/completions`;
}

function buildJudgeConfig() {
  const skip = flag("no-judge", false) === true;
  if (skip) return null;
  const rawUrl = flag("judge-url", process.env.ARC_BENCH_JUDGE_URL);
  const model = flag("judge-model", process.env.ARC_BENCH_JUDGE_MODEL);
  const url = rawUrl ? normalizeJudgeUrl(String(rawUrl)) : rawUrl;
  const apiKeyEnv = flag("judge-api-key-env", "ARC_BENCH_JUDGE_API_KEY");
  const apiKey = process.env[apiKeyEnv] ?? "";
  if (!url || !model) return null;
  const prices = normalizePrices({
    inputPerMtok: numberFlag("judge-price-input", numberFlag("price-input", undefined)),
    outputPerMtok: numberFlag("judge-price-output", numberFlag("price-output", undefined)),
  });
  return {
    url,
    model,
    apiKey,
    prices,
    maxOutputTokens: numberFlag("judge-max-output-tokens", 4096),
  };
}

function commonRunOptions({ allowLive, pilot = false }) {
  if (!allowLive) fail("live runs require explicit approval: pass --allow-live with a positive --cap-usd");
  const caps = normalizeCaps({
    maxUsd: numberFlag("cap-usd", undefined),
    maxTokens: numberFlag("cap-tokens", 2_000_000),
    maxTurnsPerTask: numberFlag("max-turns", 50),
    maxOutputTokensPerTurn: numberFlag("max-output-tokens", 8192),
    maxWallMsPerRun: numberFlag("max-wall-min", 10) * 60_000,
  });
  if (pilot && caps.maxUsd > 1) fail("pilot cap must be $1 or less");
  const prices = normalizePrices({
    inputPerMtok: numberFlag("price-input", undefined),
    outputPerMtok: numberFlag("price-output", undefined),
    cacheReadPerMtok: numberFlag("price-cache-read", numberFlag("price-input", undefined)),
    cacheWritePerMtok: numberFlag("price-cache-write", numberFlag("price-input", undefined)),
  });
  const billing = flag("billing", "api") === "subscription" ? "subscription" : "api";
  const priorSpentUsd = numberFlag("prior-spent-usd", 0);
  const provider = String(flag("provider", "opencode-default"));
  const modelText = flag("model", "");
  const model = modelText ? parseModelRef(String(modelText)) : null;
  if (billing === "api" && (!Number.isFinite(prices.inputPerMtok) || !Number.isFinite(prices.outputPerMtok))) {
    fail("api billing requires --price-input and --price-output per million tokens for conservative pre-call USD caps");
  }
  return {
    caps,
    prices,
    billing,
    priorSpentUsd,
    provider,
    model,
    runs: numberFlag("runs", 3),
    seed: String(flag("seed", "arc-agent-bench")),
    iterations: numberFlag("iterations", 5000),
    pollMs: numberFlag("poll-ms", 250),
  };
}

function rawRootFor(label) {
  return path.join(String(flag("raw-dir", path.join(root, "test-results", "agent-bench", "raw"))), label);
}

function versionLabel(defaultLabel) {
  const supplied = flag("version", defaultLabel);
  return String(supplied);
}

async function runSuite({ tasks, options, guard, label, judgeConfig, variant = "default" }) {
  const rawRoot = rawRootFor(label);
  mkdirSync(rawRoot, { recursive: true });
  const results = { tasks: {}, rawByTask: {}, judgeUsage: null, complete: true, stopReason: null, failedTask: null };
  const stop = (reason, taskId = null) => {
    if (!results.stopReason) results.stopReason = reason;
    if (taskId) results.failedTask = taskId;
    results.complete = false;
  };
  for (const { task, taskDir } of tasks) {
    if (!results.complete) break;
    const entry = { kind: task.kind, title: task.title, runs: [] };
    const raws = [];
    for (let runIndex = 0; runIndex < options.runs; runIndex += 1) {
      if (guard.stopped) {
        stop(guard.stopped, task.id);
        break;
      }
      const runDir = path.join(rawRoot, task.id, `run-${runIndex}${variant === "default" ? "" : `-${variant}`}`);
      log(`run ${label} ${task.id} ${variant} ${runIndex + 1}/${options.runs}`);
      const { run, raw } = await runSingleRun({
        binary: options.binary,
        root,
        task,
        taskDir,
        runIndex,
        runDir,
        providerInstanceId: options.provider,
        model: options.model,
        options: { billing: options.billing },
        guard,
        pollMs: options.pollMs,
        variant,
      });
      entry.runs.push(run);
      raws.push({ ...raw, runIndex });
      if (guard.stopped) {
        log(`budget guard stopped after ${task.id} run ${runIndex}: ${guard.stopped}`);
        stop(guard.stopped, task.id);
        break;
      }
      if (run.status !== "completed") {
        const reason = run.error ?? run.stopReason ?? run.status;
        log(`run failed ${task.id} run ${runIndex}: status=${run.status} error=${reason}`);
        stop(`run_${run.status}:${reason}`, task.id);
        break;
      }
    }
    results.tasks[task.id] = entry;
    results.rawByTask[task.id] = raws;
    if (!results.complete) break;
    if (judgeConfig && raws.length > 0) {
      try {
        const judged = await judgeTask({
          task,
          results: raws,
          judge: judgeConfig,
          budget: guard,
          seed: `${options.seed}:${label}:${task.id}`,
        });
        for (const run of entry.runs) {
          const score = judged.scoresByRun[run.runIndex];
          if (typeof score === "number") run.judge.score = score;
        }
        results.judgeUsage = judged.usage;
        log(`judge ${task.id}: ${entry.runs.map((run) => run.judge.score ?? "?").join(",")}`);
      } catch (error) {
        if (error instanceof BudgetError) {
          log(`judge blocked by budget for ${task.id}: ${error.reason}`);
          guard.stopped ??= error.reason;
          stop(guard.stopped, task.id);
        } else {
          log(`judge failed for ${task.id}: ${error instanceof Error ? error.message : "judge error"}`);
          stop(`judge_failed`, task.id);
        }
      }
    }
  }
  return results;
}

function reportFor({ results, options, guard, label, judgeConfig, modeName, extra = {} }) {
  const report = buildSanitizedReport({
    mode: modeName,
    version: label,
    provider: options.provider,
    model: flag("model", null),
    tasks: results.tasks,
    judge: judgeConfig
      ? { model: judgeConfig.model, url: judgeConfig.url, requested: true }
      : { model: null, url: null, requested: false, skippedReason: "not_configured" },
    guard,
    extra,
  });
  return report;
}

function saveReport(report, defaultPath) {
  const out = String(flag("report", flag("out", defaultPath)));
  writeReport(out, report);
  log(`report written to ${path.relative(root, path.resolve(out))}`);
  return out;
}

function printPilotSummary(report, pilotTaskId, guard) {
  const taskRuns = Object.values(report.tasks).flatMap((entry) => entry.runs);
  const actualUsd = guard.reportedUsd;
  const actualTokens = guard.tokens;
  const projection = projectFullCost({
    pilotCostUsd: actualUsd || guard.spentUsd,
    pilotTokens: actualTokens,
    pilotTaskWeight: Number(flag("pilot-task-weight", 1)) || 1,
    judgeCostPerTask: Number(flag("judge-cost-per-task", 0)) || 0,
    longChatMultiplier: Number(flag("project-long-chat-multiplier", 4)),
  });
  log(`pilot actual: runs=${taskRuns.length} task=${pilotTaskId} tokens=${actualTokens} reportedUsd=${actualUsd} spentUsd=${guard.spentUsd}`);
  log(`projected full baseline + after-change: ~$${projection.projectedUsd.toFixed(2)} (baseline ~$${projection.baselineUsd.toFixed(2)}, after default ~$${projection.afterDefaultUsd.toFixed(2)}, long-chat all-on ~$${projection.longChatAllOnUsd.toFixed(2)}, judge ~$${projection.judgeUsd.toFixed(2)})`);
  log("show these numbers to the user and wait for explicit approval before running baseline or compare");
}

async function freeValidate() {
  if (TASKS.length === 0) fail("no tasks found");
  const fixtureFailures = validateTaskFixtures(TASKS);
  if (fixtureFailures.length) fail(`task fixture validation failed:\n${fixtureFailures.join("\n")}`);
  for (const { task } of TASKS) {
    if (task.check) {
      const scriptPath = path.join(TASKS_DIR, task.id, task.check.script);
      if (!existsSync(scriptPath)) fail(`${task.id}: check script missing`);
    }
  }
  const verify = readFileSync(path.join(root, "scripts", "verify.mjs"), "utf8");
  const pkg = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8"));
  const workflows = path.join(root, ".github", "workflows");
  const workflowText = existsSync(workflows)
    ? readdirSync(workflows).map((name) => readFileSync(path.join(workflows, name), "utf8")).join("\n")
    : "";
  if (verify.includes("agent-bench") || verify.includes("--agent-bench")) fail("verify.mjs must not invoke the benchmark runner");
  if (JSON.stringify(pkg.scripts).includes("--agent-bench")) fail("npm scripts must not invoke the benchmark runner");
  if (workflowText.includes("agent-bench")) fail("CI workflows must not invoke the benchmark runner");
  const cargo = readFileSync(path.join(root, "src-tauri", "Cargo.toml"), "utf8");
  if (!cargo.includes("agent-bench = []")) fail("agent-bench cargo feature is missing");
  const lib = readFileSync(path.join(root, "src-tauri", "src", "lib.rs"), "utf8");
  if (!lib.includes('feature = "agent-bench"')) fail("bench module is not gated by the agent-bench feature");
  const main = readFileSync(path.join(root, "src-tauri", "src", "main.rs"), "utf8");
  if (!main.includes('feature = "agent-bench"')) fail("bench entry point is not gated by the agent-bench feature");
  const packageScripts = Object.keys(pkg.scripts).filter((name) => name.startsWith("bench"));
  log(`validated ${TASKS.length} tasks (${TASKS.map((entry) => entry.task.id).join(", ")})`);
  log("fixture checks fail on the unfixed fixtures as expected");
  log("no verify/CI/npm-script path invokes live benchmark calls");
  if (packageScripts.length) log(`manual bench scripts: ${packageScripts.join(", ")}`);
}

async function commandValidate() {
  await freeValidate();
}

async function commandPilot() {
  const options = commonRunOptions({ allowLive: flag("allow-live", false) === true, pilot: true });
  const tasks = selectedTasks().slice(0, 1);
  if (tasks[0].task.id !== "fix-slugify" && !flag("task")) fail("pilot defaults to fix-slugify");
  const judgeConfig = buildJudgeConfig();
  if (judgeConfig && flag("no-judge", false) !== true) {
    log("judge configured; pilot judge calls count against the same cap");
  }
  options.binary = flag("runner", null) || (await ensureRunnerBinary({ root, skipBuild: flag("skip-build", false) === true, log }));
  options.runs = 1;
  const guard = new BudgetGuard(options.caps, { billing: options.billing, prices: options.prices, priorSpentUsd: options.priorSpentUsd });
  const results = await runSuite({ tasks, options, guard, label: "pilot", judgeConfig: judgeConfig && flag("no-judge", false) !== true ? judgeConfig : null });
  const report = reportFor({ results, options, guard, label: "pilot", judgeConfig, modeName: "pilot", extra: { complete: results.complete, stopReason: results.stopReason, failedTask: results.failedTask } });
  if (!results.complete) {
    const partial = path.join(root, "test-results", "agent-bench", "partial-pilot-report.json");
    writeReport(partial, report);
    log(`pilot incomplete: ${results.stopReason}`);
    log(`remaining USD cap: $${Math.max(0, options.caps.maxUsd - guard.spentUsd).toFixed(4)}; partial sanitized report: ${path.relative(root, partial)}`);
    process.exit(results.stopReason?.startsWith("run_") ? 2 : results.stopReason?.startsWith("judge_") ? 4 : 3);
  }
  saveReport(report, path.join(root, "test-results", "agent-bench", "pilot-report.json"));
  printPilotSummary(report, tasks[0].task.id, guard);
}

async function commandBaseline() {
  const options = commonRunOptions({ allowLive: flag("allow-live", false) === true });
  const tasks = selectedTasks();
  const judgeConfig = buildJudgeConfig();
  if (!judgeConfig && flag("no-judge", false) !== true) {
    fail("full baseline needs a configured judge (--judge-url and --judge-model) or an explicit --no-judge");
  }
  options.binary = flag("runner", null) || (await ensureRunnerBinary({ root, skipBuild: flag("skip-build", false) === true, log }));
  const guard = new BudgetGuard(options.caps, { billing: options.billing, prices: options.prices, priorSpentUsd: options.priorSpentUsd });
  const label = versionLabel("baseline");
  const results = await runSuite({ tasks, options, guard, label, judgeConfig });
  const report = reportFor({ results, options, guard, label, judgeConfig, modeName: "baseline", extra: { complete: results.complete, stopReason: results.stopReason, failedTask: results.failedTask } });
  if (!results.complete) {
    const partial = path.join(root, "test-results", "agent-bench", "partial-baseline-report.json");
    writeReport(partial, report);
    log(`baseline incomplete: ${results.stopReason}`);
    log(`remaining USD cap: $${Math.max(0, options.caps.maxUsd - guard.spentUsd).toFixed(4)}; partial sanitized report: ${path.relative(root, partial)}`);
    process.exit(results.stopReason?.startsWith("run_") ? 2 : results.stopReason?.startsWith("judge_") ? 4 : 3);
  }
  saveReport(report, path.join(root, "test-results", "agent-bench", "baseline-report.json"));
}

async function commandCompare() {
  const baselinePath = flag("baseline", "");
  if (!baselinePath) fail("compare requires --baseline <sanitized-baseline-report.json>");
  const baseline = JSON.parse(readFileSync(String(baselinePath), "utf8"));
  const options = commonRunOptions({ allowLive: flag("allow-live", false) === true });
  const tasks = selectedTasks();
  const judgeConfig = buildJudgeConfig();
  if (!judgeConfig && flag("no-judge", false) !== true) {
    fail("comparison needs a configured judge (--judge-url and --judge-model) or an explicit --no-judge");
  }
  options.binary = flag("runner", null) || (await ensureRunnerBinary({ root, skipBuild: flag("skip-build", false) === true, log }));
  const guard = new BudgetGuard(options.caps, { billing: options.billing, prices: options.prices, priorSpentUsd: options.priorSpentUsd });
  const label = versionLabel("after");
  const results = await runSuite({ tasks, options, guard, label, judgeConfig });
  const report = reportFor({ results, options, guard, label, judgeConfig, modeName: "after", extra: { complete: results.complete, stopReason: results.stopReason, failedTask: results.failedTask } });
  if (!results.complete) {
    const partial = path.join(root, "test-results", "agent-bench", "partial-after-report.json");
    writeReport(partial, report);
    log(`after-change suite incomplete: ${results.stopReason}`);
    log(`remaining USD cap: $${Math.max(0, options.caps.maxUsd - guard.spentUsd).toFixed(4)}; partial sanitized report: ${path.relative(root, partial)}`);
    process.exit(results.stopReason?.startsWith("run_") ? 2 : results.stopReason?.startsWith("judge_") ? 4 : 3);
  }
  const longChatTasks = tasks.filter((entry) => entry.task.kind === "long-chat");
  if (longChatTasks.length > 0 && flag("long-chat-all-on", true) !== false) {
    const allOnResults = await runSuite({
      tasks: longChatTasks,
      options: { ...options, runs: numberFlag("long-chat-all-on-runs", 3) },
      guard,
      label,
      judgeConfig,
      variant: "all-on",
    });
    report.longChatAllOn = buildSanitizedReport({
      mode: "all-on",
      version: label,
      provider: options.provider,
      model: flag("model", null),
      tasks: allOnResults.tasks,
      judge: judgeConfig ? { model: judgeConfig.model, url: judgeConfig.url, requested: true } : { model: null, url: null, requested: false, skippedReason: "not_configured" },
      guard,
    }).tasks;
    report.longChatAllOnSettings = Object.fromEntries(
      Object.entries(allOnResults.tasks).map(([taskId, entry]) => [taskId, entry.runs.map((run) => run.settings)]),
    );
    if (!allOnResults.complete) {
      report.complete = false;
      report.stopReason = allOnResults.stopReason;
      const partial = path.join(root, "test-results", "agent-bench", "partial-after-all-on-report.json");
      writeReport(partial, report);
      log(`long-chat all-on suite incomplete: ${allOnResults.stopReason}`);
      log(`remaining USD cap: $${Math.max(0, options.caps.maxUsd - guard.spentUsd).toFixed(4)}; partial sanitized report: ${path.relative(root, partial)}`);
      process.exit(allOnResults.stopReason?.startsWith("run_") ? 2 : allOnResults.stopReason?.startsWith("judge_") ? 4 : 3);
    }
  }
  report.complete = true;
  const comparison = qualityGate(baseline, report, { margin: 0.5, iterations: options.iterations, seed: options.seed });
  report.comparison = comparison;
  saveReport(report, path.join(root, "test-results", "agent-bench", "after-report.json"));
  log(`quality gate: deterministic=${comparison.qualityGate.deterministic} judge=${comparison.qualityGate.judge} overall=${comparison.qualityGate.overall}`);
  if (guard.stopped) log(`stopped by budget guard: ${guard.stopped}`);
}

async function main() {
  if (mode === "validate") return commandValidate();
  if (mode === "pilot") return commandPilot();
  if (mode === "baseline") return commandBaseline();
  if (mode === "compare") return commandCompare();
  if (mode === "help" || mode === "--help" || mode === "-h") {
    console.log(`Usage: node scripts/agent-bench/agent-bench.mjs <command> [flags]

Free:
  validate                         Validate task fixtures, hidden checks, and no-live-call invariants

Live (require explicit --allow-live and a positive --cap-usd; never run without approval):
  pilot   [--cap-usd 1]            One run of one tiny task to prove the runner and report real usage
  baseline --allow-live --cap-usd N [--judge-url URL --judge-model MODEL] [--price-input P --price-output P]
  compare --allow-live --cap-usd N --baseline FILE [--judge-url URL --judge-model MODEL]

Common flags:
  --provider <id>                  Provider instance (default opencode-default)
  --model <provider/model[#variant]>
  --billing api|subscription       Track USD separately from subscription tokens
  --cap-tokens N --max-turns N --max-output-tokens N --max-wall-min N
  --price-input P --price-output P --price-cache-read P --price-cache-write P  (per million tokens)
  --judge-url URL --judge-model MODEL --judge-api-key-env ARC_BENCH_JUDGE_API_KEY
  --prior-spent-usd N            Account prior baseline/judge spend against the same USD cap
  --task ID --runs N --report FILE --raw-dir DIR --runner FILE --skip-build --seed S`);
    return;
  }
  fail(`unknown command: ${mode}`);
}

try {
  await main();
} catch (error) {
  console.error(`agent-bench: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
}
