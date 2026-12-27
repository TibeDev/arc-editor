import agentKit from "../../../docs/ARC_AGENT_KIT.md?raw";
import pluginApi from "../../../docs/PLUGIN_API.md?raw";
import type { BuilderTarget } from "./builders";

export const AGENT_KIT_FILES = {
  "kit.md": agentKit,
  "plugin-api.md": pluginApi,
};

const TARGET_LABELS: Record<BuilderTarget, string> = {
  plugin: "plugin",
  theme: "color theme",
  "app-theme": "app theme",
};

export function launchPrompt(target: BuilderTarget): string {
  return `Read brief.md and kit.md, then build the requested Arc ${TARGET_LABELS[target]}. Follow kit.md exactly, including its install confirmation step.`;
}

export function freeAiPrompt(target: BuilderTarget, brief: string): string {
  const api = target === "plugin"
    ? `\n---\n\n# plugin-api.md\n\n${pluginApi.trim()}\n`
    : "";
  return `# Arc build task for a free chat AI

You cannot access the user's computer. Do not run commands or try to install anything.
Return every required file as its own complete fenced code block, with the exact relative path on the line before it.

---

${brief.trim()}

---

# kit.md

${agentKit.trim()}
${api}
---

# Output format

1. Each artifact file, complete, in its own fenced code block.
2. A short numbered guide: where to save each file and how to install it in Arc (Plugin manager, Theme maker, or the app theme folder).
Do not ask to install it yourself. Do not omit the final guide.
`;
}

export function freeAiPromptFile(target: BuilderTarget, id: string): string {
  return `arc-${target}-${id}-prompt.md`;
}

export type CreationKind = "theme" | "app-theme" | "plugin";

const CREATION_SECTIONS: Record<CreationKind, string[]> = {
  theme: ["Theme anatomy"],
  "app-theme": ["App theme anatomy"],
  plugin: ["Hard rules", "Plugin anatomy", "Plugin API map"],
};

/** The ARC_AGENT_KIT.md sections that describe one kind of artifact, joined in kit order. */
export function creationGuide(kind: CreationKind): string {
  const headings = CREATION_SECTIONS[kind];
  if (!headings) throw new Error(`Unknown creation kind: ${String(kind)}`);
  return agentKit
    .split(/^(?=## )/m)
    .filter((section) => headings.some((heading) => section.startsWith(`## ${heading}\n`)))
    .map((section) => section.trim())
    .join("\n\n");
}

