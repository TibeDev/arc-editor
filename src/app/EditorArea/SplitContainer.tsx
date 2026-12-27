import { useEffect, useRef } from "react";
import type {
  MouseEvent as ReactMouseEvent,
  PointerEvent as ReactPointerEvent,
  ReactNode,
} from "react";
import { createResizeSmoother, setResizeCursor } from "../../lib/resizeSmoother";
import type { ResizeSmoother } from "../../lib/resizeSmoother";
import type { LayoutNode, SplitDirection } from "../../lib/splitLayout";

export function SplitContainer({
  node,
  first,
  second,
  onResize,
  smoothness,
}: {
  node: Extract<LayoutNode, { type: "split" }>;
  first: ReactNode;
  second: ReactNode;
  onResize: (id: string, ratio: number) => void;
  smoothness: number;
}) {
  const container = useRef<HTMLDivElement>(null);
  const drag = useRef<{
    start: number;
    size: number;
    ratio: number;
    targetRatio: number;
    direction: SplitDirection;
    id: string;
    commit: (id: string, ratio: number) => void;
  } | null>(null);
  const applyRatio = (direction: SplitDirection, ratio: number) => {
    const element = container.current;
    if (!element) return;
    const template = `${ratio}fr 2px ${1 - ratio}fr`;
    if (direction === "vertical") element.style.gridTemplateColumns = template;
    else element.style.gridTemplateRows = template;
  };
  const smoother = useRef<ResizeSmoother | null>(null);
  useEffect(() => {
    const resizeSmoother = createResizeSmoother((px) => {
      const current = drag.current;
      if (current) applyRatio(current.direction, px / current.size);
    }, smoothness / 100);
    smoother.current = resizeSmoother;
    const move = (clientX: number, clientY: number) => {
      const current = drag.current;
      if (!current) return;
      const coordinate = current.direction === "vertical" ? clientX : clientY;
      const delta = (coordinate - current.start) / current.size;
      current.targetRatio = Math.max(
        0.12,
        Math.min(0.88, current.ratio + delta),
      );
      resizeSmoother.setTarget(current.targetRatio * current.size);
    };
    const finishResize = () => {
      const current = drag.current;
      if (!current) return;
      resizeSmoother.finish();
      drag.current = null;
      setResizeCursor(null);
      current.commit(current.id, current.targetRatio);
    };
    const onPointerMove = (event: PointerEvent) =>
      move(event.clientX, event.clientY);
    const onMouseMove = (event: MouseEvent) =>
      move(event.clientX, event.clientY);
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("pointerup", finishResize);
    window.addEventListener("mouseup", finishResize);
    window.addEventListener("pointercancel", finishResize);
    window.addEventListener("blur", finishResize);
    return () => {
      resizeSmoother.cancel();
      smoother.current = null;
      setResizeCursor(null);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("pointerup", finishResize);
      window.removeEventListener("mouseup", finishResize);
      window.removeEventListener("pointercancel", finishResize);
      window.removeEventListener("blur", finishResize);
    };
  }, [smoothness]);
  const beginDrag = (clientX: number, clientY: number) => {
    if (drag.current) return;
    const bounds = container.current?.getBoundingClientRect();
    if (!bounds) return;
    const size = node.direction === "vertical" ? bounds.width : bounds.height;
    drag.current = {
      start: node.direction === "vertical" ? clientX : clientY,
      size,
      ratio: node.ratio,
      targetRatio: node.ratio,
      direction: node.direction,
      id: node.id,
      commit: onResize,
    };
    smoother.current?.reset(node.ratio * size);
    setResizeCursor(
      node.direction === "vertical" ? "col-resize" : "row-resize",
    );
  };
  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    beginDrag(event.clientX, event.clientY);
  };
  const onMouseDown = (event: ReactMouseEvent<HTMLDivElement>) => {
    event.stopPropagation();
    if (event.button !== 0) return;
    event.preventDefault();
    beginDrag(event.clientX, event.clientY);
  };
  const template = `${node.ratio}fr 2px ${1 - node.ratio}fr`;

  return (
    <div
      ref={container}
      className={`split-container min-w-0 min-h-0 w-full h-full grid overflow-hidden ${node.direction}`}
      style={
        node.direction === "vertical"
          ? { gridTemplateColumns: template }
          : { gridTemplateRows: template }
      }
    >
      <div className="split-child min-w-0 min-h-0 flex overflow-hidden">{first}</div>
      <div
        tabIndex={0}
        className={`split-divider relative z-split bg-app-border touch-none select-none transition-colors duration-fast ease-standard hover:bg-app-accent active:bg-app-accent ${node.direction === "vertical" ? "cursor-col-resize" : "cursor-row-resize"}`}
        role="separator"
        aria-orientation={
          node.direction === "vertical" ? "vertical" : "horizontal"
        }
        onPointerDown={onPointerDown}
        onMouseDown={onMouseDown}
      >
        <span className="hidden" />
      </div>
      <div className="split-child min-w-0 min-h-0 flex overflow-hidden">{second}</div>
    </div>
  );
}
