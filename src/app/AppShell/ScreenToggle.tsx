import { Code2, MessagesSquare } from "lucide-react";
import { Button } from "../../ui";
import type { AppScreen } from "../../lib/machinePreferences";

export default function ScreenToggle({
  screen,
  onChange,
  floating = false,
  compact = false,
}: {
  screen: AppScreen;
  onChange: (screen: AppScreen) => void;
  floating?: boolean;
  compact?: boolean;
}) {
  const options: { screen: AppScreen; label: string; icon: typeof Code2 }[] = [
    { screen: "editor", label: "Editor", icon: Code2 },
    { screen: "agents", label: "Agents", icon: MessagesSquare },
  ];
  return (
    <div
      className={`screen-toggle${floating ? " screen-toggle-floating" : ""}${compact ? " screen-toggle-compact" : ""}`}
      role="group"
      aria-label="Arc screens"
    >
      {options.map((option) => {
        const Icon = option.icon;
        const active = screen === option.screen;
        return (
          <Button
            key={option.screen}
            variant="ghost"
            size="sm"
            className={`screen-toggle-option${active ? " is-selected" : ""}`}
            aria-label={compact ? `${option.label} screen` : undefined}
            aria-pressed={active}
            onClick={() => onChange(option.screen)}
          >
            <Icon size={14} />
            <span className="screen-toggle-label">{option.label}</span>
          </Button>
        );
      })}
    </div>
  );
}
