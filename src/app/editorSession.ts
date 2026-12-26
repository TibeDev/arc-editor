import { readTextFile, stat } from "@tauri-apps/plugin-fs";
import {
  collectGroupIds,
  isLayoutNode,
  pruneLayout,
} from "../lib/splitLayout";
import type { GroupId, LayoutNode } from "../lib/splitLayout";
import { classifyTabKey, isRestorableViewTab } from "./tabs";
import { isImageName } from "./helpers";
import type { EditorGroup, OpenFile } from "./types";

export type EditorSession = {
  version: 1;
  groups: EditorGroup[];
  layout: LayoutNode;
  activeGroupId: GroupId;
};

export type RestoredEditorSession = {
  groups: EditorGroup[];
  layout: LayoutNode;
  activeGroupId: GroupId;
  openFiles: OpenFile[];
  contents: Map<string, string>;
};

const SESSION_VERSION = 1;
const SESSION_KEY_PREFIX = "arc.editorSession:";
const MAX_RESTORED_FILE_BYTES = 5 * 1024 * 1024;
const LEGACY_AGENTS_TAB_KEY = "internal:agents";

export type LoadedEditorSession = {
  session: EditorSession;
  openAgentsScreen: boolean;
  migrated: boolean;
};

/** Keeps a workspace restore from being overwritten by stale saves or restores. */
export class EditorSessionGate {
  private generation = 0;
  private readyWorkspace: string | null = null;

  begin(): number {
    this.readyWorkspace = null;
    this.generation += 1;
    return this.generation;
  }

  isCurrent(token: number): boolean {
    return token === this.generation;
  }

  complete(workspace: string, token: number): boolean {
    if (token !== this.generation) return false;
    this.readyWorkspace = workspace;
    return true;
  }

  canSave(workspace: string): boolean {
    return this.readyWorkspace === workspace;
  }
}

const sessionKey = (workspace: string) => `${SESSION_KEY_PREFIX}${workspace}`;

function isGroup(value: unknown): value is EditorGroup {
  if (!value || typeof value !== "object") return false;
  const group = value as Record<string, unknown>;
  return (
    typeof group.id === "string" &&
    group.id.length > 0 &&
    typeof group.activePath === "string" &&
    Array.isArray(group.tabs) &&
    group.tabs.every((tab) => typeof tab === "string")
  );
}

function normalizeGroup(group: EditorGroup): EditorGroup {
  const tabs = [...new Set(group.tabs.filter((tab) => tab.length > 0))];
  return {
    ...group,
    tabs,
    activePath: tabs.includes(group.activePath)
      ? group.activePath
      : (tabs.at(-1) ?? ""),
  };
}

function parseEditorSessionEntry(raw: string | null): LoadedEditorSession | null {
  if (!raw) return null;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!value || typeof value !== "object") return null;
  const session = value as Record<string, unknown>;
  if (
    session.version !== SESSION_VERSION ||
    !Array.isArray(session.groups) ||
    session.groups.length === 0 ||
    !isLayoutNode(session.layout) ||
    typeof session.activeGroupId !== "string"
  ) {
    return null;
  }
  const ids = new Set<string>();
  const groups: EditorGroup[] = [];
  let openAgentsScreen = false;
  let migrated = false;
  for (const value of session.groups) {
    if (!isGroup(value) || ids.has(value.id)) return null;
    ids.add(value.id);
    const hadAgentsTab = value.tabs.includes(LEGACY_AGENTS_TAB_KEY);
    const agentsActive =
      value.activePath === LEGACY_AGENTS_TAB_KEY && hadAgentsTab;
    if (hadAgentsTab) migrated = true;
    if (agentsActive) openAgentsScreen = true;
    groups.push(
      normalizeGroup({
        ...value,
        tabs: hadAgentsTab
          ? value.tabs.filter((tab) => tab !== LEGACY_AGENTS_TAB_KEY)
          : value.tabs,
        activePath:
          value.activePath === LEGACY_AGENTS_TAB_KEY ? "" : value.activePath,
      }),
    );
  }
  const layoutIds = new Set(collectGroupIds(session.layout));
  const kept = groups.filter((group) => layoutIds.has(group.id));
  const keptIds = new Set(kept.map((group) => group.id));
  const layout = pruneLayout(session.layout, keptIds);
  if (kept.length === 0 || !layout) return null;
  return {
    session: {
      version: SESSION_VERSION,
      groups: kept,
      layout,
      activeGroupId: keptIds.has(session.activeGroupId)
        ? session.activeGroupId
        : kept[0].id,
    },
    openAgentsScreen,
    migrated,
  };
}

