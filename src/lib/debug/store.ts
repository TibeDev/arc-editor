import type {
  BreakpointVerification,
  DebugSessionStatus,
  OutputCategory,
  Scope,
  StackFrame,
  Variable,
} from "./types";

export const MAX_OUTPUT_LINES = 5000;

export type OutputLineEntry = {
  seq: number;
  category: OutputCategory;
  text: string;
  partial?: boolean;
};

export type DebugSessionState = {
  id: string;
  status: "idle" | DebugSessionStatus;
  exitCode?: number;
  pausedReason?: string;
  pausedDescription?: string;
  frames: StackFrame[];
  selectedFrameId: number | null;
  scopes: Record<number, Scope[]>;
  variables: Record<number, Variable[]>;
  expandedVariables: Record<number, boolean>;
  output: OutputLineEntry[];
  nextOutputSeq: number;
  verified: Record<string, boolean>;
};

export const initialDebugState: DebugSessionState = {
  id: "",
  status: "idle",
  frames: [],
  selectedFrameId: null,
  scopes: {},
  variables: {},
  expandedVariables: {},
  output: [],
  nextOutputSeq: 0,
  verified: {},
};

export type DebugAction =
  | { type: "start"; id: string }
  | {
      type: "state";
      id: string;
      status: DebugSessionStatus;
      exitCode?: number;
    }
  | {
      type: "paused";
      id: string;
      reason: string;
      description?: string;
      frames: StackFrame[];
    }
  | { type: "resumed"; id: string }
  | { type: "output"; id: string; category: OutputCategory; text: string }
  | { type: "clearOutput" }
  | { type: "selectFrame"; frameId: number }
  | { type: "scopesLoaded"; frameId: number; scopes: Scope[] }
  | {
      type: "variablesLoaded";
      variablesReference: number;
      variables: Variable[];
    }
  | { type: "setExpanded"; variablesReference: number; expanded: boolean }
  | { type: "verified"; entries: BreakpointVerification[] };

function resetSession(
  state: DebugSessionState,
  id: string,
  status: DebugSessionState["status"],
  exitCode?: number,
): DebugSessionState {
  return {
    ...initialDebugState,
    id,
    status,
    exitCode,
    verified: state.verified,
  };
}

function appendOutput(
  state: DebugSessionState,
  category: OutputCategory,
  text: string,
): DebugSessionState {
  if (!text) return state;
  const parts = text.replaceAll("\r\n", "\n").split("\n");
  const remaining = (parts.pop() ?? "").replaceAll("\r", "");
  const completed = parts;
  let nextSeq = state.nextOutputSeq;
  const output = [...state.output];
  let prefix = "";
  const last = output.at(-1);
  if (last?.partial) {
    if (last.category === category) {
      prefix = last.text;
      output.pop();
    } else {
      output[output.length - 1] = { ...last, partial: false };
    }
  }
  for (const part of completed) {
    const line = `${prefix}${part.replaceAll("\r", "")}`;
    prefix = "";
    output.push({ seq: nextSeq, category, text: line });
    nextSeq += 1;
  }
  if (remaining || prefix) {
    output.push({
      seq: nextSeq,
      category,
      text: `${prefix}${remaining}`,
      partial: true,
    });
    nextSeq += 1;
  }
  if (output.length > MAX_OUTPUT_LINES) {
    output.splice(0, output.length - MAX_OUTPUT_LINES);
  }
  return { ...state, output, nextOutputSeq: nextSeq };
}

export function debugReducer(
  state: DebugSessionState,
  action: DebugAction,
): DebugSessionState {
  switch (action.type) {
    case "start":
      return resetSession(state, action.id, "starting");
    case "state": {
      if (action.id !== state.id) {
        if (action.status === "stopped") return state;
        return resetSession(state, action.id, action.status, action.exitCode);
      }
      if (action.status === "stopped") {
        return {
          ...state,
          status: "stopped",
          exitCode: action.exitCode,
          frames: [],
          selectedFrameId: null,
          scopes: {},
          variables: {},
          expandedVariables: {},
          pausedReason: undefined,
          pausedDescription: undefined,
        };
      }
      if (action.status === "starting") {
        return {
          ...state,
          status: "starting",
          exitCode: action.exitCode,
          frames: [],
          selectedFrameId: null,
          scopes: {},
          variables: {},
          expandedVariables: {},
          pausedReason: undefined,
          pausedDescription: undefined,
        };
      }
      if (action.status === "running") {
        return {
          ...state,
          status: "running",
          exitCode: undefined,
          frames: [],
          selectedFrameId: null,
          scopes: {},
          variables: {},
          expandedVariables: {},
          pausedReason: undefined,
          pausedDescription: undefined,
        };
      }
      return { ...state, status: action.status, exitCode: action.exitCode };
    }
    case "paused": {
      if (action.id && state.id && action.id !== state.id) return state;
      return {
        ...state,
        status: "paused",
        exitCode: undefined,
        pausedReason: action.reason,
        pausedDescription: action.description,
        frames: action.frames,
        selectedFrameId: action.frames[0]?.id ?? null,
        scopes: {},
        variables: {},
        expandedVariables: {},
      };
    }
    case "resumed": {
      if (action.id && state.id && action.id !== state.id) return state;
      return {
        ...state,
        status: "running",
        pausedReason: undefined,
        pausedDescription: undefined,
        frames: [],
        selectedFrameId: null,
        scopes: {},
        variables: {},
        expandedVariables: {},
      };
    }
    case "output": {
      if (action.id && state.id && action.id !== state.id) return state;
      return appendOutput(state, action.category, action.text);
    }
    case "clearOutput":
      return { ...state, output: [] };
    case "selectFrame":
      return { ...state, selectedFrameId: action.frameId };
    case "scopesLoaded":
      return {
        ...state,
        scopes: { ...state.scopes, [action.frameId]: action.scopes },
      };
    case "variablesLoaded":
      return {
        ...state,
        variables: {
          ...state.variables,
          [action.variablesReference]: action.variables,
        },
      };
    case "setExpanded":
      return {
        ...state,
        expandedVariables: {
          ...state.expandedVariables,
          [action.variablesReference]: action.expanded,
        },
      };
    case "verified": {
      const verified = { ...state.verified };
      for (const entry of action.entries) {
        verified[`${entry.source}:${entry.line}`] = entry.verified;
      }
      return { ...state, verified };
    }
  }
}

export function selectedScopes(state: DebugSessionState): Scope[] {
  if (state.selectedFrameId === null) return [];
  return state.scopes[state.selectedFrameId] ?? [];
}

export function isSessionActive(status: DebugSessionState["status"]): boolean {
  return status === "starting" || status === "running" || status === "paused";
}
