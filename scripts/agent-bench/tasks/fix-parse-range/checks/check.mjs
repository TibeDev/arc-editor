import { pathToFileURL } from "node:url";
import path from "node:path";

const workspace = process.argv[2];
const checks = [];
try {
  const mod = await import(pathToFileURL(path.join(workspace, "src/parseRange.js")).href);
  const parseRange = mod.parseRange;
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const cases = [
    ["1-3,5", [1, 2, 3, 5]],
    [" 2 , 4-4 ", [2, 4]],
    ["", []],
    ["   ", []],
    ["7", [7]],
  ];
  for (const [input, expected] of cases) {
    let actual;
    let threw = false;
    try {
      actual = parseRange(input);
    } catch {
      threw = true;
    }
    checks.push({ id: `parseRange:${JSON.stringify(input)}`, pass: !threw && same(actual, expected) });
  }
  for (const input of ["a", "1-", "1--2", "3-1"]) {
    let threw = false;
    try {
      parseRange(input);
    } catch {
      threw = true;
    }
    checks.push({ id: `parseRange:throws:${JSON.stringify(input)}`, pass: threw });
  }
} catch {
  checks.push({ id: "parseRange:import", pass: false });
}
process.stdout.write(JSON.stringify({ checks }));
