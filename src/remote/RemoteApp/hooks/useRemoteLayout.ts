import { useEffect, useState } from "react";
import type { OpenInEditor } from "../../../lib/agents/types";

export type RemoteTab = "files" | "agents" | "issues" | "settings";

export function useRemoteLayout() {
  const [tab, setTab] = useState<RemoteTab>("agents");
  const [wide, setWide] = useState(() =>
    window.matchMedia("(min-width: 1000px)").matches,
  );
  const [sidebarWidth, setSidebarWidth] = useState(260);
  const [sidebarHidden, setSidebarHidden] = useState(!wide);
  const [openInEditor, setOpenInEditor] = useState<OpenInEditor>(() => {
    const saved = localStorage.getItem("arc.remote.agentOpenInEditor");
    return saved === "vscode" || saved === "cursor" || saved === "zed"
      ? saved
      : "vscode";
  });

  useEffect(() => {
    localStorage.setItem("arc.remote.agentOpenInEditor", openInEditor);
  }, [openInEditor]);

  useEffect(() => {
    const query = window.matchMedia("(min-width: 1000px)");
    const update = () => setWide(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    const update = () => {
      const viewport = window.visualViewport;
      const height =
        viewport && viewport.scale <= 1.01
          ? viewport.height
          : window.innerHeight;
      document.documentElement.style.setProperty(
        "--app-vh",
        `${Math.round(height)}px`,
      );
    };
    update();
    window.visualViewport?.addEventListener("resize", update);
    window.addEventListener("resize", update);
    return () => {
      window.visualViewport?.removeEventListener("resize", update);
      window.removeEventListener("resize", update);
    };
  }, []);

  const showAgents = () => {
    setTab("agents");
    if (!wide) setSidebarHidden(true);
  };
  const showFiles = () => {
    setTab("files");
    setSidebarHidden(true);
  };
  const showIssues = () => {
    setTab("issues");
    setSidebarHidden(true);
  };
  const showSettings = () => {
    setTab("settings");
    setSidebarHidden(true);
  };
  const toggleChats = () => {
    if (tab !== "agents") {
      setTab("agents");
      setSidebarHidden(false);
      return;
    }
    setSidebarHidden((hidden) => !hidden);
  };

  return {
    tab,
    wide,
    sidebarWidth,
    sidebarHidden,
    setSidebarWidth,
    setSidebarHidden,
    openInEditor,
    setOpenInEditor,
    showAgents,
    showFiles,
    showIssues,
    showSettings,
    toggleChats,
  };
}
