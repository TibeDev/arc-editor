let enabled: boolean | undefined;

function isEnabled(): boolean {
  if (enabled !== undefined) return enabled;
  if (typeof window === "undefined" || typeof performance === "undefined") {
    enabled = false;
    return enabled;
  }
  try {
    enabled =
      new URLSearchParams(window.location.search).has("perf") ||
      window.localStorage.getItem("arc.perf") === "1";
  } catch {
    enabled = false;
  }
  return enabled;
}

export function perfMark(name: string, detail?: Record<string, unknown>): void {
  if (!isEnabled()) return;
  try {
    performance.mark(`arc:${name}`, { detail });
  } catch {
    performance.mark(`arc:${name}`);
  }
}
