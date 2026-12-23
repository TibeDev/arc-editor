import { describe, expect, it } from "vitest";
import {
  absoluteFilePath,
  parseLaunchJson,
  relativeFilePath,
  resolveLaunchConfiguration,
  runCommandForConfiguration,
  substituteLaunchVariables,
} from "./launchConfig";

const workspace = "/tmp/project";
const context = { workspaceFolder: workspace, activeFile: "/tmp/project/src/app.ts" };

describe("launch variable substitution", () => {
  it("substitutes workspace and active file variables", () => {
    expect(
      substituteLaunchVariables(
        "${workspaceFolder}/src/${fileBasename}|${fileBasenameNoExtension}|${fileDirname}|${relativeFile}|${file}",
        context,
      ),
    ).toBe(
      "/tmp/project/src/app.ts|app|/tmp/project/src|src/app.ts|/tmp/project/src/app.ts",
    );
    expect(substituteLaunchVariables("${fileBasename}", { workspaceFolder: workspace })).toBe(
      "${fileBasename}",
    );
    expect(absoluteFilePath("/tmp/project/", "src/app.js")).toBe("/tmp/project/src/app.js");
    expect(absoluteFilePath("C:\\project", "C:\\project\\src\\app.js")).toBe(
      "C:/project/src/app.js",
    );
    expect(absoluteFilePath("C:\\project", "src\\app.js")).toBe("C:/project/src/app.js");
    expect(relativeFilePath("/tmp/project", "/tmp/project/src/app.js")).toBe("src/app.js");
    expect(relativeFilePath("/tmp/project", "/other/app.js")).toBe("/other/app.js");
    expect(relativeFilePath("C:\\project", "C:\\project\\src\\app.js")).toBe("src/app.js");
    expect(relativeFilePath("C:\\project", "D:\\other\\app.js")).toBe("D:/other/app.js");
  });
});

describe("launch.json parsing", () => {
  it("parses valid program and script rows", () => {
    const parsed = parseLaunchJson(JSON.stringify({
      version: "0.1.0",
      configurations: [
        { name: "Run app", type: "node", request: "launch", program: "${workspaceFolder}/src/app.js", args: ["--x"], env: { A: "1" } },
        { name: "Run dev", type: "node", request: "launch", script: "dev", packageManager: "pnpm" },
      ],
    }));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.version).toBe("0.1.0");
    expect(parsed.configurations).toHaveLength(2);
    expect(parsed.configurations[0].error).toBeUndefined();
    expect(parsed.configurations[0].args).toEqual(["--x"]);
    expect(parsed.configurations[1].script).toBe("dev");
    const resolved = resolveLaunchConfiguration(parsed.configurations[0], context);
    expect(resolved.program).toBe("/tmp/project/src/app.js");
    expect(resolved.cwd).toBe("/tmp/project");
    expect(resolved.env).toEqual({ A: "1" });
  });

  it("marks invalid rows and malformed files", () => {
    const parsed = parseLaunchJson(JSON.stringify({
      version: "0.1.0",
      configurations: [
        { name: "Missing target", type: "node", request: "launch" },
        { name: "Both", type: "node", request: "launch", program: "a.js", script: "dev" },
        { name: "Bad args", type: "node", request: "launch", program: "a.js", args: "x" },
      ],
    }));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.configurations.map((row) => row.error)).toEqual([
      "Add a program or script.",
      "Use either program or script, not both.",
      "args must be an array of strings.",
    ]);
    const malformed = parseLaunchJson("{broken");
    expect(malformed.ok).toBe(false);
    if (malformed.ok) return;
    expect(malformed.error).toContain("Could not parse");
    const missing = parseLaunchJson('{"version":"0.1.0"}');
    expect(missing.ok).toBe(false);
  });
});

describe("run commands", () => {
  it("builds terminal commands for runnable launch configurations", () => {
    expect(runCommandForConfiguration({ type: "node", program: "/tmp/project/src/app.js" }, workspace)).toBe("node src/app.js");
    expect(runCommandForConfiguration({ type: "node", program: "/other/app.js" }, workspace)).toBe("node /other/app.js");
    expect(runCommandForConfiguration({ type: "node", program: "C:\\project\\app.js" }, "C:\\project")).toBe("node app.js");
    expect(runCommandForConfiguration({ type: "node", program: "D:\\other\\app.js" }, "C:\\project")).toBe("node D:/other/app.js");
    expect(runCommandForConfiguration({ type: "node", script: "dev", packageManager: "yarn" }, workspace)).toBe("yarn run dev");
    expect(runCommandForConfiguration({ type: "node", script: "dev", packageManager: "my pm; echo x" }, workspace)).toBe("'my pm; echo x' run dev");
    expect(runCommandForConfiguration({ type: "node", script: "dev" }, workspace)).toBe("npm run dev");
    expect(runCommandForConfiguration({ type: "python", program: "app.py" }, workspace)).toBeNull();
    expect(runCommandForConfiguration({ type: "node" }, workspace)).toBeNull();
  });
});
