import type { DragEvent as ReactDragEvent, KeyboardEvent as ReactKeyboardEvent, ReactNode } from "react";
import { X } from "lucide-react";
import { rovingIndex } from "../../../lib/a11y";
import { IconButton } from "../../../ui";
import { TabIcon } from "./TabIcon";

export type EditorTabItem = {
  key: string;
  label: string;
  fileName?: string;
  dirty?: boolean;
  active: boolean;
};

export function EditorTabStrip({
  ariaLabel,
  idPrefix,
  items,
  onSelect,
  onClose,
  onDragStart,
  onDrop,
  trailing,
  end,
}: {
  ariaLabel: string;
  idPrefix: string;
  items: EditorTabItem[];
  onSelect: (key: string) => void;
  onClose: (key: string) => void;
  onDragStart?: (key: string, event: ReactDragEvent<HTMLDivElement>) => void;
  onDrop?: (event: ReactDragEvent<HTMLDivElement>) => void;
  trailing?: ReactNode;
  end?: ReactNode;
}) {
  return (
    <div
      className="tab-strip h-tab flex-[0_0_var(--tab-strip-height)] flex items-stretch overflow-hidden border-b border-app-border bg-app-raised"
      role="tablist"
      aria-label={ariaLabel}
      tabIndex={-1}
      onDrop={onDrop}
    >
      {items.map(({ key, label, fileName, dirty, active }, tabIndex) => {
        const tabId = `${idPrefix}-${tabIndex}`;
        const draggable = Boolean(onDragStart);
        return (
          <div
            key={key}
            className={`editor-tab group min-w-[110px] max-w-[190px] h-[36px] flex items-center border-r border-app-border text-left text-sm ${draggable ? "cursor-grab active:cursor-grabbing" : ""} ${active ? "active bg-app-canvas text-app-text" : "bg-transparent text-app-secondary"}`}
            draggable={draggable}
            onDragStart={
              onDragStart
                ? (event) => {
                    onDragStart(key, event);
                  }
                : undefined
            }
          >
            <button
              type="button"
              id={tabId}
              role="tab"
              aria-selected={active}
              tabIndex={active ? 0 : -1}
              className={`editor-tab-main min-w-0 flex-1 h-full flex items-center gap-sm pl-lg pr-xs border-0 bg-transparent text-inherit text-left focus-visible:outline-1 focus-visible:outline-app-focus-ring focus-visible:-outline-offset-1 ${draggable ? "cursor-grab active:cursor-grabbing" : "cursor-pointer"}`}
              onClick={() => onSelect(key)}
              onKeyDown={(event: ReactKeyboardEvent<HTMLButtonElement>) => {
                const next = rovingIndex(tabIndex, items.length, event.key, "horizontal");
                if (next === null) return;
                event.preventDefault();
                const nextItem = items[next];
                if (!nextItem) return;
                onSelect(nextItem.key);
                window.requestAnimationFrame(() => {
                  document.getElementById(`${idPrefix}-${next}`)?.focus();
                });
              }}
            >
              <TabIcon tabKey={key} fileName={fileName} />
              <span className="tab-name overflow-hidden text-ellipsis whitespace-nowrap">{label}</span>
              {dirty ? (
                <span className="dirty-dot flex-none w-sm h-sm rounded-circle bg-app-secondary m-auto" aria-hidden="true" />
              ) : null}
            </button>
            <IconButton
              label={`Close ${label}`}
              className={`tab-close w-xl h-xl flex-none mx-xs p-0 border-0 rounded-xs bg-transparent text-app-muted cursor-pointer focus-visible:outline-1 focus-visible:outline-app-focus-ring focus-visible:-outline-offset-1 ${active ? "opacity-100" : "opacity-0 group-hover:opacity-100 group-focus-within:opacity-100"} hover:bg-transparent hover:text-app-text active:bg-transparent active:text-app-text disabled:opacity-40 disabled:cursor-default`}
              onClick={(event) => {
                event.stopPropagation();
                onClose(key);
              }}
            >
              <X size={15} />
            </IconButton>
          </div>
        );
      })}
      {trailing}
      <div className="tab-spacer flex-1" />
      {end}
    </div>
  );
}
