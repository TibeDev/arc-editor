import type { DiskFile } from "../lib/files";
import { pathRemap } from "./helpers";
import type { FsEvent } from "./types";

export type FsEventPlan = {
  created: DiskFile[];
  modified: string[];
  removals: string[];
  renames: Map<string, string>;
  rootGone: boolean;
};

export function planFsEvents(
  events: FsEvent[],
  root: string,
  showHiddenFiles: boolean,
): FsEventPlan {
  const hidden = (relativePath: string) =>
    !showHiddenFiles &&
    relativePath.split("/").some((part) => part.startsWith("."));
  const relative = (absolutePath: string) =>
    absolutePath.startsWith(`${root}/`)
      ? absolutePath.slice(root.length + 1)
      : absolutePath === root
        ? ""
        : "";
  const removals: string[] = [];
  const created: DiskFile[] = [];
  const renames = new Map<string, string>();
  const modified: string[] = [];
  let rootGone = false;

  for (const event of events) {
    if (event.root !== root) continue;
    if (event.kind === "modified") {
      const relativePath = relative(event.paths[0]);
      if (relativePath) modified.push(relativePath);
      continue;
    }
    if (event.kind === "removed") {
      const relativePath = relative(event.paths[0]);
      removals.push(relativePath);
      if (!relativePath) rootGone = true;
      continue;
    }
    if (event.kind === "created") {
      const relativePath = relative(event.paths[0]);
      if (relativePath && !hidden(relativePath)) {
        created.push({
          name: relativePath.split("/").at(-1) ?? relativePath,
          path: relativePath,
          kind: event.isDir ? "directory" : "file",
        });
      }
      continue;
    }
    if (event.kind === "renamed") {
      const from = relative(event.paths[0]);
      const to = relative(event.paths[1] ?? "");
      if (!to) continue;
      renames.set(from, to);
      removals.push(from);
      if (!hidden(to)) {
        created.push({
          name: to.split("/").at(-1) ?? to,
          path: to,
          kind: event.isDir ? "directory" : "file",
        });
      }
    }
  }

  return { created, modified, removals, renames, rootGone };
}

export function remapPathForRenames(renames: Map<string, string>) {
  return (path: string) => {
    let next = path;
    for (const [from, to] of renames) next = pathRemap(from, to, true)(next);
    return next;
  };
}

export function isRemovedPath(path: string, removals: string[]) {
  return removals.some(
    (removed) =>
      removed && (path === removed || path.startsWith(`${removed}/`)),
  );
}

export function remapSelectionPath(
  path: string,
  renames: Map<string, string>,
  removals: string[],
) {
  const remapped = remapPathForRenames(renames)(path);
  return isRemovedPath(remapped, removals) ? "" : remapped;
}

export function touchesRename(path: string, renames: Map<string, string>) {
  for (const from of renames.keys()) {
    if (from && (path === from || path.startsWith(`${from}/`))) return true;
  }
  return false;
}
