import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { Maximize2, Minimize2, Minus, X } from 'lucide-react';
import { isTauri } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { brandAssets } from '../brand';

type ResizeDirection =
  | 'East'
  | 'North'
  | 'NorthEast'
  | 'NorthWest'
  | 'South'
  | 'SouthEast'
  | 'SouthWest'
  | 'West';

function withWindow(action: (window: ReturnType<typeof getCurrentWindow>) => void) {
  if (isTauri()) action(getCurrentWindow());
}

const resizeHandles: Array<{ direction: ResizeDirection; className: string }> = [
  { direction: 'North', className: 'north' },
  { direction: 'South', className: 'south' },
  { direction: 'East', className: 'east' },
  { direction: 'West', className: 'west' },
  { direction: 'NorthEast', className: 'north-east' },
  { direction: 'NorthWest', className: 'north-west' },
  { direction: 'SouthEast', className: 'south-east' },
  { direction: 'SouthWest', className: 'south-west' },
];

export default function TitleBar({ light, center }: { light: boolean; center?: ReactNode }) {
  const [fullscreen, setFullscreen] = useState(false);
  const brand = brandAssets(light);

  useEffect(() => {
    if (!isTauri()) return;
    const window = getCurrentWindow();
    let disposed = false;
    const sync = () => {
      void window.isFullscreen().then((value) => {
        if (!disposed) setFullscreen(value);
      });
    };
    sync();
    const unlisten = Promise.all([
      window.onResized(sync),
      window.onFocusChanged(sync),
    ]);
    return () => {
      disposed = true;
      void unlisten.then(([onResized, onFocusChanged]) => {
        onResized();
        onFocusChanged();
      });
    };
  }, []);

  return (
    <>
      <header className="titlebar" data-tauri-drag-region>
        <div className="titlebar-brand" data-tauri-drag-region>
          <img src={brand.mark} alt="Arc" draggable={false} />
        </div>
        {center ? <div className="titlebar-center">{center}</div> : null}
        <div className="titlebar-drag" data-tauri-drag-region />
        <div className="titlebar-controls">
          <button type="button"
            className="titlebar-button"
            aria-label="Minimize window"
            onClick={() => withWindow((window) => void window.minimize())}
          >
            <Minus size={14} />
          </button>
          <button type="button"
            className="titlebar-button"
            aria-label={fullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
            aria-pressed={fullscreen}
            onClick={() =>
              withWindow((window) => void window.setFullscreen(!fullscreen))
            }
          >
            {fullscreen ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
          </button>
          <button type="button"
            className="titlebar-button titlebar-close"
            aria-label="Close window"
            onClick={() => withWindow((window) => void window.close())}
          >
            <X size={14} />
          </button>
        </div>
      </header>
      <div className="window-resize-handles" aria-hidden>
        {resizeHandles.map((handle) => (
          <span
            key={handle.direction}
            className={`window-resize-handle ${handle.className}`}
            onPointerDown={(event) => {
              event.preventDefault();
              withWindow((window) =>
                void window.startResizeDragging(handle.direction),
              );
            }}
          />
        ))}
      </div>
    </>
  );
}
