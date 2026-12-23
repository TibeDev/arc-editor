import { isTauri } from "@tauri-apps/api/core";
import { useCallback, useRef, useState } from "react";
import type {
  PreviewBrowserTab,
  PreviewTab,
} from "../../components/Browser";
import type { GroupId } from "../../lib/splitLayout";
import type { EditorGroup, TerminalSession } from "../types";
import { AGENTS_TAB_KEY, PREVIEW_PREFIX, TERMINAL_PREFIX } from "../constants";

export function useTerminalsAndPreviews({
  workspace,
  activeGroupId,
  groups,
  showTab,
  createSplitGroup,
  emitEvent,
  setMessage,
}: {
  workspace: string;
  activeGroupId: GroupId;
  groups: EditorGroup[];
  showTab: (key: string, groupId?: GroupId) => void;
  createSplitGroup: (
    targetId: GroupId,
    placement: { direction: "vertical" | "horizontal"; after: boolean },
    ratio?: number,
  ) => GroupId;
  emitEvent: (event: string, payload: unknown) => void;
  setMessage: (update: string | ((current: string) => string)) => void;
}) {
  const [terminals, setTerminals] = useState<TerminalSession[]>([]);
  const [previews, setPreviews] = useState<PreviewTab[]>([]);
  const previewsRef = useRef<PreviewTab[]>([]);
  const commitPreviews = (
    update: (current: PreviewTab[]) => PreviewTab[],
  ) => {
    const next = update(previewsRef.current);
    previewsRef.current = next;
    setPreviews(next);
  };
  const previewCounter = useRef(0);
  const browserTabCounter = useRef(0);
  const terminalCounter = useRef(0);

  const updateTerminalTitle = useCallback((id: string, title: string) => {
    setTerminals((current) =>
      current.map((terminal) =>
        terminal.id === id ? { ...terminal, title } : terminal,
      ),
    );
  }, []);

  const openTerminal = (
    command?: string,
    title = "Terminal",
    cwd = workspace,
    groupId?: GroupId,
  ): string | null => {
    if (!isTauri()) {
      setMessage("Terminal sessions are available in Arc desktop.");
      return null;
    }
    const id = `terminal-${Date.now()}-${++terminalCounter.current}`;
    const targetGroupId = groupId ?? activeGroupId;
    const session = {
      id,
      key: `${TERMINAL_PREFIX}${id}`,
      cwd,
      title,
      command,
    };
    setTerminals((current) => [...current, session]);
    showTab(session.key, targetGroupId);
    emitEvent("terminal:opened", { id });
    return id;
  };

  const openProjectTerminal = (path: string) => {
    if (!isTauri()) {
      setMessage("Terminal sessions are available in Arc desktop.");
      return;
    }
    const agentsGroup = groups.find(
      (group) => group.activePath === AGENTS_TAB_KEY,
    );
    const targetGroupId = createSplitGroup(agentsGroup?.id ?? activeGroupId, {
      direction: "horizontal",
      after: true,
    });
    openTerminal(undefined, "Terminal", path, targetGroupId);
  };

  const runTerminalGroupRef = useRef<GroupId | null>(null);
  const openRunTerminal = (
    command?: string,
    title = "Terminal",
    cwd = workspace,
  ): string | null => {
    if (!isTauri()) return openTerminal(command, title, cwd);
    const tracked = runTerminalGroupRef.current;
    const existing = tracked
      ? groups.find(
          (group) =>
            group.id === tracked &&
            group.tabs.some((key) => key.startsWith(TERMINAL_PREFIX)),
        )
      : undefined;
    if (existing) return openTerminal(command, title, cwd, existing.id);
    const groupId = createSplitGroup(
      activeGroupId,
      { direction: "horizontal", after: true },
      0.68,
    );
    runTerminalGroupRef.current = groupId;
    return openTerminal(command, title, cwd, groupId);
  };

  const newBrowserTab = (url = ""): PreviewBrowserTab => ({
    id: `browser-${Date.now()}-${++browserTabCounter.current}`,
    url,
    title: "",
  });

  const openPreview = (url = "") => {
    const activeGroup = groups.find((group) => group.id === activeGroupId);
    const existing =
      previewsRef.current.find((preview) =>
        activeGroup?.tabs.includes(preview.key),
      ) ?? previewsRef.current[0];
    const browserTab = newBrowserTab(url);
    if (existing) {
      const existingGroup = groups.find((group) =>
        group.tabs.includes(existing.key),
      );
      commitPreviews((current) =>
        current.map((preview) =>
          preview.key === existing.key
            ? {
                ...preview,
                tabs: [...preview.tabs, browserTab],
                activeId: browserTab.id,
              }
            : preview,
        ),
      );
      showTab(existing.key, existingGroup?.id);
      return;
    }
    const key = `${PREVIEW_PREFIX}${Date.now()}-${++previewCounter.current}`;
    commitPreviews((current) => [
      ...current,
      { key, tabs: [browserTab], activeId: browserTab.id },
    ]);
    showTab(key);
  };

  const addPreviewTab = (key: string, url = "") => {
    const browserTab = newBrowserTab(url);
    commitPreviews((current) =>
      current.map((preview) =>
        preview.key === key
          ? {
              ...preview,
              tabs: [...preview.tabs, browserTab],
              activeId: browserTab.id,
            }
          : preview,
      ),
    );
    showTab(key);
  };

  const updatePreview = (
    key: string,
    tabId: string,
    patch: Partial<Pick<PreviewBrowserTab, "url" | "title">>,
  ) => {
    commitPreviews((current) =>
      current.map((preview) =>
        preview.key === key
          ? {
              ...preview,
              tabs: preview.tabs.map((browserTab) =>
                browserTab.id === tabId
                  ? { ...browserTab, ...patch }
                  : browserTab,
              ),
            }
          : preview,
      ),
    );
  };

  const closePreviewTab = (key: string, tabId: string) => {
    commitPreviews((current) =>
      current.map((preview) => {
        if (preview.key !== key || preview.tabs.length <= 1) return preview;
        const index = preview.tabs.findIndex(
          (browserTab) => browserTab.id === tabId,
        );
        const tabs = preview.tabs.filter(
          (browserTab) => browserTab.id !== tabId,
        );
        const activeId =
          preview.activeId === tabId
            ? (tabs[Math.max(0, index - 1)] ?? tabs[0]).id
            : preview.activeId;
        return { ...preview, tabs, activeId };
      }),
    );
  };

  const activatePreviewTab = (key: string, tabId: string) => {
    commitPreviews((current) =>
      current.map((preview) =>
        preview.key === key ? { ...preview, activeId: tabId } : preview,
      ),
    );
    showTab(key);
  };

  return {
    terminals,
    setTerminals,
    previews,
    setPreviews: commitPreviews,
    updateTerminalTitle,
    openTerminal,
    openRunTerminal,
    openProjectTerminal,
    openPreview,
    addPreviewTab,
    updatePreview,
    closePreviewTab,
    activatePreviewTab,
  };
}
