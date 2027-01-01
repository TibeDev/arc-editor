import { spawn } from "node:child_process";
import { createWriteStream, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { createInterface } from "node:readline";

import { estimateUsageCost } from "./budget.mjs";
import { normalizeUsage, turnRows } from "./usage.mjs";
import { prepareFixture, runDeterministicChecks, workspaceDiff } from "./tasks.mjs";

const TERMINAL_RUN_STATUSES = new Set(["completed", "failed", "stopped"]);

export function parseModelRef(text) {
  if (!text) return null;
  const hashIndex = text.indexOf("#");
  const variant = hashIndex >= 0 ? text.slice(hashIndex + 1) : undefined;
  const base = hashIndex >= 0 ? text.slice(0, hashIndex) : text;
  const slash = base.indexOf("/");
  if (slash <= 0 || slash === base.length - 1) throw new Error(`Model must be provider/model[#variant], got ${text}`);
  const model = { providerID: base.slice(0, slash), modelID: base.slice(slash + 1) };
  if (variant) model.variant = variant;
  return model;
}

export class RunnerClient {
  constructor(child, { stderrPath = null } = {}) {
    this.child = child;
    this.nextId = 1;
    this.pending = new Map();
    this.closed = false;
    this.stderr = "";
    if (stderrPath) {
      mkdirSync(path.dirname(stderrPath), { recursive: true });
      this.stderrStream = createWriteStream(stderrPath);
    }
    child.stderr.on("data", (chunk) => {
      const text = chunk.toString();
      this.stderr = (this.stderr + text).slice(-64 * 1024);
      this.stderrStream?.write(text);
    });
    const lines = createInterface({ input: child.stdout });
    lines.on("line", (line) => this.onLine(line));
    child.on("exit", (code, signal) => {
      this.closed = true;
      for (const [id, pending] of this.pending) {
        clearTimeout(pending.timer);
        pending.reject(new Error(`bench runner exited (code=${code ?? "null"}, signal=${signal ?? "null"}) while waiting for ${id}`));
      }
      this.pending.clear();
    });
  }

  onLine(line) {
    const trimmed = line.trim();
    if (!trimmed) return;
    let message;
    try {
      message = JSON.parse(trimmed);
    } catch {
      return;
    }
    const key = JSON.stringify(message.id ?? null);
    const pending = this.pending.get(key);
    if (!pending) return;
    clearTimeout(pending.timer);
    this.pending.delete(key);
    if (message.ok) pending.resolve(message.result);
    else pending.reject(new Error(message.error ?? "bench runner command failed"));
  }

  call(cmd, params = {}, { timeoutMs = 600_000 } = {}) {
    if (this.closed) return Promise.reject(new Error("bench runner is closed"));
    const id = `req-${this.nextId}`;
    this.nextId += 1;
    const payload = { id, cmd, params };
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(JSON.stringify(id));
        reject(new Error(`bench runner command ${cmd} timed out after ${timeoutMs} ms`));
      }, timeoutMs);
      timer.unref?.();
      this.pending.set(JSON.stringify(id), { resolve, reject, timer });
      this.child.stdin.write(`${JSON.stringify(payload)}\n`);
    });
  }

  async close() {
    if (this.closed) return;
    try {
      await this.call("shutdown", {}, { timeoutMs: 5000 });
    } catch {
      // shutdown is best-effort; the process is terminated below.
    }
    await new Promise((resolve) => {
      if (this.closed) {
        resolve();
        return;
      }
      const timer = setTimeout(() => {
        if (!this.closed) this.child.kill("SIGKILL");
        resolve();
      }, 3000);
      this.child.once("exit", () => {
        clearTimeout(timer);
        resolve();
      });
    });
    const timer = setTimeout(() => {
      if (!this.closed) this.child.kill("SIGKILL");
    }, 1000);
    timer.unref?.();
    this.stderrStream?.end();
  }
}

export function spawnRunner({ binary, dataDir, cwd, env = {}, stderrPath, extraArgs = ["--agent-bench"] }) {
  const child = spawn(binary, extraArgs, {
    cwd,
    env: {
      ...process.env,
      ...env,
      ARC_AGENT_BENCH_DATA: dataDir,
    },
    stdio: ["pipe", "pipe", "pipe"],
  });
  child.stdin.on("error", () => {});
  return new RunnerClient(child, { stderrPath });
}

