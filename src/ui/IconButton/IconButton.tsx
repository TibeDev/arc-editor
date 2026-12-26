import type { ButtonHTMLAttributes, ReactNode, Ref } from "react";

/* eslint-disable react/button-has-type -- The component forwards a defaulted type prop. */

export type IconButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "title"> & {
  label: string;
  size?: "sm" | "md";
  active?: boolean;
  variant?: "ghost" | "secondary";
  children: ReactNode;
  ref?: Ref<HTMLButtonElement>;
};

const BASE =
  "icon-button ui-pressable grid place-items-center p-0 border rounded-sm cursor-pointer focus-visible:outline-1 focus-visible:outline-app-focus-ring focus-visible:outline-offset-1 disabled:text-app-muted disabled:opacity-55 disabled:cursor-not-allowed";

const VARIANT_CLASSES = {
  ghost: {
    idle: "icon-button--ghost border-transparent bg-transparent text-app-muted enabled:hover:bg-app-hover enabled:hover:text-app-text enabled:active:bg-app-selected enabled:active:text-app-text",
    active:
      "icon-button--ghost is-active border-transparent bg-app-selected text-app-text enabled:hover:bg-app-hover enabled:hover:text-app-text enabled:active:bg-app-selected enabled:active:text-app-text",
  },
  secondary: {
    idle: "icon-button--secondary border-app-border bg-app-raised text-app-secondary enabled:hover:bg-app-hover enabled:hover:text-app-text enabled:active:bg-app-selected enabled:active:text-app-text",
    active:
      "icon-button--secondary is-active border-app-border bg-app-selected text-app-text enabled:hover:bg-app-hover enabled:hover:text-app-text enabled:active:bg-app-selected enabled:active:text-app-text",
  },
} as const;

const SIZE_CLASSES = {
  md: "w-control-md h-control-md",
  sm: "icon-button--sm w-control-sm h-control-sm",
} as const;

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
  const classes = [
    BASE,
    VARIANT_CLASSES[variant][active ? "active" : "idle"],
    SIZE_CLASSES[size],
    className,
  ]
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
