import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import type {
  CSSProperties,
  DragEvent as ReactDragEvent,
  KeyboardEvent as ReactKeyboardEvent,
  PointerEvent as ReactPointerEvent,
  ReactNode,
} from "react";
import { MessagesSquare, Plus, X } from "lucide-react";
import { agentsApi } from "../../../lib/agents/api";
import { store, sourceOfId } from "../../../lib/agents/store";
import { lastModelPreference } from "../../../lib/agents/preferences";
import { ensureProjectTrusted } from "../../../lib/agents/trust";
import type { IssueChatSeed, OpenInEditor } from "../../../lib/agents/types";
import type { AgentProject, AgentProviderInstance } from "../../../lib/agents/types";
import { shallowEqual, useAgentsSelector } from "../../../lib/agents/useAgentsStore";
import type { AgentsState } from "../../../lib/agents/store";
import { showArcPrompt } from "../../../lib/dialog";
import { errorMessage } from "../../../lib/errors";
import { DEFAULT_SETTINGS, SETTINGS_LIMITS } from "../../../lib/settings";
import { createResizeSmoother, setResizeCursor } from "../../../lib/resizeSmoother";
import { collectGroupIds, insertSplit, pruneLayout, resizeLayout, splitPlacementFor } from "../../../lib/splitLayout";
import type { LayoutNode, SplitPlacement } from "../../../lib/splitLayout";
import { Button, IconButton, usePresence } from "../../../ui";
import AgentPaneSplit from "./AgentPaneSplit";
import AddProjectDialog from "./AddProjectDialog";
import AgentConversation from "./AgentConversation/AgentConversation";
import type { AgentPanelOrientation } from "./AgentConversation/AgentConversation";
import AgentSidebar from "./AgentSidebar/AgentSidebar";
import {
  AGENT_THREAD_DRAG_TYPE,
  isThreadDragFor,
  loadAgentPaneLayouts,
  maxAgentSplitCounter,
  replaceLeaf,
  saveAgentPaneLayouts,
} from "./agentPanes";
import GithubCloneDialog from "./GithubCloneDialog";
import ProviderInstallDialog from "./ProviderInstallDialog/ProviderInstallDialog";
import { AgentsHostProvider } from '../host';
import type { AgentsHost } from '../host';

const MIN_SIDEBAR_WIDTH = SETTINGS_LIMITS.agentSidebarWidth.min;
const MAX_SIDEBAR_WIDTH = SETTINGS_LIMITS.agentSidebarWidth.max;
const selectAgentsWorkspace = (state: AgentsState) => ({
  activeProjectId: state.activeProjectId,
  activeSubagentId: state.activeSubagentId,
  activeThreadId: state.activeThreadId,
  availability: state.availability,
  chatSeed: state.chatSeed,
  computers: state.computers,
  error: state.error,
  folders: state.folders,
  installProviderId: state.installProviderId,
  projects: state.projects,
  providers: state.providers,
  status: state.status,
  statusBySource: state.statusBySource,
  threads: state.threads,
});

