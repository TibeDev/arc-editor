import { Fragment, useEffect, useEffectEvent, useRef, useState } from "react";
import {
  Check,
  ChevronDown,
  PanelLeftClose,
  PanelLeftOpen,
  SquareTerminal,
  X,
} from "lucide-react";
import { Button, IconButton } from "../../ui";
import { showArcDialog } from "../../lib/dialog";
import type {
  AgentComputer,
  AgentModel,
  AgentModelRef,
  AgentProject,
  AgentProviderInstance,
  AgentSubagentDetail,
  AgentThreadDetail,
  ComposerSeed,
  OpenInEditor,
  ProviderStatus,
} from "../../lib/agents/types";
import { store, sourceOfId } from "../../lib/agents/store";
import type { AgentCatalog } from "../../lib/agents/store";
import { samePath } from "../../lib/agents/paths";
import { ensureProjectTrusted } from "../../lib/agents/trust";
import AgentApprovalCard from "./AgentApprovalCard";
import AgentComposer from "./AgentComposer";
import AgentQuestionCard from "./AgentQuestionCard";
import { useAgentsHost } from "./host";
import ProviderIcon from "./ProviderIcon";
import AgentTranscript from "./AgentTranscript";
import OpenInEditorButton from "./OpenInEditorButton";
import useMenuKeyboard from "./useMenuKeyboard";


function formatWorked(startedAt: string, endedAt: string): string {
  const seconds = Math.max(1, Math.round((Date.parse(endedAt) - Date.parse(startedAt)) / 1000));
  if (seconds < 60) return `Worked for ${seconds} second${seconds === 1 ? "" : "s"}`;
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  const minuteText = `${minutes} minute${minutes === 1 ? "" : "s"}`;
  return rest ? `Worked for ${minuteText} ${rest} second${rest === 1 ? "" : "s"}` : `Worked for ${minuteText}`;
}


