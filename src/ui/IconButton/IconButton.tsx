import type { ButtonHTMLAttributes, ReactNode, Ref } from "react";

/* eslint-disable react/button-has-type -- The component forwards a defaulted type prop. */

export type IconButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "title"> & {
  label: string;
  size?: "sm" | "md";
  active?: boolean;
  variant?: "ghost" | "secondary" | "nav";
  children: ReactNode;
  ref?: Ref<HTMLButtonElement>;
};

const BASE =
  "icon-button ui-pressable grid place-items-center p-0 border rounded-sm cursor-pointer focus-visible:outline-1 focus-visible:outline-app-focus-ring focus-visible:outline-offset-1 disabled:text-app-muted disabled:opacity-55 disabled:cursor-not-allowed";

const VARIANT_CLASSES = {
  ghost: {
    idle: "icon-button--ghost border-transparent bg-transparent text-app-muted enabled:hover:bg-transparent enabled:hover:text-app-text enabled:active:bg-app-selected enabled:active:text-app-text",
    active:
      "icon-button--ghost is-active border-transparent bg-app-selected text-app-text enabled:hover:bg-app-selected enabled:hover:text-app-text enabled:active:bg-app-selected enabled:active:text-app-text",
  },
  secondary: {
    idle: "icon-button--secondary border-app-border bg-app-raised text-app-secondary enabled:hover:bg-app-raised enabled:hover:text-app-text enabled:active:bg-app-selected enabled:active:text-app-text",
    active:
      "icon-button--secondary is-active border-app-border bg-app-selected text-app-text enabled:hover:bg-app-selected enabled:hover:text-app-text enabled:active:bg-app-selected enabled:active:text-app-text",
  },
} as const;

const SIZE_CLASSES = {
  md: "w-control-md h-control-md",
  sm: "icon-button--sm w-control-sm h-control-sm",
} as const;

const NAV_CLASSES =
  "icon-button relative w-full h-auto min-h-[52px] flex flex-col items-center justify-center gap-[3px] px-xs py-[2px] rounded-md bg-transparent text-xs font-medium text-app-muted hover:bg-app-hover hover:text-app-text aria-[current=page]:bg-app-selected aria-[current=page]:text-app-text aria-[current=page]:hover:bg-app-selected aria-[current=page]:hover:text-app-text aria-[current=page]:shadow-[inset_0_1px_0_var(--app-highlight)] disabled:opacity-50 disabled:cursor-default min-[1000px]:min-h-[46px] min-[1000px]:flex-row min-[1000px]:justify-start min-[1000px]:gap-[11px] min-[1000px]:px-[calc(var(--space-sm)_+_var(--space-xs))] min-[1000px]:py-0 min-[1000px]:text-md";

export default function IconButton({
  label,
  size = "md",
  active = false,
  variant = "ghost",
  className = "",
  children,
  type = "button",
  ref,
  ...props
}: IconButtonProps) {
  const classes = (
    variant === "nav"
      ? [NAV_CLASSES, className]
      : [BASE, VARIANT_CLASSES[variant][active ? "active" : "idle"], SIZE_CLASSES[size], className]
  )
    .filter(Boolean)
    .join(" ");
  return (
    <button
      {...props}
      ref={ref}
      type={type}
      className={classes}
      aria-label={label}
      aria-pressed={active || undefined}
    >
      {children}
    </button>
  );
}
