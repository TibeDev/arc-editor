import { useEffect, useMemo, useRef, useState } from "react";
import { CircleDot, FolderTree, MessagesSquare, PanelLeft, Pencil, Settings } from "lucide-react";
import AgentsWorkspace from "../components/agents/AgentsWorkspace";
import { browserAgentsHost } from "../components/agents/host";
import IssuesPanel from "../components/IssuesPanel";
import { showArcDialog } from "../lib/dialog";
import { errorMessage } from "../lib/errors";
import { store } from "../lib/agents/store";
import { useAgentsStore } from "../lib/agents/useAgentsStore";
import type { IssueChatSeed, OpenInEditor } from "../lib/agents/types";
import { listen, setTransport } from "../lib/transport";
import { createWebSocketTransport } from "./transport";
import { establishSession } from './session';
import type { Bootstrap } from './session';
import FileBrowser from "./files/FileBrowser";
import { disablePush, enablePush, pushAvailability } from './notifications';
import type { PushAvailability } from './notifications';
import { createRemoteSpeechAdapter, effectiveSpeechMode, readSpeechMode, saveSpeechMode } from './speech';
import type { RemoteSpeechMode } from './speech';
import { Button, IconButton, Input, Select } from "../ui";

const focusOnMount = (node: HTMLInputElement | null) => node?.focus();

