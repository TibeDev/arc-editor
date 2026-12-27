import { memo, useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, Check, ChevronRight, Copy, Info, Wrench } from "lucide-react";
import { Button, useTransientState } from "../../../../ui";
import type {
  AgentItem,
  AgentQuestion,
  AgentUiStatus,
} from "../../../../lib/agents/types";
import AgentMarkdown from "./AgentMarkdown";
import AgentQuestionCard from "./AgentQuestionCard";
import AgentStatusDot from "../../common/AgentStatusDot";
import AgentVisualCard from "./AgentVisualCard";
import { copyText } from "../../../../lib/agents/sanitize";

function formatValue(value: unknown): string {
  if (value === undefined) return "";
  if (typeof value === "string") return value;
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

function ToolItem({ item }: { item: AgentItem }) {
  const status = item.status ?? "running";
  return (
    <article className={`agents-tool agents-tool-${status} border border-app-border-subtle rounded-lg bg-app-surface p-sm text-md transition-colors duration-fast ease-standard hover:border-app-border`}>
      <header className="flex items-center gap-sm">
        <Wrench size={14} />
        <strong className="text-app-secondary font-medium">{item.name ?? "tool"}</strong>
        <span className={`ml-auto ${
          status === "running"
            ? "text-app-warning"
            : status === "success"
              ? "text-app-accent-strong"
              : status === "failed"
                ? "text-app-error"
                : "text-app-muted"
        }`}>{status}</span>
      </header>
      {item.input !== undefined && item.input !== null ? (
        <details className="group">
          <summary className="flex items-center gap-xs min-h-control-md px-xs rounded-sm text-app-muted text-sm cursor-pointer hover:bg-app-hover hover:text-app-text focus-visible:outline-1 focus-visible:outline-app-focus-ring focus-visible:outline-offset-1">
            <ChevronRight
              size={14}
              className="agents-disclosure-chevron group-open:rotate-90 flex-none"
              aria-hidden="true"
            />
            Input
          </summary>
          <pre className="max-h-[calc(var(--space-xs)*65)] overflow-auto scrollbar-none mt-[calc(var(--space-sm)-1px)] mb-0 p-sm bg-app-canvas rounded-sm font-code">{formatValue(item.input)}</pre>
        </details>
      ) : null}
      {item.output !== undefined && item.output !== null ? (
        <details className="group">
          <summary className="flex items-center gap-xs min-h-control-md px-xs rounded-sm text-app-muted text-sm cursor-pointer hover:bg-app-hover hover:text-app-text focus-visible:outline-1 focus-visible:outline-app-focus-ring focus-visible:outline-offset-1">
            <ChevronRight
              size={14}
              className="agents-disclosure-chevron group-open:rotate-90 flex-none"
              aria-hidden="true"
            />
            Output
          </summary>
          <pre className="max-h-[calc(var(--space-xs)*65)] overflow-auto scrollbar-none mt-[calc(var(--space-sm)-1px)] mb-0 p-sm bg-app-canvas rounded-sm font-code">{formatValue(item.output)}</pre>
        </details>
      ) : null}
    </article>
  );
}

function formatElapsed(seconds: number): string {
  const safe = Math.max(1, Math.floor(seconds));
  if (safe < 60) return `${safe} second${safe === 1 ? "" : "s"}`;
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const rest = safe % 60;
  const parts: string[] = [];
  if (hours) parts.push(`${hours} hour${hours === 1 ? "" : "s"}`);
  if (minutes) parts.push(`${minutes} minute${minutes === 1 ? "" : "s"}`);
  if (rest && !hours) parts.push(`${rest} second${rest === 1 ? "" : "s"}`);
  return parts.join(" ") || "1 minute";
}

function activityLabel(items: AgentItem[]): string {
  const tools = items.filter((item) => item.kind === "tool");
  const reasoning = items.some((item) => Boolean(item.reasoning));
  if (tools.some((item) => (item.status ?? "running") === "running")) {
    return "Working";
  }
  const toolText =
    tools.length === 0
      ? ""
      : `${tools.length} tool${tools.length === 1 ? "" : "s"}`;
  if (reasoning && toolText) return `Reasoning + ${toolText}`;
  if (reasoning) return "Reasoning";
  return toolText || "Activity";
}

function elapsedSecondsSince(startedAt: string): number {
  return Math.max(0, Math.floor((Date.now() - Date.parse(startedAt)) / 1000));
}

function ActivityStatus({
  status,
  startedAt,
  handoffActive,
  runningTool,
}: {
  status: AgentUiStatus;
  startedAt: string;
  handoffActive: boolean;
  runningTool: boolean;
}) {
  const [elapsed, setElapsed] = useState(() => elapsedSecondsSince(startedAt));
  useEffect(() => {
    const timer = window.setInterval(
      () => setElapsed(elapsedSecondsSince(startedAt)),
      1000,
    );
    return () => window.clearInterval(timer);
  }, [startedAt]);
  const label = handoffActive
    ? "Handing over context"
    : runningTool
      ? "Running tool"
      : elapsed < 6
        ? "Thinking"
        : elapsed < 18
          ? "Planning"
          : "Building";
  return (
    <div className="agents-activity flex items-center gap-sm text-app-muted text-sm" role="status">
      <span className={`inline-flex items-center justify-center flex-none ${
        status === "working"
          ? "text-app-accent-strong"
          : status === "needs-input"
            ? "text-app-warning"
            : status === "error"
              ? "text-app-error"
              : "text-app-muted"
      } [&_.agents-status-icon]:inline-flex [&_.agents-status-icon]:items-center [&_.agents-status-icon]:justify-center`}>
        <AgentStatusDot status={status} />
      </span>
      <span>
        Working for {formatElapsed(elapsed)} · {label}
      </span>
    </div>
  );
}

function ActivityGroup({ items }: { items: AgentItem[] }) {
  return (
    <details className="agents-activity-group group mb-0 text-md">
      <summary className="flex items-center gap-xs w-fit max-w-full min-h-control-md -ml-xs pr-sm pl-0 rounded-sm cursor-pointer text-app-muted text-md transition-colors duration-fast ease-standard hover:bg-app-hover hover:text-app-text focus-visible:outline-1 focus-visible:outline-app-focus-ring focus-visible:outline-offset-1">
        <ChevronRight
          size={14}
          className="agents-disclosure-chevron group-open:rotate-90 flex-none"
          aria-hidden="true"
        />
        {activityLabel(items)}
      </summary>
      <div className="agents-activity-group-body flex flex-col gap-sm mt-xs pl-lg border-l-2 border-app-border">
        {items.map((item) =>
          item.kind === "tool" ? (
            <ToolItem key={item.id} item={item} />
          ) : (
            <p key={item.id} className="agents-activity-group-reasoning m-0 whitespace-pre-wrap wrap-anywhere text-app-muted">
              {item.reasoning}
            </p>
          ),
        )}
      </div>
    </details>
  );
}

function CopyButton({ text }: { text: string }) {
  const { active: copied, show } = useTransientState();
  return (
    <Button
      variant="ghost"
      size="sm"
      className="agents-message-action min-h-control-md! inline-flex items-center gap-xs px-sm rounded-lg! bg-transparent! text-app-muted! text-md! enabled:hover:bg-app-selected! enabled:hover:text-app-text!"
      aria-label={copied ? "Copied" : "Copy response"}
      onClick={() => {
        void copyText(text)
          .then(show)
          .catch(() => undefined);
      }}
    >
      {copied ? <Check size={14} /> : <Copy size={14} />}
      {copied ? "Copied" : "Copy"}
    </Button>
  );
}

function AssistantItem({ item }: { item: AgentItem }) {
  const text = item.text ?? "";
  return (
    <article className="agents-message agents-message-assistant block max-w-full text-lg leading-[calc(var(--leading-normal)*1.1)]">
      {text ? <AgentMarkdown text={text} /> : null}
      {text ? (
        <div className="agents-message-actions flex gap-sm mt-xs">
          <CopyButton text={text} />
        </div>
      ) : null}
    </article>
  );
}

function ItemView({ item }: { item: AgentItem }) {
  if (item.kind === "user") {
    const attachments = item.attachments ?? [];
    return (
      <article className="agents-message agents-message-user flex justify-end">
        <div className="agents-message-bubble max-w-[calc(76%+var(--space-xs)*0)] agents-max-520:max-w-[calc(92%+var(--space-xs)*0)] px-xl py-lg rounded-xl bg-app-raised border border-app-border-subtle whitespace-pre-wrap wrap-anywhere text-lg leading-[calc(var(--leading-normal)*1.1)]">
          {item.text ? item.text : null}
          {attachments.length ? (
            <div className="agents-message-attachments flex flex-wrap gap-sm mt-sm first:mt-0">
              {attachments.map((attachment, index) => (
                <img
                  key={`${attachment.name}-${index}`}
                  className="agents-message-image block max-w-full max-h-[calc(var(--space-3xl)*7)] h-auto rounded-md object-contain bg-app-surface"
                  src={attachment.dataUrl}
                  alt={attachment.name.trim() || "Attached image"}
                />
              ))}
            </div>
          ) : null}
        </div>
      </article>
    );
  }
  if (item.kind === "assistant") {
    return <AssistantItem item={item} />;
  }
  if (item.kind === "visual") {
    return (
      <AgentVisualCard
        html={item.text ?? ""}
        title={item.name}
      />
    );
  }
  if (item.kind === "tool") return <ToolItem item={item} />;
  if (item.kind === "error") {
    return (
      <article className="agents-notice agents-notice-error flex items-center gap-sm p-sm rounded-sm bg-app-raised text-sm text-app-error">
        <AlertTriangle size={14} />
        <span>{item.message}</span>
      </article>
    );
  }
  return (
    <article className="agents-notice flex items-center gap-sm p-sm rounded-sm bg-app-raised text-app-muted text-sm">
      <Info size={14} />
      <span>{item.text}</span>
    </article>
  );
}

function AgentTranscript({
  items,
  questions = [],
  activity,
  workedFor,
  className = "",
}: {
  items: AgentItem[];
  questions?: AgentQuestion[];
  activity?: {
    status: AgentUiStatus;
    startedAt: string;
    handoffActive: boolean;
    runningTool: boolean;
  };
  workedFor?: string;
  className?: string;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const stickToBottom = useRef(true);
  useEffect(() => {
    const node = scroller.current;
    if (!node) return;
    const onScroll = () => {
      stickToBottom.current =
        node.scrollHeight - node.scrollTop - node.clientHeight < 48;
    };
    node.addEventListener("scroll", onScroll, { passive: true });
    return () => node.removeEventListener("scroll", onScroll);
  }, []);
  useEffect(() => {
    const node = scroller.current;
    if (node && stickToBottom.current) node.scrollTop = node.scrollHeight;
  }, [items, activity?.status, workedFor, questions]);
  const entries = useMemo(() => {
    const combined = [
      ...items.map((item) => ({
        key: `item:${item.id}`,
        createdAt: item.createdAt,
        item,
      })),
      ...questions
        .filter((question) => question.status !== "pending")
        .map((question) => ({
          key: `question:${question.id}`,
          createdAt: question.createdAt,
          question,
        })),
    ].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    return combined.slice(Math.max(0, combined.length - 500));
  }, [items, questions]);
  const hidden = Math.max(0, items.length + questions.filter((question) => question.status !== "pending").length - 500);
  type TranscriptEntry =
    | { kind: "item"; key: string; item: AgentItem }
    | { kind: "question"; key: string; question: AgentQuestion }
    | { kind: "activity"; key: string; items: AgentItem[] }
    | { kind: "visuals"; key: string; items: AgentItem[] };
  const renderedEntries = useMemo(() => {
    const output: TranscriptEntry[] = [];
    let group: AgentItem[] = [];
    let groupKey = "";
    let visuals: AgentItem[] = [];
    const flushGroup = () => {
      if (!group.length) return;
      output.push({ kind: "activity", key: groupKey, items: group });
      group = [];
    };
    const flushAll = () => {
      flushGroup();
      visuals = [];
    };
    for (const entry of entries) {
      if ("question" in entry) {
        flushAll();
        output.push({
          kind: "question",
          key: entry.key,
          question: entry.question,
        });
        continue;
      }
      const { item } = entry;
      if (item.kind === "tool") {
        if (!group.length) groupKey = `activity:${entry.key}`;
        group.push(item);
        continue;
      }
      if (item.kind === "assistant") {
        if (item.reasoning) {
          if (!group.length) groupKey = `activity:${entry.key}`;
          group.push(item);
        }
        const body =
          item.text && item.text !== item.reasoning ? item.text : undefined;
        if (body) {
          flushAll();
          output.push({
            kind: "item",
            key: entry.key,
            item: { ...item, text: body, reasoning: undefined },
          });
        }
        continue;
      }
      if (item.kind === "visual") {
        flushGroup();
        if (!visuals.length) {
          output.push({ kind: "visuals", key: `visuals:${entry.key}`, items: visuals });
        }
        visuals.push(item);
        continue;
      }
      flushAll();
      output.push({ kind: "item", key: entry.key, item });
    }
    flushAll();
    return output;
  }, [entries]);
  return (
    <div
      className="agents-transcript flex-1 w-full min-h-0 overflow-y-auto scrollbar-none"
      role="log"
      aria-live={activity ? "off" : "polite"}
      ref={scroller}
    >
      <div
        className={`agents-transcript-inner w-full max-w-[calc(var(--space-3xl)*30)] mx-auto px-3xl py-2xl flex flex-col gap-xl select-text selection:bg-[color-mix(in_srgb,var(--app-accent)_35%,transparent)] selection:text-app-text agents-max-760:px-2xl agents-max-760:py-xl agents-max-760:gap-lg agents-max-520:p-lg agents-max-420:p-sm ${className}`.trim()}
      >
        {hidden ? (
          <p className="agents-transcript-truncated m-0 text-center text-sm text-app-muted">
            {hidden} earlier items are kept on disk.
          </p>
        ) : null}
        {renderedEntries.map((entry) => {
          if (entry.kind === "activity") {
            return <ActivityGroup key={entry.key} items={entry.items} />;
          }
          if (entry.kind === "question") {
            return (
              <AgentQuestionCard
                key={entry.key}
                question={entry.question}
                onRespond={() => undefined}
                onReject={() => undefined}
              />
            );
          }
          if (entry.kind === "visuals") {
            return (
              <AgentVisualCard
                key={entry.key}
                versions={entry.items.map((item) => ({
                  id: item.id,
                  html: item.text ?? "",
                  title: item.name,
                }))}
              />
            );
          }
          return <ItemView key={entry.key} item={entry.item} />;
        })}
        {activity ? (
          <ActivityStatus
            status={activity.status}
            startedAt={activity.startedAt}
            handoffActive={activity.handoffActive}
            runningTool={activity.runningTool}
          />
        ) : workedFor ? (
          <p className="agents-worked m-0 text-app-muted text-sm">{workedFor}</p>
        ) : null}
      </div>
    </div>
  );
}

export default memo(AgentTranscript);
