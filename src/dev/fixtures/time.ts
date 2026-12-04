export const FIXTURE_MARKER = "arc-dev-fixture";
export const FIXED_NOW = "2026-11-30T10:00:00.000Z";

export function minutesAgo(minutes: number): string {
  return new Date(Date.parse(FIXED_NOW) - minutes * 60_000).toISOString();
}
