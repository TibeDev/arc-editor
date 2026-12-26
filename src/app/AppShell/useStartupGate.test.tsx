import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createShellStore } from "../state/shellStore";
import { useStartupGate } from "./useStartupGate";

const invokeMock = vi.hoisted(() =>
  vi.fn<(command: string, ...args: unknown[]) => Promise<unknown>>(
    async () => null,
  ),
);
const isTauriMock = vi.hoisted(() => ({ value: true }));

vi.mock("@tauri-apps/api/core", () => ({
  invoke: invokeMock,
  isTauri: () => isTauriMock.value,
}));

beforeEach(() => {
  localStorage.clear();
  invokeMock.mockReset();
  isTauriMock.value = true;
});

describe("useStartupGate", () => {
  it("checks on launch, requires a choice, confirms, and enters the app", async () => {
    invokeMock.mockImplementation(async (command: string) => {
      if (command === "startup_screen_check") return true;
      if (command === "startup_screen_confirm") return null;
      return null;
    });
    const shell = createShellStore();
    const { result } = renderHook(() => useStartupGate(shell));
    expect(result.current.startupPhase).toBe("checking");
    await waitFor(() => expect(result.current.startupPhase).toBe("chooser"));
    expect(shell.getState().screen).toBe("editor");
    await act(async () => {
      await result.current.confirmStartupChoice("agents");
    });
    expect(result.current.startupReady).toBe(true);
    expect(shell.getState().screen).toBe("agents");
    expect(shell.getState().startupScreen).toBe("agents");
    expect(shell.getState().lastScreen).toBe("agents");
    expect(JSON.parse(localStorage.getItem("arc.machine-preferences") ?? "null")).toEqual({
      version: 1,
      startupScreen: "agents",
      lastScreen: "agents",
    });
  });

  it("skips the chooser for normal and update launches", async () => {
    invokeMock.mockImplementation(async (command: string) =>
      command === "startup_screen_check" ? false : null,
    );
    const shell = createShellStore();
    const { result } = renderHook(() => useStartupGate(shell));
    await waitFor(() => expect(result.current.startupReady).toBe(true));
    expect(invokeMock).toHaveBeenCalledWith("startup_screen_check");
  });

  it("keeps the chooser open on failed confirmation and retries", async () => {
    invokeMock.mockImplementation(async (command: string) => {
      if (command === "startup_screen_check") return true;
      if (command === "startup_screen_confirm") throw new Error("disk full");
      return null;
    });
    const shell = createShellStore();
    const { result } = renderHook(() => useStartupGate(shell));
    await waitFor(() => expect(result.current.startupPhase).toBe("chooser"));
    await act(async () => {
      await result.current.confirmStartupChoice("agents");
    });
    expect(result.current.startupPhase).toBe("chooser");
    expect(result.current.chooserError).toContain("Could not save your choice");
    expect(shell.getState().screen).toBe("editor");
    expect(localStorage.getItem("arc.machine-preferences")).toBeNull();

    invokeMock.mockImplementation(async () => null);
    await act(async () => {
      result.current.retryStartupChoice();
    });
    await waitFor(() => expect(result.current.startupReady).toBe(true));
    expect(shell.getState().screen).toBe("agents");
  });

  it("does not trap the app when the startup check fails", async () => {
    invokeMock.mockImplementation(async (command: string) => {
      if (command === "startup_screen_check") throw new Error("broken data");
      return null;
    });
    const shell = createShellStore();
    const { result } = renderHook(() => useStartupGate(shell));
    await waitFor(() => expect(result.current.startupReady).toBe(true));
    expect(shell.getState().message).toContain("Could not check startup screen");
  });

  it("opens directly in browser previews without invoking startup commands", async () => {
    isTauriMock.value = false;
    const shell = createShellStore();
    const { result } = renderHook(() => useStartupGate(shell));
    expect(result.current.startupPhase).toBe("ready");
    expect(invokeMock).not.toHaveBeenCalled();
  });
});
