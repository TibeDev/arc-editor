import { describe, expect, it } from "vitest";
import {
  breakpointLinesForFile,
  deserializeBreakpoints,
  mergeVerifiedBreakpoints,
  serializeBreakpoints,
  setBreakpointLines,
  toggleBreakpoint,
} from "./breakpoints";

describe("debug breakpoint helpers", () => {
  it("toggles sorted unique lines and removes empty files", () => {
    let map = toggleBreakpoint({}, "/tmp/app.js", 10);
    map = toggleBreakpoint(map, "/tmp/app.js", 3);
    expect(map).toEqual({ "/tmp/app.js": [3, 10] });
    map = toggleBreakpoint(map, "/tmp/app.js", 3);
    map = toggleBreakpoint(map, "/tmp/app.js", 10);
    expect(map).toEqual({});
    expect(toggleBreakpoint(map, "/tmp/app.js", 0)).toBe(map);
  });

  it("serializes and deserializes grouped breakpoints", () => {
    const map = setBreakpointLines(
      { "/tmp/b.js": [5, 1, 5], "/tmp/a.js": [2] },
      "/tmp/c.js",
      [],
    );
    expect(serializeBreakpoints(map)).toEqual([
      { source: "/tmp/a.js", lines: [2] },
      { source: "/tmp/b.js", lines: [1, 5] },
    ]);
    expect(deserializeBreakpoints([
      { source: "/tmp/a.js", lines: [2, 0, 2] },
      { source: "/tmp/empty.js", lines: [] },
    ])).toEqual({ "/tmp/a.js": [2] });
    expect(breakpointLinesForFile(map, "/tmp/b.js")).toEqual([1, 5]);
  });

  it("merges verified state by source and line", () => {
    const merged = mergeVerifiedBreakpoints(
      { "/tmp/a.js:2": false },
      [
        { source: "/tmp/a.js", line: 2, verified: true },
        { source: "/tmp/b.js", line: 4, verified: false },
      ],
    );
    expect(merged).toEqual({
      "/tmp/a.js:2": true,
      "/tmp/b.js:4": false,
    });
  });
});
