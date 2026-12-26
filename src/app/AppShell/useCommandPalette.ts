import type { Dispatch, SetStateAction } from "react";
import type {
  PluginCommand,
  PluginCommandDefinition,
  PluginPanelContribution,
} from "../../lib/pluginRuntime";
import type { GroupId } from "../../lib/splitLayout";
import type { EditorGroup } from "../types";
import { useAppStores, useShell } from "../state/AppProviders";

export function useCommandPalette({
  openWorkspace,
  startCreating,
  openTerminal,
  setSettingsOpen,
  openAgentsPanel,
  openPluginPanel,
  openBuilderPanel,
  openGithubPanel,
  openIssuesPanel,
  openRemoteSettings,
  openPreview,
  activeEditorPath,
  saveFile,
  formatFile,
  setViewerOpen,
  runMonacoAction,
  workspaceSymbols,
  saveAll,
  groups,
  activeGroupId,
  closeTab,
  createSplitGroup,
  setThemeMakerOpen,
  setSearchOpen,
  openPluginView,
  pluginCommands,
  pluginPanels,
  setMessage,
  runActiveFile,
  debugActiveFile,
  openRunDebugPanel,
  openDebugConsole,
  toggleBreakpoint,
  stopDebugging,
  restartDebugging,
}: {
  openWorkspace: () => Promise<void>;
  startCreating: (kind: "file" | "folder") => void;
  openTerminal: () => void;
  setSettingsOpen: Dispatch<SetStateAction<boolean>>;
  openAgentsPanel: () => void;
  openPluginPanel: () => void;
  openBuilderPanel: () => void;
  openGithubPanel: () => void;
  openIssuesPanel: () => void;
  openRemoteSettings: () => void;
  openPreview: (url?: string) => void;
  activeEditorPath: () => string | undefined;
  saveFile: (path: string) => Promise<boolean>;
  formatFile: (path: string) => Promise<void>;
  setViewerOpen: Dispatch<SetStateAction<boolean>>;
  runMonacoAction: (actionId: string) => void;
  workspaceSymbols: () => void | Promise<void>;
  saveAll: () => Promise<number>;
  groups: EditorGroup[];
  activeGroupId: GroupId;
  closeTab: (groupId: GroupId, path: string) => Promise<void>;
  createSplitGroup: (
    targetId: GroupId,
    placement: { direction: "vertical" | "horizontal"; after: boolean },
  ) => GroupId;
  setThemeMakerOpen: Dispatch<SetStateAction<boolean>>;
  setSearchOpen: Dispatch<SetStateAction<boolean>>;
  openPluginView: (id: string) => void;
  pluginCommands: PluginCommand[];
  pluginPanels: PluginPanelContribution[];
  setMessage: (update: string | ((current: string) => string)) => void;
  runActiveFile: () => void;
  debugActiveFile: () => void;
  openRunDebugPanel: () => void;
  openDebugConsole: () => void;
  toggleBreakpoint: () => void;
  stopDebugging: () => void;
  restartDebugging: () => void;
}) {
  const { shell } = useAppStores();
  const showEditor = () => shell.setScreen("editor");
  const commandPaletteOpen = useShell((state) => state.commandPaletteOpen);
  const commandQuery = useShell((state) => state.commandQuery);
  const setCommandPaletteOpen: Dispatch<SetStateAction<boolean>> = (update) =>
    shell.setState({
      commandPaletteOpen:
        typeof update === "function"
          ? update(shell.getState().commandPaletteOpen)
          : update,
    });
  const setCommandQuery: Dispatch<SetStateAction<string>> = (update) =>
    shell.setState({
      commandQuery:
        typeof update === "function"
          ? update(shell.getState().commandQuery)
          : update,
    });

  const appCommands: PluginCommandDefinition[] = [
    { id: "open-folder", title: "Open Folder", run: () => openWorkspace() },
    { id: "new-file", title: "New File", run: () => startCreating("file") },
    {
      id: "new-folder",
      title: "New Folder",
      run: () => startCreating("folder"),
    },
    {
      id: "new-terminal",
      title: "New Terminal",
      run: () => {
        openTerminal();
      },
    },
    {
      id: "open-settings",
      title: "Open Settings",
      run: () => setSettingsOpen(true),
    },
    { id: "open-agents", title: "Open Agents", run: openAgentsPanel },
    { id: "open-plugins", title: "Open Plugins", run: openPluginPanel },
    {
      id: "open-builder",
      title: "Create Plugin or Theme",
      run: openBuilderPanel,
    },
    { id: "open-github", title: "Open Git", run: openGithubPanel },
    { id: "open-issues", title: "Open Issues", run: openIssuesPanel },
    {
      id: "open-remote",
      title: "Open Remote Settings",
      run: openRemoteSettings,
    },
    {
      id: "open-preview",
      title: "Open Browser",
      description: "Preview a dev server or workspace HTML",
      run: () => openPreview(),
    },
    {
      id: "save-file",
      title: "Save Active File",
      run: async () => {
        const path = activeEditorPath();
        if (path) await saveFile(path);
      },
    },
    {
      id: "format-file",
      title: "Format Active File",
      run: async () => {
        const path = activeEditorPath();
        if (path) await formatFile(path);
      },
    },
    {
      id: "toggle-file-explorer",
      title: "Toggle File Viewer",
      run: () => {
        showEditor();
        setViewerOpen((visible) => !visible);
      },
    },
    {
      id: "plugin-go-to-definition",
      title: "Go to Definition",
      run: () => {
        showEditor();
        runMonacoAction("editor.action.revealDefinition");
      },
    },
    {
      id: "plugin-find-references",
      title: "Find References",
      run: () => {
        showEditor();
        runMonacoAction("editor.action.referenceSearch.trigger");
      },
    },
    {
      id: "plugin-rename-symbol",
      title: "Rename Symbol",
      run: () => {
        showEditor();
        runMonacoAction("editor.action.rename");
      },
    },
    {
      id: "plugin-document-symbols",
      title: "Go to Document Symbol",
      run: () => {
        showEditor();
        runMonacoAction("editor.action.quickOutline");
      },
    },
    {
      id: "plugin-workspace-symbols",
      title: "Go to Workspace Symbol",
      run: () => {
        showEditor();
        void workspaceSymbols();
      },
    },
    {
      id: "plugin-code-actions",
      title: "Show Code Actions",
      run: () => {
        showEditor();
        runMonacoAction("editor.action.quickFix");
      },
    },
    {
      id: "plugin-signature-help",
      title: "Show Signature Help",
      run: () => {
        showEditor();
        runMonacoAction("editor.action.triggerParameterHints");
      },
    },
    {
      id: "save-all",
      title: "Save All Files",
      run: async () => {
        await saveAll();
      },
    },
    {
      id: "close-active-tab",
      title: "Close Active Tab",
      run: async () => {
        const group = groups.find((entry) => entry.id === activeGroupId);
        if (group?.activePath) await closeTab(group.id, group.activePath);
      },
    },
    {
      id: "toggle-search",
      title: "Toggle Search",
      run: () => {
        showEditor();
        setSearchOpen((visible) => !visible);
      },
    },
    {
      id: "split-editor-right",
      title: "Split Editor Right",
      run: () => {
        showEditor();
        createSplitGroup(activeGroupId, { direction: "vertical", after: true });
      },
    },
    {
      id: "split-editor-down",
      title: "Split Editor Down",
      run: () => {
        showEditor();
        createSplitGroup(activeGroupId, {
          direction: "horizontal",
          after: true,
        });
      },
    },
    {
      id: "open-theme-maker",
      title: "Open Theme Maker",
      run: () => {
        showEditor();
        setSettingsOpen(false);
        setThemeMakerOpen(true);
      },
    },
    {
      id: "run-active-file",
      title: "Run Active File",
      run: () => {
        showEditor();
        runActiveFile();
      },
    },
    {
      id: "debug-active-file",
      title: "Debug Active File",
      run: () => {
        showEditor();
        debugActiveFile();
      },
    },
    { id: "open-run-debug", title: "Open Run & Debug", run: () => { showEditor(); openRunDebugPanel(); } },
    { id: "open-debug-console", title: "Open Debug Console", run: () => { showEditor(); openDebugConsole(); } },
    { id: "toggle-breakpoint", title: "Toggle Breakpoint", run: toggleBreakpoint },
    { id: "stop-debugging", title: "Stop Debugging", run: stopDebugging },
    { id: "restart-debugging", title: "Restart Debugging", run: restartDebugging },
  ];
  const normalizedCommandQuery = commandQuery.toLowerCase();
  const commandItems: PluginCommand[] = commandPaletteOpen
    ? [
        ...appCommands.map((command) => ({
          ...command,
          pluginId: "arc",
          pluginName: "Arc",
        })),
        ...pluginCommands,
        ...pluginPanels.map((panel) => ({
          id: `open-panel:${panel.id}`,
          title: `Open ${panel.title}`,
          description: `Plugin panel from ${panel.pluginName}`,
          pluginId: panel.pluginId,
          pluginName: panel.pluginName,
          run: () => openPluginView(panel.id),
        })),
      ].filter((command) =>
        `${command.title} ${command.description ?? ""} ${command.pluginName}`
          .toLowerCase()
          .includes(normalizedCommandQuery),
      )
    : [];
  const runPaletteCommand = async (command: PluginCommand) => {
    setCommandPaletteOpen(false);
    try {
      await command.run();
    } catch (error) {
      setMessage(`Command ${command.title} failed: ${String(error)}`);
    }
  };

  return {
    appCommands,
    commandPaletteOpen,
    setCommandPaletteOpen,
    commandQuery,
    setCommandQuery,
    commandItems,
    runPaletteCommand,
  };
}
