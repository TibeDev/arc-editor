import type { AgentModelRef, AgentPermissionMode } from "./types";

const LAST_THREAD_KEY = "arc.agentLastThread";
const LAST_PERMISSION_MODE_KEY = "arc.agentLastPermissionMode";
const LAST_MODEL_KEY = "arc.agentLastModel";

export type AgentModelPreference = {
  providerInstanceId: string;
  model: AgentModelRef;
};

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string | null): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    return;
  }
}

function isPermissionMode(value: string | null): value is AgentPermissionMode {
  return value === "supervised" || value === "smart" || value === "yolo";
}

function isModelRef(value: unknown): value is AgentModelRef {
  if (!value || typeof value !== "object") return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record.providerID === "string" &&
    typeof record.modelID === "string" &&
    (record.variant === undefined || typeof record.variant === "string")
  );
}

export function lastActiveThreadId(): string | null {
  const value = read(LAST_THREAD_KEY);
  return value ? value : null;
}

export function rememberActiveThreadId(threadId: string | null): void {
  write(LAST_THREAD_KEY, threadId);
}

export function lastPermissionMode(): AgentPermissionMode | null {
  const value = read(LAST_PERMISSION_MODE_KEY);
  return isPermissionMode(value) ? value : null;
}

export function rememberPermissionMode(mode: AgentPermissionMode): void {
  write(LAST_PERMISSION_MODE_KEY, mode);
}

export function lastModelPreference(): AgentModelPreference | null {
  const raw = read(LAST_MODEL_KEY);
  if (!raw) return null;
  try {
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== "object") return null;
    const record = value as Record<string, unknown>;
    if (
      typeof record.providerInstanceId !== "string" ||
      !isModelRef(record.model)
    ) {
      return null;
    }
    return {
      providerInstanceId: record.providerInstanceId,
      model: record.model,
    };
  } catch {
    return null;
  }
}

export function rememberModelPreference(preference: AgentModelPreference): void {
  write(LAST_MODEL_KEY, JSON.stringify(preference));
}
