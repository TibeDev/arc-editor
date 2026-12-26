import { invoke, isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useEffect, useRef, useState } from "react";
import type { Dispatch, MutableRefObject, SetStateAction } from "react";
import type * as Monaco from "monaco-editor";
import { languageIdForPath } from "../../lib/monaco";
import { basename } from "../../lib/paths";
import { extensionOf } from "../../lib/files";
import type { DiskFile } from "../../lib/files";
import { usePluginRuntime } from "../../lib/pluginRuntime";
import type {
  PluginAppSnapshot,
  PluginAppView,
  PluginCommandDefinition,
  PluginEditorContext,
} from "../../lib/pluginRuntime";
import { store } from "../../lib/agents/store";
import {
  BUILTIN_THEMES,
  normalizeThemeDefinition,
} from "../../lib/settings";
import type {
  AppSettings,
  AppThemeDefinition,
  ThemeDefinition,
} from "../../lib/settings";
import { saveAppTheme } from "../../lib/appThemes";
import { readRememberedSettingsCategory } from "../../lib/settingsIndex";
import type { GroupId } from "../../lib/splitLayout";
import {
  PLUGIN_VIEW_PREFIX,
  PREVIEW_PREFIX,
  THEME_RULES,
  VIEW_TABS,
} from "../constants";
import type { EditorGroup, OpenFile, TerminalSession } from "../types";

type PluginEditorState = {
  openFiles: OpenFile[];
  groups: EditorGroup[];
  activeGroupId: GroupId;
};

