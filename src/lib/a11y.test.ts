import { describe, expect, it } from "vitest";
import { menuIndex, rovingIndex, typeaheadIndex } from "./a11y";

describe("rovingIndex", () => {
  it("wraps arrow keys horizontally and vertically", () => {
    expect(rovingIndex(0, 3, "ArrowRight", "horizontal")).toBe(1);
    expect(rovingIndex(2, 3, "ArrowRight", "horizontal")).toBe(0);
    expect(rovingIndex(0, 3, "ArrowLeft", "horizontal")).toBe(2);
    expect(rovingIndex(1, 3, "ArrowDown", "vertical")).toBe(2);
    expect(rovingIndex(1, 3, "ArrowDown", "horizontal")).toBeNull();
  });

  it("handles Home and End", () => {
    expect(rovingIndex(2, 4, "Home")).toBe(0);
    expect(rovingIndex(1, 4, "End")).toBe(3);
  });
});

const disabledMenuItem = (index: number) => index === 1;

describe("menuIndex", () => {
  it("skips disabled items and wraps", () => {
    expect(menuIndex(0, 4, "ArrowDown", disabledMenuItem)).toBe(2);
    expect(menuIndex(0, 4, "ArrowUp", disabledMenuItem)).toBe(3);
    expect(menuIndex(2, 4, "Home", disabledMenuItem)).toBe(0);
    expect(menuIndex(2, 4, "End", disabledMenuItem)).toBe(3);
  });

  it("returns null for unrelated keys", () => {
    expect(menuIndex(0, 3, "Enter")).toBeNull();
    expect(menuIndex(0, 0, "ArrowDown")).toBeNull();
  });
});

describe("typeaheadIndex", () => {
  it("matches the next label prefix", () => {
    expect(typeaheadIndex(["Alpha", "Beta", "Gamma"], 0, "g")).toBe(2);
    expect(typeaheadIndex(["Alpha", "Beta", "Gamma"], 2, "a")).toBe(0);
    expect(typeaheadIndex(["Alpha"], 0, "z")).toBeNull();
  });
});
