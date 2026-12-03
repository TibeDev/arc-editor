import { describe, expect, it } from "vitest";
import { normalizePathForCompare, pathsFromUriList, samePath } from "./paths";

describe("agent path helpers", () => {
  it("compares Windows paths without case or separator differences", () => {
    expect(samePath("C:\\Users\\Me\\Project", "c:/users/me/project/")).toBe(true);
    expect(samePath("\\\\server\\share\\repo", "\\\\SERVER\\share\\repo\\")).toBe(true);
    expect(normalizePathForCompare("C:\\")).toBe("c:/");
  });

  it("keeps POSIX paths case-sensitive", () => {
    expect(samePath("/home/me/Project", "/home/me/Project/")).toBe(true);
    expect(samePath("/home/me/Project", "/home/me/project")).toBe(false);
    expect(normalizePathForCompare("/")).toBe("/");
    expect(samePath("", "/home/me")).toBe(false);
  });

  it("parses POSIX, Windows, and UNC entries from a URI list", () => {
    const list = [
      "# comment",
      "file:///home/me/notes%20one.md",
      "file:///C:/Users/Me/report.txt",
      "file://server/share/docs/plan.md",
      "C:\\Users\\Me\\image.png",
      "\\\\nas\\media\\clip.mp4",
      "/tmp/plain.txt",
      "https://example.com/not-a-file",
      "",
    ].join("\r\n");
    expect(pathsFromUriList(list)).toEqual([
      "/home/me/notes one.md",
      "C:\\Users\\Me\\report.txt",
      "\\\\server\\share\\docs\\plan.md",
      "C:\\Users\\Me\\image.png",
      "\\\\nas\\media\\clip.mp4",
      "/tmp/plain.txt",
    ]);
  });
});
