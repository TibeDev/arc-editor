import { lazy, Suspense } from "react";
import { PluginViewHost } from "../../PluginViewHost";
import { useAppStores, useActiveTheme, useEditor, usePreferences, useShell, useWorkspace } from "../../state/AppProviders";
import { usePluginHostContext } from "../../state/PluginProvider";
import { useDebugContext } from "../../state/DebugProvider";

const GithubPanel = lazy(() => import("../../../components/GithubPanel/GithubPanel"));
const IssuesPanel = lazy(() =>
  import("../../../components/agents/DesktopAgentsWorkspace/DesktopAgentsWorkspace").then((module) => ({
    default: module.DesktopIssuesPanel,
  })),
);
const PluginPanel = lazy(() => import("../../../components/PluginPanel/PluginPanel"));
const BuildWizard = lazy(() => import("../../../components/BuildWizard/BuildWizard"));
const AgentsWorkspace = lazy(
  () => import("../../../components/agents/DesktopAgentsWorkspace/DesktopAgentsWorkspace"),
);
const RunDebugPanel = lazy(() => import("../../../components/RunDebugPanel/RunDebugPanel"));
const DebugConsole = lazy(() => import("../../../components/DebugConsole/DebugConsole"));

export function GithubTab() {
  const workspace = useWorkspace((state) => state.workspace);
  return (
    <Suspense fallback={<div className="editor-empty" />}>
      <GithubPanel workspace={workspace} />
    </Suspense>
  );
}

export function IssuesTab() {
  const workspace = useWorkspace((state) => state.workspace);
  const { orchestrator } = useAppStores();
  return (
    <Suspense fallback={<div className="editor-empty" />}>
      <IssuesPanel
        workspace={workspace}
        onStartChat={orchestrator.startIssueChat}
      />
    </Suspense>
  );
}

export function PluginTab() {
  const { preferences, shell } = useAppStores();
  const settings = usePreferences((state) => state.settings);
  const themes = usePreferences((state) => state.themes);
  const customThemeIds = usePreferences((state) => state.customThemeIds);
  const hiddenPluginActionIds = useShell(
    (state) => state.hiddenPluginActionIds,
  );
  const pluginHost = usePluginHostContext();
  const { pluginRuntime, openPluginView } = pluginHost;
  const updateSettings = preferences.updateSettings;
  return (
    <Suspense fallback={<div className="editor-empty" />}>
      <PluginPanel
        plugins={pluginRuntime.plugins}
        pluginDirectory={pluginRuntime.pluginDirectory}
        availableBuiltins={pluginRuntime.availableBuiltins}
        panels={pluginRuntime.panels}
        toolbarActions={[
          ...pluginRuntime.actions,
          ...pluginRuntime.toolbarGroups.flatMap((group) => group.items),
        ]}
        hiddenToolbarActionIds={hiddenPluginActionIds}
        onSetToolbarActionHidden={(id, hidden) => {
          shell.setPluginActionHidden(id, hidden);
        }}
        onInstallPlugin={pluginRuntime.importFromArchive}
        onInstallBuiltin={pluginRuntime.installBuiltin}
        onInstallMarketplace={pluginRuntime.installFromMarketplace}
        onInstallTheme={preferences.installMarketplaceTheme}
        installedThemeIds={themes.map((theme) => theme.id)}
        themes={themes}
        customThemeIds={customThemeIds}
        selectedThemeId={settings.selectedTheme}
        onSelectTheme={(id) => updateSettings({ selectedTheme: id })}
        onDeleteTheme={(id) => preferences.deleteTheme(id)}
        onTogglePlugin={(id, enabled) =>
          void pluginRuntime.setEnabled(id, enabled)
        }
        onUninstallPlugin={pluginRuntime.uninstall}
        onOpenPanel={openPluginView}
        onReloadPlugins={pluginRuntime.reloadPlugins}
        pluginsLoading={pluginRuntime.pluginsLoading}
      />
    </Suspense>
  );
}


