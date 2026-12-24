import { createContext, useContext, useState } from "react";
import type { ReactNode } from "react";
import { useOrchestratorEffects } from "./orchestrator";
import { createAppStores } from "./appStores";
import type { AppStoresResult } from "./appStores";
import { useStoreSelector } from "./store";
import type { EditorState } from "./editorStore";
import type { WorkspaceState } from "./workspaceStore";
import type { FileTreeState } from "./fileTreeStore";
import type { PreferencesState } from "./preferencesStore";
import type { TerminalState } from "./terminalStore";
import type { ShellState } from "./shellStore";
import type { ThemeDefinition } from "../../lib/settings";
import { DEFAULT_THEME } from "../../lib/settings";
import { UpdateProvider } from "./UpdateProvider";

const AppStoresContext = createContext<AppStoresResult | null>(null);

export function AppProviders({ children }: { children: ReactNode }) {
  const [stores] = useState(createAppStores);
  useOrchestratorEffects(stores);
  return (
    <AppStoresContext.Provider value={stores}>
      <UpdateProvider>{children}</UpdateProvider>
    </AppStoresContext.Provider>
  );
}

export function useAppStores(): AppStoresResult {
  const stores = useContext(AppStoresContext);
  if (!stores) throw new Error("App stores require AppProviders.");
  return stores;
}

export function useEditor<S>(
  selector: (state: EditorState) => S,
  isEqual?: (left: S, right: S) => boolean,
): S {
  return useStoreSelector(useAppStores().editor, selector, isEqual);
}

export function useWorkspace<S>(
  selector: (state: WorkspaceState) => S,
  isEqual?: (left: S, right: S) => boolean,
): S {
  return useStoreSelector(useAppStores().workspace, selector, isEqual);
}

export function useFileTree<S>(
  selector: (state: FileTreeState) => S,
  isEqual?: (left: S, right: S) => boolean,
): S {
  return useStoreSelector(useAppStores().fileTree, selector, isEqual);
}

export function usePreferences<S>(
  selector: (state: PreferencesState) => S,
  isEqual?: (left: S, right: S) => boolean,
): S {
  return useStoreSelector(useAppStores().preferences, selector, isEqual);
}

export function useTerminals<S>(
  selector: (state: TerminalState) => S,
  isEqual?: (left: S, right: S) => boolean,
): S {
  return useStoreSelector(useAppStores().terminals, selector, isEqual);
}

export function useShell<S>(
  selector: (state: ShellState) => S,
  isEqual?: (left: S, right: S) => boolean,
): S {
  return useStoreSelector(useAppStores().shell, selector, isEqual);
}

export function useActiveTheme(): ThemeDefinition {
  const themes = usePreferences((state) => state.themes);
  const selectedTheme = usePreferences(
    (state) => state.settings.selectedTheme,
  );
  const themePreview = usePreferences((state) => state.themePreview);
  const themeMakerOpen = useShell((state) => state.themeMakerOpen);
  const saved = themes.find((entry) => entry.id === selectedTheme) ?? DEFAULT_THEME;
  return themeMakerOpen && themePreview ? themePreview : saved;
}
