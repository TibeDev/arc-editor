import { useRef, useState } from "react";
import {
  Check,
  Flame,
  Shield,
  Sparkles,
} from "lucide-react";
import type { AgentPermissionMode } from "../../../../../lib/agents/types";
import { Button, useAnchoredPopover } from "../../../../../ui";
import usePopoverLayout from "../../../common/usePopoverLayout";
import useMenuKeyboard from "../../../common/useMenuKeyboard";

const MODES: Array<{
  value: AgentPermissionMode;
  label: string;
  hint: string;
  icon: typeof Shield;
}> = [
  { value: "supervised", label: "Ask every time", hint: "Ask every time", icon: Shield },
  {
    value: "smart",
    label: "Smart auto",
    hint: "Auto routine, ask sensitive",
    icon: Sparkles,
  },
  { value: "yolo", label: "Full access", hint: "Never ask", icon: Flame },
];

export default function AgentModePicker({
  mode,
  onChange,
}: {
  mode: AgentPermissionMode;
  onChange: (mode: AgentPermissionMode) => void;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menu = useMenuKeyboard({
    open,
    onClose: () => setOpen(false),
    rootRef,
    triggerRef,
  });
  const { maxHeight, maxWidth } = usePopoverLayout(open, rootRef);
  useAnchoredPopover({
    active: open,
    popoverRef: menu.menuRef,
    anchorRef: rootRef,
    placement: "top-end",
    offset: 8,
  });
  const selected = MODES.find((entry) => entry.value === mode) ?? MODES[0];
  const SelectedIcon = selected.icon;

  return (
    <div className="agents-mode-picker" ref={rootRef}>
      <Button
        ref={triggerRef}
        variant="ghost"
        size="sm"
        className="agents-model-trigger agents-mode-trigger"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        onKeyDown={(event) => {
          if (!open && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
            event.preventDefault();
            setOpen(true);
          }
        }}
      >
        <SelectedIcon size={15} />
        <span>{selected.label}</span>
      </Button>
      {open ? (
        <div
          ref={menu.menuRef}
          popover="manual"
          className="agents-mode-popover"
          role="menu"
          aria-label="Permission mode"
          tabIndex={-1}
          style={{ maxHeight, maxWidth }}
          onKeyDown={menu.onMenuKeyDown}
        >
          {MODES.map((entry) => {
            const Icon = entry.icon;
            return (
            <button
              type="button"
              key={entry.value}
              role="menuitemradio"
              aria-checked={entry.value === mode}
              className={entry.value === mode ? "selected" : ""}
              onClick={() => {
                onChange(entry.value);
                menu.closeAndRestore();
              }}
            >
              <span className="agents-mode-option">
                <Icon size={15} />
                <span>
                  {entry.label}
                  <small>{entry.hint}</small>
                </span>
              </span>
              {entry.value === mode ? <Check size={15} /> : null}
            </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
