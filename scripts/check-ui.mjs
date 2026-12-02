import { readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const baselinePath = path.join(root, "scripts/ui-baseline.json");
const update = process.argv.includes("--update");

const structuralAllowlist = [
  "src/components/ThemeColorPicker.tsx",
  "src/components/ThemeMaker.tsx",
  "src/components/TerminalView.tsx",
  "src/components/TitleBar.tsx",
  "src/remote/files/FileBrowser.tsx",
];

const hexScopeAllowlist = new Set([
  "src/styles/tokens.css",
]);

const targets = {
  componentsHex: 20,
  totalHex: 120,
  forbiddenTokens: 0,
  rawFontSizes: 0,
};

async function walk(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) files.push(...(await walk(full)));
    else files.push(full);
  }
  return files;
}

const files = (await walk(path.join(root, "src")))
  .map((file) => path.relative(root, file).split(path.sep).join("/"))
  .sort();

const counts = {
  rawButtons: {},
  rawInputs: {},
  hex: {},
  forbiddenTokens: {},
  rawFontSizes: {},
};

function bump(metric, file, amount = 1) {
  if (!amount) return;
  counts[metric][file] = (counts[metric][file] ?? 0) + amount;
}

for (const file of files) {
  const isTsx = file.endsWith(".tsx");
  const isCss = file.endsWith(".css");
  if (!isTsx && !isCss) continue;
  const text = await readFile(path.join(root, file), "utf8");
  const inUi = file.startsWith("src/ui/");
  const inDesktopCss = ["src/styles/", "src/components/", "src/ui/"].some((prefix) => file.startsWith(prefix));
  if (isTsx && !inUi && !structuralAllowlist.includes(file)) {
    bump("rawButtons", file, (text.match(/<button\b/g) ?? []).length);
    bump("rawInputs", file, (text.match(/<input\b/g) ?? []).length);
  }
  if (isCss && inDesktopCss && !hexScopeAllowlist.has(file)) {
    bump("hex", file, (text.match(/#[\da-f]{3,8}\b/gi) ?? []).length);
  }
  if (isCss && inDesktopCss) {
    bump("rawFontSizes", file, (text.match(/font-size:\s*(?!var\()[\w.]+/g) ?? []).length);
  }
  if (isCss || isTsx || file.endsWith(".ts")) {
    bump(
      "forbiddenTokens",
      file,
      (text.match(/--(settings|macos|bw)-[\w-]+|--theme-[\w-]+/g) ?? []).length,
    );
  }
}

const totals = Object.fromEntries(
  Object.entries(counts).map(([metric, perFile]) => [
    metric,
    Object.values(perFile).reduce((sum, value) => sum + value, 0),
  ]),
);
const componentsHex = Object.entries(counts.hex)
  .filter(([file]) => file.startsWith("src/components/"))
  .reduce((sum, [, value]) => sum + value, 0);

const actual = {
  totals,
  componentsHex,
  files: counts,
};

if (update) {
  let baseline = null;
  try {
    baseline = JSON.parse(await readFile(baselinePath, "utf8"));
  } catch {
    baseline = null;
  }
  const nextFiles = {};
  const increases = [];
  for (const [metric, perFile] of Object.entries(counts)) {
    nextFiles[metric] = { ...(baseline?.files?.[metric] ?? {}) };
    for (const [file, value] of Object.entries(perFile)) {
      const previous = nextFiles[metric][file];
      if (previous !== undefined && value > previous) {
        increases.push(`${metric} ${file}: ${previous} -> ${value}`);
      }
      nextFiles[metric][file] = previous === undefined ? value : Math.min(previous, value);
    }
  }
  if (increases.length) {
    console.error("Refused to raise UI baseline:\n" + increases.join("\n"));
    process.exit(1);
  }
  const next = { ...actual, files: nextFiles, updated: new Date().toISOString().slice(0, 10) };
  await writeFile(baselinePath, JSON.stringify(next, null, 2) + "\n");
  console.log("Updated scripts/ui-baseline.json");
}

let baseline = null;
try {
  baseline = JSON.parse((await readFile(baselinePath, "utf8")));
} catch {
  console.error("Missing scripts/ui-baseline.json. Run with --update first.");
  process.exit(1);
}

const failures = [];
for (const metric of Object.keys(counts)) {
  for (const [file, value] of Object.entries(counts[metric])) {
    const previous = baseline.files?.[metric]?.[file];
    if (previous === undefined) {
      if (value > 0) failures.push(`${metric}: new file ${file} has ${value}`);
      continue;
    }
    if (value > previous) failures.push(`${metric}: ${file} ${previous} -> ${value}`);
  }
}

const targetChecks = [
  ["componentsHex", componentsHex, targets.componentsHex],
  ["totalHex", totals.hex, targets.totalHex],
  ["forbiddenTokens", totals.forbiddenTokens, targets.forbiddenTokens],
  ["rawFontSizes", totals.rawFontSizes, targets.rawFontSizes],
];
for (const [name, value, limit] of targetChecks) {
  if (value > limit) failures.push(`target ${name}: ${value} > ${limit}`);
}

console.log(
  [
    `raw <button>: ${totals.rawButtons}`,
    `raw <input>: ${totals.rawInputs}`,
    `CSS hex: ${totals.hex} (components ${componentsHex})`,
    `forbidden tokens: ${totals.forbiddenTokens}`,
    `raw font-size: ${totals.rawFontSizes}`,
  ].join("\n"),
);

if (failures.length) {
  console.error("\nUI ratchet failed:\n" + failures.join("\n"));
  process.exit(1);
}
console.log("\nUI ratchet passed.");
