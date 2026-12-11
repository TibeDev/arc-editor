import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { DragEvent as ReactDragEvent, ReactNode } from "react";
import type * as Monaco from "monaco-editor";
import {
  Circle,
  CircleDot,
  Github,
  Globe,
  MessagesSquare,
  MonitorSmartphone,
  Puzzle,
  Terminal as TerminalIcon,
  WandSparkles,
  X,
} from "lucide-react";
import {
  documentTemplateFor,
  registerMonacoCompletions,
  shouldExpandDocumentTemplate,
} from "../lib/editorCompletion";
import { extensionOf } from "../lib/files";
import { getMonaco, getOrCreateModel, languageIdForPath } from "../lib/monaco";
import { applyMonacoTheme } from "../lib/monacoTheme";
import type { PluginPanelContribution } from "../lib/pluginRuntime";
import {
  EDITOR_TAB_DRAG_TYPE,
  FILE_DRAG_TYPE,
  TREE_DIR_DRAG_TYPE,
  soleTabDragType,
  splitPlacementFor,
} from "../lib/splitLayout";
import type { GroupId, SplitPlacement } from "../lib/splitLayout";
import type { AppSettings, ThemeDefinition } from "../lib/settings";
import type {
  PreviewBrowserTab,
  PreviewTab,
} from "../components/Browser";
import {
  AGENTS_TAB_KEY,
  BUILDER_TAB_KEY,
  GITHUB_TAB_KEY,
  ISSUES_TAB_KEY,
  PLUGIN_TAB_KEY,
  PLUGIN_VIEW_PREFIX,
  REMOTE_TAB_KEY,
} from "./constants";
import { FileIcon } from "./FileIcon";
import { isImageName } from "./helpers";
import { ImageView } from "./ImageView";
import { editorOptionsFor } from "./monacoOptions";
import { PluginViewHost } from "./PluginViewHost";
import type {
  EditorFile,
  EditorGroup,
  OpenFile,
  TerminalSession,
} from "./types";

const TerminalView = lazy(() => import("../components/TerminalView"));
const GithubPanel = lazy(() => import("../components/GithubPanel"));
const Browser = lazy(() => import("../components/Browser"));

export const applyingExternalModelEdit = { active: false };

