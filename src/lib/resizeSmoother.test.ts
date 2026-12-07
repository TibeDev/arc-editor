import { afterEach, describe, expect, it, vi } from "vitest";
import { createResizeSmoother } from "./resizeSmoother";

type Frame = FrameRequestCallback;

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("createResizeSmoother", () => {
  it("eases toward the target and settles exactly", () => {
    let queued: Frame | null = null;
    vi.stubGlobal("requestAnimationFrame", (callback: Frame) => {
      queued = callback;
      return 1;
    });
    vi.stubGlobal("cancelAnimationFrame", vi.fn());

    const values: number[] = [];
    const smoother = createResizeSmoother((value) => values.push(value));
    const takeQueued = () => {
      const callback = queued;
      if (!callback) throw new Error("No frame queued");
      queued = null;
      return callback;
    };

    smoother.reset(0);
    smoother.setTarget(100);
    takeQueued()(16);
    expect(values.at(-1)).toBeGreaterThan(0);
    expect(values.at(-1)).toBeLessThan(100);

    for (let index = 0; index < 60 && queued; index += 1) {
      takeQueued()(16 * (index + 2));
    }
    expect(values.at(-1)).toBe(100);
  });
});
