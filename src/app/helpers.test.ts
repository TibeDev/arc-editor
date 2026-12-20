import { describe, expect, it } from "vitest";
import { editorFlushDelay, shouldActivatePaneOnHover } from "./helpers";

describe("shouldActivatePaneOnHover", () => {
  it("activates on mouse hover only when enabled and not resizing", () => {
    expect(
      shouldActivatePaneOnHover({
        enabled: true,
        pointerType: "mouse",
        buttons: 0,
        resizing: false,
      }),
    ).toBe(true);
    expect(
      shouldActivatePaneOnHover({
        enabled: false,
        pointerType: "mouse",
        buttons: 0,
        resizing: false,
      }),
    ).toBe(false);
    expect(
      shouldActivatePaneOnHover({
        enabled: true,
        pointerType: "mouse",
        buttons: 1,
        resizing: false,
      }),
    ).toBe(false);
    expect(
      shouldActivatePaneOnHover({
        enabled: true,
        pointerType: "mouse",
        buttons: 0,
        resizing: true,
      }),
    ).toBe(false);
    expect(
      shouldActivatePaneOnHover({
        enabled: true,
        pointerType: "touch",
        buttons: 0,
        resizing: false,
      }),
    ).toBe(false);
  });
});

describe("editorFlushDelay", () => {
  it("flushes small documents sooner than large ones", () => {
    expect(editorFlushDelay(0)).toBe(120);
    expect(editorFlushDelay(256 * 1024 - 1)).toBe(120);
    expect(editorFlushDelay(256 * 1024)).toBe(250);
    expect(editorFlushDelay(1024 * 1024)).toBe(500);
  });
});
