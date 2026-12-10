import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const outputs = ["dist", "src-tauri/remote-dist"];
const markers = ["mockIPC", "mockWindows", "arc-dev-fixture", "ui-gallery-section"];

function walk(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(directory, entry.name);
    return entry.isDirectory() ? walk(full) : [full];
  });
}

const failures = [];
let scanned = 0;
for (const output of outputs) {
  const directory = path.join(root, output);
  if (!existsSync(directory)) {
    failures.push(`${output}/ is missing; run the build first`);
    continue;
  }
  for (const file of walk(directory).filter((name) => /\.(js|mjs|html)$/.test(name))) {
    scanned += 1;
    const text = readFileSync(file, "utf8");
    for (const marker of markers) {
      if (text.includes(marker)) failures.push(`${path.relative(root, file)} contains dev-only code (${marker})`);
    }
  }
}

if (failures.length) {
  console.error("Production bundle check failed:\n" + failures.join("\n"));
  process.exit(1);
}
console.log(`Production bundle check passed (${scanned} files, no dev mocks or gallery).`);