export default function RemoteApp() {
  const [session, setSession] = useState<Bootstrap | null>(null);
  const [error, setError] = useState("");
  const [tab, setTab] = useState<"files" | "agents" | "issues" | "settings">(
    "agents",
  );
  const [connection, setConnection] = useState<"open" | "closed">("open");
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
  const [disconnecting, setDisconnecting] = useState(false);
  const [disconnectError, setDisconnectError] = useState("");
  const [pushState, setPushState] = useState<PushAvailability | "loading">(
    "loading",
  );
  const [pushError, setPushError] = useState("");
  const [pushBusy, setPushBusy] = useState(false);
  const [speechMode, setSpeechMode] = useState<RemoteSpeechMode>(readSpeechMode);
  const [renaming, setRenaming] = useState(false);
  const [renameValue, setRenameValue] = useState("");
  const renameCancelRef = useRef(false);
  const wasClosed = useRef(false);
  const state = useAgentsStore();

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const body = await establishSession();
        setTransport(createWebSocketTransport(setConnection));
        if (!cancelled) setSession(body);
      } catch (error_) {
        if (!cancelled)
          setError(errorMessage(error_));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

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

  useEffect(() => {
    if (!session) return;
    const params = new URLSearchParams(window.location.search);
    const threadId = params.get("thread");
    if (!threadId) return;
  // eslint-disable-next-line react/set-state-in-effect -- Opens the thread named in the URL.
    setTab("agents");
    void store.openThread(threadId);
    params.delete("thread");
    const query = params.toString();
    window.history.replaceState(
      {},
      "",
      `${window.location.pathname}${query ? `?${query}` : ""}${window.location.hash}`,
    );
  }, [session]);

  useEffect(() => {
    if (!session) return;
    void pushAvailability()
      .then(setPushState)
      .catch(() => setPushState("unsupported"));
  }, [session]);

  const changePush = async (enable: boolean) => {
    setPushBusy(true);
    setPushError("");
    try {
      if (enable) await enablePush();
      else await disablePush();
      setPushState(await pushAvailability());
    } catch (error_) {
      setPushError(errorMessage(error_));
      setPushState(await pushAvailability().catch(() => "unsupported"));
    } finally {
      setPushBusy(false);
    }
  };

  const speech = session?.speechToText;
  const activeSpeechMode = effectiveSpeechMode(speech, speechMode);
  const changeSpeechMode = (mode: RemoteSpeechMode) => {
    setSpeechMode(mode);
    saveSpeechMode(mode);
  };
  const agentsHost = useMemo(
    () => ({
      ...browserAgentsHost,
      windowsPaths: session?.platform === "windows",
      speechToText: createRemoteSpeechAdapter(speech, activeSpeechMode),
    }),
    [session?.platform, speech, activeSpeechMode],
  );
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

  const insecureTailscale = Boolean(
    currentRoute && currentRoute.kind === "tailscale" && !currentRoute.secure,
  );

  const pending =
    (state.detail?.approvals.filter((approval) => !approval.decision).length ??
      0) +
    (state.detail?.questions.filter((question) => question.status === "pending")
      .length ?? 0);

  const chatActive = tab === "agents" && (wide || sidebarHidden);
  const panelOpen = tab === "agents" && !wide && !sidebarHidden;

  const activeProject = state.projects.find(
    (project) => project.id === state.activeProjectId,
  );
  const activeThread = state.threads.find(
    (thread) => thread.id === state.activeThreadId,
  );
  const workspaceName =
    session?.workspace?.split(/[\\/]/).filter(Boolean).pop() ?? "";
  const title =
    tab === "settings"
      ? "Settings"
      : tab === "issues"
        ? "Issues"
        : tab === "files"
          ? workspaceName || "Files"
          : activeThread?.title || activeProject?.name || "Arc";
  const subtitle =
    tab === "settings"
      ? "Settings"
      : tab === "issues"
        ? "Issues"
        : tab === "files"
          ? "Files"
          : activeThread
            ? activeProject?.name || "Chat"
            : "Chat";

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

  const startIssueChat = (seed: IssueChatSeed) => {
    store.queueChatSeed(seed);
    showAgents();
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

  const disconnect = async () => {
    if (!session || disconnecting) return;
    setDisconnecting(true);
    setDisconnectError("");
    try {
      const response = await fetch("/api/logout", {
        method: "POST",
        headers: { "x-arc-csrf": session.csrfToken },
        signal: AbortSignal.timeout(4000),
      });
      if (!response.ok) throw new Error(`Arc returned ${response.status}.`);
      location.assign("/");
    } catch (error_) {
      setDisconnectError(
        errorMessage(error_),
      );
    } finally {
      setDisconnecting(false);
    }
  };

  const confirmDisconnect = async () => {
    const choice = await showArcDialog({
      title: "Disconnect from Arc?",
      message: "This browser will be signed out of the remote session.",
      buttons: [
        { label: "Cancel", value: "cancel" },
        {
          label: "Disconnect",
          value: "disconnect",
          primary: true,
          danger: true,
        },
      ],
    });
    if (choice === "disconnect") void disconnect();
  };

  const startRenameThread = () => {
    if (!activeThread) return;
    renameCancelRef.current = false;
    setRenameValue(activeThread.title);
    setRenaming(true);
  };

  const commitRenameThread = () => {
    if (renameCancelRef.current) {
      renameCancelRef.current = false;
      setRenaming(false);
      return;
    }
    const title = renameValue.trim();
    const thread = activeThread;
    setRenaming(false);
    if (thread && title && title !== thread.title) {
      void store.renameThread(thread.id, title);
    }
  };

  const cancelRenameThread = () => {
    renameCancelRef.current = true;
    setRenaming(false);
  };

  useEffect(() => {
  // eslint-disable-next-line react/set-state-in-effect -- Resets rename state when the active thread changes.
    setRenaming(false);
    renameCancelRef.current = false;
  }, [activeThread?.id]);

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
      <p className="remote-sr-only" aria-live="polite">
        {title}, {subtitle}
      </p>
      <header className="remote-topbar">
        <div className="remote-topbar-text">
          {renaming && activeThread ? (
            <Input
              ref={focusOnMount}
              className="remote-topbar-rename"

              value={renameValue}
              aria-label="Chat name"
              enterKeyHint="done"
              onChange={(event) => setRenameValue(event.target.value)}
              onFocus={(event) => event.currentTarget.select()}
              onBlur={commitRenameThread}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  event.currentTarget.blur();
                } else if (event.key === "Escape") {
                  event.preventDefault();
                  cancelRenameThread();
                }
              }}
            />
          ) : (
            <h1 className="remote-topbar-title">{title}</h1>
          )}
        </div>
        {tab === "agents" && activeThread && !renaming ? (
          <IconButton
            label="Rename chat"
            title="Rename chat"
            onClick={startRenameThread}
          >
            <Pencil size={18} />
          </IconButton>
        ) : null}
      </header>
      <div className="remote-banners">
        {connection === "closed" && (
          <div className="remote-banner" role="status">
            Reconnecting to Arc…
          </div>
        )}
        {insecureTailscale && (
          <div className="remote-banner" role="status">
            HTTPS is recommended for full browser features on Tailscale.
          </div>
        )}
      </div>
      <main className="remote-main">
        {tab === "files" ? (
          <FileBrowser workspace={session.workspace} />
        ) : tab === "issues" ? (
          <IssuesPanel
            workspace={session.workspace ?? ""}
            onStartChat={startIssueChat}
            host={agentsHost}
          />
        ) : tab === "settings" ? (
          <section className="remote-settings remote-settings-page">
            <div className="remote-settings-section">
              <h2>Connection</h2>
              <dl className="remote-settings-list">
                <div className="remote-settings-row">
                  <dt>Route</dt>
                  <dd>
                    {currentRoute?.label ?? "Unknown"} · {location.origin}
                  </dd>
                </div>
                <div className="remote-settings-row">
                  <dt>Workspace</dt>
                  <dd>{session.workspace ?? "No folder open"}</dd>
                </div>
                <div className="remote-settings-row">
                  <dt>Provider</dt>
                  <dd>
                    {state.status
                      ? `${state.status.driver} · ${state.status.running ? "running" : "stopped"}`
                      : session.providerStatus
                        ? `${session.providerStatus.running ? "running" : "stopped"} · ${session.providerStatus.instanceId}`
                        : "Not started"}
                  </dd>
                </div>
              </dl>
            </div>
            <div className="remote-settings-section">
              <h2>Notifications</h2>
              {pushState === "unsupported" ? (
                <p>
                  Open Arc through HTTPS (Tailscale) to enable phone
                  notifications. Plain HTTP has no secure context for browser
                  push.
                </p>
              ) : pushState === "denied" ? (
                <p>
                  Notifications are blocked for this site. Allow them in the
                  browser settings, then reload this page.
                </p>
              ) : (
                <div className="remote-settings-notifications">
                  <p>
                    Get a notification when a chat finishes while this tab is
                    hidden.
                  </p>
                  <Button
                    size="sm"
                    disabled={pushBusy || pushState === "loading"}
                    onClick={() => void changePush(pushState !== "subscribed")}
                  >
                    {pushState === "subscribed"
                      ? "Disable notifications"
                      : "Enable notifications"}
                  </Button>
                </div>
              )}
              {pushError && (
                <p className="remote-error" role="alert">
                  {pushError}
                </p>
              )}
            </div>
            <div className="remote-settings-section">
              <h2>Dictation</h2>
              {speech?.enabled ? (
                <>
                  <dl className="remote-settings-list">
                    <div className="remote-settings-row">
                      <dt>Model</dt>
                      <dd>{speech.modelName}</dd>
                    </div>
                    <div className="remote-settings-row">
                      <dt>Text appears</dt>
                      <dd>
                        <Select
                          size="sm"
                          ariaLabel="When dictated text appears"
                          value={activeSpeechMode}
                          disabled={!speech.live}
                          options={[
                            { value: "after-stop", label: "After you stop" },
                            ...(speech.live ? [{ value: "live", label: "While you speak" }] : []),
                          ]}
                          onChange={(next) => changeSpeechMode(next === "live" ? "live" : "after-stop")}
                        />
                      </dd>
                    </div>
                  </dl>
                  <p>
                    Audio goes to Arc on your desktop and is transcribed there. On a plain
                    LAN link it is not encrypted, so use Tailscale.
                  </p>
                </>
              ) : (
                <p>
                  Turn on speech to text and install a model in Arc on your desktop, then
                  reload this page.
                </p>
              )}
            </div>
            <div className="remote-settings-section">
              <h2>Session</h2>
              <dl className="remote-settings-list">
                <div className="remote-settings-row">
                  <dt>Arc version</dt>
                  <dd>{session.version}</dd>
                </div>
                <div className="remote-settings-row">
                  <dt>Environment</dt>
                  <dd>{session.environmentId}</dd>
                </div>
              </dl>
            </div>
            {disconnectError && (
              <div className="remote-error" role="alert">
                {disconnectError}
              </div>
            )}
            <Button
              variant="danger"
              className="remote-settings-danger"
              disabled={disconnecting}
              onClick={() => void confirmDisconnect()}
            >
              {disconnecting ? "Disconnecting…" : "Disconnect this browser"}
            </Button>
          </section>
        ) : (
          <AgentsWorkspace
            editorWorkspace={session.workspace ?? ""}
            editorDirtyPaths={[]}
            confirmDirtyFiles={false}
            onSaveAllDirty={async () => true}
            enabledProviderIds={enabledProviderIds}
            sidebarWidth={sidebarWidth}
            sidebarHidden={sidebarHidden}
            onSidebarWidthChange={setSidebarWidth}
            onSidebarHiddenChange={setSidebarHidden}
            onOpenProjectInEditor={() => undefined}
            openInEditor={openInEditor}
            onOpenInEditorChange={setOpenInEditor}
            allowOpenInEditor={false}
            allowWorktreeOpen={false}
            showSidebarToggle={wide}
            addProjectMode="path"
            host={agentsHost}
          />
        )}
      </main>
      <nav className="remote-bottom-nav" aria-label="Arc navigation">
        {!wide ? (
          <button
            type="button"
            className={`remote-nav-item ${panelOpen ? "active" : ""}`}
            onClick={toggleChats}
            aria-label="Projects"
            aria-expanded={panelOpen}
            aria-current={panelOpen ? "page" : undefined}
          >
            <PanelLeft size={20} />
            <span>Projects</span>
          </button>
        ) : null}
        <button
          type="button"
          className={`remote-nav-item ${chatActive ? "active" : ""}`}
          onClick={showAgents}
          aria-label={pending ? `Chat, ${pending} pending` : "Chat"}
          aria-current={chatActive ? "page" : undefined}
        >
          <MessagesSquare size={20} />
          <span>Chat</span>
          {pending > 0 && (
            <span className="remote-nav-badge" aria-hidden="true">
              {pending}
            </span>
          )}
        </button>
        <IconButton
          label="Issues"
          className={`remote-nav-item ${tab === "issues" ? "active" : ""}`}
          onClick={showIssues}
          aria-current={tab === "issues" ? "page" : undefined}
        >
          <CircleDot size={20} />
          <span>Issues</span>
        </IconButton>
        <button
          type="button"
          className={`remote-nav-item ${tab === "files" ? "active" : ""}`}
          onClick={showFiles}
          aria-current={tab === "files" ? "page" : undefined}
        >
          <FolderTree size={20} />
          <span>Files</span>
        </button>
        <button
          type="button"
          className={`remote-nav-item ${tab === "settings" ? "active" : ""}`}
          onClick={showSettings}
          aria-label="Settings"
          aria-current={tab === "settings" ? "page" : undefined}
        >
          <Settings size={20} />
          <span>Settings</span>
        </button>
      </nav>
    </div>
  );
}
