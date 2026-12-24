import { useState } from "react";
import { formatShortcut, isModifierKey, shortcutFromEvent } from "../../lib/shortcuts";
import { Button } from "../../ui";

export default function ShortcutRecorder({ value, ariaLabel, onChange }: {
  value: string;
  ariaLabel: string;
  onChange: (next: string) => void;
}) {
  const [recording, setRecording] = useState(false);
  const [hint, setHint] = useState("");
  return <>
    <Button
      size="sm"
      aria-label={ariaLabel}
      aria-pressed={recording}
      onClick={() => { setRecording(true); setHint(""); }}
      onBlur={() => setRecording(false)}
      onKeyDown={(event) => {
        if (!recording) return;
        event.preventDefault();
        event.stopPropagation();
        if (event.key === "Escape") { setRecording(false); return; }
        if (isModifierKey(event.nativeEvent)) return;
        const next = shortcutFromEvent(event.nativeEvent);
        if (!next) { setHint("Add Ctrl or Alt, or use F1 to F24."); return; }
        onChange(next);
        setRecording(false);
        setHint("");
      }}
    >
      {recording ? hint || "Press keys…" : value ? formatShortcut(value) : "Set shortcut"}
    </Button>
    {value && !recording && <Button size="sm" variant="ghost" onClick={() => onChange("")}>Clear</Button>}
  </>;
}
