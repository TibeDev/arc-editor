import { spawnSync } from "node:child_process";
import { readHookInput, root } from "./read-input.mjs";

const input = readHookInput();
if (input.stop_hook_active) process.exit(0);

const tsc = process.platform === "win32" ? "tsc.cmd" : "tsc";
const result = spawnSync(`node_modules/.bin/${tsc}`, ["-b"], {
  cwd: root,
  encoding: "utf8",
  shell: process.platform === "win32",
});
if (result.status === 0) process.exit(0);
const output = (result.stdout || result.stderr || "").split("\n").slice(0, 40).join("\n");
process.stderr.write(`tsc -b failed. Fix the type errors before finishing:\n${output}\n`);
process.exit(2);
