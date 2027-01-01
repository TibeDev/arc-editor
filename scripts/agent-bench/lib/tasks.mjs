import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

export const TASKS_DIR = path.resolve(import.meta.dirname, "..", "tasks");

export function validateTaskDefinition(task, taskDir) {
  const errors = [];
  if (!task || typeof task !== "object") return ["task.json must be an object"];
  if (typeof task.id !== "string" || !task.id) errors.push("id is required");
  if (typeof task.title !== "string" || !task.title) errors.push("title is required");
  if (!["coding", "review", "long-chat"].includes(task.kind)) errors.push("kind must be coding, review, or long-chat");
  if (!existsSync(path.join(taskDir, "fixture"))) errors.push("fixture/ directory is missing");
  if (typeof task.rubric?.criteria !== "string" || !task.rubric.criteria) errors.push("rubric.criteria is required");
  if (!task.rubric?.anchors || !["1", "3", "5"].every((key) => typeof task.rubric.anchors[key] === "string")) {
    errors.push("rubric.anchors must define 1, 3, and 5");
  }
  if (task.kind === "coding" || task.kind === "review") {
    if (!Array.isArray(task.prompts) || task.prompts.length === 0 || task.prompts.some((prompt) => typeof prompt !== "string" || !prompt.trim())) {
      errors.push("prompts must be a non-empty string array");
    }
  }
  if (task.kind === "long-chat") {
    if (!Array.isArray(task.history) || task.history.length === 0 || task.history.some((turn) => typeof turn?.text !== "string" || !turn.text.trim())) {
      errors.push("history must contain text turns");
    }
    if (typeof task.probe !== "string" || !task.probe) errors.push("probe is required");
    if (typeof task.expectedAnswer !== "string" || !task.expectedAnswer) errors.push("expectedAnswer is required");
    if (typeof task.filler !== "string" || !task.filler) errors.push("filler is required");
  }
  if (task.check) {
    if (typeof task.check.script !== "string" || !task.check.script.startsWith("checks/")) {
      errors.push("check.script must be under checks/");
    } else if (!existsSync(path.join(taskDir, task.check.script))) {
      errors.push(`check script ${task.check.script} is missing`);
    }
    if (String(task.check.script).includes("..")) errors.push("check.script must stay inside the task directory");
  }
  if (task.kind === "coding" && !task.check) errors.push("coding tasks need a hidden deterministic check");
  if (task.kind === "review" && task.check) errors.push("review task is rubric-only");
  return errors;
}

export function loadTasks(tasksDir = TASKS_DIR) {
  if (!existsSync(tasksDir)) return [];
  const tasks = [];
  for (const entry of readdirSync(tasksDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const taskDir = path.join(tasksDir, entry.name);
    const manifestPath = path.join(taskDir, "task.json");
    if (!existsSync(manifestPath)) continue;
    const task = JSON.parse(readFileSync(manifestPath, "utf8"));
    const errors = validateTaskDefinition(task, taskDir);
    if (task.id !== entry.name) errors.push(`task id ${task.id} does not match directory ${entry.name}`);
    if (errors.length) {
      throw new Error(`${path.relative(process.cwd(), manifestPath)}: ${errors.join("; ")}`);
    }
    tasks.push({ task, taskDir });
  }
  tasks.sort((a, b) => a.task.id.localeCompare(b.task.id));
  return tasks;
}

function git(cwd, args) {
  return execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
  });
}

export function prepareFixture({ taskDir, destination }) {
  rmSync(destination, { recursive: true, force: true });
  mkdirSync(path.dirname(destination), { recursive: true });
  cpSync(path.join(taskDir, "fixture"), destination, { recursive: true });
  git(destination, ["init", "-q"]);
  git(destination, ["config", "user.email", "bench@example.invalid"]);
  git(destination, ["config", "user.name", "Arc Agent Bench"]);
  git(destination, ["config", "commit.gpgsign", "false"]);
  git(destination, ["add", "-A"]);
  git(destination, ["commit", "-q", "-m", "fixture"]);
  return destination;
}

export function workspaceDiff(workspace, maxChars = 6000) {
  try {
    git(workspace, ["add", "-N", "."]);
    const diff = git(workspace, ["diff", "--no-color"]);
    const status = git(workspace, ["status", "--short"]);
    const combined = `Status:\n${status}\nDiff:\n${diff}`.trim();
    return combined.length > maxChars ? `${combined.slice(0, maxChars)}\n[truncated]` : combined;
  } catch {
    return "";
  }
}

export function runDeterministicChecks({ task, taskDir, workspace, resultPath }) {
  if (!task.check) return { checks: [] };
  const script = path.resolve(taskDir, task.check.script);
  try {
    const stdout = execFileSync(process.execPath, [script, workspace, resultPath], {
      cwd: workspace,
      encoding: "utf8",
      timeout: 60_000,
      stdio: ["ignore", "pipe", "pipe"],
    });
    const parsed = JSON.parse(stdout);
    const checks = Array.isArray(parsed.checks)
      ? parsed.checks
          .filter((check) => typeof check?.id === "string" && typeof check?.pass === "boolean")
          .map((check) => ({ id: check.id, pass: check.pass }))
      : [];
    if (checks.length === 0) return { checks: [{ id: "check:parse", pass: false }] };
    return { checks };
  } catch {
    return { checks: [{ id: "check:script", pass: false }] };
  }
}

export function validateTaskFixtures(tasks) {
  const failures = [];
  for (const { task, taskDir } of tasks) {
    if (!task.check) continue;
    const tempRoot = mkdtempSync(path.join(os.tmpdir(), `arc-bench-validate-${task.id}-`));
    try {
      const workspace = prepareFixture({ taskDir, destination: path.join(tempRoot, "fixture") });
      const resultPath = path.join(tempRoot, "result.json");
      writeFileSync(resultPath, JSON.stringify({ finalAnswer: "" }));
      const { checks } = runDeterministicChecks({ task, taskDir, workspace, resultPath });
      const allPass = checks.length > 0 && checks.every((check) => check.pass);
      if (checks.length === 0) failures.push(`${task.id}: check produced no results`);
      else if (allPass) failures.push(`${task.id}: hidden check passes on the unfixed fixture`);
    } finally {
      rmSync(tempRoot, { recursive: true, force: true });
    }
  }
  return failures;
}
