import { describe, expect, it } from "vitest";
import { editorFlushDelay } from "./helpers";

describe("editorFlushDelay", () => {
  it("flushes small documents sooner than large ones", () => {
    expect(editorFlushDelay(0)).toBe(120);
    expect(editorFlushDelay(256 * 1024 - 1)).toBe(120);
    expect(editorFlushDelay(256 * 1024)).toBe(250);
    expect(editorFlushDelay(1024 * 1024)).toBe(500);
  });
});
