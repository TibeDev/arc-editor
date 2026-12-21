import { describe, expect, it } from "vitest";
import {
  buildStatusText,
  chatTitleFromChannelName,
  chunkText,
  deriveChatTitle,
  localRelayConfig,
  rememberMessageLink,
} from "./main.js";

describe("Discord plugin helpers", () => {
  it("splits long text into Discord-sized chunks", () => {
    const chunks = chunkText("word ".repeat(900), 2000);
    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) {
      expect(chunk.length).toBeLessThanOrEqual(2000);
      expect(chunk.length).toBeGreaterThan(0);
    }
    expect(chunks.join(" ").replaceAll(/\s+/g, " ")).toContain("word word");
  });

  it("keeps short text in one chunk and handles whitespace", () => {
    expect(chunkText("hello")).toEqual(["hello"]);
    expect(chunkText("  \r\n  ")).toEqual([]);
  });

  it("hard-cuts a long unbroken token", () => {
    const chunks = chunkText("a".repeat(4500), 2000);
    expect(chunks.map((chunk) => chunk.length)).toEqual([2000, 2000, 500]);
  });

  it("remembers recent Discord message links with a cap", () => {
    let links = [];
    for (let index = 0; index < 5; index += 1) {
      links = rememberMessageLink(links, `m${index}`, "thread-a", 3);
    }
    expect(links).toEqual([
      ["m2", "thread-a"],
      ["m3", "thread-a"],
      ["m4", "thread-a"],
    ]);
    links = rememberMessageLink(links, "m4", "thread-b", 3);
    expect(links.at(-1)).toEqual(["m4", "thread-b"]);
    expect(links.filter(([id]) => id === "m4")).toHaveLength(1);
  });

  it("derives a compact chat title from the first line", () => {
    expect(deriveChatTitle("  Fix the build\nsecond line")).toBe("Fix the build");
    expect(deriveChatTitle("   ")).toBe("Discord chat");
    const long = deriveChatTitle("x".repeat(120));
    expect(long.length).toBeLessThanOrEqual(60);
    expect(long.endsWith("...")).toBe(true);
  });

  it("detects when the panel can manage a local relay", () => {
    expect(localRelayConfig("http://127.0.0.1:8787")).toEqual({
      host: "127.0.0.1",
      port: 8787,
      url: "http://127.0.0.1:8787",
    });
    expect(localRelayConfig("localhost:9000")).toEqual({
      host: "127.0.0.1",
      port: 9000,
      url: "http://localhost:9000",
    });
    expect(localRelayConfig("https://relay.example.com")).toBeNull();
    expect(localRelayConfig("http://192.168.1.5:8787")).toBeNull();
  });

  it("converts Discord channel names to chat titles", () => {
    expect(chatTitleFromChannelName("release-checklist")).toBe("Release checklist");
    expect(chatTitleFromChannelName("")).toBe("Discord chat");
  });

  it("formats command status output", () => {
    const status = buildStatusText({
      paired: true,
      connected: true,
      chatTitle: "Release checklist",
      linkedCount: 3,
      runningCount: 1,
      relayUrl: "http://127.0.0.1:8787",
      user: { username: "tib" },
    });
    expect(status).toContain("connected as tib");
    expect(status).toContain("Chat: Release checklist");
    expect(status).toContain("Linked chats: 3, 1 running");
  });
});
