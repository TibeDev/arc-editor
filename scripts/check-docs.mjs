import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const allowlist = JSON.parse(readFileSync(path.join(root, "scripts/docs-allowlist.json"), "utf8"));
const failures = [];
const rel = (file) => path.relative(root, file).split(path.sep).join("/");
const read = (file) => readFileSync(path.join(root, file), "utf8");

function walk(directory, keep) {
  const out = [];
  if (!existsSync(directory)) return out;
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (["node_modules", "target", "gen", "dist", "remote-dist", ".git", "worktrees"].includes(entry.name)) continue;
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) out.push(...walk(full, keep));
    else if (keep(entry.name)) out.push(full);
  }
  return out;
}

const docs = [
  "AGENTS.md",
  "CLAUDE.md",
  "DESIGN_SYSTEM.md",
  ...walk(path.join(root, "src"), (name) => name === "AGENTS.md").map(rel),
  ...walk(path.join(root, "src-tauri/src"), (name) => name === "AGENTS.md").map(rel),
  ...walk(path.join(root, "docs"), (name) => name.endsWith(".md")).map(rel),
  ...walk(path.join(root, ".claude"), (name) => name.endsWith(".md")).map(rel),
].filter((file, index, all) => existsSync(path.join(root, file)) && all.indexOf(file) === index);

const handlerBlock = read("src-tauri/src/lib.rs").match(/generate_handler!\[([\s\S]*?)\]\)/);
if (!handlerBlock) failures.push("src-tauri/src/lib.rs: generate_handler! not found");
const handlerCommands = new Set(
  (handlerBlock?.[1] ?? "")
    .split(",")
    .map((entry) => entry.trim().split("::").pop())
    .filter(Boolean),
);
const rpcMethods = new Set(
  [...read("src-tauri/src/remote/rpc.rs").matchAll(/name:\s*"([a-z][a-z0-9_]+)"|"([a-z][a-z0-9_]+)"\s*(?:=>|\|)/g)].map((match) => match[1] ?? match[2]),
);
const knownCommands = new Set([...handlerCommands, ...rpcMethods]);
const commandPrefix =
  /^(workspace|github|plugin|terminal|agent|remote|push|updater|preview|app|watch|unwatch|open|set|save)_[a-z0-9_]+$/;

const frontendText = walk(path.join(root, "src"), (name) => /\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name))
  .map((file) => readFileSync(file, "utf8"))
  .join("\n");
for (const command of handlerCommands) {
  const quoted = new RegExp(`["'\`]${command}["'\`]`);
  if (quoted.test(frontendText) || rpcMethods.has(command)) continue;
  if (allowlist.unusedCommands?.[command]) continue;
  failures.push(`generate_handler!: ${command} is not called from src/ or the remote RPC table (allowlist it in scripts/docs-allowlist.json with a reason)`);
}
for (const command of Object.keys(allowlist.unusedCommands ?? {})) {
  if (!handlerCommands.has(command) && !rpcMethods.has(command)) {
    failures.push(`scripts/docs-allowlist.json: unusedCommands lists ${command}, which no longer exists`);
  }
}