function AgentPane({
  threadId,
  focused,
  activeProject,
  projects,
  computers,
  hiddenModelIds,
  baseProviders,
  enabledProviderIds,
  sidebarOpen,
  onToggleSidebar,
  openInEditor,
  allowWorktreeOpen,
  allowOpenInEditor,
  onOpenInEditorChange,
  openInEditorPath,
  editorWorkspace,
  dirtyPaths,
  confirmDirtyFiles,
  onSaveAllDirty,
  visible,
  lightSurface,
  freshDraft,
  onDraftChange,
  onSwitchProject,
  onClosePane,
  openPanels,
  onTogglePanel,
  tokenReportEnabled = true,
  contextAttachmentsEnabled = true,
}: {
  threadId: string;
  focused: boolean;
  activeProject: AgentProject;
  projects: AgentProject[];
  computers: AgentsState["computers"];
  hiddenModelIds: string[];
  baseProviders: AgentProviderInstance[];
  enabledProviderIds: string[];
  sidebarOpen: boolean;
  onToggleSidebar?: () => void;
  openInEditor: Parameters<typeof AgentConversation>[0]["openInEditor"];
  allowWorktreeOpen: boolean;
  allowOpenInEditor: boolean;
  onOpenInEditorChange: Parameters<typeof AgentConversation>[0]["onOpenInEditorChange"];
  openInEditorPath: (path: string, editor: Parameters<typeof AgentConversation>[0]["openInEditor"]) => void;
  editorWorkspace: string;
  dirtyPaths: string[];
  confirmDirtyFiles: boolean;
  onSaveAllDirty: () => Promise<boolean>;
  visible: boolean | undefined;
  lightSurface: boolean;
  freshDraft: string;
  onDraftChange: (text: string) => void;
  onSwitchProject: (projectId: string) => void;
  onClosePane?: () => void;
  openPanels: Record<AgentPanelOrientation, boolean>;
  onTogglePanel?: (orientation: AgentPanelOrientation) => void;
  tokenReportEnabled?: boolean;
  contextAttachmentsEnabled?: boolean;
}) {
  const state = useAgentsSelector((snapshot) => ({
    detail: focused ? snapshot.detail : snapshot.paneDetails[threadId],
    subagentDetail: focused ? snapshot.subagentDetail : null,
    modelsByProvider: snapshot.modelsByProvider,
    catalogs: snapshot.catalogs,
    composerSeed: snapshot.composerSeed,
    providers: snapshot.providers,
    status: snapshot.status,
    statusBySource: snapshot.statusBySource,
  }), shallowEqual);
  const detail = state.detail?.thread.id === threadId ? state.detail : null;
  if (!detail) return <div className="agents-pane-loading flex-1 bg-app-canvas" />;
  const source = detail.sourceId ?? detail.thread.sourceId ?? sourceOfId(detail.thread.id) ?? activeProject.sourceId ?? sourceOfId(activeProject.id);
  const scoped = source
    ? state.providers.filter((provider) => provider.sourceId === source || sourceOfId(provider.id) === source || provider.id.startsWith(`peer:${source}:`))
    : baseProviders.filter((provider) => !provider.sourceId && !sourceOfId(provider.id) && (enabledProviderIds.length === 0 || enabledProviderIds.includes(provider.id)));
  const paneProviders = scoped.some((provider) => provider.id === detail.thread.providerInstanceId)
    ? scoped
    : (() => {
        const provider = state.providers.find((entry) => entry.id === detail.thread.providerInstanceId);
        return provider ? [...scoped, provider] : scoped;
      })();
  const localId = computers.find((computer) => computer.local)?.id;
  const status = !source
    ? state.status
    : localId && source === localId
      ? (state.statusBySource[source] ?? state.status)
      : (state.statusBySource[source] ?? null);
  return (
    <AgentConversation
      detail={detail}
      subagentDetail={focused ? state.subagentDetail : null}
      onCloseSubagent={() => store.closeSubagent()}
      project={activeProject}
      projectName={activeProject.name}
      projectPath={activeProject.path}
      projects={projects}
      computers={computers}
      onSwitchProject={onSwitchProject}
      initialDraft={freshDraft}
      onDraftChange={onDraftChange}
      sidebarOpen={sidebarOpen}
      onToggleSidebar={onToggleSidebar}
      openInEditor={openInEditor}
      onOpenInEditorChange={onOpenInEditorChange}
      onOpenInEditor={(editor, path) => openInEditorPath(path, editor)}
      allowWorktreeOpen={allowWorktreeOpen}
      editors={allowOpenInEditor ? ["arc", "vscode", "cursor", "zed"] : ["vscode", "cursor", "zed"]}
      providers={paneProviders}
      status={status}
      modelsByProvider={state.modelsByProvider}
      hiddenModelIds={hiddenModelIds}
      catalogs={state.catalogs}
      editorWorkspace={editorWorkspace}
      dirtyPaths={dirtyPaths}
      confirmDirtyFiles={confirmDirtyFiles}
      onSaveAllDirty={onSaveAllDirty}
      visible={visible !== false}
      lightSurface={lightSurface}
      seed={state.composerSeed}
      onClosePane={onClosePane}
      focused={focused}
      openPanels={openPanels}
      onTogglePanel={onTogglePanel}
      tokenReportEnabled={tokenReportEnabled}
      contextAttachmentsEnabled={contextAttachmentsEnabled}
    />
  );
}

