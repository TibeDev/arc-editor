import { useState } from "react";
import type { ReactNode } from "react";
import { Button } from "../../../../ui";
import type { AgentThreadSummary } from "../../../../lib/agents/types";
import AgentStatusDot from "../../common/AgentStatusDot";

const DEPTH_CLASSES = ["pl-0", "pl-lg", "pl-2xl"];

const STATUS_COLOR_CLASS = {
  starting: "text-app-accent-strong",
  running: "text-app-accent-strong",
  waiting: "text-app-warning",
  completed: "text-app-accent-strong",
  failed: "text-app-error",
} satisfies Record<string, string>;

export default function AgentSubagentList({
  threadId,
  subagents,
  activeSubagentId,
  onOpenSubagent,
}: {
  threadId: string;
  subagents: AgentThreadSummary["subagents"];
  activeSubagentId: string | null;
  onOpenSubagent: (subagentId: string) => void;
}) {
  const [showAll, setShowAll] = useState<Set<string>>(new Set());
  const rows: ReactNode[] = [];
  const renderSubagents = (
    parentId: string | undefined,
    depth: number,
  ) => {
    const children = subagents.filter(
      (subagent) => (subagent.parentSubagentId ?? undefined) === parentId,
    );
    if (!children.length) return;
    const showAllKey = `${threadId}:${parentId ?? "root"}`;
    const visible = showAll.has(showAllKey) ? children : children.slice(0, 20);
    for (const subagent of visible) {
      rows.push(
        <li
          key={subagent.id}
          className={`agents-subagent-row relative min-w-0 max-w-full rounded-lg hover:bg-app-hover ${DEPTH_CLASSES[Math.min(depth, 2)]}${subagent.id === activeSubagentId ? " active" : ""}`}
        >
          <Button
            variant="ghost"
            className="agents-subagent-button w-full! max-w-full! min-w-0 min-h-control-lg! justify-start! px-sm! py-xs! overflow-hidden text-app-secondary! text-md! text-left enabled:hover:bg-transparent! enabled:hover:text-app-text! aria-current:bg-transparent! aria-current:text-app-text! [&_.ui-button-content]:flex [&_.ui-button-content]:items-center [&_.ui-button-content]:gap-sm [&_.ui-button-content]:flex-1! [&_.ui-button-content]:basis-0 [&_.ui-button-content]:w-auto [&_.ui-button-content]:max-w-full [&_.ui-button-content]:min-w-0 [&_.ui-button-content]:overflow-hidden"
            aria-current={subagent.id === activeSubagentId ? "true" : undefined}
            onClick={() => onOpenSubagent(subagent.id)}
          >
            <span className={`inline-flex items-center justify-center flex-none ${STATUS_COLOR_CLASS[subagent.status as keyof typeof STATUS_COLOR_CLASS] ?? "text-app-muted"} [&_.agents-status-icon]:inline-flex [&_.agents-status-icon]:items-center [&_.agents-status-icon]:justify-center`}>
              <AgentStatusDot status={subagent.status} />
            </span>
            <span className="agents-subagent-title flex-1 basis-0 min-w-0 truncate">
              {subagent.title || subagent.agent || "Subagent"}
            </span>
            {subagent.lastActivity ? (
              <span className="agents-subagent-activity flex-initial min-w-0 max-w-[calc(42%+var(--space-xs)*0)] truncate text-app-muted text-sm agents-sidebar-max-220:hidden!">
                {subagent.lastActivity}
              </span>
            ) : null}
          </Button>
        </li>,
      );
      renderSubagents(subagent.id, depth + 1);
    }
    if (children.length > visible.length) {
      rows.push(
        <li key={`${showAllKey}:more`} className="agents-subagent-more pl-sm">
          <Button
            variant="ghost"
            size="sm"
            className="agents-subagent-showall min-h-control-md! px-sm! py-0 text-app-muted! text-sm! font-normal! enabled:hover:bg-transparent! enabled:hover:text-app-text!"
            onClick={() => setShowAll((current) => new Set(current).add(showAllKey))}
          >
            Show all
          </Button>
        </li>,
      );
    }
  };
  renderSubagents(undefined, 0);
  return <>{rows}</>;
}