export function EditorPane({
  group,
  file,
  activeTerminal,
  terminals,
  files,
  onActivate,
  onChange,
  onClose,
  onDropFile,
  canCreateSplit,
  onSelect,
  onTerminalTitleChange,
  workspace,
  groupActive,
  diskConflict,
  onConflictReload,
  onConflictKeep,
  issuesPanel,
  pluginPanel,
  remotePanel,
  builderPanel,
  agentsPanel,
  agentsVisible,
  pluginViews,
  previews,
  onPreviewChange,
  onPreviewAddTab,
  onPreviewCloseTab,
  onPreviewActivateTab,
  previewObscured,
  editorViews,
  onSelectionChange,
  settings,
  theme,
  languageId,
}: {
  group: EditorGroup;
  file?: EditorFile;
  activeTerminal?: TerminalSession;
  terminals: TerminalSession[];
  files: OpenFile[];
  onActivate: (id: GroupId) => void;
  onChange: (path: string, content?: string) => void;
  onClose: (id: GroupId, path: string) => void;
  onDropFile: (id: GroupId, path: string, placement?: SplitPlacement) => void;
  canCreateSplit: boolean;
  onSelect: (id: GroupId, path: string) => void;
  onTerminalTitleChange: (id: string, title: string) => void;
  workspace: string;
  groupActive: boolean;
  diskConflict?: boolean;
  onConflictReload?: (path: string) => void;
  onConflictKeep?: (path: string) => void;
  issuesPanel: ReactNode;
  pluginPanel: ReactNode;
  remotePanel: ReactNode;
  builderPanel: ReactNode;
  agentsPanel: (visible: boolean) => ReactNode;
  agentsVisible: boolean;
  pluginViews: PluginPanelContribution[];
  previews: PreviewTab[];
  onPreviewChange: (
    key: string,
    tabId: string,
    patch: Partial<Pick<PreviewBrowserTab, "url" | "title">>,
  ) => void;
  onPreviewAddTab: (key: string, url?: string) => void;
  onPreviewCloseTab: (key: string, tabId: string) => void;
  onPreviewActivateTab: (key: string, tabId: string) => void;
  previewObscured: boolean;
  editorViews: {
    current: Map<string, Map<GroupId, Monaco.editor.IStandaloneCodeEditor>>;
  };
  onSelectionChange?: (path: string) => void;
  settings: AppSettings;
  theme: ThemeDefinition;
  languageId?: string;
}) {
  const host = useRef<HTMLDivElement>(null);
  const editorRef = useRef<Monaco.editor.IStandaloneCodeEditor | null>(null);
  const onSelectionChangeRef = useRef(onSelectionChange);
  const languageIdRef = useRef(languageId);
  useLayoutEffect(() => {
    onSelectionChangeRef.current = onSelectionChange;
    languageIdRef.current = languageId;
  }, [onSelectionChange, languageId]);
  const snapshot = useRef<{
    path: string;
    viewState: Monaco.editor.ICodeEditorViewState | null;
  } | null>(null);
  const [dropHint, setDropHint] = useState<string | null>(null);

  const paneDrop = (event: ReactDragEvent<HTMLElement>) => {
    const { types } = event.dataTransfer;
    const editorTab = types.includes(EDITOR_TAB_DRAG_TYPE);
    if (!editorTab && !types.includes(FILE_DRAG_TYPE)) return null;
    if (types.includes(TREE_DIR_DRAG_TYPE)) return null;
    if (types.includes(soleTabDragType(group.id))) return null;
    const placement = splitPlacementFor(
      event.currentTarget.getBoundingClientRect(),
      event.clientX,
      event.clientY,
      canCreateSplit,
      editorTab,
    );
    return { placement: placement ?? undefined };
  };

  useEffect(() => {
    if (!dropHint) return;
    const clear = () => setDropHint(null);
    window.addEventListener("dragend", clear, true);
    window.addEventListener("drop", clear, true);
    return () => {
      window.removeEventListener("dragend", clear, true);
      window.removeEventListener("drop", clear, true);
    };
  }, [dropHint]);

  useEffect(() => {
    if (!file || !host.current || isImageName(file.name)) {
      editorRef.current?.dispose();
      editorRef.current = null;
      return;
    }

    let cancelled = false;
    let editor: Monaco.editor.IStandaloneCodeEditor | null = null;
    let contentSubscription: Monaco.IDisposable | null = null;
    let cursorSubscription: Monaco.IDisposable | null = null;
    let focusSubscription: Monaco.IDisposable | null = null;
    let blurSubscription: Monaco.IDisposable | null = null;

    void getMonaco().then((monaco) => {
      if (cancelled || !host.current) return;
      registerMonacoCompletions(monaco);
      const model = getOrCreateModel(
        monaco,
        workspace,
        file.path,
        file.content,
        settings.tabSize,
        languageIdRef.current,
      );
      const languageId = languageIdRef.current ?? languageIdForPath(file.path);
      if (model.getLanguageId() !== languageId)
        monaco.editor.setModelLanguage(model, languageId);
      if (model.getValue() !== file.content) {
        applyingExternalModelEdit.active = true;
        try {
          model.applyEdits([
            { range: model.getFullModelRange(), text: file.content },
          ]);
        } finally {
          applyingExternalModelEdit.active = false;
        }
      }
      applyMonacoTheme(monaco, theme);
      editor = monaco.editor.create(host.current, {
        model,
        automaticLayout: true,
        editContext: false,
        ...editorOptionsFor(settings, file.name),
        wordBasedSuggestions: "off",
        occurrencesHighlight: "singleFile",
        selectionHighlight: true,
        formatOnPaste: false,
        formatOnType: false,
        minimap: { enabled: false },
        scrollBeyondLastLine: false,
      });
      model.updateOptions({
        tabSize: settings.tabSize,
        insertSpaces: true,
      });
      editorRef.current = editor;
      editor.addCommand(monaco.KeyCode.F12, () => {
        void editor?.getAction("editor.action.revealDefinition")?.run();
      });
      editor.addCommand(monaco.KeyMod.Shift | monaco.KeyCode.F12, () => {
        void editor?.getAction("editor.action.referenceSearch.trigger")?.run();
      });
      editor.addCommand(monaco.KeyCode.F2, () => {
        void editor?.getAction("editor.action.rename")?.run();
      });
      editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Period, () => {
        void editor?.getAction("editor.action.quickFix")?.run();
      });
      editor.addCommand(
        monaco.KeyMod.Shift | monaco.KeyMod.Alt | monaco.KeyCode.RightArrow,
        () => {
          void editor?.getAction("editor.action.smartSelect.expand")?.run();
        },
      );
      editor.addCommand(
        monaco.KeyMod.CtrlCmd | monaco.KeyMod.Shift | monaco.KeyCode.Space,
        () => {
          void editor?.getAction("editor.action.triggerParameterHints")?.run();
        },
      );
      const views =
        editorViews.current.get(file.path) ??
        new Map<GroupId, Monaco.editor.IStandaloneCodeEditor>();
      views.set(group.id, editor);
      editorViews.current.set(file.path, views);
      if (snapshot.current?.path === file.path && snapshot.current.viewState)
        editor.restoreViewState(snapshot.current.viewState);
      requestAnimationFrame(() => {
        if (!cancelled && editorRef.current === editor) editor?.focus();
      });
      const templateExtension = extensionOf(file.name);
      const templateLanguage =
        templateExtension === "php"
          ? "php"
          : templateExtension === "html" || templateExtension === "htm"
            ? "html"
            : null;
      const template = templateLanguage
        ? documentTemplateFor(templateLanguage)
        : null;
      editor.onKeyDown((event) => {
        if (
          event.keyCode !== monaco.KeyCode.Tab ||
          event.altKey ||
          event.ctrlKey ||
          event.metaKey ||
          event.shiftKey
        )
          return;
        const activeModel = editor?.getModel();
        if (!activeModel || !template || !templateLanguage) return;
        if (
          !shouldExpandDocumentTemplate(
            activeModel.getValue(),
            templateLanguage,
          )
        )
          return;
        event.preventDefault();
        event.stopPropagation();
        editor?.executeEdits("arc-template", [
          { range: activeModel.getFullModelRange(), text: template.text },
        ]);
        const position = activeModel.getPositionAt(template.cursorOffset);
        editor?.setPosition(position);
        editor?.revealPositionInCenter(position);
      });
      contentSubscription = editor.onDidChangeModelContent(() => {
        if (applyingExternalModelEdit.active) return;
        onChange(file.path);
        onSelectionChangeRef.current?.(file.path);
      });
      cursorSubscription = editor.onDidChangeCursorSelection(() =>
        onSelectionChangeRef.current?.(file.path),
      );
      focusSubscription = editor.onDidFocusEditorText(() =>
        onActivate(group.id),
      );
      blurSubscription = editor.onDidBlurEditorText(() => {
        onSelectionChangeRef.current?.(file.path);
      });
    });

    return () => {
      cancelled = true;
      contentSubscription?.dispose();
      cursorSubscription?.dispose();
      focusSubscription?.dispose();
      blurSubscription?.dispose();
      if (!editor) return;
      onChange(file.path, editor.getModel()?.getValue());
      snapshot.current = {
        path: file.path,
        viewState: editor.saveViewState(),
      };
      const views = editorViews.current.get(file.path);
      if (views?.get(group.id) === editor) {
        views.delete(group.id);
        if (!views.size) editorViews.current.delete(file.path);
      }
      editor.dispose();
      if (editorRef.current === editor) editorRef.current = null;
    };
  }, [editorViews, file?.path, group.id, onActivate, onChange, workspace]);

  useEffect(() => {
    const editor = editorRef.current;
    const model = editor?.getModel();
    if (!file || !editor || !model) return;
    editor.updateOptions(editorOptionsFor(settings, file.name));
    model.updateOptions({
      tabSize: settings.tabSize,
      insertSpaces: true,
    });
  }, [file?.path, file?.name, settings]);

  useEffect(() => {
    const editor = editorRef.current;
    const model = editor?.getModel();
    if (!file || !model || !languageId) return;
    if (model.getLanguageId() === languageId) return;
    void getMonaco().then((monaco) => {
      if (model.getLanguageId() !== languageId)
        monaco.editor.setModelLanguage(model, languageId);
    });
  }, [file?.path, languageId]);

  useEffect(() => {
    if (!file) return;
    void getMonaco().then((monaco) => applyMonacoTheme(monaco, theme));
  }, [file?.path, theme]);

  useEffect(() => {
    const editor = editorRef.current;
    if (!file || !editor) return;
    const model = editor.getModel();
    if (!model || model.getValue() === file.content) return;
    const viewState = editor.saveViewState();
    applyingExternalModelEdit.active = true;
    try {
      model.applyEdits([
        { range: model.getFullModelRange(), text: file.content },
      ]);
    } finally {
      applyingExternalModelEdit.active = false;
    }
    if (viewState) editor.restoreViewState(viewState);
  }, [file?.path, file?.revision]);

  const filesByPath = useMemo(
    () => new Map(files.map((entry) => [entry.path, entry])),
    [files],
  );
  const terminalsByKey = useMemo(
    () => new Map(terminals.map((entry) => [entry.key, entry])),
    [terminals],
  );
  const pluginViewsByKey = useMemo(
    () =>
      new Map(
        pluginViews.map((panel) => [`${PLUGIN_VIEW_PREFIX}${panel.id}`, panel]),
      ),
    [pluginViews],
  );
  const previewsByKey = useMemo(
    () => new Map(previews.map((preview) => [preview.key, preview])),
    [previews],
  );
  const tabItems = useMemo(
    () =>
      group.tabs
        .map((key) => ({
          key,
          file: filesByPath.get(key),
          terminal: terminalsByKey.get(key),
          github: key === GITHUB_TAB_KEY,
          issues: key === ISSUES_TAB_KEY,
          agents: key === AGENTS_TAB_KEY,
          plugins: key === PLUGIN_TAB_KEY,
          remote: key === REMOTE_TAB_KEY,
          builder: key === BUILDER_TAB_KEY,
          pluginView: pluginViewsByKey.get(key),
          preview: previewsByKey.get(key),
        }))
        .filter(
          (entry) =>
            entry.file ||
            entry.terminal ||
            entry.github ||
            entry.issues ||
            entry.agents ||
            entry.plugins ||
            entry.remote ||
            entry.builder ||
            entry.pluginView ||
            entry.preview,
        ),
    [filesByPath, group.tabs, pluginViewsByKey, previewsByKey, terminalsByKey],
  );
  const groupTerminals = tabItems.flatMap((entry) =>
    entry.terminal ? [entry.terminal] : [],
  );

  return (
    <section
      className={`editor-pane ${dropHint ? `drop-target ${dropHint}` : ""}`}
      onMouseDown={() => onActivate(group.id)}
      onDragOver={(event) => {
        const drop = paneDrop(event);
        if (!drop) {
          setDropHint(null);
          return;
        }
        event.preventDefault();
        const hint = drop.placement
          ? `split-${drop.placement.direction}-${drop.placement.after ? "after" : "before"}`
          : "center";
        setDropHint((current) => (current === hint ? current : hint));
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null))
          setDropHint(null);
      }}
      onDrop={(event) => {
        setDropHint(null);
        const drop = paneDrop(event);
        if (!drop) return;
        event.preventDefault();
        const path =
          event.dataTransfer.getData(EDITOR_TAB_DRAG_TYPE) ||
          event.dataTransfer.getData(FILE_DRAG_TYPE);
        if (path) onDropFile(group.id, path, drop.placement);
      }}
    >
      <div
        className="tab-strip"
        onDragOver={(event) => {
          event.preventDefault();
          event.stopPropagation();
          setDropHint(null);
        }}
        onDrop={(event) => {
          event.preventDefault();
          event.stopPropagation();
          setDropHint(null);
          const path =
            event.dataTransfer.getData(EDITOR_TAB_DRAG_TYPE) ||
            event.dataTransfer.getData(FILE_DRAG_TYPE);
          if (path) onDropFile(group.id, path);
        }}
      >
        {tabItems.map(
          ({
            key,
            file: tab,
            terminal,
            github,
            issues,
            agents,
            plugins,
            remote,
            builder,
            pluginView,
            preview,
          }) => (
            <button
              type="button"
              key={key}
              className={`editor-tab ${key === group.activePath ? "active" : ""}`}
              draggable={!pluginView}
              onDragStart={(event) => {
                event.dataTransfer.setData(EDITOR_TAB_DRAG_TYPE, key);
                if (group.tabs.length === 1)
                  event.dataTransfer.setData(soleTabDragType(group.id), key);
                event.dataTransfer.effectAllowed = "move";
              }}
              onClick={() => onSelect(group.id, key)}
            >
              {terminal ? (
                <TerminalIcon size={14} className="file-icon" />
              ) : github ? (
                <Github size={14} className="file-icon" />
              ) : issues ? (
                <CircleDot size={14} className="file-icon" />
              ) : agents ? (
                <MessagesSquare size={14} className="file-icon" />
              ) : builder ? (
                <WandSparkles size={14} className="file-icon" />
              ) : remote ? (
                <MonitorSmartphone size={14} className="file-icon" />
              ) : plugins || pluginView ? (
                <Puzzle size={14} className="file-icon" />
              ) : preview ? (
                <Globe size={14} className="file-icon" />
              ) : (
                <FileIcon name={tab?.name ?? ""} />
              )}
              <span className="tab-name">
                {terminal
                  ? settings.terminalShowTitle
                    ? terminal.title
                    : "Terminal"
                  : github
                    ? "GitHub"
                    : issues
                      ? "Issues"
                      : agents
                        ? "Agents"
                        : plugins
                          ? "Plugins"
                          : remote
                            ? "Remote"
                            : builder
                              ? "Build"
                              : pluginView
                                ? pluginView.title
                                : preview
                                  ? (() => {
                                      const browserTab =
                                        preview.tabs.find(
                                          (entry) =>
                                            entry.id === preview.activeId,
                                        ) ?? preview.tabs[0];
                                      return (
                                        browserTab?.title ||
                                        browserTab?.url ||
                                        "Preview"
                                      );
                                    })()
                                  : (tab?.name ?? "")}
              </span>
              {tab?.dirty ? (
                <Circle size={8} className="dirty-dot" fill="currentColor" />
              ) : null}
              <span
                className="tab-close"
                title="Close editor (Ctrl+W)"
                onClick={(event) => {
                  event.stopPropagation();
                  onClose(group.id, key);
                }}
              >
                <X size={15} />
              </span>
            </button>
          ),
        )}
        <div className="tab-spacer" />
      </div>
      {file && diskConflict && (
        <div className="disk-conflict">
          <span>{file.name} changed on disk.</span>
          <button type="button" onClick={() => onConflictReload?.(file.path)}>
            Reload
          </button>
          <button type="button" onClick={() => onConflictKeep?.(file.path)}>
            Keep mine
          </button>
        </div>
      )}
      {file &&
        (isImageName(file.name) ? (
          <ImageView path={file.path} name={file.name} workspace={workspace} />
        ) : (
          <div className="editor-host" ref={host} />
        ))}
      {group.activePath === GITHUB_TAB_KEY && (
        <Suspense fallback={<div className="editor-empty" />}>
          <GithubPanel workspace={workspace} />
        </Suspense>
      )}
      {group.activePath === ISSUES_TAB_KEY && issuesPanel}
      {group.activePath === PLUGIN_TAB_KEY && pluginPanel}
      {group.activePath === REMOTE_TAB_KEY && remotePanel}
      {(() => {
        const panel = pluginViewsByKey.get(group.activePath);
        return panel ? <PluginViewHost panel={panel} /> : null;
      })()}
      {group.tabs.map((key) => {
        const preview = previewsByKey.get(key);
        if (!preview) return null;
        return (
          <div
            key={key}
            className={`preview-host ${group.activePath === key ? "active" : ""}`}
            aria-hidden={group.activePath !== key}
          >
            <Suspense fallback={<div className="editor-empty" />}>
              <Browser
                tab={preview}
                workspace={workspace}
                active={group.activePath === key}
                focused={groupActive && group.activePath === key}
                obscured={previewObscured}
                appZoom={settings.zoomLevel}
                onChange={(tabId, patch) =>
                  onPreviewChange(key, tabId, patch)
                }
                onAddTab={(url) => onPreviewAddTab(key, url)}
                onCloseTab={(tabId) => onPreviewCloseTab(key, tabId)}
                onActivateTab={(tabId) => onPreviewActivateTab(key, tabId)}
                onClosePanel={() => onClose(group.id, key)}
              />
            </Suspense>
          </div>
        );
      })}
      {group.tabs.includes(BUILDER_TAB_KEY) && (
        <div
          className={`builder-host ${group.activePath === BUILDER_TAB_KEY ? "active" : ""}`}
          aria-hidden={group.activePath !== BUILDER_TAB_KEY}
        >
          {builderPanel}
        </div>
      )}
      {group.tabs.includes(AGENTS_TAB_KEY) && (
        <div
          className={`agents-host ${group.activePath === AGENTS_TAB_KEY ? "active" : ""}`}
          aria-hidden={group.activePath !== AGENTS_TAB_KEY}
        >
          {agentsPanel(agentsVisible)}
        </div>
      )}
      {!file &&
        !activeTerminal &&
        group.activePath !== GITHUB_TAB_KEY &&
        group.activePath !== ISSUES_TAB_KEY &&
        group.activePath !== AGENTS_TAB_KEY &&
        group.activePath !== PLUGIN_TAB_KEY &&
        group.activePath !== REMOTE_TAB_KEY &&
        group.activePath !== BUILDER_TAB_KEY &&
        !pluginViewsByKey.has(group.activePath) &&
        !previewsByKey.has(group.activePath) && (
          <div className="editor-empty">
            <span>Choose a file to begin.</span>
            <span>Drop a file on an edge to split the editor.</span>
          </div>
        )}
      {groupTerminals.length > 0 && (
        <div className={`terminal-stack ${activeTerminal ? "active" : ""}`}>
          {groupTerminals.map((session) => (
            <div
              key={session.id}
              className={`terminal-host ${activeTerminal?.id === session.id ? "active" : ""}`}
            >
              <Suspense fallback={<div className="terminal-view" />}>
                <TerminalView
                  session={session}
                  active={activeTerminal?.id === session.id}
                  theme={theme}
                  settings={settings}
                  onTitleChange={onTerminalTitleChange}
                />
              </Suspense>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
