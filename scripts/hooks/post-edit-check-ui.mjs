import { spawnSync } from "node:child_process";
import { editedFile, readHookInput, root } from "./read-input.mjs";

const file = editedFile(readHookInput());
if (!/^src\/.*\.(tsx|css)$/.test(file)) process.exit(0);

const result = spawnSync(process.execPath, ["scripts/check-ui.mjs"], { cwd: root, encoding: "utf8" });
if (result.status === 0) process.exit(0);
process.stderr.write(`check-ui failed after editing ${file}:\n${result.stderr || result.stdout}`);
process.exit(2);
