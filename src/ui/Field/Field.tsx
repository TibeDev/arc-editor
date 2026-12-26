import { createContext, useContext, useId } from "react";
import type { ReactNode } from "react";

export type FieldProps = {
  label?: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  htmlFor?: string;
  children: ReactNode;
  className?: string;
};

type FieldControlContextValue = {
  id: string;
  describedBy?: string;
  invalid: boolean;
};

const FieldControlContext = createContext<FieldControlContextValue | null>(null);

export function useFieldControl() {
  return useContext(FieldControlContext);
}

export default function Field({
  label,
  hint,
  error,
  htmlFor,
  children,
  className = "",
}: FieldProps) {
  const generatedId = useId();
  const hintId = useId();
  const errorId = useId();
  const controlId = htmlFor ?? generatedId;
  const describedBy = error ? errorId : hint ? hintId : undefined;
  const context = { id: controlId, describedBy, invalid: Boolean(error) };
  return (
    <div className={`ui-field flex flex-col gap-xs min-w-0 ${error ? "is-invalid" : ""} ${className}`.trim()}>
      {label && (
        <label className="ui-field-label text-app-secondary text-md font-medium" htmlFor={controlId}>
          {label}
        </label>
      )}
      <FieldControlContext.Provider value={context}>
        {children}
      </FieldControlContext.Provider>
      {error ? (
        <span className="ui-field-error ui-motion-error text-app-error text-sm leading-normal" id={errorId} role="alert">
          {error}
        </span>
      ) : (
        hint && (
          <span className="ui-field-hint text-app-muted text-sm leading-normal" id={hintId}>
            {hint}
          </span>
        )
      )}
    </div>
  );
}
