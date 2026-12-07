import { describe, expect, it } from "vitest";

type AssistantModule = {
  resolveWorkspacePath: (input: unknown) => string;
  toWorkspaceRelative: (path: string, workspace: string) => string | null;
  permissionDecision: (capability: string, config: Record<string, unknown>) => "allow" | "ask" | "deny";
  clampPosition: (position: { x: number; y: number }, viewport: { width: number; height: number }) => { x: number; y: number };
  lineRange: (text: string, startLine: number, endLine: number) => { from: number; to: number };
  buildContextBlock: (context: unknown) => string;
  parseMarkdownBlocks: (text: string) => { type: string; text: string; lang?: string }[];
  diffLines: (before: string, after: string) => { kind: string; text: string }[];
  safeSettingsPatch: (patch: unknown) => unknown;
  contextPlaceholder: (context: unknown) => string;
  chatRecap: (messages: { role: string; text: string }[], limit?: number) => string;
  chatTitle: (text: string) => string;
  placeBox: (point: { x: number; y: number }, size: { width: number; height: number }, viewport: { width: number; height: number }) => { x: number; y: number };
  placeBesideRobot: (robot: { x: number; y: number }, size: { width: number; height: number }, viewport: { width: number; height: number }) => { x: number; y: number };
  INSTRUCTIONS: string;
  panelRequest: (panel: string, action?: string) => { panel: string; action: string };
  visibleSettings: (descriptions: { id: string; label: string; section: string; description?: string }[], query?: string) => { id: string }[];
  robotPalette: (mode: string, color: string, theme?: Record<string, string>) => { body: string; eye: string };
  robotBoxSize: (scale: number) => { width: number; height: number };
  bubbleTailX: (robotCenter: number, bubbleWidth: number) => number;
  endsHeldShortcut: (event: { key: string; ctrlKey?: boolean; altKey?: boolean; shiftKey?: boolean; metaKey?: boolean }, shortcut: string) => boolean;
};

const modulePath = "../../../plugins/arc-assistant/main.js";
const assistant = (await import(/* @vite-ignore */ modulePath)) as AssistantModule;

describe("arc assistant path validation", () => {
  it("accepts workspace-relative paths", () => {
    expect(assistant.resolveWorkspacePath("src/./main.ts")).toBe("src/main.ts");
    expect(assistant.resolveWorkspacePath("src\\lib\\a.ts")).toBe("src/lib/a.ts");
    expect(assistant.resolveWorkspacePath("")).toBe("");
  });

  it("rejects absolute paths and traversal", () => {
    for (const path of ["/etc/passwd", "C:\\Windows", "~/.ssh", "../secret", "src/../../x", "file:///etc"]) {
      expect(() => assistant.resolveWorkspacePath(path)).toThrow();
    }
    expect(() => assistant.resolveWorkspacePath(42)).toThrow();
  });

  it("maps editor paths into the workspace", () => {
    expect(assistant.toWorkspaceRelative("/home/me/app/src/a.ts", "/home/me/app")).toBe("src/a.ts");
    expect(assistant.toWorkspaceRelative("/elsewhere/a.ts", "/home/me/app")).toBeNull();
    expect(assistant.toWorkspaceRelative("src/a.ts", "/home/me/app")).toBe("src/a.ts");
  });
});

describe("arc assistant permissions", () => {
  it("allows reads, asks by default, and honours always and speech", () => {
    expect(assistant.permissionDecision("read", {})).toBe("allow");
    expect(assistant.permissionDecision("edit", {})).toBe("ask");
    expect(assistant.permissionDecision("terminal", { "permission.terminal": "always" })).toBe("allow");
    expect(assistant.permissionDecision("speech", {})).toBe("deny");
    expect(assistant.permissionDecision("speech", { allowSpeech: true })).toBe("allow");
    expect(assistant.permissionDecision("edit", { autoMode: true })).toBe("allow");
    expect(assistant.permissionDecision("speech", { autoMode: true })).toBe("deny");
  });

  it("refuses sensitive settings", () => {
    expect(() => assistant.safeSettingsPatch({ remoteEnabled: true })).toThrow("cannot be changed");
    expect(() => assistant.safeSettingsPatch({ agentEnabledProviderIds: [] })).toThrow();
    expect(assistant.safeSettingsPatch({ fontSize: 14 })).toEqual({ fontSize: 14 });
    expect(() => assistant.safeSettingsPatch([])).toThrow();
  });
});

