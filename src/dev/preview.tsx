import { StrictMode, Suspense, lazy } from 'react';
import type { ReactNode } from 'react';
import type { Root } from "react-dom/client";
import "../styles/pluginExtensions.css";
import "../styles/layout-overrides.css";
import "../styles/app-themes.css";
import "./preview.css";
import { APP_SETTINGS_VERSION, APP_THEMES, BUILTIN_THEMES, resolveInterfaceFont, themeCss } from "../lib/settings";
import { installTauriMock } from "./tauriMock";
import { AppProviders } from "../app/state/AppProviders";
import { PREVIEW_THEMES, previewSettings, previewThemes } from './fixtures/settings';
import type { PreviewThemeId } from './fixtures/settings';
import { PREVIEW_WORKSPACE } from "./fixtures/workspace";
import type { SettingsCategoryId } from "../lib/settingsIndex";
import RunDebugPanel from "../components/RunDebugPanel/RunDebugPanel";
import DebugConsole from "../components/DebugConsole/DebugConsole";
import DebugToolbar from "../components/DebugToolbar/DebugToolbar";

const SettingsPanel = lazy(() => import("../components/settings/SettingsPanel"));
const GithubPanel = lazy(() => import("../components/GithubPanel/GithubPanel"));
const IssuesPanel = lazy(() => import("../components/IssuesPanel/IssuesPanel"));
const PluginPanel = lazy(() => import("../components/PluginPanel/PluginPanel"));
const BuildWizard = lazy(() => import("../components/BuildWizard/BuildWizard"));
const DesktopAgentsWorkspace = lazy(() => import("../components/agents/DesktopAgentsWorkspace/DesktopAgentsWorkspace"));

const PREVIEW_SURFACES = ["settings", "github", "issues", "plugins", "agents", "build", "run-debug", "debug-console", "debug-toolbar", "app"] as const;
type Surface = (typeof PREVIEW_SURFACES)[number];

const noop = () => undefined;
const resolved = async () => undefined;
const resolvedNull = async () => null;

function isSurface(value: string): value is Surface {
  return (PREVIEW_SURFACES as readonly string[]).includes(value);
}

