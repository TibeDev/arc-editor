import { beforeEach, describe, expect, it, vi } from "vitest";

const tauri = vi.hoisted(() => ({ invoke: vi.fn() }));
const terminal = vi.hoisted(() => ({
  ready: vi.fn(),
  subscribe: vi.fn(),
  forget: vi.fn(),
}));

vi.mock("@tauri-apps/api/core", () => ({ invoke: tauri.invoke }));
vi.mock("./terminalOutput", () => ({
  terminalOutputReady: terminal.ready,
  subscribeTerminalOutput: terminal.subscribe,
  forgetTerminalOutput: terminal.forget,
}));

import {
  parseGithubDeviceCode,
  startGithubDeviceAuth,
  stripAnsi,
} from "./githubAuth";

function listener() {
  let emit: (data: string) => void = () => undefined;
  const unsubscribe = vi.fn();
  terminal.subscribe.mockImplementation((_id: string, handler: (data: string) => void) => {
    emit = handler;
    return unsubscribe;
  });
  return {
    emit: (data: string) => emit(data),
    unsubscribe,
  };
}

describe("github device auth", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    terminal.ready.mockResolvedValue(undefined);
    tauri.invoke.mockResolvedValue(undefined);
  });

  it("strips ansi and carriage returns", () => {
    expect(stripAnsi("\u001b[32mone-time code\u001b[0m\r\nABCD-EFGH")).toBe(
      "one-time code\n\nABCD-EFGH",
    );
  });

  it("parses the one-time code from labeled and bare output", () => {
    expect(parseGithubDeviceCode("one-time code: abcd-efgh")).toBe("ABCD-EFGH");
    expect(parseGithubDeviceCode("enter ABCD-EFGH on github")).toBe("ABCD-EFGH");
    expect(parseGithubDeviceCode("nothing here")).toBeNull();
  });

  it("spawns the login terminal, reports the code once and presses enter", async () => {
    const stream = listener();
    const onCode = vi.fn();
    const onFailed = vi.fn();
    const stop = await startGithubDeviceAuth({
      cwd: "/repo",
      onCode,
      onFailed,
    });
    expect(tauri.invoke).toHaveBeenCalledWith(
      "terminal_spawn",
      expect.objectContaining({ cwd: "/repo" }),
    );

    stream.emit("\u001b[32mone-time code: ABCD-EFGH\u001b[0m");
    expect(onCode).toHaveBeenCalledWith("ABCD-EFGH");
    expect(tauri.invoke).toHaveBeenCalledWith("terminal_write", {
      id: expect.any(String),
      data: "\r",
    });
    expect(onFailed).not.toHaveBeenCalled();

    stop();
    expect(stream.unsubscribe).toHaveBeenCalled();
    expect(tauri.invoke).toHaveBeenCalledWith("terminal_close", {
      id: expect.any(String),
    });
    expect(terminal.forget).toHaveBeenCalled();
  });

  it("reports a failed sign-in once and ignores later output", async () => {
    const stream = listener();
    const onCode = vi.fn();
    const onFailed = vi.fn();
    await startGithubDeviceAuth({ onCode, onFailed });

    stream.emit("__ARC_GH_AUTH_FAILED__");
    stream.emit("__ARC_GH_AUTH_FAILED__ again");
    expect(onFailed).toHaveBeenCalledTimes(1);
    expect(onCode).not.toHaveBeenCalled();
  });

  it("cleans up when the terminal cannot start", async () => {
    const stream = listener();
    tauri.invoke.mockRejectedValueOnce(new Error("spawn failed"));
    await expect(startGithubDeviceAuth({ onCode: vi.fn() })).rejects.toThrow(
      "spawn failed",
    );
    expect(stream.unsubscribe).toHaveBeenCalled();
    expect(tauri.invoke).toHaveBeenCalledWith("terminal_close", {
      id: expect.any(String),
    });
  });
});