export function usePluginHost({
  workspace,
  setMessage,
  getEditorState,
  subscribeEditor,
  setActiveTab,
  editorViews,
  fileContents,
  terminals,
  settings,
  activeTheme,
  themes,
  appThemes,
  saveThemeFile,
  applySettings,
  reloadAppThemeList,
  getViewValues,
  setViewerOpen,
  setSearchOpen,
  setSettingsOpen,
  setThemeMakerOpen,
  openPreview,
  openWorkspaceAtPath,
  openGithubPanel,
  openPluginPanel,
  openAgentsPanel,
  openBuilderPanel,
  openIssuesPanel,
  openRemoteSettings,
  openFile,
  deleteEntries,
  renameEntry,
  saveFile,
  formatFile,
  closeTab,
  createSplitGroup,
  updateFile,
  refreshWorkspace,
  files,
  openTerminal,
  pluginEmitRef,
  getAppCommands,
  showTab,
  lastActiveEditorPath,
  showEditor,
  isAgentsScreen,
}: {
  workspace: string;
  setMessage: (update: string | ((current: string) => string)) => void;
  getEditorState: () => PluginEditorState;
  subscribeEditor: (listener: () => void) => () => void;
  setActiveTab: (groupId: GroupId, path: string) => void;
  editorViews: MutableRefObject<
    Map<string, Map<GroupId, Monaco.editor.IStandaloneCodeEditor>>
  >;
  fileContents: MutableRefObject<Map<string, string>>;
  terminals: TerminalSession[];
  settings: AppSettings;
  activeTheme: ThemeDefinition;
  themes: ThemeDefinition[];
  appThemes: AppThemeDefinition[];
  saveThemeFile: (theme: ThemeDefinition, custom: boolean) => Promise<unknown>;
  applySettings: (patch: Partial<AppSettings>) => void;
  reloadAppThemeList: () => Promise<void>;
  getViewValues: () => {
    viewerOpen: boolean;
    searchOpen: boolean;
    settingsOpen: boolean;
    themeMakerOpen: boolean;
  };
  setViewerOpen: Dispatch<SetStateAction<boolean>>;
  setSearchOpen: Dispatch<SetStateAction<boolean>>;
  setSettingsOpen: Dispatch<SetStateAction<boolean>>;
  setThemeMakerOpen: Dispatch<SetStateAction<boolean>>;
  openPreview: (url?: string) => void;
  openWorkspaceAtPath: (path?: string) => Promise<void>;
  openGithubPanel: () => void;
  openPluginPanel: () => void;
  openAgentsPanel: () => void;
  openBuilderPanel: () => void;
  openIssuesPanel: () => void;
  openRemoteSettings: () => void;
  openFile: (file: DiskFile, targetGroupId?: GroupId) => Promise<void>;
  deleteEntries: (entries: DiskFile[]) => Promise<void>;
  renameEntry: (target: DiskFile, input: string) => Promise<void>;
  saveFile: (path: string) => Promise<boolean>;
  formatFile: (path: string) => Promise<void>;
  closeTab: (groupId: GroupId, path: string) => Promise<void>;
  createSplitGroup: (
    targetId: GroupId,
    placement: { direction: "vertical" | "horizontal"; after: boolean },
  ) => GroupId;
  updateFile: (path: string, content?: string, replace?: boolean) => void;
  refreshWorkspace: (rootPath: string) => Promise<void>;
  files: DiskFile[];
  openTerminal: (
    command?: string,
    title?: string,
    cwd?: string,
    groupId?: GroupId,
  ) => string | null;
  pluginEmitRef: MutableRefObject<(event: string, payload: unknown) => void>;
  getAppCommands: () => PluginCommandDefinition[];
  showTab: (key: string, groupId?: GroupId) => void;
  lastActiveEditorPath: MutableRefObject<string>;
  showEditor: () => void;
  isAgentsScreen: () => boolean;
}) {
  const [pluginLanguageOverrides, setPluginLanguageOverrides] = useState<
    Record<string, string>
  >({});
  const previousOpenPaths = useRef(new Set<string>());

  const openPluginView = (id: string) => {
    showTab(`${PLUGIN_VIEW_PREFIX}${id}`);
    showEditor();
  };

  const activeEditorPath = () => {
    const { openFiles, groups, activeGroupId } = getEditorState();
    const activePath = groups.find(
      (group) => group.id === activeGroupId,
    )?.activePath;
    return openFiles.some((file) => file.path === activePath)
      ? activePath
      : undefined;
  };

  const editorViewForPath = (path: string) => {
    const views = editorViews.current.get(path);
    if (!views) return null;
    const { activeGroupId } = getEditorState();
    return views.get(activeGroupId) ?? views.values().next().value ?? null;
  };

  const getPluginEditor = (path?: string) =>
    editorViewForPath(path ?? activeEditorPath() ?? "");

  const runMonacoAction = (actionId: string) => {
    void getPluginEditor()?.getAction(actionId)?.run();
  };

  const getPluginEditorSnapshot = (path?: string) => {
    const activePath = path ?? activeEditorPath();
    if (!activePath) return null;
    const { openFiles } = getEditorState();
    const file = openFiles.find((entry) => entry.path === activePath);
    if (!file) return null;
    const editor = editorViewForPath(activePath);
    const model = editor?.getModel();
    const selection = editor?.getSelection();
    const selectionFrom =
      model && selection ? model.getOffsetAt(selection.getStartPosition()) : 0;
    const selectionTo =
      model && selection ? model.getOffsetAt(selection.getEndPosition()) : 0;
    return {
      path: activePath,
      name: file.name,
      text: fileContents.current.get(activePath) ?? "",
      dirty: file.dirty,
      selection: { from: selectionFrom, to: selectionTo },
    };
  };

  const editorLanguageForPath = (path: string, name: string) =>
    pluginLanguageOverrides[path] ??
    pluginRuntime.languages.find(
      (language) =>
        (language.extensions ?? []).some(
          (value) => value.toLowerCase() === extensionOf(name),
        ) ||
        (language.filenames ?? []).some((value) => {
          const pattern = value.toLowerCase();
          return (
            pattern === name.toLowerCase() ||
            (pattern.startsWith("*.") &&
              name.toLowerCase().endsWith(pattern.slice(1)))
          );
        }),
    )?.id ??
    languageIdForPath(path);

  const getPluginEditorContext = (
    path?: string,
  ): PluginEditorContext | null => {
    const snapshot = getPluginEditorSnapshot(path);
    if (!snapshot) return null;
    const editor = editorViewForPath(snapshot.path);
    const model = editor?.getModel();
    const position = editor?.getPosition();
    const visibleRanges =
      editor && model
        ? editor.getVisibleRanges().map((range) => ({
            from: model.getOffsetAt(range.getStartPosition()),
            to: model.getOffsetAt(range.getEndPosition()),
          }))
        : [];
    const languageId = editorLanguageForPath(snapshot.path, snapshot.name);
    return {
      path: snapshot.path,
      uri: `file://${snapshot.path.split("/").map(encodeURIComponent).join("/")}`,
      name: snapshot.name,
      language: languageId,
      version: model?.getVersionId() ?? snapshot.text.length,
      cursor: {
        line: position?.lineNumber ?? 1,
        column: position?.column ?? 1,
        offset:
          model && position
            ? model.getOffsetAt(position)
            : snapshot.selection.from,
      },
      selection: snapshot.selection,
      selections:
        editor && model
          ? (editor.getSelections()?.map((range) => ({
              from: model.getOffsetAt(range.getStartPosition()),
              to: model.getOffsetAt(range.getEndPosition()),
            })) ?? [snapshot.selection])
          : [snapshot.selection],
      dirty: snapshot.dirty,
      focused: editor?.hasTextFocus() ?? false,
      visibleRanges,
    };
  };

  const normalizePluginPath = (path: string) =>
    path.startsWith(workspace)
      ? path.slice(workspace.length).replace(/^[\\/]+/, "")
      : path.replaceAll("\\", "/").replace(/^\.\//, "");

  const VIEW_OPENERS: Record<keyof typeof VIEW_TABS, () => void> = {
    github: openGithubPanel,
    issues: openIssuesPanel,
    plugins: openPluginPanel,
    builder: openBuilderPanel,
  };
  const saveAll = async () => {
    let saved = 0;
    for (const file of getEditorState().openFiles.filter(
      (entry) => entry.dirty,
    )) {
      if (await saveFile(file.path)) saved += 1;
    }
    return saved;
  };

  const pluginRuntime = usePluginRuntime(workspace, setMessage, {
    getAppState: (): PluginAppSnapshot => ({
      workspace,
      activeFile: activeEditorPath() ?? "",
      openFiles: getEditorState().openFiles.map(({ path, name, dirty }) => ({
        path,
        name,
        dirty,
      })),
      terminals: terminals.map(({ id, title, cwd }) => ({ id, title, cwd })),
      settings: { ...settings },
      theme: { ...activeTheme, colors: { ...activeTheme.colors } },
    }),
    getThemes: () => themes.map(({ id, name }) => ({ id, name })),
    getAppThemes: () => appThemes.map(({ id, name }) => ({ id, name })),
    installTheme: async (value, options) => {
      const theme = normalizeThemeDefinition(value);
      if (!theme) throw new Error(THEME_RULES);
      if (BUILTIN_THEMES.some((builtin) => builtin.id === theme.id))
        throw new Error(
          `The theme ID ${theme.id} is reserved by a built-in theme. Pick another id.`,
        );
      if (
        !options?.replace &&
        themes.some((existing) => existing.id === theme.id)
      )
        throw new Error(
          `A theme with the ID ${theme.id} already exists. Pass replace to overwrite it, or pick another id.`,
        );
      await saveThemeFile({ ...theme, name: theme.name.trim() }, true);
      if (options?.apply) applySettings({ selectedTheme: theme.id });
      return theme.id;
    },
    installAppTheme: async (manifest, css, options) => {
      const id = (manifest as { id?: unknown } | null)?.id;
      if (!options?.replace && appThemes.some((existing) => existing.id === id))
        throw new Error(
          `An app theme with the ID ${String(id)} already exists. Pass replace to overwrite it, or pick another id.`,
        );
      const theme = await saveAppTheme(manifest, css);
      await reloadAppThemeList();
      if (options?.apply) applySettings({ appTheme: theme.id });
      return theme.id;
    },
    getAppCommands,
    getViews: () => {
      const { viewerOpen, searchOpen, settingsOpen, themeMakerOpen } = getViewValues();
      const { groups } = getEditorState();
      const tabs = groups.flatMap((group) => group.tabs);
      const hasTab = (match: (key: string) => boolean) => tabs.some(match);
      return {
        explorer: viewerOpen,
        search: searchOpen,
        settings: settingsOpen,
        themeMaker: themeMakerOpen,
        preview: hasTab((key) => key.startsWith(PREVIEW_PREFIX)),
        agents: isAgentsScreen(),
        ...Object.fromEntries(
          Object.entries(VIEW_TABS).map(([view, key]) => [
            view,
            hasTab((tab) => tab === key),
          ]),
        ),
        remote: settingsOpen && readRememberedSettingsCategory() === "remote",
      } as Record<PluginAppView, boolean>;
    },
    setView: (view, open) => {
      const { viewerOpen, searchOpen, settingsOpen, themeMakerOpen } = getViewValues();
      const { groups } = getEditorState();
      if (view === "agents") {
        const visible = isAgentsScreen();
        const next = open ?? !visible;
        if (next) openAgentsPanel();
        else if (visible) showEditor();
      } else if (view === "explorer") {
        const next = open ?? !viewerOpen;
        setViewerOpen(next);
        if (next) showEditor();
      } else if (view === "search") {
        const next = open ?? !searchOpen;
        setSearchOpen(next);
        if (next) showEditor();
      } else if (view === "settings") {
        setSettingsOpen((visible) => open ?? !visible);
        setThemeMakerOpen(false);
      } else if (view === "themeMaker") {
        const next = open ?? !themeMakerOpen;
        setThemeMakerOpen(next);
        setSettingsOpen(false);
        if (next) showEditor();
      } else if (view === "remote") {
        const visible = settingsOpen && readRememberedSettingsCategory() === "remote";
        if (open ?? !visible) openRemoteSettings();
        else if (visible) setSettingsOpen(false);
      } else {
        const matches = (key: string) =>
          view === "preview"
            ? key.startsWith(PREVIEW_PREFIX)
            : key === VIEW_TABS[view];
        const tabs = groups.flatMap((group) =>
          group.tabs.filter(matches).map((key) => ({ groupId: group.id, key })),
        );
        if (open ?? tabs.length === 0) {
          if (view === "preview") {
            const tab = tabs[0];
            if (tab) {
              setActiveTab(tab.groupId, tab.key);
              showEditor();
            } else openPreview();
          } else VIEW_OPENERS[view]();
        } else for (const tab of tabs) void closeTab(tab.groupId, tab.key);
      }
    },
    openWorkspace: (path) => openWorkspaceAtPath(path),
    openSettings: () => {
      setSettingsOpen(true);
      setThemeMakerOpen(false);
    },
    openGithub: openGithubPanel,
    openPlugins: openPluginPanel,
    openPreview: (url) => openPreview(url),
    openPluginPanel: openPluginView,
    openAgents: async (target) => {
      openAgentsPanel();
      if (!target) return;
      if (target.threadId && target.projectId) {
        await store.openThreadForProject(target.projectId, target.threadId);
        return;
      }
      if (target.projectId) await store.selectProject(target.projectId);
      if (!target.newChat) return;
      const projectId = target.projectId ?? store.getSnapshot().activeProjectId;
      if (!projectId) throw new Error("Open a project in Agents first.");
      const threadId = await store.createThreadFor(
        projectId,
        target.providerId,
      );
      if (!threadId)
        throw new Error(store.getSnapshot().error || "Could not start a chat.");
      if (target.prompt)
        store.setComposerSeed({
          threadId,
          text: target.prompt,
          autoSend: Boolean(target.send),
        });
      return threadId;
    },
    setTitle: (title) => {
      document.title = title;
      if (isTauri()) void getCurrentWindow().setTitle(title);
    },
    updateSettings: applySettings,
    setTheme: (id) => {
      if (!themes.some((theme) => theme.id === id)) return false;
      applySettings({ selectedTheme: id });
      return true;
    },
    refreshWorkspace: async () => {
      if (workspace) await refreshWorkspace(workspace);
    },
    openFile: async (path) => {
      const relativePath = normalizePluginPath(path);
      await openFile({
        path: relativePath,
        name: relativePath.split("/").at(-1) ?? relativePath,
        kind: "file",
      });
    },
    deleteFile: async (path) => {
      const relativePath = normalizePluginPath(path);
      const entry = files.find((file) => file.path === relativePath);
      if (!entry) throw new Error(`Workspace entry not found: ${relativePath}`);
      await deleteEntries([entry]);
    },
    renameFile: async (path, name) => {
      const relativePath = normalizePluginPath(path);
      const entry = files.find((file) => file.path === relativePath);
      if (!entry) throw new Error(`Workspace entry not found: ${relativePath}`);
      await renameEntry(entry, name);
    },
    saveFile,
    saveAll,
    formatFile,
    closeEditor: async (path) => {
      const target = path ? normalizePluginPath(path) : activeEditorPath();
      if (!target) return false;
      const { groups, activeGroupId } = getEditorState();
      const group =
        groups.find(
          (entry) => entry.id === activeGroupId && entry.tabs.includes(target),
        ) ?? groups.find((entry) => entry.tabs.includes(target));
      if (!group) return false;
      await closeTab(group.id, target);
      return true;
    },
    splitEditor: (direction) => {
      createSplitGroup(getEditorState().activeGroupId, {
        direction: direction === "down" ? "horizontal" : "vertical",
        after: true,
      });
    },
    getEditor: (path) =>
      getPluginEditor(path ? normalizePluginPath(path) : undefined),
    getEditorSnapshot: (path) =>
      getPluginEditorSnapshot(path ? normalizePluginPath(path) : undefined),
    getEditorContext: (path) =>
      getPluginEditorContext(path ? normalizePluginPath(path) : undefined),
    getLastActiveContext: () =>
      getPluginEditorContext(lastActiveEditorPath.current || undefined),
    setEditorLanguage: (path, languageId) => {
      const relativePath = normalizePluginPath(path);
      setPluginLanguageOverrides((current) => ({
        ...current,
        [relativePath]: languageId,
      }));
    },
    closePluginPanel: (id) => {
      const key = `${PLUGIN_VIEW_PREFIX}${id}`;
      const group = getEditorState().groups.find((entry) =>
        entry.tabs.includes(key),
      );
      if (group) void closeTab(group.id, key);
    },
    getWorkspaceFolders: () =>
      workspace
        ? [
            {
              path: workspace,
              name: basename(workspace) || workspace,
              index: 0,
            },
          ]
        : [],
    isWorkspaceTrusted: () => Boolean(workspace),
    getGitStatus: () =>
      workspace
        ? invoke("github_status", { root: workspace })
        : Promise.resolve(null),
    getGitBranch: async () => {
      const status = await (workspace
        ? invoke<{ branch?: string | null }>("github_status", {
            root: workspace,
          })
        : Promise.resolve(null));
      return status?.branch ? { name: status.branch } : null;
    },
    getGitDiff: (path, staged) =>
      workspace
        ? invoke<string>("github_diff", {
            root: workspace,
            path: path ?? null,
            staged: staged ?? false,
          })
        : Promise.resolve(""),
    setEditorText: (path, text) => {
      const relativePath = normalizePluginPath(path);
      const editor = editorViewForPath(relativePath);
      const model = editor?.getModel();
      if (model)
        editor?.executeEdits("plugin", [
          { range: model.getFullModelRange(), text },
        ]);
      else if (getEditorState().openFiles.some((file) => file.path === relativePath))
        updateFile(relativePath, text, true);
      else throw new Error(`No open editor matches ${relativePath}.`);
    },
    getTerminals: () =>
      terminals.map(({ id, title, cwd }) => ({ id, title, cwd })),
    openTerminal,
    writeTerminal: async (id, data) => invoke("terminal_write", { id, data }),
    resizeTerminal: async (id, cols, rows) =>
      invoke("terminal_resize", { id, cols, rows }),
    closeTerminal: async (id) => {
      const terminal = terminals.find((entry) => entry.id === id);
      if (!terminal) return;
      const group = getEditorState().groups.find((entry) =>
        entry.tabs.includes(terminal.key),
      );
      if (group) await closeTab(group.id, terminal.key);
    },
  });
  const emitEvent = pluginRuntime.emitEvent;
  useEffect(() => {
    pluginEmitRef.current = emitEvent;
  }, [emitEvent, pluginEmitRef]);

  useEffect(() => {
    emitEvent("workspace:changed", { path: workspace });
  }, [emitEvent, workspace]);
  useEffect(() => {
    const sync = () => {
      const openFiles = getEditorState().openFiles;
      const next = new Set(openFiles.map((file) => file.path));
      for (const path of next) {
        if (previousOpenPaths.current.has(path)) continue;
        const file = openFiles.find((entry) => entry.path === path);
        emitEvent("document:opened", {
          path,
          name: file?.name ?? path,
        });
      }
      for (const path of previousOpenPaths.current) {
        if (next.has(path)) continue;
        emitEvent("document:closed", { path });
      }
      previousOpenPaths.current = next;
    };
    sync();
    return subscribeEditor(sync);
  }, [emitEvent, getEditorState, subscribeEditor]);
  return {
    pluginRuntime,
    pluginLanguageOverrides,
    openPluginView,
    activeEditorPath,
    runMonacoAction,
    getPluginEditor,
    getPluginEditorSnapshot,
    getPluginEditorContext,
    editorLanguageForPath,
    normalizePluginPath,
    saveAll,
  };
}
