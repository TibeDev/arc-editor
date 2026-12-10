import { LayoutGrid, List } from "lucide-react";
import "./ViewSwitch.css";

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
  return (
    <button
      type="button"
      className={`ui-view-switch ${className}`.trim()}
      title={label}
      aria-label={label}
      aria-pressed={value === "grid"}
      onClick={() => onChange(value === "list" ? "grid" : "list")}
    >
      <span className={value === "list" ? "active" : ""}>
        <List size={14} />
      </span>
      <span className={value === "grid" ? "active" : ""}>
        <LayoutGrid size={14} />
      </span>
    </button>
  );
}
