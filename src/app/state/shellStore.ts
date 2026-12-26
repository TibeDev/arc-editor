import { createStore } from "./store";
import type { Store } from "./store";
import type { PluginToolbarAction, PluginStatusItem } from "../../lib/pluginRuntime";
import {
  HIDDEN_TOOLBAR_ACTIONS_KEY,
  parseHiddenToolbarActions,
  setHiddenToolbarAction,
} from "../helpers";
import { parseToolbarLayout, TOOLBAR_GROUPS_KEY, TOOLBAR_ORDER_KEY } from "../toolbarGroups";
import type { ToolbarLayout } from "../toolbarGroups";
import {
  loadMachinePreferences,
  resolveStartupScreen,
  saveMachinePreferences,
} from "../../lib/machinePreferences";
import type { AppScreen, StartupScreen } from "../../lib/machinePreferences";

export type ShellState = {
  message: string;
  settingsOpen: boolean;
  themeMakerOpen: boolean;
  builderInitialTarget: "plugin" | "theme" | "app-theme" | undefined;
  builderIntentKey: number;
  appVersion: string;
  toolbarLayout: ToolbarLayout;
  hiddenPluginActionIds: string[];
  commandPaletteOpen: boolean;
  commandQuery: string;
  screen: AppScreen;
  startupScreen: StartupScreen;
  lastScreen: AppScreen;
};

export function createShellStore() {
  const machinePreferences = loadMachinePreferences();
  const store: Store<ShellState> = createStore<ShellState>({
    message: "",
    settingsOpen: false,
    themeMakerOpen: false,
    builderInitialTarget: undefined,
    builderIntentKey: 0,
    appVersion: "",
    toolbarLayout: parseToolbarLayout(
      localStorage.getItem(TOOLBAR_GROUPS_KEY),
      localStorage.getItem(TOOLBAR_ORDER_KEY),
    ),
    hiddenPluginActionIds: parseHiddenToolbarActions(
      localStorage.getItem(HIDDEN_TOOLBAR_ACTIONS_KEY),
    ),
    commandPaletteOpen: false,
    commandQuery: "",
    screen: resolveStartupScreen(machinePreferences),
    startupScreen: machinePreferences.startupScreen,
    lastScreen: machinePreferences.lastScreen,
  });

  const messageHovered = { current: false };
  const setMessage = (update: string | ((current: string) => string)) => {
    const current = store.getState().message;
    const message = typeof update === "function" ? update(current) : update;
    if (message !== current) store.setState({ message });
  };
  const setHiddenPluginActionIds = (
    update: string[] | ((current: string[]) => string[]),
  ) => {
    const current = store.getState().hiddenPluginActionIds;
    const next = typeof update === "function" ? update(current) : update;
    localStorage.setItem(HIDDEN_TOOLBAR_ACTIONS_KEY, JSON.stringify(next));
    store.setState({ hiddenPluginActionIds: next });
  };
  const setPluginActionHidden = (id: string, hidden: boolean) => {
    setHiddenPluginActionIds((current) =>
      setHiddenToolbarAction(current, id, hidden),
    );
  };
  const setPluginActionsHidden = (ids: string[], hidden: boolean) => {
    setHiddenPluginActionIds((current) =>
      ids.reduce(
        (result, id) => setHiddenToolbarAction(result, id, hidden),
        current,
      ),
    );
  };
  const setScreen = (screen: AppScreen) => {
    const current = store.getState();
    if (current.screen === screen && current.lastScreen === screen) return;
    saveMachinePreferences({
      startupScreen: current.startupScreen,
      lastScreen: screen,
    });
    store.setState({ screen, lastScreen: screen });
  };
  const setStartupScreen = (startupScreen: StartupScreen) => {
    const current = store.getState();
    if (current.startupScreen === startupScreen) return;
    saveMachinePreferences({
      startupScreen,
      lastScreen: current.lastScreen,
    });
    store.setState({ startupScreen });
  };
  const chooseStartupScreen = (screen: AppScreen) => {
    saveMachinePreferences({ startupScreen: screen, lastScreen: screen });
    store.setState({ screen, startupScreen: screen, lastScreen: screen });
  };
  return {
    ...store,
    messageHovered,
    setMessage,
    setScreen,
    toggleScreen() {
      setScreen(store.getState().screen === "editor" ? "agents" : "editor");
    },
    setStartupScreen,
    chooseStartupScreen,
    setSettingsOpen(open: boolean) {
      if (store.getState().settingsOpen !== open)
        store.setState({ settingsOpen: open });
    },
    setThemeMakerOpen(open: boolean) {
      if (store.getState().themeMakerOpen !== open)
        store.setState({ themeMakerOpen: open });
    },
    setToolbarLayout(
      update:
        | ToolbarLayout
        | ((current: ToolbarLayout) => ToolbarLayout),
    ) {
      const current = store.getState().toolbarLayout;
      const next = typeof update === "function" ? update(current) : update;
      localStorage.setItem(TOOLBAR_GROUPS_KEY, JSON.stringify(next));
      store.setState({ toolbarLayout: next });
    },
    setHiddenPluginActionIds,
    setPluginActionHidden,
    setPluginActionsHidden,
    setBuilderIntent(
      target: "plugin" | "theme" | "app-theme" | undefined,
      open: boolean,
    ) {
      store.setState({
        builderInitialTarget: target,
        builderIntentKey: store.getState().builderIntentKey + (open ? 1 : 0),
      });
      if (open) store.setState({ themeMakerOpen: false, settingsOpen: false });
    },
    async runPluginAction(action: PluginToolbarAction) {
      try {
        await action.onClick();
      } catch (error) {
        setMessage(`Plugin ${action.pluginName} failed: ${String(error)}`);
      }
    },
    async runPluginStatusItem(item: PluginStatusItem) {
      try {
        await item.onClick?.();
      } catch (error) {
        setMessage(`Plugin ${item.pluginName} failed: ${String(error)}`);
      }
    },
  };
}

export type ShellStore = ReturnType<typeof createShellStore>;
