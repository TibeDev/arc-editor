import { X } from "lucide-react";
import type { AgentThreadDetail } from "../../../../lib/agents/types";
import { IconButton } from "../../../../ui";
import { formatCompactTokens } from "./AgentComposer/agentComposerDom";

function compact(value: number | undefined | null): string {
  return typeof value === "number" ? formatCompactTokens(value) : "not reported";
}

function costText(value: number | undefined | null, reported: boolean): string {
  if (!reported || typeof value !== "number") return "Not reported";
  if (value === 0) return "$0";
  return `$${value < 0.01 ? value.toFixed(4) : value.toFixed(2)}`;
}

function eventLabel(kind: string): string {
  if (kind === "compaction") return "Compacted";
  if (kind === "fresh-session") return "Fresh session";
  return kind;
}

export default function AgentTokenReport({
  detail,
  onClose,
}: {
  detail: AgentThreadDetail;
  onClose: () => void;
}) {
  const summary = detail.usageSummary;
  const records = detail.usage ?? [];
  const events = detail.usageEvents ?? [];
  const latest = records.at(-1);
  const total = summary?.totalTokens;
  const cache = summary?.cacheReadTokens;
  const cacheReuse =
    typeof cache === "number" && typeof total === "number" && total > 0
      ? `${Math.round((cache / total) * 100)}%`
      : "not reported";

  return (
    <section
      className="agents-token-report pointer-events-auto flex flex-col gap-sm p-lg border border-app-border rounded-lg bg-app-surface shadow-md max-w-full"
      aria-label="Token report"
    >
      <header className="flex items-center justify-between gap-sm">
        <strong className="text-app-text text-md font-medium">Token report</strong>
        <IconButton size="sm" label="Close token report" onClick={onClose}>
          <X size={14} />
        </IconButton>
      </header>
      {records.length === 0 ? (
        <p className="m-0 text-app-muted text-sm">No usage reported yet for this chat.</p>
      ) : (
        <>
          <dl className="grid grid-cols-3 gap-sm m-0 max-520:grid-cols-2">
            <div className="flex flex-col gap-0.5">
              <dt className="text-app-muted text-sm">Latest turn</dt>
              <dd className="m-0 text-app-text text-md font-medium">
                {latest ? `${compact(latest.totalTokens)} tokens` : "not reported"}
              </dd>
            </div>
            <div className="flex flex-col gap-0.5">
              <dt className="text-app-muted text-sm">Chat tokens</dt>
              <dd className="m-0 text-app-text text-md font-medium">{compact(total)}</dd>
            </div>
            <div className="flex flex-col gap-0.5">
              <dt className="text-app-muted text-sm">Cache reuse</dt>
              <dd className="m-0 text-app-text text-md font-medium">{cacheReuse}</dd>
            </div>
            <div className="flex flex-col gap-0.5">
              <dt className="text-app-muted text-sm">Input / output</dt>
              <dd className="m-0 text-app-text text-md font-medium">
                {compact(summary?.inputTokens)} / {compact(summary?.outputTokens)}
              </dd>
            </div>
            <div className="flex flex-col gap-0.5">
              <dt className="text-app-muted text-sm">Cache read / write</dt>
              <dd className="m-0 text-app-text text-md font-medium">
                {compact(summary?.cacheReadTokens)} / {compact(summary?.cacheWriteTokens)}
              </dd>
            </div>
            <div className="flex flex-col gap-0.5">
              <dt className="text-app-muted text-sm">Reported cost</dt>
              <dd className="m-0 text-app-text text-md font-medium">
                {costText(summary?.reportedCostUsd, Boolean(summary?.costReported))}
              </dd>
            </div>
          </dl>
          <div className="agents-token-report-rows flex flex-col gap-0.5 max-h-3xl overflow-y-auto scrollbar-none">
            {records.map((record) => (
              <div
                key={record.id}
                className="agents-token-report-row flex items-baseline justify-between gap-sm py-xs border-t border-app-border-subtle text-sm"
              >
                <span className="min-w-0 truncate text-app-secondary">
                  {record.provider || "provider"} {record.model ?? ""} · in {compact(record.inputTokens)} · out {compact(record.outputTokens)} · cache {compact(record.cacheReadTokens)}/{compact(record.cacheWriteTokens)} · ctx {compact(record.contextUsed)}
                </span>
                <span className="text-app-muted tabular-nums">
                  {costText(record.reportedCostUsd, record.costSource === "reported")}
                </span>
              </div>
            ))}
            {events.map((event) => (
              <div
                key={event.id}
                className="agents-token-report-event flex items-center gap-xs py-xs border-t border-app-border-subtle text-sm text-app-muted"
              >
                <span className="font-medium text-app-secondary">{eventLabel(event.kind)}</span>
                <span>{event.provider}</span>
                {event.reason && <span>({event.reason})</span>}
                {typeof event.beforeUsed === "number" && (
                  <span>before {formatCompactTokens(event.beforeUsed)}</span>
                )}
              </div>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
