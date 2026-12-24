import { useMemo, useState } from "react";
import { CircleDot, FolderTree, MessagesSquare, PanelLeft, Pencil, Settings } from "lucide-react";
import AgentsWorkspace from "../../components/agents/AgentsWorkspace/AgentsWorkspace";
import IssuesPanel from "../../components/IssuesPanel/IssuesPanel";
import { showArcDialog } from "../../lib/dialog";
import { errorMessage } from "../../lib/errors";
import { shallowEqual, useAgentsSelector } from "../../lib/agents/useAgentsStore";
import { store } from "../../lib/agents/store";
import type { AgentsState } from "../../lib/agents/store";
import type { IssueChatSeed } from "../../lib/agents/types";
import FileBrowser from "./files/FileBrowser";
import RemoteSettingsView from "./views/RemoteSettingsView";
import { useRemoteBootstrap } from "./hooks/useRemoteBootstrap";
import { useRemotePush } from "./hooks/useRemotePush";
import { useRemoteSpeech } from "./hooks/useRemoteSpeech";
import { useRemoteLayout } from "./hooks/useRemoteLayout";
import { IconButton, Input } from "../../ui";

const focusOnMount = (node: HTMLInputElement | null) => node?.focus();

const selectRemoteAgents = (state: AgentsState) => ({
  activeProjectId: state.activeProjectId,
  activeThreadId: state.activeThreadId,
  detail: state.detail,
  projects: state.projects,
  providers: state.providers,
  status: state.status,
  threads: state.threads,
});

export default function RemoteApp() {
  const { session, error, connection } = useRemoteBootstrap();
  const {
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
  } = useRemoteLayout();
  const { pushState, pushError, pushBusy, changePush } = useRemotePush(Boolean(session));
  const { speech, activeSpeechMode, changeSpeechMode, agentsHost } = useRemoteSpeech(session);
  const state = useAgentsSelector(selectRemoteAgents, shallowEqual);
  const [disconnecting, setDisconnecting] = useState(false);
  const [disconnectError, setDisconnectError] = useState("");
  const [renameDraft, setRenameDraft] = useState<{
    threadId: string;
    editing: boolean;
    value: string;
    cancel: boolean;
  }>({ threadId: "", editing: false, value: "", cancel: false });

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
  const renameActive =
    Boolean(activeThread) &&
    renameDraft.threadId === activeThread?.id &&
    renameDraft.editing;
  const renameValue =
    renameDraft.threadId === activeThread?.id
      ? renameDraft.value
      : (activeThread?.title ?? "");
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
  const providerLabel = state.status
    ? `${state.status.driver} · ${state.status.running ? "running" : "stopped"}`
    : session?.providerStatus
      ? `${session.providerStatus.running ? "running" : "stopped"} · ${session.providerStatus.instanceId}`
      : "Not started";

  const startIssueChat = (seed: IssueChatSeed) => {
    store.queueChatSeed(seed);
    showAgents();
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
      setDisconnectError(errorMessage(error_));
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
    setRenameDraft({
      threadId: activeThread.id,
      editing: true,
      value: activeThread.title,
      cancel: false,
    });
  };

  const commitRenameThread = () => {
    if (renameDraft.cancel) {
      setRenameDraft((current) => ({ ...current, editing: false, cancel: false }));
      return;
    }
    const titleValue = renameValue.trim();
    const thread = activeThread;
    setRenameDraft((current) => ({ ...current, editing: false }));
    if (thread && titleValue && titleValue !== thread.title) {
      void store.renameThread(thread.id, titleValue);
    }
  };

  const cancelRenameThread = () => {
    setRenameDraft((current) => ({ ...current, editing: false, cancel: true }));
  };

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
          {renameActive && activeThread ? (
            <Input
              ref={focusOnMount}
              className="remote-topbar-rename"

              value={renameValue}
              aria-label="Chat name"
              enterKeyHint="done"
              onChange={(event) =>
                setRenameDraft((current) => ({
                  ...current,
                  value: event.target.value,
                }))
              }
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
        {tab === "agents" && activeThread && !renameActive ? (
          <IconButton
            label="Rename chat"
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
          <RemoteSettingsView
            session={session}
            currentRoute={currentRoute}
            providerLabel={providerLabel}
            pushState={pushState}
            pushError={pushError}
            pushBusy={pushBusy}
            changePush={changePush}
            speech={speech}
            activeSpeechMode={activeSpeechMode}
            changeSpeechMode={changeSpeechMode}
            disconnecting={disconnecting}
            disconnectError={disconnectError}
            confirmDisconnect={confirmDisconnect}
            tab={tab}
          />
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
