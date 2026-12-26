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

const resizeHandleClasses = {
  north: 'top-0 left-sm right-sm h-xs cursor-ns-resize',
  south: 'bottom-0 left-sm right-sm h-xs cursor-ns-resize',
  east: 'top-sm right-0 bottom-sm w-xs cursor-ew-resize',
  west: 'top-sm left-0 bottom-sm w-xs cursor-ew-resize',
  'north-east': 'top-0 right-0 w-sm h-sm cursor-nesw-resize',
  'north-west': 'top-0 left-0 w-sm h-sm cursor-nwse-resize',
  'south-east': 'bottom-0 right-0 w-sm h-sm cursor-nwse-resize',
  'south-west': 'bottom-0 left-0 w-sm h-sm cursor-nesw-resize',
} as const;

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
      <header className="titlebar fixed top-0 left-0 right-0 h-titlebar flex items-stretch bg-transparent select-none z-titlebar" data-tauri-drag-region>
        <div className="titlebar-brand flex-none flex items-center pl-lg pr-sm pointer-events-none" data-tauri-drag-region>
          <img className="block size-[20px]" src={brand.mark} alt="Arc" draggable={false} />
        </div>
        {center ? <div className="titlebar-center absolute top-0 bottom-0 left-1/2 -translate-x-1/2 flex items-center pointer-events-auto">{center}</div> : null}
        <div className="titlebar-drag flex-1 min-w-0" data-tauri-drag-region />
        <div className="titlebar-controls flex items-stretch flex-none">
          <button type="button"
            className="titlebar-button w-[34px] grid place-items-center bg-transparent text-app-muted border-0 hover:text-app-text"
            aria-label="Minimize window"
            onClick={() => withWindow((window) => void window.minimize())}
          >
            <Minus size={14} />
          </button>
          <button type="button"
            className="titlebar-button w-[34px] grid place-items-center bg-transparent text-app-muted border-0 hover:text-app-text"
            aria-label={fullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
            aria-pressed={fullscreen}
            onClick={() =>
              withWindow((window) => void window.setFullscreen(!fullscreen))
            }
          >
            {fullscreen ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
          </button>
          <button type="button"
            className="titlebar-button titlebar-close w-[34px] grid place-items-center bg-transparent text-app-muted border-0 hover:text-app-error"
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
            className={`window-resize-handle fixed z-window-resize bg-transparent ${handle.className} ${resizeHandleClasses[handle.className as keyof typeof resizeHandleClasses]}`}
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
