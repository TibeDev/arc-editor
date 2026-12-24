import type {
  AgentFolder,
  AgentSidebarEntry,
  AgentThreadSummary,
} from "../../../../lib/agents/types";

export type ProjectTreeEntry =
  | { kind: "folder"; folder: AgentFolder; threads: AgentThreadSummary[] }
  | { kind: "thread"; thread: AgentThreadSummary };

export type ThreadDropTarget =
  | { kind: "folder"; folderId: string }
  | { kind: "thread"; threadId: string; after: boolean }
  | { kind: "root-end" };

const byOrder = (a: AgentThreadSummary, b: AgentThreadSummary) =>
  a.sortOrder - b.sortOrder || b.updatedAt.localeCompare(a.updatedAt);

const byRecent = (a: AgentThreadSummary, b: AgentThreadSummary) =>
  b.updatedAt.localeCompare(a.updatedAt);

export function buildProjectTree(
  projectId: string,
  threads: AgentThreadSummary[],
  folders: AgentFolder[],
): ProjectTreeEntry[] {
  const projectFolders = folders.filter((folder) => folder.projectId === projectId);
  const folderIds = new Set(projectFolders.map((folder) => folder.id));
  const children = new Map<string, AgentThreadSummary[]>();
  const rootThreads: AgentThreadSummary[] = [];
  for (const thread of threads) {
    if (
      thread.projectId !== projectId ||
      !thread.hasMessages ||
      thread.archivedAt ||
      thread.uiStatus === "working" ||
      thread.uiStatus === "needs-input"
    ) {
      continue;
    }
    const folderId =
      thread.folderId && folderIds.has(thread.folderId) ? thread.folderId : null;
    if (!folderId) {
      rootThreads.push(thread);
      continue;
    }
    const list = children.get(folderId) ?? [];
    list.push(thread);
    children.set(folderId, list);
  }
  const ordered: {
    sortOrder: number;
    updatedAt: string;
    entry: ProjectTreeEntry;
  }[] = [
    ...projectFolders.map((folder) => ({
      sortOrder: folder.sortOrder,
      updatedAt: folder.updatedAt,
      entry: {
        kind: "folder" as const,
        folder,
        threads: (children.get(folder.id) ?? []).sort(byOrder),
      },
    })),
    ...rootThreads.map((thread) => ({
      sortOrder: thread.sortOrder,
      updatedAt: thread.updatedAt,
      entry: { kind: "thread" as const, thread },
    })),
  ];
  return ordered
    .sort(
      (a, b) =>
        a.sortOrder - b.sortOrder || b.updatedAt.localeCompare(a.updatedAt),
    )
    .map(({ entry }) => entry);
}

export function splitActiveThreads(threads: AgentThreadSummary[]) {
  const active = threads.filter(
    (thread) => thread.hasMessages && !thread.archivedAt,
  );
  return {
    working: active
      .filter((thread) => thread.uiStatus === "working")
      .sort(byRecent),
    waiting: active
      .filter((thread) => thread.uiStatus === "needs-input")
      .sort(byRecent),
  };
}

export function flattenOrder(entries: ProjectTreeEntry[]): AgentSidebarEntry[] {
  const order: AgentSidebarEntry[] = [];
  for (const entry of entries) {
    if (entry.kind === "folder") {
      order.push({ kind: "folder", id: entry.folder.id });
      for (const thread of entry.threads) {
        order.push({
          kind: "thread",
          id: thread.id,
          folderId: entry.folder.id,
        });
      }
    } else {
      order.push({ kind: "thread", id: entry.thread.id });
    }
  }
  return order;
}

export function filterProjectTree(
  entries: ProjectTreeEntry[],
  search: string,
): ProjectTreeEntry[] {
  if (!search) return entries;
  return entries.flatMap((entry): ProjectTreeEntry[] => {
    if (entry.kind === "thread") {
      return entry.thread.title.toLowerCase().includes(search) ? [entry] : [];
    }
    if (entry.folder.name.toLowerCase().includes(search)) return [entry];
    const threads = entry.threads.filter((thread) =>
      thread.title.toLowerCase().includes(search),
    );
    return threads.length ? [{ ...entry, threads }] : [];
  });
}

export function moveThread(
  entries: ProjectTreeEntry[],
  threadId: string,
  target: ThreadDropTarget,
): ProjectTreeEntry[] {
  if (target.kind === "thread" && target.threadId === threadId) return entries;
  let moved: AgentThreadSummary | undefined;
  const without: ProjectTreeEntry[] = [];
  for (const entry of entries) {
    if (entry.kind === "thread") {
      if (entry.thread.id === threadId) {
        moved = entry.thread;
        continue;
      }
      without.push(entry);
      continue;
    }
    const index = entry.threads.findIndex((thread) => thread.id === threadId);
    if (index < 0) {
      without.push(entry);
      continue;
    }
    moved = entry.threads[index];
    without.push({
      ...entry,
      threads: entry.threads.filter((_, position) => position !== index),
    });
  }
  if (!moved) return entries;
  const thread = moved;
  if (target.kind === "folder") {
    return without.map((entry) =>
      entry.kind === "folder" && entry.folder.id === target.folderId
        ? { ...entry, threads: [thread, ...entry.threads] }
        : entry,
    );
  }
  if (target.kind === "root-end") {
    return [...without, { kind: "thread", thread }];
  }
  const rootIndex = without.findIndex(
    (entry) => entry.kind === "thread" && entry.thread.id === target.threadId,
  );
  if (rootIndex >= 0) {
    const at = target.after ? rootIndex + 1 : rootIndex;
    return [
      ...without.slice(0, at),
      { kind: "thread", thread },
      ...without.slice(at),
    ];
  }
  return without.map((entry) => {
    if (entry.kind !== "folder") return entry;
    const index = entry.threads.findIndex(
      (thread) => thread.id === target.threadId,
    );
    if (index < 0) return entry;
    const threads = [...entry.threads];
    threads.splice(target.after ? index + 1 : index, 0, thread);
    return { ...entry, threads };
  });
}

export function moveFolder(
  entries: ProjectTreeEntry[],
  folderId: string,
  target: { kind: "folder"; folderId: string; after: boolean } | { kind: "thread"; threadId: string; after: boolean },
): ProjectTreeEntry[] {
  const from = entries.findIndex(
    (entry) => entry.kind === "folder" && entry.folder.id === folderId,
  );
  if (from < 0) return entries;
  const folder = entries[from];
  const without = entries.filter((_, index) => index !== from);
  const targetIndex = without.findIndex((entry) =>
    target.kind === "folder"
      ? entry.kind === "folder" && entry.folder.id === target.folderId
      : entry.kind === "thread" && entry.thread.id === target.threadId,
  );
  if (targetIndex < 0) return entries;
  without.splice(target.after ? targetIndex + 1 : targetIndex, 0, folder);
  return without;
}
