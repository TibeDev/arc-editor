import { lazy, memo, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { DragEvent as ReactDragEvent, KeyboardEvent as ReactKeyboardEvent } from "react";
import type * as Monaco from "monaco-editor";
import { Circle, X } from "lucide-react";
import {
  documentTemplateFor,
  registerMonacoCompletions,
  shouldExpandDocumentTemplate,
} from "../../../lib/editorCompletion";
import { extensionOf } from "../../../lib/files";
import { rovingIndex } from "../../../lib/a11y";
import { getMonaco, getOrCreateModel, languageIdForPath } from "../../../lib/monaco";
import { applyMonacoTheme } from "../../../lib/monacoTheme";
import {
  dropPlacementKey,
  isPaneDropEvent,
  readPaneDropPath,
  soleTabDragType,
  splitPlacementFor,
  writeEditorTabDrag,
} from "../../../lib/splitLayout";
import type { GroupId, SplitPlacement } from "../../../lib/splitLayout";
import {
  BUILDER_TAB_KEY,
  DEBUG_CONSOLE_TAB_KEY,
  GITHUB_TAB_KEY,
  ISSUES_TAB_KEY,
  PLUGIN_TAB_KEY,
  PLUGIN_VIEW_PREFIX,
  RUN_DEBUG_TAB_KEY,
} from "../../constants";
import { isImageName, shouldActivatePaneOnHover } from "../../helpers";
import { ImageView } from "./ImageView";
import { editorOptionsFor } from "./monacoOptions";
import { TabIcon } from "./TabIcon";
import { IconButton } from "../../../ui";
import { useActiveTheme, useAppStores, useEditor, useFileTree, usePreferences, useShell, useTerminals, useWorkspace } from "../../state/AppProviders";
import { usePluginHostContext } from "../../state/PluginProvider";
import { useDebugContext } from "../../state/DebugProvider";
import { BuildTab, DebugConsoleTab, GithubTab, IssuesTab, PluginTab, PluginViewTab, RunDebugTab } from "./TabPanels";
import { classifyTabKey, isPanelTabKey, tabLabel } from "../../tabs";

const TerminalView = lazy(() => import("../../../components/common/TerminalView"));
const Browser = lazy(() => import("../../../components/Browser/Browser"));

export const applyingExternalModelEdit = { active: false };

export const EditorPane = memo(function EditorPane({
  groupId,
}: {
  groupId: GroupId;
}) {
  const { editor, terminals: terminalStore } = useAppStores();
  const editorState = useEditor((state) => state);
  const settings = usePreferences((state) => state.settings);
  const theme = useActiveTheme();
  const workspace = useWorkspace((state) => state.workspace);
  const terminals = useTerminals((state) => state.terminals);
  const previews = useTerminals((state) => state.previews);
  const contextMenu = useFileTree((state) => state.contextMenu);
  const commandPaletteOpen = useShell((state) => state.commandPaletteOpen);
  const settingsOpen = useShell((state) => state.settingsOpen);
  const themeMakerOpen = useShell((state) => state.themeMakerOpen);
  const screen = useShell((state) => state.screen);
  const pluginHost = usePluginHostContext();
  const { debug } = useDebugContext();
  const { pluginRuntime } = pluginHost;
  const group = editorState.groups.find((entry) => entry.id === groupId) ?? {
    id: groupId,
    activePath: "",
    tabs: [],
  };
  const groupActive = editorState.activeGroupId === groupId;
  const openFiles = editorState.openFiles;
  const files = openFiles;
  const file = (() => {
    const entry = openFiles.find((candidate) => candidate.path === group.activePath);
    if (!entry) return undefined;
    return {
      ...entry,
      content: editorState.contents.get(group.activePath) ?? "",
    };
  })();
  const languageId = file
    ? pluginHost.editorLanguageForPath(file.path, file.name)
    : undefined;
  const activeTerminal = terminals.find(
    (terminal) => terminal.key === group.activePath,
  );
  const diskConflict = editorState.diskConflicts.has(group.activePath);
  const pluginViews = pluginRuntime.panels;
  const editorViews = editor.editorViews;
  const revealRequest = editorState.revealRequest;
  const breakpointLines = debug.breakpointLinesFor(group.activePath);
  const onActivate = editor.setActiveGroupId;
  const onChange = editor.updateFile;
  const onClose = (id: GroupId, path: string) => {
    void editor.closeTab(id, path);
  };
  const onDropFile = editor.openDroppedFile;
  const canCreateSplit = group.tabs.length > 0;
  const onSelect = editor.setActiveTab;
  const onTerminalTitleChange = terminalStore.updateTerminalTitle;
  const onConflictReload = (path: string) => void editor.reloadFromDisk(path);
  const onConflictKeep = editor.keepBuffer;
  const onPreviewChange = terminalStore.updatePreview;
  const onPreviewAddTab = terminalStore.addPreviewTab;
  const onPreviewCloseTab = terminalStore.closePreviewTab;
  const onPreviewActivateTab = terminalStore.activatePreviewTab;
  const previewObscured =
    screen !== "editor" ||
    commandPaletteOpen ||
    settingsOpen ||
    themeMakerOpen ||
    Boolean(contextMenu);
  const selectionEventAt = useRef(0);
  const onSelectionChange = (path: string) => {
    const now = performance.now();
    if (now - selectionEventAt.current < 80) return;
    selectionEventAt.current = now;
    const context = pluginHost.getPluginEditorContext(path);
    pluginRuntime.emitEvent("editor:selection-changed", context);
    pluginRuntime.emitEvent("editor:context-changed", context);
  };
  const onToggleBreakpointAt = (path: string, line: number) =>
    debug.toggleBreakpoint(path, line);
  const onDebugStart = debug.startOrContinue;
  const onDebugStop = () => void debug.stop();
  const onDebugRestart = () => void debug.restart();
  const onDebugStepOver = debug.stepOver;
  const onDebugStepInto = debug.stepInto;
  const onDebugStepOut = debug.stepOut;
  const host = useRef<HTMLDivElement>(null);
  const editorRef = useRef<Monaco.editor.IStandaloneCodeEditor | null>(null);
  const monacoRef = useRef<typeof Monaco | null>(null);
  const [monacoReady, setMonacoReady] = useState(false);
  const onSelectionChangeRef = useRef(onSelectionChange);
  const languageIdRef = useRef(languageId);
  const onActivateRef = useRef(onActivate);
  const onChangeRef = useRef(onChange);
  const settingsRef = useRef(settings);
  const themeRef = useRef(theme);
  const fileRef = useRef(file);
  const activeModelPathRef = useRef<string | null>(null);
  const breakpointLinesRef = useRef(breakpointLines);
  const onToggleBreakpointAtRef = useRef(onToggleBreakpointAt);
  const debugActionsRef = useRef({
    start: onDebugStart,
    stop: onDebugStop,
    restart: onDebugRestart,
    stepOver: onDebugStepOver,
    stepInto: onDebugStepInto,
    stepOut: onDebugStepOut,
  });
  const breakpointDecorations =
    useRef<Monaco.editor.IEditorDecorationsCollection | null>(null);
  const viewStates = useRef(
    new Map<string, Monaco.editor.ICodeEditorViewState | null>(),
  );
  useLayoutEffect(() => {
    onSelectionChangeRef.current = onSelectionChange;
    languageIdRef.current = languageId;
    onActivateRef.current = onActivate;
    onChangeRef.current = onChange;
    settingsRef.current = settings;
    themeRef.current = theme;
    fileRef.current = file;
    breakpointLinesRef.current = breakpointLines;
    onToggleBreakpointAtRef.current = onToggleBreakpointAt;
    debugActionsRef.current = {
      start: onDebugStart,
      stop: onDebugStop,
      restart: onDebugRestart,
      stepOver: onDebugStepOver,
      stepInto: onDebugStepInto,
      stepOut: onDebugStepOut,
    };
  });
  const hasEditor = Boolean(file && !isImageName(file.name));
  const [dropPreview, setDropPreview] = useState<{
    placement: SplitPlacement | null;
    visible: boolean;
  }>({ placement: null, visible: false });
  const dropPreviewRef = useRef(dropPreview);
  const dragDepth = useRef(0);
  const updateDropPreview = (next: {
    placement: SplitPlacement | null;
    visible: boolean;
  }) => {
    const current = dropPreviewRef.current;
    if (
      current.visible === next.visible &&
      dropPlacementKey(current.placement) ===
        dropPlacementKey(next.placement)
    )
      return;
    dropPreviewRef.current = next;
    setDropPreview(next);
  };
  const paneDrop = (event: ReactDragEvent<HTMLElement>) => {
    if (!isPaneDropEvent(event.dataTransfer)) return null;
    const target = event.target as HTMLElement | null;
    const placement = target?.closest(".tab-strip")
      ? null
      : splitPlacementFor(
          event.currentTarget.getBoundingClientRect(),
          event.clientX,
          event.clientY,
          canCreateSplit,
          dropPreviewRef.current.visible
            ? dropPreviewRef.current.placement
            : null,
        );
    return { placement: placement ?? undefined };
  };

  useEffect(() => {
    const clear = () => {
      dragDepth.current = 0;
      const current = dropPreviewRef.current;
      if (!current.visible) return;
      const next = { placement: current.placement, visible: false };
      dropPreviewRef.current = next;
      setDropPreview(next);
    };
    window.addEventListener("dragend", clear, true);
    window.addEventListener("drop", clear);
    return () => {
      window.removeEventListener("dragend", clear, true);
      window.removeEventListener("drop", clear);
    };
  }, []);

  useEffect(() => {
    if (!hasEditor) return;
    let cancelled = false;
    void getMonaco().then((monaco) => {
      if (cancelled) return;
      monacoRef.current = monaco;
      setMonacoReady(true);
    });
    return () => {
      cancelled = true;
    };
  }, [hasEditor]);

  useEffect(() => {
    const monaco = monacoRef.current;
    const currentFile = fileRef.current;
    if (!monacoReady || !hasEditor || !monaco || !currentFile || !host.current)
      return;
    registerMonacoCompletions(monaco);
    applyMonacoTheme(monaco, themeRef.current);
    const viewStateMap = viewStates.current;
    const editorViewMap = editorViews.current;
    const editor = monaco.editor.create(host.current, {
      model: null,
      automaticLayout: true,
      editContext: false,
      ...editorOptionsFor(settingsRef.current, currentFile.name),
      wordBasedSuggestions: "off",
      occurrencesHighlight: "singleFile",
      selectionHighlight: true,
      formatOnPaste: false,
      formatOnType: false,
      minimap: { enabled: false },
      scrollBeyondLastLine: false,
      glyphMargin: true,
    });
    let contentSubscription: Monaco.IDisposable | null = null;
    let cursorSubscription: Monaco.IDisposable | null = null;
    let focusSubscription: Monaco.IDisposable | null = null;
    let blurSubscription: Monaco.IDisposable | null = null;
    let keyDownSubscription: Monaco.IDisposable | null = null;
    let mouseDownSubscription: Monaco.IDisposable | null = null;
    editorRef.current = editor;
    editor.addCommand(monaco.KeyCode.F12, () => {
      void editor.getAction("editor.action.revealDefinition")?.run();
    });
    editor.addCommand(monaco.KeyMod.Shift | monaco.KeyCode.F12, () => {
      void editor.getAction("editor.action.referenceSearch.trigger")?.run();
    });
    editor.addCommand(monaco.KeyCode.F2, () => {
      void editor.getAction("editor.action.rename")?.run();
    });
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Period, () => {
      void editor.getAction("editor.action.quickFix")?.run();
    });
    editor.addCommand(
      monaco.KeyMod.Shift | monaco.KeyMod.Alt | monaco.KeyCode.RightArrow,
      () => {
        void editor.getAction("editor.action.smartSelect.expand")?.run();
      },
    );
    editor.addCommand(
      monaco.KeyMod.CtrlCmd | monaco.KeyMod.Shift | monaco.KeyCode.Space,
      () => {
        void editor.getAction("editor.action.triggerParameterHints")?.run();
      },
    );
    const toggleBreakpointAtCursor = () => {
      const path = activeModelPathRef.current;
      const line = editor.getPosition()?.lineNumber;
      if (path && line) onToggleBreakpointAtRef.current(path, line);
    };
    editor.addCommand(monaco.KeyCode.F9, toggleBreakpointAtCursor);
    editor.addCommand(monaco.KeyCode.F5, () => debugActionsRef.current.start());
    editor.addCommand(monaco.KeyMod.Shift | monaco.KeyCode.F5, () =>
      debugActionsRef.current.stop(),
    );
    editor.addCommand(
      monaco.KeyMod.CtrlCmd | monaco.KeyMod.Shift | monaco.KeyCode.F5,
      () => debugActionsRef.current.restart(),
    );
    editor.addCommand(monaco.KeyCode.F10, () =>
      debugActionsRef.current.stepOver(),
    );
    editor.addCommand(monaco.KeyCode.F11, () =>
      debugActionsRef.current.stepInto(),
    );
    editor.addCommand(monaco.KeyMod.Shift | monaco.KeyCode.F11, () =>
      debugActionsRef.current.stepOut(),
    );
    mouseDownSubscription = editor.onMouseDown((event) => {
      if (event.event.browserEvent.button !== 0) return;
      const line = event.target.position?.lineNumber;
      if (!line) return;
      const type = event.target.type;
      if (
        type === monaco.editor.MouseTargetType.GUTTER_GLYPH_MARGIN ||
        type === monaco.editor.MouseTargetType.GUTTER_LINE_NUMBERS
      ) {
        const path = activeModelPathRef.current;
        if (path) onToggleBreakpointAtRef.current(path, line);
      }
    });
    keyDownSubscription = editor.onKeyDown((event) => {
      if (
        event.keyCode !== monaco.KeyCode.Tab ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey
      )
        return;
      const activeFile = fileRef.current;
      const activeModel = editor.getModel();
      if (!activeFile || !activeModel) return;
      const templateExtension = extensionOf(activeFile.name);
      const templateLanguage =
        templateExtension === "php"
          ? "php"
          : templateExtension === "html" || templateExtension === "htm"
            ? "html"
            : null;
      if (!templateLanguage) return;
      const template = documentTemplateFor(templateLanguage);
      if (!template) return;
      if (
        !shouldExpandDocumentTemplate(activeModel.getValue(), templateLanguage)
      )
        return;
      event.preventDefault();
      event.stopPropagation();
      editor.executeEdits("arc-template", [
        { range: activeModel.getFullModelRange(), text: template.text },
      ]);
      const position = activeModel.getPositionAt(template.cursorOffset);
      editor.setPosition(position);
      editor.revealPositionInCenter(position);
    });
    contentSubscription = editor.onDidChangeModelContent(() => {
      if (applyingExternalModelEdit.active) return;
      const path = activeModelPathRef.current;
      if (!path) return;
      onChangeRef.current(path);
      onSelectionChangeRef.current?.(path);
    });
    cursorSubscription = editor.onDidChangeCursorSelection(() => {
      const path = activeModelPathRef.current;
      if (path) onSelectionChangeRef.current?.(path);
    });
    focusSubscription = editor.onDidFocusEditorText(() =>
      onActivateRef.current(group.id),
    );
    blurSubscription = editor.onDidBlurEditorText(() => {
      const path = activeModelPathRef.current;
      if (path) onSelectionChangeRef.current?.(path);
    });

    return () => {
      contentSubscription?.dispose();
      cursorSubscription?.dispose();
      focusSubscription?.dispose();
      blurSubscription?.dispose();
      keyDownSubscription?.dispose();
      mouseDownSubscription?.dispose();
      breakpointDecorations.current?.clear();
      breakpointDecorations.current = null;
      const path = activeModelPathRef.current;
      if (path) {
        viewStateMap.set(path, editor.saveViewState());
        const model = editor.getModel();
        if (model) onChangeRef.current(path, model.getValue());
        const views = editorViewMap.get(path);
        if (views?.get(group.id) === editor) {
          views.delete(group.id);
          if (!views.size) editorViewMap.delete(path);
        }
      }
      activeModelPathRef.current = null;
      editor.dispose();
      if (editorRef.current === editor) editorRef.current = null;
    };
  }, [editorViews, group.id, hasEditor, monacoReady]);

  useEffect(() => {
    const monaco = monacoRef.current;
    const editor = editorRef.current;
    const currentFile = fileRef.current;
    if (!monacoReady || !hasEditor || !monaco || !editor || !currentFile)
      return;
    if (currentFile.path !== file?.path) return;
    const nextPath = currentFile.path;
    const prevPath = activeModelPathRef.current;
    if (prevPath && prevPath !== nextPath) {
      const prevModel = editor.getModel();
      if (prevModel) {
        viewStates.current.set(prevPath, editor.saveViewState());
        onChangeRef.current(prevPath, prevModel.getValue());
      }
      const prevViews = editorViews.current.get(prevPath);
      if (prevViews?.get(group.id) === editor) {
        prevViews.delete(group.id);
        if (!prevViews.size) editorViews.current.delete(prevPath);
      }
    }
    const model = getOrCreateModel(
      monaco,
      workspace,
      nextPath,
      currentFile.content,
      settingsRef.current.tabSize,
      languageIdRef.current,
    );
    const language = languageIdRef.current ?? languageIdForPath(nextPath);
    if (model.getLanguageId() !== language)
      monaco.editor.setModelLanguage(model, language);
    if (model.getValue() !== currentFile.content) {
      applyingExternalModelEdit.active = true;
      try {
        model.applyEdits([
          { range: model.getFullModelRange(), text: currentFile.content },
        ]);
      } finally {
        applyingExternalModelEdit.active = false;
      }
    }
    if (editor.getModel() !== model) editor.setModel(model);
    const views =
      editorViews.current.get(nextPath) ??
      new Map<GroupId, Monaco.editor.IStandaloneCodeEditor>();
    views.set(group.id, editor);
    editorViews.current.set(nextPath, views);
    activeModelPathRef.current = nextPath;
    const viewState = viewStates.current.get(nextPath);
    if (viewState) editor.restoreViewState(viewState);
    requestAnimationFrame(() => {
      if (editorRef.current === editor && activeModelPathRef.current === nextPath)
        editor.focus();
    });
  }, [editorViews, file?.path, group.id, hasEditor, monacoReady, workspace]);

  useEffect(() => {
    const editor = editorRef.current;
    const model = editor?.getModel();
    const path = activeModelPathRef.current;
    if (
      !hasEditor ||
      !file?.name ||
      !editor ||
      !model ||
      path !== file.path
    )
      return;
    editor.updateOptions(editorOptionsFor(settings, file.name));
    model.updateOptions({
      tabSize: settings.tabSize,
      insertSpaces: true,
    });
  }, [file?.name, file?.path, hasEditor, monacoReady, settings]);

  useEffect(() => {
    const monaco = monacoRef.current;
    const editor = editorRef.current;
    const model = editor?.getModel();
    const currentFile = fileRef.current;
    if (
      !hasEditor ||
      !currentFile ||
      !monaco ||
      !editor ||
      !model ||
      activeModelPathRef.current !== currentFile.path
    )
      return;
    if (!breakpointDecorations.current)
      breakpointDecorations.current = editor.createDecorationsCollection();
    const maxLine = model.getLineCount();
    const lines = breakpointLinesRef.current.filter(
      (line) => line >= 1 && line <= maxLine,
    );
    breakpointDecorations.current.set(
      lines.map((line) => ({
        range: new monaco.Range(line, 1, line, 1),
        options: {
          isWholeLine: true,
          className: "arc-breakpoint-line",
          glyphMarginClassName: "arc-breakpoint-glyph",
        },
      })),
    );
  }, [breakpointLines, file?.path, hasEditor, monacoReady]);

  useEffect(() => {
    if (!revealRequest || !monacoReady || !hasEditor) return;
    const editor = editorRef.current;
    const model = editor?.getModel();
    const currentFile = fileRef.current;
    if (
      !editor ||
      !model ||
      !currentFile ||
      currentFile.path !== revealRequest.path ||
      activeModelPathRef.current !== currentFile.path
    )
      return;
    const line = Math.max(1, Math.min(revealRequest.line, model.getLineCount()));
    editor.setPosition({ lineNumber: line, column: 1 });
    editor.revealLineInCenter(line);
    editor.focus();
  }, [revealRequest, file?.path, hasEditor, monacoReady]);

  useEffect(() => {
    const monaco = monacoRef.current;
    const editor = editorRef.current;
    const model = editor?.getModel();
    const currentFile = fileRef.current;
    if (
      !hasEditor ||
      !currentFile ||
      !monaco ||
      !model ||
      !languageId ||
      activeModelPathRef.current !== currentFile.path
    )
      return;
    if (model.getLanguageId() !== languageId)
      monaco.editor.setModelLanguage(model, languageId);
  }, [file?.path, hasEditor, languageId, monacoReady]);

  useEffect(() => {
    const monaco = monacoRef.current;
    if (!hasEditor || !monaco) return;
    applyMonacoTheme(monaco, theme);
  }, [hasEditor, monacoReady, theme]);

  useEffect(() => {
    const editor = editorRef.current;
    const model = editor?.getModel();
    const currentFile = fileRef.current;
    if (
      !hasEditor ||
      !currentFile ||
      !editor ||
      !model ||
      activeModelPathRef.current !== currentFile.path
    )
      return;
    if (model.getValue() === currentFile.content) return;
    const viewState = editor.saveViewState();
    applyingExternalModelEdit.active = true;
    try {
      model.applyEdits([
        { range: model.getFullModelRange(), text: currentFile.content },
      ]);
    } finally {
      applyingExternalModelEdit.active = false;
    }
    if (viewState) editor.restoreViewState(viewState);
  }, [file?.path, file?.revision, hasEditor, monacoReady]);

  useEffect(() => {
    const tabs = new Set(group.tabs);
    for (const path of viewStates.current.keys()) {
      if (!tabs.has(path)) viewStates.current.delete(path);
    }
  }, [group.tabs]);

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
          internal: classifyTabKey(key) === "internal",
          file: filesByPath.get(key),
          terminal: terminalsByKey.get(key),
          pluginView: pluginViewsByKey.get(key),
          preview: previewsByKey.get(key),
        }))
        .filter(
          (entry) =>
            entry.file ||
            entry.terminal ||
            entry.internal ||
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
      className={`editor-pane relative isolate min-w-0 min-h-0 w-full h-full flex-1 flex flex-col bg-app-canvas ${dropPreview.visible ? "drop-target" : ""}`}
      onMouseDown={() => onActivate(group.id)}
      onPointerEnter={(event) => {
        const root = event.currentTarget.ownerDocument.documentElement;
        const resizing =
          root.classList.contains("arc-resizing-col") ||
          root.classList.contains("arc-resizing-row");
        if (
          !shouldActivatePaneOnHover({
            enabled: settings.activatePaneOnHover,
            pointerType: event.pointerType,
            buttons: event.buttons,
            resizing,
          })
        )
          return;
        onActivate(group.id);
        if (!groupActive) editorRef.current?.focus();
      }}
      onDragEnter={(event) => {
        if (!isPaneDropEvent(event.dataTransfer)) return;
        dragDepth.current += 1;
      }}
      onDragOver={(event) => {
        const drop = paneDrop(event);
        if (!drop) {
          updateDropPreview({
            placement: dropPreviewRef.current.placement,
            visible: false,
          });
          return;
        }
        event.preventDefault();
        if (dragDepth.current === 0) dragDepth.current = 1;
        updateDropPreview({
          placement: drop.placement ?? null,
          visible: true,
        });
      }}
      onDragLeave={(event) => {
        const rect = event.currentTarget.getBoundingClientRect();
        const outside =
          event.clientX < rect.left ||
          event.clientX > rect.right ||
          event.clientY < rect.top ||
          event.clientY > rect.bottom;
        if (
          outside ||
          (event.relatedTarget instanceof Node &&
            !event.currentTarget.contains(event.relatedTarget))
        ) {
          dragDepth.current = 0;
          updateDropPreview({
            placement: dropPreviewRef.current.placement,
            visible: false,
          });
          return;
        }
        dragDepth.current = Math.max(0, dragDepth.current - 1);
        if (dragDepth.current === 0)
          updateDropPreview({
            placement: dropPreviewRef.current.placement,
            visible: false,
          });
      }}
      onDrop={(event) => {
        const drop = paneDrop(event);
        dragDepth.current = 0;
        updateDropPreview({
          placement: dropPreviewRef.current.placement,
          visible: false,
        });
        if (!drop) return;
        event.preventDefault();
        const path = readPaneDropPath(event.dataTransfer);
        if (path) {
          const selfSoleTab = Boolean(
            event.dataTransfer.getData(soleTabDragType(group.id)),
          );
          onDropFile(group.id, path, drop.placement, selfSoleTab);
        }
      }}
    >
      <div
        className="tab-strip h-tab flex-[0_0_var(--tab-strip-height)] flex items-stretch overflow-hidden border-b border-app-border bg-app-raised"
        role="tablist"
        aria-label="Open editors"
        tabIndex={-1}
        onDrop={(event) => {
          if (!isPaneDropEvent(event.dataTransfer)) return;
          event.preventDefault();
          event.stopPropagation();
          dragDepth.current = 0;
          updateDropPreview({
            placement: dropPreviewRef.current.placement,
            visible: false,
          });
          const path = readPaneDropPath(event.dataTransfer);
          if (path) onDropFile(group.id, path);
        }}
      >
        {tabItems.map(({ key, file: tab, terminal, pluginView, preview }, tabIndex) => {
          const previewTab = preview
            ? (preview.tabs.find((entry) => entry.id === preview.activeId) ??
              preview.tabs[0])
            : undefined;
          const label = tabLabel({
            key,
            terminalTitle: terminal?.title,
            showTerminalTitle: settings.terminalShowTitle,
            pluginViewTitle: pluginView?.title,
            previewTitle: previewTab?.title || previewTab?.url,
            fileName: tab?.name,
          });
          const active = key === group.activePath;
          const tabId = `editor-tab-${group.id}-${tabIndex}`;
          return (
            <div
              key={key}
              className={`editor-tab group min-w-[110px] max-w-[190px] h-[36px] flex items-center border-r border-app-border text-left text-sm cursor-grab active:cursor-grabbing ${active ? "active bg-app-canvas text-app-text" : "bg-transparent text-app-secondary"}`}
              draggable
              onDragStart={(event) => {
                writeEditorTabDrag(event.dataTransfer, key, {
                  groupId: group.id,
                  soleTab: group.tabs.length === 1,
                });
              }}
            >
              <button
                type="button"
                id={tabId}
                role="tab"
                aria-selected={active}
                tabIndex={active ? 0 : -1}
                className="editor-tab-main min-w-0 flex-1 h-full flex items-center gap-sm pl-lg pr-xs border-0 bg-transparent text-inherit text-left cursor-grab active:cursor-grabbing focus-visible:outline-1 focus-visible:outline-app-focus-ring focus-visible:-outline-offset-1"
                onClick={() => onSelect(group.id, key)}
                onKeyDown={(event: ReactKeyboardEvent<HTMLButtonElement>) => {
                  const next = rovingIndex(tabIndex, tabItems.length, event.key, "horizontal");
                  if (next === null) return;
                  event.preventDefault();
                  const nextItem = tabItems[next];
                  if (!nextItem) return;
                  onSelect(group.id, nextItem.key);
                  window.requestAnimationFrame(() => {
                    document.getElementById(`editor-tab-${group.id}-${next}`)?.focus();
                  });
                }}
              >
                <TabIcon tabKey={key} fileName={tab?.name} />
                <span className="tab-name overflow-hidden text-ellipsis whitespace-nowrap">{label}</span>
                {tab?.dirty ? (
                  <Circle size={8} className="dirty-dot flex-none text-app-secondary m-auto" fill="currentColor" />
                ) : null}
              </button>
              <IconButton
                label={`Close ${label}`}
                className={`tab-close w-xl h-xl flex-none mx-xs p-0 border-0 rounded-xs bg-transparent text-app-muted cursor-pointer transition duration-fast ease-standard focus-visible:outline-1 focus-visible:outline-app-focus-ring focus-visible:-outline-offset-1 ${active ? "opacity-100 translate-x-0 scale-100" : "opacity-0 -translate-x-[calc(var(--motion-distance-xs)/2)] scale-[var(--motion-scale-pop-in)] group-hover:opacity-100 group-hover:translate-x-0 group-hover:scale-100 group-focus-within:opacity-100 group-focus-within:translate-x-0 group-focus-within:scale-100"} hover:bg-transparent hover:text-app-text active:bg-transparent active:text-app-text disabled:opacity-40 disabled:cursor-default`}
                onClick={(event) => {
                  event.stopPropagation();
                  onClose(group.id, key);
                }}
              >
                <X size={15} className="transition-transform duration-fast ease-standard hover:rotate-90" />
              </IconButton>
            </div>
          );
        })}
        <div className="tab-spacer" />
      </div>
      {file && diskConflict && (
        <div className="disk-conflict flex-none flex items-center gap-sm px-lg py-xs border-b border-app-border bg-app-raised text-app-warning text-sm">
          <span className="overflow-hidden text-ellipsis whitespace-nowrap">{file.name} changed on disk.</span>
          <button type="button" className="flex-none bg-app-raised border-0 text-app-text px-sm py-xs text-sm cursor-pointer hover:bg-app-hover" onClick={() => onConflictReload?.(file.path)}>
            Reload
          </button>
          <button type="button" className="flex-none bg-app-raised border-0 text-app-text px-sm py-xs text-sm cursor-pointer hover:bg-app-hover" onClick={() => onConflictKeep?.(file.path)}>
            Keep mine
          </button>
        </div>
      )}
      {file &&
        (isImageName(file.name) ? (
          <ImageView path={file.path} name={file.name} workspace={workspace} />
        ) : (
          <div className="editor-host min-h-0 flex-1 overflow-hidden p-0" ref={host} />
        ))}
      {group.activePath === GITHUB_TAB_KEY && <GithubTab />}
      {group.activePath === ISSUES_TAB_KEY && <IssuesTab />}
      {group.activePath === PLUGIN_TAB_KEY && <PluginTab />}
      {group.activePath === RUN_DEBUG_TAB_KEY && <RunDebugTab />}
      {group.activePath === DEBUG_CONSOLE_TAB_KEY && <DebugConsoleTab />}
      {(() => {
        const panel = pluginViewsByKey.get(group.activePath);
        return panel ? <PluginViewTab panelId={panel.id} /> : null;
      })()}
      {group.tabs.map((key) => {
        const preview = previewsByKey.get(key);
        if (!preview) return null;
        return (
          <div
            key={key}
            className={`preview-host flex-1 min-h-0 ${group.activePath === key ? "flex" : "hidden"}`}
            aria-hidden={group.activePath !== key}
          >
            <Suspense fallback={<div className="editor-empty flex-1 flex flex-col items-center justify-center gap-sm text-app-secondary" />}>
              <Browser
                tab={preview}
                workspace={workspace}
                active={group.activePath === key}
                focused={groupActive && group.activePath === key}
                obscured={previewObscured}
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
          className={`builder-host min-w-0 min-h-0 flex-1 ${group.activePath === BUILDER_TAB_KEY ? "flex" : "hidden"}`}
          aria-hidden={group.activePath !== BUILDER_TAB_KEY}
        >
          <BuildTab />
        </div>
      )}
      {!file &&
        !activeTerminal &&
        !isPanelTabKey(group.activePath) && (
          <div className="editor-empty flex-1 flex flex-col items-center justify-center gap-sm text-app-secondary">
            <span>Choose a file to begin.</span>
            <span className="text-app-secondary text-sm">Drop a file on an edge to split the editor.</span>
          </div>
        )}
      {groupTerminals.length > 0 && (
        <div className={`terminal-stack absolute inset-x-0 bottom-0 top-tab z-content min-h-0 flex-1 overflow-hidden bg-app-canvas pointer-events-none ${activeTerminal ? "active visible" : "invisible"}`}>
          {groupTerminals.map((session) => (
            <div
              key={session.id}
              className={`terminal-host absolute inset-0 ${activeTerminal?.id === session.id ? "active visible" : "invisible"}`}
            >
              <Suspense fallback={<div className="terminal-view w-full h-full p-sm" />}>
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
      <div
        className="editor-drop-preview absolute z-drop top-0 left-0 w-full h-full border-2 border-app-focus-ring rounded-sm bg-[color-mix(in_srgb,var(--app-accent)_12%,transparent)] opacity-0 pointer-events-none transition-opacity duration-fast ease-standard data-[visible=true]:opacity-100 data-[placement=left]:w-1/2 data-[placement=right]:left-1/2 data-[placement=right]:w-1/2 data-[placement=top]:h-1/2 data-[placement=bottom]:top-1/2 data-[placement=bottom]:h-1/2"
        data-placement={dropPlacementKey(dropPreview.placement)}
        data-visible={dropPreview.visible ? "true" : "false"}
        aria-hidden="true"
      />
    </section>
  );
});
