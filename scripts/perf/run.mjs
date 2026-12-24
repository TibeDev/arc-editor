import { spawn } from "node:child_process";
import { access, mkdir } from "node:fs/promises";
import path from "node:path";
import { compareReports, writeReport } from "./runner.mjs";
import { createAgentFixture, createTranscriptFixture, createWorkspaceFixture } from "./fixtures.mjs";
import { runWebPerf } from "./web.mjs";

const root = path.resolve(import.meta.dirname, "../..");
const args = process.argv.slice(2);
const flag = (name, fallback) => {
  const index = args.indexOf(`--${name}`);
  return index >= 0 && args[index + 1] ? args[index + 1] : fallback;
};
const out = path.resolve(root, flag("out", "test-results/perf/latest.json"));
const suite = flag("suite", "all");
const baseline = flag("baseline", "");
const fixturesDir = path.resolve(root, flag("fixtures", "test-results/perf/fixtures"));

async function ensureFixtures() {
  const marker = path.join(fixturesDir, "agents", "agent", "threads.json");
  try {
    await access(marker);
  } catch {
    console.log(`Generating perf fixtures in ${fixturesDir}...`);
    await mkdir(fixturesDir, { recursive: true });
    await createWorkspaceFixture(path.join(fixturesDir, "workspace"));
    await createAgentFixture(path.join(fixturesDir, "agents"));
    await createTranscriptFixture(path.join(fixturesDir, "agents", "transcript.jsonl"));
  }
  return {
    workspace: path.join(fixturesDir, "workspace"),
    agents: path.join(fixturesDir, "agents"),
  };
}

function run(command, commandArgs, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, commandArgs, {
      cwd: options.cwd ?? root,
      env: { ...process.env, ...(options.env ?? {}) },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => { stdout += chunk; });
    child.stderr.on("data", (chunk) => { stderr += chunk; });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code !== 0) reject(new Error(`${command} ${commandArgs.join(" ")} failed (${code})\n${stderr || stdout}`));
      else resolve({ stdout, stderr });
    });
  });
}

function parsePerfLines(text) {
  const metrics = [];
  for (const line of text.split(/\r?\n/)) {
    const index = line.indexOf("PERF_RESULT ");
    if (index < 0) continue;
    metrics.push(JSON.parse(line.slice(index + "PERF_RESULT ".length)));
  }
  return metrics;
}

async function runRustSuite(kind, fixtures) {
  const env = {
    ARC_PERF_WORKSPACE: fixtures.workspace,
    ARC_PERF_AGENTS: fixtures.agents,
    ARC_PERF_AGENT_ROOT: path.join(fixtures.agents, "agent"),
  };
  const result = await run(
    "cargo",
    ["test", "--release", "--lib", "perf_", "--", "--ignored", "--nocapture", "--test-threads=1"],
    { cwd: path.join(root, "src-tauri"), env },
  );
  return parsePerfLines(result.stdout + "\n" + result.stderr)
    .filter((metric) => kind === "all" || metric.suite === kind)
    .map((metric) => ({
    suite: metric.suite,
    label: metric.label,
    unit: metric.unit ?? "ms",
    samples: metric.samples,
    median: metric.median,
    p95: metric.p95,
    min: metric.min,
    max: metric.max,
    spread: metric.spread,
    path: metric.path,
  }));
}

async function runVerifySuite() {
  const report = path.join(root, "test-results", "perf", "verify-timing.json");
  const started = Date.now();
  const result = await run(process.execPath, ["scripts/verify.mjs", "--fast"], {
    env: { ARC_VERIFY_REPORT: report },
  });
  const wall = Date.now() - started;
  const data = JSON.parse(await (await import("node:fs/promises")).readFile(report, "utf8"));
  const steps = data.steps.map((step) => ({
    suite: "verify",
    label: step.name,
    unit: "ms",
    samples: 1,
    median: step.ms,
    p95: step.ms,
    min: step.ms,
    max: step.ms,
    spread: 0,
    path: "scripts/verify.mjs",
  }));
  return [
    ...steps,
    { suite: "verify", label: "verify:fast wall", unit: "ms", samples: 1, median: wall, p95: wall, min: wall, max: wall, spread: 0, path: "scripts/verify.mjs", output: result.stderr || result.stdout },
  ];
}

const fixtures = await ensureFixtures();
const metrics = [];
const includeRust = suite === "all" || ["workspace", "agents", "agent", "terminal", "preview", "startup"].includes(suite);
if (includeRust) {
  const rustKind = suite === "all" ? "all" : suite === "agent" ? "agents" : suite;
  metrics.push(...(await runRustSuite(rustKind, fixtures)));
}
if (suite === "all" || suite === "web") metrics.push(...(await runWebPerf()));
if (suite === "all" || suite === "verify") metrics.push(...(await runVerifySuite()));

const report = {
  generatedAt: new Date().toISOString(),
  profile: {
    node: process.version,
    platform: `${process.platform}-${process.arch}`,
    cpus: (await import("node:os")).cpus().length,
    fixtures: path.relative(root, fixturesDir),
    suite,
  },
  metrics,
};
const written = await writeReport(out, report);
console.log(`Wrote ${written.json} and ${written.markdown} (${metrics.length} metrics)`);
if (baseline) await compareReports(path.resolve(root, baseline), out);
