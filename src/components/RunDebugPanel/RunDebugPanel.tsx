import {
  Bug,
  ChevronDown,
  ChevronRight,
  PenLine,
  Play,
  RefreshCw,
  X,
} from "lucide-react";
import { Badge, Button, EmptyState, IconButton } from "../../ui";
import type { DebugConfigView } from "../../lib/debug/launchConfig";
import type { DebugSessionState } from "../../lib/debug/store";
import type { Scope, StackFrame, Variable } from "../../lib/debug/types";

type BreakpointRow = {
  source: string;
  relativePath: string;
  line: number;
};

function VariableTree({
  variablesReference,
  variablesByReference,
  expanded,
  onToggleVariable,
}: {
  variablesReference: number;
  variablesByReference: Record<number, Variable[]>;
  expanded: Record<number, boolean>;
  onToggleVariable: (variablesReference: number) => void;
}) {
  if (!Object.hasOwn(variablesByReference, variablesReference)) {
    return <p className="run-debug-hint m-0 text-app-muted text-md leading-normal">Loading…</p>;
  }
  const entries = variablesByReference[variablesReference] ?? [];
  if (entries.length === 0) {
    return <p className="run-debug-hint m-0 text-app-muted text-md leading-normal">No variables.</p>;
  }
  return (
    <div className="run-debug-variable-list flex flex-col">
      {entries.map((variable) => {
        const expandable = variable.variablesReference > 0;
        const isExpanded = expanded[variable.variablesReference] ?? false;
        return (
          <div className="run-debug-variable" key={`${variable.name}:${variable.value}`}>
            {expandable ? (
              <Button
                variant="ghost"
                size="sm"
                className="run-debug-variable-row min-w-0 min-h-[26px] flex! items-center gap-xs px-sm py-0 text-app-text text-md w-full justify-start [&_.ui-button-content]:min-w-0 [&_.ui-button-content]:w-full [&_.ui-button-content]:justify-start"
                aria-expanded={isExpanded}
                onClick={() => onToggleVariable(variable.variablesReference)}
              >
                {isExpanded ? (
                  <ChevronDown size={14} />
                ) : (
                  <ChevronRight size={14} />
                )}
                <span className="run-debug-variable-name ligatures-none flex-none text-app-secondary font-code text-md">{variable.name}</span>
                <span className="run-debug-variable-value ligatures-none min-w-0 overflow-hidden text-ellipsis whitespace-nowrap text-app-text font-code text-md">
                  {variable.value}
                </span>
              </Button>
            ) : (
              <div className="run-debug-variable-row run-debug-variable-row--leaf min-w-0 min-h-[26px] flex items-center gap-xs px-sm py-0 text-app-text text-md w-full">
                <span className="run-debug-variable-spacer flex-none w-lg mr-0.5" />
                <span className="run-debug-variable-name ligatures-none flex-none text-app-secondary font-code text-md">{variable.name}</span>
                <span className="run-debug-variable-value ligatures-none min-w-0 overflow-hidden text-ellipsis whitespace-nowrap text-app-text font-code text-md">
                  {variable.value}
                </span>
              </div>
            )}
            {expandable && isExpanded && (
              <div className="run-debug-variable-children pl-lg">
                <VariableTree
                  variablesReference={variable.variablesReference}
                  variablesByReference={variablesByReference}
                  expanded={expanded}
                  onToggleVariable={onToggleVariable}
                />
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

export default function RunDebugPanel({
  configs,
  launchError,
  configsLoading,
  status,
  frames,
  selectedFrameId,
  scopes,
  variables,
  expandedVariables,
  breakpointRows,
  onRunConfig,
  onDebugConfig,
  onEditLaunchJson,
  onRefreshConfigs,
  onOpenBreakpoint,
  onRemoveBreakpoint,
  onSelectFrame,
  onToggleVariable,
}: {
  configs: DebugConfigView[];
  launchError?: string;
  configsLoading: boolean;
  status: DebugSessionState["status"];
  frames: StackFrame[];
  selectedFrameId: number | null;
  scopes: Scope[];
  variables: Record<number, Variable[]>;
  expandedVariables: Record<number, boolean>;
  breakpointRows: BreakpointRow[];
  onRunConfig: (id: string) => void;
  onDebugConfig: (id: string) => void;
  onEditLaunchJson: () => void;
  onRefreshConfigs: () => void;
  onOpenBreakpoint: (source: string, line: number) => void;
  onRemoveBreakpoint: (source: string, line: number) => void;
  onSelectFrame: (frameId: number) => void;
  onToggleVariable: (variablesReference: number) => void;
}) {
  return (
    <section
      className="run-debug-panel min-w-0 min-h-0 flex-1 flex flex-col overflow-hidden bg-app-canvas text-app-text text-lg"
      aria-label="Run & Debug"
    >
      <header className="run-debug-header min-h-[48px] flex-none flex items-center justify-between gap-lg px-xl border-b border-app-border bg-app-surface">
        <div className="run-debug-heading min-w-0 flex items-center gap-sm">
          <Bug size={15} className="flex-none text-app-secondary" />
          <strong className="text-lg font-medium whitespace-nowrap">Run &amp; Debug</strong>
          {status === "paused" && <Badge tone="warning">Paused</Badge>}
          {status === "running" && <Badge tone="success">Running</Badge>}
          {status === "starting" && <Badge>Starting</Badge>}
        </div>
        <div className="run-debug-header-actions flex items-center gap-xs">
          <IconButton
            label="Refresh debug configurations"
            onClick={onRefreshConfigs}
          >
            <RefreshCw size={15} />
          </IconButton>
        </div>
      </header>
      <div className="run-debug-scroll min-h-0 flex-1 overflow-y-auto">
        <div className="run-debug-content w-[min(760px,calc(100%-var(--space-3xl)))] mx-auto my-0 px-0 pt-2xl pb-3xl flex flex-col gap-xl">
          <section className="run-debug-section min-w-0 flex flex-col gap-sm">
            <div className="run-debug-section-heading flex items-baseline gap-sm">
              <h2 className="m-0 text-lg font-medium">Configurations</h2>
              {configs.length > 0 && (
                <span className="run-debug-count text-app-muted text-sm">
                  {configs.length} from .arc/launch.json
                </span>
              )}
            </div>
            {launchError && (
              <div
                className="run-debug-feedback border-[color-mix(in_srgb,var(--app-error)_45%,var(--app-border))] bg-[color-mix(in_srgb,var(--app-error)_10%,var(--app-surface))] flex flex-wrap items-center justify-between gap-sm px-lg py-sm rounded-md text-md leading-normal"
                role="alert"
              >
                <span>{launchError}</span>
                <Button size="sm" onClick={onEditLaunchJson}>
                  Open .arc/launch.json
                </Button>
              </div>
            )}
            {configs.length === 0 && !launchError ? (
              <EmptyState
                compact
                icon={<Bug size={20} />}
                title="No debug configurations"
                description="Add one in .arc/launch.json, or press F5 to debug the active JavaScript or TypeScript file."
              />
            ) : (
              <div
                className="run-debug-list border border-app-border-subtle rounded-md bg-app-surface overflow-hidden"
                role="list"
                aria-label="Debug configurations"
              >
                {configs.map((config) => {
                  const disabled = Boolean(config.error || config.missingPlugin);
                  return (
                    <div
                      className="run-debug-config-row min-w-0 flex items-center gap-sm px-lg py-sm border-b border-app-border-subtle last:border-b-0"
                      role="listitem"
                      key={config.id}
                    >
                      <div className="run-debug-config-main min-w-0 flex-1 flex flex-col gap-0.5">
                        <div className="run-debug-config-title min-w-0 flex items-center gap-sm">
                          <span className="run-debug-config-name min-w-0 overflow-hidden text-ellipsis whitespace-nowrap text-lg font-medium">
                            {config.name}
                          </span>
                          {config.type && (
                            <span className="run-debug-config-type text-app-muted text-sm">{config.type}</span>
                          )}
                        </div>
                        {config.error && (
                          <p className="run-debug-error m-0 text-app-error text-sm leading-normal wrap-anywhere">{config.error}</p>
                        )}
                        {config.missingPlugin && (
                          <p className="run-debug-error m-0 text-app-error text-sm leading-normal wrap-anywhere">
                            No debugger plugin for type {config.type}
                          </p>
                        )}
                      </div>
                      <div className="run-debug-row-actions flex-none flex items-center gap-xs">
                        {config.runnable && (
                          <IconButton
                            size="sm"
                            label={`Run ${config.name}`}
                            onClick={() => onRunConfig(config.id)}
                          >
                            <Play size={14} />
                          </IconButton>
                        )}
                        <IconButton
                          size="sm"
                          label={`Debug ${config.name}`}
                          disabled={disabled}
                          onClick={() => onDebugConfig(config.id)}
                        >
                          <Bug size={14} />
                        </IconButton>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
            <div className="run-debug-section-footer flex flex-wrap items-center gap-sm">
              <Button size="sm" variant="ghost" onClick={onEditLaunchJson}>
                <PenLine size={14} /> Edit .arc/launch.json
              </Button>
              <Button
                size="sm"
                variant="ghost"
                loading={configsLoading}
                onClick={onRefreshConfigs}
              >
                <RefreshCw size={14} /> Refresh
              </Button>
            </div>
          </section>

          <section className="run-debug-section min-w-0 flex flex-col gap-sm">
            <div className="run-debug-section-heading flex items-baseline gap-sm">
              <h2 className="m-0 text-lg font-medium">Breakpoints</h2>
              {breakpointRows.length > 0 && (
                <span className="run-debug-count text-app-muted text-sm">{breakpointRows.length}</span>
              )}
            </div>
            {breakpointRows.length === 0 ? (
              <p className="run-debug-hint m-0 text-app-muted text-md leading-normal">
                Click the editor gutter or press F9 to add a breakpoint.
              </p>
            ) : (
              <div
                className="run-debug-list border border-app-border-subtle rounded-md bg-app-surface overflow-hidden"
                role="list"
                aria-label="Breakpoints"
              >
                {breakpointRows.map((row) => (
                  <div
                    className="run-debug-breakpoint-row min-w-0 min-h-control-md flex items-center gap-xs px-sm py-0 border-b border-app-border-subtle last:border-b-0"
                    role="listitem"
                    key={`${row.source}:${row.line}`}
                  >
                    <Button
                      variant="ghost"
                      size="sm"
                      className="run-debug-breakpoint-link min-w-0 flex-1 justify-start px-sm py-0 [&_.ui-button-content]:min-w-0 [&_.ui-button-content]:w-full [&_.ui-button-content]:justify-start"
                      onClick={() => onOpenBreakpoint(row.source, row.line)}
                    >
                      <span
                        className="run-debug-breakpoint-dot flex-none w-sm h-sm rounded-circle bg-app-error"
                        aria-hidden="true"
                      />
                      <span className="run-debug-breakpoint-text ligatures-none min-w-0 overflow-hidden text-ellipsis whitespace-nowrap font-code text-md">
                        {row.relativePath}:{row.line}
                      </span>
                    </Button>
                    <IconButton
                      size="sm"
                      label={`Remove breakpoint at ${row.relativePath}:${row.line}`}
                      onClick={() => onRemoveBreakpoint(row.source, row.line)}
                    >
                      <X size={14} />
                    </IconButton>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="run-debug-section min-w-0 flex flex-col gap-sm">
            <div className="run-debug-section-heading flex items-baseline gap-sm">
              <h2 className="m-0 text-lg font-medium">Call Stack</h2>
            </div>
            {frames.length === 0 ? (
              <p className="run-debug-hint m-0 text-app-muted text-md leading-normal">
                {status === "paused"
                  ? "No stack frames are available."
                  : "Press F5 to debug the open file. When it pauses, the call stack appears here."}
              </p>
            ) : (
              <div
                className="run-debug-list border border-app-border-subtle rounded-md bg-app-surface overflow-hidden"
                role="group"
                aria-label="Call stack"
              >
                {frames.map((frame) => (
                  <Button
                    key={frame.id}
                    variant="ghost"
                    size="sm"
                    aria-pressed={frame.id === selectedFrameId}
                    className={`run-debug-frame w-full min-h-[44px]! justify-start rounded-none! border-b-app-border-subtle last:border-b-0 [&_.ui-button-content]:min-w-0 [&_.ui-button-content]:w-full [&_.ui-button-content]:flex-col [&_.ui-button-content]:items-start [&_.ui-button-content]:gap-0.5 ${frame.id === selectedFrameId ? "is-selected bg-app-selected!" : ""}`}
                    onClick={() => onSelectFrame(frame.id)}
                  >
                    <span className="run-debug-frame-name max-w-full overflow-hidden text-ellipsis whitespace-nowrap text-md font-medium">{frame.name}</span>
                    {frame.source && (
                      <span className="run-debug-frame-source max-w-full overflow-hidden text-ellipsis whitespace-nowrap text-app-muted font-code text-sm font-normal">
                        {frame.source.split(/[\\/]/).pop()}:{frame.line}
                      </span>
                    )}
                  </Button>
                ))}
              </div>
            )}
          </section>

          <section className="run-debug-section min-w-0 flex flex-col gap-sm">
            <div className="run-debug-section-heading flex items-baseline gap-sm">
              <h2 className="m-0 text-lg font-medium">Variables</h2>
            </div>
            {scopes.length === 0 ? (
              <p className="run-debug-hint m-0 text-app-muted text-md leading-normal">
                {status === "paused"
                  ? "Select a stack frame to see variables."
                  : "Variables show local and closure values while paused."}
              </p>
            ) : (
              <div className="run-debug-scopes border border-app-border-subtle rounded-md bg-app-surface overflow-hidden">
                {scopes.map((scope) => {
                  const isExpanded = expandedVariables[scope.variablesReference] ?? false;
                  return (
                    <div
                      className="run-debug-scope border-b border-app-border-subtle last:border-b-0"
                      key={`${scope.name}:${scope.variablesReference}`}
                    >
                      <Button
                        variant="ghost"
                        size="sm"
                        className="run-debug-scope-row w-full justify-start px-sm py-0 rounded-none!"
                        aria-expanded={isExpanded}
                        onClick={() => onToggleVariable(scope.variablesReference)}
                      >
                        {isExpanded ? (
                          <ChevronDown size={14} />
                        ) : (
                          <ChevronRight size={14} />
                        )}
                        <span className="run-debug-scope-name text-md font-medium">{scope.name}</span>
                        {scope.expensive && (
                          <span className="run-debug-scope-note ml-auto text-app-muted text-sm font-normal">Large scope</span>
                        )}
                      </Button>
                      {isExpanded && (
                        <div className="run-debug-scope-children px-sm pt-0 pb-sm">
                          <VariableTree
                            variablesReference={scope.variablesReference}
                            variablesByReference={variables}
                            expanded={expandedVariables}
                            onToggleVariable={onToggleVariable}
                          />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      </div>
    </section>
  );
}
