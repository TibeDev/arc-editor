import { readFileSync } from "node:fs";
import path from "node:path";

export const root = path.resolve(import.meta.dirname, "../..");

export function readHookInput() {
  try {
    return JSON.parse(readFileSync(0, "utf8") || "{}");
  } catch {
    return {};
  }
}

export function editedFile(input) {
  const file = input?.tool_input?.file_path ?? input?.tool_input?.notebook_path ?? "";
  if (!file) return "";
  return path.relative(root, path.resolve(root, file)).split(path.sep).join("/");
}
