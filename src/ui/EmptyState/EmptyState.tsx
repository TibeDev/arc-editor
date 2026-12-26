import type { ReactNode } from "react";

export type EmptyStateProps = {
  icon?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  compact?: boolean;
  error?: boolean;
  className?: string;
};

const SIZE_CLASSES = {
  normal: "ui-empty-state gap-sm px-xl py-3xl",
  compact: "ui-empty-state ui-empty-state--compact gap-xs px-sm py-lg",
} as const;

export default function EmptyState({
  icon,
  title,
  description,
  action,
  compact = false,
  error = false,
  className = "",
}: EmptyStateProps) {
  const classes = [
    "flex flex-col items-center justify-center text-app-muted text-center",
    SIZE_CLASSES[compact ? "compact" : "normal"],
    error ? "ui-empty-state--error" : "",
    className,
  ]
    .filter(Boolean)
    .join(" ");
  return (
    <div className={classes} role={error ? "alert" : undefined}>
      {icon && (
        <div className={`ui-empty-state-icon grid place-items-center ${error ? "text-app-error" : "text-app-muted"}`}>
          {icon}
        </div>
      )}
      <div className={`ui-empty-state-title text-lg font-medium ${error ? "text-app-error" : "text-app-secondary"}`}>
        {title}
      </div>
      {description && <div className="ui-empty-state-description max-w-[52ch] text-md leading-normal">{description}</div>}
      {action && <div className="ui-empty-state-action mt-xs">{action}</div>}
    </div>
  );
}
