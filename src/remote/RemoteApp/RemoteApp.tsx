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

const CENTER_CLASSES =
  "remote-center flex h-full flex-col items-center justify-center gap-[10px] p-2xl text-center text-app-muted";
const CENTER_TITLE_CLASSES = "m-0 text-3xl font-medium text-app-text";
const CENTER_TEXT_CLASSES = "m-0 max-w-[420px] text-sm leading-[1.6]";
const ERROR_CLASSES =
  "remote-error px-[calc(var(--space-sm)_+_var(--space-xs))] py-[10px] text-sm whitespace-pre-wrap text-app-error";
const NAV_ITEM_CLASSES =
  "remote-nav-item relative flex h-auto w-full min-h-[52px] flex-col items-center justify-center gap-[3px] rounded-md bg-transparent px-xs py-[2px] text-xs font-medium text-app-muted hover:bg-app-hover hover:text-app-text aria-[current=page]:bg-app-selected aria-[current=page]:text-app-text aria-[current=page]:hover:bg-app-selected aria-[current=page]:hover:text-app-text aria-[current=page]:shadow-[inset_0_1px_0_var(--app-highlight)] disabled:cursor-default disabled:opacity-50 min-[1000px]:min-h-[46px] min-[1000px]:flex-row min-[1000px]:justify-start min-[1000px]:gap-[11px] min-[1000px]:px-[calc(var(--space-sm)_+_var(--space-xs))] min-[1000px]:py-0 min-[1000px]:text-md";
const NAV_BADGE_CLASSES =
  "remote-nav-badge absolute top-[5px] right-[calc(50%_-_22px)] min-w-[18px] rounded-pill bg-app-accent px-[5px] text-center text-[10px] font-medium leading-[18px] text-app-accent-text shadow-[0_1px_3px_rgba(0,0,0,0.5)] min-[1000px]:static min-[1000px]:ml-auto";
const TOPBAR_CLASSES =
  "remote-topbar flex-none flex items-center gap-sm min-h-[52px] border-b border-app-border bg-[color-mix(in_srgb,var(--app-canvas)_88%,transparent)] px-sm py-xs backdrop-blur-[16px] backdrop-saturate-[1.2] min-[1000px]:col-span-full min-[1000px]:row-start-1 min-[1000px]:px-[20px]";
const BOTTOM_NAV_CLASSES =
  "remote-bottom-nav flex-none grid grid-cols-5 gap-[calc(var(--space-xs)_*_0.5)] border-t border-app-border bg-[color-mix(in_srgb,var(--app-canvas)_88%,transparent)] px-sm pt-[6px] pb-[calc(6px_+_var(--sab))] shadow-[inset_0_1px_0_var(--app-highlight)] backdrop-blur-[16px] backdrop-saturate-[1.2] min-[1000px]:col-start-1 min-[1000px]:row-start-3 min-[1000px]:flex min-[1000px]:flex-col min-[1000px]:items-stretch min-[1000px]:gap-xs min-[1000px]:border-t-0 min-[1000px]:border-r min-[1000px]:border-app-border min-[1000px]:p-[calc(var(--space-sm)_+_var(--space-xs))] min-[1000px]:shadow-none";
const SHELL_CLASSES =
  "remote-shell flex flex-col h-[var(--app-vh,100dvh)] min-h-0 overflow-hidden pt-[var(--sat)] pl-[var(--sal)] pr-[var(--sar)] min-[1000px]:grid min-[1000px]:grid-cols-[216px_minmax(0,1fr)] min-[1000px]:grid-rows-[auto_auto_minmax(0,1fr)] min-[1000px]:pb-[var(--sab)]";

const navItemClass = (active: boolean) =>
  [NAV_ITEM_CLASSES, active ? "active" : ""].filter(Boolean).join(" ");

