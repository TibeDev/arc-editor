/* eslint-disable jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions -- Toast click mirrors the dismiss control. */
import type { RefObject } from "react";
import { X } from "lucide-react";
import { Button, IconButton } from "../../ui";

export default function AppToast({
  message,
  notificationsEnabled,
  messageHoveredRef,
  setMessage,
  onUndoDeletion,
}: {
  message: string;
  notificationsEnabled: boolean;
  messageHoveredRef: RefObject<boolean>;
  setMessage: (update: string | ((current: string) => string)) => void;
  onUndoDeletion?: () => void | Promise<void>;
}) {
  if (!message || !notificationsEnabled) return null;
  return (
    <div
      className={`message fixed right-lg bottom-lg z-toast w-[min(360px,calc(100vw_-_var(--space-2xl)))] flex items-center gap-sm pl-lg pr-sm py-sm border rounded-lg shadow-md text-app-text text-md leading-normal cursor-pointer ${message.startsWith("Could not") ? "error border-[color-mix(in_srgb,var(--app-error)_45%,var(--app-border))] bg-[color-mix(in_srgb,var(--app-raised)_94%,transparent)]" : "border-app-border bg-[color-mix(in_srgb,var(--app-raised)_94%,transparent)]"}`}
      role={message.startsWith("Could not") ? "alert" : "status"}
      onMouseDown={(event) => {
        event.currentTarget.style.cursor = "default";
      }}
      onClick={() => {
        messageHoveredRef.current = false;
        setMessage("");
      }}
      onMouseEnter={() => {
        messageHoveredRef.current = true;
      }}
      onMouseLeave={() => {
        messageHoveredRef.current = false;
        const leaving = message;
        window.setTimeout(
          () =>
            setMessage((current) => (current === leaving ? "" : current)),
          900,
        );
      }}
    >
      <span className={`message-dot flex-none w-[6px] h-[6px] rounded-circle ${message.startsWith("Could not") ? "bg-app-error" : "bg-app-accent"}`} aria-hidden="true" />
      <span className="message-text flex-1 min-w-0 wrap-anywhere">{message}</span>
      {onUndoDeletion && message.startsWith("Deleted ") && (
        <Button
          variant="ghost"
          size="sm"
          className="message-action flex-none"
          onClick={(event) => {
            event.stopPropagation();
            messageHoveredRef.current = false;
            void onUndoDeletion();
          }}
        >
          Undo
        </Button>
      )}
      <IconButton
        className="message-dismiss flex-none"
        label="Dismiss notification"
        size="sm"
        onClick={(event) => {
          event.stopPropagation();
          setMessage("");
        }}
      >
        <X size={14} />
      </IconButton>
    </div>
  );
}
