import { basename, extensionOf } from "../paths";
import { quoteShellArg, isRunnableFile } from "./run";
import type { PackageManager, PackageScript } from "./run";

export type LaunchVariableContext = {
  workspaceFolder: string;
  activeFile?: string;
};

export type LaunchConfiguration = {
  name: string;
  type: string;
  request: string;
  program?: string;
  script?: string;
  packageManager?: string;
  args: string[];
  runtimeArgs: string[];
  cwd?: string;
  env: Record<string, string>;
};

export type LaunchConfigRow = {
  index: number;
  name: string;
  type: string;
  request: string;
  program?: string;
  script?: string;
  packageManager?: string;
  args: string[];
  runtimeArgs: string[];
  cwd?: string;
  env: Record<string, string>;
  raw: Record<string, unknown>;
  error?: string;
};

export type LaunchConfigParseResult =
  | { ok: true; version: string; configurations: LaunchConfigRow[] }
  | { ok: false; error: string; configurations: LaunchConfigRow[] };

export type AutoConfig = {
  id: string;
  name: string;
  type: "node";
  request: "launch";
  program?: string;
  script?: string;
  packageManager?: string;
};

export type DebugConfigView = {
  id: string;
  name: string;
  source: "auto" | "launch";
  type?: string;
  error?: string;
  missingPlugin?: boolean;
  runnable: boolean;
  auto?: AutoConfig;
  row?: LaunchConfigRow;
  resolved?: LaunchConfiguration;
};

export const LAUNCH_JSON_TEMPLATE = `${JSON.stringify(
  { version: "0.1.0", configurations: [] },
  null,
  2,
)}\n`;

function normalizeSlashes(value: string): string {
  return value.replaceAll("\\", "/");
}

export function absoluteFilePath(workspaceFolder: string, relativePath: string): string {
  const relative = normalizeSlashes(relativePath).replace(/^\/+/, "");
  if (/^(?:[A-Za-z]:)?\//.test(relativePath)) return relativePath;
  const base = workspaceFolder.replace(/[\\/]+$/, "");
  return base ? `${base}/${relative}` : relative;
}

export function relativeFilePath(workspaceFolder: string, absolutePath: string): string {
  const normalizedWorkspace = normalizeSlashes(workspaceFolder).replace(/\/+$/, "");
  const normalizedPath = normalizeSlashes(absolutePath);
  if (normalizedPath === normalizedWorkspace) return "";
  const prefix = `${normalizedWorkspace}/`;
  if (normalizedPath.startsWith(prefix)) return normalizedPath.slice(prefix.length);
  return normalizedPath.replace(/^\/+/, "");
}

function fileVariables(context: LaunchVariableContext) {
  if (!context.activeFile) return null;
  const file = normalizeSlashes(context.activeFile);
  const name = basename(file);
  const extension = extensionOf(name);
  return {
    file: context.activeFile,
    fileBasename: name,
    fileBasenameNoExtension: extension ? name.slice(0, -(extension.length + 1)) : name,
    fileDirname: normalizeSlashes(context.activeFile).replace(/\/[^/]*$/, ""),
    relativeFile: relativeFilePath(context.workspaceFolder, context.activeFile),
  };
}

export function substituteLaunchVariables(
  value: string,
  context: LaunchVariableContext,
): string {
  const variables = fileVariables(context);
  return value.replaceAll(
    /\$\{(workspaceFolder|file|fileBasename|fileBasenameNoExtension|fileDirname|relativeFile)\}/g,
    (match, name: string) => {
      if (name === "workspaceFolder") return context.workspaceFolder;
      if (!variables) return match;
      return variables[name as keyof typeof variables];
    },
  );
}

function readStringArray(value: unknown): string[] | null {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) return null;
  const result: string[] = [];
  for (const entry of value as unknown[]) {
    if (typeof entry !== "string") return null;
    result.push(entry);
  }
  return result;
}

function readEnv(value: unknown): Record<string, string> | null {
  if (value === undefined || value === null) return {};
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const result: Record<string, string> = {};
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    if (typeof entry !== "string") return null;
    result[key] = entry;
  }
  return result;
}