const navIconClass = (active: boolean) =>
  active ? "flex-none text-app-accent" : "flex-none";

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
      <div className={CENTER_CLASSES}>
        <h1 className={CENTER_TITLE_CLASSES}>Arc Remote</h1>
        <p className={[ERROR_CLASSES, "m-0 max-w-[420px] leading-[1.6]"].join(" ")}>{error}</p>
        <p className={CENTER_TEXT_CLASSES}>Open the Remote panel in Arc and share the access link again.</p>
      </div>
    );
  }

  if (!session) {
    return (
      <div className={CENTER_CLASSES}>
        <h1 className={CENTER_TITLE_CLASSES}>Arc Remote</h1>
        <p className={CENTER_TEXT_CLASSES}>Connecting…</p>
      </div>
    );
  }

  return (
    <div className={SHELL_CLASSES}>
      <p className="remote-sr-only sr-only" aria-live="polite">
        {title}, {subtitle}
      </p>
      <header className={TOPBAR_CLASSES}>
        <div className="remote-topbar-text flex-1 min-w-0 flex flex-col gap-px">
          {renameActive && activeThread ? (
            <Input
              ref={focusOnMount}
              variant="touch"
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
            <h1 className="remote-topbar-title m-0 truncate text-xl font-medium text-app-text">{title}</h1>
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
      <div className="remote-banners flex-none flex flex-col empty:hidden min-[1000px]:col-span-full min-[1000px]:row-start-2">
        {connection === "closed" && (
          <div className="remote-banner bg-app-warning text-app-warning-ink px-[calc(var(--space-sm)_+_var(--space-xs))] py-[6px] text-sm" role="status">
            Reconnecting to Arc…
          </div>
        )}
        {insecureTailscale && (
          <div className="remote-banner bg-app-warning text-app-warning-ink px-[calc(var(--space-sm)_+_var(--space-xs))] py-[6px] text-sm" role="status">
            HTTPS is recommended for full browser features on Tailscale.
          </div>
        )}
      </div>
      <main className="remote-main flex min-h-0 flex-1 *:min-h-0 *:flex-1 min-[1000px]:col-start-2 min-[1000px]:row-start-3 min-[1000px]:min-w-0">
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
      <nav className={BOTTOM_NAV_CLASSES} aria-label="Arc navigation">
        {!wide ? (
          <button
            type="button"
            className={navItemClass(panelOpen)}
            onClick={toggleChats}
            aria-label="Projects"
            aria-expanded={panelOpen}
            aria-current={panelOpen ? "page" : undefined}
          >
            <PanelLeft size={20} className={navIconClass(panelOpen)} />
            <span>Projects</span>
          </button>
        ) : null}
        <button
          type="button"
          className={navItemClass(chatActive)}
          onClick={showAgents}
          aria-label={pending ? `Chat, ${pending} pending` : "Chat"}
          aria-current={chatActive ? "page" : undefined}
        >
          <MessagesSquare size={20} className={navIconClass(chatActive)} />
          <span>Chat</span>
          {pending > 0 && (
            <span className={NAV_BADGE_CLASSES} aria-hidden="true">
              {pending}
            </span>
          )}
        </button>
        <IconButton
          label="Issues"
          variant="nav"
          className={["remote-nav-item", tab === "issues" ? "active" : ""].filter(Boolean).join(" ")}
          onClick={showIssues}
          aria-current={tab === "issues" ? "page" : undefined}
        >
          <CircleDot size={20} className={navIconClass(tab === "issues")} />
          <span>Issues</span>
        </IconButton>
        <button
          type="button"
          className={navItemClass(tab === "files")}
          onClick={showFiles}
          aria-current={tab === "files" ? "page" : undefined}
        >
          <FolderTree size={20} className={navIconClass(tab === "files")} />
          <span>Files</span>
        </button>
        <button
          type="button"
          className={navItemClass(tab === "settings")}
          onClick={showSettings}
          aria-label="Settings"
          aria-current={tab === "settings" ? "page" : undefined}
        >
          <Settings size={20} className={navIconClass(tab === "settings")} />
          <span>Settings</span>
        </button>
      </nav>
    </div>
  );
}
