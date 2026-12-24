import type { HTMLAttributes } from "react";

export type SpinnerProps = HTMLAttributes<HTMLSpanElement> & {
  size?: "sm" | "md";
};

export default function Spinner({ size = "md", className = "", ...props }: SpinnerProps) {
  return (
    <span
      {...props}
      className={`ui-spinner ${size === "sm" ? "ui-spinner--sm" : ""} ${className}`.trim()}
      aria-hidden="true"
    />
  );
}
