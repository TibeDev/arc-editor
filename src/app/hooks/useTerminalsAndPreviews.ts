import { isTauri } from "@tauri-apps/api/core";
import { useCallback, useRef, useState } from "react";
import type { PreviewTab } from "../../components/WebPreview";
import type { GroupId } from "../../lib/splitLayout";
import type { EditorGroup, TerminalSession } from "../types";
import { AGENTS_TAB_KEY, PREVIEW_PREFIX } from "../constants";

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
  ) => GroupId;
  emitEvent: (event: string, payload: unknown) => void;
  setMessage: (update: string | ((current: string) => string)) => void;
}) {
  const [terminals, setTerminals] = useState<TerminalSession[]>([]);
  const [previews, setPreviews] = useState<PreviewTab[]>([]);
  const previewCounter = useRef(0);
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
      key: `terminal:${id}`,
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

  const openPreview = (url = "") => {
    const key = `${PREVIEW_PREFIX}${Date.now()}-${++previewCounter.current}`;
    setPreviews((current) => [...current, { key, url, title: "" }]);
    showTab(key);
  };

  const updatePreview = (
    key: string,
    patch: Partial<Pick<PreviewTab, "url" | "title">>,
  ) => {
    setPreviews((current) =>
      current.map((preview) =>
        preview.key === key ? { ...preview, ...patch } : preview,
      ),
    );
  };

  return {
    terminals,
    setTerminals,
    previews,
    setPreviews,
    updateTerminalTitle,
    openTerminal,
    openProjectTerminal,
    openPreview,
    updatePreview,
  };
}