describe("arc assistant editor helpers", () => {
  it("clamps and snaps the robot to the window", () => {
    expect(assistant.clampPosition({ x: -40, y: 5000 }, { width: 800, height: 600 })).toEqual({ x: 0, y: 548 });
    expect(assistant.clampPosition({ x: 300, y: 10 }, { width: 800, height: 600 })).toEqual({ x: 300, y: 0 });
  });

  it("finds line ranges", () => {
    const text = "one\ntwo\nthree";
    expect(text.slice(...Object.values(assistant.lineRange(text, 2, 2)))).toBe("two");
    expect(text.slice(...Object.values(assistant.lineRange(text, 2, 3)))).toBe("two\nthree");
    expect(text.slice(...Object.values(assistant.lineRange(text, 1, 1)))).toBe("one");
  });

  it("attaches selection context", () => {
    const block = assistant.buildContextBlock({ path: "src/a.ts", language: "typescript", cursorLine: 3, selectionText: "let a = 1;", startLine: 3, endLine: 3 });
    expect(block).toContain("src/a.ts");
    expect(block).toContain("```typescript\nlet a = 1;\n```");
    expect(assistant.buildContextBlock(null)).toBe("");
  });

  it("splits markdown code blocks", () => {
    expect(assistant.parseMarkdownBlocks("Hi\n```js\nx()\n```\nBye")).toEqual([
      { type: "text", text: "Hi\n" },
      { type: "code", lang: "js", text: "x()" },
      { type: "text", text: "\nBye" },
    ]);
  });

  it("diffs lines", () => {
    expect(assistant.diffLines("a\nb\nc", "a\nB\nc")).toEqual([
      { kind: "same", text: "a" },
      { kind: "remove", text: "b" },
      { kind: "add", text: "B" },
      { kind: "same", text: "c" },
    ]);
  });

  it("describes the detected context in the placeholder", () => {
    expect(assistant.contextPlaceholder(null)).toBe("Ask Arc Assistant…");
    expect(assistant.contextPlaceholder({ path: "src/a.ts", selectionText: "" })).toBe("Ask about a.ts…");
    expect(assistant.contextPlaceholder({ path: "src/a.ts", selectionText: "x", startLine: 3, endLine: 9 })).toBe("Ask about lines 3–9 of a.ts…");
    expect(assistant.contextPlaceholder({ path: "a.ts", selectionText: "x", startLine: 4, endLine: 4 })).toBe("Ask about line 4 of a.ts…");
  });

  it("recaps the latest messages within the limit", () => {
    const recap = assistant.chatRecap([
      { role: "user", text: "old question" },
      { role: "info", text: "skip me" },
      { role: "assistant", text: "recent answer" },
    ], 40);
    expect(recap).toContain("Assistant: recent answer");
    expect(recap).not.toContain("old question");
    expect(recap).not.toContain("skip me");
    expect(assistant.chatRecap([])).toBe("");
    expect(assistant.chatTitle("  Fix the build\nplease")).toBe("Fix the build");
  });

  it("keeps the chat box inside the window", () => {
    const view = { width: 800, height: 600 };
    expect(assistant.placeBox({ x: 790, y: 590 }, { width: 360, height: 200 }, view)).toEqual({ x: 428, y: 388 });
    expect(assistant.placeBesideRobot({ x: 700, y: 500 }, { width: 360, height: 200 }, view)).toEqual({ x: 392, y: 290 });
    expect(assistant.placeBesideRobot({ x: 700, y: 20 }, { width: 360, height: 200 }, view)).toEqual({ x: 392, y: 82 });
  });

  it("colors the robot from the selected color theme or a custom color", () => {
    const theme = { text: "#e0e0e0", editor: "#1e1e1e", accent: "#ff8800", accentText: "#000000" };
    expect(assistant.robotPalette("theme", "#000000", theme)).toEqual({ body: "#e0e0e0", eye: "#1e1e1e" });
    expect(assistant.robotPalette("accent", "", theme)).toEqual({ body: "#ff8800", eye: "#000000" });
    expect(assistant.robotPalette("custom", "#ffee00", theme).eye).toBe("#101114");
    expect(assistant.robotPalette("custom", "#1a1a40", theme).eye).toBe("#f6f7f9");
    expect(assistant.robotPalette("custom", "nope", theme).body).toBe("#e0e0e0");
    expect(assistant.robotPalette("theme", "", {}).body).toBe("var(--app-text)");
  });

  it("ends hold-to-talk only when the shortcut is really let go", () => {
    expect(assistant.endsHeldShortcut({ key: "s", ctrlKey: true, altKey: true }, "ctrl+alt+s")).toBe(true);
    expect(assistant.endsHeldShortcut({ key: "Control", altKey: true }, "ctrl+alt+s")).toBe(false);
    expect(assistant.endsHeldShortcut({ key: "Alt", ctrlKey: true }, "ctrl+alt+s")).toBe(false);
    expect(assistant.endsHeldShortcut({ key: "Alt" }, "ctrl+alt+s")).toBe(true);
    expect(assistant.endsHeldShortcut({ key: "x", ctrlKey: true, altKey: true }, "ctrl+alt+s")).toBe(false);
    expect(assistant.endsHeldShortcut({ key: " " }, "ctrl+space")).toBe(true);
  });

  it("points the bubble tail at the robot", () => {
    expect(assistant.bubbleTailX(150, 300)).toBe(150);
    expect(assistant.bubbleTailX(-40, 300)).toBe(24);
    expect(assistant.bubbleTailX(400, 300)).toBe(276);
  });

  it("scales the robot box within limits", () => {
    expect(assistant.robotBoxSize(1)).toEqual({ width: 52, height: 52 });
    expect(assistant.robotBoxSize(5)).toEqual({ width: 104, height: 104 });
    expect(assistant.robotBoxSize(0.1).width).toBe(31);
  });

  it("tells the model to read first and ask when unsure", () => {
    expect(assistant.INSTRUCTIONS).toContain("Read before you write");
    expect(assistant.INSTRUCTIONS).toContain("ask one short question");
  });
});

