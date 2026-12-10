import { describe, expect, it } from "vitest";
import {
  forecastSummary,
  formatAveragePerDay,
  formatPercent,
  formatResetIn,
  formatUsageDate,
} from "./usage";
import type { ProviderUsage } from "./usage";

function usage(overrides: Partial<ProviderUsage> = {}): ProviderUsage {
  return {
    providerId: "opencode-default",
    driver: "opencode",
    label: "OpenCode",
    status: "ok",
    windows: [],
    history: [],
    stale: false,
    forecastInsufficient: false,
    ...overrides,
  };
}

describe("usage formatting", () => {
  it("formats percentages", () => {
    expect(formatPercent(42.4)).toBe("42%");
    expect(formatPercent(42.6)).toBe("43%");
    expect(formatAveragePerDay(1.25)).toBe("1.3%");
  });

  it("formats dates and missing values", () => {
    expect(formatUsageDate(undefined)).toBe("Unknown");
    expect(formatUsageDate("not a date")).toBe("Unknown");
    expect(formatUsageDate("2026-12-10T12:00:00Z")).not.toBe("Unknown");
  });

  it("formats the time left until a reset", () => {
    const now = Date.parse("2026-12-10T12:00:00Z");
    expect(formatResetIn("2026-12-10T12:00:00Z", now)).toBe("now");
    expect(formatResetIn("2026-12-10T12:20:30Z", now)).toBe("21m");
    expect(formatResetIn("2026-12-10T16:05:00Z", now)).toBe("4h 5m");
    expect(formatResetIn("2026-12-13T16:20:00Z", now)).toBe("3d 4h 20m");
    expect(formatResetIn(undefined, now)).toBe("Unknown");
  });

  it("describes insufficient and projected forecasts", () => {
    expect(forecastSummary(usage({ forecastInsufficient: true }))).toBe(
      "Not enough history yet.",
    );
    expect(
      forecastSummary(
        usage({
          averagePerDay: 2,
          projectedPercent: 60,
          forecastInsufficient: false,
        }),
      ),
    ).toContain("Averaging 2.0% a day.");
    expect(
      forecastSummary(
        usage({
          averagePerDay: 2,
          projectedExhaustionAt: "2026-12-20T00:00:00Z",
          forecastInsufficient: false,
        }),
      ),
    ).toContain("On pace to run out");
  });
});
