import { existsSync } from "node:fs";
import { readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const baselinePath = path.join(root, "scripts/ui-baseline.json");
const update = process.argv.includes("--update");

const structuralAllowlist = new Set([
  "src/components/common/ThemeColorPicker/ThemeColorPicker.tsx",
  "src/components/ThemeMaker/ThemeMaker.tsx",
  "src/components/common/TerminalView.tsx",
  "src/app/AppShell/TitleBar.tsx",
  "src/remote/RemoteApp/files/FileBrowser.tsx",
]);

const hexScopeAllowlist = new Set(["src/styles/tokens.css"]);
const tokenFiles = new Set(["src/styles/tokens.css", "src/styles/fonts.css"]);

const ICON_SCALE = [14, 15, 16, 20];

const targets = {
  componentsHex: 20,
  totalHex: 120,
  forbiddenTokens: 0,
  rawFontSizes: 0,
};

const rules = {
  rawButtons: "Use Button or IconButton from src/ui instead of a raw <button>.",
  rawInputs: "Use Input from src/ui instead of a raw <input>.",
  hex: "Use an --app-* color token instead of a hex literal.",
  forbiddenTokens: "Do not define --settings-*, --macos-*, --bw-*, or local --theme-* variables.",
  rawFontSizes: "Use a --font-* size token instead of a literal font-size.",
  literalSpacing: "Use --space-* tokens for padding, margin, and gap (1px and 2px nudges are allowed).",
  literalRadius: "Use a --radius-* token instead of a literal border-radius.",
  literalZIndex: "Use a --z-* token instead of a literal z-index.",
  literalDuration: "Use --motion-* or --ease-* tokens (instant, fast, base, hold, stagger, distance, scale, loop) instead of a literal transition or animation duration.",
  inlineStyleLiterals: "Move literal colors and sizes out of inline style={{}} objects into CSS with tokens.",
  iconOffScale: `Lucide icon sizes must be one of ${ICON_SCALE.join(", ")} (see docs/design/icons.md).`,
  fontFamily: "Use var(--font-ui) or var(--font-code); only fonts.css and tokens.css declare families.",
  spaceMdAlias: "--space-md is a legacy alias of --space-sm (8px). Use --space-sm in new code.",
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

const counts = Object.fromEntries(Object.keys(rules).map((metric) => [metric, {}]));

function bump(metric, file, amount = 1) {
  if (!amount) return;
  counts[metric][file] = (counts[metric][file] ?? 0) + amount;
}

function declarations(css, property) {
  const pattern = new RegExp(`(?:^|[;{\\s])(?:${property})\\s*:\\s*([^;}]+)`, "g");
  return [...css.matchAll(pattern)].map((match) => match[1]);
}

function stripComments(css) {
  return css.replaceAll(/\/\*[\s\S]*?\*\//g, "");
}

function countLiteralSpacing(css) {
  let total = 0;
  for (const value of declarations(css, "(?:padding|margin)(?:-[a-z-]+)?|gap|row-gap|column-gap")) {
    for (const match of value.matchAll(/(?<![\w.-])(\d*\.?\d+)px/g)) {
      if (Number(match[1]) > 2) total += 1;
    }
  }
  return total;
}

function countLiteralRadius(css) {
  return declarations(css, "border(?:-[a-z]+)*-radius")
    .filter((value) => /(?<![\w.-])(?:\d*\.?\d*[1-9]\d*px|\d+%)/.test(value.replaceAll(/var\([^)]*\)/g, "")))
    .length;
}

function countLiteralZIndex(css) {
  return declarations(css, "z-index").filter((value) => /^-?[1-9]\d*\s*$/.test(value.trim().replace(/!important/, "").trim())).length;
}

function countLiteralDuration(css) {
  let total = 0;
  for (const value of declarations(css, "transition(?:-duration)?|animation(?:-duration)?")) {
    total += (value.replaceAll(/var\([^)]*\)/g, "").match(/(?<![\w.-])\d*\.?\d+m?s\b/g) ?? []).length;
  }
  return total;
}

function countFontFamily(css) {
  return declarations(css, "font-family").filter((value) => !/^\s*(var\(|inherit|initial|unset)/.test(value)).length;
}

function countInlineStyleLiterals(tsx) {
  return [...tsx.matchAll(/style=\{\{([\s\S]*?)\}\}/g)].filter((match) =>
    /#[\da-f]{3,8}\b|rgba?\(|hsla?\(|["'`]-?\d*\.?\d+(?:px|rem|em)\b|:\s*-?\d*\.?\d+\s*(?:,|$)/im.test(match[1]),
  ).length;
}

function countIconOffScale(tsx) {
  if (!/from\s+["']lucide-react["']/.test(tsx)) return 0;
  return [...tsx.matchAll(/\bsize=\{(\d+)\}/g)].filter((match) => !ICON_SCALE.includes(Number(match[1]))).length;
}

for (const file of files) {
  const isTsx = file.endsWith(".tsx");
  const isCss = file.endsWith(".css");
  if (!isTsx && !isCss && !file.endsWith(".ts")) continue;
  if (file.startsWith("src/dev/")) continue;
  const raw = await readFile(path.join(root, file), "utf8");
  const text = isCss ? stripComments(raw) : raw;
  const inUi = file.startsWith("src/ui/");
  const inDesktopCss = ["src/styles/", "src/components/", "src/ui/"].some((prefix) => file.startsWith(prefix));
  if (isTsx && !inUi && !structuralAllowlist.has(file)) {
    bump("rawButtons", file, (text.match(/<button\b/g) ?? []).length);
    bump("rawInputs", file, (text.match(/<input\b/g) ?? []).length);
  }
  if (isCss && inDesktopCss && !hexScopeAllowlist.has(file)) {
    bump("hex", file, (text.match(/#[\da-f]{3,8}\b/gi) ?? []).length);
  }
  if (isCss && inDesktopCss) {
    bump("rawFontSizes", file, (text.match(/font-size:\s*(?!var\()[\w.]+/g) ?? []).length);
  }
  bump("forbiddenTokens", file, (text.match(/--(settings|macos|bw)-[\w-]+|--theme-[\w-]+/g) ?? []).length);
  if (isCss && !tokenFiles.has(file)) {
    bump("literalSpacing", file, countLiteralSpacing(text));
    bump("literalRadius", file, countLiteralRadius(text));
    bump("literalZIndex", file, countLiteralZIndex(text));
    bump("literalDuration", file, countLiteralDuration(text));
    bump("fontFamily", file, countFontFamily(text));
    bump("spaceMdAlias", file, (text.match(/var\(--space-md\)/g) ?? []).length);
  }
  if (isTsx) {
    bump("inlineStyleLiterals", file, countInlineStyleLiterals(text));
    bump("iconOffScale", file, countIconOffScale(text));
    bump("fontFamily", file, (text.match(/fontFamily:\s*["'`]/g) ?? []).length);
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

let baseline;
try {
  baseline = JSON.parse(await readFile(baselinePath, "utf8"));
} catch {
  baseline = null;
}

if (update) {
  const nextFiles = {};
  const refused = [];
  for (const [metric, perFile] of Object.entries(counts)) {
    const previousMetric = baseline?.files?.[metric];
    nextFiles[metric] = {};
    for (const [file, value] of Object.entries(perFile).sort(([a], [b]) => a.localeCompare(b))) {
      const previous = previousMetric?.[file];
      if (previousMetric && (previous ?? 0) < value) refused.push(`${metric} ${file}: ${previous ?? 0} -> ${value}`);
      nextFiles[metric][file] = value;
    }
  }
  if (refused.length) {
    console.error("Refused to raise UI baseline:\n" + refused.join("\n"));
    process.exit(1);
  }
  baseline = { totals, componentsHex, files: nextFiles, updated: new Date().toISOString().slice(0, 10) };
  await writeFile(baselinePath, JSON.stringify(baseline, null, 2) + "\n");
  console.log("Updated scripts/ui-baseline.json");
}

if (!baseline) {
  console.error("Missing scripts/ui-baseline.json. Run with --update first.");
  process.exit(1);
}

const failures = [];
for (const metric of Object.keys(counts)) {
  for (const [file, value] of Object.entries(counts[metric])) {
    const previous = baseline.files?.[metric]?.[file] ?? 0;
    if (value > previous) {
      const label = previous === 0 ? `${file} has ${value} (new code starts at 0)` : `${file} ${previous} -> ${value}`;
      failures.push(`${metric}: ${label}\n    rule: ${rules[metric]}`);
    }
  }
}
for (const [metric, perFile] of Object.entries(baseline.files ?? {})) {
  for (const file of Object.keys(perFile)) {
    if (!existsSync(path.join(root, file))) {
      failures.push(`baseline: ${metric} lists ${file}, which no longer exists. Run node scripts/check-ui.mjs --update to prune it.`);
    }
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

console.log(Object.entries(totals).map(([metric, value]) => `${metric}: ${value}`).join("\n"));

if (failures.length) {
  console.error("\nUI ratchet failed:\n" + failures.join("\n"));
  process.exit(1);
}
console.log("\nUI ratchet passed.");