export default function AgentsWorkspace({
  editorWorkspace,
  editorDirtyPaths,
  confirmDirtyFiles,
  onOpenProjectInEditor,
  onRevealProject,
  onSaveAllDirty,
  enabledProviderIds,
  hiddenModelIds = [],
  sidebarWidth,
  sidebarHidden,
  onSidebarWidthChange,
  onSidebarHiddenChange,
  resizeSmoothness = DEFAULT_SETTINGS.resizeSmoothness,
  visible,
  allowOpenInEditor = true,
  allowWorktreeOpen = true,
  addProjectMode = "pick",
  openInEditor = "arc",
  onOpenInEditorChange = () => undefined,
  showSidebarToggle = true,
  host,
  lightSurface = false,
  sidebarTopAction,
  sidebarFooter,
  renderTerminalDock,
  renderAgentPanel,
  tokenReportEnabled = true,
  contextAttachmentsEnabled = true,
}: {
  editorWorkspace: string;
  editorDirtyPaths: string[];
  confirmDirtyFiles: boolean;
  onOpenProjectInEditor: (path: string) => void;
  onRevealProject?: (path: string) => void;
  onSaveAllDirty: () => Promise<boolean>;
  enabledProviderIds: string[];
  hiddenModelIds?: string[];
  sidebarWidth: number;
  sidebarHidden: boolean;
  resizeSmoothness?: number;
  onSidebarWidthChange: (width: number) => void;
  onSidebarHiddenChange: (hidden: boolean) => void;
  visible?: boolean;
  allowOpenInEditor?: boolean;
  allowWorktreeOpen?: boolean;
  addProjectMode?: "pick" | "path";
  openInEditor?: OpenInEditor;
  onOpenInEditorChange?: (editor: OpenInEditor) => void;
  showSidebarToggle?: boolean;
  host: AgentsHost;
  lightSurface?: boolean;
  sidebarTopAction?: ReactNode;
  sidebarFooter?: ReactNode;
  renderTerminalDock?: () => ReactNode;
  renderAgentPanel?: (props: { workspace: string; onClose: () => void; initialTab?: "terminal" }) => ReactNode;
  tokenReportEnabled?: boolean;
  contextAttachmentsEnabled?: boolean;
}) {
  const state = useAgentsSelector(selectAgentsWorkspace, shallowEqual);
  const pageRef = useRef<HTMLElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const [freshDrafts, setFreshDrafts] = useState<Record<string, string>>({});
  const liveSidebarWidth = useRef<number | null>(null);
  const sidebarSmoother = useRef<ReturnType<typeof createResizeSmoother> | null>(null);
  useEffect(() => {
    const smoother = createResizeSmoother((width) => {
      liveSidebarWidth.current = width;
      bodyRef.current?.style.setProperty("--agents-sidebar-width", `${width}px`);
    bodyRef.current?.style.setProperty("--space-agents-sidebar-width", `${width}px`);
    }, resizeSmoothness / 100);
    sidebarSmoother.current = smoother;
    return () => {
      smoother.cancel();
      sidebarSmoother.current = null;
      setResizeCursor(null);
    };
  }, [resizeSmoothness]);
  const activeThreadRef = useRef(state.activeThreadId);
  useEffect(() => {
    activeThreadRef.current = state.activeThreadId;
  }, [state.activeThreadId]);
  const [narrow, setNarrow] = useState(false);
  const [narrowSidebarOpen, setNarrowSidebarOpen] = useState(false);
  const [collapsedDuringDrag, setCollapsedDuringDrag] = useState(false);
  const [addProjectDialogOpen, setAddProjectDialogOpen] = useState(false);
  const [cloneDialogOpen, setCloneDialogOpen] = useState(false);
  const drag = useRef({
    startX: 0,
    startWidth: 0,
    pending: 0,
    target: 0,
    collapsed: false,
  });
  const currentSidebarWidth = sidebarWidth;
  useLayoutEffect(() => {
    const width = liveSidebarWidth.current;
    if (width === null) return;
    bodyRef.current?.style.setProperty("--agents-sidebar-width", `${width}px`);
    bodyRef.current?.style.setProperty("--space-agents-sidebar-width", `${width}px`);
  });
  const sidebarOpen =
    narrow && showSidebarToggle ? narrowSidebarOpen : !sidebarHidden;
  const sidebarPresent = sidebarOpen && !collapsedDuringDrag;
  const { mounted: sidebarMounted, closing: sidebarClosing } = usePresence(sidebarPresent, 80);
  const closeNarrowSidebar = () => {
    if (!narrow) return;
    if (showSidebarToggle) setNarrowSidebarOpen(false);
    else onSidebarHiddenChange(true);
  };
  const [paneLayouts, setPaneLayouts] = useState<Record<string, LayoutNode>>(loadAgentPaneLayouts);
  const [openPanels, setOpenPanels] = useState<Record<AgentPanelOrientation, boolean>>({ horizontal: false, vertical: false });
  const [panelRatios, setPanelRatios] = useState<Record<AgentPanelOrientation, number>>({ horizontal: 0.68, vertical: 0.62 });
  const togglePanel = (orientation: AgentPanelOrientation) => {
    setOpenPanels((current) => ({ ...current, [orientation]: !current[orientation] }));
  };
  const closePanel = (orientation: AgentPanelOrientation) => {
    setOpenPanels((current) => (current[orientation] ? { ...current, [orientation]: false } : current));
  };
  const [paneDrop, setPaneDrop] = useState<{ threadId: string; placement: SplitPlacement | null } | null>(null);
  const lastFocusedPane = useRef<Record<string, string>>({});
  const paneSplitCounter = useRef(maxAgentSplitCounter(paneLayouts));
  useEffect(() => {
    saveAgentPaneLayouts(paneLayouts);
  }, [paneLayouts]);
  const beginResize = (event: ReactPointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    const startX = event.clientX;
    const startWidth = sidebarHidden ? MIN_SIDEBAR_WIDTH : currentSidebarWidth;
    drag.current = { startX, startWidth, pending: startWidth, target: startWidth, collapsed: false };
    sidebarSmoother.current?.reset(startWidth);
    setResizeCursor("col-resize");
    let collapsedNow = collapsedDuringDrag;
    const onMove = (moveEvent: PointerEvent) => {
      const width = startWidth + moveEvent.clientX - startX;
      const collapsed = width < MIN_SIDEBAR_WIDTH;
      drag.current.collapsed = collapsed;
      drag.current.pending = collapsed
        ? MIN_SIDEBAR_WIDTH
        : Math.min(MAX_SIDEBAR_WIDTH, Math.max(MIN_SIDEBAR_WIDTH, width));
      drag.current.target = collapsed ? 0 : drag.current.pending;
      sidebarSmoother.current?.setTarget(drag.current.target);
      if (collapsed !== collapsedNow) {
        collapsedNow = collapsed;
        setCollapsedDuringDrag(collapsed);
      }
    };
    const finish = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", finish);
      window.removeEventListener("pointercancel", finish);
      window.removeEventListener("blur", finish);
      sidebarSmoother.current?.finish();
      liveSidebarWidth.current = null;
      bodyRef.current?.style.removeProperty("--agents-sidebar-width");
      bodyRef.current?.style.removeProperty("--space-agents-sidebar-width");
      setResizeCursor(null);
      const { collapsed, pending } = drag.current;
      setCollapsedDuringDrag(false);
      if (collapsed) {
        onSidebarHiddenChange(true);
      } else {
        onSidebarHiddenChange(false);
        onSidebarWidthChange(pending);
      }
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", finish);
    window.addEventListener("pointercancel", finish);
    window.addEventListener("blur", finish);
  };
  const resizeWithKeyboard = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    const nextWidth =
      (sidebarHidden ? MIN_SIDEBAR_WIDTH : currentSidebarWidth) +
      (event.key === "ArrowRight" ? 10 : -10);
    if (nextWidth < MIN_SIDEBAR_WIDTH) {
      onSidebarHiddenChange(true);
      return;
    }
    onSidebarHiddenChange(false);
    onSidebarWidthChange(Math.min(MAX_SIDEBAR_WIDTH, nextWidth));
  };
  useEffect(() => {
    const node = pageRef.current;
    if (!node) return;
    let wasNarrow = false;
    const observer = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect.width ?? 0;
      const next = width > 0 && width <= 760;
      if (next === wasNarrow) return;
      wasNarrow = next;
      setNarrow(next);
      if (next) setNarrowSidebarOpen(false);
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    void store.ensureLoaded();
  }, []);
  useEffect(() => {
    if (!narrow || !sidebarOpen) return;
    const body = bodyRef.current;
    if (!body) return;
    const others = Array.from(body.children).filter(
      (child): child is HTMLElement =>
        child instanceof HTMLElement &&
        !child.classList.contains("agents-sidebar"),
    );
    for (const child of others) {
      child.inert = true;
      child.setAttribute("aria-hidden", "true");
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      setNarrowSidebarOpen(false);
    };
    document.addEventListener("keydown", onKey, true);
    window.requestAnimationFrame(() => {
      const sidebar = body.querySelector<HTMLElement>(".agents-sidebar");
      const target = sidebar?.querySelector<HTMLElement>(".agents-sidebar-top button, .agents-sidebar-search input, .agents-project-button")
        ?? sidebar?.querySelector<HTMLElement>("button, input");
      target?.focus();
    });
    return () => {
      for (const child of others) {
        child.inert = false;
        child.removeAttribute("aria-hidden");
      }
      document.removeEventListener("keydown", onKey, true);
      window.requestAnimationFrame(() => {
        document.querySelector<HTMLElement>(".agents-chat-sidebar-toggle")?.focus();
      });
    };
  }, [narrow, sidebarOpen]);
  useEffect(() => {
    if (visible === undefined) return;
    void agentsApi.setActiveThread(visible ? state.activeThreadId : null);
  }, [visible, state.activeThreadId]);
  useEffect(() => {
    if (visible === undefined) return;
    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        void agentsApi.setActiveThread(null);
      } else if (visible) {
        void agentsApi.setActiveThread(activeThreadRef.current);
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      void agentsApi.setActiveThread(null);
    };
  }, [visible]);
  useEffect(() => {
    if (visible === undefined) return;
    const resync = () => {
      if (visible) void store.resync();
    };
    window.addEventListener("focus", resync);
    return () => window.removeEventListener("focus", resync);
  }, [visible]);
  const installProvider = state.installProviderId
    ? state.providers.find((provider) => provider.id === state.installProviderId)
    : undefined;
  const localEnabled = state.providers.filter(
    (provider) =>
      !provider.sourceId &&
      !sourceOfId(provider.id) &&
      enabledProviderIds.includes(provider.id),
  );
  const peerProviders = state.providers.filter(
    (provider) => Boolean(provider.sourceId ?? sourceOfId(provider.id)),
  );
  const baseProviders = enabledProviderIds.length
    ? [...localEnabled, ...peerProviders]
    : state.providers;
  const terminalAvailable = Boolean(host.renderTerminalPane);

  const activeProject = state.projects.find(
    (project) => project.id === state.activeProjectId,
  );
  const activeThread = state.threads.find(
    (thread) => thread.id === state.activeThreadId,
  );
  useEffect(() => {
    const projectId = state.activeProjectId;
    const threadId = state.activeThreadId;
    if (!projectId || !threadId) return;
    if (state.threads.find((thread) => thread.id === threadId)?.projectId !== projectId) return;
    const previous = lastFocusedPane.current[projectId];
    lastFocusedPane.current[projectId] = threadId;
    setPaneLayouts((current) => {
      const layout = current[projectId];
      const ids = layout ? collectGroupIds(layout) : [];
      if (ids.includes(threadId)) return current;
      const next: LayoutNode = layout && previous && ids.includes(previous)
        ? replaceLeaf(layout, previous, threadId)
        : { type: "group", groupId: threadId };
      return { ...current, [projectId]: next };
    });
  }, [state.activeProjectId, state.activeThreadId, state.threads]);

  const projectThreadIds = new Set(
    state.threads
      .filter(
        (thread) =>
          thread.projectId === state.activeProjectId &&
          !thread.archivedAt &&
          !thread.closedAt,
      )
      .map((thread) => thread.id),
  );
  const storedPaneLayout = activeProject ? paneLayouts[activeProject.id] : undefined;
  const prunedPaneLayout = storedPaneLayout ? pruneLayout(storedPaneLayout, projectThreadIds) : null;
  const paneLayout: LayoutNode | null =
    prunedPaneLayout && state.activeThreadId && collectGroupIds(prunedPaneLayout).includes(state.activeThreadId)
      ? prunedPaneLayout
      : state.activeThreadId
        ? { type: "group", groupId: state.activeThreadId }
        : null;
  const paneThreadIds = paneLayout ? collectGroupIds(paneLayout) : [];
  const paneThreadKey = paneThreadIds.join("|");
  useEffect(() => {
    void store.syncPanes(paneThreadKey ? paneThreadKey.split("|") : []);
  }, [paneThreadKey, state.activeThreadId]);

  const setActivePaneLayout = (change: (layout: LayoutNode) => LayoutNode | null) => {
    if (!activeProject || !paneLayout) return;
    const projectId = activeProject.id;
    const next = change(paneLayout);
    setPaneLayouts((current) => {
      if (next) return { ...current, [projectId]: next };
      const { [projectId]: _removed, ...rest } = current;
      return rest;
    });
  };
  const openThreadInPane = (threadId: string) => {
    if (paneThreadIds.includes(threadId)) void store.focusPane(threadId);
    else void store.openThread(threadId);
  };
  const closePane = (threadId: string) => {
    const remaining = paneThreadIds.filter((id) => id !== threadId);
    if (!remaining.length) return;
    if (state.activeThreadId === threadId) void store.focusPane(remaining[0]);
    setActivePaneLayout((layout) => pruneLayout(layout, new Set(remaining)));
  };
  const paneDragOver = (event: ReactDragEvent<HTMLDivElement>, threadId: string) => {
    if (!activeProject || !isThreadDragFor(event, activeProject.id)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    const placement = splitPlacementFor(
      event.currentTarget.getBoundingClientRect(),
      event.clientX,
      event.clientY,
      true,
      paneDrop?.threadId === threadId ? paneDrop.placement : null,
    );
    if (
      paneDrop?.threadId !== threadId ||
      paneDrop.placement?.direction !== placement?.direction ||
      paneDrop.placement?.after !== placement?.after
    ) {
      setPaneDrop({ threadId, placement });
    }
  };
  const paneDragLeave = (event: ReactDragEvent<HTMLDivElement>) => {
    if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return;
    setPaneDrop(null);
  };
  const paneDropThread = (event: ReactDragEvent<HTMLDivElement>, targetId: string) => {
    const placement = paneDrop?.threadId === targetId ? paneDrop.placement : null;
    setPaneDrop(null);
    if (!activeProject || !isThreadDragFor(event, activeProject.id)) return;
    event.preventDefault();
    const draggedId = event.dataTransfer.getData(AGENT_THREAD_DRAG_TYPE);
    if (!draggedId || draggedId === targetId || !projectThreadIds.has(draggedId)) return;
    void store.focusPane(draggedId);
    setActivePaneLayout((layout) => {
      if (!placement) {
        return paneThreadIds.includes(draggedId) ? layout : replaceLeaf(layout, targetId, draggedId);
      }
      const without = pruneLayout(layout, new Set(paneThreadIds.filter((id) => id !== draggedId))) ?? layout;
      return insertSplit(without, targetId, draggedId, placement, `agent-split-${++paneSplitCounter.current}`);
    });
  };

  const openAddProjectDialog = () => {
    setCloneDialogOpen(false);
    setAddProjectDialogOpen(true);
  };

  const addLocalProject = async () => {
    setAddProjectDialogOpen(false);
    let path: string | undefined;
    if (addProjectMode === "path") {
      path =
        (await showArcPrompt({
          title: "Add project",
          placeholder: host.windowsPaths
            ? "C:\\path\\to\\project"
            : "/absolute/path/to/project",
          confirmLabel: "Add",
        })) ?? undefined;
      if (!path) return;
    }
    const project = await store.addProject(path);
    if (project) await ensureProjectTrusted(project);
  };

  const openGithubClone = () => {
    setAddProjectDialogOpen(false);
    window.setTimeout(() => setCloneDialogOpen(true), 0);
  };

  const openInEditorPath = async (path: string, editor: OpenInEditor) => {
    if (editor === "arc") {
      onOpenProjectInEditor(path);
      return;
    }
    try {
      await agentsApi.openProjectInEditor(path, editor);
    } catch (error) {
      store.setError(errorMessage(error));
    }
  };

  const createThreadFor = async (projectId: string): Promise<string | null> => {
    const current = store.getSnapshot();
    const project = current.projects.find((entry) => entry.id === projectId);
    if (project && !(await ensureProjectTrusted(project))) return null;
    const draft = current.threads.find(
      (thread) =>
        thread.projectId === projectId &&
        !thread.archivedAt &&
        !thread.closedAt &&
        !thread.hasMessages,
    );
    let threadId: string | null = null;
    if (draft) {
      threadId = draft.id;
      if (
        !(
          current.activeProjectId === projectId &&
          current.activeThreadId === draft.id &&
          current.detail?.thread.id === draft.id
        )
      ) {
        await store.openThreadForProject(projectId, draft.id);
      }
      await store.applyChatPreferences(draft.id);
    } else {
      const source = project?.sourceId ?? sourceOfId(projectId);
      if (source && !current.providers.some((provider) => provider.sourceId === source || sourceOfId(provider.id) === source)) {
        await store.loadSourceProviders(source);
      }
      const latest = store.getSnapshot();
      const scoped = source
        ? latest.providers.filter(
            (provider) => provider.sourceId === source || sourceOfId(provider.id) === source,
          )
        : latest.providers.filter((provider) => {
            if (provider.sourceId || sourceOfId(provider.id)) return false;
            return enabledProviderIds.length === 0 || enabledProviderIds.includes(provider.id);
          });
      const providers = scoped.length
        ? scoped
        : source
          ? []
          : latest.providers;
      const protocolProviders = providers.filter(
        (entry) => entry.kind !== "terminal",
      );
      const modelPreference = lastModelPreference();
      const preferredProvider = modelPreference
        ? protocolProviders.find(
            (entry) => entry.id === modelPreference.providerInstanceId,
          )
        : undefined;
      const previous =
        current.detail?.thread ??
        current.threads.find((thread) => thread.id === current.activeThreadId);
      const previousProvider = previous
        ? protocolProviders.find(
            (entry) => entry.id === previous.providerInstanceId,
          )
        : undefined;
      const provider =
        preferredProvider ??
        previousProvider ??
        protocolProviders[0] ??
        (terminalAvailable ? providers[0] : undefined);
      const model = preferredProvider
        ? modelPreference?.model
        : previous && provider && previous.providerInstanceId === provider.id
          ? previous.model
          : undefined;
      if (provider) {
        threadId = await store.createThreadFor(projectId, provider.id, model);
      } else {
        store.setError(
          terminalAvailable
            ? "Enable a provider in Settings before starting a chat."
            : "Enable a chat provider in Arc on your computer. Terminal providers run only on the desktop.",
        );
      }
    }
    closeNarrowSidebar();
    return threadId;
  };

  const openFreshChat = async (projectId: string): Promise<string | null> => {
    const from = store.getSnapshot().activeProjectId;
    const moving = Boolean(from && from !== projectId);
    const draft = moving && from ? freshDrafts[from] : undefined;
    if (moving && from && draft) {
      setFreshDrafts((current) => {
        const { [from]: _moved, ...rest } = current;
        return { ...rest, [projectId]: draft };
      });
    }
    const threadId = await createThreadFor(projectId);
    if (!threadId && moving && from && draft) {
      setFreshDrafts((current) => {
        const { [projectId]: _moved, ...rest } = current;
        return { ...rest, [from]: draft };
      });
    }
    return threadId;
  };

  const startSeededChat = useEffectEvent(async (seed: IssueChatSeed) => {
    await store.ensureLoaded();
    const threadId = await createThreadFor(seed.projectId);
    if (!threadId) return;
    store.setComposerSeed({
      threadId,
      text: seed.prompt,
      autoSend: seed.autoSend,
    });
  });

  useEffect(() => {
    if (!state.chatSeed) return;
    const seed = store.takeChatSeed();
    if (!seed) return;
    const timer = window.setTimeout(() => void startSeededChat(seed), 0);
    return () => window.clearTimeout(timer);
  }, [state.chatSeed]);

  const renderPane = (node: LayoutNode, first: boolean): ReactNode => {
    if (node.type === "split") {
      return (
        <AgentPaneSplit
          key={node.id}
          node={node}
          smoothness={resizeSmoothness / 100}
          first={renderPane(node.first, first)}
          second={renderPane(node.second, false)}
          onResize={(ratio) => setActivePaneLayout((layout) => resizeLayout(layout, node.id, ratio))}
        />
      );
    }
    const threadId = node.groupId;
    const focused = threadId === state.activeThreadId;
    const drop = paneDrop?.threadId === threadId ? paneDrop : null;
    return (
      <div
        key={threadId}
        className={[
          "agents-pane relative flex-1 min-w-0 min-h-0 flex",
          focused && paneThreadIds.length > 1
            ? "agents-pane-focused before:content-[''] before:absolute before:inset-x-0 before:top-0 before:h-0.5 before:z-split before:bg-app-accent before:pointer-events-none"
            : "",
        ]
          .filter(Boolean)
          .join(" ")}
        onPointerDownCapture={() => {
          if (!focused) void store.focusPane(threadId);
        }}
        onDragOver={(event) => paneDragOver(event, threadId)}
        onDragLeave={paneDragLeave}
        onDrop={(event) => paneDropThread(event, threadId)}
      >
        {activeProject ? (
          <AgentPane
            threadId={threadId}
            focused={focused}
            activeProject={activeProject}
            projects={state.projects}
            computers={state.computers}
            hiddenModelIds={hiddenModelIds}
            baseProviders={baseProviders}
            enabledProviderIds={enabledProviderIds}
            sidebarOpen={sidebarOpen}
            onToggleSidebar={
              showSidebarToggle && first
                ? () => {
                    if (narrow) setNarrowSidebarOpen(!sidebarOpen);
                    else onSidebarHiddenChange(sidebarOpen);
                  }
                : undefined
            }
            openInEditor={openInEditor}
            allowWorktreeOpen={allowWorktreeOpen}
            allowOpenInEditor={allowOpenInEditor}
            onOpenInEditorChange={onOpenInEditorChange}
            openInEditorPath={(path, editor) => {
              void openInEditorPath(path, editor);
            }}
            editorWorkspace={editorWorkspace}
            dirtyPaths={editorDirtyPaths}
            confirmDirtyFiles={confirmDirtyFiles}
            onSaveAllDirty={onSaveAllDirty}
            visible={visible}
            lightSurface={lightSurface}
            freshDraft={freshDrafts[activeProject.id] ?? ""}
            onDraftChange={(text) =>
              setFreshDrafts((current) => {
                if (text) return { ...current, [activeProject.id]: text };
                const { [activeProject.id]: _removed, ...rest } = current;
                return rest;
              })
            }
            onSwitchProject={(projectId) => void openFreshChat(projectId)}
            onClosePane={paneThreadIds.length > 1 ? () => closePane(threadId) : undefined}
            openPanels={openPanels}
            onTogglePanel={renderAgentPanel ? togglePanel : undefined}
            tokenReportEnabled={tokenReportEnabled}
            contextAttachmentsEnabled={contextAttachmentsEnabled}
          />
        ) : (
          <div className="agents-pane-loading flex-1 bg-app-canvas" />
        )}
        {drop ? (
          <div
            className={[
              "agents-pane-drop absolute inset-0 z-drop border-2 border-app-muted bg-[color-mix(in_srgb,var(--app-muted)_8%,transparent)] pointer-events-none",
              drop.placement
                ? {
                    "vertical-after": "vertical-after top-0 right-0 bottom-0 left-1/2",
                    "vertical-before": "vertical-before top-0 bottom-0 left-0 right-1/2",
                    "horizontal-after": "horizontal-after top-1/2 right-0 bottom-0 left-0",
                    "horizontal-before": "horizontal-before top-0 right-0 bottom-1/2 left-0",
                  }[`${drop.placement.direction}-${drop.placement.after ? "after" : "before"}`]
                : "",
            ]
              .filter(Boolean)
              .join(" ")}
            aria-hidden="true"
          />
        ) : null}
      </div>
    );
  };

  const sidebarChromeVisible = sidebarTopAction ?? sidebarFooter;
  const mainPane =
    paneLayout && activeThread && activeProject ? (
      <div className="agents-panes flex-1 min-w-0 min-h-0 flex">{renderPane(paneLayout, true)}</div>
    ) : !baseProviders.length ? (
      <section className="agents-empty-conversation flex-1 flex flex-col items-center justify-center gap-sm p-[calc(var(--space-3xl)-2px)] text-center text-app-secondary agents-max-760:px-xl agents-max-760:py-[calc(var(--space-xl)+var(--space-xs))] agents-max-420:px-sm agents-max-420:py-xl">
        <MessagesSquare size={32} />
        <h2 className="m-0 text-2xl text-app-text">Enable a provider</h2>
        <p className="max-w-[calc(var(--space-xs)*110)] m-0 text-xl leading-[calc(var(--leading-normal)*1.066667)] text-app-muted">Enable an AI provider in Settings before starting a chat.</p>
      </section>
    ) : !activeProject ? (
      <section className="agents-empty-conversation flex-1 flex flex-col items-center justify-center gap-sm p-[calc(var(--space-3xl)-2px)] text-center text-app-secondary agents-max-760:px-xl agents-max-760:py-[calc(var(--space-xl)+var(--space-xs))] agents-max-420:px-sm agents-max-420:py-xl">
        <MessagesSquare size={32} />
        <h2 className="m-0 text-2xl text-app-text">Add a project to begin</h2>
        <p className="max-w-[calc(var(--space-xs)*110)] m-0 text-xl leading-[calc(var(--leading-normal)*1.066667)] text-app-muted">
          Chats are stored by Arc in app data. Skills and MCP configuration
          stay provider-native. Arc does not sandbox the agent.
        </p>
        <Button
          variant="primary"
          onClick={openAddProjectDialog}
        >
          <Plus size={16} />
          Add a project
        </Button>
      </section>
    ) : null;

  const mainPaneContent = renderTerminalDock ? (
    <div className="agents-main-pane flex-1 min-w-0 min-h-0 flex flex-col">
      {mainPane}
      {renderTerminalDock()}
    </div>
  ) : mainPane;
  const panelWorkspace = activeThread
    ? allowWorktreeOpen
      ? activeThread.worktreePath ?? activeProject?.path ?? ""
      : activeProject?.path ?? ""
    : activeProject?.path ?? "";
  let mainArea: ReactNode = mainPaneContent;
  if (renderAgentPanel && openPanels.vertical) {
    const renderPanel = renderAgentPanel;
    mainArea = (
      <AgentPaneSplit
        key="bottom-panel"
        node={{
          type: "split",
          id: "agents-bottom-panel",
          direction: "horizontal",
          ratio: panelRatios.vertical,
          first: { type: "group", groupId: "main" },
          second: { type: "group", groupId: "bottom-panel" },
        }}
        label="Resize bottom panel"
        smoothness={resizeSmoothness / 100}
        first={mainArea}
        second={renderPanel({
          workspace: panelWorkspace,
          onClose: () => closePanel("vertical"),
          initialTab: "terminal",
        })}
        onResize={(ratio) =>
          setPanelRatios((current) => ({ ...current, vertical: ratio }))
        }
      />
    );
  }
  if (renderAgentPanel && openPanels.horizontal) {
    const renderPanel = renderAgentPanel;
    mainArea = (
      <AgentPaneSplit
        key="right-panel"
        node={{
          type: "split",
          id: "agents-side-panel",
          direction: "vertical",
          ratio: panelRatios.horizontal,
          first: { type: "group", groupId: "main" },
          second: { type: "group", groupId: "side-panel" },
        }}
        label="Resize side panel"
        smoothness={resizeSmoothness / 100}
        first={mainArea}
        second={renderPanel({
          workspace: panelWorkspace,
          onClose: () => closePanel("horizontal"),
        })}
        onResize={(ratio) =>
          setPanelRatios((current) => ({ ...current, horizontal: ratio }))
        }
      />
    );
  }

  return (
    <AgentsHostProvider value={host}>
    <main ref={pageRef} className="agents-workspace-page agents-workspace-embedded @container/agents flex-1 min-h-0 flex flex-col overflow-hidden bg-app-canvas text-app-text">
      {state.error ? (
        <div className="agents-error flex items-center gap-sm px-xl py-sm text-md text-app-error bg-[color-mix(in_srgb,var(--app-error)_12%,transparent)] border-b border-app-border" role="alert">
          <span className="flex-1">{state.error}</span>
          <IconButton
            label="Dismiss error"
            onClick={() => store.clearError()}
          >
            <X size={14} />
          </IconButton>
        </div>
      ) : null}

      <div
        ref={bodyRef}
        className={`agents-workspace-body relative flex-1 min-h-0 flex ${sidebarOpen ? "" : "agents-workspace-body-sidebar-hidden"}`}
        style={{ "--agents-sidebar-width": `${currentSidebarWidth}px`, "--space-agents-sidebar-width": `${currentSidebarWidth}px` } as CSSProperties}
      >
        {!sidebarOpen && !collapsedDuringDrag && sidebarChromeVisible ? (
          <aside
            className="agents-sidebar-rail flex-none min-w-0 flex flex-col items-center bg-app-surface"
            style={{ flex: "0 0 var(--collapsed-file-explorer-width)", width: "var(--collapsed-file-explorer-width)" }}
            aria-label="Arc sidebar"
          >
            <div className="agents-sidebar-rail-top h-tab basis-tab shrink-0 grow-0 flex items-center justify-center">{sidebarTopAction}</div>
            <div className="agents-sidebar-rail-footer mt-auto min-w-0 flex-none flex items-center justify-center w-full px-0 py-xs border-t border-app-border bg-app-surface">{sidebarFooter}</div>
          </aside>
        ) : null}
        {(sidebarPresent || sidebarMounted) && !collapsedDuringDrag ? (
          <AgentSidebar
            closing={sidebarClosing}
            computers={state.computers}
            projects={state.projects}
            folders={state.folders}
            threads={state.threads}
            providers={state.providers}
            activeProjectId={state.activeProjectId}
            activeThreadId={state.activeThreadId}
            activeSubagentId={state.activeSubagentId}
            onOpenSubagent={(subagentId) => {
              void store.openSubagent(subagentId);
              closeNarrowSidebar();
            }}
            onAddProject={openAddProjectDialog}
            onRemoveProject={(projectId) => void store.removeProject(projectId)}
            onOpenProjectInEditor={(path, editor) =>
              void openInEditorPath(path, editor)
            }
            onRevealProject={onRevealProject}
            allowWorktreeOpen={allowWorktreeOpen}
            onNewThread={(projectId) => void openFreshChat(projectId)}
            openInEditor={openInEditor}
            onOpenThread={(threadId) => {
              openThreadInPane(threadId);
              closeNarrowSidebar();
            }}
            onDeleteThread={(threadId) => store.deleteThread(threadId)}
            onRenameThread={(threadId, title) =>
              void store.renameThread(threadId, title)
            }
            onArchiveThread={(threadId, archived) =>
              void store.archiveThread(threadId, archived)
            }
            onCloseThread={(threadId, closed) =>
              void store.closeThread(threadId, closed)
            }
            onMoveThread={(threadId, projectId, folderId) =>
              void store.moveThread(threadId, projectId, folderId)
            }
            onCreateFolder={async (projectId) =>
              (await store.createFolder(projectId))?.id ?? null
            }
            onRenameFolder={(folderId, name) =>
              void store.renameFolder(folderId, name)
            }
            onDeleteFolder={(folderId) => void store.deleteFolder(folderId)}
            onApplyOrder={(projectId, entries) =>
              void store.applySidebarOrder(projectId, entries)
            }
            onRespondApproval={(approvalId, decision) =>
              void store.respondApproval(approvalId, decision)
            }
            onRespondQuestion={(questionId, answers) =>
              void store.respondQuestion(questionId, answers)
            }
            onRejectQuestion={(questionId) =>
              void store.rejectQuestion(questionId)
            }
            onClose={narrow ? closeNarrowSidebar : undefined}
            showHide={false}
            topAction={!narrow ? sidebarTopAction : undefined}
            footer={!narrow ? sidebarFooter : undefined}
          />
        ) : null}
        {!narrow && (
          <div
            className="agents-sidebar-resizer flex-[0_0_calc(var(--space-sm)_+_1px)] relative z-content -mx-[calc(var(--space-xs)*1.125)] bg-transparent cursor-col-resize touch-none after:content-[''] after:absolute after:top-0 after:bottom-0 after:left-1/2 after:w-[2px] after:-translate-x-1/2 after:bg-app-border after:transition-colors after:duration-fast after:ease-standard hover:after:bg-app-accent active:after:bg-app-accent agents-max-760:flex-[0_0_var(--space-xs)]"
            role="separator"
            tabIndex={0}
            aria-orientation="vertical"
            aria-label="Resize projects and chats panel"
            aria-valuemin={MIN_SIDEBAR_WIDTH}
            aria-valuemax={MAX_SIDEBAR_WIDTH}
            aria-valuenow={currentSidebarWidth}
            onPointerDown={beginResize}
            onKeyDown={resizeWithKeyboard}
          />
        )}
        {mainArea}
      </div>
      {addProjectDialogOpen ? (
        <AddProjectDialog
          onLocal={() => void addLocalProject()}
          onGithub={openGithubClone}
          onClose={() => setAddProjectDialogOpen(false)}
        />
      ) : null}
      {cloneDialogOpen ? (
        <GithubCloneDialog onClose={() => setCloneDialogOpen(false)} />
      ) : null}
      {installProvider ? (
        <ProviderInstallDialog
          key={installProvider.id}
          provider={installProvider}
          availability={state.availability[installProvider.id]}
          openExternalUrl={host.openExternalUrl}
          onClose={() => store.closeInstall()}
        />
      ) : null}
    </main>
    </AgentsHostProvider>
  );
}
