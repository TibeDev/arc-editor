import type { InputHTMLAttributes, ReactNode, Ref } from "react";
import { useFieldControl } from "../Field/Field";

export type InputProps = InputHTMLAttributes<HTMLInputElement> & {
  leading?: ReactNode;
  trailing?: ReactNode;
  invalid?: boolean;
  variant?: "default" | "touch";
  ref?: Ref<HTMLInputElement>;
};

const BASE =
  "ui-input ui-motion-field w-full min-w-0 border bg-app-input text-app-text font-ui placeholder:text-app-muted aria-invalid:border-app-error disabled:opacity-55 disabled:cursor-not-allowed";

const VARIANT_CLASSES = {
  default:
    "h-control-md border-app-border rounded-sm text-md enabled:hover:border-[color-mix(in_srgb,var(--app-border)_60%,var(--app-text))] enabled:active:border-app-border focus-visible:outline-1 focus-visible:outline-app-focus-ring focus-visible:outline-offset-0 focus-visible:border-app-focus-ring",
  touch: "ui-input--touch h-[40px] border-app-accent rounded-md text-xl",
} as const;

export default function Input({
  leading,
  trailing,
  invalid = false,
  variant = "default",
  className = "",
  id,
  ...props
}: InputProps) {
  const field = useFieldControl();
  const isInvalid = invalid || Boolean(field?.invalid);
  const describedBy = [props["aria-describedby"], field?.describedBy].filter(Boolean).join(" ") || undefined;
  const padding =
    variant === "touch"
      ? "px-[10px] py-0"
      : leading
        ? trailing
          ? "pl-3xl pr-2xl"
          : "pl-3xl pr-sm"
        : trailing
          ? "pl-sm pr-2xl"
          : "px-sm";
  const input = (
    <input
      {...props}
      id={id ?? field?.id}
      aria-describedby={describedBy}
      className={`${BASE} ${VARIANT_CLASSES[variant]} ${padding} ${leading || trailing ? "flex-1" : ""} ${className}`.trim()}
      aria-invalid={isInvalid || undefined}
    />
  );
  if (!leading && !trailing) return input;
  return (
    <span className={`ui-input-wrap relative flex items-center min-w-0 w-full ${isInvalid ? "is-invalid" : ""}`.trim()}>
      {leading && <span className="ui-input-affix absolute left-sm inline-flex items-center text-app-muted pointer-events-none">{leading}</span>}
      {input}
      {trailing && <span className="ui-input-affix absolute right-sm inline-flex items-center text-app-muted pointer-events-none">{trailing}</span>}
    </span>
  );
}
