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
      className={`screen-toggle inline-flex items-center gap-0.5 p-0.5 border border-app-border rounded-md bg-app-raised shadow-sm${floating ? " screen-toggle-floating fixed top-sm left-1/2 -translate-x-1/2 z-titlebar" : ""}${compact ? " screen-toggle-compact flex-none gap-0 p-0 border-0 rounded-sm bg-transparent shadow-none" : ""}`}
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
            className={`screen-toggle-option [html_&]:enabled:hover:bg-transparent [html_&]:enabled:hover:text-app-text${compact ? " w-2xl h-2xl min-h-2xl p-0 gap-0 justify-center border-0 rounded-sm" : " min-h-2xl px-sm gap-xs border-transparent bg-transparent text-app-secondary text-sm"}${active ? " is-selected" : ""}`}
            aria-label={compact ? `${option.label} screen` : undefined}
            aria-pressed={active}
            onClick={() => onChange(option.screen)}
          >
            <Icon size={14} />
            <span className={`screen-toggle-label${compact ? " hidden" : ""}`}>{option.label}</span>
          </Button>
        );
      })}
    </div>
  );
}
