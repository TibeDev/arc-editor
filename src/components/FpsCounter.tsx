import { useEffect, useState } from 'react';

export default function FpsCounter({ enabled }: { enabled: boolean }) {
  const [fps, setFps] = useState(0);

  useEffect(() => {
    if (!enabled) return;
    let frame = 0;
    let frames = 0;
    let last = performance.now();
    const tick = (time: number) => {
      frames += 1;
      const elapsed = time - last;
      if (elapsed >= 500) {
        setFps(Math.round((frames * 1000) / elapsed));
        frames = 0;
        last = time;
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [enabled]);

  if (!enabled) return null;
  return (
    <div className="fps-counter" role="status" aria-label={`${fps} frames per second`}>
      {fps} FPS
    </div>
  );
}
