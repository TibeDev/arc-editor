import { describe, expect, it } from "vitest";
import { applyPendingBreakpointToggles } from "./useDebugController";

describe("pending breakpoint toggle replay", () => {
  it("replays ordered toggles onto loaded breakpoints", () => {
    expect(
      applyPendingBreakpointToggles({ "/tmp/a.js": [1, 5] }, [
        { source: "/tmp/a.js", line: 3 },
        { source: "/tmp/a.js", line: 5 },
        { source: "/tmp/b.js", line: 2 },
        { source: "/tmp/b.js", line: 2 },
      ]),
    ).toEqual({ "/tmp/a.js": [1, 3] });
  });

  it("returns the loaded map when there are no pending toggles", () => {
    const loaded = { "/tmp/a.js": [2] };
    expect(applyPendingBreakpointToggles(loaded, [])).toBe(loaded);
  });
});
