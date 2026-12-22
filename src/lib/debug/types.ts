export type DebugProtocolName = "dap" | "node-inspector";

export type DebugAdapterSpec = {
  protocol: DebugProtocolName;
  command?: string;
  args?: string[];
  cwd?: string;
  env?: Record<string, string>;
};

export type SourceBreakpoints = {
  source: string;
  lines: number[];
};

export type DebugStartRequest = {
  id: string;
  adapter: DebugAdapterSpec;
  configuration: Record<string, unknown>;
  cwd: string;
  breakpoints: SourceBreakpoints[];
};

export type DebugSessionInfo = {
  id: string;
};

export type DebugClientRequest =
  | { type: "continue" }
  | { type: "pause" }
  | { type: "stepOver" }
  | { type: "stepInto" }
  | { type: "stepOut" }
  | { type: "evaluate"; expression: string; frameId?: number }
  | { type: "setBreakpoints"; source: string; lines: number[] }
  | { type: "scopes"; frameId: number }
  | { type: "variables"; variablesReference: number }
  | { type: "resolveFrame"; frameId: number };

export type StackFrame = {
  id: number;
  name: string;
  source?: string;
  line: number;
  column: number;
};

export type Scope = {
  name: string;
  variablesReference: number;
  expensive: boolean;
};

export type Variable = {
  name: string;
  value: string;
  type?: string;
  variablesReference: number;
};

export type DebugResponse =
  | { type: "ok" }
  | { type: "evaluate"; result: string; variablesReference: number }
  | { type: "scopes"; scopes: Scope[] }
  | { type: "variables"; variables: Variable[] };

export type DebugSessionStatus = "starting" | "running" | "paused" | "stopped";
export type OutputCategory = "stdout" | "stderr" | "console" | "telemetry";

export type DebugStateEvent = {
  id: string;
  status: DebugSessionStatus;
  exitCode?: number;
};

export type DebugOutputEvent = {
  id: string;
  category: OutputCategory;
  text: string;
};

export type DebugPausedEvent = {
  id: string;
  reason: string;
  description?: string;
  frames: StackFrame[];
};

export type DebugResumedEvent = {
  id: string;
};

export type BreakpointVerification = {
  source: string;
  line: number;
  verified: boolean;
};

export type DebugBreakpointsEvent = {
  id: string;
  verified: BreakpointVerification[];
};
