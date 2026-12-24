import { prefersReducedMotion } from "./motion";

const SETTLE_PX = 0.5;

export type ResizeSmoother = {
  reset: (value: number) => void;
  setTarget: (value: number) => void;
  finish: () => void;
  cancel: () => void;
};

export function createResizeSmoother(
  apply: (value: number) => void,
  smoothness = 0.3,
): ResizeSmoother {
  const timeConstantMs = 15 + Math.min(1, Math.max(0, smoothness)) * 100;
  let current = 0;
  let target = 0;
  let frame: number | null = null;
  let last = 0;

  const stop = () => {
    if (frame !== null) cancelAnimationFrame(frame);
    frame = null;
  };

  const tick = (time: number) => {
    frame = null;
    const elapsed = last ? Math.min(64, time - last) : 16;
    last = time;
    current += (target - current) * (1 - Math.exp(-elapsed / timeConstantMs));
    if (Math.abs(target - current) <= SETTLE_PX) {
      current = target;
      apply(current);
      return;
    }
    apply(current);
    frame = requestAnimationFrame(tick);
  };

  return {
    reset(value) {
      stop();
      current = value;
      target = value;
      last = 0;
      apply(value);
    },
    setTarget(value) {
      target = value;
      if (prefersReducedMotion()) {
        stop();
        current = value;
        apply(value);
        return;
      }
      if (frame === null) frame = requestAnimationFrame(tick);
    },
    finish() {
      stop();
      current = target;
      apply(current);
    },
    cancel: stop,
  };
}

export function setResizeCursor(cursor: "col-resize" | "row-resize" | null) {
  const root = document.documentElement;
  root.classList.toggle("arc-resizing-col", cursor === "col-resize");
  root.classList.toggle("arc-resizing-row", cursor === "row-resize");
}