export async function ensureRunnerBinary({ root, skipBuild = false, log = () => {} }) {
  const exe = process.platform === "win32" ? "arc.exe" : "arc";
  const binary = path.join(root, "src-tauri", "target", "debug", exe);
  if (skipBuild) {
    if (!existsSync(binary)) throw new Error(`bench runner binary missing: ${binary}`);
    return binary;
  }
  log("building debug bench runner (cargo build --bin arc --features agent-bench)...");
  await new Promise((resolve, reject) => {
    const child = spawn("cargo", ["build", "--manifest-path", path.join(root, "src-tauri", "Cargo.toml"), "--bin", "arc", "--features", "agent-bench"], {
      cwd: root,
      stdio: ["ignore", "inherit", "pipe"],
    });
    let stderr = "";
    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString();
      if (stderr.length > 8192) stderr = stderr.slice(-8192);
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`cargo build failed (${code}): ${stderr.split("\n").slice(-8).join("\n")}`));
    });
  });
  return binary;
}

export class UsageTracker {
  constructor() {
    this.byKey = new Map();
    this.events = [];
    this.samples = [];
  }

  update(snapshot) {
    const delta = {
      tokens: 0,
      inputTokens: 0,
      outputTokens: 0,
      reasoningTokens: 0,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      usd: 0,
      usdReported: false,
    };
    const applyDelta = (previous, next) => {
      const changes = {
        inputTokens: 0,
        outputTokens: 0,
        reasoningTokens: 0,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
        totalTokens: 0,
      };
      for (const field of Object.keys(changes)) {
        const before = typeof previous?.[field] === "number" ? previous[field] : 0;
        const after = typeof next?.[field] === "number" ? next[field] : 0;
        changes[field] = Math.max(0, after - before);
      }
      let total = changes.totalTokens;
      if (total === 0) {
        total =
          changes.inputTokens +
          changes.outputTokens +
          changes.reasoningTokens +
          changes.cacheReadTokens +
          changes.cacheWriteTokens;
      }
      delta.tokens += total;
      delta.inputTokens += changes.inputTokens;
      delta.outputTokens += changes.outputTokens;
      delta.reasoningTokens += changes.reasoningTokens;
      delta.cacheReadTokens += changes.cacheReadTokens;
      delta.cacheWriteTokens += changes.cacheWriteTokens;
      const beforeCost = typeof previous?.reportedCostUsd === "number" ? previous.reportedCostUsd : 0;
      const afterCost = typeof next?.reportedCostUsd === "number" ? next.reportedCostUsd : null;
      if (afterCost !== null && afterCost >= beforeCost) {
        const change = afterCost - beforeCost;
        if (change > 0) {
          delta.usd += change;
          delta.usdReported = true;
        }
      }
    };

    for (const sample of snapshot.samples ?? []) {
      if (!sample || typeof sample !== "object") continue;
      const key = sample.key || JSON.stringify(sample);
      const previous = this.byKey.get(key);
      if (!previous) {
        applyDelta(null, sample);
        this.byKey.set(key, sample);
      } else if (JSON.stringify(previous) !== JSON.stringify(sample)) {
        applyDelta(previous, sample);
        this.byKey.set(key, sample);
      }
    }
    this.events = Array.isArray(snapshot.events) ? snapshot.events : [];
    this.samples = [...this.byKey.values()];
    return delta;
  }

  get sampleList() {
    return [...this.byKey.values()];
  }

  summary(threadDetail = null) {
    return normalizeUsage(this.sampleList, this.events, threadDetail);
  }

  rows() {
    return turnRows(this.sampleList);
  }
}

function contextSnapshot(detail) {
  const usage = detail?.thread?.contextUsage;
  if (!usage || typeof usage.used !== "number") return { used: null, size: null };
  return { used: usage.used, size: typeof usage.size === "number" && usage.size > 0 ? usage.size : null };
}

function lastAssistantAnswer(detail) {
  const items = detail?.items ?? [];
  for (let index = items.length - 1; index >= 0; index -= 1) {
    const item = items[index];
    if (item.kind === "assistant" && typeof item.text === "string" && item.text.trim()) return item.text.trim();
  }
  return "";
}

function countToolCalls(detail) {
  const ids = new Set();
  for (const item of detail?.items ?? []) {
    if (item.kind === "tool") ids.add(item.id);
  }
  return ids.size;
}

