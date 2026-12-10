import type { DiskFile } from "../lib/files";
import type { GroupId } from "../lib/splitLayout";

export type ImportResult = {
  name: string;
  path: string | null;
  error: string | null;
};
export type FsEvent = {
  root: string;
  kind: "created" | "removed" | "renamed" | "modified";
  paths: string[];
  isDir?: boolean;
};
export type OpenFile = {
  path: string;
  name: string;
  revision: number;
  dirty: boolean;
};
export type EditorFile = OpenFile & { content: string };
export type TerminalSession = {
  id: string;
  key: string;
  cwd: string;
  title: string;
  command?: string;
};
export type EditorGroup = { id: GroupId; activePath: string; tabs: string[] };
export type NewItemKind = "file" | "folder";
export type ContextMenuState = { x: number; y: number; target?: DiskFile };
export type FileClipboard = { entries: DiskFile[]; workspace: string };
export type DeletedEntry = {
  originalPath: string;
  trashedPath: string;
  entry: DiskFile;
};
export type UndoBatch = { workspace: string; entries: DeletedEntry[] };
