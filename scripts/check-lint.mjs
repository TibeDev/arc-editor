import { readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { ESLint } from "eslint";

const root = path.resolve(import.meta.dirname, "..");
const baselinePath = path.join(root, "scripts/lint-baseline.json");
const update = process.argv.includes("--update");

const eslint = new ESLint({ cwd: root });
const results = await eslint.lintFiles(["."]);
const errors = [];
const warnings = {};

for (const result of results) {
  const file = path.relative(root, result.filePath).split(path.sep).join("/");
  for (const message of result.messages) {
    const rule = message.ruleId ?? "parse";
    if (message.severity === 2) {
      errors.push(`${file}:${message.line}:${message.column} ${rule}: ${message.message}`);
      continue;
    }
    warnings[rule] ??= {};
    warnings[rule][file] = (warnings[rule][file] ?? 0) + 1;
  }
}

if (errors.length) {
  console.error("ESLint errors:\n" + errors.join("\n"));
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
  for (const [rule, perFile] of Object.entries(warnings)) {
    for (const [file, count] of Object.entries(perFile).sort()) {
      next[rule] ??= {};
      next[rule][file] = count;
    }
  }
  await writeFile(baselinePath, JSON.stringify({ warnings: next }, null, 2) + "\n");
  console.log("Updated scripts/lint-baseline.json");
  process.exit(0);
}

const total = Object.values(warnings).flatMap((perFile) => Object.values(perFile)).reduce((sum, value) => sum + value, 0);
console.log(`ESLint: 0 errors, ${total} baselined warnings.`);
if (failures.length || stale.length) {
  console.error(
    "\nLint ratchet failed (fix the new warnings; lower the baseline with --update):\n" +
      [...failures, ...stale].join("\n"),
  );
  process.exit(1);
}
console.log("Lint ratchet passed.");
