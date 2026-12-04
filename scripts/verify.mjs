import { spawnSync } from "node:child_process";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const tauri = path.join(root, "src-tauri");
const fast = process.argv.includes("--fast");
const frontendOnly = process.argv.includes("--frontend");
const rustOnly = process.argv.includes("--rust");
const npx = process.platform === "win32" ? "npx.cmd" : "npx";
const npm = process.platform === "win32" ? "npm.cmd" : "npm";
const vite = ["--max-old-space-size=6144", "node_modules/vite/bin/vite.js", "build"];

const frontend = [
  ["typecheck", npx, ["tsc", "-b"], root],
  ["eslint", process.execPath, ["scripts/check-lint.mjs"], root],
  ["unit tests", npm, ["test"], root],
  ["ui ratchet", process.execPath, ["scripts/check-ui.mjs"], root],
  ["docs drift", process.execPath, ["scripts/check-docs.mjs"], root],
];

const builds = [
  ["vite build", process.execPath, vite, root],
  ["remote build", process.execPath, [...vite, "--config", "vite.remote.config.ts"], root],
  ["bundle has no dev mocks", process.execPath, ["scripts/check-bundle.mjs"], root],
];

const rust = [
  ["cargo fmt", "cargo", ["fmt", "--check"], tauri],
  ["cargo clippy", "cargo", ["clippy", "--all-targets", "--", "-D", "warnings"], tauri],
  ["cargo test", "cargo", ["test"], tauri],
];

const steps = fast
  ? frontend
  : frontendOnly
    ? [...frontend, ...builds]
    : rustOnly
      ? rust
      : [...frontend, ...builds, ...rust];
const label = fast ? "verify:fast" : frontendOnly ? "verify --frontend" : rustOnly ? "verify --rust" : "verify";

for (const [name, command, args, cwd] of steps) {
  console.log(`\n==> ${name}: ${[path.basename(command), ...args].join(" ")}`);
  const started = Date.now();
  const result = spawnSync(command, args, {
    cwd,
    stdio: "inherit",
    shell: process.platform === "win32" && command.endsWith(".cmd"),
  });
  const seconds = ((Date.now() - started) / 1000).toFixed(1);
  if (result.status !== 0) {
    console.error(`\nverify failed at step "${name}" after ${seconds}s.`);
    process.exit(result.status ?? 1);
  }
  console.log(`<== ${name} passed in ${seconds}s`);
}

console.log(`\n${label} passed.`);
