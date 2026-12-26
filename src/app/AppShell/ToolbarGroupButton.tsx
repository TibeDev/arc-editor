import type { MouseEvent, ReactNode } from "react";
import { createElement, useEffect, useLayoutEffect, useRef } from "react";
import { IconButton, usePopoverLayer } from "../../ui";
import { toolbarGroupIcon } from "./toolbarGroupIcons";

const OPEN_DELAY = 120;
const CLOSE_DELAY = 160;

export function ToolbarGroupButton({
  id,
  label,
  icon,
  count,
  items,
  open,
  buttonClass,
  onOpenChange,
  onContextMenu,
  dragProps,
}: {
  id: string;
  label: string;
  icon?: string;
  count: number;
  items: ReactNode;
  open: boolean;
  buttonClass: string;
  onOpenChange: (open: boolean) => void;
  onContextMenu: (event: MouseEvent<HTMLButtonElement>) => void;
  dragProps: Record<string, unknown>;
}) {
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const popupRef = useRef<HTMLDivElement | null>(null);
  const openTimer = useRef<number | null>(null);
  const closeTimer = useRef<number | null>(null);
  usePopoverLayer(popupRef, open);

  const clearTimers = () => {
    if (openTimer.current !== null) window.clearTimeout(openTimer.current);
    if (closeTimer.current !== null) window.clearTimeout(closeTimer.current);
    openTimer.current = null;
    closeTimer.current = null;
  };

  const scheduleOpen = () => {
    if (closeTimer.current !== null) window.clearTimeout(closeTimer.current);
    closeTimer.current = null;
    if (open || openTimer.current !== null) return;
    openTimer.current = window.setTimeout(() => {
      openTimer.current = null;
      onOpenChange(true);
    }, OPEN_DELAY);
  };

  const scheduleClose = () => {
    if (openTimer.current !== null) window.clearTimeout(openTimer.current);
    openTimer.current = null;
    if (closeTimer.current !== null) window.clearTimeout(closeTimer.current);
    closeTimer.current = window.setTimeout(() => {
      closeTimer.current = null;
      onOpenChange(false);
    }, CLOSE_DELAY);
  };

  useEffect(() => clearTimers, []);

  useEffect(() => {
    if (!open) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      onOpenChange(false);
      buttonRef.current?.focus();
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [open, onOpenChange]);

  useLayoutEffect(() => {
    if (!open) return;
    const popup = popupRef.current;
    const button = buttonRef.current;
    if (!popup || !button) return;
    const rect = button.getBoundingClientRect();
    const width = popup.offsetWidth;
    const height = popup.offsetHeight;
    const left = Math.max(
      8,
      Math.min(rect.left + rect.width / 2 - width / 2, window.innerWidth - width - 8),
    );
    const above = rect.top - height - 8;
    popup.style.left = `${left}px`;
    popup.style.top = `${above >= 8 ? above : rect.bottom + 8}px`;
    popup.style.visibility = "visible";
  }, [open]);

  return (
    <>
      <IconButton
        ref={buttonRef}
        label={label}
        className={buttonClass}
        data-toolbar-id={id}
        aria-haspopup="true"
        aria-expanded={open}
        onClick={(event) => {
          event.stopPropagation();
          clearTimers();
          onOpenChange(!open);
        }}
        onMouseEnter={scheduleOpen}
        onMouseLeave={scheduleClose}
        onContextMenu={onContextMenu}
        {...dragProps}
      >
        {createElement(toolbarGroupIcon(icon), { size: 15 })}
        <span className="toolbar-group-count absolute -right-[calc(var(--space-xs)-1px)] -bottom-0.5 min-w-[10px] h-[10px] px-0.5 rounded-pill bg-app-accent text-app-accent-text font-ui text-xs font-bold leading-none text-center pointer-events-none" aria-hidden="true">
          {count}
        </span>
      </IconButton>
      {open && (
        <div
          ref={popupRef}
          popover="manual"
          className="toolbar-group-popup fixed z-popover flex items-center gap-xs p-xs border border-app-border rounded-lg bg-app-raised shadow-md"
          role="toolbar"
          aria-label={label}
          tabIndex={-1}
          style={{ visibility: "hidden" }}
          onMouseEnter={() => {
            if (closeTimer.current !== null) {
              window.clearTimeout(closeTimer.current);
              closeTimer.current = null;
            }
          }}
          onMouseLeave={scheduleClose}
        >
          {items}
        </div>
      )}
    </>
  );
}
