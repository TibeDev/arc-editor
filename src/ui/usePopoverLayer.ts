import { useLayoutEffect, useRef } from "react";
import type { RefObject } from "react";

export type PopoverPlacement =
  | "bottom-start"
  | "bottom-center"
  | "bottom-end"
  | "top-start"
  | "top-center"
  | "top-end";

export type PopoverAnchorRect = {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
};

type PopoverStyle = Pick<
  CSSStyleDeclaration,
  "position" | "right" | "bottom" | "transform" | "width" | "left" | "top"
>;

type PopoverElement = {
  style: PopoverStyle;
  offsetWidth: number;
  offsetHeight: number;
};

type PositionOptions = {
  offset?: number;
  matchWidth?: boolean;
  margin?: number;
};

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(value, max));
}

export function positionPopover(
  element: PopoverElement,
  anchor: PopoverAnchorRect,
  placement: PopoverPlacement,
  { offset = 4, matchWidth = false, margin = 8 }: PositionOptions = {},
) {
  element.style.position = "fixed";
  element.style.right = "auto";
  element.style.bottom = "auto";
  element.style.transform = "none";
  if (matchWidth) element.style.width = `${anchor.width}px`;

  const width = element.offsetWidth;
  const height = element.offsetHeight;
  const side = placement.startsWith("top") ? "top" : "bottom";
  const topFor = (next: "top" | "bottom") =>
    next === "top"
      ? anchor.top - offset - height
      : anchor.bottom + offset;
  const spaceFor = (next: "top" | "bottom") =>
    next === "top" ? anchor.top - offset - margin : window.innerHeight - anchor.bottom - offset - margin;

  let top = topFor(side);
  if (spaceFor(side) < height) {
    const other = side === "top" ? "bottom" : "top";
    if (spaceFor(other) >= height || spaceFor(other) > spaceFor(side)) {
      top = topFor(other);
    }
  }
  top = Math.max(margin, Math.min(top, window.innerHeight - height - margin));

  let left =
    placement.endsWith("end")
      ? anchor.right - width
      : placement.endsWith("center")
        ? anchor.left + anchor.width / 2 - width / 2
        : anchor.left;
  left = clamp(left, margin, Math.max(margin, window.innerWidth - width - margin));

  element.style.left = `${left}px`;
  element.style.top = `${top}px`;
}

export function usePopoverLayer<T extends HTMLElement>(
  ref: RefObject<T | null>,
  active = true,
) {
  useLayoutEffect(() => {
    const element = ref.current;
    if (!active || !element || typeof element.showPopover !== "function") return;
    if (element.isConnected && !element.matches(":popover-open")) {
      element.showPopover();
    }
    return () => {
      if (element.isConnected && element.matches(":popover-open")) {
        element.hidePopover();
      }
    };
  }, [active, ref]);
}

export function useAnchoredPopover<T extends HTMLElement>({
  active = true,
  popoverRef,
  anchorRef,
  getAnchorRect,
  anchorKey,
  placement = "bottom-start",
  offset = 4,
  matchWidth = false,
}: {
  active?: boolean;
  popoverRef: RefObject<T | null>;
  anchorRef?: { readonly current: Element | null };
  getAnchorRect?: () => PopoverAnchorRect | null;
  anchorKey?: unknown;
  placement?: PopoverPlacement;
  offset?: number;
  matchWidth?: boolean;
}) {
  usePopoverLayer(popoverRef, active);
  const getAnchorRectRef = useRef(getAnchorRect);
  useLayoutEffect(() => {
    getAnchorRectRef.current = getAnchorRect;
  });

  useLayoutEffect(() => {
    if (!active) return;
    const update = () => {
      const popover = popoverRef.current;
      if (!popover) return;
      const anchor = getAnchorRectRef.current
        ? getAnchorRectRef.current()
        : anchorRef?.current?.getBoundingClientRect() ?? null;
      if (!anchor) return;
      positionPopover(popover, anchor, placement, { offset, matchWidth });
    };
    update();
    const popover = popoverRef.current;
    const anchor = anchorRef?.current;
    const observer =
      typeof ResizeObserver === "undefined" ? null : new ResizeObserver(update);
    if (popover) observer?.observe(popover);
    if (anchor) observer?.observe(anchor);
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", update, true);
    };
  }, [active, anchorKey, anchorRef, matchWidth, offset, placement, popoverRef]);
}
