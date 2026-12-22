import type { ReactNode, RefObject } from "react";
import { Fragment } from "react";
import { X } from "lucide-react";
import { Button, IconButton } from "../ui";
import type { PluginStatusItem } from "../lib/pluginRuntime";
import type { LayoutNode } from "../lib/splitLayout";
import { toolbarDropTarget } from "./helpers";

export function EditorArea({
  layout,
  renderLayout,
  pluginStatusItems,
  runPluginStatusItem,
  toolbarDrag,
  setToolbarDrag,
  orderedToolbarItems,
  reorderToolbar,
  message,
  notificationsEnabled,
  messageHoveredRef,
  setMessage,
  onUndoDeletion,
}: {
  layout: LayoutNode;
  renderLayout: (node: LayoutNode) => ReactNode;
  pluginStatusItems: PluginStatusItem[];
  runPluginStatusItem: (item: PluginStatusItem) => Promise<void>;
  toolbarDrag: {
    sourceId: string;
    targetId: string;
    after: boolean;
  } | null;
  setToolbarDrag: (
    update:
      | {
          sourceId: string;
          targetId: string;
          after: boolean;
        }
      | null
      | ((
          current: {
            sourceId: string;
            targetId: string;
            after: boolean;
          } | null,
        ) => {
          sourceId: string;
          targetId: string;
          after: boolean;
        } | null),
  ) => void;
  orderedToolbarItems: { id: string; node: ReactNode }[];
  reorderToolbar: (
    sourceId: string,
    targetId: string,
    after: boolean,
  ) => void;
  message: string;
  notificationsEnabled: boolean;
  messageHoveredRef: RefObject<boolean>;
  setMessage: (update: string | ((current: string) => string)) => void;
  onUndoDeletion?: () => void | Promise<void>;
}) {
  return (
    <section className="editor-root">
      <div className="editor-content">{renderLayout(layout)}</div>
      {pluginStatusItems.length > 0 && (
        <div className="plugin-status-bar">
          {pluginStatusItems
            .filter((item) => item.position !== "right")
            .map((item) => (
              <button
                type="button"
                key={item.id}
                title={item.tooltip ?? item.pluginName}
                onClick={() => void runPluginStatusItem(item)}
              >
                {item.text}
              </button>
            ))}
          <span />
          {pluginStatusItems
            .filter((item) => item.position === "right")
            .map((item) => (
              <button
                type="button"
                key={item.id}
                title={item.tooltip ?? item.pluginName}
                onClick={() => void runPluginStatusItem(item)}
              >
                {item.text}
              </button>
            ))}
        </div>
      )}
      <div
        className="editor-footer"
        onDragOver={(event) => {
          if (!toolbarDrag) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = "move";
          const { targetId, after } = toolbarDropTarget(
            event.currentTarget,
            event.clientX,
          );
          setToolbarDrag((current) =>
            current && (current.targetId !== targetId || current.after !== after)
              ? { ...current, targetId, after }
              : current,
          );
        }}
        onDragLeave={(event) => {
          if (event.currentTarget.contains(event.relatedTarget as Node | null)) {
            return;
          }
          setToolbarDrag((current) =>
            current ? { ...current, targetId: "" } : current,
          );
        }}
        onDrop={(event) => {
          event.preventDefault();
          const sourceId =
            event.dataTransfer.getData("text/plain") || toolbarDrag?.sourceId;
          const { targetId, after } = toolbarDropTarget(
            event.currentTarget,
            event.clientX,
          );
          if (sourceId && targetId) {
            reorderToolbar(sourceId, targetId, after);
          }
          setToolbarDrag(null);
        }}
      >
        {orderedToolbarItems.map((item) => (
          <Fragment key={item.id}>{item.node}</Fragment>
        ))}
      </div>
      {message && notificationsEnabled && (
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
            <X size={13} />
          </IconButton>
        </div>
      )}
    </section>
  );
}
