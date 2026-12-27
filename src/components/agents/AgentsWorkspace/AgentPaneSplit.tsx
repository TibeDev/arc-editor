import { useLayoutEffect, useRef } from "react";
import type {
  KeyboardEvent as ReactKeyboardEvent,
  MouseEvent as ReactMouseEvent,
  PointerEvent as ReactPointerEvent,
  ReactNode,
} from "react";
import { createResizeSmoother, setResizeCursor } from "../../../lib/resizeSmoother";
import type { LayoutNode } from "../../../lib/splitLayout";

const MIN_PANE_RATIO = 0.15;
const clampPaneRatio = (ratio: number) =>
  Math.min(1 - MIN_PANE_RATIO, Math.max(MIN_PANE_RATIO, ratio));

function splitTemplate(ratio: number) {
  return `minmax(0, ${ratio}fr) 1px minmax(0, ${1 - ratio}fr)`;
}

export default function AgentPaneSplit({ node, first, second, onResize, smoothness, label = "Resize chats" }: {
  node: Extract<LayoutNode, { type: "split" }>;
  first: ReactNode;
  second: ReactNode;
  onResize: (ratio: number) => void;
  smoothness: number;
  label?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  const liveRatio = useRef<number | null>(null);
  const vertical = node.direction === "vertical";
  useLayoutEffect(() => {
    const ratio = liveRatio.current;
    const element = ref.current;
    if (ratio === null || !element) return;
    const next = splitTemplate(ratio);
    if (vertical) element.style.gridTemplateColumns = next;
    else element.style.gridTemplateRows = next;
  });
  const beginResize = (event: ReactPointerEvent<HTMLDivElement> | ReactMouseEvent<HTMLDivElement>) => {
    if (event.button !== 0 || dragging.current) return;
    const box = ref.current?.getBoundingClientRect();
    if (!box) return;
    event.preventDefault();
    event.stopPropagation();
    dragging.current = true;
    const size = vertical ? box.width : box.height;
    let moved = false;
    let targetRatio = node.ratio;
    const smoother = createResizeSmoother((px) => {
      const ratio = px / size;
      liveRatio.current = ratio;
      const element = ref.current;
      if (!element) return;
      const next = splitTemplate(ratio);
      if (vertical) element.style.gridTemplateColumns = next;
      else element.style.gridTemplateRows = next;
    }, smoothness);
    smoother.reset(node.ratio * size);
    setResizeCursor(vertical ? "col-resize" : "row-resize");
    const onMove = (moveEvent: PointerEvent | MouseEvent) => {
      moved = true;
      targetRatio = clampPaneRatio(vertical
        ? (moveEvent.clientX - box.left) / box.width
        : (moveEvent.clientY - box.top) / box.height);
      smoother.setTarget(targetRatio * size);
    };
    const finish = () => {
      dragging.current = false;
      smoother.finish();
      liveRatio.current = null;
      setResizeCursor(null);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("pointerup", finish);
      window.removeEventListener("mouseup", finish);
      window.removeEventListener("pointercancel", finish);
      window.removeEventListener("blur", finish);
      if (moved) onResize(targetRatio);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("mousemove", onMove);
    window.addEventListener("pointerup", finish);
    window.addEventListener("mouseup", finish);
    window.addEventListener("pointercancel", finish);
    window.addEventListener("blur", finish);
  };
  const resizeWithKeyboard = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const back = vertical ? "ArrowLeft" : "ArrowUp";
    const forward = vertical ? "ArrowRight" : "ArrowDown";
    if (event.key !== back && event.key !== forward) return;
    event.preventDefault();
    onResize(clampPaneRatio(node.ratio + (event.key === forward ? 0.05 : -0.05)));
  };
  const template = splitTemplate(node.ratio);
  return (
    <div
      ref={ref}
      className={`agents-pane-split ${node.direction} flex-1 min-w-0 min-h-0 grid`}
      style={vertical ? { gridTemplateColumns: template } : { gridTemplateRows: template }}
    >
      <div className="agents-pane-slot min-w-0 min-h-0 flex">{first}</div>
      <div
        className={`agents-pane-divider ${node.direction} relative z-split bg-app-border touch-none select-none transition-colors duration-fast ease-standard hover:bg-app-accent active:bg-app-accent focus-visible:bg-app-accent focus-visible:outline-none ${
          vertical
            ? "cursor-col-resize before:content-[''] before:absolute before:inset-y-0 before:left-[calc(var(--space-xs)*0.875*-1)] before:right-[calc(var(--space-xs)*0.875*-1)]"
            : "cursor-row-resize before:content-[''] before:absolute before:inset-x-0 before:top-[calc(var(--space-xs)*0.875*-1)] before:bottom-[calc(var(--space-xs)*0.875*-1)]"
        }`}
        role="separator"
        tabIndex={0}
        aria-label={label}
        aria-orientation={vertical ? "vertical" : "horizontal"}
        onPointerDown={beginResize}
        onMouseDown={beginResize}
        onKeyDown={resizeWithKeyboard}
      />
      <div className="agents-pane-slot min-w-0 min-h-0 flex">{second}</div>
    </div>
  );
}

