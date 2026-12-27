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
    <div className="agents-mode-picker relative min-w-0" ref={rootRef}>
      <Button
        ref={triggerRef}
        variant="ghost"
        size="sm"
        className="agents-model-trigger agents-mode-trigger inline-flex items-center gap-sm min-w-0 h-control-md [html_&]:min-h-control-md [html_&]:rounded-lg [html_&]:text-md font-normal max-w-[calc(var(--space-xs)*60)] px-sm border border-transparent [html_&]:bg-transparent [html_&]:text-app-secondary [html_&]:enabled:hover:border-app-border [html_&]:enabled:hover:bg-app-raised [html_&]:enabled:hover:text-app-text [html_&]:aria-expanded:border-app-border [html_&]:aria-expanded:bg-app-raised [html_&]:aria-expanded:text-app-text agents-max-520:w-control-md agents-max-520:justify-center [&_.ui-button-content]:gap-sm [&_.ui-button-content]:max-w-[calc(var(--space-xs)*50)] [&_.ui-button-content]:min-w-0"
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
        <span className="min-w-0 max-w-[calc(var(--space-xs)*50)] truncate agents-max-520:hidden">{selected.label}</span>
      </Button>
      {open ? (
        <div
          ref={menu.menuRef}
          popover="manual"
          className="agents-mode-popover absolute right-0 bottom-[calc(100%+var(--space-sm))] z-popover w-[calc(var(--space-xs)*57.5)] overflow-y-auto scrollbar-none p-sm border border-app-border-subtle rounded-xl bg-app-raised shadow-md"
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
              className={`w-full min-h-control-md flex items-center justify-between gap-sm px-sm py-xs rounded-lg text-app-text text-left text-md hover:bg-app-selected ${entry.value === mode ? "selected bg-app-selected" : "bg-transparent"}`}
              onClick={() => {
                onChange(entry.value);
                menu.closeAndRestore();
              }}
            >
              <span className="agents-mode-option flex items-center gap-sm">
                <Icon size={15} />
                <span className="grid gap-px">
                  {entry.label}
                  <small className="text-app-muted text-xs">{entry.hint}</small>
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
