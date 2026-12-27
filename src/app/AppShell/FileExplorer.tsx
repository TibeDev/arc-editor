import { memo, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type {
  MouseEvent as ReactMouseEvent,
  PointerEvent as ReactPointerEvent,
  ReactNode,
  RefObject,
} from "react";
import {
  ChevronDown,
  ChevronRight,
  Ellipsis,
  FilePlus2,
  Folder,
  FolderOpen,
  FolderPlus,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Settings as SettingsIcon,
  X,
} from "lucide-react";
import { Button, IconButton, Input, useAnchoredPopover, usePresence } from "../../ui";
import type { DiskFile, TreeNode } from "../../lib/files";
import { FileIcon } from "../FileIcon";
import { focusOnMount, parentDirectory } from "../helpers";
import { MIN_VIEWER_WIDTH } from "../constants";
import type { NewItemKind } from "../types";
import { makeTree } from "../../lib/files";
import { useAppStores, useFileTree, usePreferences, useWorkspace } from "../state/AppProviders";
import { useStoreSelector } from "../state/store";

export const FileExplorer = memo(function FileExplorer({
  fileExplorerRef,
  beginViewerResize,
  sidebarFooter,
}: {
  fileExplorerRef: RefObject<HTMLElement | null>;
  beginViewerResize: (event: ReactPointerEvent<HTMLDivElement>) => void;
  sidebarFooter?: ReactNode;
}) {
  const stores = useAppStores();
  const { workspace: workspaceStore, editor, fileTree, preferences, shell, orchestrator } = stores;
  const workspace = useWorkspace((state) => state.workspace);
  const files = useWorkspace((state) => state.files);
  const settings = usePreferences((state) => state.settings);
  const tree = useMemo(() => makeTree(files), [files]);
  const viewerOpen = useFileTree((state) => state.viewerOpen);
  const viewerPreviewWidth = useFileTree((state) => state.viewerPreviewWidth);
  const viewerWidth = viewerPreviewWidth ?? settings.sidebarWidth;
  const dragPreview = viewerPreviewWidth !== null;
  const expanded = useStoreSelector(fileTree.expanded, (state) => state.expanded);
  const selectedPaths = useFileTree((state) => state.selectedPaths);
  const selectedPath = useFileTree((state) => state.selectedPath);
  const selectedDirectory = useFileTree((state) => state.selectedDirectory);
  const dropTargetPath = useFileTree((state) => state.dropTargetPath);
  const newItemKind = useFileTree((state) => state.newItemKind);
  const newItemName = useFileTree((state) => state.newItemName);
  const renamingPath = useFileTree((state) => state.renamingPath);
  const renameName = useFileTree((state) => state.renameName);
  const filter = useFileTree((state) => state.filter);
  const searchOpen = useFileTree((state) => state.searchOpen);
  const deferredFilter = useDeferredValue(filter);
  const normalizedFilter = deferredFilter.trim().toLowerCase();
  const searchableFiles = useMemo(
    () =>
      files.map((file) => ({
        file,
        searchPath: file.path.toLowerCase(),
      })),
    [files],
  );
  const filteredFiles = useMemo(
    () =>
      normalizedFilter
        ? searchableFiles
            .filter(
              ({ file, searchPath }) =>
                file.kind === "file" && searchPath.includes(normalizedFilter),
            )
            .map(({ file }) => file)
        : [],
    [normalizedFilter, searchableFiles],
  );
  const visibleTreeNodes = useMemo(() => {
    const visible: { node: TreeNode; depth: number }[] = [];
    const visit = (nodes: TreeNode[], depth: number) =>
      nodes.forEach((node) => {
        visible.push({ node, depth });
        if (node.kind === "directory" && expanded.has(node.path))
          visit(node.children ?? [], depth + 1);
      });
    visit(tree, 0);
    return visible;
  }, [expanded, tree]);
  const visibleTreeEntries = useMemo(
    () => visibleTreeNodes.map(({ node }) => node),
    [visibleTreeNodes],
  );
  const createAnchorVisible = useMemo(
    () =>
      Boolean(selectedDirectory) &&
      visibleTreeNodes.some(
        ({ node }) =>
          node.kind === "directory" && node.path === selectedDirectory,
      ),
    [selectedDirectory, visibleTreeNodes],
  );
  const [treeScrollTop, setTreeScrollTopState] = useState(0);
  const [treeViewportHeight, setTreeViewportHeightState] = useState(480);
  const treeScrollRef = useRef<HTMLDivElement>(null);
  const treeScrollFrameRef = useRef<number | null>(null);
  const pendingTreeScrollTopRef = useRef(0);
  const treeWindowStart = Math.max(0, Math.floor(treeScrollTop / 24) - 8);
  const treeWindowEnd = Math.min(
    visibleTreeNodes.length,
    treeWindowStart + Math.ceil(treeViewportHeight / 24) + 16,
  );
  void workspaceStore;
  void editor;
  void fileTree;
  void preferences;
  void shell;
  void orchestrator;
  const openWorkspace = orchestrator.openWorkspace;
  const updateSettings = preferences.updateSettings;
  const setSettingsOpen = (open: boolean) => shell.setSettingsOpen(open);
  const setSearchOpen = (update: boolean | ((current: boolean) => boolean)) =>
    fileTree.setState({
      searchOpen:
        typeof update === "function"
          ? update(fileTree.getState().searchOpen)
          : update,
    });
  const setFilter = (value: string) => fileTree.setState({ filter: value });
  const startCreating = fileTree.startCreating;
  const setViewerOpen = (open: boolean) => fileTree.setViewerOpen(open);
  const handleTreeDragOver = fileTree.handleTreeDragOver;
  const handleTreeDrop = fileTree.handleTreeDrop;
  const startTreeDrag = fileTree.startTreeDrag;
  const setDropTargetPath = fileTree.setDropTargetPath;
  const selectContextEntry = fileTree.selectContextEntry;
  const setContextMenu = fileTree.setContextMenu;
  const selectTreeEntry = (event: ReactMouseEvent, entry: DiskFile) =>
    fileTree.selectTreeEntry(
      event,
      entry,
      normalizedFilter ? filteredFiles : visibleTreeEntries,
    );
  const openFile = (entry: DiskFile) => editor.openFile(entry);
  const setSelectedDirectory = (path: string) =>
    fileTree.setSelectedDirectory(path);
  const setSelectedPaths = (paths: Set<string>) =>
    fileTree.setSelectedPaths(paths);
  const setSelectedPath = (path: string) => fileTree.setSelectedPath(path);
  const setExpanded = (update: (current: Set<string>) => Set<string>) =>
    fileTree.setExpanded(update);
  const renameEntry = fileTree.renameEntry;
  const setRenamingPath = (
    update: string | ((current: string) => string),
  ) =>
    fileTree.setState({
      renamingPath:
        typeof update === "function"
          ? update(fileTree.getState().renamingPath)
          : update,
    });
  const setRenameName = (name: string) =>
    fileTree.setState({ renameName: name });
  const setNewItemKind = (kind: NewItemKind | null) =>
    fileTree.setState({ newItemKind: kind });
  const setNewItemName = (name: string) =>
    fileTree.setState({ newItemName: name });
  const createFile = fileTree.createFile;
  const createFolder = fileTree.createFolder;
  const setTreeScrollTop = (top: number) => setTreeScrollTopState(top);
  const selectionAnchorRef = fileTree.selectionAnchor;

  useEffect(() => {
    const element = treeScrollRef.current;
    if (!element) return;
    const updateHeight = () => setTreeViewportHeightState(element.clientHeight);
    element.scrollTop = 0;
    setTreeScrollTopState(0);
    updateHeight();
    const observer = new ResizeObserver(updateHeight);
    observer.observe(element);
    return () => observer.disconnect();
  }, [viewerOpen, workspace]);

  useEffect(() => {
    if (!newItemKind) return;
    const container = treeScrollRef.current;
    if (!container) return;
    const index = selectedDirectory
      ? visibleTreeNodes.findIndex(
          ({ node }) => node.path === selectedDirectory,
        )
      : -1;
    const top = Math.max(0, index) * 24;
    if (
      top < container.scrollTop ||
      top + 48 > container.scrollTop + container.clientHeight
    ) {
      container.scrollTop = Math.max(0, top - 24);
    }
  }, [newItemKind, selectedDirectory, visibleTreeNodes]);

  const [actionsOpen, setActionsOpen] = useState(false);
  const actionsRef = useRef<HTMLDivElement>(null);
  const headingRef = useRef<HTMLDivElement>(null);
  const actionsMenuRef = useRef<HTMLDivElement>(null);
  const [compactActions, setCompactActions] = useState(viewerWidth < 230);
  const { mounted, closing } = usePresence(viewerOpen, 80);
  const wasOpenRef = useRef(viewerOpen);
  useLayoutEffect(() => {
    const wasOpen = wasOpenRef.current;
    wasOpenRef.current = viewerOpen;
    if (!viewerOpen || wasOpen || dragPreview) return;
    const element = fileExplorerRef.current;
    if (!element) return;
    element.classList.add("is-opening");
    const finish = () => element.classList.remove("is-opening");
    element.addEventListener("animationend", finish);
    const timer = window.setTimeout(finish, 200);
    return () => {
      window.clearTimeout(timer);
      element.removeEventListener("animationend", finish);
      element.classList.remove("is-opening");
    };
  }, [dragPreview, fileExplorerRef, viewerOpen]);
  const showActionsMenu = actionsOpen && compactActions;
  useAnchoredPopover({
    active: showActionsMenu,
    popoverRef: actionsMenuRef,
    anchorRef: headingRef,
    getAnchorRect: () => {
      const rect = headingRef.current?.getBoundingClientRect();
      if (!rect) return null;
      return {
        left: rect.left + 4,
        top: rect.top,
        right: rect.right - 4,
        bottom: rect.bottom,
        width: Math.max(0, rect.width - 8),
        height: rect.height,
      };
    },
    matchWidth: true,
  });
  useEffect(() => {
    const element = fileExplorerRef.current;
    if (!element) return;
    const update = () => setCompactActions(element.getBoundingClientRect().width < 230);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, [fileExplorerRef, viewerOpen, workspace]);
  useEffect(() => {
    if (!showActionsMenu) return;
    const onPointerDown = (event: MouseEvent) => {
      if (actionsRef.current?.contains(event.target as Node)) return;
      setActionsOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setActionsOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [showActionsMenu]);

  const fileActions = [
    {
      id: "search",
      label: "Search files",
      menuLabel: "Search files",
      icon: <Search size={14} />,
      run: () => {
        setSearchOpen((value) => !value);
        setFilter("");
      },
    },
    {
      id: "open-folder",
      label: "Open another folder",
      menuLabel: "Open folder",
      icon: <FolderOpen size={14} />,
      run: () => void openWorkspace(),
    },
    {
      id: "new-file",
      label: "New file (Ctrl+N)",
      menuLabel: "New file",
      icon: <FilePlus2 size={14} />,
      run: () => startCreating("file"),
    },
    {
      id: "new-folder",
      label: "New folder (Ctrl+Shift+N)",
      menuLabel: "New folder",
      icon: <FolderPlus size={14} />,
      run: () => startCreating("folder"),
    },
  ];

  const renderSearchResults = () => {
    const start = Math.max(0, Math.floor(treeScrollTop / 24) - 8);
    const end = Math.min(
      filteredFiles.length,
      start + Math.ceil(treeViewportHeight / 24) + 16,
    );
    return (
      <>
        <div aria-hidden="true" style={{ height: start * 24 }} />
        {filteredFiles.slice(start, end).map((file) =>
          renamingPath === file.path ? (
            <div key={file.path}>
              {renderRenameInput(file, 0, false)}
            </div>
          ) : (
            <button
              type="button"
              key={file.path}
              className={`tree-row h-[26px] w-full flex items-center gap-sm px-sm text-left text-app-secondary bg-transparent whitespace-nowrap hover:bg-app-hover hover:text-app-text ${selectedPaths.has(file.path) || selectedPath === file.path ? "selected bg-app-selected text-app-text" : ""} search-result`}
              data-tree-path={file.path}
              data-tree-kind={file.kind}
              draggable
              onContextMenu={(event) => {
                event.preventDefault();
                event.stopPropagation();
                selectContextEntry(file);
                setContextMenu({
                  x: Math.min(event.clientX, window.innerWidth - 205),
                  y: Math.min(event.clientY, window.innerHeight - 305),
                  target: file,
                });
              }}
              onDragStart={(event) => startTreeDrag(event, file)}
              onDragEnd={() => setDropTargetPath(null)}
              onDragOver={(event) =>
                handleTreeDragOver(event, parentDirectory(file.path))
              }
              onDrop={(event) =>
                handleTreeDrop(event, parentDirectory(file.path))
              }
              onClick={(event) => {
                if (selectTreeEntry(event, file)) void openFile(file);
              }}
            >
              <FileIcon name={file.name} />
              <span className="tree-label overflow-hidden text-ellipsis">{file.name}</span>
              <span className="search-path ml-auto overflow-hidden text-ellipsis text-app-muted text-xs">{file.path}</span>
            </button>
          ),
        )}
        <div
          aria-hidden="true"
          style={{ height: Math.max(0, filteredFiles.length - end) * 24 }}
        />
      </>
    );
  };

  const renderRenameInput = (
    entry: DiskFile,
    depth = 0,
    withSpacer = true,
  ) => (
    <div
      className="tree-row tree-edit-row h-[26px] w-full flex items-center gap-sm px-sm text-left text-app-secondary whitespace-nowrap bg-app-hover text-app-text"
      style={{ paddingLeft: `${10 + depth * 13}px` }}
    >
      {withSpacer && <span className="tree-spacer w-[14px] flex-none" />}
      {entry.kind === "directory" ? (
        <Folder size={14} className="folder-icon flex-none text-app-muted" />
      ) : (
        <FileIcon name={entry.name} />
      )}
      <input
        ref={focusOnMount}
        className="tree-inline-input ui-motion-field min-w-0 flex-1 h-[22px] px-xs border border-app-border rounded-sm outline-0 bg-app-input text-app-text font-ui text-md placeholder:text-app-muted focus-visible:border-app-focus-ring focus-visible:outline-1 focus-visible:outline-app-focus-ring focus-visible:outline-offset-0"
        aria-label={`Rename ${entry.name}`}
        value={renameName}
        onChange={(event) => setRenameName(event.target.value)}
        onBlur={() => {
          setRenamingPath((current) => (current === entry.path ? "" : current));
          setRenameName("");
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            event.stopPropagation();
            void renameEntry(entry, renameName);
          } else if (event.key === "Escape") {
            setRenamingPath("");
            setRenameName("");
          }
        }}
      />
    </div>
  );

  const renderCreateInput = (kind: NewItemKind, depth = 0) => (
    <div
      key={`create-${selectedDirectory}`}
      className="tree-row tree-edit-row h-[26px] w-full flex items-center gap-sm px-sm text-left text-app-secondary whitespace-nowrap bg-app-hover text-app-text"
      style={{ paddingLeft: `${10 + depth * 13}px` }}
    >
      <span className="tree-spacer w-[14px] flex-none" />
      {kind === "file" ? (
        <FilePlus2 size={14} className="file-icon flex-none text-app-muted" />
      ) : (
        <FolderPlus size={14} className="folder-icon flex-none text-app-muted" />
      )}
      <input
        ref={focusOnMount}
        className="tree-inline-input ui-motion-field min-w-0 flex-1 h-[22px] px-xs border border-app-border rounded-sm outline-0 bg-app-input text-app-text font-ui text-md placeholder:text-app-muted focus-visible:border-app-focus-ring focus-visible:outline-1 focus-visible:outline-app-focus-ring focus-visible:outline-offset-0"
        aria-label={`New ${kind} name`}
        placeholder={kind === "file" ? "filename.ext" : "folder name"}
        value={newItemName}
        onChange={(event) => setNewItemName(event.target.value)}
        onBlur={() => {
          setNewItemKind(null);
          setNewItemName("");
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            void (kind === "file"
              ? createFile(newItemName)
              : createFolder(newItemName));
          } else if (event.key === "Escape") {
            setNewItemKind(null);
            setNewItemName("");
          }
        }}
      />
    </div>
  );

  const renderTree = () => (
    <>
      <div aria-hidden="true" style={{ height: treeWindowStart * 24 }} />
      {visibleTreeNodes
        .slice(treeWindowStart, treeWindowEnd)
        .map(({ node, depth }) => {
          const isOpen = expanded.has(node.path);
          const isActive =
            selectedPaths.has(node.path) || selectedPath === node.path;
          const isDropTarget =
            node.kind === "directory" && dropTargetPath === node.path;
          const icon =
            node.kind === "directory" ? (
              <Folder
                size={14}
                className={isOpen ? "folder-open flex-none text-app-secondary" : "folder-icon flex-none text-app-muted"}
              />
            ) : (
              <FileIcon name={node.name} />
            );
          const row =
            renamingPath === node.path ? (
              <div key={node.path}>{renderRenameInput(node, depth)}</div>
            ) : (
              <button
                type="button"
                key={node.path}
                className={`tree-row h-[26px] w-full flex items-center gap-sm px-sm text-left text-app-secondary bg-transparent whitespace-nowrap hover:bg-app-hover hover:text-app-text [&[draggable='true']]:cursor-pointer [&[draggable='true']]:active:cursor-grabbing ${isActive ? "selected bg-app-selected text-app-text" : ""} ${isDropTarget ? "drop-target-row" : ""}`}
                style={{ paddingLeft: `${10 + depth * 13}px` }}
                data-tree-path={node.path}
                data-tree-kind={node.kind}
                draggable
                onContextMenu={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                  selectContextEntry(node);
                  if (node.kind === "directory")
                    setSelectedDirectory(node.path);
                  setContextMenu({
                    x: Math.min(event.clientX, window.innerWidth - 205),
                    y: Math.min(event.clientY, window.innerHeight - 305),
                    target: node,
                  });
                }}
                onDragStart={(event) => startTreeDrag(event, node)}
                onDragEnd={() => setDropTargetPath(null)}
                onDragOver={(event) =>
                  handleTreeDragOver(
                    event,
                    node.kind === "directory"
                      ? node.path
                      : parentDirectory(node.path),
                  )
                }
                onDrop={(event) =>
                  handleTreeDrop(
                    event,
                    node.kind === "directory"
                      ? node.path
                      : parentDirectory(node.path),
                  )
                }
                onClick={(event) => {
                  const openSingle = selectTreeEntry(event, node);
                  if (!openSingle) return;
                  if (node.kind === "directory") {
                    setSelectedDirectory(node.path);
                    setExpanded((current) => {
                      const next = new Set(current);
                      if (next.has(node.path)) next.delete(node.path);
                      else next.add(node.path);
                      return next;
                    });
                  } else {
                    void openFile(node);
                  }
                }}
              >
                {node.kind === "directory" ? (
                  isOpen ? (
                    <ChevronDown size={14} className="flex-none text-app-muted" />
                  ) : (
                    <ChevronRight size={14} className="flex-none text-app-muted" />
                  )
                ) : (
                  <span className="tree-spacer w-[14px] flex-none" />
                )}
                {icon}
                <span className="tree-label overflow-hidden text-ellipsis">{node.name}</span>
              </button>
            );
          return newItemKind &&
            node.kind === "directory" &&
            node.path === selectedDirectory
            ? [row, renderCreateInput(newItemKind, depth + 1)]
            : row;
        })}
      <div
        aria-hidden="true"
        style={{
          height:
            Math.max(0, visibleTreeNodes.length - treeWindowEnd) * 24 +
            (newItemKind && selectedDirectory ? 24 : 0),
        }}
      />
    </>
  );

  return (
    <>
      {workspace && (viewerOpen || mounted) && (
        <aside
          ref={fileExplorerRef}
          className={`file-explorer w-[244px] flex-none min-w-[140px] flex flex-col overflow-hidden bg-app-surface${closing ? " is-closing" : ""}`}
          style={{
            width: closing ? "var(--collapsed-file-explorer-width)" : viewerWidth,
            flexBasis: closing ? "var(--collapsed-file-explorer-width)" : viewerWidth,
          }}
          onContextMenu={(event) => {
            if ((event.target as HTMLElement).closest(".tree-row")) return;
            event.preventDefault();
            setSelectedDirectory("");
            setContextMenu({
              x: Math.min(event.clientX, window.innerWidth - 205),
              y: Math.min(event.clientY, window.innerHeight - 230),
            });
          }}
        >
          <div className="explorer-heading relative h-tab flex-[0_0_var(--tab-strip-height)] min-w-0 flex items-center justify-between gap-xs px-sm border-b border-app-border text-app-secondary text-sm" ref={headingRef}>
            <div className="explorer-actions explorer-actions-start flex items-center gap-px flex-none min-w-0">
              <IconButton
                label="Settings (Ctrl+,)"
                onClick={() => setSettingsOpen(true)}
              >
                <SettingsIcon size={14} />
              </IconButton>
            </div>
            <div
              className="explorer-actions explorer-actions-end ml-auto flex items-center gap-px flex-none min-w-0"
              ref={actionsRef}
            >
              {compactActions ? (
                <IconButton
                  label="More file actions"
                  aria-haspopup="menu"
                  aria-expanded={showActionsMenu}
                  active={showActionsMenu}
                  onClick={() => setActionsOpen((open) => !open)}
                >
                  <Ellipsis size={14} />
                </IconButton>
              ) : (
                fileActions.map((action) => (
                  <IconButton
                    key={action.id}
                    label={action.label}
                    onClick={action.run}
                  >
                    {action.icon}
                  </IconButton>
                ))
              )}
              <IconButton
                className="explorer-hide-action flex-none"
                label="Hide file viewer (Ctrl+B)"
                onClick={() => setViewerOpen(false)}
              >
                <PanelLeftClose size={14} />
              </IconButton>
              {showActionsMenu && (
                <div
                  ref={actionsMenuRef}
                  popover="manual"
                  className="ui-menu explorer-overflow-menu absolute top-[calc(100%_+_var(--space-xs))] left-xs right-xs z-popover min-w-0 max-w-none flex flex-col gap-0.5"
                  role="menu"
                  aria-label="File actions"
                >
                  {fileActions.map((action) => (
                    <Button
                      key={action.id}
                      variant="ghost"
                      size="sm"
                      role="menuitem"
                      className="ui-menu-item min-w-0 max-w-none overflow-hidden text-md"
                      onClick={() => {
                        setActionsOpen(false);
                        action.run();
                      }}
                    >
                      {action.icon}
                      {action.menuLabel}
                    </Button>
                  ))}
                </div>
              )}
            </div>
          </div>
          {searchOpen && (
            <label className="search-row ui-motion-field h-control-md flex-none flex items-center gap-sm mx-sm my-xs px-sm border border-app-border rounded-sm bg-app-input text-app-muted focus-within:border-app-focus-ring focus-within:outline-1 focus-within:outline-app-focus-ring focus-within:outline-offset-0">
              <Search size={15} />
              <Input
                value={filter}
                onChange={(event) => setFilter(event.target.value)}
                placeholder="Find file"
              />
              <IconButton
                label="Close search"
                onClick={() => {
                  setSearchOpen(false);
                  setFilter("");
                }}
              >
                <X size={15} />
              </IconButton>
            </label>
          )}
          <div
            ref={treeScrollRef}
            className="tree-scroll flex-1 overflow-auto py-xs"
            data-file-tree
            onScroll={(event) => {
              pendingTreeScrollTopRef.current = Math.floor(
                event.currentTarget.scrollTop / 24,
              ) * 24;
              if (treeScrollFrameRef.current !== null) return;
              treeScrollFrameRef.current = window.requestAnimationFrame(() => {
                treeScrollFrameRef.current = null;
                setTreeScrollTop(pendingTreeScrollTopRef.current);
              });
            }}
            onDragOver={(event) => {
              if ((event.target as HTMLElement).closest(".tree-row")) return;
              handleTreeDragOver(event, "");
            }}
            onDragLeave={(event) => {
              if (
                !event.currentTarget.contains(event.relatedTarget as Node | null)
              )
                setDropTargetPath(null);
            }}
            onDrop={(event) => {
              if ((event.target as HTMLElement).closest(".tree-row")) return;
              handleTreeDrop(event, "");
            }}
            onClick={(event) => {
              if (
                (event.target as HTMLElement).closest(".tree-row, input")
              )
                return;
              setSelectedPaths(new Set());
              setSelectedPath("");
              setSelectedDirectory("");
              selectionAnchorRef.current = "";
            }}
          >
            {newItemKind &&
              (deferredFilter.trim() || !selectedDirectory || !createAnchorVisible) &&
              renderCreateInput(newItemKind)}
            {deferredFilter.trim() ? (
              filteredFiles.length ? (
                renderSearchResults()
              ) : (
                <div className="empty-hint p-lg text-app-muted text-md">No files found.</div>
              )
            ) : tree.length ? (
              renderTree()
            ) : (
              <div className="empty-hint p-lg text-app-muted text-md">No visible files.</div>
            )}
          </div>
          <div className="file-explorer-footer min-w-0 h-[28px] flex-none flex items-center px-sm border-t border-app-border bg-app-surface">{sidebarFooter}</div>
        </aside>
      )}
      {workspace && (
        <div
          className={`file-explorer-resizer relative z-resizer w-[2px] flex-none bg-app-border cursor-col-resize touch-none select-none before:absolute before:inset-y-0 before:-left-xs before:-right-xs before:content-[''] hover:bg-app-accent focus-visible:bg-app-accent active:bg-app-accent ${viewerOpen ? "" : "collapsed"}`}
          role="separator"
          tabIndex={0}
          aria-label="Resize file viewer"
          aria-orientation="vertical"
          aria-valuemin={MIN_VIEWER_WIDTH}
          aria-valuemax={480}
          aria-valuenow={viewerWidth}
          onPointerDown={beginViewerResize}
          onKeyDown={(event) => {
            if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
            event.preventDefault();
            const nextWidth =
              settings.sidebarWidth + (event.key === "ArrowRight" ? 10 : -10);
            if (nextWidth < MIN_VIEWER_WIDTH) setViewerOpen(false);
            else {
              setViewerOpen(true);
              updateSettings({ sidebarWidth: Math.min(480, nextWidth) });
            }
          }}
        >
          <span className="hidden" />
        </div>
      )}
      {workspace && !viewerOpen && !mounted && (
        <div className="collapsed-file-explorer order-first w-[30px] flex-none self-stretch min-h-0 flex flex-col bg-app-surface">
          <button
            type="button"
            className="show-file-explorer w-full flex-1 min-h-0 flex items-start justify-center pt-sm bg-app-surface text-app-secondary hover:text-app-text"
            aria-label="Show file viewer (Ctrl+B)"
            onClick={() => setViewerOpen(true)}
          >
            <PanelLeftOpen size={15} />
          </button>
          <div className="collapsed-file-explorer-footer min-w-0 flex-none flex items-center justify-center py-xs border-t border-app-border bg-app-surface">{sidebarFooter}</div>
        </div>
      )}
    </>
  );
});
