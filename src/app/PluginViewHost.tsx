import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { PluginPanelContribution } from "../lib/pluginRuntime";

export function PluginViewHost({ panel }: { panel: PluginPanelContribution }) {
  const container = useRef<HTMLDivElement>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!container.current) return;
    try {
      const cleanup = panel.mount(container.current);
      return () => cleanup?.();
    } catch (error_) {
      // eslint-disable-next-line react/set-state-in-effect -- Shows the plugin host error when mounting fails.
      setError(String(error_));
    }
  }, [panel]);
  return (
    <div className="plugin-view-host" ref={container}>
      {error && (
        <div className="message error">Plugin panel failed: {error}</div>
      )}
    </div>
  );
}

export async function requestWorkspaceAccess(root: string): Promise<boolean> {
  const alreadyAllowed = await invoke<boolean>("workspace_access_allowed", {
    root,
  });
  if (alreadyAllowed) return true;
  return invoke<boolean>("workspace_grant_access", { root });
}

