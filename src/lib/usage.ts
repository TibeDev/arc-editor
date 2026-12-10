import { invoke } from "./transport";

export type UsageStatus =
  | "ok"
  | "not_reported"
  | "signed_out"
  | "unavailable"
  | "error";

export type UsageWindow = {
  id: string;
  label: string;
  usedPercent: number;
  remainingPercent: number;
  resetAt?: string;
  periodStart?: string;
  periodEnd?: string;
};

export type UsageHistoryPoint = {
  at: string;
  percent?: number;
  estimated: boolean;
  tokens?: number;
  costUsd?: number;
};

export type ProviderUsage = {
  providerId: string;
  driver: string;
  label: string;
  status: UsageStatus;
  windows: UsageWindow[];
  history: UsageHistoryPoint[];
  updatedAt?: string;
  stale: boolean;
  message?: string;
  averagePerDay?: number;
  projectedPercent?: number;
  projectedExhaustionAt?: string;
  forecastInsufficient: boolean;
};

export type UsageOverview = {
  providers: ProviderUsage[];
  updatedAt: string;
};

export const usageApi = {
  overview: (refresh = false, providerIds: string[] = []) =>
    invoke<UsageOverview>("usage_overview", { refresh, providerIds }),
};

export function primaryWindow(usage: ProviderUsage): UsageWindow | undefined {
  return usage.windows[0];
}

export function formatPercent(value: number): string {
  return `${Math.round(value)}%`;
}

export function formatAveragePerDay(value: number): string {
  return `${value.toFixed(1)}%`;
}

export function formatUsageDate(value?: string): string {
  if (!value) return "Unknown";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Unknown";
  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
  }).format(date);
}

export function formatResetIn(value?: string, now = Date.now()): string {
  if (!value) return "Unknown";
  const time = new Date(value).getTime();
  if (Number.isNaN(time)) return "Unknown";
  const minutes = Math.max(0, Math.ceil((time - now) / 60_000));
  if (minutes === 0) return "now";
  const days = Math.floor(minutes / (24 * 60));
  const hours = Math.floor((minutes % (24 * 60)) / 60);
  const mins = minutes % 60;
  const parts: string[] = [];
  if (days > 0) parts.push(`${days}d`);
  if (hours > 0 || days > 0) parts.push(`${hours}h`);
  if (mins > 0 || parts.length === 0) parts.push(`${mins}m`);
  return parts.join(" ");
}

export function formatUsageDateTime(value?: string): string {
  if (!value) return "Not updated yet";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Not updated yet";
  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
}

export function forecastSummary(usage: ProviderUsage): string {
  if (usage.forecastInsufficient) return "Not enough history yet.";
  if (usage.averagePerDay === undefined) return "Not enough history yet.";
  const average = `Averaging ${formatAveragePerDay(usage.averagePerDay)} a day.`;
  if (usage.projectedExhaustionAt) {
    return `${average} On pace to run out ${formatUsageDate(usage.projectedExhaustionAt)}.`;
  }
  if (usage.projectedPercent !== undefined) {
    return `${average} Forecast ${formatPercent(usage.projectedPercent)}.`;
  }
  return average;
}
