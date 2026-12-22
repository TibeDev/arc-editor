import { describe, expect, it } from "vitest";
import { activeFileRunCommand, isRunnableFile } from "./run";

describe("debug run helpers", () => {
  it("builds active-file run commands", () => {
    expect(isRunnableFile("src/app.ts")).toBe(true);
    expect(isRunnableFile("src/app.tsx")).toBe(false);
    expect(activeFileRunCommand("src/app.js")).toBe("node src/app.js");
    expect(activeFileRunCommand("src/my app.js")).toBe("node 'src/my app.js'");
    expect(activeFileRunCommand("README.md")).toBeNull();
  });
});
