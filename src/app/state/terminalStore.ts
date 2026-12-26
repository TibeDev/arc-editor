import { invoke, isTauri } from "@tauri-apps/api/core";
import type { PreviewBrowserTab, PreviewTab } from "../../components/Browser/Browser";
import type { GroupId } from "../../lib/splitLayout";
import { forgetTerminalOutput } from "../../lib/terminalOutput";
import { PREVIEW_PREFIX, TERMINAL_PREFIX } from "../constants";
import type { EditorGroup, TerminalSession } from "../types";
import { createStore } from "./store";
import type { Store } from "./store";

export type TerminalState = {
  terminals: TerminalSession[];
  previews: PreviewTab[];
  agentsDockTerminalId: string | null;
  agentsDockFocusNonce: number;
};

export function createTerminalStore({
  getWorkspace,
  getActiveGroupId,
  getGroups,
  showTab,
  createSplitGroup,
  emitEvent,
  setMessage,
  showEditor,
}: {
  getWorkspace: () => string;
  getActiveGroupId: () => GroupId;
  getGroups: () => EditorGroup[];
  showTab: (key: string, groupId?: GroupId) => void;
  createSplitGroup: (
    targetId: GroupId,
    placement: { direction: "vertical" | "horizontal"; after: boolean },
    ratio?: number,
  ) => GroupId;
  emitEvent: (event: string, payload: unknown) => void;
  setMessage: (update: string | ((current: string) => string)) => void;
  showEditor?: () => void;
}) {
  const store: Store<TerminalState> = createStore<TerminalState>({
    terminals: [],
    previews: [],
    agentsDockTerminalId: null,
    agentsDockFocusNonce: 0,
  });
  let previewCounter = 0;
  let browserTabCounter = 0;
  let terminalCounter = 0;
  const runTerminalGroupRef = { current: null as GroupId | null };

  const setTerminals = (
    update: TerminalSession[] | ((current: TerminalSession[]) => TerminalSession[]),
  ) => {
    const current = store.getState().terminals;
    store.setState({
      terminals: typeof update === "function" ? update(current) : update,
    });
  };

  const setPreviews = (
    update: PreviewTab[] | ((current: PreviewTab[]) => PreviewTab[]),
  ) => {
    const current = store.getState().previews;
    store.setState({
      previews: typeof update === "function" ? update(current) : update,
    });
  };

  const updateTerminalTitle = (id: string, title: string) => {
    setTerminals((current) =>
      current.map((terminal) =>
        terminal.id === id ? { ...terminal, title } : terminal,
      ),
    );
  };

  const openTerminal = (
    command?: string,
    title = "Terminal",
    cwd = getWorkspace(),
    groupId?: GroupId,
  ): string | null => {
    if (!isTauri()) {
      setMessage("Terminal sessions are available in Arc desktop.");
      return null;
    }
    const id = `terminal-${Date.now()}-${++terminalCounter}`;
    const targetGroupId = groupId ?? getActiveGroupId();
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
    showEditor?.();
    return id;
  };

  const openAgentsDockTerminal = (path: string): string | null => {
    if (!isTauri()) {
      setMessage("Terminal sessions are available in Arc desktop.");
      return null;
    }
    const current = store.getState();
    const existing = current.agentsDockTerminalId
      ? current.terminals.find(
          (terminal) => terminal.id === current.agentsDockTerminalId,
        )
      : undefined;
    if (existing) {
      if (existing.cwd === path) {
        store.setState({
          agentsDockFocusNonce: current.agentsDockFocusNonce + 1,
        });
        return existing.id;
      }
      closeTerminalForTab(existing.key);
    }
    const id = `terminal-${Date.now()}-${++terminalCounter}`;
    const session: TerminalSession = {
      id,
      key: `${TERMINAL_PREFIX}${id}`,
      cwd: path,
      title: "Terminal",
    };
    setTerminals((entries) => [...entries, session]);
    store.setState({ agentsDockTerminalId: id });
    emitEvent("terminal:opened", { id });
    return id;
  };

  const closeAgentsDockTerminal = () => {
    const id = store.getState().agentsDockTerminalId;
    if (!id) return;
    const terminal = store
      .getState()
      .terminals.find((entry) => entry.id === id);
    if (terminal) closeTerminalForTab(terminal.key);
    else store.setState({ agentsDockTerminalId: null });
  };

  const openRunTerminal = (
    command?: string,
    title = "Terminal",
    cwd = getWorkspace(),
  ): string | null => {
    if (!isTauri()) return openTerminal(command, title, cwd);
    const tracked = runTerminalGroupRef.current;
    const existing = tracked
      ? getGroups().find(
          (group) =>
            group.id === tracked &&
            group.tabs.some((key) => key.startsWith(TERMINAL_PREFIX)),
        )
      : undefined;
    if (existing) return openTerminal(command, title, cwd, existing.id);
    const groupId = createSplitGroup(
      getActiveGroupId(),
      { direction: "horizontal", after: true },
      0.68,
    );
    runTerminalGroupRef.current = groupId;
    return openTerminal(command, title, cwd, groupId);
  };

  const newBrowserTab = (url = ""): PreviewBrowserTab => ({
    id: `browser-${Date.now()}-${++browserTabCounter}`,
    url,
    title: "",
  });

  const openPreview = (url = "") => {
    const groups = getGroups();
    const activeGroup = groups.find((group) => group.id === getActiveGroupId());
    const existing =
      store
        .getState()
        .previews.find((preview) => activeGroup?.tabs.includes(preview.key)) ??
      store.getState().previews[0];
    const browserTab = newBrowserTab(url);
    if (existing) {
      const existingGroup = groups.find((group) =>
        group.tabs.includes(existing.key),
      );
      setPreviews((current) =>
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
      showEditor?.();
      return;
    }
    const key = `${PREVIEW_PREFIX}${Date.now()}-${++previewCounter}`;
    setPreviews((current) => [
      ...current,
      { key, tabs: [browserTab], activeId: browserTab.id },
    ]);
    showTab(key);
    showEditor?.();
  };

  const addPreviewTab = (key: string, url = "") => {
    const browserTab = newBrowserTab(url);
    setPreviews((current) =>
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
    showEditor?.();
  };

  const updatePreview = (
    key: string,
    tabId: string,
    patch: Partial<Pick<PreviewBrowserTab, "url" | "title">>,
  ) => {
    setPreviews((current) =>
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
    setPreviews((current) =>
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
    setPreviews((current) =>
      current.map((preview) =>
        preview.key === key ? { ...preview, activeId: tabId } : preview,
      ),
    );
    showTab(key);
    showEditor?.();
  };

  const closeTerminalForTab = (key: string) => {
    const terminal = store
      .getState()
      .terminals.find((entry) => entry.key === key);
    if (!terminal) return;
    setTerminals((current) =>
      current.filter((entry) => entry.id !== terminal.id),
    );
    if (store.getState().agentsDockTerminalId === terminal.id) {
      store.setState({ agentsDockTerminalId: null });
    }
    forgetTerminalOutput(terminal.id);
    void invoke("terminal_close", { id: terminal.id }).catch(
      (error: unknown) =>
        setMessage(`Could not close terminal: ${String(error)}`),
    );
    emitEvent("terminal:closed", { id: terminal.id });
  };

  const removePreview = (key: string) => {
    setPreviews((current) =>
      current.filter((preview) => preview.key !== key),
    );
  };

  const closeAllTerminals = () => {
    for (const terminal of store.getState().terminals) {
      forgetTerminalOutput(terminal.id);
      void invoke("terminal_close", { id: terminal.id });
    }
    setTerminals([]);
    store.setState({ agentsDockTerminalId: null });
  };

  return {
    ...store,
    runTerminalGroupRef,
    setTerminals,
    setPreviews,
    updateTerminalTitle,
    openTerminal,
    openAgentsDockTerminal,
    closeAgentsDockTerminal,
    openRunTerminal,
    openPreview,
    addPreviewTab,
    updatePreview,
    closePreviewTab,
    activatePreviewTab,
    closeTerminalForTab,
    removePreview,
    closeAllTerminals,
  };
}

export type TerminalStore = ReturnType<typeof createTerminalStore>;
