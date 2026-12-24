import type { InputHTMLAttributes, ReactNode, Ref } from "react";
import { useFieldControl } from "../Field/Field";
import "./Input.css";

export type InputProps = InputHTMLAttributes<HTMLInputElement> & {
  leading?: ReactNode;
  trailing?: ReactNode;
  invalid?: boolean;
  ref?: Ref<HTMLInputElement>;
};

export default function Input({
  leading,
  trailing,
  invalid = false,
  className = "",
  id,
  ...props
}: InputProps) {
  const field = useFieldControl();
  const isInvalid = invalid || Boolean(field?.invalid);
  const describedBy = [props["aria-describedby"], field?.describedBy].filter(Boolean).join(" ") || undefined;
  const input = (
    <input
      {...props}
      id={id ?? field?.id}
      aria-describedby={describedBy}
      className={`ui-input ${className}`.trim()}
      aria-invalid={isInvalid || undefined}
    />
  );
  if (!leading && !trailing) return input;
  return (
    <span className={`ui-input-wrap ${isInvalid ? "is-invalid" : ""}`}>
      {leading && <span className="ui-input-affix">{leading}</span>}
      {input}
      {trailing && <span className="ui-input-affix">{trailing}</span>}
    </span>
  );
}
