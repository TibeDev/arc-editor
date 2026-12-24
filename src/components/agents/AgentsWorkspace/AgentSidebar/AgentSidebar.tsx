import { useEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent } from "react";
import { useSidebarThreadMotion } from "./useSidebarThreadMotion";
import {
  Archive,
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

type Dragging =
  | { kind: "thread"; threadId: string }
  | { kind: "folder"; folderId: string };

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
      className={`agents-thread-branch${branch.worktree ? " is-worktree" : ""}`}
      title={branch.title}
    >
      {branch.worktree ? <GitFork size={14} /> : <GitBranch size={14} />}
      <span className="agents-thread-branch-name">{branch.label}</span>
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
    <span className="agents-project-actions" ref={rootRef}>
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
        className="agents-project-menu-button"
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
          className="agents-row-menu agents-project-menu ui-menu"
          role="menu"
          aria-label="Project actions"
          tabIndex={-1}
          onKeyDown={menu.onMenuKeyDown}
        >
          <Button
            variant="ghost"
            size="sm"
            role="menuitem"
            className="ui-menu-item agents-project-menu-item"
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
              className="ui-menu-item agents-project-menu-item"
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
            className="ui-menu-item agents-project-menu-item is-danger"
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
    <span className="agents-folder-actions" ref={rootRef}>
      <IconButton
        ref={triggerRef}
        label={`${folder.name} actions`}
        className="agents-folder-menu-button"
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
          className="agents-row-menu agents-folder-menu ui-menu"
          role="menu"
          aria-label="Folder actions"
          tabIndex={-1}
          onKeyDown={menu.onMenuKeyDown}
        >
          <Button
            variant="ghost"
            size="sm"
            role="menuitem"
            className="ui-menu-item"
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
            className="ui-menu-item agents-danger is-danger"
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
  const [archivedOpen, setArchivedOpen] = useState<Set<string>>(new Set());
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
  useSidebarThreadMotion(sidebarRef);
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

  const clearDrag = () => {
    setDragging(null);
    setDropHint(null);
    setFolderDrop(null);
    setProjectDrop(null);
  };

  const projectTree = (projectId: string) =>
    buildProjectTree(projectId, grouped.get(projectId) ?? [], folders);

  const reorderThread = (
    projectId: string,
    threadId: string,
    target: ThreadDropTarget,
  ) => {
    const next = moveThread(projectTree(projectId), threadId, target);
    onApplyOrder(projectId, flattenOrder(next));
  };

  const reorderFolder = (
    projectId: string,
    folderId: string,
    target:
      | { kind: "folder"; folderId: string; after: boolean }
      | { kind: "thread"; threadId: string; after: boolean },
  ) => {
    const next = moveFolder(projectTree(projectId), folderId, target);
    onApplyOrder(projectId, flattenOrder(next));
  };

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
    options: { inSection?: boolean; rootLevel?: boolean } = {},
  ) => {
    if (renamingId === thread.id) {
      return (
        <li key={thread.id} className="agents-thread-item active">
          <input
            ref={focusOnMount}
            className="agents-thread-rename-input"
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
    const inSection = options.inSection ?? false;
    const rootLevel = options.rootLevel ?? false;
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
        className={`agents-thread-item${thread.id === activeThreadId ? " active" : ""}${subagents.length ? " agents-thread-item-has-subagents" : ""}${promptCount ? " agents-thread-item-has-prompt" : ""}`}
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
          className={`agents-thread-row${contextMenu?.threadId === thread.id ? " menu-open" : ""}${hint ? ` agents-drop-${hint}` : ""}`}
          onDragOver={
            inSection
              ? undefined
              : (event) => {
                  if (!dragging) return;
                  if (dragging.kind === "thread" && dragging.threadId === thread.id) return;
                  if (dragging.kind === "folder" && !rootLevel) return;
                  event.preventDefault();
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
          onDrop={
            inSection
              ? undefined
              : (event) => {
                  if (!dragging) return;
                  if (dragging.kind === "folder" && !rootLevel) return;
                  event.preventDefault();
                  const position = hint ?? "before";
                  if (dragging.kind === "thread") {
                    reorderThread(thread.projectId, dragging.threadId, {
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
                  clearDrag();
                }
          }
        >
          {subagents.length ? (
            <IconButton
              label={`${expandedSubagentThreads.has(thread.id) ? "Hide" : "Show"} subagents for ${thread.title}`}
              className="agents-thread-chevron"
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
            <span className="agents-thread-chevron-spacer" aria-hidden="true" />
          )}
          <button
            type="button"
            className={`agents-thread-button${statusText ? " has-status" : ""}${rootLevel ? " agents-thread-button-root" : ""}`}
            draggable={!inSection && !search && !thread.archivedAt}
            onDragStart={(event) => {
              startThreadDrag(event, thread.id, thread.projectId);
              setDragging({ kind: "thread", threadId: thread.id });
            }}
            onDragEnd={clearDrag}
            onClick={() => openThread(thread)}
            aria-current={thread.id === activeThreadId ? "true" : undefined}
          >
            <AgentStatusDot status={thread.uiStatus} />
            <span className="agents-thread-content">
              <span className="agents-thread-title">{thread.title}</span>
              {statusText ? (
                <span className={`agents-thread-status agents-thread-status-${thread.uiStatus}`}>
                  {statusText}
                </span>
              ) : null}
            </span>
            <span className="agents-thread-provider-stack">
              <span className="agents-thread-provider">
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
              className="agents-inline-prompt-toggle"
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
            className="agents-thread-menu-button"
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
              className="agents-row-menu agents-context-menu ui-menu"
              role="menu"
              aria-label="Chat actions"
              tabIndex={-1}
              ref={menuRef}
              onKeyDown={onContextMenuKeyDown}
            >
              <button
                type="button"
                role="menuitem"
                className="ui-menu-item"
                onClick={() => startRename(thread)}
              >
                <Pencil size={15} /> Rename
              </button>
              <button
                type="button"
                role="menuitem"
                className="ui-menu-item"
                onClick={() => {
                  closeContextMenu();
                  onArchiveThread(thread.id, !thread.archivedAt);
                }}
              >
                <Archive size={15} />
                {thread.archivedAt ? "Unarchive" : "Archive"}
              </button>
              {thread.worktreePath && allowWorktreeOpen ? (
                <button
                  type="button"
                  role="menuitem"
                  className="ui-menu-item"
                  onClick={() => {
                    closeContextMenu();
                    if (!thread.worktreePath) return;
                    onOpenProjectInEditor(thread.worktreePath, openInEditor);
                  }}
                >
                  <FolderPlus size={15} /> Open worktree
                </button>
              ) : null}
              <div className="menu-divider ui-menu-separator" role="separator" />
              <button
                type="button"
                role="menuitem"
                className="ui-menu-item agents-danger is-danger"
                onClick={() => void confirmDeleteThread(thread)}
              >
                <Trash2 size={15} /> Delete
              </button>
            </div>
          ) : null}
        </div>
        {promptOpen ? (
          <div
            id={`agents-inline-prompt-${thread.id}`}
            className="agents-inline-prompt"
            aria-label={`Pending prompts for ${thread.title}`}
          >
            {pendingPrompts.map((entry) =>
              entry.kind === "approval" ? (
                <AgentApprovalCard
                  key={`approval-${entry.approval.id}`}
                  approval={entry.approval}
                  onRespond={(decision) =>
                    onRespondApproval(entry.approval.id, decision)
                  }
                />
              ) : (
                <AgentQuestionCard
                  key={`question-${entry.question.id}`}
                  question={entry.question}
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
            className="agents-subagent-list"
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
    const hint = dropHint?.key === `folder:${folder.id}` ? dropHint.position : null;
    return (
      <li key={folder.id} className={`agents-folder-item${collapsed ? "" : " is-open"}`}>
        <div
          className={`agents-folder-row${folderDrop === folder.id ? " drop-into" : ""}${hint ? ` agents-drop-${hint}` : ""}`}
          draggable={!search}
          onDragStart={(event) => {
            event.dataTransfer.effectAllowed = "move";
            event.dataTransfer.setData(AGENT_FOLDER_DRAG_TYPE, folder.id);
            setDragging({ kind: "folder", folderId: folder.id });
          }}
          onDragEnd={clearDrag}
          onDragOver={(event) => {
            if (!dragging) return;
            event.preventDefault();
            event.stopPropagation();
            if (dragging.kind === "thread") {
              if (folderDrop !== folder.id) setFolderDrop(folder.id);
              return;
            }
            if (dragging.folderId === folder.id) return;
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
            if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
            setFolderDrop((current) => (current === folder.id ? null : current));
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
              reorderThread(folder.projectId, dragging.threadId, {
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
            clearDrag();
          }}
        >
          <IconButton
            label={collapsed ? `Expand ${folder.name}` : `Collapse ${folder.name}`}
            className="agents-folder-chevron"
            aria-expanded={!collapsed}
            onClick={() => toggleFolder(folder)}
          >
            {collapsed ? <ChevronRight size={15} /> : <ChevronDown size={15} />}
          </IconButton>
          {collapsed ? (
            <Folder size={15} className="agents-folder-icon" />
          ) : (
            <FolderOpen size={15} className="agents-folder-icon" />
          )}
          {renamingFolderId === folder.id ? (
            <Input
              ref={focusOnMount}
              className="agents-thread-rename-input"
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
              className="agents-folder-button"
              aria-expanded={!collapsed}
              onClick={() => toggleFolder(folder)}
            >
              <span>{folder.name}</span>
            </Button>
          )}
          <FolderActions
            folder={folder}
            onRename={() => startRenameFolder(folder)}
            onDelete={() => void confirmDeleteFolder(folder)}
          />
        </div>
        {!collapsed && folderThreads.length ? (
            <ul className="agents-thread-list agents-thread-sublist agents-folder-children">
              {folderThreads.map((thread) => renderThread(thread))}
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
        thread.hasMessages && thread.title.toLowerCase().includes(search),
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
    const projectThreads = grouped.get(project.id) ?? [];
    const tree = filterProjectTree(projectTree(project.id), search);
    const archivedChats = projectThreads.filter(
      (thread) =>
        thread.archivedAt &&
        (!search || thread.title.toLowerCase().includes(search)),
    );
    const isExpanded = search ? true : expanded.has(project.id);
    const showArchived = !search && archivedOpen.has(project.id);
    return (
      <li
        key={project.id}
        className={`agents-project-item${project.id === activeProjectId ? " active" : ""}`}
      >
        <div
          className={`agents-project-row${projectDrop === project.id ? " drop-into" : ""}`}
          onDragOver={(event) => {
            if (!dragging || dragging.kind !== "thread" || search) return;
            event.preventDefault();
            event.stopPropagation();
            if (projectDrop !== project.id) setProjectDrop(project.id);
          }}
          onDragLeave={(event) => {
            if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
            setProjectDrop((current) => (current === project.id ? null : current));
          }}
          onDrop={(event) => {
            if (!dragging || dragging.kind !== "thread") return;
            event.preventDefault();
            event.stopPropagation();
            reorderThread(project.id, dragging.threadId, { kind: "root-end" });
            clearDrag();
          }}
        >
          <IconButton
            label={isExpanded ? "Collapse chats" : "Expand chats"}
            className="agents-project-chevron"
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
            className="agents-project-button"
            onClick={() => toggleProject(project.id)}
            aria-expanded={isExpanded}
            aria-current={
              project.id === activeProjectId ? "true" : undefined
            }
          >
            <span>{project.name}</span>
            {!project.trusted ? (
              <span className="agents-untrusted-pill">Untrusted</span>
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
            <ul className={`agents-thread-list agents-thread-sublist${tree.length || (search && archivedChats.length) ? "" : " agents-sublist-empty"}`}>
              {tree.length ? (
                tree.map((entry) =>
                  entry.kind === "folder"
                    ? renderFolder(entry.folder, entry.threads)
                    : renderThread(entry.thread, { rootLevel: true }),
                )
              ) : search && archivedChats.length ? null : (
                <li className="agents-empty-hint">
                  {search ? "No matches." : "No chats yet."}
                </li>
              )}
              {search ? archivedChats.map((thread) => renderThread(thread)) : null}
              {dragging?.kind === "thread" && !search ? (
                <li
                  className="agents-root-drop"
                  aria-hidden="true"
                  onDragOver={(event) => event.preventDefault()}
                  onDrop={(event) => {
                    if (dragging?.kind !== "thread") return;
                    event.preventDefault();
                    reorderThread(project.id, dragging.threadId, {
                      kind: "root-end",
                    });
                    clearDrag();
                  }}
                />
              ) : null}
            </ul>
            {!search ? (
              <>
                <button
                  type="button"
                  className="agents-archived-toggle"
                  onClick={() =>
                    setArchivedOpen((current) => {
                      const next = new Set(current);
                      if (next.has(project.id)) next.delete(project.id);
                      else next.add(project.id);
                      return next;
                    })
                  }
                  aria-expanded={showArchived}
                >
                  {showArchived ? (
                    <ChevronDown size={15} />
                  ) : (
                    <ChevronRight size={15} />
                  )}
                  Archived ({archivedChats.length})
                </button>
                {showArchived ? (
                  <ul className={`agents-thread-list agents-thread-sublist${archivedChats.length ? "" : " agents-sublist-empty"}`}>
                    {archivedChats.length ? (
                      archivedChats.map((thread) => renderThread(thread))
                    ) : (
                      <li className="agents-empty-hint">
                        No archived chats.
                      </li>
                    )}
                  </ul>
                ) : null}
              </>
            ) : null}
          </>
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
        className="agents-active-section agents-active-working"
        aria-label="Working chats"
      >
        <Button
          variant="ghost"
          className="agents-active-header"
          aria-expanded={workingOpen}
          onClick={() => setWorkingOpen((open) => !open)}
        >
          {workingOpen ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
          Working
          <span className="agents-active-count">{visible.length}</span>
        </Button>
        {workingOpen ? (
          <ul className="agents-thread-list agents-active-list">
            {visible.map((thread) => renderThread(thread, { inSection: true }))}
          </ul>
        ) : null}
      </section>
    );
  };

  return (
    <aside
      ref={sidebarRef}
      className={`agents-sidebar${closing ? " is-closing" : ""}`}
      aria-label="Agent projects and chats"
      aria-hidden={closing || undefined}
    >
      <div className="agents-sidebar-top">
        <span>Workspace</span>
        {onClose ? (
          <IconButton
            label="Close projects and chats"
            onClick={onClose}
          >
            <X size={18} />
          </IconButton>
        ) : showHide && onHide ? (
          <IconButton
            label="Hide projects and chats"
            onClick={onHide}
          >
            <PanelLeftClose size={18} />
          </IconButton>
        ) : null}
      </div>
      <div className="agents-sidebar-scroll">
        <label className="agents-sidebar-search">
          <Search size={16} />
          <Input
            type="search"
            value={query}
            placeholder="Search projects and chats"
            aria-label="Search projects and chats"
            onChange={(event) => setQuery(event.target.value)}
          />
          {query ? (
            <IconButton
              label="Clear search"
              onClick={() => setQuery("")}
            >
              <X size={15} />
            </IconButton>
          ) : null}
        </label>
        <section className="agents-sidebar-section">
          <header>
            <h2>Projects</h2>
            <IconButton
              label="Add project"
              onClick={() => {
                setContextMenu(null);
                onAddProject();
              }}
            >
              <Plus size={17} />
            </IconButton>
          </header>
          <ul className="agents-project-list agents-computer-list">
            {soloLocalSection ? (
              soloLocalSection.projects.length ? (
                soloLocalSection.projects.map(renderProject)
              ) : (
                <li className="agents-empty-hint">
                  {search ? "No matches." : "No projects shared."}
                </li>
              )
            ) : (
              shownSections.map((section) => {
                const collapsed = collapsedComputers.has(section.id);
                return (
                  <li className="agents-computer-section" key={section.id}>
                    <div className="agents-computer-row">
                      <Button
                        variant="ghost"
                        className="agents-computer-toggle"
                        aria-expanded={!collapsed}
                        onClick={() => toggleComputer(section.id)}
                      >
                        {collapsed ? <ChevronRight size={15} /> : <ChevronDown size={15} />}
                        <span className="agents-computer-name">{section.name}</span>
                        {section.local ? (
                          <span className="agents-computer-tag">(This computer)</span>
                        ) : !section.direct ? (
                          <span className="agents-computer-tag">(Indirect)</span>
                        ) : null}
                      </Button>
                    </div>
                    {!collapsed ? (
                      <ul className="agents-project-list agents-project-sublist">
                        {section.projects.length ? (
                          section.projects.map(renderProject)
                        ) : (
                          <li className="agents-empty-hint">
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
            <li className="agents-empty-hint">
              {projects.length === 0 ? "Add a project to begin." : "No matches."}
            </li>
          ) : null}
          </ul>
        </section>
      </div>
      {renderWorkingSection()}
    </aside>
  );
}