async function handlePendingWork(client, detail, state, now) {
  for (const approval of detail?.approvals ?? []) {
    if (approval.decision) continue;
    if (state.approvals.has(approval.id)) continue;
    state.approvals.add(approval.id);
    try {
      await client.call("approval_respond", { approvalId: approval.id, decision: "once" });
      state.approvalsAutoApproved += 1;
    } catch {
      // leave in attempted set so poll does not spin on the same approval
    }
  }
  for (const question of detail?.questions ?? []) {
    if (question.status !== "pending") continue;
    if (state.questions.has(question.id)) continue;
    state.questions.add(question.id);
    try {
      await client.call("question_reject", { questionId: question.id });
      state.questionsRejected += 1;
    } catch {
      // keep single attempt
    }
  }
  void now;
}

function conservativeDeltaUsd(guard, delta) {
  const reported = delta.usdReported ? delta.usd : null;
  const estimated = estimateUsageCost(delta, guard.prices);
  if (reported === null && estimated === null) return null;
  return Math.max(reported ?? 0, estimated ?? 0);
}

async function pollRun({
  client,
  threadId,
  runId,
  guard,
  tracker,
  billing,
  now,
  sleep,
  pollMs,
  pendingState,
}) {
  let interrupted = false;
  let stopReason = null;
  let interruptAt = 0;
  for (;;) {
    const detail = await client.call("thread_open", { threadId });
    await handlePendingWork(client, detail, pendingState, now());
    const snapshot = await client.call("usage");
    const delta = tracker.update(snapshot);
    const deltaUsd = conservativeDeltaUsd(guard, delta);
    if (delta.tokens > 0 || deltaUsd !== null) {
      guard.record({
        tokens: delta.tokens,
        outputTokens: delta.outputTokens,
        usd: deltaUsd,
        billing,
        now: now(),
      });
    } else {
      guard.check({ now: now() });
    }
    const run = (detail.runs ?? []).find((entry) => entry.id === runId);
    const status = run?.status ?? null;
    if (guard.stopped && !interrupted) {
      interrupted = true;
      stopReason = guard.stopped;
      interruptAt = now();
      try {
        await client.call("thread_interrupt", { threadId });
      } catch {
        // the run may have finished between poll and interrupt
      }
    }
    if (status && TERMINAL_RUN_STATUSES.has(status)) {
      const finalDetail = await client.call("thread_open", { threadId });
      const finalSnapshot = await client.call("usage");
      const finalDelta = tracker.update(finalSnapshot);
      const finalUsd = conservativeDeltaUsd(guard, finalDelta);
      if (finalDelta.tokens > 0 || finalUsd !== null) {
        guard.record({
          tokens: finalDelta.tokens,
          outputTokens: finalDelta.outputTokens,
          usd: finalUsd,
          billing,
          now: now(),
        });
      }
      return { detail: finalDetail, status, run, stoppedReason: stopReason ?? guard.stopped };
    }
    if (interrupted && now() - interruptAt > 30_000) {
      return {
        detail,
        status: status ?? "stopped",
        run,
        stoppedReason: stopReason ?? guard.stopped ?? "interrupt_timeout",
      };
    }
    await sleep(pollMs);
  }
}

async function sendAndWait({
  client,
  threadId,
  text,
  model,
  guard,
  tracker,
  billing,
  now,
  sleep,
  pollMs,
  pendingState,
  inputEstimate,
}) {
  const preflight = guard.preflight({
    inputTokens: inputEstimate,
    maxOutputTokens: guard.caps.maxOutputTokensPerTurn,
    now: now(),
  });
  if (!preflight.ok) {
    return { sent: false, reason: preflight.reason, detail: null };
  }
  guard.startTurn();
  const response = await client.call("thread_send", { threadId, text, model });
  const runId = response.runId;
  const waited = await pollRun({
    client,
    threadId,
    runId,
    guard,
    tracker,
    billing,
    now,
    sleep,
    pollMs,
    pendingState,
  });
  return { sent: true, runId, ...waited };
}

async function tryOptionalCommand(client, cmd, params) {
  try {
    await client.call(cmd, params);
    return true;
  } catch {
    return false;
  }
}

const ALL_ON_PREFS = {
  leanInstructions: true,
  contextAttachments: true,
  workspaceTool: true,
  tokenReport: true,
  idleCompaction: true,
  freshMode: "auto",
  freshThreshold: 80,
  freshCap: 5,
  tools: [],
  outputCompressor: "",
  outputWrapper: false,
  toolAutoUpdate: true,
  sideTaskModel: "",
};

