import { describe, expect, it } from "vitest";
import {
  debugReducer,
  initialDebugState,
  isSessionActive,
  MAX_OUTPUT_LINES,
  selectedScopes,
} from "./store";

describe("debug reducer", () => {
  it("starts, pauses, resumes, and stops a session", () => {
    let state = debugReducer(initialDebugState, { type: "start", id: "s1" });
    expect(state.status).toBe("starting");
    expect(isSessionActive(state.status)).toBe(true);
    state = debugReducer(state, { type: "state", id: "s1", status: "running" });
    state = debugReducer(state, {
      type: "paused",
      id: "s1",
      reason: "breakpoint",
      frames: [
        { id: 1, name: "main", line: 3, column: 1 },
        { id: 2, name: "caller", line: 9, column: 2 },
      ],
    });
    expect(state.status).toBe("paused");
    expect(state.selectedFrameId).toBe(1);
    expect(state.frames).toHaveLength(2);
    state = debugReducer(state, { type: "resumed", id: "s1" });
    expect(state.status).toBe("running");
    expect(state.frames).toEqual([]);
    expect(state.selectedFrameId).toBeNull();
    state = debugReducer(state, { type: "state", id: "s1", status: "stopped", exitCode: 0 });
    expect(state.status).toBe("stopped");
    expect(state.exitCode).toBe(0);
    expect(isSessionActive(state.status)).toBe(false);
  });

  it("ignores events from another session", () => {
    const state = debugReducer(initialDebugState, { type: "start", id: "s1" });
    expect(debugReducer(state, { type: "output", id: "other", category: "stdout", text: "x" })).toBe(state);
    expect(debugReducer(state, { type: "state", id: "other", status: "stopped" })).toBe(state);
  });

  it("caches scopes, variables, and verification state", () => {
    let state = debugReducer(initialDebugState, { type: "start", id: "s1" });
    state = debugReducer(state, {
      type: "paused",
      id: "s1",
      reason: "step",
      frames: [{ id: 4, name: "main", line: 1, column: 1 }],
    });
    state = debugReducer(state, {
      type: "scopesLoaded",
      frameId: 4,
      scopes: [{ name: "Local", variablesReference: 1, expensive: false }],
    });
    expect(selectedScopes(state)).toEqual([
      { name: "Local", variablesReference: 1, expensive: false },
    ]);
    state = debugReducer(state, {
      type: "variablesLoaded",
      variablesReference: 1,
      variables: [{ name: "x", value: "1", variablesReference: 0 }],
    });
    expect(state.variables[1]).toEqual([{ name: "x", value: "1", variablesReference: 0 }]);
    state = debugReducer(state, { type: "setExpanded", variablesReference: 1, expanded: true });
    expect(state.expandedVariables[1]).toBe(true);
    state = debugReducer(state, {
      type: "verified",
      entries: [{ source: "/tmp/a.js", line: 3, verified: true }],
    });
    expect(state.verified["/tmp/a.js:3"]).toBe(true);
  });

  it("caps output lines and clears output", () => {
    let state = debugReducer(initialDebugState, { type: "start", id: "s1" });
    const many = Array.from({ length: MAX_OUTPUT_LINES + 10 }, (_, index) => `line ${index}`).join("\n");
    state = debugReducer(state, { type: "output", id: "s1", category: "stdout", text: many });
    expect(state.output).toHaveLength(MAX_OUTPUT_LINES);
    expect(state.output[0].text).toBe("line 10");
    state = debugReducer(state, { type: "output", id: "s1", category: "stderr", text: "oops\n" });
    expect(state.output.at(-1)).toMatchObject({ category: "stderr", text: "oops" });
    state = debugReducer(state, { type: "clearOutput" });
    expect(state.output).toEqual([]);
  });
});
