import { describe, expect, it, vi } from "vitest";
import {
  basename,
  extensionOf,
  matchGlob,
  parentPath,
  pathToUri,
  uriToPath,
} from "./paths";

describe("path helpers", () => {
  it("reads extensions and treats extensionless names as none", () => {
    expect(extensionOf("src/App.TSX")).toBe("tsx");
    expect(extensionOf("archive.tar.gz")).toBe("gz");
    expect(extensionOf(".gitignore")).toBe("gitignore");
    expect(extensionOf("Makefile")).toBe("");
    expect(extensionOf("folder.name/file")).toBe("");
  });

  it("finds the last path segment for either separator", () => {
    expect(basename("/home/arc/main.ts")).toBe("main.ts");
    expect(basename("C:\\work\\arc\\main.ts")).toBe("main.ts");
    expect(basename("folder/")).toBe("folder");
    expect(basename("name")).toBe("name");
  });

  it("finds the parent folder without inventing a root", () => {
    expect(parentPath("src/lib/paths.ts")).toBe("src/lib");
    expect(parentPath("src")).toBe("");
    expect(parentPath("/src")).toBe("");
    expect(parentPath("C:\\work\\arc")).toBe("C:\\work");
    expect(parentPath("folder/")).toBe("folder");
  });

  it("matches glob patterns against forward slashes", () => {
    expect(matchGlob("src/lib/paths.ts", "src/**/*.ts")).toBe(true);
    expect(matchGlob("src\\lib\\paths.ts", "src/**/*.ts")).toBe(true);
    expect(matchGlob("src/lib/paths.css", "src/**/*.ts")).toBe(false);
    expect(matchGlob("README.md", "*.md")).toBe(true);
    expect(matchGlob("docs/README.md", "*.md")).toBe(false);
  });

  it("round-trips file uris", () => {
    expect(pathToUri("/home/arc/my file.ts")).toBe(
      "file:///home/arc/my%20file.ts",
    );
    expect(uriToPath("file:///home/arc/my%20file.ts")).toBe(
      "/home/arc/my file.ts",
    );
    expect(uriToPath("untitled:Untitled-1")).toBe("untitled:Untitled-1");
  });

  it("decodes windows file uris on a windows host", async () => {
    vi.resetModules();
    vi.stubGlobal("navigator", { platform: "Win32" });
    const windows = await import("./paths");
    expect(windows.isWindowsHost).toBe(true);
    expect(windows.uriToPath("file:///C:/work/arc/main.ts")).toBe(
      "C:\\work\\arc\\main.ts",
    );
    expect(windows.uriToPath("file://server/share/file.ts")).toBe(
      "\\\\server\\share\\file.ts",
    );
    vi.unstubAllGlobals();
  });
});
