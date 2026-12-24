import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { chromium } from "@playwright/test";
import { summarize } from "./runner.mjs";

const root = path.resolve(import.meta.dirname, "../..");
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_PATH ?? (existsSync("/usr/bin/chromium") ? "/usr/bin/chromium" : undefined);

async function waitForServer(url, timeout = 120_000) {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    try {
      const response = await fetch(url);
      if (response.ok) return;
    } catch {
      // Server is still starting.
    }
    await new Promise((resolve) => {
      setTimeout(resolve, 250);
    });
  }
  throw new Error(`Vite did not start at ${url}`);
}

const baseUrl = "http://127.0.0.1:1420/";
const probeUrl = `${baseUrl}?preview=app`;

async function ensureVite() {
  try {
    const response = await fetch(probeUrl);
    if (response.ok) return { baseUrl, stop: () => undefined };
  } catch {
    // Start the dev server below.
  }
  const child = spawn("npm", ["run", "dev"], { cwd: root, stdio: "ignore", detached: process.platform !== "win32" });
  await waitForServer(probeUrl);
  return {
    baseUrl,
    stop: () => {
      if (process.platform === "win32") child.kill();
      else if (child.pid === undefined) child.kill();
      else {
        try {
          process.kill(-child.pid, "SIGTERM");
        } catch {
          child.kill();
        }
      }
    },
  };
}

function stats(suite, label, samples, pathName) {
  const result = summarize(samples);
  return { suite, label, unit: "ms", ...result, path: pathName };
}

export async function runWebPerf() {
  const server = await ensureVite();
  const browser = await chromium.launch({ headless: true, executablePath });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await page.goto(`${server.baseUrl}?preview=app&perf=1`, { waitUntil: "networkidle" });
    const workspace = await page.evaluate(async () => {
      const { makeTree } = await import("/src/lib/files.ts");
      const files = [];
      const dirs = ["src", "src/components", "src/lib", "tests", "docs", "public", "packages/core/src"];
      for (const dir of dirs) files.push({ name: dir.split("/").at(-1), path: dir, kind: "directory" });
      for (let index = 0; index < 5000; index += 1) {
        const dir = dirs[index % dirs.length];
        files.push({ name: `file-${String(index).padStart(5, "0")}.ts`, path: `${dir}/file-${String(index).padStart(5, "0")}.ts`, kind: "file" });
      }
      const makeTimes = [];
      for (let index = 0; index < 9; index += 1) {
        const started = performance.now();
        makeTree(files);
        makeTimes.push(performance.now() - started);
      }
      const filterTimes = [];
      for (let index = 0; index < 9; index += 1) {
        const started = performance.now();
        files.filter((file) => file.kind === "file" && file.path.toLowerCase().includes("file-04"));
        filterTimes.push(performance.now() - started);
      }
      return { makeTimes: makeTimes.slice(2), filterTimes: filterTimes.slice(2) };
    });

    await page.goto(`${server.baseUrl}?preview=agents&perf=1`, { waitUntil: "networkidle" });
    await page.waitForSelector(".agents-workspace-page");
    const openTimes = [];
    for (let index = 0; index < 7; index += 1) {
      const threadButtons = page.locator(".agents-thread-button");
      const count = await threadButtons.count();
      if (!count) break;
      const target = threadButtons.nth(index % count);
      const started = Date.now();
      await target.click();
      await page.waitForTimeout(20);
      openTimes.push(Date.now() - started);
    }
    const agentRows = await page.locator(".agents-thread-button").count();
    return [
      stats("workspace", "workspace makeTree 5000 entries", workspace.makeTimes, "src/lib/files.ts makeTree"),
      stats("workspace", "workspace filter 5000 entries", workspace.filterTimes, "FileExplorer normalizedFilter filter"),
      stats("agents", `agent sidebar open thread (${agentRows} threads)`, openTimes.length ? openTimes : [0], "src/lib/agents/store.ts openThread + AgentConversation"),
    ];
  } finally {
    await browser.close();
    server.stop();
  }
}
