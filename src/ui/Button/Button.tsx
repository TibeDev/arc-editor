import type { ButtonHTMLAttributes, ReactNode, Ref } from "react";
import Spinner from "../Spinner";

/* eslint-disable react/button-has-type -- The component forwards a defaulted type prop. */

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger" | "danger-outline";
export type ButtonSize = "sm" | "md" | "touch";

export type ButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "title"> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
  iconOnly?: boolean;
  loading?: boolean;
  children?: ReactNode;
  ref?: Ref<HTMLButtonElement>;
};

const BASE =
  "action-button ui-pressable inline-flex items-center justify-center border font-ui font-medium whitespace-nowrap cursor-pointer focus-visible:outline-1 focus-visible:outline-app-focus-ring focus-visible:outline-offset-1";

const VARIANT_CLASSES = {
  primary:
    "action-button--primary bg-app-accent text-app-accent-text enabled:hover:bg-app-accent-strong enabled:active:bg-[color-mix(in_srgb,var(--app-accent)_82%,var(--app-text))] enabled:active:border-app-border disabled:border-[color-mix(in_srgb,var(--app-border)_70%,var(--app-accent))] disabled:bg-[color-mix(in_srgb,var(--app-accent)_18%,var(--app-raised))] disabled:text-app-text",
  secondary:
    "action-button--secondary border-app-border bg-app-raised text-app-text enabled:hover:bg-app-selected enabled:active:bg-[color-mix(in_srgb,var(--app-selected)_72%,var(--app-text)_8%)] enabled:active:border-app-border disabled:border-app-border disabled:bg-app-hover disabled:text-app-muted",
  ghost:
    "action-button--ghost border-transparent bg-transparent text-app-secondary enabled:hover:bg-app-hover enabled:hover:text-app-text enabled:active:bg-app-selected enabled:active:text-app-text disabled:border-app-border disabled:bg-app-hover disabled:text-app-muted",
  danger:
    "action-button--danger bg-app-error text-app-accent-text enabled:hover:bg-[color-mix(in_srgb,var(--app-error)_84%,var(--app-text))] enabled:active:bg-[color-mix(in_srgb,var(--app-error)_74%,var(--app-text))] enabled:active:border-app-border disabled:border-[color-mix(in_srgb,var(--app-border)_70%,var(--app-error))] disabled:bg-[color-mix(in_srgb,var(--app-error)_18%,var(--app-raised))] disabled:text-app-text",
  "danger-outline":
    "action-button--danger-outline border-app-border bg-transparent text-app-error disabled:border-app-border disabled:bg-transparent disabled:text-app-error",
} as const;

const LOADING_VARIANT_CLASSES = {
  primary:
    "action-button--primary bg-app-accent text-transparent disabled:border-transparent disabled:bg-app-accent",
  secondary:
    "action-button--secondary border-app-border bg-app-raised text-transparent disabled:border-app-border disabled:bg-app-hover",
  ghost:
    "action-button--ghost border-transparent bg-transparent text-transparent disabled:border-app-border disabled:bg-app-hover",
  danger:
    "action-button--danger bg-app-error text-transparent disabled:border-transparent disabled:bg-app-error",
  "danger-outline":
    "action-button--danger-outline border-app-border bg-transparent text-transparent disabled:border-app-border disabled:bg-transparent",
} as const;

const SIZE_CLASSES = {
  md: "min-h-control-md rounded-sm px-lg gap-sm text-md",
  sm: "min-h-control-sm rounded-sm px-sm gap-xs text-sm",
  touch: "min-h-[44px] rounded-md px-lg gap-sm text-lg",
} as const;

const ICON_SIZE_CLASSES = {
  md: "action-button--compact w-control-md h-control-md min-h-control-md rounded-sm flex-none p-0",
  sm: "action-button--sm action-button--compact w-control-sm h-control-sm min-h-control-sm rounded-sm flex-none p-0",
  touch: "action-button--compact w-control-md h-control-md min-h-control-md rounded-md flex-none p-0",
} as const;

const DISABLED_CLASSES = "disabled:cursor-not-allowed disabled:opacity-100";

export function buttonClasses({
  variant = "secondary",
  size = "md",
  iconOnly = false,
  loading = false,
  className = "",
}: {
  variant?: ButtonVariant;
  size?: ButtonSize;
  iconOnly?: boolean;
  loading?: boolean;
  className?: string;
} = {}) {
  return [
    BASE,
    loading ? LOADING_VARIANT_CLASSES[variant] : VARIANT_CLASSES[variant],
    iconOnly ? ICON_SIZE_CLASSES[size] : SIZE_CLASSES[size],
    !iconOnly && size === "sm" ? "action-button--sm" : "",
    variant === "danger-outline"
      ? "disabled:cursor-not-allowed disabled:opacity-50"
      : DISABLED_CLASSES,
    loading ? "is-loading relative text-transparent" : "",
    className,
  ]
    .filter(Boolean)
    .join(" ");
}

export default function Button({
  variant = "secondary",
  size = "md",
  iconOnly = false,
  loading = false,
  disabled,
  className = "",
  children,
  type = "button",
  ref,
  ...props
}: ButtonProps) {
  const classes = buttonClasses({ variant, size, iconOnly, loading, className });
  const spinnerClass =
    variant === "primary" || variant === "danger"
      ? "ui-button-spinner absolute text-app-accent-text"
      : "ui-button-spinner absolute text-app-text";
  return (
    <button
      {...props}
      ref={ref}
      type={type}
      className={classes}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
    >
      {loading && <Spinner size="sm" className={spinnerClass} />}
      <span className={`ui-button-content inline-flex items-center ${size === "sm" ? "gap-xs" : "gap-sm"} ${loading ? "opacity-0" : ""}`.trim()}>
        {children}
      </span>
    </button>
  );
}
