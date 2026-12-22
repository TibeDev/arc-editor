import { useEffect, useRef, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent } from "react";
import { Check, Download, Search } from "lucide-react";
import { providerNeedsInstall, store } from "../../lib/agents/store";
import { menuIndex } from "../../lib/a11y";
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
  variant: selectedVariant = "",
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
  variant?: string;
  onModelChange: (key: string, variant?: string) => void;
  providerRunning: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const host = useAgentsHost();
  const { availability } = useAgentsStore();
  const [query, setQuery] = useState("");
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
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
      if (event.key === "Escape") {
        onOpenChange(false);
        window.requestAnimationFrame(() => triggerRef.current?.focus());
      }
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

  const closeAndRestore = () => {
    onOpenChange(false);
    window.requestAnimationFrame(() => triggerRef.current?.focus());
  };

  const choose = (key: string, nextVariant?: string) => {
    onModelChange(key, nextVariant);
    closeAndRestore();
  };

  const onPopoverKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      closeAndRestore();
      return;
    }
    const popover = popoverRef.current;
    if (!popover) return;
    const items = Array.from(popover.querySelectorAll<HTMLElement>(
      ".agents-model-option, .agents-model-popover-providers > button",
    )).filter((element) => !(element as HTMLButtonElement).disabled);
    if (!items.length) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp" || event.key === "Home" || event.key === "End") {
      const active = event.target as HTMLElement;
      if (active.tagName === "INPUT") {
        if (event.key === "ArrowDown" || event.key === "Home") {
          event.preventDefault();
          items[0].focus();
          return;
        }
        if (event.key === "ArrowUp" || event.key === "End") {
          event.preventDefault();
          items.at(-1)?.focus();
          return;
        }
      }
      const current = items.indexOf(active);
      const next = menuIndex(Math.max(0, current), items.length, event.key);
      if (next !== null) {
        event.preventDefault();
        items[next].focus();
      }
    }
  };

  return (
    <div className="agents-model-picker" ref={rootRef}>
      <Button
        ref={triggerRef}
        variant="ghost"
        size="sm"
        className="agents-model-trigger"
        aria-haspopup="dialog"
        aria-expanded={open}
        title={
          selected?.name
            ? `${selected.name}${selectedVariant ? ` · ${selectedVariant}` : ""}`
            : fallbackName || "Select model"
        }
        onClick={() => onOpenChange(!open)}
        onKeyDown={(event) => {
          if (!open && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
            event.preventDefault();
            onOpenChange(true);
          }
        }}
      >
        <ProviderIcon driver={provider?.driver ?? "opencode"} />
        <span>
          {selected?.name || fallbackName || "Select model"}
          {selectedVariant ? (
            <em className="agents-model-variant-badge">{selectedVariant}</em>
          ) : null}
        </span>
      </Button>
      {open ? (
        // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- Model dialog owns listbox keyboard navigation.
        <div
          ref={popoverRef}
          className="agents-model-popover"
          role="dialog"
          aria-label="Model"
          tabIndex={-1}
          style={{ maxHeight, maxWidth }}
          onKeyDown={onPopoverKeyDown}
        >
          <div className="agents-model-popover-main">
            {terminal ? (
              <p className="agents-model-empty">
                {provider.label} picks its model in its own terminal.
              </p>
            ) : (
              <>
                <div className="agents-model-search">
                  <Search size={14} />
                  <Input
                    autoFocus
                    type="text"
                    value={query}
                    placeholder="Search models..."
                    aria-label="Search models"
                    onChange={(event) => setQuery(event.target.value)}
                  />
                </div>
                <div className="agents-model-popover-list">
                  {filtered.map((model) => {
                    const key = `${model.providerID}/${model.modelID}`;
                    const active = key === modelKey;
                    return (
                      <div className="agents-model-row" key={key}>
                        <button
                          type="button"
                          className={`agents-model-option${active ? " selected" : ""}`}
                          onClick={() => {
                            if (model.variants?.length) {
                              onModelChange(
                                key,
                                active && model.variants.includes(selectedVariant)
                                  ? selectedVariant
                                  : undefined,
                              );
                            } else {
                              choose(key);
                            }
                          }}
                        >
                          <span>
                            {model.name}
                            <small>{model.providerName}</small>
                          </span>
                          {active ? <Check size={15} /> : null}
                        </button>
                        {active && model.variants?.length ? (
                          <div className="agents-model-variants" aria-label="Variant">
                            <Button
                              size="sm"
                              variant={!selectedVariant ? "secondary" : "ghost"}
                              className={`agents-model-variant${!selectedVariant ? " selected" : ""}`}
                              onClick={() => choose(key)}
                            >
                              Default
                            </Button>
                            {model.variants.map((entry) => (
                              <Button
                                size="sm"
                                key={entry}
                                variant={
                                  selectedVariant === entry ? "secondary" : "ghost"
                                }
                                className={`agents-model-variant${selectedVariant === entry ? " selected" : ""}`}
                                onClick={() => choose(key, entry)}
                              >
                                {entry}
                              </Button>
                            ))}
                          </div>
                        ) : null}
                      </div>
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
