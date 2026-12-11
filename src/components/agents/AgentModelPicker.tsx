import { useEffect, useRef, useState } from "react";
import { Check, Download, Search } from "lucide-react";
import { providerNeedsInstall, store } from "../../lib/agents/store";
import type { AgentModel, AgentProviderInstance } from "../../lib/agents/types";
import { useAgentsStore } from "../../lib/agents/useAgentsStore";
import { Button, Input } from "../../ui";
import ProviderIcon from "./ProviderIcon";
import usePopoverLayout from "./usePopoverLayout";
import { useAgentsHost } from "./host";

export default function AgentModelPicker({
  providers,
  providerId,
  onProviderChange,
  models,
  hiddenModelIds = [],
  modelKey,
  onModelChange,
  providerRunning,
  open,
  onOpenChange,
}: {
  providers: AgentProviderInstance[];
  providerId: string;
  onProviderChange: (providerId: string) => void;
  models: AgentModel[];
  hiddenModelIds?: string[];
  modelKey: string;
  onModelChange: (key: string) => void;
  providerRunning: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const host = useAgentsHost();
  const { availability } = useAgentsStore();
  const [query, setQuery] = useState("");
  const rootRef = useRef<HTMLDivElement>(null);
  const { maxHeight, maxWidth } = usePopoverLayout(open, rootRef);
  const selected = models.find(
    (model) => `${model.providerID}/${model.modelID}` === modelKey,
  );
  const provider = providers.find((entry) => entry.id === providerId);
  const terminal = provider?.kind === "terminal";
  const protocolProviders = providers.filter(
    (entry) => entry.kind !== "terminal",
  );
  const terminalProviders = host.renderTerminalPane
    ? providers.filter((entry) => entry.kind === "terminal")
    : [];
  const fallbackName = terminal
    ? provider.label
    : modelKey
      ? modelKey.split("/").pop()
      : "";
  const hidden = new Set(hiddenModelIds);
  const filtered = models.filter(
    (model) =>
      !hidden.has(`${model.providerID}/${model.modelID}`) &&
      `${model.name} ${model.providerName}`
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) onOpenChange(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onOpenChange(false);
    };
    window.addEventListener("mousedown", onPointerDown, true);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onPointerDown, true);
      window.removeEventListener("keydown", onKey);
    };
  }, [open, onOpenChange]);

  const renderProvider = (entry: AgentProviderInstance) => {
    const missing = providerNeedsInstall(availability[entry.id]);
    return (
      <button
        type="button"
        key={entry.id}
        className={`${entry.id === providerId ? "selected" : ""}${missing ? " missing" : ""}`}
        title={missing ? `${entry.label} is not installed` : undefined}
        onClick={() => {
          setQuery("");
          if (missing) {
            onOpenChange(false);
            store.requestInstall(entry.id);
            return;
          }
          onProviderChange(entry.id);
        }}
      >
        <span>
          <ProviderIcon driver={entry.driver} size={15} />
          {entry.label}
        </span>
        {missing ? (
          <small className="agents-provider-install">
            <Download size={12} />
            Install
          </small>
        ) : entry.id === providerId ? (
          <Check size={15} />
        ) : null}
      </button>
    );
  };

  const choose = (key: string) => {
    onModelChange(key);
    onOpenChange(false);
  };

  return (
    <div className="agents-model-picker" ref={rootRef}>
      <Button
        variant="ghost"
        size="sm"
        className="agents-model-trigger"
        aria-haspopup="dialog"
        aria-expanded={open}
        title={selected?.name || fallbackName || "Select model"}
        onClick={() => onOpenChange(!open)}
      >
        <ProviderIcon driver={provider?.driver ?? "opencode"} />
        <span>{selected?.name || fallbackName || "Select model"}</span>
      </Button>
      {open ? (
        <div
          className="agents-model-popover"
          role="dialog"
          aria-label="Model"
          style={{ maxHeight, maxWidth }}
        >
          <div className="agents-model-popover-main">
            {terminal ? (
              <p className="agents-model-empty">
                {provider.label} picks its model in its own terminal.
              </p>
            ) : (
              <>
                <label className="agents-model-search">
                  <Search size={14} />
                  <Input
                    autoFocus
                    type="text"
                    value={query}
                    placeholder="Search models..."
                    onChange={(event) => setQuery(event.target.value)}
                  />
                </label>
                <div className="agents-model-popover-list">
                  {filtered.map((model) => {
                    const key = `${model.providerID}/${model.modelID}`;
                    const active = key === modelKey;
                    return (
                      <button
                        type="button"
                        key={key}
                        className={`agents-model-option${active ? " selected" : ""}`}
                        onClick={() => choose(key)}
                      >
                        <span>
                          {model.name}
                          <small>{model.providerName}</small>
                        </span>
                        {active ? <Check size={15} /> : null}
                      </button>
                    );
                  })}
                  {filtered.length === 0 ? (
                    <p className="agents-model-empty">
                      {providerRunning ? "No models found." : "Loading models..."}
                    </p>
                  ) : null}
                </div>
              </>
            )}
          </div>
          <div className="agents-model-popover-providers">
            <h4>Provider</h4>
            {protocolProviders.map(renderProvider)}
            {terminalProviders.length ? (
              <>
                <h4>Terminal</h4>
                {terminalProviders.map(renderProvider)}
              </>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
