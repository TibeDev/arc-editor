import { describe, expect, it } from "vitest";
import { TerminalBuffer } from "./terminalBuffer";

function withoutArraySearch(run: () => void) {
  const indexOf = Array.prototype.indexOf;
  const splice = Array.prototype.splice;
  Array.prototype.indexOf = (() => {
    throw new Error("indexOf must not be used");
  }) as typeof Array.prototype.indexOf;
  Array.prototype.splice = (() => {
    throw new Error("splice must not be used");
  }) as typeof Array.prototype.splice;
  try {
    run();
  } finally {
    Array.prototype.indexOf = indexOf;
    Array.prototype.splice = splice;
  }
}

describe("TerminalBuffer", () => {
  it("evicts 50k chunks without array search", () => {
    const buffer = new TerminalBuffer();
    withoutArraySearch(() => {
      for (let index = 0; index < 50_000; index += 1) {
        buffer.append("session", String(index % 10));
      }
    });
    expect(buffer.chunkCount).toBe(8000);
    expect(buffer.size).toBe(8000);
    const replay = buffer.replay("session");
    expect(replay).toHaveLength(8000);
    expect(replay[0]).toBe("0");
    expect(replay.at(-1)).toBe("9");
  });

  it("replays live chunks in arrival order after eviction", () => {
    const buffer = new TerminalBuffer(1000, 3);
    buffer.append("a", "a1");
    buffer.append("b", "b1");
    buffer.append("a", "a2");
    buffer.append("b", "b2");
    expect(buffer.chunkCount).toBe(3);
    expect(buffer.replay("a")).toBe("a2");
    expect(buffer.replay("b")).toBe("b1b2");
  });

  it("forgets one session and keeps the rest in order", () => {
    const buffer = new TerminalBuffer();
    buffer.append("a", "a1");
    buffer.append("b", "b1");
    buffer.append("a", "a2");
    buffer.append("b", "b2");
    buffer.forget("a");
    expect(buffer.replay("a")).toBe("");
    expect(buffer.replay("b")).toBe("b1b2");
    expect(buffer.chunkCount).toBe(2);
    buffer.append("a", "a3");
    expect(buffer.replay("a")).toBe("a3");
    expect(buffer.replay("b")).toBe("b1b2");
  });

  it("caps oversized chunks to the byte budget", () => {
    const buffer = new TerminalBuffer(5, 100);
    buffer.append("a", "123456789");
    expect(buffer.replay("a")).toBe("56789");
    expect(buffer.size).toBe(5);
  });

  it("keeps the total size under the byte budget", () => {
    const buffer = new TerminalBuffer(10, 100);
    buffer.append("a", "aaaa");
    buffer.append("b", "bbbb");
    buffer.append("c", "cccc");
    expect(buffer.size).toBeLessThanOrEqual(10);
    expect(buffer.replay("c")).toBe("cccc");
  });
});
