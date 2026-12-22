import { Fragment, useEffect, useEffectEvent, useRef, useState } from "react";
import { PanelLeftClose, PanelLeftOpen, SquareTerminal, X } from "lucide-react";
import { Button, IconButton } from "../../ui";
import { showArcDialog } from "../../lib/dialog";
import type {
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


function formatWorked(startedAt: string, endedAt: string): string {
  const seconds = Math.max(1, Math.round((Date.parse(endedAt) - Date.parse(startedAt)) / 1000));
  if (seconds < 60) return `Worked for ${seconds} second${seconds === 1 ? "" : "s"}`;
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  const minuteText = `${minutes} minute${minutes === 1 ? "" : "s"}`;
  return rest ? `Worked for ${minuteText} ${rest} second${rest === 1 ? "" : "s"}` : `Worked for ${minuteText}`;
}


export default function AgentConversation({
  detail,
  subagentDetail,
  onCloseSubagent,
  project,
  projectName,
  projectPath,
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

  return (
    <section className="agents-conversation" aria-label="Conversation">
      <div className="agents-chat-topbar">
        {onToggleSidebar ? (
          <IconButton
            label={sidebarOpen ? "Hide projects" : "Show projects"}
            className="agents-chat-sidebar-toggle"
            title={sidebarOpen ? "Hide projects" : "Show projects"}
            onClick={onToggleSidebar}
          >
            {sidebarOpen ? <PanelLeftClose size={17} /> : <PanelLeftOpen size={17} />}
          </IconButton>
        ) : null}
        <span className="agents-chat-topbar-title">{projectName}</span>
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
        onProviderChange={(nextProviderId) => {
          if (busy) return;
          changeProvider(nextProviderId);
        }}
        models={models}
        hiddenModelIds={hiddenModelIds}
        modelKey={modelKey}
        variant={variant}
        permissionMode={thread.permissionMode}
        onPermissionModeChange={(mode) =>
          void store.setThreadPermissionMode(thread.id, mode)
        }
        onModelChange={(key, nextVariant) => {
          const nextModel = models.find(
            (entry) => `${entry.providerID}/${entry.modelID}` === key,
          );
          const nextVariantValue =
            nextVariant && nextModel?.variants?.includes(nextVariant)
              ? nextVariant
              : "";
          setModelKey(key);
          setVariant(nextVariantValue);
          if (providerChanged) return;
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
        }}
        providerRunning={Boolean(
          status?.running && status.instanceId === providerId,
        )}
        contextUsage={thread.contextUsage}
        contextWindow={
          thread.contextUsage?.size ?? conversationModelEntry?.contextWindow
        }
      />
        </>
      )}
    </section>
  );
}
