import { useEffect, useRef } from "react";
import { invoke } from "@tauri-apps/api/core";
import { readText } from "@tauri-apps/plugin-clipboard-manager";
import { defaultTheme, open } from 'rioterm';
import type { RioTermHandle, Theme } from 'rioterm';
import { subscribeTerminalOutput, terminalOutputReady } from "../../lib/terminalOutput";
import { resolveTerminalFont } from '../../lib/settings';
import type { AppSettings, ThemeDefinition } from '../../lib/settings';

type TerminalSession = { id: string; cwd: string; command?: string };
type TerminalSettings = Pick<AppSettings,
  "terminalFontFamily" | "terminalFontSize" | "terminalCursorStyle"
  | "terminalScrollback" | "terminalPadding" | "terminalSelectionColor"
  | "appTheme"
>;

function terminalTheme(theme: ThemeDefinition, settings: TerminalSettings): Theme {
  return {
    ...defaultTheme,
    background: theme.colors.editor,
    foreground: theme.colors.text,
    cursor: theme.colors.cursor,
    selectionBackground: settings.terminalSelectionColor || theme.colors.selection,
  };
}

export default function TerminalView({ session, active, theme, settings, onTitleChange, focusToken }: {
  session: TerminalSession;
  active: boolean;
  theme: ThemeDefinition;
  settings: TerminalSettings;
  onTitleChange: (id: string, title: string) => void;
  focusToken?: number;
}) {
  const host = useRef<HTMLDivElement>(null);
  const handle = useRef<RioTermHandle | null>(null);
  const activeRef = useRef(active);
  const fontFamily = resolveTerminalFont(settings);

  useEffect(() => {
    activeRef.current = active;
    if (active) handle.current?.focus();
  }, [active, focusToken]);

  useEffect(() => {
    const element = host.current;
    if (!element) return;
    let disposed = false;
    let cleanupSession: (() => void) | undefined;

    const start = async () => {
      try {
        await terminalOutputReady();
        if (disposed) return;
        const opened = await open(element, {
          renderer: "canvas",
          autoFocus: false,
          fit: false,
          scrollback: settings.terminalScrollback,
          fontSize: settings.terminalFontSize,
          fontFamily,
          cursorStyle: settings.terminalCursorStyle,
          theme: terminalTheme(theme, settings),
        });
        if (disposed) {
          opened.dispose();
          return;
        }
        handle.current = opened;
        const term = opened.terminal;
        const decoder = new TextDecoder();
        let suppressInput = false;
        let inputBuffer = "";
        let inputTimer: number | null = null;
        let lastSize = "";

        const flushInput = () => {
          inputTimer = null;
          if (!inputBuffer) return;
          const pending = inputBuffer;
          inputBuffer = "";
          void invoke("terminal_write", { id: session.id, data: pending }).catch((error: unknown) => {
            if (!disposed) term.write(`\r\nTerminal input failed: ${String(error)}\r\n`);
          });
        };

        const syncSize = (force = false) => {
          const size = `${term.options.cols}x${term.options.rows}`;
          if (!force && size === lastSize) return;
          lastSize = size;
          void invoke("terminal_resize", {
            id: session.id,
            cols: term.options.cols,
            rows: term.options.rows,
          }).catch(() => undefined);
        };

        const renderer = opened.renderer;
        const baseCellWidth = renderer.cellWidth;
        const baseCellHeight = renderer.cellHeight;
        let fitFrame: number | null = null;
        const fitToSurface = () => {
          const width = element.clientWidth;
          const height = element.clientHeight;
          if (!width || !height || !baseCellWidth || !baseCellHeight) return;
          const cols = Math.max(2, Math.floor(width / baseCellWidth));
          const rows = Math.max(2, Math.floor(height / baseCellHeight));
          const cellWidth = width / cols;
          Reflect.set(renderer, "cellWidth", cellWidth);
          term.setCellSize(cellWidth, baseCellHeight);
          if (cols !== term.options.cols || rows !== term.options.rows) term.resize(cols, rows);
          if (renderer.element instanceof HTMLCanvasElement) {
            renderer.schedule();
          } else {
            renderer.element.style.letterSpacing = `${cellWidth - baseCellWidth}px`;
          }
        };
        const fitObserver = new ResizeObserver(() => {
          if (fitFrame !== null) return;
          fitFrame = window.requestAnimationFrame(() => {
            fitFrame = null;
            if (!disposed) fitToSurface();
          });
        });
        fitObserver.observe(element);
        fitToSurface();

        const onKeyDownCapture = (event: KeyboardEvent) => {
          if (event.type !== "keydown" || event.metaKey || event.altKey) return;
          if (event.ctrlKey && event.shiftKey && event.key.toLowerCase() === "v") {
            event.preventDefault();
            event.stopImmediatePropagation();
            void readText().then((text) => {
              if (text && !disposed) term.paste(text);
            }).catch(() => undefined);
            return;
          }
          if (event.shiftKey && !event.ctrlKey && event.key === "Enter" && event.isTrusted && event.target instanceof HTMLTextAreaElement) {
            event.preventDefault();
            event.stopImmediatePropagation();
            event.target.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", ctrlKey: true, repeat: event.repeat }));
          }
        };
        element.addEventListener("keydown", onKeyDownCapture, true);

        const disposables = [
          { dispose: () => element.removeEventListener("keydown", onKeyDownCapture, true) },
          term.onUpdate(() => syncSize()),
          term.onTitleChange((title) => onTitleChange(session.id, title.trim() || "Terminal")),
          term.onData((bytes) => {
            if (suppressInput || disposed) return;
            inputBuffer += decoder.decode(bytes);
            if (inputTimer === null) inputTimer = window.setTimeout(flushInput, 8);
          }),
        ];

        const unsubscribe = subscribeTerminalOutput(session.id, (data, replay) => {
          if (replay) suppressInput = true;
          try {
            term.write(data);
          } finally {
            if (replay) suppressInput = false;
          }
        });

        if (activeRef.current) opened.focus();

        cleanupSession = () => {
          unsubscribe();
          fitObserver.disconnect();
          if (fitFrame !== null) {
            window.cancelAnimationFrame(fitFrame);
            fitFrame = null;
          }
          for (const disposable of disposables) disposable.dispose();
          if (inputTimer !== null) {
            window.clearTimeout(inputTimer);
            inputTimer = null;
          }
        };

        await invoke("terminal_spawn", {
          id: session.id,
          cwd: session.cwd || null,
          command: session.command ?? null,
        });
        if (!disposed) syncSize(true);
      } catch (error) {
        if (!disposed && host.current) {
          host.current.textContent = `Terminal failed to start: ${String(error)}`;
        }
      }
    };

    void start();

    return () => {
      disposed = true;
      cleanupSession?.();
      handle.current?.dispose();
      handle.current = null;
    };
  }, [
    session.id,
    session.cwd,
    session.command,
    onTitleChange,
    fontFamily,
    settings.terminalFontSize,
    settings.terminalScrollback,
    settings.terminalCursorStyle,
    settings.terminalSelectionColor,
    theme,
  ]);

  return (
    <div
      className="terminal-view w-full h-full p-sm"
      style={{ padding: settings.terminalPadding }}
      aria-label="Terminal"
    >
      <div ref={host} className="terminal-surface w-full h-full overflow-hidden" />
    </div>
  );
}