describe("arc assistant editor actions", () => {
  it("validates panel requests", () => {
    expect(assistant.panelRequest("explorer")).toEqual({ panel: "explorer", action: "open" });
    expect(assistant.panelRequest("agents", "toggle")).toEqual({ panel: "agents", action: "toggle" });
    expect(() => assistant.panelRequest("nope")).toThrow("Unknown panel");
    expect(() => assistant.panelRequest("explorer", "hide")).toThrow("Unknown action");
    expect(() => assistant.panelRequest("terminal", "close")).toThrow("arc_terminal_close");
  });

  it("hides blocked settings and filters by query", () => {
    const settings = [
      { id: "fontSize", label: "Font size", section: "Editor" },
      { id: "remoteEnabled", label: "Remote", section: "Remote" },
      { id: "agentSpeechToTextEnabled", label: "Speech", section: "Agents" },
      { id: "wordWrap", label: "Word wrap", section: "Editor", description: "Wrap long lines" },
    ];
    expect(assistant.visibleSettings(settings).map((entry) => entry.id)).toEqual(["fontSize", "wordWrap"]);
    expect(assistant.visibleSettings(settings, "wrap").map((entry) => entry.id)).toEqual(["wordWrap"]);
  });

  it("points the model at the direct tools", () => {
    expect(assistant.INSTRUCTIONS).toContain("arc_app_state");
    expect(assistant.INSTRUCTIONS).toContain("arc_run_command");
  });
});
