import type { ButtonHTMLAttributes, ReactNode, Ref } from "react";
import "./IconButton.css";

/* eslint-disable react/button-has-type -- The component forwards a defaulted type prop. */

export type IconButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  label: string;
  size?: "sm" | "md";
  active?: boolean;
  variant?: "ghost" | "secondary";
  children: ReactNode;
  ref?: Ref<HTMLButtonElement>;
};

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
    "icon-button",
    `icon-button--${variant}`,
    size !== "md" ? `icon-button--${size}` : "",
    active ? "is-active" : "",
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
      title={props.title ?? label}
      aria-pressed={active || undefined}
    >
      {children}
    </button>
  );
}