export function BuildTab() {
  const { orchestrator, preferences } = useAppStores();
  const builderInitialTarget = useShell((state) => state.builderInitialTarget);
  const builderIntentKey = useShell((state) => state.builderIntentKey);
  return (
    <Suspense fallback={<div className="editor-empty" />}>
      <BuildWizard
        key={builderIntentKey}
        initialTarget={builderInitialTarget}
        onLaunch={orchestrator.launchBuilderAgent}
        onCreateStarter={async (answers) => {
          await preferences.createAppTheme(answers);
        }}
      />
    </Suspense>
  );
}

export function AgentsTab({ visible }: { visible: boolean }) {
  const stores = useAppStores();
  const { editor, preferences, terminals, orchestrator } = stores;
  const settings = usePreferences((state) => state.settings);
  const editorState = useEditor((state) => state);
  const workspacePath = useWorkspace((state) => state.workspace);
  const theme = useActiveTheme();
  const updateSettings = preferences.updateSettings;
  return (
    <Suspense fallback={<div className="editor-empty" />}>
      <AgentsWorkspace
        visible={visible}
        editorWorkspace={workspacePath}
        editorDirtyPaths={editorState.openFiles
          .filter((file) => file.dirty)
          .map((file) => file.path)}
        confirmDirtyFiles={settings.agentConfirmDirtyFiles}
        onOpenProjectInEditor={(path) =>
          void orchestrator.openWorkspaceAtPath(path)
        }
        onRevealProject={(path) => {
          void import("../../../lib/openFolder")
            .then((module) => module.openFolder(path))
            .catch(() => undefined);
        }}
        onSaveAllDirty={() => editor.saveDirtyRef.current()}
        enabledProviderIds={settings.agentEnabledProviderIds}
        hiddenModelIds={settings.agentHiddenModelIds}
        sidebarWidth={settings.agentSidebarWidth}
        sidebarHidden={settings.agentSidebarHidden}
        onSidebarWidthChange={(width) =>
          updateSettings({ agentSidebarWidth: width })
        }
        onSidebarHiddenChange={(hidden) =>
          updateSettings({ agentSidebarHidden: hidden })
        }
        openInEditor={settings.agentOpenInEditor}
        onOpenInEditorChange={(value) =>
          updateSettings({ agentOpenInEditor: value })
        }
        theme={theme}
        terminalSettings={settings}
        onOpenTerminal={terminals.openProjectTerminal}
      />
    </Suspense>
  );
}

export function RunDebugTab() {
  const { debug } = useDebugContext();
  return (
    <Suspense fallback={<div className="editor-empty" />}>
      <RunDebugPanel
        configs={debug.configs}
        launchError={debug.launchError}
        configsLoading={debug.configsLoading}
        status={debug.status}
        frames={debug.frames}
        selectedFrameId={debug.selectedFrameId}
        scopes={debug.scopes}
        variables={debug.variables}
        expandedVariables={debug.expandedVariables}
        breakpointRows={debug.breakpointRows}
        onRunConfig={debug.runConfig}
        onDebugConfig={debug.debugConfig}
        onEditLaunchJson={() => void debug.editLaunchConfig()}
        onRefreshConfigs={() => void debug.refreshConfigs()}
        onOpenBreakpoint={(source, line) =>
          void debug.openBreakpoint(source, line)
        }
        onRemoveBreakpoint={debug.toggleBreakpointSource}
        onSelectFrame={debug.selectFrame}
        onToggleVariable={(reference) => void debug.expandVariable(reference)}
      />
    </Suspense>
  );
}

export function DebugConsoleTab() {
  const { debug } = useDebugContext();
  return (
    <Suspense fallback={<div className="editor-empty" />}>
      <DebugConsole
        output={debug.output}
        status={debug.status}
        onEvaluate={debug.evaluate}
        onClear={debug.clearOutput}
      />
    </Suspense>
  );
}

export function PluginViewTab({ panelId }: { panelId: string }) {
  const { pluginRuntime } = usePluginHostContext();
  const panel = pluginRuntime.panels.find((entry) => entry.id === panelId);
  if (!panel) return null;
  return <PluginViewHost panel={panel} />;
}

