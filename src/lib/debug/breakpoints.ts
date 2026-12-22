import type { SourceBreakpoints } from "./types";

export type BreakpointsMap = Record<string, number[]>;

export type VerifiedBreakpoints = Record<string, boolean>;

export function breakpointKey(source: string, line: number): string {
  return `${source}:${line}`;
}

function normalizeLines(lines: readonly number[]): number[] {
  return [...new Set(lines.filter((line) => Number.isInteger(line) && line > 0))].sort(
    (left, right) => left - right,
  );
}

export function toggleBreakpoint(
  breakpoints: BreakpointsMap,
  source: string,
  line: number,
) {
  if (!Number.isInteger(line) || line <= 0) return breakpoints;
  const current = breakpoints[source] ?? [];
  const next = current.includes(line)
    ? current.filter((entry) => entry !== line)
    : normalizeLines([...current, line]);
  if (next.length === 0) {
    const { [source]: _removed, ...rest } = breakpoints;
    return rest;
  }
  return { ...breakpoints, [source]: next };
}

export function setBreakpointLines(
  breakpoints: BreakpointsMap,
  source: string,
  lines: readonly number[],
) {
  const next = normalizeLines(lines);
  if (next.length === 0) {
    const { [source]: _removed, ...rest } = breakpoints;
    return rest;
  }
  return { ...breakpoints, [source]: next };
}

export function serializeBreakpoints(breakpoints: BreakpointsMap): SourceBreakpoints[] {
  return Object.entries(breakpoints)
    .map(([source, lines]) => ({ source, lines: normalizeLines(lines) }))
    .filter((entry) => entry.lines.length > 0)
    .sort((left, right) => left.source.localeCompare(right.source));
}

export function deserializeBreakpoints(entries: readonly SourceBreakpoints[]) {
  const result: BreakpointsMap = {};
  for (const entry of entries) {
    const lines = normalizeLines(entry.lines);
    if (lines.length > 0) result[entry.source] = lines;
  }
  return result;
}

export function mergeVerifiedBreakpoints(
  current: VerifiedBreakpoints,
  entries: readonly { source: string; line: number; verified: boolean }[],
) {
  const next = { ...current };
  for (const entry of entries) {
    next[breakpointKey(entry.source, entry.line)] = entry.verified;
  }
  return next;
}

export function breakpointLinesForFile(
  breakpoints: BreakpointsMap,
  source: string,
): number[] {
  return normalizeLines(breakpoints[source] ?? []);
}
