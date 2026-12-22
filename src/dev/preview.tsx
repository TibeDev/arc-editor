import { StrictMode, Suspense, lazy } from 'react';
import type { ReactNode } from 'react';
import type { Root } from "react-dom/client";
import "../styles/pluginExtensions.css";
import "../styles/layout-overrides.css";
import "../styles/app-themes.css";
import "./preview.css";
import { APP_SETTINGS_VERSION, APP_THEMES, BUILTIN_THEMES, resolveInterfaceFont, themeCss } from "../lib/settings";
import { installTauriMock } from "./tauriMock";
import { PREVIEW_THEMES, previewSettings, previewThemes } from './fixtures/settings';
import type { PreviewThemeId } from './fixtures/settings';
import { PREVIEW_WORKSPACE } from "./fixtures/workspace";
import RunDebugPanel from "../components/RunDebugPanel";
import DebugConsole from "../components/DebugConsole";
import DebugToolbar from "../components/DebugToolbar";

const SettingsPanel = lazy(() => import("../components/SettingsPanel"));
const GithubPanel = lazy(() => import("../components/GithubPanel"));
const IssuesPanel = lazy(() => import("../components/IssuesPanel"));
const PluginPanel = lazy(() => import("../components/PluginPanel"));
const BuildWizard = lazy(() => import("../components/BuildWizard"));
const RemotePanel = lazy(() => import("../components/RemotePanel"));
const DesktopAgentsWorkspace = lazy(() => import("../components/agents/DesktopAgentsWorkspace"));

const PREVIEW_SURFACES = ["settings", "github", "issues", "plugins", "agents", "build", "remote-panel", "run-debug", "debug-console", "debug-toolbar", "app"] as const;
type Surface = (typeof PREVIEW_SURFACES)[number];

const noop = () => undefined;
const resolved = async () => undefined;
const resolvedNull = async () => null;

function isSurface(value: string): value is Surface {
  return (PREVIEW_SURFACES as readonly string[]).includes(value);
}

function surfaceNode(surface: Exclude<Surface, "app">, themeId: PreviewThemeId): ReactNode {
  const settings = previewSettings(themeId);
  const { theme } = PREVIEW_THEMES[themeId];
  const themes = previewThemes();
  const customThemeIds = new Set(themes.filter((entry) => !BUILTIN_THEMES.includes(entry)).map((entry) => entry.id));
  switch (surface) {
    case "settings":
      return (
        <SettingsPanel
          settings={settings}
          themes={themes}
          appThemes={APP_THEMES}
          onChange={noop}
          onClose={noop}
          onOpenThemeMaker={noop}
          onOpenAppThemeBuilder={noop}
          onOpenAppThemesFolder={noop}
          customThemeIds={customThemeIds}
          customAppThemeIds={new Set()}
          onDeleteTheme={noop}
          onDeleteAppTheme={noop}
          onRefreshThemes={async () => undefined}
          appVersion="0.0.0-preview"
          updateAvailable={null}
          updateChecking={false}
          updateInstalling={false}
          updateProgress={{ downloaded: 0, total: null }}
          updateError=""
          onCheckForUpdates={noop}
          onInstallUpdate={noop}
        />
      );
    case "github":
      return (
        <section className="editor-pane">
          <GithubPanel workspace={PREVIEW_WORKSPACE} />
        </section>
      );
    case "issues":
      return (
        <section className="editor-pane">
          <IssuesPanel
            workspace={PREVIEW_WORKSPACE}
            onStartChat={noop}
            host={{ openExternalUrl: noop, cloneProject: resolvedNull, pickProjectFolder: true }}
          />
        </section>
      );
    case "plugins":
      return (
        <section className="editor-pane">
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
        <section className="editor-pane">
          <div className="agents-host active">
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
        <section className="editor-pane">
          <div className="builder-host active">
            <BuildWizard onLaunch={noop} onCreateStarter={noop} />
          </div>
        </section>
      );
    case "remote-panel":
      return (
        <section className="editor-pane">
          <RemotePanel />
        </section>
      );
    case "run-debug":
      return (
        <section className="editor-pane">
          <RunDebugPanel
            configs={[
              {
                id: "auto:file:src/main.ts",
                name: "Debug main.ts",
                source: "auto",
                type: "node",
                runnable: true,
                resolved: {
                  name: "Debug main.ts",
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
                id: "auto:script:dev",
                name: "Debug npm dev",
                source: "auto",
                type: "node",
                runnable: true,
                resolved: {
                  name: "Debug npm dev",
                  type: "node",
                  request: "launch",
                  script: "dev",
                  packageManager: "npm",
                  args: [],
                  runtimeArgs: [],
                  cwd: PREVIEW_WORKSPACE,
                  env: {},
                },
              },
              {
                id: "launch:0:Run app",
                name: "Run app",
                source: "launch",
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
                source: "launch",
                type: "node",
                runnable: false,
                error: "Add a program or script.",
              },
              {
                id: "launch:2:Python app",
                name: "Python app",
                source: "launch",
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
        <section className="editor-pane">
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
          <section className="editor-pane" />
          <DebugToolbar
            status="paused"
            pausedReason="breakpoint"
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
  const width = Number(params.get("width"));
  if (Number.isFinite(width) && width > 0) document.documentElement.style.setProperty("--preview-width", `${width}px`);

  if (surface === "app") {
    seedAppStorage(themeId);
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
        <Suspense fallback={null}>{surfaceNode(surface, themeId)}</Suspense>
      </main>
    </StrictMode>,
  );
}
