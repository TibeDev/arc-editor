// Builds the remote SPA into a temporary folder, then copies only files whose content changed
// into src-tauri/remote-dist. tauri.conf.json bundles remote-dist as a resource, so tauri-build
// asks Cargo to rerun when anything in it changes: rewriting unchanged files on every
// `tauri dev` start recompiled the Rust crate each time.
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { copyFile, mkdir, readdir, readFile, rm } from "node:fs/promises";
import path from "node:path";
import { build } from "vite";

const root = path.resolve(import.meta.dirname, "..");
const target = path.join(root, "src-tauri/remote-dist");
const staging = path.join(root, "node_modules/.tmp/remote-dist");
const keep = new Set([".gitignore"]);

async function files(dir, base = dir) {
  if (!existsSync(dir)) return [];
  const entries = await readdir(dir, { withFileTypes: true });
  const nested = await Promise.all(entries.map((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? files(full, base) : [path.relative(base, full)];
  }));
  return nested.flat();
}

async function digest(file) {
  return existsSync(file) ? createHash("sha256").update(await readFile(file)).digest("hex") : "";
}

await build({
  configFile: path.join(root, "vite.remote.config.ts"),
  logLevel: "warn",
  build: { outDir: staging, emptyOutDir: true },
});

const built = await files(staging);
let changed = 0;
for (const file of built) {
  const from = path.join(staging, file);
  const to = path.join(target, file);
  if ((await digest(from)) === (await digest(to))) continue;
  await mkdir(path.dirname(to), { recursive: true });
  await copyFile(from, to);
  changed += 1;
}

const wanted = new Set(built);
let removed = 0;
for (const file of await files(target)) {
  if (wanted.has(file) || keep.has(file)) continue;
  await rm(path.join(target, file));
  removed += 1;
}

console.log(`remote-dist: ${changed} updated, ${removed} removed, ${built.length - changed} unchanged.`);
