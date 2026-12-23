import type { ProviderUsage, UsageOverview } from "../../lib/usage";
import { agentProviders } from "./agents";

const now = new Date();
const daysAgo = (days: number) =>
  new Date(now.getTime() - days * 86_400_000).toISOString();

function provider(
  id: string,
  overrides: Partial<ProviderUsage> = {},
): ProviderUsage {
  const source = agentProviders.find((entry) => entry.id === id) ?? agentProviders[0];
  return {
    providerId: source.id,
    driver: source.driver,
    label: source.label,
    status: "not_reported",
    windows: [],
    history: [],
    stale: false,
    forecastInsufficient: false,
    message: "Usage not reported.",
    ...overrides,
  };
}

const liveHistory = [12, 23, 31, 44, 52, 61].map((percent, index) => ({
  at: daysAgo(20 - index * 3),
  percent,
  estimated: index < 2,
}));

export const usageOverview: UsageOverview = {
  updatedAt: now.toISOString(),
  providers: [
    provider("opencode-default", {
      status: "ok",
      message: undefined,
      updatedAt: now.toISOString(),
      windows: [
        {
          id: "monthly",
          label: "Monthly",
          usedPercent: 61,
          remainingPercent: 39,
          resetAt: daysAgo(-10),
          periodStart: daysAgo(20),
          periodEnd: daysAgo(-10),
        },
        {
          id: "weekly",
          label: "Weekly",
          usedPercent: 23,
          remainingPercent: 77,
          resetAt: daysAgo(-4),
          periodStart: daysAgo(-11),
          periodEnd: daysAgo(-4),
        },
      ],
      history: liveHistory,
      averagePerDay: 2.4,
      projectedPercent: 85,
      forecastInsufficient: false,
    }),
    provider("codex-default", {
      status: "ok",
      message: undefined,
      updatedAt: now.toISOString(),
      windows: [
        {
          id: "secondary",
          label: "Secondary",
          usedPercent: 43,
          remainingPercent: 57,
          resetAt: daysAgo(-5),
          periodStart: daysAgo(-2),
          periodEnd: daysAgo(-5),
        },
      ],
      history: liveHistory.slice(0, 3),
      averagePerDay: 1.2,
      projectedPercent: 51,
      forecastInsufficient: false,
    }),
    provider("claude-default", {
      status: "signed_out",
      message: "Sign in to Claude Code to see usage.",
    }),
    provider("grok-default", {
      status: "unavailable",
      message: "grok usage is unavailable.",
    }),
    ...agentProviders
      .filter((entry) => !["opencode-default", "codex-default", "claude-default", "grok-default"].includes(entry.id))
      .map((entry) => provider(entry.id)),
  ],
};
