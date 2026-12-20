import { describe, expect, it } from "vitest";
import {
  editorFlushDelay,
  parseHiddenToolbarActions,
  setHiddenToolbarAction,
  shouldActivatePaneOnHover,
} from "./helpers";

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

describe("hidden plugin toolbar actions", () => {
  it("reads valid IDs and ignores malformed stored data", () => {
    expect(parseHiddenToolbarActions(null)).toEqual([]);
    expect(parseHiddenToolbarActions("not json")).toEqual([]);
    expect(parseHiddenToolbarActions('{"id":"a"}')).toEqual([]);
    expect(
      parseHiddenToolbarActions('["plugin:build","",2,"plugin:build"]'),
    ).toEqual(["plugin:build"]);
  });

  it("hides and unhides an action id", () => {
    expect(setHiddenToolbarAction([], "plugin:build", true)).toEqual([
      "plugin:build",
    ]);
    expect(
      setHiddenToolbarAction(["plugin:build"], "plugin:build", true),
    ).toEqual(["plugin:build"]);
    expect(
      setHiddenToolbarAction(["plugin:build", "plugin:run"], "plugin:build", false),
    ).toEqual(["plugin:run"]);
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
