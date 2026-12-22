import { basename, extensionOf } from "../paths";

export const RUNNABLE_EXTENSIONS = ["js", "mjs", "cjs", "ts", "mts", "cts"] as const;

export type PackageManager = "npm" | "pnpm" | "yarn" | "bun";

export type PackageScript = {
  name: string;
  command: string;
};

export type PackageManifest = {
  scripts: PackageScript[];
};

export type RunItem = {
  id: string;
  label: string;
  kind: "file" | "script";
  command: string;
  file?: string;
  script?: string;
};

export function isRunnableFile(path: string): boolean {
  return (RUNNABLE_EXTENSIONS as readonly string[]).includes(extensionOf(path));
}

export function parsePackageManifest(text: string | null): PackageManifest {
  if (!text) return { scripts: [] };
  try {
    const value = JSON.parse(text) as { scripts?: unknown } | null;
    const scripts = value && typeof value === "object" ? value.scripts : undefined;
    if (!scripts || typeof scripts !== "object" || Array.isArray(scripts)) {
      return { scripts: [] };
    }
    return {
      scripts: Object.entries(scripts as Record<string, unknown>)
        .filter((entry): entry is [string, string] => typeof entry[1] === "string")
        .map(([name, command]) => ({ name, command })),
    };
  } catch {
    return { scripts: [] };
  }
}

export function detectPackageManager(fileNames: readonly string[]): PackageManager {
  const files = new Set(fileNames);
  if (files.has("pnpm-lock.yaml")) return "pnpm";
  if (files.has("yarn.lock")) return "yarn";
  if (files.has("bun.lock") || files.has("bun.lockb")) return "bun";
  return "npm";
}

export function quoteShellArg(value: string): string {
  if (/^[\w@%+=:,./-]+$/.test(value)) return value;
  return `'${value.replaceAll("'", "'\\''")}'`;
}

export function activeFileRunCommand(relativePath: string): string | null {
  if (!isRunnableFile(relativePath)) return null;
  return `node ${quoteShellArg(relativePath)}`;
}

export function scriptRunCommand(
  packageManager: PackageManager,
  script: string,
  args: readonly string[] = [],
): string {
  return [packageManager, "run", quoteShellArg(script), ...args.map(quoteShellArg)].join(" ");
}

export function buildRunItems(
  activeFile: string | undefined,
  manifest: PackageManifest,
  packageManager: PackageManager,
): RunItem[] {
  const items: RunItem[] = [];
  if (activeFile && isRunnableFile(activeFile)) {
    const command = activeFileRunCommand(activeFile);
    if (command) {
      items.push({
        id: `file:${activeFile}`,
        label: `Run ${basename(activeFile)}`,
        kind: "file",
        command,
        file: activeFile,
      });
    }
  }
  for (const script of manifest.scripts) {
    items.push({
      id: `script:${script.name}`,
      label: `${packageManager} run ${script.name}`,
      kind: "script",
      command: scriptRunCommand(packageManager, script.name),
      script: script.name,
    });
  }
  return items;
}
