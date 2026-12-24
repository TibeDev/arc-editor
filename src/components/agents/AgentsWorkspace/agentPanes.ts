import type { DragEvent as ReactDragEvent } from "react";
import { collectSplitIds, isLayoutNode } from "../../../lib/splitLayout";
import type { LayoutNode } from "../../../lib/splitLayout";

const PANE_LAYOUTS_KEY = "arc.agentPaneLayouts";

export const AGENT_THREAD_DRAG_TYPE = "application/x-arc-agent-thread";
const projectDragType = (projectId: string) =>
  `application/x-arc-agent-project-${projectId.toLowerCase()}`;

export function startThreadDrag(
  event: ReactDragEvent,
  threadId: string,
  projectId: string,
) {
  event.dataTransfer.effectAllowed = "move";
  event.dataTransfer.setData(AGENT_THREAD_DRAG_TYPE, threadId);
  event.dataTransfer.setData(projectDragType(projectId), "");
}

export function isThreadDragFor(event: ReactDragEvent, projectId: string): boolean {
  return event.dataTransfer.types.includes(projectDragType(projectId));
}

export function loadAgentPaneLayouts() {
  try {
    const value: unknown = JSON.parse(
      localStorage.getItem(PANE_LAYOUTS_KEY) ?? "null",
    );
    if (!value || typeof value !== "object" || Array.isArray(value)) return {};
    const layouts: Record<string, LayoutNode> = {};
    for (const [projectId, layout] of Object.entries(value)) {
      if (projectId !== "__proto__" && isLayoutNode(layout)) {
        layouts[projectId] = layout;
      }
    }
    return layouts;
  } catch {
    return {};
  }
}

export function saveAgentPaneLayouts(
  layouts: Record<string, LayoutNode>,
): void {
  try {
    localStorage.setItem(PANE_LAYOUTS_KEY, JSON.stringify(layouts));
  } catch {
    // Storage can be full or unavailable; the layout is best effort.
  }
}

export function maxAgentSplitCounter(
  layouts: Record<string, LayoutNode>,
): number {
  return Object.values(layouts).reduce(
    (max, layout) =>
      collectSplitIds(layout).reduce((current, id) => {
        if (!id.startsWith("agent-split-")) return current;
        return Math.max(
          current,
          Number(id.slice("agent-split-".length)) || 0,
        );
      }, max),
    0,
  );
}

export function replaceLeaf(
  layout: LayoutNode,
  from: string,
  to: string,
): LayoutNode {
  if (layout.type === "group") {
    return layout.groupId === from ? { type: "group", groupId: to } : layout;
  }
  const first = replaceLeaf(layout.first, from, to);
  const second = replaceLeaf(layout.second, from, to);
  return first === layout.first && second === layout.second
    ? layout
    : { ...layout, first, second };
}
