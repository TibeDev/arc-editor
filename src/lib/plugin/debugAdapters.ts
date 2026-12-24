import type {
  PluginDebugAdapterDescriptor,
  PluginDebugAdapterFactory,
} from "../pluginRuntime";

type DebugAdapterRegistryEntry = {
  id: string;
  type: string;
  descriptor?: PluginDebugAdapterDescriptor;
  pending?: Promise<PluginDebugAdapterDescriptor>;
};

const debugAdapterRegistry = new Map<string, DebugAdapterRegistryEntry>();

export type RegisteredDebugAdapter = {
  dispose: () => void;
  descriptor?: PluginDebugAdapterDescriptor;
  settled: Promise<PluginDebugAdapterDescriptor>;
};

export function registerDebugAdapter(
  pluginId: string,
  type: string,
  factory: PluginDebugAdapterFactory,
): RegisteredDebugAdapter {
  const id = `${pluginId}:${type}`;
  const entry: DebugAdapterRegistryEntry = { id, type };
  const dispose = () => {
    if (debugAdapterRegistry.get(id) === entry) debugAdapterRegistry.delete(id);
  };
  const result = factory();
  if (result && typeof (result as PromiseLike<unknown>).then === "function") {
    const pending = Promise.resolve(result).then((raw) => normalizeDebugAdapterDescriptor(type, raw));
    entry.pending = pending;
    debugAdapterRegistry.delete(id);
    debugAdapterRegistry.set(id, entry);
    const settled = pending.then(
      (descriptor) => {
        if (debugAdapterRegistry.get(id) !== entry) return descriptor;
        entry.descriptor = descriptor;
        entry.pending = undefined;
        return descriptor;
      },
      (error: unknown) => {
        if (debugAdapterRegistry.get(id) === entry) debugAdapterRegistry.delete(id);
        throw error;
      },
    );
    return { dispose, settled };
  }
  const descriptor = normalizeDebugAdapterDescriptor(type, result);
  entry.descriptor = descriptor;
  debugAdapterRegistry.delete(id);
  debugAdapterRegistry.set(id, entry);
  return { dispose, descriptor, settled: Promise.resolve(descriptor) };
}

export async function resolveDebugAdapter(
  type: string,
): Promise<PluginDebugAdapterDescriptor> {
  const entry = [...debugAdapterRegistry.values()].find(
    (candidate) => candidate.type === type,
  );
  if (!entry) throw new Error(`No debug adapter registered for type: ${type}`);
  const descriptor = entry.descriptor ?? (entry.pending ? await entry.pending : undefined);
  if (!descriptor || debugAdapterRegistry.get(entry.id) !== entry) {
    throw new Error(`No debug adapter registered for type: ${type}`);
  }
  return descriptor;
}

export function normalizeDebugAdapterDescriptor(type: string, value: unknown): PluginDebugAdapterDescriptor {
  const raw = value && typeof value === "object" ? value as Record<string, unknown> : {};
  const protocol = raw.protocol === undefined ? "dap" : raw.protocol;
  if (protocol !== "dap" && protocol !== "node-inspector") {
    throw new Error(`Debug adapter ${type} has an unsupported protocol.`);
  }
  const label = typeof raw.label === "string" && raw.label.trim() ? raw.label.trim() : undefined;
  const command = typeof raw.command === "string" && raw.command.trim() ? raw.command.trim() : undefined;
  if (protocol === "dap" && !command) throw new Error(`DAP debug adapter ${type} needs a command.`);
  const cwd = typeof raw.cwd === "string" && raw.cwd.trim() ? raw.cwd.trim() : undefined;
  const readStringList = (value: unknown, label: string): string[] => {
    if (!Array.isArray(value)) {
      throw new Error(`Debug adapter ${type} ${label} must be an array of strings.`);
    }
    const entries: string[] = [];
    for (const entry of value as unknown[]) {
      if (typeof entry !== "string") {
        throw new Error(`Debug adapter ${type} ${label} must be an array of strings.`);
      }
      entries.push(entry);
    }
    return entries;
  };
  const readEnv = (value: unknown): Record<string, string> => {
    if (!value || typeof value !== "object" || Array.isArray(value) || Object.values(value).some((entry) => typeof entry !== "string")) {
      throw new Error(`Debug adapter ${type} env must contain string values.`);
    }
    return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, String(entry)]));
  };
  let args: string[] | undefined;
  if (raw.args !== undefined) args = readStringList(raw.args, "args");
  let env: Record<string, string> | undefined;
  if (raw.env !== undefined) env = readEnv(raw.env);
  let extensions: string[] | undefined;
  if (raw.extensions !== undefined) extensions = readStringList(raw.extensions, "extensions");
  const descriptor: PluginDebugAdapterDescriptor = { protocol };
  if (label !== undefined) descriptor.label = label;
  if (command !== undefined) descriptor.command = command;
  if (args !== undefined) descriptor.args = args;
  if (cwd !== undefined) descriptor.cwd = cwd;
  if (env !== undefined) descriptor.env = env;
  if (extensions !== undefined) descriptor.extensions = extensions;
  return descriptor;
}
