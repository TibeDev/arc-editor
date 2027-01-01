import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type {
  DragEvent as ReactDragEvent,
  KeyboardEvent as ReactKeyboardEvent,
  ReactNode,
} from "react";
import {
  Archive,
  CircleCheck,
  ChevronDown,
  ChevronRight,
  Ellipsis,
  Folder,
  FolderOpen,
  FolderPlus,
  GitBranch,
  GitFork,
  MessageSquareWarning,
  PanelLeftClose,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from "lucide-react";
import {
  showArcDialog,
  showArcDialogWithCheckbox,
} from "../../../../lib/dialog";
import type {
  AgentComputer,
  AgentFolder,
  AgentProject,
  AgentProviderInstance,
  AgentSidebarEntry,
  AgentThreadSummary,
  OpenInEditor,
} from "../../../../lib/agents/types";
import { sourceOfId } from "../../../../lib/agents/store";
import { rememberFolder } from "../../../../lib/agents/folders";
import { Button, IconButton, Input, useAnchoredPopover } from "../../../../ui";
import { menuIndex, typeaheadIndex } from "../../../../lib/a11y";
import { startThreadDrag } from "../agentPanes";
import AgentStatusDot from "../../common/AgentStatusDot";
import AgentSubagentList from "./AgentSubagentList";
import ProviderIcon from "../../../common/ProviderIcon";
import useMenuKeyboard from "../../common/useMenuKeyboard";
import { useGitBranch, describeGitBranch } from "../../common/useGitBranch";
import {
  activeWorkingThreads,
  buildProjectTree,
  filterProjectTree,
  flattenOrder,
  moveFolder,
  moveThread,
} from "./agentSidebarTree";
import type { ThreadDropTarget } from "./agentSidebarTree";
import AgentApprovalCard from "../AgentConversation/AgentApprovalCard";
import AgentQuestionCard from "../AgentConversation/AgentQuestionCard";

const AGENT_FOLDER_DRAG_TYPE = "application/x-arc-agent-folder";
const ROW_MENU_BASE =
  "agents-row-menu absolute z-popover min-w-[180px] flex flex-col p-xs border border-app-border-subtle rounded-lg bg-app-raised shadow-md";
const MENU_ITEM_BUTTON = "ui-menu-item justify-start flex-none enabled:hover:bg-app-selected!";
const STATUS_COLOR_CLASS = {
  working: "text-app-accent-strong",
  starting: "text-app-accent-strong",
  running: "text-app-accent-strong",
  done: "text-app-accent-strong",
  completed: "text-app-accent-strong",
  "needs-input": "text-app-warning",
  waiting: "text-app-warning",
  error: "text-app-error",
  failed: "text-app-error",
} satisfies Record<string, string>;
const statusColorClass = (status: string) =>
  STATUS_COLOR_CLASS[status as keyof typeof STATUS_COLOR_CLASS] ?? "text-app-muted";


const focusOnMount = (node: HTMLInputElement | null) => node?.focus();

const pendingPromptCount = (thread: AgentThreadSummary) =>
  thread.pendingApprovals.length + thread.pendingQuestions.length;

const STATUS_TEXT: Partial<Record<AgentThreadSummary["uiStatus"], string>> = {
  "needs-input": "Needs input",
  done: "Done",
  error: "Error",
};

function formatElapsedShort(iso: string): string {
  const seconds = Math.max(1, Math.floor((Date.now() - Date.parse(iso)) / 1000));
  if (seconds < 60) return `${seconds}s`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m`;
  return `${Math.floor(seconds / 3600)}h`;
}

const setNativeDragImage = (
  event: ReactDragEvent<HTMLElement>,
  source: Element | null,
) => {
  const transfer = event.dataTransfer;
  if (!transfer || !source || typeof transfer.setDragImage !== "function") {
    return;
  }
  transfer.setDragImage(source, 0, 0);
};

type Dragging =
  | { kind: "thread"; threadId: string }
  | { kind: "folder"; folderId: string };

type DropTarget =
  | { kind: "section"; section: "closed" | "archived" }
  | { kind: "folder"; projectId: string; folderId: string; after: boolean }
  | {
      kind: "thread";
      projectId: string;
      threadId: string;
      folderId?: string;
      after: boolean;
    }
  | { kind: "project"; projectId: string };

function ThreadBranch({
  root,
  worktreePath,
}: {
  root: string;
  worktreePath?: string;
}) {
  const entry = useGitBranch(root);
  const branch = describeGitBranch(entry, worktreePath);
  if (!branch) return null;
  return (
    <span
      className={`agents-thread-branch inline-flex items-center gap-xs max-w-full min-w-0 text-app-muted text-sm leading-tight${branch.worktree ? " is-worktree" : ""}`}
      title={branch.title}
    >
      {branch.worktree ? <GitFork size={14} className="flex-none" /> : <GitBranch size={14} className="flex-none" />}
      <span className="agents-thread-branch-name min-w-0 truncate">{branch.label}</span>
    </span>
  );
}

function ProjectActions({
  project,
  onNewThread,
  onNewFolder,
  onRevealProject,
  onRemoveProject,
}: {
  project: AgentProject;
  onNewThread: (projectId: string) => void;
  onNewFolder: () => void;
  onRevealProject?: () => void;
  onRemoveProject: () => void;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLSpanElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menu = useMenuKeyboard({
    open,
    onClose: () => setOpen(false),
    rootRef,
    triggerRef,
  });
  useAnchoredPopover({
    active: open,
    popoverRef: menu.menuRef,
    anchorRef: rootRef,
    placement: "bottom-end",
  });
  return (
    <span
      className={`agents-project-actions relative inline-flex items-center flex-none transition-opacity duration-fast ease-standard group-hover:opacity-100 group-focus-within:opacity-100 ${
        open
          ? "opacity-100"
          : "pointer-events-none opacity-0 group-hover:pointer-events-auto group-focus-within:pointer-events-auto"
      }`}
      ref={rootRef}
    >
      <IconButton
        label={`New chat in ${project.name}`}
        className="agents-project-action"
        onClick={() => onNewThread(project.id)}
      >
        <Plus size={16} />
      </IconButton>
      <IconButton
        label={`New folder in ${project.name}`}
        className="agents-project-action"
        onClick={onNewFolder}
      >
        <FolderPlus size={16} />
      </IconButton>
      <IconButton
        ref={triggerRef}
        label={`${project.name} actions`}
        className="agents-project-menu-button aria-expanded:text-app-text"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        onKeyDown={(event) => {
          if (!open && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
            event.preventDefault();
            setOpen(true);
          }
        }}
      >
        <Ellipsis size={16} />
      </IconButton>
      {open ? (
        <div
          ref={menu.menuRef}
          popover="manual"
          className={`agents-project-menu ui-menu ${ROW_MENU_BASE} top-[calc(100%+var(--space-xs))] right-0`}
          role="menu"
          aria-label="Project actions"
          tabIndex={-1}
          onKeyDown={menu.onMenuKeyDown}
        >
          <Button
            variant="ghost"
            size="sm"
            role="menuitem"
            className={`agents-project-menu-item ${MENU_ITEM_BUTTON}`}
            onClick={() => {
              menu.closeAndRestore();
              onNewFolder();
            }}
          >
            <FolderPlus size={15} />
            New folder
          </Button>
          <div className="menu-divider ui-menu-separator" role="separator" />
          {onRevealProject ? (
            <Button
              variant="ghost"
              size="sm"
              role="menuitem"
              className={`agents-project-menu-item ${MENU_ITEM_BUTTON}`}
              onClick={() => {
                menu.closeAndRestore();
                onRevealProject();
              }}
            >
              <FolderOpen size={15} />
              Open in file explorer
            </Button>
          ) : null}
          {onRevealProject ? (
            <div className="menu-divider ui-menu-separator" role="separator" />
          ) : null}
          <Button
            variant="ghost"
            size="sm"
            role="menuitem"
            className={`agents-project-menu-item is-danger ${MENU_ITEM_BUTTON}`}
            onClick={() => {
              menu.closeAndRestore();
              onRemoveProject();
            }}
          >
            <Trash2 size={15} />
            Remove project
          </Button>
        </div>
      ) : null}
    </span>
  );
}

function FolderActions({
  folder,
  onRename,
  onDelete,
}: {
  folder: AgentFolder;
  onRename: () => void;
  onDelete: () => void;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLSpanElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menu = useMenuKeyboard({
    open,
    onClose: () => setOpen(false),
    rootRef,
    triggerRef,
  });
  useAnchoredPopover({
    active: open,
    popoverRef: menu.menuRef,
    anchorRef: rootRef,
    placement: "bottom-end",
  });
  return (
    <span className="agents-folder-actions relative inline-flex items-center flex-none" ref={rootRef}>
      <IconButton
        ref={triggerRef}
        label={`${folder.name} actions`}
        className="agents-folder-menu-button pointer-events-none opacity-0 transition-opacity duration-fast ease-standard group-hover:pointer-events-auto group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:opacity-100 aria-expanded:pointer-events-auto aria-expanded:opacity-100"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        onKeyDown={(event) => {
          if (!open && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
            event.preventDefault();
            setOpen(true);
          }
        }}
      >
        <Ellipsis size={16} />
      </IconButton>
      {open ? (
        <div
          ref={menu.menuRef}
          popover="manual"
          className={`agents-folder-menu ui-menu ${ROW_MENU_BASE} top-[calc(100%+var(--space-xs))] right-0`}
          role="menu"
          aria-label="Folder actions"
          tabIndex={-1}
          onKeyDown={menu.onMenuKeyDown}
        >
          <Button
            variant="ghost"
            size="sm"
            role="menuitem"
            className={MENU_ITEM_BUTTON}
            onClick={() => {
              setOpen(false);
              onRename();
            }}
          >
            <Pencil size={15} /> Rename
          </Button>
          <div className="menu-divider ui-menu-separator" role="separator" />
          <Button
            variant="ghost"
            size="sm"
            role="menuitem"
            className={`agents-danger is-danger ${MENU_ITEM_BUTTON}`}
            onClick={() => {
              menu.closeAndRestore();
              onDelete();
            }}
          >
            <Trash2 size={15} /> Delete
          </Button>
        </div>
      ) : null}
    </span>
  );
}

export default function AgentSidebar({
  computers = [],
  projects,
  folders = [],
  threads,
  providers,
  activeProjectId,
  activeThreadId,
  activeSubagentId,
  onOpenSubagent,
  onAddProject,
  onRemoveProject,
  onOpenProjectInEditor,
  onRevealProject,
  onNewThread,
  onOpenThread,
  onDeleteThread,
  onRenameThread,
  onArchiveThread,
  onCloseThread,
  onMoveThread,
  onCreateFolder,
  onRenameFolder,
  onDeleteFolder,
  onApplyOrder,
  onRespondApproval,
  onRespondQuestion,
  onRejectQuestion,
  onHide,
  showHide = true,
  openInEditor = "arc",
  allowWorktreeOpen = true,
  closing = false,
  onClose,
  topAction,
  footer,
}: {
  computers?: AgentComputer[];
  projects: AgentProject[];
  folders?: AgentFolder[];
  threads: AgentThreadSummary[];
  providers: AgentProviderInstance[];
  activeProjectId: string | null;
  activeThreadId: string | null;
  activeSubagentId: string | null;
  onOpenSubagent: (subagentId: string) => void;
  onAddProject: () => void;
  onRemoveProject: (projectId: string) => void;
  onOpenProjectInEditor: (path: string, editor: OpenInEditor) => void;
  onRevealProject?: (path: string) => void;
  onNewThread: (projectId: string) => void;
  onOpenThread: (threadId: string) => void;
  onDeleteThread: (threadId: string) => void | Promise<void>;
  onRenameThread: (threadId: string, title: string) => void;
  onArchiveThread: (threadId: string, archived: boolean) => void;
  onCloseThread?: (threadId: string, closed: boolean) => void | Promise<void>;
  onMoveThread?: (
    threadId: string,
    projectId: string,
    folderId?: string,
  ) => void | Promise<void>;
  onCreateFolder: (projectId: string) => Promise<string | null>;
  onRenameFolder: (folderId: string, name: string) => void;
  onDeleteFolder: (folderId: string) => void;
  onApplyOrder: (projectId: string, entries: AgentSidebarEntry[]) => void;
  onRespondApproval: (
    approvalId: string,
    decision: "once" | "always" | "reject",
  ) => void;
  onRespondQuestion: (questionId: string, answers: unknown) => void;
  onRejectQuestion: (questionId: string) => void;
  onHide?: () => void;
  showHide?: boolean;
  openInEditor?: OpenInEditor;
  allowWorktreeOpen?: boolean;
  closing?: boolean;
  onClose?: () => void;
  topAction?: ReactNode;
  footer?: ReactNode;
}) {
  const activePromptThreadId =
    threads.find(
      (thread) =>
        thread.id === activeThreadId && pendingPromptCount(thread) > 0,
    )?.id ?? null;
  const [promptState, setPromptState] = useState<{
    activePromptThreadId: string | null;
    openPromptThreadId: string | null;
  }>(() => ({
    activePromptThreadId,
    openPromptThreadId: activePromptThreadId,
  }));
  if (promptState.activePromptThreadId !== activePromptThreadId) {
    setPromptState({
      activePromptThreadId,
      openPromptThreadId: activePromptThreadId,
    });
  }
  const openPromptThreadId =
    promptState.activePromptThreadId === activePromptThreadId
      ? promptState.openPromptThreadId
      : activePromptThreadId;
  const [expansion, setExpansion] = useState<{
    activeProjectId: string | null;
    expanded: Set<string>;
  }>(() => ({
    activeProjectId,
    expanded: new Set(activeProjectId ? [activeProjectId] : []),
  }));
  const expanded =
    expansion.activeProjectId === activeProjectId
      ? expansion.expanded
      : new Set(activeProjectId ? [activeProjectId] : []);
  const setExpanded = (
    update: Set<string> | ((current: Set<string>) => Set<string>),
  ) => {
    setExpansion({
      activeProjectId,
      expanded: typeof update === "function" ? update(expanded) : update,
    });
  };
  const [archivedOpen, setArchivedOpen] = useState(false);
  const [closedOpen, setClosedOpen] = useState(false);
  const [collapsedFolders, setCollapsedFolders] = useState<Set<string>>(
    new Set(),
  );
  const [workingOpen, setWorkingOpen] = useState(true);
  const [expandedSubagentThreads, setExpandedSubagentThreads] = useState<Set<string>>(
    new Set(),
  );
  const [renamingId, setRenamingId] = useState("");
  const [renameValue, setRenameValue] = useState("");
  const [renamingFolderId, setRenamingFolderId] = useState("");
  const [folderRenameValue, setFolderRenameValue] = useState("");
  const [dragging, setDragging] = useState<Dragging | null>(null);
  const [dropHint, setDropHint] = useState<{
    key: string;
    position: "before" | "after";
  } | null>(null);
  const [folderDrop, setFolderDrop] = useState<string | null>(null);
  const [projectDrop, setProjectDrop] = useState<string | null>(null);
  const [archivedDrop, setArchivedDrop] = useState(false);
  const [closedDrop, setClosedDrop] = useState(false);
  const [contextMenu, setContextMenu] = useState<{
    threadId: string;
    x: number;
    y: number;
  } | null>(null);
  const [query, setQuery] = useState("");
  const [collapsedComputers, setCollapsedComputers] = useState<Set<string>>(() => {
    try {
      const saved: unknown = JSON.parse(
        localStorage.getItem("arc.agentComputerCollapsed") ?? "[]",
      );
      return new Set(
        Array.isArray(saved)
          ? saved.filter((entry): entry is string => typeof entry === "string")
          : [],
      );
    } catch {
      return new Set();
    }
  });
  const menuRef = useRef<HTMLDivElement>(null);
  const menuReturnFocusRef = useRef<HTMLElement | null>(null);
  const sidebarRef = useRef<HTMLElement>(null);
  const dragSourceRef = useRef<HTMLElement | null>(null);
  const dragPlaceholderRef = useRef<HTMLElement | null>(null);
  const dragOffsetRef = useRef<{ x: number; y: number } | null>(null);
  const nativeDragImageRef = useRef<HTMLDivElement>(null);
  const search = query.trim().toLowerCase();

  useAnchoredPopover({
    active: Boolean(contextMenu),
    popoverRef: menuRef,
    getAnchorRect: () =>
      contextMenu
        ? {
            left: contextMenu.x,
            top: contextMenu.y,
            right: contextMenu.x,
            bottom: contextMenu.y,
            width: 0,
            height: 0,
          }
        : null,
    anchorKey: contextMenu,
    offset: 0,
  });

  const closeContextMenu = (restoreFocus = true) => {
    const target = menuReturnFocusRef.current;
    setContextMenu(null);
    if (restoreFocus) window.requestAnimationFrame(() => target?.focus());
  };

  useEffect(() => {
    if (!contextMenu) return;
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as HTMLElement;
      if (menuRef.current?.contains(target)) return;
      setContextMenu(null);
    };
    document.addEventListener("mousedown", onPointerDown);
    window.requestAnimationFrame(() => {
      menuRef.current?.querySelector<HTMLElement>(".ui-menu-item:not(:disabled)")?.focus();
    });
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
    };
  }, [contextMenu]);

  const onContextMenuKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const menu = menuRef.current;
    if (!menu) return;
    if (event.key === "Escape" || event.key === "Tab") {
      event.preventDefault();
      event.stopPropagation();
      closeContextMenu(true);
      return;
    }
    const items = Array.from(menu.querySelectorAll<HTMLElement>(".ui-menu-item"))
      .filter((element) => !(element as HTMLButtonElement).disabled);
    if (!items.length) return;
    const current = Math.max(0, items.indexOf(document.activeElement as HTMLElement));
    const next = menuIndex(current, items.length, event.key);
    if (next !== null) {
      event.preventDefault();
      items[next]?.focus();
      return;
    }
    if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      const match = typeaheadIndex(
        items.map((item) => item.textContent ?? ""),
        current,
        event.key,
      );
      if (match !== null) {
        event.preventDefault();
        items[match]?.focus();
      }
    }
  };

  const grouped = useMemo(() => {
    const map = new Map<string, AgentThreadSummary[]>();
    for (const thread of threads) {
      const list = map.get(thread.projectId) ?? [];
      list.push(thread);
      map.set(thread.projectId, list);
    }
    return map;
  }, [threads]);

  const activeWorking = useMemo(
    () => activeWorkingThreads(threads),
    [threads],
  );

  const matchesSearch = (thread: AgentThreadSummary) =>
    !search ||
    thread.title.toLowerCase().includes(search) ||
    Boolean(
      projects
        .find((project) => project.id === thread.projectId)
        ?.name.toLowerCase()
        .includes(search),
    );

  const archivedChats = threads.filter(
    (thread) =>
      thread.archivedAt && !thread.closedAt && matchesSearch(thread),
  );

  const closedChats = threads.filter(
    (thread) =>
      thread.closedAt && !thread.archivedAt && matchesSearch(thread),
  );

  const projectForThread = (thread: AgentThreadSummary) =>
    projects.find((project) => project.id === thread.projectId);

  const startRename = (thread: AgentThreadSummary) => {
    setContextMenu(null);
    setRenamingId(thread.id);
    setRenameValue(thread.title);
  };

  const commitRename = (thread: AgentThreadSummary) => {
    const title = renameValue.trim();
    setRenamingId("");
    setRenameValue("");
    if (title && title !== thread.title) onRenameThread(thread.id, title);
  };

  const startRenameFolder = (folder: AgentFolder) => {
    setRenamingFolderId(folder.id);
    setFolderRenameValue(folder.name);
  };

  const commitFolderRename = (folder: AgentFolder) => {
    const name = folderRenameValue.trim();
    setRenamingFolderId("");
    setFolderRenameValue("");
    if (name && name !== folder.name) onRenameFolder(folder.id, name);
  };

  const createFolder = async (projectId: string) => {
    setExpanded((current) => new Set(current).add(projectId));
    const folderId = await onCreateFolder(projectId);
    if (!folderId) return;
    setCollapsedFolders((current) => {
      const next = new Set(current);
      next.delete(folderId);
      return next;
    });
    setRenamingFolderId(folderId);
    setFolderRenameValue("New folder");
  };

  const confirmDeleteThread = async (thread: AgentThreadSummary) => {
    setContextMenu(null);
    menuReturnFocusRef.current?.focus();
    const choice = await showArcDialog({
      title: "Delete chat?",
      message: thread.worktreePath
        ? `Delete "${thread.title}"? Its worktree changes will be discarded.`
        : `Delete "${thread.title}"?`,
      buttons: [
        { label: "Cancel", value: "cancel" },
        { label: "Delete", value: "delete", primary: true, danger: true },
      ],
    });
    if (choice === "delete") await onDeleteThread(thread.id);
  };

  const confirmDeleteFolder = async (folder: AgentFolder) => {
    const result = await showArcDialogWithCheckbox({
      title: "Delete folder?",
      message: `Delete "${folder.name}"? Its chats move to the project root unless you delete them too.`,
      checkboxLabel: "Also delete the chats",
      buttons: [
        { label: "Cancel", value: "cancel" },
        { label: "Delete", value: "delete", primary: true, danger: true },
      ],
    });
    if (result?.value !== "delete") return;
    if (result.checked) {
      for (const thread of threads.filter(
        (thread) => thread.folderId === folder.id,
      )) {
        await onDeleteThread(thread.id);
      }
    }
    onDeleteFolder(folder.id);
  };

  const confirmClearSection = async (
    kind: "closed" | "archived",
    list: AgentThreadSummary[],
  ) => {
    const label = kind === "closed" ? "closed" : "archived";
    const choice = await showArcDialog({
      title: `Clear ${label} chats?`,
      message: `Delete ${list.length} ${label} ${list.length === 1 ? "chat" : "chats"}? Their transcripts and worktree changes will be discarded.`,
      buttons: [
        { label: "Cancel", value: "cancel" },
        { label: "Clear", value: "clear", primary: true, danger: true },
      ],
    });
    if (choice !== "clear") return;
    for (const thread of list) await onDeleteThread(thread.id);
  };

  const confirmRemoveProject = async (project: AgentProject) => {
    const choice = await showArcDialog({
      title: "Remove project?",
      message: `Remove ${project.name} from Arc? Its chats, transcripts, and worktree changes will be deleted.`,
      buttons: [
        { label: "Cancel", value: "cancel" },
        { label: "Remove", value: "remove", primary: true, danger: true },
      ],
    });
    if (choice === "remove") onRemoveProject(project.id);
  };

  const toggleProject = (projectId: string) => {
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(projectId)) next.delete(projectId);
      else next.add(projectId);
      return next;
    });
  };

  const toggleFolder = (folder: AgentFolder) => {
    setCollapsedFolders((current) => {
      const next = new Set(current);
      if (next.has(folder.id)) {
        next.delete(folder.id);
        rememberFolder(folder.projectId, folder.id);
      } else {
        next.add(folder.id);
      }
      return next;
    });
  };

  const toggleSubagents = (threadId: string) => {
    setExpandedSubagentThreads((current) => {
      const next = new Set(current);
      if (next.has(threadId)) next.delete(threadId);
      else next.add(threadId);
      return next;
    });
  };

  const startDragSource = (
    event: ReactDragEvent<HTMLElement>,
    source: HTMLElement | null,
  ) => {
    setNativeDragImage(event, nativeDragImageRef.current);
    if (!source) return;
    const rect = source.getBoundingClientRect();
    const placeholder = document.createElement("li");
    placeholder.className = "agents-drag-placeholder";
    placeholder.setAttribute("aria-hidden", "true");
    if (rect.width) placeholder.style.width = `${rect.width}px`;
    if (rect.height) placeholder.style.height = `${rect.height}px`;
    source.parentNode?.insertBefore(placeholder, source);
    const host = source.closest<HTMLElement>(".app-shell") ?? document.body;
    dragSourceRef.current = source;
    dragPlaceholderRef.current = placeholder;
    dragOffsetRef.current = {
      x: event.clientX && rect.width ? event.clientX - rect.left : rect.width / 2,
      y: event.clientY && rect.height ? event.clientY - rect.top : rect.height / 2,
    };
    source.style.position = "fixed";
    source.style.top = "0";
    source.style.left = "0";
    source.style.margin = "0";
    if (rect.width) source.style.width = `${rect.width}px`;
    if (rect.height) source.style.height = `${rect.height}px`;
    source.style.transform = `translate3d(${rect.left}px, ${rect.top}px, 0)`;
    host.append(source);
  };

  const clearDrag = useCallback(() => {
    const source = dragSourceRef.current;
    const placeholder = dragPlaceholderRef.current;
    if (source) {
      source.style.removeProperty("transform");
      source.style.removeProperty("width");
      source.style.removeProperty("height");
      source.style.removeProperty("position");
      source.style.removeProperty("top");
      source.style.removeProperty("left");
      source.style.removeProperty("margin");
      if (placeholder?.parentNode) {
        placeholder.parentNode.insertBefore(source, placeholder);
      }
    }
    placeholder?.remove();
    dragSourceRef.current = null;
    dragPlaceholderRef.current = null;
    dragOffsetRef.current = null;
    setDragging(null);
    setDropHint(null);
    setFolderDrop(null);
    setProjectDrop(null);
    setArchivedDrop(false);
    setClosedDrop(false);
  }, []);



  const projectTree = useCallback(
    (projectId: string) =>
      buildProjectTree(projectId, grouped.get(projectId) ?? [], folders),
    [grouped, folders],
  );

  const reorderThread = useCallback(
    (
      projectId: string,
      threadId: string,
      target: ThreadDropTarget,
    ) => {
      const next = moveThread(projectTree(projectId), threadId, target);
      onApplyOrder(projectId, flattenOrder(next));
    },
    [onApplyOrder, projectTree],
  );

  const reorderFolder = useCallback(
    (
      projectId: string,
      folderId: string,
      target:
        | { kind: "folder"; folderId: string; after: boolean }
        | { kind: "thread"; threadId: string; after: boolean },
    ) => {
      const next = moveFolder(projectTree(projectId), folderId, target);
      onApplyOrder(projectId, flattenOrder(next));
    },
    [onApplyOrder, projectTree],
  );

  const moveThreadFromDrop = useCallback(
    (
      targetProjectId: string,
      targetFolderId: string | undefined,
      target: ThreadDropTarget,
    ) => {
      if (dragging?.kind !== "thread") return;
      const thread = threads.find((entry) => entry.id === dragging.threadId);
      if (
        thread &&
        (thread.archivedAt ||
          thread.closedAt ||
          thread.projectId !== targetProjectId)
      ) {
        void onMoveThread?.(thread.id, targetProjectId, targetFolderId);
      } else {
        reorderThread(targetProjectId, dragging.threadId, target);
      }
      clearDrag();
    },
    [clearDrag, dragging, onMoveThread, reorderThread, threads],
  );

  const dragActionsRef = useRef<{
    threads: AgentThreadSummary[];
    onArchiveThread: (threadId: string, archived: boolean) => void;
    onCloseThread?: (threadId: string, closed: boolean) => void | Promise<void>;
    moveThreadFromDrop: (
      targetProjectId: string,
      targetFolderId: string | undefined,
      target: ThreadDropTarget,
    ) => void;
    reorderFolder: (
      projectId: string,
      folderId: string,
      target:
        | { kind: "folder"; folderId: string; after: boolean }
        | { kind: "thread"; threadId: string; after: boolean },
    ) => void;
  } | null>(null);
  useEffect(() => {
    dragActionsRef.current = {
      threads,
      onArchiveThread,
      onCloseThread,
      moveThreadFromDrop,
      reorderFolder,
    };
  }, [threads, onArchiveThread, onCloseThread, moveThreadFromDrop, reorderFolder]);

  useEffect(() => {
    if (!dragging) return;
    const actions = dragActionsRef.current;
    if (!actions) return;
    const root = document.documentElement;
    root.classList.add("agents-dragging");
    const applyTransform = (clientX: number, clientY: number) => {
      const source = dragSourceRef.current;
      const offset = dragOffsetRef.current;
      if (!source || !offset) return;
      source.style.transform = `translate3d(${clientX - offset.x}px, ${clientY - offset.y}px, 0)`;
    };
    const resolveTarget = (
      clientX: number,
      clientY: number,
    ): DropTarget | null => {
      if (typeof document.elementsFromPoint !== "function") return null;
      const sidebar = sidebarRef.current;
      if (!sidebar) return null;
      const source = dragSourceRef.current;
      for (const node of document.elementsFromPoint(clientX, clientY)) {
        if (!(node instanceof HTMLElement)) continue;
        if (source?.contains(node)) continue;
        if (!sidebar.contains(node)) continue;
        const sectionElement = node.closest<HTMLElement>("[data-section-kind]");
        if (sectionElement) {
          if (dragging.kind !== "thread") return null;
          const kind = sectionElement.dataset.sectionKind;
          if (kind === "closed" || kind === "archived") {
            return { kind: "section", section: kind };
          }
          return null;
        }
        if (dragging.kind === "thread") {
          const rootDrop = node.closest<HTMLElement>("[data-root-project-id]");
          if (rootDrop?.dataset.rootProjectId) {
            return { kind: "project", projectId: rootDrop.dataset.rootProjectId };
          }
        }
        const folderRow = node.closest<HTMLElement>("[data-folder-id]");
        if (folderRow?.dataset.folderId && folderRow.dataset.projectId) {
          if (
            dragging.kind === "folder" &&
            dragging.folderId === folderRow.dataset.folderId
          ) {
            continue;
          }
          const rect = folderRow.getBoundingClientRect();
          return {
            kind: "folder",
            projectId: folderRow.dataset.projectId,
            folderId: folderRow.dataset.folderId,
            after: clientY > rect.top + rect.height / 2,
          };
        }
        const threadItem = node.closest<HTMLElement>(
          ".agents-thread-item[data-thread-id]",
        );
        if (threadItem && !threadItem.closest(".agents-active-working")) {
          const threadId = threadItem.dataset.threadId;
          const target = threadId
            ? actions.threads.find((entry) => entry.id === threadId)
            : undefined;
          if (target) {
            if (dragging.kind === "folder" && target.folderId) continue;
            const rect = threadItem.getBoundingClientRect();
            return {
              kind: "thread",
              projectId: target.projectId,
              threadId: target.id,
              folderId: target.folderId,
              after: clientY > rect.top + rect.height / 2,
            };
          }
        }
        if (dragging.kind === "thread") {
          const projectRow = node.closest<HTMLElement>("[data-project-id]");
          if (projectRow?.dataset.projectId) {
            return { kind: "project", projectId: projectRow.dataset.projectId };
          }
        }
      }
      return null;
    };
    let feedbackKey = "";
    const setFeedback = (target: DropTarget | null) => {
      const key = !target
        ? ""
        : target.kind === "section"
          ? `section:${target.section}`
          : target.kind === "project"
            ? `project:${target.projectId}`
            : target.kind === "folder"
              ? `folder:${target.folderId}:${target.after}`
              : `thread:${target.threadId}:${target.after}`;
      if (key === feedbackKey) return;
      feedbackKey = key;
      setDropHint(null);
      setFolderDrop(null);
      setProjectDrop(null);
      setArchivedDrop(false);
      setClosedDrop(false);
      if (!target) return;
      if (target.kind === "section") {
        if (target.section === "closed") setClosedDrop(true);
        else setArchivedDrop(true);
      } else if (target.kind === "project") {
        setProjectDrop(target.projectId);
      } else if (target.kind === "folder") {
        if (dragging.kind === "thread") {
          setFolderDrop(target.folderId);
        } else {
          setDropHint({
            key: `folder:${target.folderId}`,
            position: target.after ? "after" : "before",
          });
        }
      } else {
        setDropHint({
          key: `thread:${target.threadId}`,
          position: target.after ? "after" : "before",
        });
      }
    };
    const performDrop = (target: DropTarget) => {
      if (target.kind === "section") {
        if (dragging.kind !== "thread") return;
        const thread = actions.threads.find((entry) => entry.id === dragging.threadId);
        if (target.section === "closed" && !thread?.closedAt) {
          void actions.onCloseThread?.(dragging.threadId, true);
        } else if (target.section === "archived" && !thread?.archivedAt) {
          actions.onArchiveThread(dragging.threadId, true);
        }
        return;
      }
      if (target.kind === "project") {
        if (dragging.kind === "thread") {
          actions.moveThreadFromDrop(target.projectId, undefined, { kind: "root-end" });
        }
        return;
      }
      if (target.kind === "folder") {
        if (dragging.kind === "thread") {
          setCollapsedFolders((current) => {
            const next = new Set(current);
            next.delete(target.folderId);
            return next;
          });
          actions.moveThreadFromDrop(target.projectId, target.folderId, {
            kind: "folder",
            folderId: target.folderId,
          });
        } else {
          actions.reorderFolder(target.projectId, dragging.folderId, {
            kind: "folder",
            folderId: target.folderId,
            after: target.after,
          });
        }
        return;
      }
      if (dragging.kind === "thread") {
        actions.moveThreadFromDrop(target.projectId, target.folderId, {
          kind: "thread",
          threadId: target.threadId,
          after: target.after,
        });
      } else {
        actions.reorderFolder(target.projectId, dragging.folderId, {
          kind: "thread",
          threadId: target.threadId,
          after: target.after,
        });
      }
    };
    const handleDrag = (event: Event) => {
      const dragEvent = event as DragEvent;
      if (
        typeof dragEvent.clientY !== "number" ||
        typeof dragEvent.clientX !== "number"
      ) {
        return;
      }
      applyTransform(dragEvent.clientX, dragEvent.clientY);
      const target = resolveTarget(dragEvent.clientX, dragEvent.clientY);
      if (target) {
        dragEvent.preventDefault();
        dragEvent.stopPropagation();
        if (dragEvent.dataTransfer) dragEvent.dataTransfer.dropEffect = "move";
      }
      setFeedback(target);
    };
    const handleDragEnter = (event: Event) => {
      const dragEvent = event as DragEvent;
      if (
        typeof dragEvent.clientY !== "number" ||
        typeof dragEvent.clientX !== "number"
      ) {
        return;
      }
      const target = resolveTarget(dragEvent.clientX, dragEvent.clientY);
      if (target) {
        dragEvent.preventDefault();
        dragEvent.stopPropagation();
        if (dragEvent.dataTransfer) dragEvent.dataTransfer.dropEffect = "move";
      }
    };
    const handleDrop = (event: Event) => {
      const dragEvent = event as DragEvent;
      if (
        typeof dragEvent.clientY !== "number" ||
        typeof dragEvent.clientX !== "number"
      ) {
        return;
      }
      const target = resolveTarget(dragEvent.clientX, dragEvent.clientY);
      if (!target) {
        setFeedback(null);
        return;
      }
      dragEvent.preventDefault();
      dragEvent.stopPropagation();
      performDrop(target);
      setFeedback(null);
      clearDrag();
    };
    const handleDragEnd = () => clearDrag();
    window.addEventListener("dragenter", handleDragEnter, true);
    window.addEventListener("dragover", handleDrag, true);
    window.addEventListener("drag", handleDrag, true);
    window.addEventListener("drop", handleDrop, true);
    window.addEventListener("dragend", handleDragEnd, true);
    return () => {
      root.classList.remove("agents-dragging");
      window.removeEventListener("dragenter", handleDragEnter, true);
      window.removeEventListener("dragover", handleDrag, true);
      window.removeEventListener("drag", handleDrag, true);
      window.removeEventListener("drop", handleDrop, true);
      window.removeEventListener("dragend", handleDragEnd, true);
    };
  }, [dragging, clearDrag]);

  const openThread = (thread: AgentThreadSummary) => {
    if (thread.folderId) rememberFolder(thread.projectId, thread.folderId);
    onOpenThread(thread.id);
  };

  const togglePrompt = (thread: AgentThreadSummary) => {
    setPromptState({
      activePromptThreadId,
      openPromptThreadId:
        openPromptThreadId === thread.id
          ? activePromptThreadId && activePromptThreadId !== thread.id
            ? activePromptThreadId
            : null
          : thread.id,
    });
  };

  const renderThread = (
    thread: AgentThreadSummary,
    options: { inSection?: boolean; rootLevel?: boolean; inSublist?: boolean; inFolder?: boolean } = {},
  ) => {
    if (renamingId === thread.id) {
      return (
        <li key={thread.id} className="agents-thread-item active relative flex items-center gap-0.5 rounded-lg">
          <input
            ref={focusOnMount}
            aria-label="Chat name"
            className="agents-thread-rename-input flex-1 min-w-0 [html_&]:h-control-lg [html_&]:rounded-lg [html_&]:border-app-accent my-px px-sm py-xs border outline-hidden! bg-app-input text-app-text font-ui text-md focus-visible:outline-hidden! [html_&]:focus-visible:border-app-accent [html_&]:enabled:hover:border-app-accent"
            value={renameValue}
            onChange={(event) => setRenameValue(event.target.value)}
            onBlur={() => {
              setRenamingId("");
              setRenameValue("");
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                commitRename(thread);
              } else if (event.key === "Escape") {
                setRenamingId("");
                setRenameValue("");
              }
            }}
          />
        </li>
      );
    }
    const provider = providers.find(
      (entry) => entry.id === thread.providerInstanceId,
    );
    const project = projectForThread(thread);
    const subagents = thread.subagents.filter(
      (subagent) =>
        subagent.status === "starting" ||
        subagent.status === "running" ||
        subagent.status === "waiting" ||
        subagent.status === "unknown",
    );
    const draggingThis =
      dragging?.kind === "thread" && dragging.threadId === thread.id;
    const inSection = options.inSection ?? false;
    const rootLevel = options.rootLevel ?? false;
    const inSublist = options.inSublist ?? false;
    const inFolder = options.inFolder ?? false;
    const hint =
      dropHint?.key === `thread:${thread.id}` ? dropHint.position : null;
    const statusText =
      thread.uiStatus === "working"
        ? `Working for ${formatElapsedShort(thread.updatedAt)}`
        : STATUS_TEXT[thread.uiStatus];
    const promptCount = pendingPromptCount(thread);
    const promptOpen = openPromptThreadId === thread.id && promptCount > 0;
    const pendingPrompts = promptOpen
      ? [
          ...thread.pendingApprovals.map((approval) => ({
            kind: "approval" as const,
            createdAt: approval.createdAt,
            approval,
          })),
          ...thread.pendingQuestions.map((question) => ({
            kind: "question" as const,
            createdAt: question.createdAt,
            question,
          })),
        ].sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      : [];
    return (
      <li
        key={thread.id}
        data-thread-id={thread.id}
        className={[
          "agents-thread-item relative flex gap-0.5 rounded-lg",
          subagents.length || promptCount ? "flex-col items-stretch" : "items-center",
          thread.id === activeThreadId ? "active" : "",
          draggingThis ? "agents-drag-item-floating" : "",
          subagents.length ? "agents-thread-item-has-subagents" : "",
          promptCount ? "agents-thread-item-has-prompt" : "",
        ]
          .filter(Boolean)
          .join(" ")}
        onContextMenu={(event) => {
          event.preventDefault();
          const row = event.currentTarget.querySelector<HTMLElement>(".agents-thread-button");
          menuReturnFocusRef.current = row ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
          setContextMenu({
            threadId: thread.id,
            x: event.clientX,
            y: event.clientY,
          });
        }}
      >
        <div
          className={[
            "agents-thread-row group relative flex items-center gap-0.5 w-full min-w-0 rounded-md transition-colors duration-fast ease-standard hover:bg-app-hover",
            thread.id === activeThreadId ? "active bg-app-selected hover:bg-app-selected" : "",
            contextMenu?.threadId === thread.id ? "menu-open" : "",
            hint ? `agents-drop-${hint}` : "",
          ]
            .filter(Boolean)
            .join(" ")}
          onDragOver={
            inSection
              ? undefined
              : (event) => {
                  if (!dragging) return;
                  if (dragging.kind === "thread" && dragging.threadId === thread.id) return;
                  if (dragging.kind === "folder" && !rootLevel) return;
                  event.preventDefault();
                  event.stopPropagation();
                  setProjectDrop(null);
                  setFolderDrop(null);
                  const rect = event.currentTarget.getBoundingClientRect();
                  const position =
                    event.clientY > rect.top + rect.height / 2
                      ? "after"
                      : "before";
                  if (
                    dropHint?.key !== `thread:${thread.id}` ||
                    dropHint.position !== position
                  ) {
                    setDropHint({ key: `thread:${thread.id}`, position });
                  }
                }
          }
          onDragLeave={
            inSection
              ? undefined
              : (event) => {
                  if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
                  if (dropHint?.key === `thread:${thread.id}`) setDropHint(null);
                }
          }
          onDrop={
            inSection
              ? undefined
              : (event) => {
                  if (!dragging) return;
                  if (dragging.kind === "folder" && !rootLevel) return;
                  event.preventDefault();
                  event.stopPropagation();
                  const position = hint ?? "before";
                  if (dragging.kind === "thread") {
                    moveThreadFromDrop(thread.projectId, thread.folderId, {
                      kind: "thread",
                      threadId: thread.id,
                      after: position === "after",
                    });
                  } else {
                    reorderFolder(thread.projectId, dragging.folderId, {
                      kind: "thread",
                      threadId: thread.id,
                      after: position === "after",
                    });
                  }
                  if (dragging.kind === "folder") clearDrag();
                }
          }
        >
          {subagents.length ? (
            <IconButton
              label={`${expandedSubagentThreads.has(thread.id) ? "Hide" : "Show"} subagents for ${thread.title}`}
              className={`agents-thread-chevron w-control-md! h-control-md! basis-control-md! shrink-0 grow-0 bg-transparent! enabled:hover:bg-transparent! enabled:active:bg-transparent! ${thread.id === activeThreadId ? "text-app-text" : ""}`}
              aria-expanded={expandedSubagentThreads.has(thread.id)}
              aria-controls={`agents-subagents-${thread.id}`}
              onClick={() => toggleSubagents(thread.id)}
            >
              {expandedSubagentThreads.has(thread.id) ? (
                <ChevronDown size={14} />
              ) : (
                <ChevronRight size={14} />
              )}
            </IconButton>
          ) : rootLevel || inSection ? null : (
            <span className="agents-thread-chevron-spacer inline-block w-control-md basis-control-md shrink-0 grow-0" aria-hidden="true" />
          )}
          <button
            type="button"
            className={[
              "agents-thread-button flex-1 min-w-0 min-h-control-lg grid grid-cols-[auto_minmax(0,1fr)_minmax(0,calc(32%+var(--space-xs)*0))] items-center gap-sm px-lg py-sm rounded-md bg-transparent text-app-text text-left text-md cursor-grab active:cursor-grabbing hover:bg-transparent hover:text-app-text agents-sidebar-max-220:grid-cols-[auto_minmax(0,1fr)_calc(var(--space-xs)*0)]",
              inFolder ? "pl-2xl!" : inSublist ? "pl-[calc(var(--space-xl)+var(--space-xs))]!" : "",
              thread.id === activeThreadId ? "font-medium" : "font-normal",
              statusText ? "has-status" : "",
              rootLevel ? "agents-thread-button-root" : "",
            ]
              .filter(Boolean)
              .join(" ")}
            draggable={!search}
            onDragStart={(event) => {
              startThreadDrag(event, thread.id, thread.projectId);
              startDragSource(
                event,
                event.currentTarget.closest<HTMLElement>(".agents-thread-item"),
              );
              setDropHint(null);
              setFolderDrop(null);
              setProjectDrop(null);
              setArchivedDrop(false);
              setClosedDrop(false);
              setDragging({ kind: "thread", threadId: thread.id });
            }}
            onDragEnd={clearDrag}
            onClick={() => openThread(thread)}
            aria-current={thread.id === activeThreadId ? "true" : undefined}
          >
            <span className={`inline-flex items-center justify-center col-start-1 self-center w-lg basis-lg shrink-0 grow-0 ${statusColorClass(thread.uiStatus)} [&_.agents-status-icon]:inline-flex [&_.agents-status-icon]:items-center [&_.agents-status-icon]:justify-center`}>
              <AgentStatusDot status={thread.uiStatus} />
            </span>
            <span className="agents-thread-content col-start-2 flex items-center gap-xs min-w-0">
              <span
                className="agents-thread-title min-w-0 flex-1 truncate"
                title={thread.title}
              >
                {thread.title}
              </span>
              {statusText ? (
                <span
                  className={`agents-thread-status agents-thread-status-${thread.uiStatus} flex-none truncate text-sm leading-none ${
                    thread.uiStatus === "working"
                      ? "text-app-accent"
                      : thread.uiStatus === "needs-input"
                        ? "text-app-warning"
                        : thread.uiStatus === "error"
                          ? "text-app-error"
                          : "text-app-muted"
                  }`}
                  title={statusText}
                >
                  {statusText}
                </span>
              ) : null}
            </span>
            <span
              className={[
                "agents-thread-provider-stack col-start-3 flex flex-col items-end gap-0.5 min-w-0 max-w-full transition-opacity duration-fast ease-standard group-hover:opacity-0 group-focus-within:opacity-0 agents-sidebar-max-220:hidden!",
                contextMenu?.threadId === thread.id ? "opacity-0" : "",
                "self-center",
              ]
                .filter(Boolean)
                .join(" ")}
            >
              <span className="agents-thread-provider inline-flex items-center justify-center w-xl h-xl text-app-muted">
                <ProviderIcon
                  driver={provider?.driver ?? "opencode"}
                  size={15}
                />
              </span>
              {project ? (
                <ThreadBranch
                  root={thread.worktreePath ?? project.path}
                  worktreePath={thread.worktreePath}
                />
              ) : null}
            </span>
          </button>
          {promptCount ? (
            <IconButton
              label={`${promptOpen ? "Hide" : "Show"} pending prompts for ${thread.title}`}
              className="agents-inline-prompt-toggle flex-none! text-app-warning enabled:hover:bg-app-selected enabled:hover:text-app-text aria-expanded:bg-app-selected aria-expanded:text-app-text"
              size="sm"
              aria-expanded={promptOpen}
              aria-controls={
                promptOpen ? `agents-inline-prompt-${thread.id}` : undefined
              }
              onClick={() => togglePrompt(thread)}
            >
              <MessageSquareWarning size={14} />
            </IconButton>
          ) : null}
          <IconButton
            label={`Chat actions for ${thread.title}`}
            className={`agents-thread-menu-button absolute top-1/2 ${
              promptCount > 0
                ? "right-[calc(var(--control-height-sm)+2px)]!"
                : "right-0"
            } -translate-y-1/2 flex-none! pointer-events-none opacity-0 transition-opacity duration-fast ease-standard group-hover:pointer-events-auto group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:opacity-100 aria-expanded:pointer-events-auto aria-expanded:opacity-100`}
            aria-haspopup="menu"
            aria-expanded={contextMenu?.threadId === thread.id}
            onClick={(event) => {
              if (contextMenu?.threadId === thread.id) {
                closeContextMenu();
                return;
              }
              const rect = event.currentTarget.getBoundingClientRect();
              menuReturnFocusRef.current = event.currentTarget;
              setContextMenu({
                threadId: thread.id,
                x: rect.left,
                y: rect.bottom + 4,
              });
            }}
          >
            <Ellipsis size={16} />
          </IconButton>
          {contextMenu?.threadId === thread.id ? (
            <div
              popover="manual"
              className={`agents-context-menu ui-menu ${ROW_MENU_BASE} fixed! right-auto! top-auto! min-h-0!`}
              role="menu"
              aria-label="Chat actions"
              tabIndex={-1}
              ref={menuRef}
              onKeyDown={onContextMenuKeyDown}
            >
              <Button
                variant="ghost"
                size="sm"
                role="menuitem"
                className={MENU_ITEM_BUTTON}
                onClick={() => startRename(thread)}
              >
                <Pencil size={15} /> Rename
              </Button>
              <Button
                variant="ghost"
                size="sm"
                role="menuitem"
                className={MENU_ITEM_BUTTON}
                onClick={() => {
                  closeContextMenu();
                  onArchiveThread(thread.id, !thread.archivedAt);
                }}
              >
                <Archive size={15} />
                {thread.archivedAt ? "Unarchive" : "Archive"}
              </Button>
              <Button
                variant="ghost"
                size="sm"
                role="menuitem"
                className={MENU_ITEM_BUTTON}
                onClick={() => {
                  closeContextMenu();
                  void onCloseThread?.(thread.id, !thread.closedAt);
                }}
              >
                <CircleCheck size={15} />
                {thread.closedAt ? "Reopen" : "Close"}
              </Button>
              {thread.worktreePath && allowWorktreeOpen ? (
                <Button
                  variant="ghost"
                  size="sm"
                  role="menuitem"
                  className={MENU_ITEM_BUTTON}
                  onClick={() => {
                    closeContextMenu();
                    if (!thread.worktreePath) return;
                    onOpenProjectInEditor(thread.worktreePath, openInEditor);
                  }}
                >
                  <FolderPlus size={15} /> Open worktree
                </Button>
              ) : null}
              <div className="menu-divider ui-menu-separator" role="separator" />
              <Button
                variant="ghost"
                size="sm"
                role="menuitem"
                className={`agents-danger is-danger ${MENU_ITEM_BUTTON}`}
                onClick={() => void confirmDeleteThread(thread)}
              >
                <Trash2 size={15} /> Delete
              </Button>
            </div>
          ) : null}
        </div>
        {promptOpen ? (
          <div
            id={`agents-inline-prompt-${thread.id}`}
            className="agents-inline-prompt flex flex-col gap-sm min-w-0 mx-0 mt-xs mb-sm"
            aria-label={`Pending prompts for ${thread.title}`}
          >
            {pendingPrompts.map((entry) =>
              entry.kind === "approval" ? (
                <AgentApprovalCard
                  key={`approval-${entry.approval.id}`}
                  approval={entry.approval}
                  compact
                  onRespond={(decision) =>
                    onRespondApproval(entry.approval.id, decision)
                  }
                />
              ) : (
                <AgentQuestionCard
                  key={`question-${entry.question.id}`}
                  question={entry.question}
                  compact
                  onRespond={(answers) =>
                    onRespondQuestion(entry.question.id, answers)
                  }
                  onReject={() => onRejectQuestion(entry.question.id)}
                />
              ),
            )}
          </div>
        ) : null}
        {expandedSubagentThreads.has(thread.id) ? (
          <ul
            id={`agents-subagents-${thread.id}`}
            className="agents-subagent-list relative list-none mt-0 mb-xs pl-0 flex flex-col gap-0.5 min-w-0"
          >
            <AgentSubagentList
              threadId={thread.id}
              subagents={subagents}
              activeSubagentId={activeSubagentId}
              onOpenSubagent={onOpenSubagent}
            />
          </ul>
        ) : null}
      </li>
    );
  };

  const renderFolder = (
    folder: AgentFolder,
    folderThreads: AgentThreadSummary[],
  ) => {
    const collapsed = collapsedFolders.has(folder.id);
    const draggingThis =
      dragging?.kind === "folder" && dragging.folderId === folder.id;
    const hint = dropHint?.key === `folder:${folder.id}` ? dropHint.position : null;
    return (
      <li
        key={folder.id}
        className={`agents-folder-item relative flex flex-col items-stretch gap-0 rounded-lg m-0${collapsed ? "" : " is-open"}${draggingThis ? " agents-drag-item-floating" : ""}`}
      >
        <div
          className={[
            "agents-folder-row group relative flex items-center gap-0.5 min-w-0 min-h-control-md pl-sm rounded-md bg-transparent transition-colors duration-fast ease-standard hover:bg-app-hover",
            folderDrop === folder.id
              ? "drop-into bg-app-selected"
              : "",
            hint ? `agents-drop-${hint}` : "",
          ]
            .filter(Boolean)
            .join(" ")}
          data-folder-id={folder.id}
          data-project-id={folder.projectId}
          draggable={!search}
          onDragStart={(event) => {
            event.dataTransfer.effectAllowed = "move";
            event.dataTransfer.setData(AGENT_FOLDER_DRAG_TYPE, folder.id);
            startDragSource(
              event,
              event.currentTarget.closest<HTMLElement>(".agents-folder-item"),
            );
            setDropHint(null);
            setFolderDrop(null);
            setProjectDrop(null);
            setArchivedDrop(false);
            setClosedDrop(false);
            setDragging({ kind: "folder", folderId: folder.id });
          }}
          onDragEnd={clearDrag}
          onDragOver={(event) => {
            if (!dragging) return;
            event.preventDefault();
            event.stopPropagation();
            if (dragging.kind === "thread") {
              setProjectDrop(null);
              setDropHint(null);
              if (folderDrop !== folder.id) setFolderDrop(folder.id);
              return;
            }
            if (dragging.folderId === folder.id) return;
            setProjectDrop(null);
            const rect = event.currentTarget.getBoundingClientRect();
            const position =
              event.clientY > rect.top + rect.height / 2 ? "after" : "before";
            if (
              dropHint?.key !== `folder:${folder.id}` ||
              dropHint.position !== position
            ) {
              setDropHint({ key: `folder:${folder.id}`, position });
            }
          }}
          onDragLeave={(event) => {
            const related = event.relatedTarget as Node | null;
            if (related && event.currentTarget.contains(related)) return;
            if (!related) {
              const rect = event.currentTarget.getBoundingClientRect();
              if (
                event.clientX >= rect.left &&
                event.clientX <= rect.right &&
                event.clientY >= rect.top &&
                event.clientY <= rect.bottom
              ) {
                return;
              }
            }
            setFolderDrop((current) => (current === folder.id ? null : current));
            if (dropHint?.key === `folder:${folder.id}`) setDropHint(null);
          }}
          onDrop={(event) => {
            if (!dragging) return;
            event.preventDefault();
            event.stopPropagation();
            if (dragging.kind === "thread") {
              setCollapsedFolders((current) => {
                const next = new Set(current);
                next.delete(folder.id);
                return next;
              });
              moveThreadFromDrop(folder.projectId, folder.id, {
                kind: "folder",
                folderId: folder.id,
              });
            } else {
              const position = hint ?? "before";
              reorderFolder(folder.projectId, dragging.folderId, {
                kind: "folder",
                folderId: folder.id,
                after: position === "after",
              });
            }
            if (dragging.kind === "folder") clearDrag();
          }}
        >
          <IconButton
            label={collapsed ? `Expand ${folder.name}` : `Collapse ${folder.name}`}
            className="agents-folder-chevron w-control-md! h-control-md! basis-control-md! shrink-0 grow-0 bg-transparent! enabled:hover:bg-transparent! enabled:active:bg-transparent!"
            aria-expanded={!collapsed}
            onClick={() => toggleFolder(folder)}
          >
            {collapsed ? <ChevronRight size={15} /> : <ChevronDown size={15} />}
          </IconButton>
          {collapsed ? (
            <Folder size={15} className="agents-folder-icon flex-none text-app-muted" />
          ) : (
            <FolderOpen size={15} className="agents-folder-icon flex-none text-app-muted" />
          )}
          {renamingFolderId === folder.id ? (
            <Input
              ref={focusOnMount}
              className="agents-thread-rename-input flex-1 min-w-0 [html_&]:h-control-md [html_&]:rounded-lg [html_&]:border-app-accent my-px px-sm py-xs border outline-hidden! bg-app-input text-app-text font-ui text-md focus-visible:outline-hidden! [html_&]:focus-visible:border-app-accent [html_&]:enabled:hover:border-app-accent"
              aria-label="Folder name"
              value={folderRenameValue}
              onChange={(event) => setFolderRenameValue(event.target.value)}
              onBlur={() => {
                setRenamingFolderId("");
                setFolderRenameValue("");
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  commitFolderRename(folder);
                } else if (event.key === "Escape") {
                  setRenamingFolderId("");
                  setFolderRenameValue("");
                }
              }}
            />
          ) : (
            <Button
              variant="ghost"
              className="agents-folder-button flex-1! min-w-0 min-h-control-md justify-start! px-0! py-xs! rounded-md! bg-transparent! text-app-secondary! text-left text-md! font-medium! enabled:hover:bg-transparent! enabled:hover:text-app-text! [&_.ui-button-content]:min-w-0 [&_.ui-button-content]:justify-start [&_.ui-button-content>span]:min-w-0 [&_.ui-button-content>span]:truncate"
              aria-expanded={!collapsed}
              onClick={() => toggleFolder(folder)}
            >
              <span title={folder.name}>{folder.name}</span>
            </Button>
          )}
          <FolderActions
            folder={folder}
            onRename={() => startRenameFolder(folder)}
            onDelete={() => void confirmDeleteFolder(folder)}
          />
        </div>
        {!collapsed && folderThreads.length ? (
            <ul className="agents-thread-list agents-thread-sublist agents-folder-children relative list-none mt-0 mb-0! pl-0! pb-0 flex flex-col gap-sm p-0">
              {folderThreads.map((thread) =>
                renderThread(thread, { inSublist: true, inFolder: true }),
              )}
            </ul>
        ) : null}
      </li>
    );
  };

  const visibleProjects = projects.filter((project) => {
    if (!search) return true;
    if (project.name.toLowerCase().includes(search)) return true;
    if (
      folders.some(
        (folder) =>
          folder.projectId === project.id &&
          folder.name.toLowerCase().includes(search),
      )
    ) {
      return true;
    }
    return (grouped.get(project.id) ?? []).some(
      (thread) =>
        !thread.archivedAt &&
        !thread.closedAt &&
        thread.hasMessages &&
        thread.title.toLowerCase().includes(search),
    );
  });

  const localComputerId = computers.find((computer) => computer.local)?.id;
  const computerForProject = (project: AgentProject) =>
    project.sourceId ?? sourceOfId(project.id) ?? localComputerId ?? "local";
  const toggleComputer = (computerId: string) => {
    setCollapsedComputers((current) => {
      const next = new Set(current);
      if (next.has(computerId)) next.delete(computerId);
      else next.add(computerId);
      try {
        localStorage.setItem("arc.agentComputerCollapsed", JSON.stringify([...next]));
      } catch {
        // Storage can be unavailable.
      }
      return next;
    });
  };
  const computerSections =
    computers.length > 0
      ? computers.map((computer) => ({
          id: computer.id,
          name: computer.name.trim() || "Arc computer",
          local: computer.local,
          direct: computer.direct,
          projects: visibleProjects.filter(
            (project) => computerForProject(project) === computer.id,
          ),
        }))
      : [
          {
            id: "local",
            name: "This computer",
            local: true,
            direct: false,
            projects: visibleProjects,
          },
        ];
  const shownSections = search
    ? computerSections.filter((section) => section.projects.length > 0)
    : computerSections;
  const soloLocalSection =
    shownSections.length === 1 && shownSections[0].local
      ? shownSections[0]
      : null;
  const renderProject = (project: AgentProject) => {
    const tree = filterProjectTree(projectTree(project.id), search);
    const isExpanded = search ? true : expanded.has(project.id);
    return (
      <li
        key={project.id}
        className={`agents-project-item relative flex flex-col items-stretch gap-0 rounded-lg${project.id === activeProjectId ? " active" : ""}`}
      >
        <div
          className={`agents-project-row group relative flex items-center gap-0.5 min-w-0 min-h-control-md mb-xs rounded-md transition-colors duration-fast ease-standard hover:bg-app-hover${projectDrop === project.id ? " drop-into bg-app-selected" : ""}`}
          data-project-id={project.id}
          onDragOver={(event) => {
            if (!dragging || dragging.kind !== "thread" || search) return;
            event.preventDefault();
            event.stopPropagation();
            setDropHint(null);
            setFolderDrop(null);
            if (projectDrop !== project.id) setProjectDrop(project.id);
          }}
          onDragLeave={(event) => {
            const related = event.relatedTarget as Node | null;
            if (related && event.currentTarget.contains(related)) return;
            if (!related) {
              const rect = event.currentTarget.getBoundingClientRect();
              if (
                event.clientX >= rect.left &&
                event.clientX <= rect.right &&
                event.clientY >= rect.top &&
                event.clientY <= rect.bottom
              ) {
                return;
              }
            }
            setProjectDrop((current) => (current === project.id ? null : current));
          }}
          onDrop={(event) => {
            if (!dragging || dragging.kind !== "thread") return;
            event.preventDefault();
            event.stopPropagation();
            moveThreadFromDrop(project.id, undefined, { kind: "root-end" });
          }}
        >
          <IconButton
            label={isExpanded ? "Collapse chats" : "Expand chats"}
            className={`agents-project-chevron w-control-md! h-control-md! basis-control-md! shrink-0 grow-0 bg-transparent! enabled:hover:bg-transparent! enabled:active:bg-transparent! ${project.id === activeProjectId ? "text-app-text" : ""}`}
            aria-expanded={isExpanded}
            onClick={() => toggleProject(project.id)}
          >
            {isExpanded ? (
              <ChevronDown size={15} />
            ) : (
              <ChevronRight size={15} />
            )}
          </IconButton>
          <button
            type="button"
            className={`agents-project-button flex-1 min-w-0 min-h-control-md flex items-center gap-sm pr-sm pl-0 py-xs rounded-md bg-transparent text-left text-md font-medium hover:bg-transparent hover:text-app-text ${project.id === activeProjectId ? "text-app-text" : "text-app-muted"}`}
            onClick={() => toggleProject(project.id)}
            aria-expanded={isExpanded}
            aria-current={
              project.id === activeProjectId ? "true" : undefined
            }
          >
            <span className="flex-1 min-w-0 truncate" title={project.name}>
              {project.name}
            </span>
            {!project.trusted ? (
              <span className="agents-untrusted-pill flex-none! px-xs py-px border border-app-border rounded-pill text-app-muted text-xs font-medium">Untrusted</span>
            ) : null}
          </button>
          <ProjectActions
            project={project}
            onNewThread={onNewThread}
            onNewFolder={() => void createFolder(project.id)}
            onRevealProject={
              onRevealProject
                ? () => onRevealProject(project.path)
                : undefined
            }
            onRemoveProject={() => void confirmRemoveProject(project)}
          />
        </div>
        {isExpanded ? (
          <>
            <ul className={`agents-thread-list agents-thread-sublist relative list-none mt-0 mb-sm! pl-0! flex flex-col gap-sm p-0${tree.length ? "" : " agents-sublist-empty"}`}>
              {tree.length ? (
                tree.map((entry) =>
                  entry.kind === "folder"
                    ? renderFolder(entry.folder, entry.threads)
                    : renderThread(entry.thread, { rootLevel: true, inSublist: true }),
                )
              ) : (
                <li className="agents-empty-hint p-sm text-app-muted text-md">
                  {search ? "No matches." : "No chats yet."}
                </li>
              )}
            </ul>
          </>
        ) : null}
        {dragging?.kind === "thread" && !search && isExpanded ? (
          <div
            className="agents-root-drop absolute left-0 right-0 bottom-0 h-xl rounded-sm border-t border-dashed border-app-border transition-colors duration-fast ease-standard hover:border-app-accent hover:bg-app-hover"
            data-root-project-id={project.id}
            aria-hidden="true"
            onDragOver={(event) => {
              event.preventDefault();
              event.stopPropagation();
              setProjectDrop(project.id);
            }}
            onDrop={(event) => {
              if (dragging?.kind !== "thread") return;
              event.preventDefault();
              event.stopPropagation();
              moveThreadFromDrop(project.id, undefined, {
                kind: "root-end",
              });
            }}
          />
        ) : null}
      </li>
    );
  };

  const sectionMatches = (thread: AgentThreadSummary) => {
    if (!search) return true;
    if (thread.title.toLowerCase().includes(search)) return true;
    return (
      projectForThread(thread)?.name.toLowerCase().includes(search) ?? false
    );
  };

  const renderWorkingSection = () => {
    const visible = activeWorking.filter(sectionMatches);
    if (!visible.length) return null;
    return (
      <section
        className="agents-active-section agents-active-working flex-none flex flex-col gap-xs min-h-0 pt-lg border-t border-app-border"
        aria-label="Working chats"
      >
        <Button
          variant="ghost"
          className="agents-active-header flex! items-center gap-xs min-h-control-md! px-sm! py-0 rounded-sm! bg-transparent! text-app-accent-strong! text-md! font-medium! text-left enabled:hover:bg-app-hover! enabled:hover:text-app-text! [&_.ui-button-content]:flex [&_.ui-button-content]:items-center [&_.ui-button-content]:gap-xs [&_.ui-button-content]:w-full"
          aria-expanded={workingOpen}
          onClick={() => setWorkingOpen((open) => !open)}
        >
          {workingOpen ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
          Working
          <span className="agents-active-count flex-none ml-auto px-xs rounded-pill bg-app-hover text-app-muted text-xs">{visible.length}</span>
        </Button>
        {workingOpen ? (
          <ul className="agents-thread-list agents-active-list list-none m-0 p-0 flex flex-col gap-sm pl-0! max-h-[calc(46vh_+_var(--space-xs)*0)] overflow-y-auto scrollbar-none pr-0.5">
            {visible.map((thread) => renderThread(thread, { inSection: true }))}
          </ul>
        ) : null}
      </section>
    );
  };

  return (
    <aside
      ref={sidebarRef}
      className={[
        "agents-sidebar flex-[0_0_var(--space-agents-sidebar-width,calc(var(--space-3xl)*8_+_var(--space-xs)*0.5))] min-w-0 flex flex-col gap-xl p-xl overflow-hidden bg-app-surface @container/agents-sidebar agents-max-760:absolute agents-max-760:inset-0 agents-max-760:z-message agents-max-760:w-full agents-max-760:basis-auto agents-max-760:border-r-0 agents-max-760:shadow-none",
        closing
          ? "is-closing pointer-events-none animate-none basis-0 pl-0 pr-0 opacity-0 overflow-hidden transition-all duration-instant ease-exit agents-max-760:basis-auto agents-max-760:pl-xl agents-max-760:pr-xl agents-max-760:-translate-x-full"
          : "animate-agents-sidebar agents-max-760:animate-agents-drawer",
      ]
        .filter(Boolean)
        .join(" ")}
      aria-label="Agent projects and chats"
      aria-hidden={closing || undefined}
    >
      <div className="agents-sidebar-top flex items-center gap-sm text-lg font-medium">
        {topAction}
        <span className="flex-1">Workspace</span>
        {onClose ? (
          <IconButton
            label="Close projects and chats"
            onClick={onClose}
          >
            <X size={16} />
          </IconButton>
        ) : showHide && onHide ? (
          <IconButton
            label="Hide projects and chats"
            onClick={onHide}
          >
            <PanelLeftClose size={16} />
          </IconButton>
        ) : null}
      </div>
      <div className="agents-sidebar-scroll flex-auto min-h-0 flex flex-col gap-xl overflow-y-auto scrollbar-none">
        <label className="agents-sidebar-search flex items-center gap-sm min-h-[calc(var(--space-xs)*11)] px-sm border border-app-border rounded-xl bg-app-input text-app-muted transition-colors duration-fast ease-standard focus-within:border-app-focus-ring focus-within:outline-1 focus-within:outline-app-focus-ring focus-within:outline-offset-0">
          <Search size={16} />
          <Input
            className="flex-1! min-w-0 h-full! p-0! border-0! rounded-none! bg-transparent! shadow-none! text-app-text! text-md! text-ellipsis outline-hidden! focus-visible:outline-hidden! focus-visible:border-0! enabled:hover:border-0! placeholder:text-app-muted"
            type="search"
            value={query}
            placeholder="Search projects and chats"
            aria-label="Search projects and chats"
            onChange={(event) => setQuery(event.target.value)}
          />
          <span className="flex-none inline-flex w-control-md h-control-md">
            {query ? (
              <IconButton
                label="Clear search"
                className="flex-none! w-control-md! h-control-md! rounded-lg! bg-transparent! text-app-muted! border-transparent!"
                onClick={() => setQuery("")}
              >
                <X size={15} />
              </IconButton>
            ) : null}
          </span>
        </label>
        <section className="agents-sidebar-section">
          <header className="flex items-center gap-sm mb-0">
            <h2 className="flex-1 m-0 text-lg font-medium text-app-muted">Projects</h2>
            <IconButton
              label="Add project"
              onClick={() => {
                setContextMenu(null);
                onAddProject();
              }}
            >
              <Plus size={16} />
            </IconButton>
          </header>
          <ul className="agents-project-list agents-computer-list list-none m-0 p-0 grid grid-cols-1 gap-sm">
            {soloLocalSection ? (
              soloLocalSection.projects.length ? (
                soloLocalSection.projects.map(renderProject)
              ) : (
                <li className="agents-empty-hint p-sm text-app-muted text-md">
                  {search ? "No matches." : "No projects shared."}
                </li>
              )
            ) : (
              shownSections.map((section) => {
                const collapsed = collapsedComputers.has(section.id);
                return (
                  <li className="agents-computer-section relative block min-w-0 w-full rounded-lg bg-transparent hover:bg-transparent" key={section.id}>
                    <div className="agents-computer-row flex items-center min-h-control-md text-app-muted text-sm font-semibold">
                      <Button
                        variant="ghost"
                        className="agents-computer-toggle flex-1! w-full! min-w-0 min-h-control-md! justify-start! px-xs! py-0 rounded-sm! bg-transparent! text-app-muted! text-sm! font-semibold! enabled:hover:bg-app-hover! enabled:hover:text-app-text! [&_.ui-button-content]:flex [&_.ui-button-content]:flex-1 [&_.ui-button-content]:items-center [&_.ui-button-content]:gap-xs [&_.ui-button-content]:min-w-0 [&_.ui-button-content]:w-full"
                        aria-expanded={!collapsed}
                        onClick={() => toggleComputer(section.id)}
                      >
                        {collapsed ? <ChevronRight size={15} /> : <ChevronDown size={15} />}
                        <span className="agents-computer-name flex-initial min-w-0 truncate">{section.name}</span>
                        {section.local ? (
                          <span className="agents-computer-tag flex-none text-app-muted text-sm font-medium">(This computer)</span>
                        ) : !section.direct ? (
                          <span className="agents-computer-tag flex-none text-app-muted text-sm font-medium">(Indirect)</span>
                        ) : null}
                      </Button>
                    </div>
                    {!collapsed ? (
                      <ul className="agents-project-list agents-project-sublist relative list-none mt-0 mb-xs pl-0 w-full min-w-0 flex flex-col gap-sm p-0">
                        {section.projects.length ? (
                          section.projects.map(renderProject)
                        ) : (
                          <li className="agents-empty-hint p-sm text-app-muted text-md">
                            {search ? "No matches." : "No projects shared."}
                          </li>
                        )}
                      </ul>
                    ) : null}
                  </li>
                );
              })
            )}
          {shownSections.length === 0 ? (
            <li className="agents-empty-hint p-sm text-app-muted text-md">
              {projects.length === 0 ? "Add a project to begin." : "No matches."}
            </li>
          ) : null}
          </ul>
        </section>
        {[
          {
            kind: "closed" as const,
            label: "Closed",
            list: closedChats,
            open: closedOpen,
            setOpen: setClosedOpen,
            drop: closedDrop,
            setDrop: setClosedDrop,
          },
          {
            kind: "archived" as const,
            label: "Archived",
            list: archivedChats,
            open: archivedOpen,
            setOpen: setArchivedOpen,
            drop: archivedDrop,
            setDrop: setArchivedDrop,
          },
        ].map((section) =>
          section.list.length > 0 || (!search && projects.length > 0) ? (
            <div
              key={section.kind}
              data-section-kind={section.kind}
              className={[
                "agents-sidebar-section",
                section.kind === "closed" ? "agents-closed-section" : "agents-archived-section",
                "relative flex flex-col gap-xs rounded-md",
                section.drop
                  ? "drop-into bg-app-selected"
                  : "",
              ]
                .filter(Boolean)
                .join(" ")}
              onDragOver={(event) => {
                if (!dragging || dragging.kind !== "thread") return;
                event.preventDefault();
                event.stopPropagation();
                setDropHint(null);
                setFolderDrop(null);
                setProjectDrop(null);
                section.setDrop(true);
              }}
              onDragLeave={(event) => {
                if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
                section.setDrop(false);
              }}
              onDrop={(event) => {
                if (!dragging || dragging.kind !== "thread") return;
                event.preventDefault();
                event.stopPropagation();
                const thread = threads.find((entry) => entry.id === dragging.threadId);
                if (section.kind === "closed" && !thread?.closedAt) {
                  void onCloseThread?.(dragging.threadId, true);
                } else if (section.kind === "archived" && !thread?.archivedAt) {
                  onArchiveThread(dragging.threadId, true);
                }
                clearDrag();
              }}
            >
              <section aria-label={`${section.label} chats`} className="flex flex-col gap-xs">
              <div className="flex items-center gap-xs">
                <button
                  type="button"
                  className="agents-archived-toggle flex flex-1 items-center gap-xs min-w-0 min-h-control-md px-sm py-0 rounded-sm bg-transparent text-app-muted text-md font-medium transition-colors duration-fast ease-standard hover:bg-app-hover hover:text-app-text"
                  onClick={() => section.setOpen((open) => !open)}
                  aria-expanded={
                    section.open || Boolean(search && section.list.length)
                  }
                >
                  {section.open || (search && section.list.length) ? (
                    <ChevronDown size={15} />
                  ) : (
                    <ChevronRight size={15} />
                  )}
                  {section.label} ({section.list.length})
                </button>
                <IconButton
                  label={`Clear ${section.kind} chats`}
                  className="agents-section-clear flex-none text-app-muted enabled:hover:text-app-error"
                  disabled={!section.list.length}
                  onClick={() => void confirmClearSection(section.kind, section.list)}
                >
                  <Trash2 size={15} />
                </IconButton>
              </div>
              {section.open || (search && section.list.length) ? (
                <ul className="agents-thread-list agents-thread-sublist relative list-none mt-0 mb-sm! pl-0! flex flex-col gap-sm p-0">
                  {section.list.length ? (
                    section.list.map((thread) =>
                      renderThread(thread, { inSection: true, inSublist: true }),
                    )
                  ) : (
                    <li className="agents-empty-hint p-sm text-app-muted text-md">
                      No {section.kind} chats.
                    </li>
                  )}
                </ul>
              ) : null}
              </section>
            </div>
          ) : null,
        )}
      </div>
      {renderWorkingSection()}
      {footer ? <div className="agents-sidebar-footer min-w-0 h-control-sm basis-control-sm shrink-0 grow-0 flex items-center -mx-xl mt-0 -mb-xl px-sm py-0 border-t border-app-border bg-app-surface">{footer}</div> : null}
      <div ref={nativeDragImageRef} className="agents-drag-image" aria-hidden="true" />
    </aside>
  );
}