function surfaceNode(surface: Exclude<Surface, "app">, themeId: PreviewThemeId, initialCategory?: SettingsCategoryId): ReactNode {
  const settings = previewSettings(themeId);
  const { theme } = PREVIEW_THEMES[themeId];
  const themes = previewThemes();
  const customThemeIds = new Set(themes.filter((entry) => !BUILTIN_THEMES.includes(entry)).map((entry) => entry.id));
  switch (surface) {
    case "settings":
      return (
        <AppProviders>
          <SettingsPanel
            onClose={noop}
            initialCategory={initialCategory}
          />
        </AppProviders>
      );
    case "github":
      return (
        <section className="editor-pane relative isolate min-w-0 min-h-0 flex flex-col bg-app-canvas">
          <GithubPanel workspace={PREVIEW_WORKSPACE} />
        </section>
      );
    case "issues":
      return (
        <section className="editor-pane relative isolate min-w-0 min-h-0 flex flex-col bg-app-canvas">
          <IssuesPanel
            workspace={PREVIEW_WORKSPACE}
            onStartChat={noop}
            host={{ openExternalUrl: noop, cloneProject: resolvedNull, pickProjectFolder: true }}
          />
        </section>
      );
    case "plugins":
      return (
        <section className="editor-pane relative isolate min-w-0 min-h-0 flex flex-col bg-app-canvas">
          <PluginPanel
            plugins={[
              {
                id: "word-count",
                name: "Word Count",
                version: "1.2.0",
                description: "Shows the word count of the active file in the status bar.",
                main: "main.js",
                enabled: true,
                builtin: false,
                tags: ["editor"],
              },
              {
                id: "todo-tree",
                name: "TODO Tree",
                version: "0.4.1",
                description: "Lists TODO and FIXME comments across the workspace.",
                main: "main.js",
                enabled: false,
                builtin: false,
              },
            ]}
            pluginDirectory="/home/preview/.local/share/dev.arc.ide/plugins"
            availableBuiltins={[]}
            panels={[]}
            toolbarActions={[]}
            hiddenToolbarActionIds={[]}
            onSetToolbarActionHidden={noop}
            onInstallPlugin={resolved}
            onInstallBuiltin={resolved}
            onInstallMarketplace={resolved}
            onInstallTheme={resolved}
            installedThemeIds={[]}
            themes={themes}
            customThemeIds={customThemeIds}
            selectedThemeId={theme.id}
            onSelectTheme={noop}
            onDeleteTheme={resolved}
            onTogglePlugin={noop}
            onUninstallPlugin={resolved}
            onOpenPanel={noop}
            onReloadPlugins={noop}
            pluginsLoading={false}
          />
        </section>
      );
    case "agents":
      return (
        <section className="editor-pane relative isolate min-w-0 min-h-0 flex flex-col bg-app-canvas">
          <div className="agents-host active flex min-w-0 min-h-0 flex-1">
            <DesktopAgentsWorkspace
              visible
              editorWorkspace={PREVIEW_WORKSPACE}
              editorDirtyPaths={[]}
              confirmDirtyFiles={settings.agentConfirmDirtyFiles}
              onOpenProjectInEditor={noop}
              onRevealProject={noop}
              onSaveAllDirty={async () => true}
              enabledProviderIds={settings.agentEnabledProviderIds}
              sidebarWidth={settings.agentSidebarWidth}
              sidebarHidden={false}
              onSidebarWidthChange={noop}
              onSidebarHiddenChange={noop}
              openInEditor={settings.agentOpenInEditor}
              onOpenInEditorChange={noop}
              theme={theme}
              terminalSettings={settings}
              onOpenTerminal={noop}
            />
          </div>
        </section>
      );
    case "build":
      return (
        <section className="editor-pane relative isolate min-w-0 min-h-0 flex flex-col bg-app-canvas">
          <div className="builder-host active min-w-0 min-h-0 flex-1 flex">
            <BuildWizard onLaunch={noop} onCreateStarter={noop} />
          </div>
        </section>
      );
    case "run-debug":
      return (
        <section className="editor-pane relative isolate min-w-0 min-h-0 flex flex-col bg-app-canvas">
          <RunDebugPanel
            configs={[
              {
                id: "launch:0:Run app",
                name: "Run app",
                type: "node",
                runnable: true,
                resolved: {
                  name: "Run app",
                  type: "node",
                  request: "launch",
                  program: `${PREVIEW_WORKSPACE}/src/main.ts`,
                  args: [],
                  runtimeArgs: [],
                  cwd: PREVIEW_WORKSPACE,
                  env: {},
                },
              },
              {
                id: "launch:1:Missing target",
                name: "Missing target",
                type: "node",
                runnable: false,
                error: "Add a program or script.",
              },
              {
                id: "launch:2:Python app",
                name: "Python app",
                type: "python",
                runnable: false,
                missingPlugin: true,
              },
            ]}
            configsLoading={false}
            status="paused"
            frames={[
              {
                id: 1,
                name: "greet",
                source: `${PREVIEW_WORKSPACE}/src/greet.ts`,
                line: 2,
                column: 3,
              },
              {
                id: 2,
                name: "<module>",
                source: `${PREVIEW_WORKSPACE}/src/main.ts`,
                line: 4,
                column: 1,
              },
            ]}
            selectedFrameId={1}
            scopes={[
              { name: "Local", variablesReference: 1, expensive: false },
              { name: "Closure", variablesReference: 2, expensive: false },
              { name: "Global", variablesReference: 3, expensive: true },
            ]}
            variables={{
              1: [
                { name: "name", value: '"Arc"', type: "string", variablesReference: 0 },
                { name: "result", value: '"Hello, Arc"', type: "string", variablesReference: 0 },
              ],
              2: [
                { name: "greet", value: "f greet(name)", type: "function", variablesReference: 0 },
              ],
            }}
            expandedVariables={{ 1: true, 2: true }}
            breakpointRows={[
              {
                source: `${PREVIEW_WORKSPACE}/src/greet.ts`,
                relativePath: "src/greet.ts",
                line: 2,
              },
              {
                source: `${PREVIEW_WORKSPACE}/src/main.ts`,
                relativePath: "src/main.ts",
                line: 4,
              },
            ]}
            onRunConfig={noop}
            onDebugConfig={noop}
            onEditLaunchJson={noop}
            onRefreshConfigs={noop}
            onOpenBreakpoint={noop}
            onRemoveBreakpoint={noop}
            onSelectFrame={noop}
            onToggleVariable={noop}
          />
        </section>
      );
    case "debug-console":
      return (
        <section className="editor-pane relative isolate min-w-0 min-h-0 flex flex-col bg-app-canvas">
          <DebugConsole
            status="paused"
            output={[
              { seq: 1, category: "console", text: "> 2 + 2" },
              { seq: 2, category: "console", text: "4" },
              { seq: 3, category: "stdout", text: "Starting dev server..." },
              { seq: 4, category: "stderr", text: "Warning: sample stderr output" },
            ]}
            onEvaluate={resolved}
            onClear={noop}
          />
        </section>
      );
    case "debug-toolbar":
      return (
        <>
          <section className="editor-pane relative isolate min-w-0 min-h-0 flex flex-col bg-app-canvas" />
          <DebugToolbar
            status="paused"
            x={-1}
            y={-1}
            onContinueOrPause={noop}
            onStepOver={noop}
            onStepInto={noop}
            onStepOut={noop}
            onRestart={noop}
            onStop={noop}
            onCommitPosition={noop}
          />
        </>
      );
  }
}

