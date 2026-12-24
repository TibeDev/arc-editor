import type { ButtonHTMLAttributes, ReactNode, Ref } from "react";
import Spinner from "../Spinner";
import "./Button.css";

/* eslint-disable react/button-has-type -- The component forwards a defaulted type prop. */

export type ButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "title"> & {
  variant?: "primary" | "secondary" | "ghost" | "danger";
  size?: "sm" | "md";
  iconOnly?: boolean;
  loading?: boolean;
  children?: ReactNode;
  ref?: Ref<HTMLButtonElement>;
};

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
  const classes = [
    "action-button",
    `action-button--${variant}`,
    size !== "md" ? `action-button--${size}` : "",
    iconOnly ? "action-button--compact" : "",
    loading ? "is-loading" : "",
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
      disabled={disabled || loading}
      aria-busy={loading || undefined}
    >
      {loading && <Spinner size="sm" className="ui-button-spinner" />}
      <span className="ui-button-content">{children}</span>
    </button>
  );
}
