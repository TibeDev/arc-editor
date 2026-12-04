import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const watched = [
  "src/components/agents/",
  "src/lib/agents/",
  "src/remote/",
  "src/ui/",
  "src-tauri/src/agent/",
  "src-tauri/src/remote/",
];

let input = {};
try {
  input = JSON.parse(readFileSync(0, "utf8") || "{}");
} catch {
  input = {};
}
if (input.stop_hook_active) process.exit(0);

function git(args) {
  try {
    return execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  } catch {
    return "";
  }
}

const changed = [
  ...git(["diff", "--name-only", "HEAD"]).split("\n"),
  ...git(["ls-files", "--others", "--exclude-standard"]).split("\n"),
].filter((file) => file && watched.some((prefix) => file.startsWith(prefix)) && !/\/(AGENTS|CLAUDE)\.md$/.test(file));
if (!changed.length) process.exit(0);

function lastTurnMentionsParity(path) {
  if (!path) return false;
  let lines;
  try {
    lines = readFileSync(path, "utf8").trim().split("\n");
  } catch {
    return false;
  }
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    let entry;
    try {
      entry = JSON.parse(lines[index]);
    } catch {
      continue;
    }
    const content = entry?.message?.content;
    const isUserPrompt =
      entry?.type === "user" &&
      (typeof content === "string" || (Array.isArray(content) && content.some((part) => part?.type === "text")));
    if (isUserPrompt) return false;
    if (entry?.type === "assistant" && /arc-mobile/i.test(JSON.stringify(content ?? ""))) return true;
  }
  return false;
}

if (lastTurnMentionsParity(input.transcript_path)) process.exit(0);

process.stderr.write(
  `Agents or Remote files changed (${changed.slice(0, 5).join(", ")}${changed.length > 5 ? ", ..." : ""}). ` +
    "Run the arc-mobile parity check before finishing (.claude/skills/arc-mobile-parity/SKILL.md): ask the user whether arc-mobile needs the same change, or say why it does not apply.\n",
);
process.exit(2);
