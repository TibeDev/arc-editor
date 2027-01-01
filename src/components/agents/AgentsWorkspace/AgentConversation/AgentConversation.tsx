import { Fragment, useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import {
  PanelBottom,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRight,
  X,
} from "lucide-react";
import { Button, IconButton, Input, Select } from "../../../../ui";
import { showArcDialog } from "../../../../lib/dialog";
import type {
  AgentAttachment,
  AgentComputer,
  AgentContextAttachment,
  AgentModel,
  AgentModelRef,
  AgentProject,
  AgentProviderInstance,
  AgentSubagentDetail,
  AgentThreadDetail,
  ComposerSeed,
  OpenInEditor,
  ProviderStatus,
} from "../../../../lib/agents/types";
import { store, sourceOfId } from "../../../../lib/agents/store";
import { rememberModelPreference } from "../../../../lib/agents/preferences";
import type { AgentCatalog } from "../../../../lib/agents/store";
import { samePath } from "../../../../lib/agents/paths";
import { ensureProjectTrusted } from "../../../../lib/agents/trust";
import AgentApprovalCard from "./AgentApprovalCard";
import AgentComposer from "./AgentComposer/AgentComposer";
import AgentQuestionCard from "./AgentQuestionCard";
import { useAgentsHost } from "../../host";
import ProviderIcon from "../../../common/ProviderIcon";
import AgentTranscript from "./AgentTranscript";
import AgentTokenReport from "./AgentTokenReport";
import OpenInEditorButton from "./OpenInEditorButton/OpenInEditorButton";
import ProjectSwitcher from "./AgentProjectSwitcher";


function formatWorked(startedAt: string, endedAt: string): string {
  const seconds = Math.max(1, Math.round((Date.parse(endedAt) - Date.parse(startedAt)) / 1000));
  if (seconds < 60) return `Worked for ${seconds} second${seconds === 1 ? "" : "s"}`;
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  const minuteText = `${minutes} minute${minutes === 1 ? "" : "s"}`;
  return rest ? `Worked for ${minuteText} ${rest} second${rest === 1 ? "" : "s"}` : `Worked for ${minuteText}`;
}

export type AgentPanelOrientation = "horizontal" | "vertical";

export default function AgentConversation({
  detail,
  subagentDetail,
  onCloseSubagent,
  project,
  projectName,
  projectPath,
  projects,
  computers,
  onSwitchProject,
  initialDraft = "",
  onDraftChange,
  sidebarOpen = true,
  onToggleSidebar,
  openInEditor,
  onOpenInEditorChange,
  onOpenInEditor,
  editors,
  allowWorktreeOpen = true,
  providers,
  status,
  modelsByProvider,
  hiddenModelIds = [],
  catalogs,
  editorWorkspace,
  dirtyPaths,
  confirmDirtyFiles,
  onSaveAllDirty,
  visible = true,
  lightSurface = false,
  seed = null,
  onClosePane,
  focused = true,
  openPanels,
  onTogglePanel,
  tokenReportEnabled = true,
  contextAttachmentsEnabled = true,
}: {
  detail: AgentThreadDetail;
  subagentDetail: AgentSubagentDetail | null;
  onCloseSubagent: () => void;
  project: AgentProject;
  projectName: string;
  projectPath: string;
  projects: AgentProject[];
  computers: AgentComputer[];
  onSwitchProject: (projectId: string) => void;
  initialDraft?: string;
  onDraftChange?: (text: string) => void;
  sidebarOpen?: boolean;
  onToggleSidebar?: () => void;
  openInEditor: OpenInEditor;
  onOpenInEditorChange: (editor: OpenInEditor) => void;
  onOpenInEditor: (editor: OpenInEditor, path: string) => void;
  editors: OpenInEditor[];
  allowWorktreeOpen?: boolean;
  providers: AgentProviderInstance[];
  status: ProviderStatus | null;
  modelsByProvider: Record<string, AgentModel[]>;
  hiddenModelIds?: string[];
  catalogs: Record<string, AgentCatalog>;
  editorWorkspace: string;
  dirtyPaths: string[];
  confirmDirtyFiles: boolean;
  onSaveAllDirty: () => Promise<boolean>;
  visible?: boolean;
  lightSurface?: boolean;
  seed?: ComposerSeed | null;
  onClosePane?: () => void;
  focused?: boolean;
  openPanels?: Partial<Record<AgentPanelOrientation, boolean>>;
  onTogglePanel?: (orientation: AgentPanelOrientation) => void;
  tokenReportEnabled?: boolean;
  contextAttachmentsEnabled?: boolean;
}) {
  const thread = detail.thread;
  const threadModelKey = thread.model
    ? `${thread.model.providerID}/${thread.model.modelID}`
    : "";
  const selectionSignature = `${thread.id}|${thread.providerInstanceId}|${threadModelKey}|${thread.model?.variant ?? ""}`;
  const [selectionDraft, setSelectionDraft] = useState(() => ({
    signature: selectionSignature,
    providerId: thread.providerInstanceId,
    modelKey: threadModelKey,
    variant: thread.model?.variant ?? "",
  }));
  const selection =
    selectionDraft.signature === selectionSignature
      ? selectionDraft
      : {
          signature: selectionSignature,
          providerId: thread.providerInstanceId,
          modelKey: threadModelKey,
          variant: thread.model?.variant ?? "",
        };
  const { providerId, modelKey, variant } = selection;
  const updateSelection = (
    patch: Partial<Pick<typeof selection, "providerId" | "modelKey" | "variant">>,
  ) => setSelectionDraft({ ...selection, ...patch, signature: selectionSignature });
  const [handoffState, setHandoffState] = useState<{
    threadId: string;
    active: boolean;
    baseline: number | null;
  }>({ threadId: thread.id, active: false, baseline: null });
  const handoff =
    handoffState.threadId === thread.id
      ? handoffState
      : { threadId: thread.id, active: false, baseline: null };
  useEffect(() => {
    if (!providerId) return;
    void store.ensureModels(
      providerId,
      sourceOfId(providerId) ??
        thread.sourceId ??
        sourceOfId(thread.id) ??
        sourceOfId(thread.projectId),
    );
  }, [thread.id, providerId, thread.sourceId, thread.projectId]);
  const models = modelsByProvider[providerId] ?? [];
  const providerChanged = providerId !== thread.providerInstanceId;
  const host = useAgentsHost();
  const openPath = allowWorktreeOpen ? thread.worktreePath ?? projectPath : projectPath;
  const selectedProvider = providers.find((entry) => entry.id === providerId);
  const terminalProvider =
    selectedProvider?.kind === "terminal" ? selectedProvider : undefined;
  const started = detail.items.length > 0;
  const composerProviders = started
    ? providers.filter((entry) => entry.kind !== "terminal")
    : providers;
  const changeProvider = (nextProviderId: string) => {
    const restoringThread = nextProviderId === thread.providerInstanceId;
    updateSelection({
      providerId: nextProviderId,
      modelKey:
        restoringThread && thread.model
          ? `${thread.model.providerID}/${thread.model.modelID}`
          : "",
      variant: restoringThread ? (thread.model?.variant ?? "") : "",
    });
    void store.ensureModels(
      nextProviderId,
      sourceOfId(nextProviderId) ??
        thread.sourceId ??
        sourceOfId(thread.id) ??
        sourceOfId(thread.projectId),
    );
  };
  const activeRun = [...detail.runs]
    .reverse()
    .find((run) =>
      ["starting", "running", "waiting"].includes(run.status),
    );
  const busy = thread.uiStatus === "working" || Boolean(activeRun);
  const handoffActive =
    handoff.active &&
    busy &&
    handoff.baseline !== null &&
    detail.items.length <= handoff.baseline + 1;
  const lastCompletedRun = [...detail.runs]
    .reverse()
    .find((run) => run.status === "completed" && run.endedAt);
  const workedFor = lastCompletedRun?.endedAt
    ? formatWorked(lastCompletedRun.startedAt, lastCompletedRun.endedAt)
    : "";
  const child =
    subagentDetail && subagentDetail.subagent.threadId === thread.id
      ? subagentDetail
      : null;
  const pending = useMemo(
    () =>
      [
        ...detail.approvals
          .filter((approval) => !approval.decision)
          .map((approval) => ({
            kind: "approval" as const,
            createdAt: approval.createdAt,
            approval,
          })),
        ...detail.questions
          .filter((question) => question.status === "pending")
          .map((question) => ({
            kind: "question" as const,
            createdAt: question.createdAt,
            question,
          })),
      ].sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
    [detail.approvals, detail.questions],
  );
  const composerHistory = useMemo(
    () =>
      detail.items
        .filter((item) => item.kind === "user" && item.text)
        .map((item) => item.text ?? ""),
    [detail.items],
  );

  const selectedModel: AgentModelRef | undefined = (() => {
    const model = models.find(
      (entry) => `${entry.providerID}/${entry.modelID}` === modelKey,
    );
    if (model) {
      const ref: AgentModelRef = {
        providerID: model.providerID,
        modelID: model.modelID,
      };
      if (variant && model.variants?.includes(variant)) ref.variant = variant;
      return ref;
    }
    return providerChanged ? undefined : thread.model;
  })();
  const composerSourceId =
    thread.sourceId ?? sourceOfId(thread.id) ?? sourceOfId(thread.projectId);
  const changeModel = ({
    providerId: nextProviderId,
    modelKey: key,
    variant: nextVariant,
  }: {
    providerId: string;
    modelKey: string;
    variant?: string;
  }) => {
    const nextModel = (modelsByProvider[nextProviderId] ?? []).find(
      (entry) => `${entry.providerID}/${entry.modelID}` === key,
    );
    const nextVariantValue =
      nextVariant && nextModel?.variants?.includes(nextVariant)
        ? nextVariant
        : "";
    updateSelection({
      providerId: nextProviderId,
      modelKey: key,
      variant: nextVariantValue,
    });
    void store.ensureModels(nextProviderId, composerSourceId);
    let ref: AgentModelRef | null = null;
    if (nextModel) {
      ref = {
        providerID: nextModel.providerID,
        modelID: nextModel.modelID,
      };
      if (nextVariantValue) ref.variant = nextVariantValue;
    }
    if (ref) {
      rememberModelPreference({
        providerInstanceId: nextProviderId,
        model: ref,
      });
    }
    if (nextProviderId !== thread.providerInstanceId) return;
    if (!ref) {
      void store.setThreadModel(thread.id, null);
      return;
    }
    void store.setThreadModel(thread.id, ref);
  };
  const showStartScreen =
    !child && !terminalProvider && !started && pending.length === 0;
  const chatTitle = thread.title.trim() || "New chat";
  const [tokenReportOpen, setTokenReportOpen] = useState(false);
  const [freshMenuOpen, setFreshMenuOpen] = useState(false);
  const [freshError, setFreshError] = useState("");
  const freshMode = thread.freshModeOverride ?? "";
  const freshThreshold = thread.freshThresholdOverride;

  const send = async (
    text: string,
    attachments?: AgentAttachment[],
    context?: AgentContextAttachment[],
  ) => {
    if (!(await ensureProjectTrusted(project))) return;
    if (
      confirmDirtyFiles &&
      dirtyPaths.length > 0 &&
      samePath(editorWorkspace, projectPath)
    ) {
      const choice = await showArcDialog({
        title: "Unsaved editor changes",
        message: `${dirtyPaths.length} file${dirtyPaths.length === 1 ? "" : "s"} have unsaved changes in this project. The agent may read files from disk.`,
        buttons: [
          { label: "Save all", value: "save", primary: true },
          { label: "Cancel", value: "cancel" },
          { label: "Send anyway", value: "send" },
        ],
      });
      if (!choice || choice === "cancel") return;
      if (choice === "save" && !(await onSaveAllDirty())) return;
    }
    if (providerChanged || thread.handoffPending) {
      setHandoffState({
        threadId: thread.id,
        active: true,
        baseline: detail.items.length,
      });
    }
    try {
      if (providerChanged) {
        await store.setThreadProvider(thread.id, providerId);
      }
      await store.send(thread.id, text, selectedModel, attachments, context);
    } catch (error) {
      setHandoffState((current) =>
        current.threadId === thread.id ? { ...current, active: false } : current,
      );
      throw error;
    }
  };

  const [composerInsert, setComposerInsert] = useState<{
    id: number;
    text: string;
  } | null>(null);
  const applySeed = useEffectEvent((next: ComposerSeed) => {
    if (next.autoSend) void send(next.text);
    else setComposerInsert({ id: next.id, text: next.text });
  });
  useEffect(() => {
    if (seed?.threadId !== thread.id) return;
    const next = store.takeComposerSeed(thread.id);
    if (!next) return;
    const timer = window.setTimeout(() => applySeed(next), 0);
    return () => window.clearTimeout(timer);
  }, [seed, thread.id]);

  const renderComposer = (startMode: boolean) => (
    <AgentComposer
      seedText={composerInsert}
      shortcutEnabled={focused}
      onSend={(text, attachments, context) => send(text, attachments, context)}
      onStop={() => void store.interrupt(thread.id)}
      busy={busy}
      commands={catalogs[providerId]?.commands ?? []}
      skills={catalogs[providerId]?.skills ?? []}
      history={composerHistory}
      providers={composerProviders}
      providerId={providerId}
      projectPath={projectPath}
      sourceId={composerSourceId}
      onProviderChange={(nextProviderId) => {
        if (busy) return;
        changeProvider(nextProviderId);
      }}
      hiddenModelIds={hiddenModelIds}
      modelKey={modelKey}
      variant={variant}
      permissionMode={thread.permissionMode}
      onPermissionModeChange={(mode) =>
        void store.setThreadPermissionMode(thread.id, mode)
      }
      onModelChange={changeModel}
      providerRunning={Boolean(
        status?.running && status.instanceId === providerId,
      )}
      initialText={startMode ? initialDraft : ""}
      onDraftChange={startMode ? onDraftChange : undefined}
      className={startMode ? "p-0! bg-transparent!" : undefined}
      dock={!startMode}
      contextAttachmentsEnabled={contextAttachmentsEnabled}
      tokenReportEnabled={tokenReportEnabled}
      contextUsage={thread.contextUsage}
      tokenReportOpen={tokenReportOpen}
      onToggleTokenReport={() => setTokenReportOpen((open) => !open)}
    />
  );

  const stageRef = useRef<HTMLDivElement>(null);
  const dockRef = useRef<HTMLDivElement>(null);
  const stageKey = showStartScreen
    ? "start"
    : child
      ? "child"
      : terminalProvider
        ? "terminal"
        : "conversation";
  useEffect(() => {
    const stage = stageRef.current;
    const dock = dockRef.current;
    if (!stage || !dock) return;
    const update = () => {
      const transcript = stage.querySelector<HTMLElement>(".agents-transcript");
      const atBottom =
        transcript !== null &&
        transcript.scrollHeight - transcript.scrollTop - transcript.clientHeight < 48;
      stage.style.setProperty(
        "--agents-dock-height",
        `${Math.ceil(dock.getBoundingClientRect().height)}px`,
      );
      stage.style.setProperty(
        "--space-agents-dock-height",
        `${Math.ceil(dock.getBoundingClientRect().height)}px`,
      );
      if (atBottom && transcript) transcript.scrollTop = transcript.scrollHeight;
    };
    update();
    const observer =
      typeof ResizeObserver === "undefined"
        ? null
        : new ResizeObserver(update);
    observer?.observe(dock);
    window.addEventListener("resize", update);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", update);
      stage.style.removeProperty("--agents-dock-height");
      stage.style.removeProperty("--space-agents-dock-height");
    };
  }, [stageKey]);

  return (
    <section
      className={`agents-conversation flex-1 min-w-0 flex flex-col bg-app-canvas${showStartScreen ? " agents-conversation-start" : ""}`}
      aria-label="Conversation"
    >
      {!showStartScreen ? (
        <div className="agents-chat-topbar flex items-center gap-sm min-h-[calc(var(--space-xs)*12)] px-xl py-xs border-b border-app-border">
          {onToggleSidebar ? (
            <IconButton
              label={sidebarOpen ? "Hide projects" : "Show projects"}
              className="agents-chat-sidebar-toggle flex-none!"
              onClick={onToggleSidebar}
            >
              {sidebarOpen ? (
                <PanelLeftClose size={15} />
              ) : (
                <PanelLeftOpen size={15} />
              )}
            </IconButton>
          ) : null}
          <div className="agents-chat-topbar-heading flex-1 min-w-0 flex items-center">
            <span className="agents-chat-topbar-title min-w-0 truncate text-app-text text-lg font-medium leading-tight">{chatTitle}</span>
          </div>
          {onTogglePanel ? (
            <>
              <IconButton
                label="Split panel right"
                active={openPanels?.horizontal === true}
                onClick={() => onTogglePanel("horizontal")}
              >
                <PanelRight size={16} />
              </IconButton>
              <IconButton
                label="Split panel below"
                active={openPanels?.vertical === true}
                onClick={() => onTogglePanel("vertical")}
              >
                <PanelBottom size={16} />
              </IconButton>
            </>
          ) : null}
          {!terminalProvider ? (
            <div className="relative">
              <Button
                size="sm"
                variant="ghost"
                aria-expanded={freshMenuOpen}
                onClick={() => setFreshMenuOpen((open) => !open)}
              >
                Fresh{typeof thread.freshCount === "number" && thread.freshCount > 0 ? ` (${thread.freshCount})` : ""}
              </Button>
              {freshMenuOpen && (
                <div className="agents-fresh-menu absolute right-0 top-full z-popover mt-xs w-[calc(var(--space-3xl)*10)] flex flex-col gap-sm p-lg border border-app-border rounded-lg bg-app-raised shadow-md">
                  <div className="flex flex-col gap-xs text-app-muted text-sm">
                    <span>Fresh session mode</span>
                    <Select
                      ariaLabel="Fresh session mode"
                      value={freshMode}
                      options={[
                        { value: "", label: "Use global default" },
                        { value: "off", label: "Off" },
                        { value: "manual", label: "Manual" },
                        { value: "auto", label: "Automatic" },
                      ]}
                      onChange={(value) => {
                        void store
                          .setThreadPolicy(
                            thread.id,
                            value ? (value as "off" | "manual" | "auto") : null,
                            freshThreshold ?? null,
                          )
                          .catch((policyError: unknown) =>
                            setFreshError(policyError instanceof Error ? policyError.message : "Could not update fresh policy."),
                          );
                      }}
                    />
                  </div>
                  <div className="flex flex-col gap-xs text-app-muted text-sm">
                    <span>Threshold override (%)</span>
                    <Input
                      type="number"
                      min={50}
                      max={95}
                      value={freshThreshold ?? ""}
                      placeholder="Inherit"
                      aria-label="Fresh session threshold override"
                      onChange={(event) => {
                        const raw = event.target.value.trim();
                        const value = raw ? Math.min(95, Math.max(50, Number(raw) || 80)) : null;
                        void store
                          .setThreadPolicy(thread.id, freshMode ? freshMode : null, value)
                          .catch((policyError: unknown) =>
                            setFreshError(policyError instanceof Error ? policyError.message : "Could not update fresh policy."),
                          );
                      }}
                    />
                  </div>
                  <span className="text-app-muted text-sm">Fresh sessions in this chat: {thread.freshCount ?? 0}</span>
                  <Button
                    size="sm"
                    disabled={busy || Boolean(thread.freshSessionPending)}
                    onClick={() => {
                      setFreshError("");
                      setFreshMenuOpen(false);
                      void store.freshSession(thread.id).catch((error: unknown) =>
                        setFreshError(
                          error instanceof Error
                            ? error.message
                            : "Could not start a fresh session.",
                        ),
                      );
                    }}
                  >
                    Continue in fresh session
                  </Button>
                </div>
              )}
            </div>
          ) : null}
          <OpenInEditorButton
            editor={openInEditor}
            editors={editors}
            targetPath={openPath}
            onOpen={onOpenInEditor}
            onChange={onOpenInEditorChange}
            lightSurface={lightSurface}
          />
          {onClosePane ? (
            <IconButton label="Close split" onClick={onClosePane}>
              <X size={16} />
            </IconButton>
          ) : null}
        </div>
      ) : null}
      {child ? (
        <>
          <div className="agents-subagent-breadcrumb flex items-center gap-sm px-xl py-[calc(var(--space-xs)+2px)] border-b border-app-border text-app-muted text-md">
            <Button variant="ghost" size="sm" onClick={onCloseSubagent}>
              Back
            </Button>
            <span>Parent chat / {child.subagent.title}</span>
          </div>
          <AgentTranscript items={child.items} />
        </>
      ) : terminalProvider ? (
        host.renderTerminalPane ? (
          <Fragment key={`${thread.id}:${terminalProvider.id}`}>
            {host.renderTerminalPane({
              thread,
              project,
              provider: terminalProvider,
              providers,
              started,
              workingPath: thread.worktreePath ?? projectPath,
              visible,
              onProviderChange: changeProvider,
            })}
          </Fragment>
        ) : (
          <section className="agents-empty-conversation flex-1 flex flex-col items-center justify-center gap-sm p-[calc(var(--space-3xl)-2px)] text-center text-app-secondary agents-max-760:px-xl agents-max-760:py-[calc(var(--space-xl)+var(--space-xs))] agents-max-420:px-sm agents-max-420:py-xl">
            <ProviderIcon driver={terminalProvider.driver} size={28} />
            <h2 className="m-0 text-2xl text-app-text">{terminalProvider.label}</h2>
            <p className="max-w-[calc(var(--space-xs)*110)] m-0 text-xl leading-[calc(var(--leading-normal)*1.066667)] text-app-muted">
              {terminalProvider.label} chats run in a terminal on the desktop.
              Open this chat in Arc on your computer.
            </p>
          </section>
        )
      ) : showStartScreen ? (
        <div className="agents-start-screen relative flex-1 min-h-0 overflow-y-auto scrollbar-none flex p-2xl agents-max-760:p-xl agents-max-520:px-lg agents-max-520:py-xl">
          {onToggleSidebar ? (
            <div className="agents-start-actions absolute top-sm left-sm z-content">
              <IconButton
                label={sidebarOpen ? "Hide projects" : "Show projects"}
                onClick={onToggleSidebar}
              >
                {sidebarOpen ? (
                  <PanelLeftClose size={15} />
                ) : (
                  <PanelLeftOpen size={15} />
                )}
              </IconButton>
            </div>
          ) : null}
          <div className="agents-start-inner w-[min(100%,calc(var(--space-xs)*180))] m-auto flex flex-col gap-xl">
            <h1 className="agents-start-title m-0 flex items-center justify-center flex-wrap gap-xs text-app-text text-3xl font-medium leading-tight text-center agents-max-520:text-2xl">
              <ProjectSwitcher
                projects={projects}
                computers={computers}
                projectId={project.id}
                projectName={projectName}
                onSwitchProject={onSwitchProject}
              />
            </h1>
            {renderComposer(true)}
          </div>
        </div>
      ) : (
        <div className="agents-conversation-stage relative flex-1 min-w-0 min-h-0 flex flex-col" ref={stageRef}>
          <AgentTranscript
            className="pb-[calc(var(--space-agents-dock-height,calc(var(--space-3xl)*4))_+_var(--space-xl))]!"
            items={detail.items}
            questions={detail.questions}
            activity={
              busy
                ? {
                    status: thread.uiStatus,
                    startedAt: activeRun?.startedAt ?? thread.updatedAt,
                    handoffActive,
                    runningTool:
                      !handoffActive &&
                      detail.items.at(-1)?.kind === "tool" &&
                      detail.items.at(-1)?.status === "running",
                  }
                : undefined
            }
            workedFor={busy ? "" : workedFor}
          />
          <div className="agents-conversation-dock absolute right-0 bottom-0 left-0 z-message flex flex-col pointer-events-none" ref={dockRef}>
            {freshError ? (
              <div className="agents-fresh-error pointer-events-auto flex items-center justify-between gap-sm mx-auto mb-xs px-lg py-xs border border-app-border rounded-lg bg-app-raised text-app-error text-sm" role="alert">
                <span>{freshError}</span>
                <Button size="sm" variant="ghost" onClick={() => setFreshError("")}>Dismiss</Button>
              </div>
            ) : null}
            {thread.freshSessionPending ? (
              <div className="agents-fresh-status pointer-events-auto flex items-center gap-sm mx-auto mb-xs px-lg py-xs border border-app-border rounded-lg bg-app-raised text-app-secondary text-sm" role="status">
                <span>Preparing fresh session</span>
                {thread.handoffNote ? <span className="min-w-0 truncate text-app-muted">{thread.handoffNote}</span> : null}
              </div>
            ) : thread.handoffPending && !providerChanged ? (
              <div className="agents-fresh-status pointer-events-auto flex items-center gap-sm mx-auto mb-xs px-lg py-xs border border-app-border rounded-lg bg-app-raised text-app-secondary text-sm" role="status">
                <span>Fresh session ready; the next message continues here with the handoff.</span>
              </div>
            ) : null}
            {tokenReportOpen && tokenReportEnabled ? (
              <div className="pointer-events-auto mx-auto mb-sm w-full max-w-[calc(var(--space-xs)*180)]">
                <AgentTokenReport detail={detail} onClose={() => setTokenReportOpen(false)} />
              </div>
            ) : null}
            {pending.length ? (
              <div className="agents-pending pointer-events-auto flex-none flex flex-col gap-sm mx-auto px-0 py-sm border-t border-app-border rounded-xl bg-[color-mix(in_srgb,var(--app-surface)_92%,transparent)] max-h-[calc(46vh_+_var(--space-xs)*0)] overflow-y-auto scrollbar-none w-[calc(100%_-_var(--space-3xl)*2)] max-w-[calc(var(--space-xs)*240_-_var(--space-3xl)*2)] agents-max-760:w-[calc(100%_-_var(--space-sm)*2)] agents-max-760:max-w-[calc(var(--space-xs)*240_-_var(--space-sm)*2)] agents-max-420:w-[calc(100%_-_var(--space-xs)*2)] agents-max-420:max-w-[calc(var(--space-xs)*240_-_var(--space-xs)*2)]">
                {pending.map((entry) =>
                  entry.kind === "approval" ? (
                    <AgentApprovalCard
                      key={entry.approval.id}
                      approval={entry.approval}
                      onRespond={(decision) =>
                        void store.respondApproval(entry.approval.id, decision)
                      }
                    />
                  ) : (
                    <AgentQuestionCard
                      key={entry.question.id}
                      question={entry.question}
                      onRespond={(answers) =>
                        void store.respondQuestion(entry.question.id, answers)
                      }
                      onReject={() =>
                        void store.rejectQuestion(entry.question.id)
                      }
                    />
                  ),
                )}
              </div>
            ) : null}
            {renderComposer(false)}
          </div>
        </div>
      )}
    </section>
  );
}
