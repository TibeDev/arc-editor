import { isTauri } from "@tauri-apps/api/core";
import {
  exists,
  mkdir,
  readTextFile,
  writeTextFile,
} from "@tauri-apps/plugin-fs";
import { useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from "react";
import type {
  PluginDebugAdapterContribution,
  PluginDebugAdapterDescriptor,
} from "../../lib/pluginRuntime";
import type { AppSettings } from "../../lib/settings";
import { basename } from "../../lib/paths";
import type { DiskFile } from "../../lib/files";
import {
  breakpointLinesForFile,
  deserializeBreakpoints,
  serializeBreakpoints,
  toggleBreakpoint as toggleBreakpointMap,
} from "../../lib/debug/breakpoints";
import type { BreakpointsMap } from "../../lib/debug/breakpoints";
import {
  debugApi,
  onDebugBreakpoints,
  onDebugOutput,
  onDebugPaused,
  onDebugResumed,
  onDebugState,
} from "../../lib/debug/commands";
import {
  absoluteFilePath,
  buildAutoConfigs,
  LAUNCH_JSON_TEMPLATE,
  parseLaunchJson,
  relativeFilePath,
  resolveLaunchConfiguration,
  runCommandForConfiguration,
} from "../../lib/debug/launchConfig";
import type {
  DebugConfigView,
  LaunchConfigRow,
  LaunchConfiguration,
  LaunchVariableContext,
} from "../../lib/debug/launchConfig";
import {
  activeFileRunCommand,
  buildRunItems,
  detectPackageManager,
  isRunnableFile,
  parsePackageManifest,
  scriptRunCommand,
} from "../../lib/debug/run";
import type {
  PackageManager,
  PackageManifest,
  RunItem,
} from "../../lib/debug/run";
import {
  debugReducer,
  initialDebugState,
  isSessionActive,
  selectedScopes,
} from "../../lib/debug/store";
import type { DebugSessionState } from "../../lib/debug/store";
import type {
  DebugClientRequest,
  DebugOutputEvent,
  DebugPausedEvent,
  DebugResponse,
  DebugResumedEvent,
  DebugBreakpointsEvent,
  DebugStartRequest,
  DebugStateEvent,
} from "../../lib/debug/types";
import { DEBUG_CONSOLE_TAB_KEY } from "../constants";

type LaunchState = {
  exists: boolean;
  configurations: LaunchConfigRow[];
  error?: string;
  loaded: boolean;
};

export function useDebugController({
  workspace,
  activeFile,
  settings,
  debugAdapters,
  showTab,
  openTerminal,
  openFile,
  revealLine,
  setMessage,
}: {
  workspace: string;
  activeFile?: string;
  settings: AppSettings;
  debugAdapters: PluginDebugAdapterContribution[];
  showTab: (key: string) => void;
  openTerminal: (command?: string, title?: string, cwd?: string) => string | null;
  openFile: (file: DiskFile) => Promise<void>;
  revealLine: (relativePath: string, line: number) => void;
  setMessage: (message: string) => void;
}) {
  const [session, dispatch] = useReducer(debugReducer, initialDebugState);
  const sessionRef = useRef<DebugSessionState>(session);
  const activeSessionIdRef = useRef<string | null>(null);
  const debugCounterRef = useRef(0);
  const [breakpoints, setBreakpoints] = useState<BreakpointsMap>({});
  const breakpointsRef = useRef<BreakpointsMap>({});
  const breakpointsTouchedRef = useRef(false);
  const loadedWorkspaceRef = useRef("");
  const saveTimerRef = useRef<number | null>(null);
  const pendingSaveRef = useRef<{ workspace: string; breakpoints: BreakpointsMap } | null>(null);
  const [packageInfo, setPackageInfo] = useState<{
    manifest: PackageManifest;
    packageManager: PackageManager;
  }>({ manifest: { scripts: [] }, packageManager: "npm" });
  const [launchState, setLaunchState] = useState<LaunchState>({
    exists: false,
    configurations: [],
    loaded: false,
  });
  const [configsLoading, setConfigsLoading] = useState(false);
  const configGenerationRef = useRef(0);
  const settingsRef = useRef(settings);
  const workspaceRef = useRef(workspace);
  const activeFileRef = useRef(activeFile);
  const showTabRef = useRef(showTab);
  const openTerminalRef = useRef(openTerminal);
  const openFileRef = useRef(openFile);
  const revealLineRef = useRef(revealLine);
  const setMessageRef = useRef(setMessage);
  const debugAdaptersRef = useRef(debugAdapters);

  useLayoutEffect(() => {
    sessionRef.current = session;
    settingsRef.current = settings;
    workspaceRef.current = workspace;
    activeFileRef.current = activeFile;
    showTabRef.current = showTab;
    openTerminalRef.current = openTerminal;
    openFileRef.current = openFile;
    revealLineRef.current = revealLine;
    setMessageRef.current = setMessage;
    debugAdaptersRef.current = debugAdapters;
  });

  const flushBreakpointSave = useCallback(() => {
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    const pending = pendingSaveRef.current;
    pendingSaveRef.current = null;
    if (!pending || !pending.workspace) return;
    void debugApi
      .saveBreakpoints(pending.workspace, serializeBreakpoints(pending.breakpoints))
      .catch((error: unknown) => {
        setMessageRef.current(`Could not save breakpoints: ${String(error)}`);
      });
  }, []);

  const scheduleBreakpointSave = useCallback(
    (next: BreakpointsMap) => {
      const currentWorkspace = workspaceRef.current;
      if (!currentWorkspace || !isTauri()) return;
      pendingSaveRef.current = { workspace: currentWorkspace, breakpoints: next };
      if (saveTimerRef.current !== null) window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = window.setTimeout(() => {
        const pending = pendingSaveRef.current;
        pendingSaveRef.current = null;
        saveTimerRef.current = null;
        if (!pending || !pending.workspace) return;
        void debugApi
          .saveBreakpoints(pending.workspace, serializeBreakpoints(pending.breakpoints))
          .catch((error: unknown) => {
            setMessageRef.current(`Could not save breakpoints: ${String(error)}`);
          });
      }, 300);
    },
    [],
  );

  useEffect(() => {
    flushBreakpointSave();
    breakpointsTouchedRef.current = false;
    let cancelled = false;
    if (!workspace) {
      loadedWorkspaceRef.current = "";
      breakpointsRef.current = {};
      // eslint-disable-next-line react/set-state-in-effect -- Clears breakpoints when the workspace closes.
      setBreakpoints({});
      return;
    }
    const previous = loadedWorkspaceRef.current;
    if (previous !== workspace) {
      loadedWorkspaceRef.current = "";
      breakpointsRef.current = {};
      setBreakpoints({});
    }
    void debugApi
      .loadBreakpoints(workspace)
      .then((entries) => {
        if (cancelled || workspaceRef.current !== workspace) return;
        const loaded = deserializeBreakpoints(entries);
        const next = breakpointsTouchedRef.current
          ? { ...loaded, ...breakpointsRef.current }
          : loaded;
        breakpointsRef.current = next;
        setBreakpoints(next);
        loadedWorkspaceRef.current = workspace;
      })
      .catch((error: unknown) => {
        if (cancelled || workspaceRef.current !== workspace) return;
        setMessageRef.current(`Could not load breakpoints: ${String(error)}`);
        loadedWorkspaceRef.current = workspace;
      });
    return () => {
      cancelled = true;
    };
  }, [workspace, flushBreakpointSave]);

  useEffect(() => () => flushBreakpointSave(), [flushBreakpointSave]);

  const refreshConfigs = useCallback(async () => {
    const currentWorkspace = workspaceRef.current;
    const generation = ++configGenerationRef.current;
    if (!currentWorkspace) {
      setPackageInfo({ manifest: { scripts: [] }, packageManager: "npm" });
      setLaunchState({ exists: false, configurations: [], loaded: true });
      return;
    }
    if (!isTauri()) {
      setPackageInfo({ manifest: { scripts: [] }, packageManager: "npm" });
      setLaunchState({ exists: false, configurations: [], loaded: true });
      return;
    }
    setConfigsLoading(true);
    try {
      const base = currentWorkspace.replace(/[\\/]+$/, "");
      const manifestText = await readTextFile(`${base}/package.json`).catch(() => null);
      const lockfiles = await Promise.all([
        exists(`${base}/pnpm-lock.yaml`).catch(() => false),
        exists(`${base}/yarn.lock`).catch(() => false),
        exists(`${base}/bun.lock`).catch(() => false),
        exists(`${base}/bun.lockb`).catch(() => false),
      ]);
      const names: string[] = [];
      if (lockfiles[0]) names.push("pnpm-lock.yaml");
      if (lockfiles[1]) names.push("yarn.lock");
      if (lockfiles[2]) names.push("bun.lock");
      if (lockfiles[3]) names.push("bun.lockb");
      const manifest = parsePackageManifest(manifestText);
      const packageManager = detectPackageManager(names);
      const launchPath = `${base}/.arc/launch.json`;
      const hasLaunch = await exists(launchPath).catch(() => false);
      const nextLaunch: LaunchState = {
        exists: hasLaunch,
        configurations: [],
        loaded: true,
      };
      if (hasLaunch) {
        try {
          const text = await readTextFile(launchPath);
          const parsed = parseLaunchJson(text);
          if (parsed.ok) {
            nextLaunch.configurations = parsed.configurations;
          } else {
            nextLaunch.error = parsed.error;
          }
        } catch (error) {
          nextLaunch.error = `Could not read .arc/launch.json: ${String(error)}`;
        }
      }
      if (generation !== configGenerationRef.current || workspaceRef.current !== currentWorkspace) return;
      setPackageInfo({ manifest, packageManager });
      setLaunchState(nextLaunch);
    } catch (error) {
      if (generation === configGenerationRef.current) {
        setLaunchState({
          exists: false,
          configurations: [],
          error: `Could not load debug configurations: ${String(error)}`,
          loaded: true,
        });
      }
    } finally {
      if (generation === configGenerationRef.current) setConfigsLoading(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react/set-state-in-effect -- Loads package scripts and launch.json when the workspace changes.
    void refreshConfigs();
  }, [workspace, refreshConfigs]);

  useEffect(() => {
    const onSaved = (event: Event) => {
      const detail = (event as CustomEvent<{ path?: string }>).detail;
      if (detail?.path === ".arc/launch.json" || detail?.path === "package.json") {
        void refreshConfigs();
      }
    };
    window.addEventListener("arc:file:saved", onSaved);
    return () => window.removeEventListener("arc:file:saved", onSaved);
  }, [refreshConfigs]);

  const loadFrame = useCallback(async (sessionId: string, frameId: number) => {
    try {
      await debugApi.request(sessionId, { type: "resolveFrame", frameId });
      const response = await debugApi.request(sessionId, { type: "scopes", frameId });
      if (response.type !== "scopes") return;
      dispatch({ type: "scopesLoaded", frameId, scopes: response.scopes });
      for (const scope of response.scopes) {
        if (scope.expensive) continue;
        try {
          const variables = await debugApi.request(sessionId, {
            type: "variables",
            variablesReference: scope.variablesReference,
          });
          if (variables.type === "variables") {
            dispatch({
              type: "variablesLoaded",
              variablesReference: scope.variablesReference,
              variables: variables.variables,
            });
            dispatch({
              type: "setExpanded",
              variablesReference: scope.variablesReference,
              expanded: true,
            });
          }
        } catch {
          // Adapters may refuse global or lazy scopes until the user expands them.
        }
      }
    } catch (error) {
      setMessageRef.current(`Could not load stack variables: ${String(error)}`);
    }
  }, []);

  useEffect(() => {
    let disposed = false;
    let unlisten: (() => void)[] = [];
    const handleState = (event: DebugStateEvent) => {
      if (event.status === "starting") {
        activeSessionIdRef.current = event.id;
        dispatch({ type: "state", id: event.id, status: event.status });
        if (settingsRef.current.debugAutoOpenConsole) {
          showTabRef.current(DEBUG_CONSOLE_TAB_KEY);
        }
      } else if (event.status === "stopped") {
        if (activeSessionIdRef.current === event.id) activeSessionIdRef.current = null;
        dispatch({
          type: "state",
          id: event.id,
          status: event.status,
          exitCode: event.exitCode,
        });
      } else {
        activeSessionIdRef.current = event.id;
        dispatch({
          type: "state",
          id: event.id,
          status: event.status,
          exitCode: event.exitCode,
        });
      }
    };
    const handleOutput = (event: DebugOutputEvent) => {
      dispatch({
        type: "output",
        id: event.id,
        category: event.category,
        text: event.text,
      });
    };
    const handlePaused = (event: DebugPausedEvent) => {
      dispatch({
        type: "paused",
        id: event.id,
        reason: event.reason,
        description: event.description,
        frames: event.frames,
      });
      const first = event.frames[0];
      if (first) void loadFrame(event.id, first.id);
    };
    const handleResumed = (event: DebugResumedEvent) => {
      dispatch({ type: "resumed", id: event.id });
    };
    const handleBreakpoints = (event: DebugBreakpointsEvent) => {
      dispatch({ type: "verified", entries: event.verified });
    };
    void Promise.all([
      onDebugState(handleState),
      onDebugOutput(handleOutput),
      onDebugPaused(handlePaused),
      onDebugResumed(handleResumed),
      onDebugBreakpoints(handleBreakpoints),
    ]).then((list) => {
      if (disposed) list.forEach((stop) => stop());
      else unlisten = list;
    });
    return () => {
      disposed = true;
      unlisten.forEach((stop) => stop());
    };
  }, [loadFrame]);

  const adapterByType = useMemo(() => {
    const map = new Map<string, PluginDebugAdapterContribution>();
    for (const adapter of debugAdapters) {
      if (!map.has(adapter.type)) map.set(adapter.type, adapter);
    }
    return map;
  }, [debugAdapters]);
  const nodeAdapterAvailable = adapterByType.has("node");

  const variableContext: LaunchVariableContext = useMemo(
    () => ({
      workspaceFolder: workspace,
      activeFile: activeFile ? absoluteFilePath(workspace, activeFile) : undefined,
    }),
    [workspace, activeFile],
  );

  const configs = useMemo<DebugConfigView[]>(() => {
    if (!workspace) return [];
    const autoConfigs = buildAutoConfigs({
      workspaceFolder: workspace,
      activeFile,
      scripts: packageInfo.manifest.scripts,
      packageManager: packageInfo.packageManager,
      nodeAdapterAvailable,
    });
    const autoViews: DebugConfigView[] = autoConfigs.map((config) => {
      const resolved: LaunchConfiguration = {
        name: config.name,
        type: config.type,
        request: config.request,
        program: config.program,
        script: config.script,
        packageManager: config.packageManager,
        args: [],
        runtimeArgs: [],
        cwd: workspace,
        env: {},
      };
      return {
        id: config.id,
        name: config.name,
        source: "auto",
        type: config.type,
        runnable: runCommandForConfiguration(resolved, workspace) !== null,
        auto: config,
        resolved,
      };
    });
    const launchViews: DebugConfigView[] = launchState.configurations.map((row) => {
      const adapter = adapterByType.has(row.type);
      const missingPlugin = !row.error && !adapter;
      const resolved = row.error ? undefined : resolveLaunchConfiguration(row, variableContext);
      return {
        id: `launch:${row.index}:${row.name}`,
        name: row.name,
        source: "launch",
        type: row.type,
        error: row.error,
        missingPlugin,
        runnable:
          !row.error &&
          !missingPlugin &&
          resolved !== undefined &&
          runCommandForConfiguration(resolved, workspace) !== null,
        row,
        resolved,
      };
    });
    return [...autoViews, ...launchViews];
  }, [
    workspace,
    activeFile,
    packageInfo,
    nodeAdapterAvailable,
    adapterByType,
    launchState.configurations,
    variableContext,
  ]);

  const configsRef = useRef(configs);
  useLayoutEffect(() => {
    configsRef.current = configs;
  }, [configs]);

  const runItems = useMemo(
    () =>
      buildRunItems(activeFile, packageInfo.manifest, packageInfo.packageManager),
    [activeFile, packageInfo],
  );

  const startDebug = async (
    configuration: LaunchConfiguration,
    type: string,
  ) => {
    const currentWorkspace = workspaceRef.current;
    if (!currentWorkspace) {
      setMessageRef.current("Open a folder first.");
      return;
    }
    if (!isTauri()) {
      setMessageRef.current("Debugging is available in Arc desktop.");
      return;
    }
    const adapter = adapterByType.get(type);
    if (!adapter) {
      setMessageRef.current(`No debugger plugin for type ${type}.`);
      return;
    }
    const descriptor: PluginDebugAdapterDescriptor = adapter.descriptor;
    const id = `debug-${Date.now()}-${++debugCounterRef.current}`;
    const adapterSpec: DebugStartRequest["adapter"] = {
      protocol: descriptor.protocol ?? "dap",
      args: descriptor.args ?? [],
      env: descriptor.env ?? {},
    };
    if (descriptor.command) adapterSpec.command = descriptor.command;
    if (descriptor.cwd) adapterSpec.cwd = descriptor.cwd;
    const request: DebugStartRequest = {
      id,
      adapter: adapterSpec,
      configuration: { ...configuration },
      cwd: currentWorkspace,
      breakpoints: serializeBreakpoints(breakpointsRef.current),
    };
    activeSessionIdRef.current = id;
    dispatch({ type: "start", id });
    if (settingsRef.current.debugAutoOpenConsole) {
      showTabRef.current(DEBUG_CONSOLE_TAB_KEY);
    }
    try {
      await debugApi.start(request);
    } catch (error) {
      if (activeSessionIdRef.current === id) activeSessionIdRef.current = null;
      dispatch({ type: "state", id, status: "stopped" });
      setMessageRef.current(`Could not start debugging: ${String(error)}`);
    }
  };

  const debugActiveFile = () => {
    const currentWorkspace = workspaceRef.current;
    const currentFile = activeFileRef.current;
    if (!currentWorkspace) {
      setMessageRef.current("Open a folder first.");
      return;
    }
    if (!currentFile || !isRunnableFile(currentFile)) {
      setMessageRef.current("Open a JavaScript or TypeScript file to debug.");
      return;
    }
    if (!adapterByType.has("node")) {
      setMessageRef.current("Enable the Node Debugger plugin to debug files.");
      return;
    }
    void startDebug(
      {
        name: `Debug ${basename(currentFile)}`,
        type: "node",
        request: "launch",
        program: absoluteFilePath(currentWorkspace, currentFile),
        args: [],
        runtimeArgs: [],
        cwd: currentWorkspace,
        env: {},
      },
      "node",
    );
  };

  const debugConfig = (id: string) => {
    const config = configsRef.current.find((entry) => entry.id === id);
    if (!config) return;
    if (config.error) {
      setMessageRef.current(config.error);
      return;
    }
    if (config.missingPlugin) {
      setMessageRef.current(`No debugger plugin for type ${config.type ?? ""}.`);
      return;
    }
    if (!config.resolved) return;
    void startDebug(config.resolved, config.type ?? "node");
  };

  const runConfig = (id: string) => {
    const config = configsRef.current.find((entry) => entry.id === id);
    if (!config?.resolved) return;
    const command = runCommandForConfiguration(config.resolved, workspaceRef.current);
    if (!command) {
      setMessageRef.current("This configuration cannot run in a terminal.");
      return;
    }
    openTerminalRef.current(command, "Terminal", workspaceRef.current);
  };

  const runActiveFile = () => {
    const currentWorkspace = workspaceRef.current;
    if (!currentWorkspace) {
      setMessageRef.current("Open a folder first.");
      return;
    }
    const currentFile = activeFileRef.current;
    if (!currentFile || !isRunnableFile(currentFile)) {
      setMessageRef.current("Open a JavaScript or TypeScript file to run.");
      return;
    }
    const command = activeFileRunCommand(currentFile);
    if (command) openTerminalRef.current(command, "Terminal", currentWorkspace);
  };

  const runScript = (script: string) => {
    const currentWorkspace = workspaceRef.current;
    if (!currentWorkspace) {
      setMessageRef.current("Open a folder first.");
      return;
    }
    openTerminalRef.current(
      scriptRunCommand(packageInfo.packageManager, script),
      "Terminal",
      currentWorkspace,
    );
  };

  const runItem = (item: RunItem) => {
    const currentWorkspace = workspaceRef.current;
    if (!currentWorkspace) {
      setMessageRef.current("Open a folder first.");
      return;
    }
    openTerminalRef.current(item.command, "Terminal", currentWorkspace);
  };

  const sendRequest = async (request: Parameters<typeof debugApi.request>[1]) => {
    const id = activeSessionIdRef.current;
    if (!id) return;
    try {
      await debugApi.request(id, request);
    } catch (error) {
      setMessageRef.current(`Debugger: ${String(error)}`);
    }
  };

  const stop = async () => {
    const id = activeSessionIdRef.current;
    if (!id) return;
    try {
      await debugApi.stop(id);
    } catch (error) {
      setMessageRef.current(`Could not stop debugging: ${String(error)}`);
    }
  };

  const restart = async () => {
    const id = activeSessionIdRef.current;
    if (!id) return;
    try {
      await debugApi.restart(id);
    } catch (error) {
      setMessageRef.current(`Could not restart debugging: ${String(error)}`);
    }
  };

  const continueOrPause = () => {
    const status = sessionRef.current.status;
    if (status === "paused") void sendRequest({ type: "continue" });
    else if (status === "running") void sendRequest({ type: "pause" });
  };

  const startOrContinue = () => {
    const status = sessionRef.current.status;
    if (activeSessionIdRef.current && status === "paused") {
      void sendRequest({ type: "continue" });
      return;
    }
    if (activeSessionIdRef.current && (status === "running" || status === "starting")) {
      return;
    }
    debugActiveFile();
  };

  const stepOver = () => void sendRequest({ type: "stepOver" });
  const stepInto = () => void sendRequest({ type: "stepInto" });
  const stepOut = () => void sendRequest({ type: "stepOut" });

  const evaluate = async (expression: string) => {
    const text = expression.trim();
    const id = activeSessionIdRef.current;
    const outputId = id ?? sessionRef.current.id;
    if (!text) return;
    if (outputId) {
      dispatch({ type: "output", id: outputId, category: "console", text: `> ${text}` });
    }
    if (!id) {
      if (outputId) {
        dispatch({
          type: "output",
          id: outputId,
          category: "stderr",
          text: "Start a debug session to evaluate expressions.",
        });
      }
      return;
    }
    const frameId = sessionRef.current.selectedFrameId ?? undefined;
    try {
      const request: DebugClientRequest = { type: "evaluate", expression: text };
      if (frameId !== undefined) request.frameId = frameId;
      const response: DebugResponse = await debugApi.request(id, request);
      if (response.type === "evaluate") {
        dispatch({
          type: "output",
          id,
          category: "console",
          text: response.result,
        });
      }
    } catch (error) {
      dispatch({
        type: "output",
        id,
        category: "stderr",
        text: String(error),
      });
    }
  };

  const toggleBreakpointSource = useCallback((source: string, line: number) => {
    const next = toggleBreakpointMap(breakpointsRef.current, source, line);
    breakpointsRef.current = next;
    breakpointsTouchedRef.current = true;
    setBreakpoints(next);
    scheduleBreakpointSave(next);
    const id = activeSessionIdRef.current;
    if (id) {
      void debugApi
        .request(id, {
          type: "setBreakpoints",
          source,
          lines: next[source] ?? [],
        })
        .catch(() => undefined);
    }
  }, [scheduleBreakpointSave]);

  const toggleBreakpoint = useCallback(
    (relativePath: string, line: number) => {
      const currentWorkspace = workspaceRef.current;
      if (!currentWorkspace) return;
      toggleBreakpointSource(absoluteFilePath(currentWorkspace, relativePath), line);
    },
    [toggleBreakpointSource],
  );

  const openBreakpoint = async (source: string, line: number) => {
    const currentWorkspace = workspaceRef.current;
    if (!currentWorkspace) return;
    const relative = relativeFilePath(currentWorkspace, source);
    if (!relative || relative.startsWith("/") || /^[A-Za-z]:/.test(relative)) return;
    await openFileRef.current({
      path: relative,
      name: basename(relative),
      kind: "file",
    });
    revealLineRef.current(relative, line);
  };

  const selectFrame = (frameId: number) => {
    dispatch({ type: "selectFrame", frameId });
    const id = activeSessionIdRef.current;
    if (id) void loadFrame(id, frameId);
  };

  const toggleVariable = async (variablesReference: number) => {
    if (!variablesReference) return;
    const expanded = sessionRef.current.expandedVariables[variablesReference] ?? false;
    if (expanded) {
      dispatch({ type: "setExpanded", variablesReference, expanded: false });
      return;
    }
    if (sessionRef.current.variables[variablesReference]) {
      dispatch({ type: "setExpanded", variablesReference, expanded: true });
      return;
    }
    const id = activeSessionIdRef.current;
    if (!id) return;
    try {
      const response = await debugApi.request(id, {
        type: "variables",
        variablesReference,
      });
      if (response.type === "variables") {
        dispatch({
          type: "variablesLoaded",
          variablesReference,
          variables: response.variables,
        });
        dispatch({ type: "setExpanded", variablesReference, expanded: true });
      }
    } catch (error) {
      setMessageRef.current(`Could not load variables: ${String(error)}`);
    }
  };

  const editLaunchConfig = async () => {
    const currentWorkspace = workspaceRef.current;
    if (!currentWorkspace) {
      setMessageRef.current("Open a folder first.");
      return;
    }
    if (!isTauri()) {
      setMessageRef.current("Debug configuration files are available in Arc desktop.");
      return;
    }
    const base = currentWorkspace.replace(/[\\/]+$/, "");
    const launchPath = `${base}/.arc/launch.json`;
    try {
      if (!(await exists(launchPath))) {
        await mkdir(`${base}/.arc`, { recursive: true });
        await writeTextFile(launchPath, LAUNCH_JSON_TEMPLATE);
      }
      await openFileRef.current({
        path: ".arc/launch.json",
        name: "launch.json",
        kind: "file",
      });
      void refreshConfigs();
    } catch (error) {
      setMessageRef.current(`Could not open .arc/launch.json: ${String(error)}`);
    }
  };

  const breakpointRows = useMemo(() => {
    const rows: { source: string; relativePath: string; line: number }[] = [];
    for (const entry of serializeBreakpoints(breakpoints)) {
      const relativePath = relativeFilePath(workspace, entry.source);
      for (const line of entry.lines) {
        rows.push({
          source: entry.source,
          relativePath: relativePath || entry.source,
          line,
        });
      }
    }
    return rows;
  }, [breakpoints, workspace]);

  const breakpointLinesFor = (relativePath?: string): number[] => {
    if (!relativePath || !workspace) return [];
    return breakpointLinesForFile(
      breakpoints,
      absoluteFilePath(workspace, relativePath),
    );
  };

  return {
    session,
    status: session.status,
    active: isSessionActive(session.status),
    frames: session.frames,
    selectedFrameId: session.selectedFrameId,
    scopes: selectedScopes(session),
    variables: session.variables,
    expandedVariables: session.expandedVariables,
    output: session.output,
    breakpoints,
    breakpointRows,
    breakpointLinesFor,
    configs,
    launchError: launchState.error,
    configsLoading,
    runItems,
    canRunActiveFile: Boolean(activeFile && isRunnableFile(activeFile)),
    runActiveFile,
    runScript,
    runItem,
    runConfig,
    debugActiveFile,
    debugConfig,
    startOrContinue,
    stop,
    restart,
    continueOrPause,
    stepOver,
    stepInto,
    stepOut,
    evaluate,
    clearOutput: () => dispatch({ type: "clearOutput" }),
    toggleBreakpoint,
    toggleBreakpointSource,
    openBreakpoint,
    selectFrame,
    expandVariable: toggleVariable,
    refreshConfigs,
    editLaunchConfig,
  };
}
