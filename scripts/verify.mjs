import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const tauri = path.join(root, "src-tauri");
const fast = process.argv.includes("--fast");
const frontendOnly = process.argv.includes("--frontend");
const rustOnly = process.argv.includes("--rust");
const npx = process.platform === "win32" ? "npx.cmd" : "npx";
const npm = process.platform === "win32" ? "npm.cmd" : "npm";
const cargo = "cargo";
const vite = ["--max-old-space-size=6144", "node_modules/vite/bin/vite.js", "build"];
const remote = ["--max-old-space-size=6144", "scripts/build-remote.mjs"];

/** @type {[string, string, string[], string][]} */
const frontend = [
  ["typecheck", npx, ["tsc", "-b"], root],
  ["oxlint", process.execPath, ["scripts/check-lint.mjs"], root],
  ["unit tests", npm, ["test"], root],
  ["ui ratchet", process.execPath, ["scripts/check-ui.mjs"], root],
  ["docs drift", process.execPath, ["scripts/check-docs.mjs"], root],
];

/** @type {[string, string, string[], string][]} */
const builds = [
  ["vite build", process.execPath, vite, root],
  ["remote build", process.execPath, remote, root],
];

/** @type {[string, string, string[], string][]} */
const bundle = [
  ["bundle has no dev mocks", process.execPath, ["scripts/check-bundle.mjs"], root],
];

/** @type {[string, string, string[], string][]} */
const rustFormat = [["cargo fmt", cargo, ["fmt", "--check"], tauri]];
/** @type {[string, string, string[], string][]} */
const rustClippy = [["cargo clippy", cargo, ["clippy", "--all-targets", "--", "-D", "warnings"], tauri]];
/** @type {[string, string, string[], string][]} */
const rustTest = [["cargo test", cargo, ["test"], tauri]];

/** @type {[string, string, string[], string][][]} */
const stages = [];
if (rustOnly) {
  stages.push(rustFormat, rustClippy, rustTest);
} else {
  const includeBuilds = !fast;
  const includeRust = !fast && !frontendOnly;
  stages.push([...frontend, ...(includeRust ? rustFormat : [])]);
  if (includeBuilds) stages.push(builds, bundle);
  if (includeRust) stages.push(rustClippy, rustTest);
}
const label = fast ? "verify:fast" : frontendOnly ? "verify --frontend" : rustOnly ? "verify --rust" : "verify";
const reportPath = process.env.ARC_VERIFY_REPORT ?? path.join(root, "test-results", "verify-timing.json");
const report = { label, startedAt: new Date().toISOString(), steps: [], passed: false };

function writeVerifyReport() {
  try {
    mkdirSync(path.dirname(reportPath), { recursive: true });
    writeFileSync(reportPath, JSON.stringify(report, null, 2) + "\n");
  } catch {
    // Timing report is best-effort and must not change verification semantics.
  }
}

function runStep([name, command, args, cwd]) {
  return new Promise((resolve) => {
    const started = Date.now();
    const child = spawn(command, args, {
      cwd,
      env: process.env,
      shell: process.platform === "win32" && command.endsWith(".cmd"),
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => { stdout += chunk; });
    child.stderr.on("data", (chunk) => { stderr += chunk; });
    child.on("error", (error) => {
      stderr += `${error.message}\n`;
    });
    child.on("close", (status) => {
      resolve({ name, command, args, ms: Date.now() - started, status: status ?? 1, stdout, stderr });
    });
  });
}

for (const stage of stages) {
  if (stage.length === 0) continue;
  const results = await Promise.all(stage.map(runStep));
  let failed = null;
  for (const result of results) {
    const seconds = (result.ms / 1000).toFixed(1);
    console.log(`\n==> ${result.name}: ${[path.basename(result.command), ...result.args].join(" ")}`);
    if (result.stdout) process.stdout.write(result.stdout.endsWith("\n") ? result.stdout : `${result.stdout}\n`);
    if (result.stderr) process.stderr.write(result.stderr.endsWith("\n") ? result.stderr : `${result.stderr}\n`);
    report.steps.push({ name: result.name, ms: result.ms, status: result.status });
    if (result.status === 0) {
      console.log(`<== ${result.name} passed in ${seconds}s`);
    } else {
      console.error(`<== ${result.name} failed in ${seconds}s`);
      failed ??= result;
    }
  }
  if (failed) {
    console.error(`\nverify failed at step "${failed.name}".`);
    writeVerifyReport();
    process.exit(failed.status || 1);
  }
}

report.passed = true;
report.finishedAt = new Date().toISOString();
writeVerifyReport();
console.log(`\n${label} passed.`);
