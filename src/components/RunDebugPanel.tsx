import {
  Bug,
  ChevronDown,
  ChevronRight,
  PenLine,
  Play,
  RefreshCw,
  X,
} from "lucide-react";
import { Badge, Button, EmptyState, IconButton } from "../ui";
import type { DebugConfigView } from "../lib/debug/launchConfig";
import type { DebugSessionState } from "../lib/debug/store";
import type { Scope, StackFrame, Variable } from "../lib/debug/types";
import "./RunDebugPanel.css";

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
  const entries = variablesByReference[variablesReference] ?? [];
  if (entries.length === 0) {
    return <p className="run-debug-hint">Loading…</p>;
  }
  return (
    <div className="run-debug-variable-list">
      {entries.map((variable) => {
        const expandable = variable.variablesReference > 0;
        const isExpanded = expanded[variable.variablesReference] ?? false;
        return (
          <div className="run-debug-variable" key={`${variable.name}:${variable.value}`}>
            {expandable ? (
              <Button
                variant="ghost"
                size="sm"
                className="run-debug-variable-row"
                aria-expanded={isExpanded}
                onClick={() => onToggleVariable(variable.variablesReference)}
              >
                {isExpanded ? (
                  <ChevronDown size={14} />
                ) : (
                  <ChevronRight size={14} />
                )}
                <span className="run-debug-variable-name">{variable.name}</span>
                <span className="run-debug-variable-value">
                  {variable.value}
                </span>
              </Button>
            ) : (
              <div className="run-debug-variable-row run-debug-variable-row--leaf">
                <span className="run-debug-variable-spacer" />
                <span className="run-debug-variable-name">{variable.name}</span>
                <span className="run-debug-variable-value">
                  {variable.value}
                </span>
              </div>
            )}
            {expandable && isExpanded && (
              <div className="run-debug-variable-children">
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
  const launchConfigs = configs.filter((config) => config.source === "launch");
  return (
    <section className="run-debug-panel" aria-label="Run & Debug">
      <header className="run-debug-header">
        <div className="run-debug-heading">
          <Bug size={15} />
          <strong>Run &amp; Debug</strong>
          {status === "paused" && <Badge tone="warning">Paused</Badge>}
          {status === "running" && <Badge tone="success">Running</Badge>}
          {status === "starting" && <Badge>Starting</Badge>}
        </div>
        <div className="run-debug-header-actions">
          <IconButton
            label="Refresh debug configurations"
            title="Refresh"
            onClick={onRefreshConfigs}
          >
            <RefreshCw size={15} />
          </IconButton>
        </div>
      </header>
      <div className="run-debug-scroll">
        <div className="run-debug-content">
          <section className="run-debug-section">
            <div className="run-debug-section-heading">
              <h2>Configurations</h2>
              {launchConfigs.length > 0 && (
                <span className="run-debug-count">
                  {launchConfigs.length} from .arc/launch.json
                </span>
              )}
            </div>
            {launchError && (
              <div className="run-debug-feedback" role="alert">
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
                description="Open a JavaScript or TypeScript file, or add a script to package.json, then press F5. You can also edit .arc/launch.json."
              />
            ) : (
              <div className="run-debug-list" role="list" aria-label="Debug configurations">
                {configs.map((config) => {
                  const disabled = Boolean(config.error || config.missingPlugin);
                  return (
                    <div className="run-debug-config-row" role="listitem" key={config.id}>
                      <div className="run-debug-config-main">
                        <div className="run-debug-config-title">
                          <span className="run-debug-config-name" title={config.name}>
                            {config.name}
                          </span>
                          <Badge tone={config.source === "auto" ? "accent" : "neutral"}>
                            {config.source === "auto" ? "Auto" : "Launch"}
                          </Badge>
                          {config.type && (
                            <span className="run-debug-config-type">{config.type}</span>
                          )}
                        </div>
                        {config.error && (
                          <p className="run-debug-error">{config.error}</p>
                        )}
                        {config.missingPlugin && (
                          <p className="run-debug-error">
                            No debugger plugin for type {config.type}
                          </p>
                        )}
                      </div>
                      <div className="run-debug-row-actions">
                        {config.runnable && (
                          <IconButton
                            size="sm"
                            label={`Run ${config.name}`}
                            title="Run in terminal"
                            onClick={() => onRunConfig(config.id)}
                          >
                            <Play size={14} />
                          </IconButton>
                        )}
                        <IconButton
                          size="sm"
                          label={`Debug ${config.name}`}
                          title={disabled ? config.error ?? "Debugger plugin is not available" : "Debug"}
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
            <div className="run-debug-section-footer">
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

          <section className="run-debug-section">
            <div className="run-debug-section-heading">
              <h2>Breakpoints</h2>
              {breakpointRows.length > 0 && (
                <span className="run-debug-count">{breakpointRows.length}</span>
              )}
            </div>
            {breakpointRows.length === 0 ? (
              <p className="run-debug-hint">
                Click the editor gutter or press F9 to add a breakpoint.
              </p>
            ) : (
              <div className="run-debug-list" role="list" aria-label="Breakpoints">
                {breakpointRows.map((row) => (
                  <div
                    className="run-debug-breakpoint-row"
                    role="listitem"
                    key={`${row.source}:${row.line}`}
                  >
                    <Button
                      variant="ghost"
                      size="sm"
                      className="run-debug-breakpoint-link"
                      title={`${row.relativePath}:${row.line}`}
                      onClick={() => onOpenBreakpoint(row.source, row.line)}
                    >
                      <span className="run-debug-breakpoint-dot" aria-hidden="true" />
                      <span className="run-debug-breakpoint-text">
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

          <section className="run-debug-section">
            <div className="run-debug-section-heading">
              <h2>Call Stack</h2>
            </div>
            {frames.length === 0 ? (
              <p className="run-debug-hint">
                {status === "paused"
                  ? "No stack frames are available."
                  : "Press F5 to debug the open file. When it pauses, the call stack appears here."}
              </p>
            ) : (
              <div className="run-debug-list" role="group" aria-label="Call stack">
                {frames.map((frame) => (
                  <Button
                    key={frame.id}
                    variant="ghost"
                    size="sm"
                    aria-pressed={frame.id === selectedFrameId}
                    className={`run-debug-frame ${frame.id === selectedFrameId ? "is-selected" : ""}`}
                    onClick={() => onSelectFrame(frame.id)}
                  >
                    <span className="run-debug-frame-name">{frame.name}</span>
                    {frame.source && (
                      <span className="run-debug-frame-source">
                        {frame.source.split(/[\\/]/).pop()}:{frame.line}
                      </span>
                    )}
                  </Button>
                ))}
              </div>
            )}
          </section>

          <section className="run-debug-section">
            <div className="run-debug-section-heading">
              <h2>Variables</h2>
            </div>
            {scopes.length === 0 ? (
              <p className="run-debug-hint">
                {status === "paused"
                  ? "Select a stack frame to see variables."
                  : "Variables show local and closure values while paused."}
              </p>
            ) : (
              <div className="run-debug-scopes">
                {scopes.map((scope) => {
                  const isExpanded = expandedVariables[scope.variablesReference] ?? false;
                  return (
                    <div className="run-debug-scope" key={`${scope.name}:${scope.variablesReference}`}>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="run-debug-scope-row"
                        aria-expanded={isExpanded}
                        onClick={() => onToggleVariable(scope.variablesReference)}
                      >
                        {isExpanded ? (
                          <ChevronDown size={14} />
                        ) : (
                          <ChevronRight size={14} />
                        )}
                        <span className="run-debug-scope-name">{scope.name}</span>
                        {scope.expensive && (
                          <span className="run-debug-scope-note">Large scope</span>
                        )}
                      </Button>
                      {isExpanded && (
                        <div className="run-debug-scope-children">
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
