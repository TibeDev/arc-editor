import { useLayoutEffect, useState } from "react";
import type { RefObject } from "react";

type PopoverLayout = {
  maxHeight?: number;
  maxWidth?: number;
};

export default function usePopoverLayout<T extends HTMLElement>(
  open: boolean,
  rootRef: RefObject<T | null>,
) {
  const [measured, setMeasured] = useState<{ open: boolean; layout: PopoverLayout }>({
    open: false,
    layout: {},
  });
  useLayoutEffect(() => {
    if (!open) return;
    const root = rootRef.current;
    const box = root?.closest<HTMLElement>(".agents-composer-box");
    const page = root?.closest<HTMLElement>(".agents-workspace-page");
    const container =
      root?.closest<HTMLElement>(".agents-composer-toolbar") ??
      root?.closest<HTMLElement>(".agents-pane") ??
      page;
    if (!root || !container) return;
    const update = () => {
      const rootRect = root.getBoundingClientRect();
      const containerRect = container.getBoundingClientRect();
      const next: PopoverLayout = {
        maxWidth: Math.max(
          160,
          Math.round(rootRect.right - containerRect.left - 8),
        ),
      };
      if (box && page) {
        next.maxHeight = Math.max(
          160,
          Math.round(
            box.getBoundingClientRect().top -
              page.getBoundingClientRect().top -
              16,
          ),
        );
      }
      setMeasured({ open: true, layout: next });
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(container);
    window.addEventListener("resize", update);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", update);
    };
  }, [open, rootRef]);
  return open && measured.open ? measured.layout : {};
}
