import { mkdir, open, writeFile } from "node:fs/promises";
import path from "node:path";

const IGNORED_NAMES = new Set([
  "node_modules",
  ".git",
  "dist",
  "build",
  ".next",
  "target",
  "__pycache__",
  ".venv",
  "venv",
  ".cache",
]);

function mulberry32(seed) {
  let value = seed >>> 0;
  return () => {
    value += 0x6d2b79f5;
    let next = Math.imul(value ^ (value >>> 15), 1 | value);
    next ^= next + Math.imul(next ^ (next >>> 7), 61 | next);
    return ((next ^ (next >>> 14)) >>> 0) / 4294967296;
  };
}

async function touch(file) {
  const handle = await open(file, "w");
  await handle.close();
}

export async function createWorkspaceFixture(root, options = {}) {
  const filesTarget = options.files ?? 5000;
  const ignoredTarget = options.ignored ?? 40;
  const hiddenTarget = options.hidden ?? 40;
  const random = mulberry32(options.seed ?? 42);
  const extensions = ["ts", "tsx", "js", "json", "css", "md", "html"];
  const dirs = ["src", "src/components", "src/lib", "tests", "docs", "public", "src/app", "src/app/state", "src/styles", "packages/core/src", "packages/ui/src"];
  await mkdir(root, { recursive: true });
  for (const dir of dirs) await mkdir(path.join(root, dir), { recursive: true });

  let written = 0;
  const makeFile = async (dir, index) => {
    const ext = extensions[Math.floor(random() * extensions.length)];
    const name = `file-${String(index).padStart(5, "0")}.${ext}`;
    await touch(path.join(root, dir, name));
    written += 1;
  };
  for (let index = 0; index < filesTarget; index += 1) {
    const dir = dirs[index % dirs.length];
    await makeFile(dir, index);
  }
  for (let index = 0; index < ignoredTarget; index += 1) {
    const ignoredName = [...IGNORED_NAMES][index % IGNORED_NAMES.size];
    const dir = path.join(root, ignoredName, `pkg-${index % 5}`);
    await mkdir(dir, { recursive: true });
    await touch(path.join(dir, `ignored-${index}.js`));
  }
  for (let index = 0; index < hiddenTarget; index += 1) {
    const dir = path.join(root, index % 2 === 0 ? ".hidden" : "src/.hidden");
    await mkdir(dir, { recursive: true });
    await touch(path.join(dir, `.secret-${index}.ts`));
  }
  const marker = [...IGNORED_NAMES][0];
  await writeFile(path.join(root, "package.json"), JSON.stringify({ name: "arc-perf-fixture", private: true }) + "\n");
  await writeFile(path.join(root, ".arcwatchignore"), "private/\n");
  await mkdir(path.join(root, "private"), { recursive: true });
  await touch(path.join(root, "private", "ignored.txt"));
  return { root, files: written, ignored: ignoredTarget, hidden: hiddenTarget, marker };
}

function createdAt(offset) {
  return new Date(Date.UTC(2026, 0, 1, 0, 0, offset)).toISOString();
}

export async function createAgentFixture(root, options = {}) {
  const threads = options.threads ?? 120;
  const itemsPerThread = options.itemsPerThread ?? 40;
  const longTranscriptItems = options.longTranscriptItems ?? 2400;
  const agentDir = path.join(root, "agent");
  const threadsDir = path.join(agentDir, "threads");
  await mkdir(threadsDir, { recursive: true });
  const project = {
    id: "project-perf",
    path: path.join(root, "workspace"),
    name: "perf-workspace",
    trusted: true,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  };
  await writeFile(path.join(agentDir, "projects.json"), JSON.stringify({ version: 1, projects: [project] }, null, 2) + "\n");
  await writeFile(path.join(agentDir, "providers.json"), JSON.stringify({ version: 1, providers: [] }, null, 2) + "\n");
  const summaries = [];
  for (let index = 0; index < threads; index += 1) {
    const id = `thread-perf-${String(index).padStart(3, "0")}`;
    const created = createdAt(index);
    const thread = {
      id,
      projectId: project.id,
      providerInstanceId: "opencode-default",
      title: `Perf chat ${index}`,
      permissionMode: "supervised",
      uiStatus: "idle",
      createdAt: created,
      updatedAt: created,
    };
    summaries.push(thread);
    const itemCount = index === 0 ? longTranscriptItems : itemsPerThread;
    const lines = [];
    for (let itemIndex = 0; itemIndex < itemCount; itemIndex += 1) {
      const kind = itemIndex % 4 === 0 ? "user" : itemIndex % 4 === 1 ? "assistant" : itemIndex % 4 === 2 ? "tool" : "assistant";
      const text = kind === "assistant" ? `Assistant response ${itemIndex} ${"x".repeat(160)}` : `Message ${itemIndex} ${"y".repeat(80)}`;
      lines.push(JSON.stringify({
        type: "item",
        item: {
          id: `item-${itemIndex}`,
          runId: "run-perf",
          kind,
          text,
          reasoning: kind === "assistant" && itemIndex % 8 === 3 ? `reasoning ${itemIndex}` : undefined,
          name: kind === "tool" ? "shell" : undefined,
          input: kind === "tool" ? { command: `echo ${itemIndex}` } : undefined,
          output: kind === "tool" ? `result ${itemIndex}` : undefined,
          status: kind === "tool" ? "success" : undefined,
          createdAt: created,
        },
      }));
    }
    lines.push(JSON.stringify({
      type: "run",
      run: {
        id: "run-perf",
        threadId: id,
        status: "completed",
        startedAt: created,
        endedAt: created,
      },
    }));
    await writeFile(path.join(threadsDir, `${id}.jsonl`), lines.join("\n") + "\n");
  }
  await writeFile(path.join(agentDir, "threads.json"), JSON.stringify({ version: 1, threads: summaries }, null, 2) + "\n");
  return { root: agentDir, threads, itemsPerThread, longTranscriptItems };
}

export async function createTranscriptFixture(file, options = {}) {
  const items = options.items ?? 10000;
  await mkdir(path.dirname(file), { recursive: true });
  const lines = [];
  for (let index = 0; index < items; index += 1) {
    lines.push(JSON.stringify({
      type: "item",
      item: {
        id: `stream-${index}`,
        runId: "run-stream",
        kind: index % 5 === 0 ? "user" : "assistant",
        text: `Stream fixture item ${index} ${"z".repeat(120)}`,
        createdAt: "2026-01-01T00:00:00.000Z",
      },
    }));
  }
  await writeFile(file, lines.join("\n") + "\n");
  return { file, items };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const target = process.argv[2] ?? "test-results/perf/fixtures";
  const root = path.resolve(process.cwd(), target);
  const workspace = await createWorkspaceFixture(path.join(root, "workspace"));
  const agents = await createAgentFixture(path.join(root, "agents"));
  const transcript = await createTranscriptFixture(path.join(root, "agents", "transcript-fixture.jsonl"));
  console.log(JSON.stringify({ root, workspace, agents, transcript }, null, 2));
}
