import { LayoutGrid, List } from "lucide-react";

export type ViewMode = "list" | "grid";

export type ViewSwitchProps = {
  value: ViewMode;
  onChange: (next: ViewMode) => void;
  className?: string;
};

export default function ViewSwitch({
  value,
  onChange,
  className = "",
}: ViewSwitchProps) {
  const label = value === "list" ? "Switch to grid view" : "Switch to list view";
  const itemClass = "grid place-items-center w-[26px] h-2xl rounded-md group-hover:text-app-text";
  return (
    <button
      type="button"
      className={`ui-view-switch group flex-none flex items-center gap-0.5 p-0.5 border border-transparent rounded-xl bg-app-surface text-app-muted cursor-pointer enabled:active:bg-app-hover focus-visible:outline-1 focus-visible:outline-app-focus-ring focus-visible:outline-offset-1 ${className}`.trim()}
      aria-label={label}
      aria-pressed={value === "grid"}
      onClick={() => onChange(value === "list" ? "grid" : "list")}
    >
      <span className={`${itemClass} ${value === "list" ? "active bg-app-selected text-app-text" : "text-app-muted"}`}>
        <List size={14} />
      </span>
      <span className={`${itemClass} ${value === "grid" ? "active bg-app-selected text-app-text" : "text-app-muted"}`}>
        <LayoutGrid size={14} />
      </span>
    </button>
  );
}
