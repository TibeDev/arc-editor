import { useEffect, useRef, useState } from "react";
import { ChevronRight, Terminal as TerminalIcon, Trash2 } from "lucide-react";
import { EmptyState, IconButton, Input } from "../ui";
import type { DebugSessionState, OutputLineEntry } from "../lib/debug/store";
import "./DebugConsole.css";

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
    <section className="debug-console" aria-label="Debug Console">
      <header className="debug-console-header">
        <div className="debug-console-heading">
          <TerminalIcon size={15} />
          <strong>Debug Console</strong>
        </div>
        <IconButton
          label="Clear Debug Console"
          title="Clear output"
          disabled={output.length === 0}
          onClick={onClear}
        >
          <Trash2 size={15} />
        </IconButton>
      </header>
      <div
        className="debug-console-output"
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
            compact
            icon={<TerminalIcon size={20} />}
            title="No output yet"
            description="Program output and evaluated expressions appear here."
          />
        ) : (
          output.map((line) => (
            <div
              key={line.seq}
              className={`debug-console-line debug-console-line--${line.category}`}
            >
              {line.text || " "}
            </div>
          ))
        )}
      </div>
      <div className="debug-console-eval">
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
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== "Enter") return;
            event.preventDefault();
            void submit();
          }}
        />
        {!canEvaluate && (
          <p className="debug-console-hint">
            Start a debug session to evaluate expressions.
          </p>
        )}
      </div>
    </section>
  );
}
