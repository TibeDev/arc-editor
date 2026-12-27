import { useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Pause,
  Play,
  RotateCcw,
  Square,
} from "lucide-react";
import { IconButton } from "../../ui";
import type { DebugSessionState } from "../../lib/debug/store";

function clampPosition(
  left: number,
  top: number,
  width: number,
  height: number,
) {
  return {
    x: Math.round(
      Math.min(Math.max(0, left), Math.max(0, window.innerWidth - width)),
    ),
    y: Math.round(
      Math.min(Math.max(0, top), Math.max(0, window.innerHeight - height)),
    ),
  };
}

export default function DebugToolbar({
  status,
  x,
  y,
  onContinueOrPause,
  onStepOver,
  onStepInto,
  onStepOut,
  onRestart,
  onStop,
  onCommitPosition,
}: {
  status: DebugSessionState["status"];
  x: number;
  y: number;
  onContinueOrPause: () => void;
  onStepOver: () => void;
  onStepInto: () => void;
  onStepOut: () => void;
  onRestart: () => void;
  onStop: () => void;
  onCommitPosition: (x: number, y: number) => void;
}) {
  const barRef = useRef<HTMLDivElement>(null);
  const [dragPosition, setDragPosition] = useState<{
    x: number;
    y: number;
  } | null>(null);
  const active =
    status === "starting" || status === "running" || status === "paused";
  if (!active) return null;
  const paused = status === "paused";
  const started = status !== "starting";
  const positioned = dragPosition ?? (x >= 0 && y >= 0 ? { x, y } : null);

  const startDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    if ((event.target as HTMLElement).closest("button")) return;
    const bar = barRef.current;
    if (!bar) return;
    const rect = bar.getBoundingClientRect();
    const originX = rect.left;
    const originY = rect.top;
    const startX = event.clientX;
    const startY = event.clientY;
    const width = rect.width;
    const height = rect.height;
    event.preventDefault();
    const move = (moveEvent: PointerEvent) => {
      setDragPosition(
        clampPosition(
          originX + moveEvent.clientX - startX,
          originY + moveEvent.clientY - startY,
          width,
          height,
        ),
      );
    };
    const finish = (upEvent: PointerEvent) => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", finish);
      window.removeEventListener("pointercancel", finish);
      const next = clampPosition(
        originX + upEvent.clientX - startX,
        originY + upEvent.clientY - startY,
        width,
        height,
      );
      setDragPosition(null);
      onCommitPosition(next.x, next.y);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", finish);
    window.addEventListener("pointercancel", finish);
  };

  return (
    <div
      ref={barRef}
      className={`debug-toolbar fixed z-plugin-overlay flex items-center gap-xs p-xs border border-app-border rounded-lg bg-app-raised shadow-md cursor-grab touch-none select-none active:cursor-grabbing ${
        positioned
          ? ""
          : "is-default left-1/2 bottom-xl mb-control-sm -translate-x-1/2"
      }`}
      role="toolbar"
      aria-label="Debug controls"
      style={
        positioned
          ? { left: positioned.x, top: positioned.y }
          : undefined
      }
      onPointerDown={startDrag}
    >
      <IconButton
        label={paused ? "Continue" : "Pause"}
        disabled={!started}
        active={paused}
        onClick={onContinueOrPause}
      >
        {paused ? <Play size={15} /> : <Pause size={15} />}
      </IconButton>
      <IconButton
        label="Step over"
        disabled={!paused}
        onClick={onStepOver}
      >
        <ArrowRight size={15} />
      </IconButton>
      <IconButton
        label="Step into"
        disabled={!paused}
        onClick={onStepInto}
      >
        <ArrowDown size={15} />
      </IconButton>
      <IconButton
        label="Step out"
        disabled={!paused}
        onClick={onStepOut}
      >
        <ArrowUp size={15} />
      </IconButton>
      <IconButton
        label="Restart"
        disabled={status === "starting"}
        onClick={onRestart}
      >
        <RotateCcw size={15} />
      </IconButton>
      <IconButton
        label="Stop"
        onClick={onStop}
      >
        <Square size={15} />
      </IconButton>
    </div>
  );
}
