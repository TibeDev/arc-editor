import { Button } from "../../../../ui";
import { useEffect, useRef } from "react";
import { ShieldAlert } from "lucide-react";
import { showArcDialog } from "../../../../lib/dialog";
import type { AgentApproval } from "../../../../lib/agents/types";

export default function AgentApprovalCard({
  approval,
  onRespond,
  compact = false,
}: {
  approval: AgentApproval;
  onRespond: (decision: "once" | "always" | "reject") => void;
  compact?: boolean;
}) {
  const resolved = Boolean(approval.decision);
  const actionsRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!resolved) actionsRef.current?.querySelector("button")?.focus();
  }, [resolved]);
  const confirmAlways = async () => {
    const choice = await showArcDialog({
      title: "Allow this every time?",
      message:
        "The agent will run this kind of action without asking again for this chat.",
      buttons: [
        { label: "Cancel", value: "cancel" },
        { label: "Allow always", value: "always", primary: true, danger: true },
      ],
    });
    if (choice === "always") onRespond("always");
  };
  const buttonCompact = compact
    ? "min-h-control-sm! px-sm! text-sm!"
    : "";
  return (
    <article
      className={[
        "agents-card agents-approval border min-w-0",
        compact
          ? "p-sm border-app-border rounded-lg bg-app-raised"
          : "p-lg border-app-border rounded-xl bg-app-surface",
      ].join(" ")}
      aria-label="Approval request"
    >
      <header
        className={
          compact
            ? "flex items-center gap-xs mb-sm text-md leading-tight"
            : "flex items-center gap-sm mb-[calc(var(--space-sm)-1px)] text-lg"
        }
      >
        <ShieldAlert size={15} className="flex-none" />
        <strong className={compact ? "min-w-0 wrap-anywhere" : undefined}>{approval.title}</strong>
      </header>
      {approval.subagentId ? (
        <p
          className={
            compact
              ? "agents-question-source mx-0 mt-0 mb-xs text-app-muted text-sm wrap-anywhere"
              : "agents-question-source mt-0 mb-sm text-app-muted text-sm"
          }
        >
          Subagent: {approval.sourceTitle ?? "Subagent"}
        </p>
      ) : null}
      <p
        className={
          compact
            ? "agents-approval-detail mx-0 mt-0 mb-sm whitespace-pre-wrap text-sm text-app-secondary wrap-anywhere"
            : "agents-approval-detail mt-0 mb-[calc(var(--space-sm)-1px)] whitespace-pre-wrap text-md text-app-secondary"
        }
      >
        {approval.detail}
      </p>
      {approval.resources?.length ? (
        <ul
          className={
            compact
              ? "agents-resource-list mx-0 mt-0 mb-sm pl-lg font-code text-sm text-app-muted wrap-anywhere"
              : "agents-resource-list mt-0 mb-[calc(var(--space-sm)+1px)] pl-xl font-code text-sm text-app-muted wrap-anywhere"
          }
        >
          {approval.resources.map((resource) => (
            <li key={resource}>{resource}</li>
          ))}
        </ul>
      ) : null}
      {resolved ? (
        <p className="agents-card-status mt-sm mb-0 text-sm text-app-muted">
          {approval.decision === "expired"
            ? "Expired. The provider restarted."
            : `Resolved: ${approval.decision}`}
        </p>
      ) : (
        <div
          ref={actionsRef}
          className={
            compact
              ? "agents-card-actions flex flex-wrap gap-xs mt-sm"
              : "agents-card-actions flex flex-wrap gap-sm mt-[calc(var(--space-sm)+1px)]"
          }
          onKeyDown={(event) => {
            if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
            const buttons = [
              ...(actionsRef.current?.querySelectorAll("button") ?? []),
            ];
            if (!buttons.length) return;
            event.preventDefault();
            const current = buttons.indexOf(
              document.activeElement as HTMLButtonElement,
            );
            const offset = event.key === "ArrowRight" ? 1 : -1;
            buttons[(current + offset + buttons.length) % buttons.length].focus();
          }}
        >
          <Button
            variant="primary"
            className={buttonCompact}
            onClick={() => onRespond("once")}
          >
            Allow once
          </Button>
          <Button
            variant="ghost"
            className={buttonCompact}
            onClick={() => void confirmAlways()}
          >
            Allow always
          </Button>
          <Button
            variant="ghost"
            className={`agents-danger text-app-error! ${buttonCompact}`.trim()}
            onClick={() => onRespond("reject")}
          >
            Deny
          </Button>
        </div>
      )}
    </article>
  );
}
