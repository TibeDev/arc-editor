type FrameCallback = FrameRequestCallback;

let restoreInstalled: (() => void) | null = null;

export function installFrameRateCap(cap: number): () => void {
  restoreInstalled?.();
  if (cap <= 0) return () => undefined;

  const originalRaf = window.requestAnimationFrame;
  const originalCancel = window.cancelAnimationFrame;
  const nativeRaf = originalRaf.bind(window);
  const nativeCancel = originalCancel.bind(window);
  const interval = 1000 / cap;
  const pending = new Map<number, FrameCallback>();
  let nextId = 1;
  let frame: number | null = null;
  let last = 0;

  const run = (time: number) => {
    frame = null;
    if (time - last >= interval) {
      last = time;
      const batch = [...pending.values()];
      pending.clear();
      for (const callback of batch) callback(time);
    }
    if (pending.size > 0) frame = nativeRaf(run);
  };

  window.requestAnimationFrame = (callback) => {
    const id = nextId++;
    pending.set(id, callback);
    if (frame === null) frame = nativeRaf(run);
    return id;
  };
  window.cancelAnimationFrame = (id) => {
    pending.delete(id);
  };

  const restore = () => {
    if (frame !== null) nativeCancel(frame);
    frame = null;
    pending.clear();
    window.requestAnimationFrame = originalRaf;
    window.cancelAnimationFrame = originalCancel;
    restoreInstalled = null;
  };
  restoreInstalled = restore;
  return restore;
}
