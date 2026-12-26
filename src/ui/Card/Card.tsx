import type { ReactNode } from "react";

export type CardProps = {
  header?: ReactNode;
  actions?: ReactNode;
  footer?: ReactNode;
  children?: ReactNode;
  className?: string;
  variant?: "flat" | "raised" | "danger";
};

const VARIANT_CLASSES = {
  flat: "ui-card--flat border-app-border-subtle bg-transparent",
  raised: "ui-card--raised border-app-border-subtle bg-app-surface",
  danger: "ui-card--danger border-[color-mix(in_srgb,var(--app-error)_55%,var(--app-border))] bg-app-surface",
} as const;

export default function Card({
  header,
  actions,
  footer,
  children,
  className = "",
  variant = "raised",
}: CardProps) {
  return (
    <section className={`ui-card flex flex-col min-w-0 border rounded-lg ${VARIANT_CLASSES[variant]} ${className}`.trim()}>
      {(header || actions) && (
        <div className="ui-card-header flex items-center justify-between gap-sm p-lg border-b border-app-border-subtle">
          {header && <div className="ui-card-title min-w-0 text-app-text text-lg font-medium">{header}</div>}
          {actions && <div className="ui-card-actions flex items-center gap-sm flex-none">{actions}</div>}
        </div>
      )}
      {children && <div className="ui-card-body p-lg">{children}</div>}
      {footer && <div className="ui-card-footer flex items-center justify-end gap-sm border-t border-app-border-subtle px-lg py-sm">{footer}</div>}
    </section>
  );
}
