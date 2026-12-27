import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import { listen } from "@tauri-apps/api/event";
import { readFile } from "@tauri-apps/plugin-fs";
import { ZoomIn, ZoomOut } from "lucide-react";
import { extensionOf } from "../../../lib/files";
import { IMAGE_MIME } from "../../helpers";

export function ImageView({
  path,
  name,
  workspace,
}: {
  path: string;
  name: string;
  workspace: string;
}) {
  const [src, setSrc] = useState("");
  const [error, setError] = useState("");
  const [scale, setScale] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const stage = useRef<HTMLDivElement>(null);
  const scaleRef = useRef(1);
  useLayoutEffect(() => {
    scaleRef.current = scale;
  }, [scale]);
  const drag = useRef<{
    x: number;
    y: number;
    originX: number;
    originY: number;
  } | null>(null);

  useEffect(() => {
    let cancelled = false;
    let objectUrl = "";
    void (async () => {
      try {
        const bytes = await readFile(`${workspace}/${path}`);
        const mime =
          IMAGE_MIME[extensionOf(name)] ?? "application/octet-stream";
        objectUrl = URL.createObjectURL(new Blob([bytes], { type: mime }));
        if (!cancelled) setSrc(objectUrl);
      } catch (error_) {
        if (!cancelled) setError(String(error_));
      }
    })();
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [path, name, workspace]);

  const zoomBy = useCallback((factor: number) => {
    setScale((current) =>
      Math.min(20, Math.max(0.1, Number((current * factor).toFixed(3)))),
    );
  }, []);

  const reset = useCallback(() => {
    setScale(1);
    setOffset({ x: 0, y: 0 });
  }, []);

  useEffect(() => {
    const node = stage.current;
    if (!node) return;
    const clampScale = (value: number) =>
      Math.min(20, Math.max(0.1, Number(value.toFixed(3))));
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      if (gestureActive) return;
      const delta = event.deltaY * (event.deltaMode === 1 ? 16 : 1);
      zoomBy(Math.exp(-delta * 0.0015));
    };
    let gestureActive = false;
    let pinchBase = 1;
    const onGestureStart = (event: Event) => {
      event.preventDefault();
      gestureActive = true;
      pinchBase = scaleRef.current;
    };
    const onGestureChange = (event: Event) => {
      event.preventDefault();
      const scaleFactor = (event as Event & { scale?: number }).scale ?? 1;
      setScale(clampScale(pinchBase * scaleFactor));
    };
    const onGestureEnd = (event: Event) => {
      event.preventDefault();
      gestureActive = false;
    };
    node.addEventListener("wheel", onWheel, { passive: false });
    node.addEventListener("gesturestart", onGestureStart, { passive: false });
    node.addEventListener("gesturechange", onGestureChange, { passive: false });
    node.addEventListener("gestureend", onGestureEnd, { passive: false });
    return () => {
      node.removeEventListener("wheel", onWheel);
      node.removeEventListener("gesturestart", onGestureStart);
      node.removeEventListener("gesturechange", onGestureChange);
      node.removeEventListener("gestureend", onGestureEnd);
    };
  }, [zoomBy]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey)) return;
      if (
        event.key === "=" ||
        event.key === "+" ||
        event.code === "NumpadAdd"
      ) {
        event.preventDefault();
        event.stopImmediatePropagation();
        zoomBy(1.25);
      } else if (event.key === "-" || event.code === "NumpadSubtract") {
        event.preventDefault();
        event.stopImmediatePropagation();
        zoomBy(1 / 1.25);
      } else if (event.key === "0" || event.code === "Numpad0") {
        event.preventDefault();
        event.stopImmediatePropagation();
        reset();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [reset, zoomBy]);

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    void listen<number>("pinch-zoom", (event) => {
      const factor = event.payload;
      if (Number.isFinite(factor) && factor > 0) zoomBy(factor);
    }).then((stop) => {
      unlisten = stop;
    });
    return () => unlisten?.();
  }, [zoomBy]);

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || !src) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = {
      x: event.clientX,
      y: event.clientY,
      originX: offset.x,
      originY: offset.y,
    };
  };
  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const current = drag.current;
    if (!current) return;
    setOffset({
      x: current.originX + (event.clientX - current.x),
      y: current.originY + (event.clientY - current.y),
    });
  };
  const endDrag = () => {
    drag.current = null;
  };

  return (
    <div className="image-view relative min-h-0 flex-1 flex flex-col">
      <div className="image-toolbar absolute top-[10px] right-[12px] z-content flex items-center gap-xs p-xs border border-app-border rounded-xl bg-app-raised text-app-secondary text-sm">
        <button type="button" className="flex items-center justify-center h-2xl px-sm border-0 rounded-md bg-transparent text-inherit cursor-pointer hover:bg-transparent hover:text-app-text" aria-label="Zoom out" onClick={() => zoomBy(1 / 1.25)}>
          <ZoomOut size={15} />
        </button>
        <span className="image-zoom-level min-w-[42px] text-center">{Math.round(scale * 100)}%</span>
        <button type="button" className="flex items-center justify-center h-2xl px-sm border-0 rounded-md bg-transparent text-inherit cursor-pointer hover:bg-transparent hover:text-app-text" aria-label="Zoom in" onClick={() => zoomBy(1.25)}>
          <ZoomIn size={15} />
        </button>
        <button type="button" className="flex items-center justify-center h-2xl px-sm border-0 rounded-md bg-transparent text-inherit cursor-pointer hover:bg-app-hover hover:text-app-text" onClick={reset}>
          Reset
        </button>
      </div>
      <div
        ref={stage}
        className="image-stage flex-1 min-h-0 flex items-center justify-center overflow-hidden p-xl cursor-grab active:cursor-grabbing touch-none"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onLostPointerCapture={endDrag}
        onDoubleClick={reset}
      >
        {error ? (
          <span className="image-error text-app-error text-sm">{error}</span>
        ) : src ? (
          <img
            src={src}
            alt={name}
            draggable={false}
            className="max-w-full max-h-full object-contain origin-center will-change-transform select-none"
            style={{
              transform: `translate(${offset.x}px, ${offset.y}px) scale(${scale})`,
            }}
          />
        ) : null}
      </div>
    </div>
  );
}
