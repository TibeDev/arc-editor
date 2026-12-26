import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties, KeyboardEvent } from 'react';
import { createPortal } from "react-dom";
import { Check, ChevronDown } from "lucide-react";
import { useFieldControl } from "../Field/Field";
import { usePopoverLayer } from "../usePopoverLayer";
import { usePresence } from "../usePresence";

export type SelectOption = {
  value: string;
  label: string;
  disabled?: boolean;
};

export type SelectProps = {
  value: string;
  options: SelectOption[];
  onChange: (value: string) => void;
  disabled?: boolean;
  ariaLabel?: string;
  placeholder?: string;
  size?: "sm" | "md";
  invalid?: boolean;
  menuMaxHeight?: number;
  id?: string;
  "aria-describedby"?: string;
};

const readApp = (style: CSSStyleDeclaration, name: string, fallback: string) =>
  style.getPropertyValue(name).trim() || fallback;

export default function Select({
  value,
  options,
  onChange,
  disabled = false,
  ariaLabel,
  placeholder = "",
  size = "md",
  invalid = false,
  menuMaxHeight = 288,
  id,
  "aria-describedby": ariaDescribedBy,
}: SelectProps) {
  const field = useFieldControl();
  const [open, setOpen] = useState(false);
  const { mounted, closing } = usePresence(open, 80);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [menuStyle, setMenuStyle] = useState<CSSProperties>({});
  const [menuHost, setMenuHost] = useState<HTMLElement | null>(null);
  const rootRef = useRef<HTMLSpanElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const listId = useId();

  usePopoverLayer(menuRef, mounted);

  const selectedIndex = options.findIndex((option) => option.value === value);
  const selected = selectedIndex >= 0 ? options[selectedIndex] : undefined;

  const showMenu = useCallback(() => {
    setMenuHost(rootRef.current?.closest<HTMLElement>("dialog[open]") ?? document.body);
    setOpen(true);
  }, []);

  const openMenu = useCallback(() => {
    if (disabled) return;
    const next = selectedIndex >= 0 && !options[selectedIndex]?.disabled
      ? selectedIndex
      : options.findIndex((option) => !option.disabled);
    setActiveIndex(next);
    showMenu();
  }, [disabled, options, selectedIndex, showMenu]);

  const closeMenu = useCallback(() => setOpen(false), []);

  const positionMenu = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const style = getComputedStyle(trigger);
    const text = readApp(style, "--app-text", style.color);
    const background = readApp(style, "--app-raised", style.backgroundColor);
    const border = readApp(style, "--app-border", style.borderColor);
    const muted = readApp(style, "--app-muted", text);
    const hover = readApp(style, "--app-hover", `color-mix(in srgb, ${text} 9%, ${background})`);
    const selectedFill = readApp(
      style,
      "--app-selected",
      `color-mix(in srgb, ${text} 17%, ${background})`,
    );
    const itemHeight = 27;
    const menuHeight = Math.min(options.length * itemHeight + 8, menuMaxHeight);
    const spaceBelow = window.innerHeight - rect.bottom - 8;
    const spaceAbove = rect.top - 8;
    const openUp = spaceBelow < menuHeight && spaceAbove > spaceBelow;
    const top = openUp ? Math.max(8, rect.top - menuHeight - 4) : rect.bottom + 4;
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - rect.width - 8));

    setMenuStyle({
      top,
      left,
      width: Math.max(rect.width, 140),
      maxHeight: menuHeight,
      background,
      color: text,
      borderColor: border,
      fontFamily: style.fontFamily,
      fontSize: style.fontSize,
      "--arc-select-hover": hover,
      "--arc-select-selected": selectedFill,
      "--arc-select-muted": muted,
    } as CSSProperties);
  }, [menuMaxHeight, options.length]);

  useLayoutEffect(() => {
    if (open) positionMenu();
  }, [open, positionMenu]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (rootRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onScroll = (event: Event) => {
      if (menuRef.current?.contains(event.target as Node)) return;
      setOpen(false);
    };
    const onResize = () => setOpen(false);
    window.addEventListener("mousedown", onPointerDown, true);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("mousedown", onPointerDown, true);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onResize);
    };
  }, [open]);

  const moveActive = (direction: 1 | -1) => {
    if (!options.length) return;
    let next = activeIndex;
    for (let step = 0; step < options.length; step += 1) {
      next = (next + direction + options.length) % options.length;
      if (!options[next].disabled) {
        setActiveIndex(next);
        return;
      }
    }
  };

  const choose = (index: number) => {
    const option = options[index];
    if (!option || option.disabled) return;
    onChange(option.value);
    setOpen(false);
    triggerRef.current?.focus();
  };

  const typeahead = (key: string) => {
    const start = activeIndex >= 0 ? activeIndex : -1;
    for (let step = 1; step <= options.length; step += 1) {
      const index = (start + step) % options.length;
      const option = options[index];
      if (!option.disabled && option.label.toLowerCase().startsWith(key)) {
        setActiveIndex(index);
        showMenu();
        return;
      }
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    const { key } = event;
    if (!open) {
      if (key === "ArrowDown" || key === "ArrowUp" || key === "Enter" || key === " ") {
        event.preventDefault();
        openMenu();
        return;
      }
      if (key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) typeahead(key.toLowerCase());
      return;
    }
    if (key === "Escape") {
      event.preventDefault();
      setOpen(false);
      return;
    }
    if (key === "Tab") {
      setOpen(false);
      return;
    }
    if (key === "ArrowDown") {
      event.preventDefault();
      moveActive(1);
      return;
    }
    if (key === "ArrowUp") {
      event.preventDefault();
      moveActive(-1);
      return;
    }
    if (key === "Home" || key === "End") {
      event.preventDefault();
      const start = key === "Home" ? 0 : options.length - 1;
      const direction = key === "Home" ? 1 : -1;
      let index = start;
      for (let step = 0; step < options.length; step += 1) {
        if (!options[index]?.disabled) {
          setActiveIndex(index);
          return;
        }
        index += direction;
      }
      return;
    }
    if (key === "Enter" || key === " ") {
      event.preventDefault();
      choose(activeIndex);
      return;
    }
    if (key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault();
      typeahead(key.toLowerCase());
    }
  };

  const isInvalid = invalid || Boolean(field?.invalid);
  const describedBy = [ariaDescribedBy, field?.describedBy].filter(Boolean).join(" ") || undefined;
  const triggerSize = size === "sm" ? "arc-select-trigger h-control-sm" : "arc-select-trigger h-control-md";
  return (
    <span className="arc-select relative block min-w-0 text-inherit font-ui" ref={rootRef} data-size={size} data-invalid={isInvalid || undefined}>
      <button
        ref={triggerRef}
        id={id ?? field?.id}
        type="button"
        className={`${triggerSize} w-full min-w-0 flex items-center justify-between gap-sm px-sm border border-app-border rounded-sm bg-app-input text-app-text font-ui text-md text-left cursor-pointer enabled:hover:border-app-focus-ring enabled:active:bg-app-selected focus-visible:border-app-focus-ring focus-visible:outline-1 focus-visible:outline-[color-mix(in_srgb,var(--app-focus-ring)_40%,transparent)] focus-visible:outline-offset-0 aria-invalid:border-app-error disabled:opacity-55 disabled:cursor-not-allowed`}
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={open && activeIndex >= 0 ? `${listId}-option-${activeIndex}` : undefined}
        aria-label={ariaLabel}
        aria-describedby={describedBy}
        aria-invalid={isInvalid || undefined}
        onClick={() => (open ? closeMenu() : openMenu())}
        onKeyDown={onKeyDown}
      >
        <span className="arc-select-value min-w-0 overflow-hidden text-ellipsis whitespace-nowrap">{selected?.label ?? placeholder}</span>
        <ChevronDown size={12} className={`arc-select-caret flex-none opacity-70 ${open ? "rotate-180" : ""}`} aria-hidden="true" />
      </button>
      {mounted && createPortal(
        <div tabIndex={0}
          ref={menuRef}
          popover="manual"
          className="arc-select-menu ui-motion-menu fixed z-select p-xs border rounded-lg shadow-[var(--app-shadow-md),var(--app-shadow-sm)] overflow-auto overscroll-contain font-ui max-sm:max-w-[calc(100vw-var(--space-xl))]"
          data-motion-state={closing ? "closing" : undefined}
          id={listId}
          role="listbox"
          aria-label={ariaLabel}
          style={menuStyle}
          onMouseDown={(event) => event.preventDefault()}
        >
          {options.map((option, index) => (
            <button
              key={option.value}
              type="button"
              role="option"
              id={`${listId}-option-${index}`}
              className="arc-select-option w-full min-h-[26px] flex items-center gap-sm px-sm py-xs border-0 rounded-sm bg-transparent text-inherit font-ui text-md text-left cursor-pointer enabled:active:bg-app-selected data-[active]:bg-(--arc-select-hover) aria-selected:bg-(--arc-select-selected) disabled:opacity-55 disabled:cursor-not-allowed"
              aria-selected={option.value === value}
              aria-disabled={option.disabled || undefined}
              data-active={index === activeIndex || undefined}
              disabled={option.disabled}
              onClick={() => choose(index)}
              onMouseEnter={() => {
                if (!option.disabled) setActiveIndex(index);
              }}
            >
              <span className="arc-select-option-label min-w-0 overflow-hidden text-ellipsis whitespace-nowrap">{option.label}</span>
              {option.value === value && <Check size={12} className="arc-select-check flex-none ml-auto text-(--arc-select-muted)" aria-hidden="true" />}
            </button>
          ))}
        </div>,
        menuHost ?? document.body,
      )}
    </span>
  );
}
