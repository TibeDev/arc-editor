import { useEffect, useId, useRef, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent } from "react";
import { restoreFocus, trapTabKey } from "../../lib/a11y";
import type { PluginCommandDefinition } from "../../lib/pluginRuntime";

export function CommandPalette({
  open,
  query,
  commandItems,
  onQueryChange,
  onClose,
  onRun,
}: {
  open: boolean;
  query: string;
  commandItems: (PluginCommandDefinition & {
    pluginId: string;
    pluginName: string;
  })[];
  onQueryChange: (query: string) => void;
  onClose: () => void;
  onRun: (
    command: PluginCommandDefinition & { pluginId: string; pluginName: string },
  ) => void;
}) {
  const activeKey = `${open ? "open" : "closed"}|${query}|${commandItems.length}`;
  const [activeDraft, setActiveDraft] = useState({ key: activeKey, index: 0 });
  const activeIndex =
    activeDraft.key === activeKey ? activeDraft.index : 0;
  const setActiveIndex = (
    update: number | ((current: number) => number),
  ) => {
    setActiveDraft({
      key: activeKey,
      index: typeof update === "function" ? update(activeIndex) : update,
    });
  };
  const previousFocus = useRef<HTMLElement | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLElement>(null);
  const listId = useId();
  const active = commandItems.length ? Math.min(activeIndex, commandItems.length - 1) : 0;

  useEffect(() => {
    if (!open) return;
    previousFocus.current = document.activeElement as HTMLElement | null;
    inputRef.current?.focus();
    return () => {
      restoreFocus(previousFocus.current);
      previousFocus.current = null;
    };
  }, [open]);

  if (!open) return null;

  const runActive = () => {
    const command = commandItems[active];
    if (command) void onRun(command);
  };

  const onKeyDown = (event: ReactKeyboardEvent<HTMLElement>) => {
    if (event.key === "Tab" && dialogRef.current) {
      if (trapTabKey(event.nativeEvent, dialogRef.current)) event.preventDefault();
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onClose();
      return;
    }
    if (event.key === "ArrowDown" || event.key === "ArrowUp" || event.key === "Home" || event.key === "End") {
      if (!commandItems.length) return;
      event.preventDefault();
      if (event.key === "ArrowDown") setActiveIndex((active + 1) % commandItems.length);
      else if (event.key === "ArrowUp") setActiveIndex((active - 1 + commandItems.length) % commandItems.length);
      else if (event.key === "Home") setActiveIndex(0);
      else setActiveIndex(commandItems.length - 1);
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      runActive();
    }
  };

  return (
    <div className="command-palette-backdrop fixed inset-x-0 bottom-0 top-titlebar z-overlay grid items-start justify-center pt-[12vh] px-2xl pb-2xl bg-app-overlay" onClick={onClose}>
      <section
        ref={dialogRef}
        className="command-palette-dialog w-[min(640px,94vw)] max-h-[70vh] overflow-hidden border border-app-border rounded-lg bg-app-surface shadow-md"
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
        onClick={(event) => event.stopPropagation()}
        onKeyDown={onKeyDown}
      >
        <input
          ref={inputRef}
          role="combobox"
          aria-label="Search commands"
          aria-expanded="true"
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={commandItems.length ? `${listId}-option-${active}` : undefined}
          value={query}
          className="w-full h-[48px] px-xl border-0 border-b border-app-border outline-0 bg-transparent text-app-text font-ui text-lg"
          placeholder="Search commands and plugin actions…"
          onChange={(event) => onQueryChange(event.target.value)}
        />
        <div id={listId} className="max-h-[calc(70vh-48px)] overflow-auto p-xs" role="listbox" aria-label="Commands">
          {commandItems.map((command, index) => (
            <button
              type="button"
              key={command.id}
              id={`${listId}-option-${index}`}
              role="option"
              aria-selected={index === active}
              className={`w-full min-h-[40px] flex items-center justify-between px-lg py-sm bg-transparent text-app-text text-left hover:bg-app-selected aria-selected:bg-app-selected ${index === active ? "is-active bg-app-selected" : ""}`}
              onMouseEnter={() => setActiveIndex(index)}
              onClick={() => void onRun(command)}
            >
              <span className="grid gap-xs">
                {command.title}
                <small className="text-app-muted text-xs">{command.description}</small>
              </span>
              <small className="text-app-muted text-xs">
                {command.shortcut ? (
                  <kbd>{command.shortcut}</kbd>
                ) : (
                  command.pluginName
                )}
              </small>
            </button>
          ))}
          {commandItems.length === 0 && <p className="p-sm text-app-muted text-xs">No matching commands.</p>}
        </div>
      </section>
    </div>
  );
}
