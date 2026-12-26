import { beforeEach, describe, expect, it, vi } from "vitest";

const invokeMock = vi.hoisted(() => vi.fn(async () => null));

vi.mock("@tauri-apps/api/core", () => ({
  invoke: invokeMock,
  isTauri: () => true,
}));

import { createTerminalStore } from "./terminalStore";

function setup() {
  const showTab = vi.fn();
  const emitEvent = vi.fn();
  const setMessage = vi.fn();
  const showEditor = vi.fn();
  const terminals = createTerminalStore({
    getWorkspace: () => "/ws",
    getActiveGroupId: () => "group-1",
    getGroups: () => [{ id: "group-1", activePath: "", tabs: [] }],
    showTab,
    createSplitGroup: vi.fn(() => "group-2"),
    emitEvent,
    setMessage,
    showEditor,
  });
  return { terminals, showTab, emitEvent, setMessage, showEditor };
}

beforeEach(() => {
  invokeMock.mockClear();
});

describe("Agents terminal dock", () => {
  it("creates one dock terminal outside editor groups and reuses it for the same path", () => {
    const { terminals, showTab, showEditor } = setup();
    const first = terminals.openAgentsDockTerminal("/project");
    expect(first).toBeTruthy();
    expect(terminals.getState().terminals).toHaveLength(1);
    expect(terminals.getState().terminals[0]).toMatchObject({
      cwd: "/project",
      title: "Terminal",
    });
    expect(terminals.getState().agentsDockTerminalId).toBe(first);
    expect(showTab).not.toHaveBeenCalled();
    expect(showEditor).not.toHaveBeenCalled();
    expect(invokeMock).not.toHaveBeenCalled();

    const reused = terminals.openAgentsDockTerminal("/project");
    expect(reused).toBe(first);
    expect(terminals.getState().terminals).toHaveLength(1);
    expect(terminals.getState().agentsDockFocusNonce).toBe(1);
    expect(showTab).not.toHaveBeenCalled();
  });

  it("replaces the dock terminal when the project path changes", () => {
    const { terminals, emitEvent, showTab, showEditor } = setup();
    const first = terminals.openAgentsDockTerminal("/project-one");
    const second = terminals.openAgentsDockTerminal("/project-two");
    expect(second).not.toBe(first);
    expect(terminals.getState().terminals).toHaveLength(1);
    expect(terminals.getState().terminals[0].cwd).toBe("/project-two");
    expect(terminals.getState().agentsDockTerminalId).toBe(second);
    expect(invokeMock).toHaveBeenCalledWith("terminal_close", { id: first });
    expect(emitEvent).toHaveBeenCalledWith("terminal:closed", { id: first });
    expect(emitEvent).toHaveBeenCalledWith("terminal:opened", { id: second });
    expect(showTab).not.toHaveBeenCalled();
    expect(showEditor).not.toHaveBeenCalled();
  });

  it("closes and forgets the dock terminal when the dock closes", () => {
    const { terminals, emitEvent } = setup();
    const id = terminals.openAgentsDockTerminal("/project");
    terminals.closeAgentsDockTerminal();
    expect(terminals.getState().terminals).toEqual([]);
    expect(terminals.getState().agentsDockTerminalId).toBeNull();
    expect(invokeMock).toHaveBeenCalledWith("terminal_close", { id });
    expect(emitEvent).toHaveBeenCalledWith("terminal:closed", { id });
  });

  it("clears the dock terminal with closeAllTerminals", () => {
    const { terminals } = setup();
    const id = terminals.openAgentsDockTerminal("/project");
    terminals.closeAllTerminals();
    expect(terminals.getState().terminals).toEqual([]);
    expect(terminals.getState().agentsDockTerminalId).toBeNull();
    expect(invokeMock).toHaveBeenCalledWith("terminal_close", { id });
  });

  it("keeps editor terminals in editor tabs and switches to the editor screen", () => {
    const { terminals, showTab, showEditor } = setup();
    const id = terminals.openTerminal(undefined, "Terminal", "/ws");
    expect(id).toBeTruthy();
    expect(showTab).toHaveBeenCalledWith(
      terminals.getState().terminals[0].key,
      "group-1",
    );
    expect(showEditor).toHaveBeenCalledTimes(1);
    expect(terminals.getState().agentsDockTerminalId).toBeNull();
  });
});
