import { lazy, Suspense, useRef, useState } from "react";
import type {
  CSSProperties,
  KeyboardEvent as ReactKeyboardEvent,
  PointerEvent as ReactPointerEvent,
} from "react";
import { SquareTerminal, X } from "lucide-react";
import { IconButton } from "../../ui";
import type { AppSettings, ThemeDefinition } from "../../lib/settings";
import { setResizeCursor } from "../../lib/resizeSmoother";
import type { TerminalSession } from "../types";

const TerminalView = lazy(() => import("../../components/common/TerminalView"));

const MIN_DOCK_HEIGHT = 120;
const MAX_DOCK_HEIGHT = 560;
const RESIZE_STEP = 16;
const MIN_CONVERSATION_HEIGHT = 120;

function clampHeight(height: number, containerHeight: number) {
  const max = Math.max(
    MIN_DOCK_HEIGHT,
    Math.min(MAX_DOCK_HEIGHT, containerHeight - MIN_CONVERSATION_HEIGHT),
  );
  return Math.min(max, Math.max(MIN_DOCK_HEIGHT, height));
}

export default function AgentsTerminalDock({
  session,
  active,
  focusToken,
  theme,
  settings,
  onTitleChange,
  onClose,
}: {
  session: TerminalSession;
  active: boolean;
  focusToken: number;
  theme: ThemeDefinition;
  settings: AppSettings;
  onTitleChange: (id: string, title: string) => void;
  onClose: () => void;
}) {
  const [height, setHeight] = useState(240);
  const rootRef = useRef<HTMLElement>(null);
  const containerHeight = () =>
    rootRef.current?.parentElement?.clientHeight ?? window.innerHeight;

  const beginResize = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    const startY = event.clientY;
    const startHeight = height;
    setResizeCursor("row-resize");
    const onMove = (moveEvent: PointerEvent) => {
      setHeight(
        clampHeight(startHeight + startY - moveEvent.clientY, containerHeight()),
      );
    };
    const finish = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", finish);
      window.removeEventListener("pointercancel", finish);
      window.removeEventListener("blur", finish);
      setResizeCursor(null);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", finish);
    window.addEventListener("pointercancel", finish);
    window.addEventListener("blur", finish);
  };

  const resizeWithKeyboard = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
    event.preventDefault();
    const delta = event.key === "ArrowUp" ? RESIZE_STEP : -RESIZE_STEP;
    setHeight(clampHeight(height + delta, containerHeight()));
  };

  return (
    <section
      ref={rootRef}
      className="agents-terminal-dock"
      aria-label="Agents terminal"
      style={{ "--agents-terminal-dock-height": `${height}px` } as CSSProperties}
    >
      <div
        className="agents-terminal-dock-resizer"
        role="separator"
        tabIndex={0}
        aria-orientation="horizontal"
        aria-label="Resize Agents terminal"
        aria-valuemin={MIN_DOCK_HEIGHT}
        aria-valuemax={MAX_DOCK_HEIGHT}
        aria-valuenow={height}
        onPointerDown={beginResize}
        onKeyDown={resizeWithKeyboard}
      />
      <header className="agents-terminal-dock-header">
        <SquareTerminal size={14} />
        <span className="agents-terminal-dock-title">Terminal</span>
        <span className="agents-terminal-path">{session.cwd}</span>
        <IconButton label="Close terminal dock" onClick={onClose}>
          <X size={16} />
        </IconButton>
      </header>
      <div className="agents-terminal-dock-body">
        <Suspense fallback={<div className="terminal-view" />}>
          <TerminalView
            session={session}
            active={active}
            focusToken={focusToken}
            theme={theme}
            settings={settings}
            onTitleChange={onTitleChange}
          />
        </Suspense>
      </div>
    </section>
  );
}
