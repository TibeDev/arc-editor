import { describe, expect, it } from "vitest";
import {
  isSupportedImageMime,
  normalizeImageMime,
  pastedImageName,
  pathsFromTransfer,
} from "./agentComposerDom";

describe("agent composer DOM helpers", () => {
  it("parses arc paths and uri lists from a transfer", () => {
    const paths = pathsFromTransfer({
      getData: (type: string) => {
        if (type === "application/x-arc-file") return "/tmp/arc.txt";
        if (type === "text/uri-list") return "file:///tmp/a.txt\r\nfile:///tmp/b.txt";
        return "";
      },
      files: [],
    });
    expect(paths).toEqual(["/tmp/arc.txt", "/tmp/a.txt", "/tmp/b.txt"]);
  });

  it("normalizes and validates supported image mimes", () => {
    expect(normalizeImageMime(" Image/PNG; charset=binary ")).toBe("image/png");
    expect(isSupportedImageMime("image/png")).toBe(true);
    expect(isSupportedImageMime("image/svg+xml")).toBe(true);
    expect(isSupportedImageMime("image/tiff")).toBe(false);
    expect(isSupportedImageMime("text/plain")).toBe(false);
  });

  it("builds safe fallback names from image mimes", () => {
    expect(
      pastedImageName(new File([], "", { type: "image/svg+xml" }), "image/svg+xml"),
    ).toMatch(/^pasted-image-\d+\.svg$/);
    expect(
      pastedImageName(new File([], "  ", { type: "image/jpeg" }), "image/jpeg"),
    ).toMatch(/^pasted-image-\d+\.jpg$/);
    expect(
      pastedImageName(
        new File([], "/tmp/photo.png", { type: "image/png" }),
        "image/png",
      ),
    ).toBe("photo.png");
  });
});
