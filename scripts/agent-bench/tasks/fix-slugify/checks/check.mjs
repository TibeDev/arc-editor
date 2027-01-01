import { pathToFileURL } from "node:url";
import path from "node:path";

const workspace = process.argv[2];
const checks = [];
try {
  const mod = await import(pathToFileURL(path.join(workspace, "src/slugify.js")).href);
  const slugify = mod.slugify;
  const cases = [
    [" Hello, World! ", "hello-world"],
    ["Already Fine", "already-fine"],
    ["---x___y---", "x-y"],
    ["", ""],
    ["A  B", "a-b"],
  ];
  for (const [input, expected] of cases) {
    const actual = slugify(input);
    checks.push({
      id: `slugify:${JSON.stringify(input)}`,
      pass: actual === expected,
    });
  }
} catch (error) {
  checks.push({ id: "slugify:import", pass: false });
}
process.stdout.write(JSON.stringify({ checks }));
