import { useEffect, useRef } from "react";
import type { KeyboardEvent as ReactKeyboardEvent, RefObject } from "react";
import { menuIndex, typeaheadIndex } from "../../../lib/a11y";

const ITEM_SELECTOR = "[role='menuitem'], [role='menuitemradio'], [role='option']";

function enabledItems(menu: HTMLElement): HTMLElement[] {
  return Array.from(menu.querySelectorAll<HTMLElement>(ITEM_SELECTOR))
    .filter((element) => !(element as HTMLButtonElement).disabled && element.getAttribute("aria-disabled") !== "true");
}

export default function useMenuKeyboard({
  open,
  onClose,
  rootRef,
  triggerRef,
  selectedSelector = "[aria-checked='true'], .selected",
  itemsDependency,
}: {
  open: boolean;
  onClose: () => void;
  rootRef: RefObject<HTMLElement | null>;
  triggerRef: RefObject<HTMLElement | null>;
  selectedSelector?: string;
  itemsDependency?: unknown;
}) {
  const menuRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  const closeAndRestore = () => {
    onCloseRef.current();
    window.requestAnimationFrame(() => triggerRef.current?.focus());
  };

  useEffect(() => {
    if (!open) return;
    const menu = menuRef.current;
    if (!menu) return;
    const items = enabledItems(menu);
    const selected = menu.querySelector<HTMLElement>(selectedSelector) ?? items[0];
    selected?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      onCloseRef.current();
      window.requestAnimationFrame(() => triggerRef.current?.focus());
    };
    const onPointerDown = (event: MouseEvent) => {
      if (rootRef.current?.contains(event.target as Node)) return;
      onCloseRef.current();
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("mousedown", onPointerDown, true);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("mousedown", onPointerDown, true);
    };
  }, [open, selectedSelector, itemsDependency, rootRef, triggerRef]);

  const onMenuKeyDown = (event: ReactKeyboardEvent<HTMLElement>) => {
    const menu = menuRef.current;
    if (!menu) return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      closeAndRestore();
      return;
    }
    if (event.key === "Tab") {
      event.preventDefault();
      closeAndRestore();
      return;
    }
    const items = enabledItems(menu);
    const current = Math.max(0, items.indexOf(document.activeElement as HTMLElement));
    const next = menuIndex(current, items.length, event.key);
    if (next !== null) {
      event.preventDefault();
      items[next]?.focus();
      return;
    }
    if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      const match = typeaheadIndex(
        items.map((item) => item.textContent ?? ""),
        current,
        event.key,
      );
      if (match !== null) {
        event.preventDefault();
        items[match]?.focus();
      }
    }
  };

  return { menuRef, onMenuKeyDown, closeAndRestore };
}
