import type { DragEvent as ReactDragEvent } from "react";
import type { LayoutNode } from "../../lib/splitLayout";

export const AGENT_THREAD_DRAG_TYPE = "application/x-arc-agent-thread";
// Drag data is unreadable during dragover, so the project id lives in the
// type name itself. That keeps drops limited to chats of the same project.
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
