import { describe, expect, it } from "vitest";
import { creationGuide } from "./kit";

describe("creationGuide", () => {
  it("returns the theme section only", () => {
    const guide = creationGuide("theme");
    expect(guide.startsWith("## Theme anatomy")).toBe(true);
    expect(guide).toContain("invalidBackground");
    expect(guide).not.toContain("## App theme anatomy");
  });

  it("returns the plugin rules, anatomy, and API map", () => {
    const guide = creationGuide("plugin");
    expect(guide).toContain("## Hard rules");
    expect(guide).toContain("## Plugin anatomy");
    expect(guide).toContain("## Plugin API map");
    expect(guide).not.toContain("## Install handshake");
  });

  it("returns the app theme section", () => {
    expect(creationGuide("app-theme")).toContain(".app-theme-");
  });
});
