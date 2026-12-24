import { afterEach, describe, expect, it, vi } from "vitest";
import { positionPopover } from "./usePopoverLayer";

const anchor = (left: number, top: number, width = 100, height = 20) => ({
  left,
  top,
  right: left + width,
  bottom: top + height,
  width,
  height,
});

const fakePopover = (width = 120, height = 80) => {
  const style = {
    position: "",
    right: "",
    bottom: "",
    transform: "",
    width: "",
    left: "",
    top: "",
  };
  return { style, offsetWidth: width, offsetHeight: height };
};

afterEach(() => vi.unstubAllGlobals());

describe("positionPopover", () => {
  it("places below the anchor and matches width", () => {
    vi.stubGlobal("window", { innerWidth: 600, innerHeight: 600 });
    const element = fakePopover();
    positionPopover(element, anchor(100, 100), "bottom-start", { matchWidth: true });
    expect(element.style.position).toBe("fixed");
    expect(element.style.left).toBe("100px");
    expect(element.style.top).toBe("124px");
    expect(element.style.width).toBe("100px");
  });

  it("flips above when there is no room below", () => {
    vi.stubGlobal("window", { innerWidth: 600, innerHeight: 600 });
    const element = fakePopover();
    positionPopover(element, anchor(100, 550), "bottom-start");
    expect(element.style.top).toBe("466px");
  });

  it("right aligns and clamps to the viewport", () => {
    vi.stubGlobal("window", { innerWidth: 400, innerHeight: 600 });
    const element = fakePopover();
    positionPopover(element, anchor(390, 100, 20), "bottom-end");
    expect(element.style.left).toBe("272px");
  });

  it("centers under the anchor and resets transform", () => {
    vi.stubGlobal("window", { innerWidth: 600, innerHeight: 600 });
    const element = fakePopover();
    positionPopover(element, anchor(250, 100), "bottom-center");
    expect(element.style.left).toBe("240px");
    expect(element.style.transform).toBe("none");
  });
});
