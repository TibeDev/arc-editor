import { afterEach, describe, expect, it, vi } from 'vitest';
import { installFrameRateCap } from './frameRate';

type Frame = FrameRequestCallback;

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('installFrameRateCap', () => {
  it('leaves requestAnimationFrame untouched when the cap is off', () => {
    const raf = vi.fn();
    const caf = vi.fn();
    vi.stubGlobal('window', { requestAnimationFrame: raf, cancelAnimationFrame: caf });
    const restore = installFrameRateCap(0);
    expect(window.requestAnimationFrame).toBe(raf);
    expect(window.cancelAnimationFrame).toBe(caf);
    restore();
  });

  it('defers callbacks that arrive inside the cap interval', () => {
    let queued: Frame | null = null;
    const caf = vi.fn();
    vi.stubGlobal('window', {
      requestAnimationFrame: (callback: Frame) => {
        queued = callback;
        return 1;
      },
      cancelAnimationFrame: caf,
    });
    const takeQueued = () => {
      const callback = queued;
      if (!callback) throw new Error('No frame queued');
      queued = null;
      return callback;
    };

    const restore = installFrameRateCap(30);
    const first = vi.fn();
    const second = vi.fn();

    window.requestAnimationFrame(first);
    takeQueued()(1000);
    expect(first).toHaveBeenCalledWith(1000);

    window.requestAnimationFrame(second);
    takeQueued()(1010);
    expect(second).not.toHaveBeenCalled();

    takeQueued()(1040);
    expect(second).toHaveBeenCalledWith(1040);

    restore();
    expect(window.cancelAnimationFrame).toBe(caf);
  });
});