export function parseEditorSession(raw: string | null): EditorSession | null {
  return parseEditorSessionEntry(raw)?.session ?? null;
}

export function parseEditorSessionWithMigration(
  raw: string | null,
): LoadedEditorSession | null {
  return parseEditorSessionEntry(raw);
}

export function loadEditorSession(workspace: string): EditorSession | null {
  try {
    return parseEditorSession(localStorage.getItem(sessionKey(workspace)));
  } catch {
    return null;
  }
}

export function loadEditorSessionWithMigration(
  workspace: string,
): LoadedEditorSession | null {
  try {
    return parseEditorSessionWithMigration(
      localStorage.getItem(sessionKey(workspace)),
    );
  } catch {
    return null;
  }
}

export function saveEditorSession(
  workspace: string,
  session: EditorSession,
): void {
  try {
    localStorage.setItem(sessionKey(workspace), JSON.stringify(session));
  } catch {
    // Storage can be full or unavailable; the session is best effort.
  }
}

function isRestorablePath(path: string): boolean {
  const normalized = path.replaceAll("\\", "/");
  if (normalized.startsWith("/") || /^[A-Za-z]:/.test(normalized)) {
    return false;
  }
  const parts = normalized.split("/");
  return parts.every((part) => part.length > 0 && part !== "." && part !== "..");
}

export async function restoreEditorSession(
  workspace: string,
  session: EditorSession,
): Promise<RestoredEditorSession | null> {
  const tabs = [...new Set(session.groups.flatMap((group) => group.tabs))];
  const restorable = new Set<string>();
  const openByPath = new Map<string, OpenFile>();
  const contents = new Map<string, string>();
  await Promise.all(
    tabs.map(async (tab) => {
      if (isRestorableViewTab(tab)) {
        restorable.add(tab);
        return;
      }
      if (classifyTabKey(tab) !== "file") return;
      if (!isRestorablePath(tab)) return;
      const name = tab.replaceAll("\\", "/").split("/").pop() ?? tab;
      try {
        const metadata = await stat(`${workspace}/${tab}`);
        if (!metadata.isFile) return;
        if (!isImageName(name)) {
          if (metadata.size > MAX_RESTORED_FILE_BYTES) return;
          contents.set(tab, await readTextFile(`${workspace}/${tab}`));
        }
        openByPath.set(tab, {
          path: tab,
          name,
          revision: 0,
          dirty: false,
        });
        restorable.add(tab);
      } catch {
        // The file was deleted or moved while Arc was closed.
      }
    }),
  );
  const groups = session.groups
    .map((group) => {
      const groupTabs = group.tabs.filter((tab) => restorable.has(tab));
      return {
        ...group,
        tabs: groupTabs,
        activePath: groupTabs.includes(group.activePath)
          ? group.activePath
          : (groupTabs.at(-1) ?? ""),
      };
    })
    .filter((group) => group.tabs.length > 0);
  if (groups.length === 0) return null;
  const groupIds = new Set(groups.map((group) => group.id));
  const layout =
    pruneLayout(session.layout, groupIds) ?? {
      type: "group" as const,
      groupId: groups[0].id,
    };
  return {
    groups,
    layout,
    activeGroupId: groupIds.has(session.activeGroupId)
      ? session.activeGroupId
      : groups[0].id,
    openFiles: tabs.flatMap((tab) => {
      const file = openByPath.get(tab);
      return file ? [file] : [];
    }),
    contents,
  };
}
