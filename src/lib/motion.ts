export const MOTION_HOLD_MS = 1400;

const EXIT_FALLBACK_MS = 140;

export function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function onReducedMotionChange(callback: (reduced: boolean) => void): () => void {
  if (typeof window === "undefined") return () => {};
  const query = window.matchMedia("(prefers-reduced-motion: reduce)");
  const handleChange = () => callback(query.matches);
  query.addEventListener("change", handleChange);
  return () => query.removeEventListener("change", handleChange);
}

export function scrollIntoViewWhenAllowed(
  element: Element | null,
  options: ScrollIntoViewOptions = { block: "nearest" },
): void {
  if (!element) return;
  element.scrollIntoView({
    ...options,
    behavior: prefersReducedMotion() ? "auto" : options.behavior ?? "smooth",
  });
}

const activeExits = new WeakMap<HTMLElement, () => void>();

export function runMotionExit(element: HTMLElement | null, timeoutMs = EXIT_FALLBACK_MS): Promise<void> {
  if (!element || prefersReducedMotion()) {
    return Promise.resolve();
  }
  const active = activeExits.get(element);
  if (active) active();
  return new Promise((resolve) => {
    let settled = false;
    let timer = 0;

    const finish = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      element.removeEventListener("transitionend", handleEnd);
      element.removeEventListener("animationend", handleEnd);
      activeExits.delete(element);
      element.removeAttribute("data-motion-state");
      resolve();
    };
    const handleEnd = (event: Event) => {
      if (event.target === element) finish();
    };

    activeExits.set(element, finish);
    element.setAttribute("data-motion-state", "closing");
    element.addEventListener("transitionend", handleEnd);
    element.addEventListener("animationend", handleEnd);
    timer = window.setTimeout(finish, timeoutMs);
  });
}

export function cancelMotionExit(element: HTMLElement | null): void {
  if (!element) return;
  const active = activeExits.get(element);
  if (active) active();
  element.removeAttribute("data-motion-state");
}
