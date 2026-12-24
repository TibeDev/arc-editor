import { createContext, useContext } from "react";
import type { ReactNode } from "react";
import { useUpdater } from "../hooks/useUpdater";
import { useAppStores, usePreferences } from "./AppProviders";

type UpdateContextValue = ReturnType<typeof useUpdater>;

const UpdateContext = createContext<UpdateContextValue | null>(null);

export function UpdateProvider({ children }: { children: ReactNode }) {
  const stores = useAppStores();
  const settings = usePreferences((state) => state.settings);
  const value = useUpdater({
    settings,
    getSettings: stores.preferences.getSettings,
    getOpenFiles: () => stores.editor.getState().openFiles,
    guardDirty: stores.editor.guardDirtyFiles,
    setMessage: stores.shell.setMessage,
  });
  return (
    <UpdateContext.Provider value={value}>{children}</UpdateContext.Provider>
  );
}

export function useUpdateContext(): UpdateContextValue {
  const value = useContext(UpdateContext);
  if (!value) throw new Error("Updates require UpdateProvider.");
  return value;
}