function parseRow(value: unknown, index: number): LaunchConfigRow {
  const raw =
    value && typeof value === "object" && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {};
  const name = typeof raw.name === "string" && raw.name.trim() ? raw.name.trim() : "Unnamed configuration";
  const type = typeof raw.type === "string" ? raw.type.trim() : "";
  const request = typeof raw.request === "string" && raw.request.trim() ? raw.request.trim() : "launch";
  const program = typeof raw.program === "string" && raw.program.trim() ? raw.program.trim() : undefined;
  const script = typeof raw.script === "string" && raw.script.trim() ? raw.script.trim() : undefined;
  const packageManager =
    typeof raw.packageManager === "string" && raw.packageManager.trim()
      ? raw.packageManager.trim()
      : undefined;
  const cwd = typeof raw.cwd === "string" && raw.cwd.trim() ? raw.cwd.trim() : undefined;
  const args = readStringArray(raw.args);
  const runtimeArgs = readStringArray(raw.runtimeArgs);
  const env = readEnv(raw.env);
  let error: string | undefined;
  if (!type) error = "Add a debug type.";
  else if (!value || typeof value !== "object" || Array.isArray(value)) error = "Configuration must be an object.";
  else if (request !== "launch") error = "Only launch configurations are supported.";
  else if (program && script) error = "Use either program or script, not both.";
  else if (!program && !script) error = "Add a program or script.";
  else if (args === null) error = "args must be an array of strings.";
  else if (runtimeArgs === null) error = "runtimeArgs must be an array of strings.";
  else if (env === null) error = "env must contain string values.";
  else if (raw.cwd !== undefined && typeof raw.cwd !== "string") error = "cwd must be a string.";
  const row: LaunchConfigRow = {
    index,
    name,
    type,
    request,
    program,
    script,
    packageManager,
    args: args ?? [],
    runtimeArgs: runtimeArgs ?? [],
    cwd,
    env: env ?? {},
    raw,
  };
  if (error) row.error = error;
  return row;
}

export function parseLaunchJson(text: string): LaunchConfigParseResult {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return {
      ok: false,
      error: "Could not parse .arc/launch.json. Fix the JSON syntax or edit the file.",
      configurations: [],
    };
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return {
      ok: false,
      error: ".arc/launch.json must contain a JSON object with a configurations array.",
      configurations: [],
    };
  }
  const object = value as Record<string, unknown>;
  if (!Array.isArray(object.configurations)) {
    return {
      ok: false,
      error: ".arc/launch.json needs a configurations array.",
      configurations: [],
    };
  }
  const version = typeof object.version === "string" ? object.version : "0.1.0";
  return {
    ok: true,
    version,
    configurations: object.configurations.map((entry, index) => parseRow(entry, index)),
  };
}

export function resolveLaunchConfiguration(
  row: LaunchConfigRow,
  context: LaunchVariableContext,
): LaunchConfiguration {
  const substitute = (value: string) => substituteLaunchVariables(value, context);
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(row.env)) {
    env[key] = substitute(value);
  }
  const configuration: LaunchConfiguration = {
    name: substitute(row.name),
    type: row.type,
    request: row.request,
    args: row.args.map(substitute),
    runtimeArgs: row.runtimeArgs.map(substitute),
    cwd: row.cwd ? substitute(row.cwd) : context.workspaceFolder,
    env,
  };
  if (row.program) configuration.program = substitute(row.program);
  if (row.script) configuration.script = substitute(row.script);
  if (row.packageManager) configuration.packageManager = substitute(row.packageManager);
  return configuration;
}

export function buildAutoConfigs({
  workspaceFolder,
  activeFile,
  scripts,
  packageManager,
  nodeAdapterAvailable,
}: {
  workspaceFolder: string;
  activeFile?: string;
  scripts: readonly PackageScript[];
  packageManager: PackageManager;
  nodeAdapterAvailable: boolean;
}): AutoConfig[] {
  if (!nodeAdapterAvailable || !workspaceFolder) return [];
  const configs: AutoConfig[] = [];
  if (activeFile && isRunnableFile(activeFile)) {
    const name = basename(activeFile);
    configs.push({
      id: `auto:file:${activeFile}`,
      name: `Debug ${name}`,
      type: "node",
      request: "launch",
      program: absoluteFilePath(workspaceFolder, activeFile),
    });
  }
  for (const script of scripts) {
    configs.push({
      id: `auto:script:${packageManager}:${script.name}`,
      name: `Debug ${packageManager} ${script.name}`,
      type: "node",
      request: "launch",
      script: script.name,
      packageManager,
    });
  }
  return configs;
}

export function runCommandForConfiguration(
  configuration: Pick<LaunchConfiguration, "type" | "program" | "script" | "packageManager">,
  workspaceFolder: string,
): string | null {
  if (configuration.type !== "node") return null;
  if (configuration.script) {
    const packageManager = configuration.packageManager ?? "npm";
    return `${packageManager} run ${quoteShellArg(configuration.script)}`;
  }
  if (configuration.program) {
    const relative = relativeFilePath(workspaceFolder, configuration.program);
    return `node ${quoteShellArg(relative || configuration.program)}`;
  }
  return null;
}
