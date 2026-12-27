import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Search } from "lucide-react";
import { IconButton, Input, usePopoverLayer } from "../../ui";
import { TOOLBAR_GROUP_ICONS } from "./toolbarGroupIcons";

export type ToolbarIconPickerAnchor = {
  left: number;
  top: number;
  width: number;
  height: number;
};

export function ToolbarIconPicker({
  anchor,
  selected,
  onSelect,
  onClose,
}: {
  anchor: ToolbarIconPickerAnchor | null;
  selected?: string;
  onSelect: (name: string) => void;
  onClose: () => void;
}) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const [query, setQuery] = useState("");
  usePopoverLayer(rootRef);

  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root || !anchor) return;
    const width = root.offsetWidth;
    const height = root.offsetHeight;
    const left = Math.max(
      8,
      Math.min(
        anchor.left + anchor.width / 2 - width / 2,
        window.innerWidth - width - 8,
      ),
    );
    const above = anchor.top - height - 8;
    const top =
      above >= 8
        ? above
        : Math.max(
            8,
            Math.min(anchor.top + anchor.height + 8, window.innerHeight - height - 8),
          );
    root.style.left = `${left}px`;
    root.style.top = `${top}px`;
    root.style.visibility = "visible";
  }, [anchor]);

  useEffect(() => {
    const onPointerDown = (event: MouseEvent) => {
      if (rootRef.current?.contains(event.target as Node)) return;
      onClose();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [onClose]);

  const needle = query.trim().toLowerCase();
  const icons = needle
    ? TOOLBAR_GROUP_ICONS.filter((entry) =>
        entry.name.toLowerCase().includes(needle),
      )
    : TOOLBAR_GROUP_ICONS;

  return (
    <div
      ref={rootRef}
      popover="manual"
      className="toolbar-icon-picker fixed z-popover flex flex-col gap-sm w-[268px] p-sm border border-app-border rounded-lg bg-app-raised shadow-md"
      role="dialog"
      aria-label="Choose group icon"
      style={{ visibility: "hidden" }}
    >
      <Input
        className="toolbar-icon-picker-search w-full"
        placeholder="Search icons"
        aria-label="Search icons"
        leading={<Search size={14} />}
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        autoFocus
      />
      <div className="toolbar-icon-picker-grid grid grid-cols-6 gap-xs max-h-[220px] overflow-y-auto">
        {icons.map(({ name, Icon }) => (
          <IconButton
            key={name}
            label={name}
            size="sm"
            className={`toolbar-icon-picker-item w-full h-[32px] rounded-sm bg-transparent text-app-muted enabled:hover:bg-transparent enabled:hover:text-app-text focus-visible:bg-app-hover focus-visible:text-app-text aria-pressed:bg-app-hover aria-pressed:text-app-accent ${selected === name ? "is-selected" : ""}`}
            active={selected === name}
            onClick={() => onSelect(name)}
          >
            <Icon size={16} />
          </IconButton>
        ))}
      </div>
    </div>
  );
}
