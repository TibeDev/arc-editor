import { useEffect, useRef, useState } from "react";
import { ChevronRight, Terminal as TerminalIcon, Trash2 } from "lucide-react";
import { EmptyState, IconButton, Input } from "../../ui";
import type { DebugSessionState, OutputLineEntry } from "../../lib/debug/store";

const LINE_CLASSES: Record<OutputLineEntry["category"], string> = {
  stdout: "debug-console-line debug-console-line--stdout min-h-[18px] whitespace-pre-wrap wrap-anywhere",
  stderr: "debug-console-line debug-console-line--stderr min-h-[18px] whitespace-pre-wrap wrap-anywhere text-app-error",
  console: "debug-console-line debug-console-line--console min-h-[18px] whitespace-pre-wrap wrap-anywhere text-app-text",
  telemetry: "debug-console-line debug-console-line--telemetry min-h-[18px] whitespace-pre-wrap wrap-anywhere text-app-muted",
};

export default function DebugConsole({
  output,
  status,
  onEvaluate,
  onClear,
}: {
  output: OutputLineEntry[];
  status: DebugSessionState["status"];
  onEvaluate: (expression: string) => Promise<void>;
  onClear: () => void;
}) {
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const stickToBottom = useRef(true);
  const canEvaluate = status === "running" || status === "paused";

  useEffect(() => {
    const element = scrollRef.current;
    if (!element || !stickToBottom.current) return;
    element.scrollTop = element.scrollHeight;
  }, [output]);

  const submit = async () => {
    const expression = draft.trim();
    if (!expression || !canEvaluate || busy) return;
    setDraft("");
    setBusy(true);
    try {
      await onEvaluate(expression);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section
      className="debug-console min-w-0 min-h-0 flex-1 flex flex-col overflow-hidden bg-app-canvas text-app-text text-lg"
      aria-label="Debug Console"
    >
      <div
        className="debug-console-output ligatures-none min-h-0 flex-1 overflow-y-auto px-xl py-lg font-code text-md leading-normal"
        ref={scrollRef}
        role="log"
        aria-label="Debug output"
        onScroll={(event) => {
          const element = event.currentTarget;
          stickToBottom.current =
            element.scrollHeight - element.scrollTop - element.clientHeight < 24;
        }}
      >
        {output.length === 0 ? (
          <EmptyState
            className="m-auto"
            compact
            icon={<TerminalIcon size={20} />}
            title="No output yet"
            description="Program output and evaluated expressions appear here."
          />
        ) : (
          output.map((line) => (
            <div key={line.seq} className={LINE_CLASSES[line.category]}>
              {line.text || " "}
            </div>
          ))
        )}
      </div>
      <div className="debug-console-eval flex-none flex flex-col gap-xs px-xl pt-sm pb-lg border-t border-app-border-subtle bg-app-surface">
        <Input
          value={draft}
          disabled={!canEvaluate || busy}
          leading={<ChevronRight size={14} />}
          aria-label="Evaluate expression"
          placeholder={
            canEvaluate
              ? "Evaluate expression…"
              : "Start a debug session to evaluate expressions"
          }
          trailing={
            <IconButton
              label="Clear Debug Console"
              size="sm"
              disabled={output.length === 0}
              onClick={onClear}
            >
              <Trash2 size={14} />
            </IconButton>
          }
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== "Enter") return;
            event.preventDefault();
            void submit();
          }}
        />
        {!canEvaluate && (
          <p className="debug-console-hint m-0 text-app-muted text-sm">
            Start a debug session to evaluate expressions.
          </p>
        )}
      </div>
    </section>
  );
}
