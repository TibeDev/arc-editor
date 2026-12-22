export type RovingOrientation = "horizontal" | "vertical" | "both";

export function rovingIndex(
  current: number,
  count: number,
  key: string,
  orientation: RovingOrientation = "both",
): number | null {
  if (count <= 0) return null;
  const horizontal = orientation !== "vertical";
  const vertical = orientation !== "horizontal";
  if (key === "Home") return 0;
  if (key === "End") return count - 1;
  if ((horizontal && key === "ArrowRight") || (vertical && key === "ArrowDown")) {
    return current < 0 ? 0 : (current + 1) % count;
  }
  if ((horizontal && key === "ArrowLeft") || (vertical && key === "ArrowUp")) {
    return current < 0 ? count - 1 : (current - 1 + count) % count;
  }
  return null;
}

export function menuIndex(
  current: number,
  count: number,
  key: string,
  disabled: (index: number) => boolean = () => false,
): number | null {
  if (count <= 0) return null;
  if (key === "Home" || key === "End") {
    const start = key === "Home" ? 0 : count - 1;
    const step = key === "Home" ? 1 : -1;
    for (let offset = 0; offset < count; offset += 1) {
      const index = (start + step * offset + count) % count;
      if (!disabled(index)) return index;
    }
    return null;
  }
  const direction =
    key === "ArrowDown" ? 1
      : key === "ArrowUp" ? -1
        : 0;
  if (!direction) return null;
  for (let offset = 1; offset <= count; offset += 1) {
    const index = (current + direction * offset + count * count) % count;
    if (!disabled(index)) return index;
  }
  return null;
}

export function typeaheadIndex(
  labels: string[],
  current: number,
  key: string,
): number | null {
  if (key.length !== 1 || !labels.length) return null;
  const query = key.toLowerCase();
  for (let offset = 1; offset <= labels.length; offset += 1) {
    const index = (current + offset) % labels.length;
    if ((labels[index] ?? "").toLowerCase().startsWith(query)) return index;
  }
  return null;
}

export const FOCUSABLE_SELECTOR = [
  "a[href]",
  "button:not(:disabled)",
  "input:not(:disabled)",
  "select:not(:disabled)",
  "textarea:not(:disabled)",
  "[tabindex]:not([tabindex='-1'])",
].join(",");

export function focusableElements(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR))
    .filter((element) => !element.hasAttribute("hidden") && element.getAttribute("aria-hidden") !== "true");
}

export function trapTabKey(event: KeyboardEvent, root: HTMLElement): boolean {
  if (event.key !== "Tab") return false;
  const elements = focusableElements(root);
  if (!elements.length) {
    event.preventDefault();
    root.focus();
    return true;
  }
  const first = elements.at(0);
  const last = elements.at(-1);
  const active = document.activeElement as HTMLElement | null;
  if (!first || !last) return false;
  if (event.shiftKey && (active === first || !root.contains(active))) {
    event.preventDefault();
    last.focus();
    return true;
  }
  if (!event.shiftKey && (active === last || !root.contains(active))) {
    event.preventDefault();
    first.focus();
    return true;
  }
  return false;
}

export function restoreFocus(target: HTMLElement | null | undefined): void {
  if (target && target.isConnected) target.focus();
}