function ProjectSwitcher({
  projects,
  computers,
  projectId,
  projectName,
  onSwitchProject,
}: {
  projects: AgentProject[];
  computers: AgentComputer[];
  projectId: string;
  projectName: string;
  onSwitchProject: (projectId: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLSpanElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menu = useMenuKeyboard({
    open,
    onClose: () => setOpen(false),
    rootRef,
    triggerRef,
    itemsDependency: projects.length,
  });
  const localId = computers.find((computer) => computer.local)?.id;
  const sections =
    computers.length > 0
      ? computers
          .map((computer) => ({
            id: computer.id,
            name: computer.name.trim() || "Arc computer",
            projects: projects.filter(
              (project) =>
                (project.sourceId ??
                  sourceOfId(project.id) ??
                  localId ??
                  "local") === computer.id,
            ),
          }))
          .filter((section) => section.projects.length > 0)
      : [{ id: "local", name: "", projects }];
  return (
    <span className="agents-start-project-switcher" ref={rootRef}>
      <Button
        ref={triggerRef}
        variant="ghost"
        className="agents-start-project-trigger"
        aria-haspopup="menu"
        aria-expanded={open}
        title="Switch project"
        onClick={() => setOpen((value) => !value)}
        onKeyDown={(event) => {
          if (!open && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
            event.preventDefault();
            setOpen(true);
          }
        }}
      >
        {projectName}
        <ChevronDown size={14} />
      </Button>
      {open ? (
        <div
          ref={menu.menuRef}
          className="agents-start-project-menu ui-menu"
          role="menu"
          aria-label="Switch project"
          tabIndex={-1}
          onKeyDown={menu.onMenuKeyDown}
        >
          {sections.map((section) => (
            <div
              key={section.id}
              className="agents-start-project-group"
              role="group"
              aria-label={section.name || "Projects"}
            >
              {computers.length > 0 && section.name ? (
                <div className="agents-start-project-group-label">
                  {section.name}
                </div>
              ) : null}
              {section.projects.map((project) => (
                <Button
                  key={project.id}
                  variant="ghost"
                  size="sm"
                  role="menuitemradio"
                  aria-checked={project.id === projectId}
                  className={`ui-menu-item agents-start-project-option${project.id === projectId ? " selected" : ""}`}
                  onClick={() => {
                    menu.closeAndRestore();
                    if (project.id !== projectId) onSwitchProject(project.id);
                  }}
                >
                  <span className="agents-start-project-option-label">
                    {project.name}
                  </span>
                  <span className="agents-start-project-option-path">
                    {project.path}
                  </span>
                  {project.id === projectId ? <Check size={14} /> : null}
                </Button>
              ))}
            </div>
          ))}
        </div>
      ) : null}
    </span>
  );
}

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
}) {
  const thread = detail.thread;
  const [providerId, setProviderId] = useState(thread.providerInstanceId);
  const [handoffActive, setHandoffActive] = useState(false);
  const handoffBaselineRef = useRef<number | null>(null);
  const [modelKey, setModelKey] = useState(
    thread.model ? `${thread.model.providerID}/${thread.model.modelID}` : "",
  );
  const [variant, setVariant] = useState(thread.model?.variant ?? "");
  useEffect(() => {
  // eslint-disable-next-line react/set-state-in-effect -- Syncs the selected provider and model to the thread.
    setProviderId(thread.providerInstanceId);
    setModelKey(
      thread.model ? `${thread.model.providerID}/${thread.model.modelID}` : "",
    );
    setVariant(thread.model?.variant ?? "");
  }, [thread.id, thread.model, thread.providerInstanceId]);
  useEffect(() => {
  // eslint-disable-next-line react/set-state-in-effect -- Resets handoff state for a new thread.
    setHandoffActive(false);
    handoffBaselineRef.current = null;
  }, [thread.id]);
  useEffect(() => {
    if (!handoffActive || handoffBaselineRef.current === null) return;
    if (detail.items.length > handoffBaselineRef.current + 1) {
      setHandoffActive(false);
    }
  }, [detail.items.length, handoffActive]);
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
  const conversationModels = modelsByProvider[thread.providerInstanceId] ?? [];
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
    setProviderId(nextProviderId);
    setModelKey(
      restoringThread && thread.model
        ? `${thread.model.providerID}/${thread.model.modelID}`
        : "",
    );
    setVariant(restoringThread ? (thread.model?.variant ?? "") : "");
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
  useEffect(() => {
  // eslint-disable-next-line react/set-state-in-effect -- Clears handoff once the thread is idle.
    if (!busy) setHandoffActive(false);
  }, [busy]);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!busy) return;
  // eslint-disable-next-line react/set-state-in-effect -- Starts a clock while the thread is busy.
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [busy, thread.id]);
  const elapsed = activeRun
    ? Math.max(
        0,
        Math.floor((now - Date.parse(activeRun.startedAt)) / 1000),
      )
    : 0;
  const lastItem = detail.items.at(-1);
  const activity = handoffActive
    ? "Handing over context"
    : lastItem?.kind === "tool" && lastItem.status === "running"
      ? "Running tool"
      : elapsed < 6
        ? "Thinking"
        : elapsed < 18
          ? "Planning"
          : "Building";
  const lastCompletedRun = [...detail.runs]
    .reverse()
    .find((run) => run.status === "completed" && run.endedAt);
  const workedFor = lastCompletedRun?.endedAt
    ? formatWorked(lastCompletedRun.startedAt, lastCompletedRun.endedAt)
    : "";
  const conversationModelEntry = thread.model
    ? conversationModels.find(
        (entry) =>
          entry.providerID === thread.model?.providerID &&
          entry.modelID === thread.model?.modelID,
      )
    : undefined;
  const child =
    subagentDetail && subagentDetail.subagent.threadId === thread.id
      ? subagentDetail
      : null;
  const pending = [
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
  ].sort((a, b) => a.createdAt.localeCompare(b.createdAt));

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
    setProviderId(nextProviderId);
    setModelKey(key);
    setVariant(nextVariantValue);
    void store.ensureModels(nextProviderId, composerSourceId);
    if (nextProviderId !== thread.providerInstanceId) return;
    if (!nextModel) {
      void store.setThreadModel(thread.id, null);
      return;
    }
    const ref: AgentModelRef = {
      providerID: nextModel.providerID,
      modelID: nextModel.modelID,
    };
    if (nextVariantValue) ref.variant = nextVariantValue;
    void store.setThreadModel(thread.id, ref);
  };
  const showStartScreen =
    !child && !terminalProvider && !started && pending.length === 0;
  const chatTitle = thread.title.trim() || "New chat";

  const send = async (text: string) => {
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
      handoffBaselineRef.current = detail.items.length;
      setHandoffActive(true);
    }
    try {
      if (providerChanged) {
        await store.setThreadProvider(thread.id, providerId);
      }
      await store.send(thread.id, text, selectedModel);
    } catch (error) {
      setHandoffActive(false);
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
    // eslint-disable-next-line react/set-state-in-effect -- Applies this thread's one-time composer seed.
    if (next) applySeed(next);
  }, [seed, thread.id]);

  const renderComposer = (startMode: boolean) => (
    <AgentComposer
      seedText={composerInsert}
      shortcutEnabled={focused}
      onSend={(text) => void send(text)}
      onStop={() => void store.interrupt(thread.id)}
      busy={busy}
      commands={catalogs[providerId]?.commands ?? []}
      skills={catalogs[providerId]?.skills ?? []}
      history={detail.items
        .filter((item) => item.kind === "user" && item.text)
        .map((item) => item.text ?? "")}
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
      contextUsage={startMode ? undefined : thread.contextUsage}
      contextWindow={
        startMode
          ? undefined
          : (thread.contextUsage?.size ?? conversationModelEntry?.contextWindow)
      }
      initialText={startMode ? initialDraft : ""}
      onDraftChange={startMode ? onDraftChange : undefined}
    />
  );

  return (
    <section
      className={`agents-conversation${showStartScreen ? " agents-conversation-start" : ""}`}
      aria-label="Conversation"
    >
      {!showStartScreen ? (
        <div className="agents-chat-topbar">
          {onToggleSidebar ? (
            <IconButton
              label={sidebarOpen ? "Hide projects" : "Show projects"}
              className="agents-chat-sidebar-toggle"
              title={sidebarOpen ? "Hide projects" : "Show projects"}
              onClick={onToggleSidebar}
            >
              {sidebarOpen ? (
                <PanelLeftClose size={15} />
              ) : (
                <PanelLeftOpen size={15} />
              )}
            </IconButton>
          ) : null}
          <div className="agents-chat-topbar-heading">
            <span className="agents-chat-topbar-title">{chatTitle}</span>
            <span className="agents-chat-topbar-project">{projectName}</span>
          </div>
          {host.openTerminal ? (
            <IconButton
              label="Open terminal in project"
              title="Open terminal in project"
              onClick={() => host.openTerminal?.(openPath)}
            >
              <SquareTerminal size={16} />
            </IconButton>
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
            <IconButton label="Close split" title="Close split" onClick={onClosePane}>
              <X size={16} />
            </IconButton>
          ) : null}
        </div>
      ) : null}
      {child ? (
        <>
          <div className="agents-subagent-breadcrumb">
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
          <section className="agents-empty-conversation">
            <ProviderIcon driver={terminalProvider.driver} size={28} />
            <h2>{terminalProvider.label}</h2>
            <p>
              {terminalProvider.label} chats run in a terminal on the desktop.
              Open this chat in Arc on your computer.
            </p>
          </section>
        )
      ) : showStartScreen ? (
        <div className="agents-start-screen">
          {onToggleSidebar ? (
            <div className="agents-start-actions">
              <IconButton
                label={sidebarOpen ? "Hide projects" : "Show projects"}
                title={sidebarOpen ? "Hide projects" : "Show projects"}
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
          <div className="agents-start-inner">
            <h1 className="agents-start-title">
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
        <>
          <AgentTranscript
            items={detail.items}
            questions={detail.questions}
            activity={
              busy
                ? { status: thread.uiStatus, elapsed, label: activity }
                : undefined
            }
            workedFor={busy ? "" : workedFor}
          />
          {pending.length ? (
            <div className="agents-pending">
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
        </>
      )}
    </section>
  );
}
