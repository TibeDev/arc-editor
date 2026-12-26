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
      className={`message ${message.startsWith("Could not") ? "error" : ""}`}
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
      <span className="message-dot" aria-hidden="true" />
      <span className="message-text">{message}</span>
      {onUndoDeletion && message.startsWith("Deleted ") && (
        <Button
          variant="ghost"
          size="sm"
          className="message-action"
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
        className="message-dismiss"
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
