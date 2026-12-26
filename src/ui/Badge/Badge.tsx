import type { ReactNode } from "react";

export type BadgeProps = {
  tone?: "neutral" | "accent" | "success" | "warning" | "danger";
  dot?: boolean;
  children: ReactNode;
  className?: string;
};

const BASE =
  "ui-badge inline-flex items-center gap-xs h-[20px] px-sm border border-transparent rounded-pill font-ui text-sm font-medium leading-none whitespace-nowrap focus-visible:outline-1 focus-visible:outline-app-focus-ring focus-visible:outline-offset-1";

const TONE_CLASSES = {
  neutral: "ui-badge--neutral bg-app-hover text-app-secondary",
  accent: "ui-badge--accent bg-[color-mix(in_srgb,var(--app-accent)_18%,transparent)] text-app-accent",
  success: "ui-badge--success bg-[color-mix(in_srgb,var(--app-success)_18%,transparent)] text-app-success",
  warning: "ui-badge--warning bg-[color-mix(in_srgb,var(--app-warning)_18%,transparent)] text-app-warning",
  danger: "ui-badge--danger bg-[color-mix(in_srgb,var(--app-error)_18%,transparent)] text-app-error",
} as const;

export default function Badge({
  tone = "neutral",
  dot = false,
  children,
  className = "",
}: BadgeProps) {
  return (
    <span className={`${BASE} ${TONE_CLASSES[tone]} ${className}`.trim()}>
      {dot && <span className="ui-badge-dot size-[6px] flex-none rounded-circle bg-current" aria-hidden="true" />}
      {children}
    </span>
  );
}
