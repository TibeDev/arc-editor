import { useEffect, useMemo, useRef, useState } from "react";
import { FolderTree, MessagesSquare } from "lucide-react";
import AgentsWorkspace from "../components/agents/AgentsWorkspace";
import { store } from "../lib/agents/store";
import { useAgentsStore } from "../lib/agents/useAgentsStore";
import { setTransport, listen } from "../lib/transport";
import { createWebSocketTransport } from "./transport";
import { establishSession, type Bootstrap } from "./session";
import FileBrowser from "./files/FileBrowser";

export default function RemoteApp() {
  const [session, setSession] = useState<Bootstrap | null>(null);
  const [error, setError] = useState("");
  const [tab, setTab] = useState<"files" | "agents">("agents");
  const [connection, setConnection] = useState<"open" | "closed">("open");
  const [sidebarWidth, setSidebarWidth] = useState(260);
  const [sidebarHidden, setSidebarHidden] = useState(false);
  const wasClosed = useRef(false);
  const state = useAgentsStore();

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const body = await establishSession();
        setTransport(createWebSocketTransport(setConnection));
        if (!cancelled) setSession(body);
      } catch (cause) {
        if (!cancelled)
          setError(cause instanceof Error ? cause.message : String(cause));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (connection === "closed") wasClosed.current = true;
    if (connection === "open" && wasClosed.current) {
      wasClosed.current = false;
      void store.refreshProjects();
      void store.refreshThreads();
      const active = store.getSnapshot().activeThreadId;
      if (active) void store.openThread(active);
    }
  }, [connection]);

  useEffect(() => {
    if (!session) return;
    let dispose: (() => void) | undefined;
    void listen("remote://reconnected", () => {
      void store.refreshProjects();
      void store.refreshThreads();
      const active = store.getSnapshot().activeThreadId;
      if (active) void store.openThread(active);
    }).then((next) => {
      dispose = next;
    });
    return () => dispose?.();
  }, [session]);

  const enabledProviderIds = useMemo(() => {
    const providers = state.providers.length
      ? state.providers
      : (session?.providers ?? []);
    return providers.map((provider) => provider.id);
  }, [state.providers, session]);

  const currentRoute = useMemo(() => {
    return (
      session?.routes.find((route) => {
        try {
          return new URL(route.url).host === location.host;
        } catch {
          return false;
        }
      }) ?? null
    );
  }, [session]);

  const insecureTailscale =
    location.protocol === "http:" &&
    location.hostname.endsWith(".ts.net");

  const pending =
    (state.detail?.approvals.filter((approval) => !approval.decision).length ??
      0) +
    (state.detail?.questions.filter((question) => question.status === "pending")
      .length ?? 0);

  if (error) {
    return (
      <div className="remote-center">
        <h1>Arc Remote</h1>
        <p className="remote-error">{error}</p>
        <p>Open the Remote panel in Arc and share the access link again.</p>
      </div>
    );
  }

  if (!session) {
    return (
      <div className="remote-center">
        <h1>Arc Remote</h1>
        <p>Connecting…</p>
      </div>
    );
  }

  return (
    <div className="remote-shell">
      <header className="remote-titlebar">
        <div className="remote-brand">
          <strong>Arc</strong>
          <span className="remote-workspace" title={session.workspace ?? ""}>
            {session.workspace ?? "No workspace open"}
          </span>
          {currentRoute && (
            <span className="remote-route">
              {currentRoute.label}
              {currentRoute.secure ? " · HTTPS" : ""}
            </span>
          )}
        </div>
        <span className={`remote-connection ${connection}`}>
          <i /> {connection === "open" ? "Connected" : "Reconnecting"}
        </span>
      </header>
      <nav className="remote-tabstrip">
        <button
          type="button"
          className={`remote-tab ${tab === "agents" ? "active" : ""}`}
          onClick={() => setTab("agents")}
        >
          <MessagesSquare size={14} /> Agents
          {pending > 0 && <span className="remote-badge">{pending}</span>}
        </button>
        <button
          type="button"
          className={`remote-tab ${tab === "files" ? "active" : ""}`}
          onClick={() => setTab("files")}
        >
          <FolderTree size={14} /> Files
        </button>
      </nav>
      {connection === "closed" && (
        <div className="remote-banner">Reconnecting to Arc…</div>
      )}
      {insecureTailscale && (
        <div className="remote-banner">
          HTTPS is recommended for full browser features on Tailscale.
        </div>
      )}
      <main className="remote-main">
        {tab === "files" ? (
          <FileBrowser workspace={session.workspace} />
        ) : (
          <AgentsWorkspace
            editorWorkspace={session.workspace ?? ""}
            editorDirtyPaths={[]}
            confirmDirtyFiles={false}
            onOpenProjectInEditor={() => undefined}
            onSaveAllDirty={async () => true}
            enabledProviderIds={enabledProviderIds}
            sidebarWidth={sidebarWidth}
            sidebarHidden={sidebarHidden}
            onSidebarWidthChange={setSidebarWidth}
            onSidebarHiddenChange={setSidebarHidden}
            stopProviderOnUnmount={false}
            allowOpenInEditor={false}
            addProjectMode="path"
          />
        )}
      </main>
    </div>
  );
}