export async function runSingleRun({
  binary,
  root,
  task,
  taskDir,
  runIndex,
  runDir,
  providerInstanceId = "opencode-default",
  model = null,
  permissionMode = undefined,
  options = {},
  guard,
  now = () => Date.now(),
  sleep = (ms) => new Promise((resolve) => {
    setTimeout(resolve, ms);
  }),
  pollMs = 250,
  client: injectedClient = null,
  variant = "default",
}) {
  rmSync(runDir, { recursive: true, force: true });
  mkdirSync(runDir, { recursive: true });
  const workspace = prepareFixture({ taskDir, destination: path.join(runDir, "fixture") });
  const dataDir = path.join(runDir, "app-data");
  mkdirSync(dataDir, { recursive: true });
  guard.beginTask();
  guard.beginRun(now());
  const pendingState = { approvals: new Set(), questions: new Set(), approvalsAutoApproved: 0, questionsRejected: 0 };
  const tracker = new UsageTracker();
  const started = now();
  const raw = { finalAnswer: "", diff: "", errorMessage: null, rows: [] };
  const run = {
    taskId: task.id,
    runIndex,
    variant,
    status: "failed",
    stopReason: null,
    turns: 0,
    toolCalls: 0,
    wallMs: 0,
    deterministic: { checks: [] },
    usage: null,
    judge: { score: null },
    threshold: null,
    approvalsAutoApproved: 0,
    questionsRejected: 0,
    settings: { efficiencyPrefsApplied: null, threadPolicyApplied: null },
    error: null,
  };
  const client = injectedClient ?? spawnRunner({
    binary,
    dataDir,
    cwd: root,
    stderrPath: path.join(runDir, "runner.stderr.log"),
  });
  try {
    await client.call("hello");
    if (variant === "all-on") {
      run.settings.efficiencyPrefsApplied = await tryOptionalCommand(client, "efficiency_prefs_set", { prefs: ALL_ON_PREFS });
    }
    const project = await client.call("project_add", { path: workspace, trusted: true });
    await client.call("provider_start", { providerInstanceId });
    await tryOptionalCommand(client, "model_list", { providerInstanceId });
    const thread = await client.call("thread_create", {
      projectId: project.id,
      providerInstanceId,
      model,
      permissionMode,
    });
    const threadId = thread.id;
    if (task.kind === "long-chat") {
      const policy = { threadId };
      if (task.freshThresholdOverride) policy.freshThresholdOverride = task.freshThresholdOverride;
      if (variant === "all-on") policy.freshModeOverride = "auto";
      if (task.freshThresholdOverride || policy.freshMode) {
        run.settings.threadPolicyApplied = await tryOptionalCommand(client, "thread_policy_set", policy);
      }
    }

    let latestDetail = null;
    let lastContextUsed = null;
    let userTurns = 0;
    let stopReason = null;
    let status = "completed";
    let errorMessage = null;

    const maybeSend = async (text) => {
      const inputEstimate = Math.max(lastContextUsed ?? 0, 0) + Math.ceil(String(text).length / 3);
      const result = await sendAndWait({
        client,
        threadId,
        text,
        model,
        guard,
        tracker,
        billing: options.billing ?? "api",
        now,
        sleep,
        pollMs,
        pendingState,
        inputEstimate: inputEstimate || Math.ceil(String(text).length / 3),
      });
      if (!result.sent) {
        stopReason = result.reason;
        return { sent: false, result };
      }
      userTurns += 1;
      latestDetail = result.detail;
      const context = contextSnapshot(result.detail);
      if (context.used !== null) lastContextUsed = context.used;
      if (result.status === "failed") {
        status = "failed";
        errorMessage = result.run?.error ?? "provider run failed";
      } else if (result.status === "stopped") {
        status = "stopped";
      } else if (result.status === "completed") {
        status = "completed";
      }
      if (result.stoppedReason) {
        stopReason = stopReason ?? result.stoppedReason;
        if (guard.stopped) status = "stopped";
      }
      return { sent: true, result };
    };

    if (task.kind === "long-chat") {
      for (const turn of task.history) {
        if (stopReason) break;
        const outcome = await maybeSend(turn.text);
        if (!outcome.sent || status === "failed" || stopReason) break;
      }
      const threshold = task.freshThresholdOverride ?? 80;
      const thresholdInfo = { threshold, reached: false, fillerTurns: 0, contextUsed: lastContextUsed, contextSize: null };
      const initialContext = contextSnapshot(latestDetail);
      thresholdInfo.contextSize = initialContext.size;
      let fillerTurns = 0;
      const maxFiller = task.maxFillerTurns ?? 16;
      while (!stopReason && status !== "failed") {
        const detail = latestDetail ?? (await client.call("thread_open", { threadId }));
        const context = contextSnapshot(detail);
        thresholdInfo.contextUsed = context.used;
        thresholdInfo.contextSize = context.size;
        if (context.used !== null && context.size !== null) {
          if (context.used / context.size >= threshold / 100) {
            thresholdInfo.reached = true;
            break;
          }
        } else if (fillerTurns >= maxFiller) {
          break;
        }
        if (fillerTurns >= maxFiller) break;
        if (context.used !== null && context.size !== null) {
          const neededTokens = Math.max(0, (context.size * threshold) / 100 - context.used);
          if (neededTokens <= 0) {
            thresholdInfo.reached = true;
            break;
          }
          const neededChars = Math.min(48_000, Math.max(800, Math.ceil(neededTokens * 3 * 0.85)));
          const base = task.filler;
          const repeats = Math.max(1, Math.ceil(neededChars / base.length));
          const fillerText = `${base.repeat(repeats)}\n\nBackground note ${fillerTurns + 1}: continue following the release checklist.`;
          const outcome = await maybeSend(fillerText);
          if (!outcome.sent) break;
          fillerTurns += 1;
          if (status === "failed" || stopReason) break;
        } else {
          const fillerText = `${task.filler.repeat(8)}\n\nBackground note ${fillerTurns + 1}: continue following the release checklist.`;
          const outcome = await maybeSend(fillerText);
          if (!outcome.sent) break;
          fillerTurns += 1;
          if (status === "failed" || stopReason) break;
        }
      }
      thresholdInfo.fillerTurns = fillerTurns;
      run.threshold = thresholdInfo;
      if (!stopReason && status !== "failed") {
        await maybeSend(task.probe);
      }
    } else {
      for (const prompt of task.prompts ?? []) {
        if (stopReason) break;
        const outcome = await maybeSend(prompt);
        if (!outcome.sent || status === "failed" || stopReason) break;
      }
    }

    if (!latestDetail || userTurns > 0) {
      try {
        latestDetail = await client.call("thread_open", { threadId });
      } catch {
        // keep previous detail
      }
    }
    const finalSnapshot = await client.call("usage");
    const finalDelta = tracker.update(finalSnapshot);
    const finalUsd = conservativeDeltaUsd(guard, finalDelta);
    if (finalDelta.tokens > 0 || finalUsd !== null) {
      guard.record({
        tokens: finalDelta.tokens,
        outputTokens: finalDelta.outputTokens,
        usd: finalUsd,
        billing: options.billing ?? "api",
        now: now(),
      });
    }
    raw.finalAnswer = lastAssistantAnswer(latestDetail);
    raw.diff = workspaceDiff(workspace);
    const resultPath = path.join(runDir, "result.json");
    writeFileSync(resultPath, JSON.stringify({ finalAnswer: raw.finalAnswer, taskId: task.id, runIndex }));
    run.deterministic = runDeterministicChecks({ task, taskDir, workspace, resultPath });
    run.turns = userTurns;
    run.toolCalls = countToolCalls(latestDetail);
    run.status = stopReason || guard.stopped ? "stopped" : status;
    run.stopReason = stopReason ?? guard.stopped ?? null;
    run.usage = tracker.summary(latestDetail);
    raw.rows = tracker.rows();
    run.wallMs = Math.max(0, now() - started);
    run.approvalsAutoApproved = pendingState.approvalsAutoApproved;
    run.questionsRejected = pendingState.questionsRejected;
    if (errorMessage) {
      run.error = "provider_failed";
      raw.errorMessage = errorMessage;
    } else if (stopReason) {
      run.error = stopReason;
      raw.errorMessage = stopReason;
    }
    writeFileSync(path.join(runDir, "raw-result.json"), JSON.stringify({ ...raw, run }, null, 2));
    return { run, raw };
  } catch (error) {
    raw.errorMessage = error?.message ?? String(error);
    run.error = "run_failed";
    run.status = "failed";
    run.wallMs = Math.max(0, now() - started);
    run.usage = tracker.summary(null);
    run.turns = 0;
    try {
      writeFileSync(path.join(runDir, "raw-result.json"), JSON.stringify({ ...raw, run, error: raw.errorMessage }, null, 2));
    } catch {
      // raw log write is best effort
    }
    return { run, raw };
  } finally {
    if (!injectedClient) await client.close();
    else {
      try {
        await client.call("shutdown", {}, { timeoutMs: 2000 });
      } catch {
        // fake clients may ignore shutdown
      }
    }
  }
}

export function readRawResult(runDir) {
  try {
    return JSON.parse(readFileSync(path.join(runDir, "raw-result.json"), "utf8"));
  } catch {
    return null;
  }
}
