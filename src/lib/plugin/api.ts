import type { ActivePlugin } from "../pluginRuntime";

/** Register cleanup for the current activation. Safe to call after teardown. */
export function track(active: ActivePlugin, dispose: () => void): () => void {
  active.disposables.push(dispose);
  return dispose;
}

/** True while this activation is current. Teardown flips the flag before replacement starts. */
export function isLive(active: ActivePlugin, current?: ActivePlugin): boolean {
  return active.active && (current === undefined || current === active);
}

export type PluginHostHandler = (request: unknown) => unknown;

/** Add a host handler that is removed with the plugin activation. */
export function subscribeHostHandler(
  handlers: Set<PluginHostHandler>,
  handler: PluginHostHandler,
  active: ActivePlugin,
): () => void {
  handlers.add(handler);
  return track(active, () => { handlers.delete(handler); });
}
