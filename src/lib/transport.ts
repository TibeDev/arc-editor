export type Transport = {
  invoke<T>(command: string, args?: Record<string, unknown>): Promise<T>;
  listen<T>(event: string, handler: (payload: T) => void): Promise<() => void>;
};

let current: Transport | null = null;

function transport(): Transport {
  if (!current) throw new Error("Arc transport is not configured.");
  return current;
}

export function setTransport(next: Transport): void {
  current = next;
}

export function invoke<T>(
  command: string,
  args?: Record<string, unknown>,
): Promise<T> {
  return transport().invoke<T>(command, args);
}

export function listen<T>(
  event: string,
  handler: (payload: T) => void,
): Promise<() => void> {
  return transport().listen<T>(event, handler);
}