function seedAppStorage(themeId: PreviewThemeId) {
  const settings = previewSettings(themeId);
  try {
    localStorage.setItem("arc.settings", JSON.stringify({ ...settings, version: APP_SETTINGS_VERSION }));
    localStorage.setItem("arc.lastWorkspace", PREVIEW_WORKSPACE);
  } catch {
    return;
  }
}

export async function renderPreview(root: Root, params: URLSearchParams): Promise<void> {
  installTauriMock();
  document.documentElement.classList.add("arc-preview");
  const requested = params.get("preview") ?? "";
  const surface: Surface = isSurface(requested) ? requested : "app";
  const themeParam = params.get("theme") ?? "modern";
  const themeId: PreviewThemeId = themeParam in PREVIEW_THEMES ? (themeParam as PreviewThemeId) : "modern";
  const requestedCategory = params.get("category");
  const initialCategory: SettingsCategoryId | undefined =
    requestedCategory &&
    [
      "appearance",
      "effects",
      "editor",
      "terminal",
      "ai",
      "tools",
      "speech",
      "general",
      "remote",
      "notifications",
      "updates",
    ].includes(requestedCategory)
      ? (requestedCategory as SettingsCategoryId)
      : undefined;
  const width = Number(params.get("width"));
  if (Number.isFinite(width) && width > 0) document.documentElement.style.setProperty("--preview-width", `${width}px`);

  seedAppStorage(themeId);
  if (surface === "app") {
    const { default: App } = await import("../App");
    root.render(
      <StrictMode>
        <App />
      </StrictMode>,
    );
    return;
  }

  const settings = previewSettings(themeId);
  const { theme } = PREVIEW_THEMES[themeId];
  const appTheme = APP_THEMES.find((entry) => entry.id === settings.appTheme) ?? APP_THEMES[0];
  root.render(
    <StrictMode>
      <style>{themeCss(theme, settings)}</style>
      <main
        className={`app-shell app-theme-${appTheme.id} titlebar-off arc-preview-shell`}
        data-preview-surface={surface}
        style={{ fontFamily: resolveInterfaceFont(settings) }}
      >
        <Suspense fallback={null}>{surfaceNode(surface, themeId, initialCategory)}</Suspense>
      </main>
    </StrictMode>,
  );
}
