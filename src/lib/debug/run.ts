import { extensionOf } from "../paths";

export const RUNNABLE_EXTENSIONS = ["js", "mjs", "cjs", "ts", "mts", "cts"] as const;

export function isRunnableFile(path: string): boolean {
  return (RUNNABLE_EXTENSIONS as readonly string[]).includes(extensionOf(path));
}

export function quoteShellArg(value: string): string {
  if (/^[\w@%+=:,./-]+$/.test(value)) return value;
  return `'${value.replaceAll("'", "'\\''")}'`;
}

export function activeFileRunCommand(relativePath: string): string | null {
  if (!isRunnableFile(relativePath)) return null;
  return `node ${quoteShellArg(relativePath)}`;
}
