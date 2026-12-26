import { useEffect, useId, useRef } from 'react';
import type { ReactNode, RefObject } from 'react';
import { X } from "lucide-react";
import { restoreFocus } from "../../lib/a11y";
import { cancelMotionExit, runMotionExit } from "../../lib/motion";
import IconButton from "../IconButton/IconButton";

const DIALOG_SIZE_CLASSES = {
  sm: "ui-dialog--sm w-[min(360px,calc(100vw-32px))]",
  md: "ui-dialog--md w-[min(460px,calc(100vw-32px))]",
  lg: "ui-dialog--lg w-[min(640px,calc(100vw-32px))]",
} as const;

export type DialogProps = {
  open: boolean;
  title: ReactNode;
  description?: ReactNode;
  onClose: () => void;
  footer?: ReactNode;
  size?: "sm" | "md" | "lg";
  initialFocusRef?: RefObject<HTMLElement | null>;
  closeOnBackdrop?: boolean;
  closeButton?: boolean;
  className?: string;
  children?: ReactNode;
};

function firstFocusable(dialog: HTMLDialogElement) {
  return dialog.querySelector<HTMLElement>(
    "button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex='-1'])",
  );
}

export default function Dialog({
  open,
  title,
  description,
  onClose,
  footer,
  size = "md",
  initialFocusRef,
  closeOnBackdrop = true,
  closeButton = false,
  className = "",
  children,
}: DialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const triggerRef = useRef<HTMLElement | null>(null);
  const exitTokenRef = useRef(0);
  const titleId = useId();
  const descriptionId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open) {
      exitTokenRef.current += 1;
      cancelMotionExit(dialog);
      if (!dialog.open) {
        triggerRef.current = document.activeElement as HTMLElement | null;
        dialog.showModal();
      }
      const target = initialFocusRef?.current ?? firstFocusable(dialog);
      target?.focus();
      return;
    }
    if (!dialog.open) return;
    const token = ++exitTokenRef.current;
    const trigger = triggerRef.current;
    void runMotionExit(dialog).then(() => {
      if (exitTokenRef.current !== token) return;
      if (dialog.open) dialog.close();
      triggerRef.current = null;
      restoreFocus(trigger);
    });
  }, [open, initialFocusRef]);

  useEffect(() => {
    const dialog = dialogRef.current;
    return () => {
      exitTokenRef.current += 1;
      if (dialog) cancelMotionExit(dialog);
      if (dialog?.open) dialog.close();
      const trigger = triggerRef.current;
      triggerRef.current = null;
      restoreFocus(trigger);
    };
  }, []);

  return (
    <dialog
      ref={dialogRef}
      className={`ui-dialog ${DIALOG_SIZE_CLASSES[size]} relative max-h-[calc(100vh-48px)] m-auto p-0 overflow-auto border border-app-border rounded-xl bg-app-surface text-app-text shadow-md backdrop:bg-app-overlay ${className}`.trim()}
      aria-modal="true"
      aria-labelledby={titleId}
      aria-describedby={description ? descriptionId : undefined}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (closeOnBackdrop && event.target === event.currentTarget) onClose();
      }}
    >
      {closeButton && (
        <IconButton
          label="Close dialog"
          className="ui-dialog-close absolute top-sm right-sm z-content"
          onClick={onClose}
        >
          <X size={16} />
        </IconButton>
      )}
      <div className="ui-dialog-header flex flex-col gap-xs px-xl pt-xl">
        <h2 className="ui-dialog-title m-0 text-app-text text-xl font-semibold leading-tight" id={titleId}>
          {title}
        </h2>
        {description && (
          <p className="ui-dialog-description m-0 text-app-muted text-md leading-normal" id={descriptionId}>
            {description}
          </p>
        )}
      </div>
      {children && <div className="ui-dialog-body px-xl py-lg">{children}</div>}
      {footer && <div className="ui-dialog-footer flex items-center justify-end gap-sm px-xl pt-sm pb-xl">{footer}</div>}
    </dialog>
  );
}
