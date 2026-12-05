import { readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const baselinePath = path.join(root, "scripts/lint-baseline.json");
const update = process.argv.includes("--update");

// oxlint.config.ts turns on type-aware rules (tsrs) through the preset's options.typeAware.
const run = spawnSync(process.execPath, [path.join(root, "node_modules/oxlint/bin/oxlint"), "-f", "json", "."], {
  cwd: root,
  encoding: "utf8",
  maxBuffer: 256 * 1024 * 1024,
});
let report;
try {
  report = JSON.parse(run.stdout);
} catch {
  console.error("Oxlint did not produce a JSON report.\n" + (run.stderr || run.stdout || run.error?.message || ""));
  process.exit(1);
}

// "react-hooks(exhaustive-deps)" -> "react-hooks/exhaustive-deps", "eslint(curly)" -> "curly".
function ruleId(code) {
  const match = /^(.+)\((.+)\)$/.exec(code ?? "");
  if (!match) return code || "parse";
  return match[1] === "eslint" ? match[2] : `${match[1]}/${match[2]}`;
}

const errors = [];
const warnings = {};
for (const diagnostic of report.diagnostics) {
  const file = diagnostic.filename.split(path.sep).join("/").replace(/^\.\//, "");
  const rule = ruleId(diagnostic.code);
  if (diagnostic.severity !== "warning") {
    const span = diagnostic.labels?.[0]?.span;
    errors.push(`${file}:${span?.line ?? 0}:${span?.column ?? 0} ${rule}: ${diagnostic.message}`);
    continue;
  }
  warnings[rule] ??= {};
  warnings[rule][file] = (warnings[rule][file] ?? 0) + 1;
}

if (errors.length) {
  console.error("Oxlint errors:\n" + errors.join("\n"));
  process.exit(1);
}
if (run.status !== 0) {
  console.error(`Oxlint exited with status ${run.status}.\n${run.stderr}`);
  process.exit(1);
}

let baseline = {};
let hasBaseline = true;
try {
  baseline = JSON.parse(await readFile(baselinePath, "utf8")).warnings ?? {};
} catch {
  hasBaseline = false;
  if (!update) {
    console.error("Missing scripts/lint-baseline.json. Run node scripts/check-lint.mjs --update first.");
    process.exit(1);
  }
}

const failures = [];
const stale = [];
for (const [rule, perFile] of Object.entries(warnings)) {
  for (const [file, count] of Object.entries(perFile)) {
    const previous = baseline[rule]?.[file] ?? 0;
    if (count > previous) failures.push(`${rule}: ${file} ${previous} -> ${count}`);
  }
}
for (const [rule, perFile] of Object.entries(baseline)) {
  for (const file of Object.keys(perFile)) {
    if (!existsSync(path.join(root, file))) stale.push(`${rule}: ${file} no longer exists`);
  }
}

if (update) {
  if (hasBaseline && failures.length) {
    console.error("Refused to raise lint baseline:\n" + failures.join("\n"));
    process.exit(1);
  }
  const next = {};
  for (const rule of Object.keys(warnings).sort()) {
    next[rule] = Object.fromEntries(Object.entries(warnings[rule]).sort(([a], [b]) => a.localeCompare(b)));
  }
  await writeFile(baselinePath, JSON.stringify({ warnings: next }, null, 2) + "\n");
  console.log("Updated scripts/lint-baseline.json");
  process.exit(0);
}

const total = Object.values(warnings).flatMap((perFile) => Object.values(perFile)).reduce((sum, value) => sum + value, 0);
console.log(`Oxlint: 0 errors, ${total} baselined warnings.`);
if (failures.length || stale.length) {
  console.error(
    "\nLint ratchet failed (fix the new warnings; lower the baseline with --update):\n" +
      [...failures, ...stale].join("\n"),
  );
  process.exit(1);
}
console.log("Lint ratchet passed.");
