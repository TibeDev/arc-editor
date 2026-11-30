import type { InputHTMLAttributes, ReactNode } from "react";
import "./Input.css";

export type InputProps = InputHTMLAttributes<HTMLInputElement> & {
  leading?: ReactNode;
  trailing?: ReactNode;
  invalid?: boolean;
};

export default function Input({
  leading,
  trailing,
  invalid = false,
  className = "",
  ...props
}: InputProps) {
  const input = (
    <input
      {...props}
      className={`ui-input ${className}`.trim()}
      aria-invalid={invalid || undefined}
    />
  );
  if (!leading && !trailing) return input;
  return (
    <span className={`ui-input-wrap ${invalid ? "is-invalid" : ""}`}>
      {leading && <span className="ui-input-affix">{leading}</span>}
      {input}
      {trailing && <span className="ui-input-affix">{trailing}</span>}
    </span>
  );
}