const ignoredPaths = new Set(allowlist.paths ?? []);
const ignoredPathPrefixes = allowlist.pathPrefixes ?? [];
function pathExists(token, doc) {
  const clean = token.replace(/[:#].*$/, "").replace(/\/$/, "");
  const bases = [root, path.join(root, path.dirname(doc)), path.join(root, "src"), path.join(root, "src-tauri")];
  return bases.some((base) => existsSync(path.join(base, clean)));
}

function looksLikePath(token) {
  if (!token.includes("/") || /\s/.test(token)) return false;
  if (/^[a-z]+:\/\//i.test(token) || token.includes("://")) return false;
  if (/^[$~%/.<@]/.test(token) && !token.startsWith("./") && !token.startsWith(".claude/") && !token.startsWith(".github/") && !token.startsWith(".githooks/")) return false;
  if (/[*{}<>|\\()=,'"]/.test(token)) return false;
  if (!/^[\w.@/-]+$/.test(token)) return false;
  if (/^@[\w-]+\//.test(token)) return false;
  return !ignoredPathPrefixes.some((prefix) => token.startsWith(prefix));
}

for (const doc of docs) {
  const text = read(doc).replaceAll(/```[\s\S]*?```/g, "");
  for (const match of text.matchAll(/`([^`\n]+)`/g)) {
    const token = match[1].trim();
    if (looksLikePath(token) && !ignoredPaths.has(token) && !pathExists(token, doc)) failures.push(`${doc}: path \`${token}\` does not exist`);
    if (commandPrefix.test(token) && !knownCommands.has(token) && !(allowlist.notCommands ?? []).includes(token)) {
      failures.push(`${doc}: \`${token}\` looks like a Tauri command but is not in generate_handler! or the remote RPC table`);
    }
  }
}

const agents = read("AGENTS.md");
const packageVersion = JSON.parse(read("package.json")).version;
const versionMention = agents.match(/version `([^`]+)`/);
if (!versionMention) failures.push("AGENTS.md: no `version \\`x.y.z\\`` mention found");
else if (versionMention[1] !== packageVersion) {
  failures.push(`AGENTS.md: version ${versionMention[1]} does not match package.json ${packageVersion}`);
}
const settingsVersion = read("src/lib/settings.ts").match(/APP_SETTINGS_VERSION = (\d+)/)?.[1];
for (const doc of docs) {
  for (const match of read(doc).matchAll(/APP_SETTINGS_VERSION`[^\n]*?currently `(\d+)`/g)) {
    if (match[1] !== settingsVersion) {
      failures.push(`${doc}: APP_SETTINGS_VERSION ${match[1]} does not match src/lib/settings.ts ${settingsVersion}`);
    }
  }
}

const skillsDir = path.join(root, ".claude/skills");
const skillFolders = existsSync(skillsDir)
  ? readdirSync(skillsDir).filter((name) => statSync(path.join(skillsDir, name)).isDirectory())
  : [];
const routedSkills = new Set([...agents.matchAll(/\.claude\/skills\/([\w-]+)\/SKILL\.md/g)].map((match) => match[1]));
for (const skill of skillFolders) {
  if (!existsSync(path.join(skillsDir, skill, "SKILL.md"))) failures.push(`.claude/skills/${skill}: missing SKILL.md`);
  if (!routedSkills.has(skill)) failures.push(`AGENTS.md: skill .claude/skills/${skill}/SKILL.md is not in the routing table`);
}
for (const skill of routedSkills) {
  if (!skillFolders.includes(skill)) failures.push(`AGENTS.md: routed skill ${skill} has no folder in .claude/skills/`);
}

const statuses = new Set(["draft", "approved", "in-progress", "done", "superseded"]);
for (const file of walk(path.join(root, "plans"), (name) => name.endsWith(".md")).map(rel)) {
  if (file === "plans/README.md") continue;
  const archived = file.startsWith("plans/archive/");
  const front = read(file).match(/^---\n([\s\S]*?)\n---/);
  const status = front?.[1].match(/^status:\s*(\S+)/m)?.[1];
  if (!status || !statuses.has(status)) {
    failures.push(`${file}: missing or invalid status frontmatter (${[...statuses].join(", ")})`);
    continue;
  }
  if (!archived && (status === "done" || status === "superseded")) {
    failures.push(`${file}: status ${status} belongs in plans/archive/`);
  }
  if (archived && status !== "done" && status !== "superseded") {
    failures.push(`${file}: archived plans must be done or superseded, found ${status}`);
  }
}

if (failures.length) {
  console.error("Docs drift check failed:\n" + failures.map((line) => `- ${line}`).join("\n"));
  process.exit(1);
}
console.log(`Docs drift check passed (${docs.length} docs, ${handlerCommands.size} commands, ${skillFolders.length} skills).`);
