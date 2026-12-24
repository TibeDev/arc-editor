import { useEffect, useRef, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent } from "react";
import { Check, Download, Search } from "lucide-react";
import {
  providerNeedsInstall,
  sourceOfId,
  store,
} from "../../../lib/agents/store";
import { menuIndex } from "../../../lib/a11y";
import type { AgentModel, AgentProviderInstance } from "../../../lib/agents/types";
import { shallowEqual, useAgentsSelector } from "../../../lib/agents/useAgentsStore";
import { Button, IconButton, Input, useAnchoredPopover } from "../../../ui";
import ProviderIcon from "../../common/ProviderIcon";
import usePopoverLayout from "./usePopoverLayout";
import { useAgentsHost } from "../host";

type PickerSelection = {
  providerId: string;
  modelKey: string;
  variant?: string;
};

type PendingSelection = {
  providerId: string;
  modelKey: string;
  variant: string;
};

type ModelEntry = {
  providerInstanceId: string;
  model: AgentModel;
};

export default function AgentModelPicker({
  providers,
  providerId,
  onProviderChange,
  hiddenModelIds = [],
  modelKey,
  variant: selectedVariant = "",
  onModelChange,
  sourceId,
  providerRunning,
  open,
  onOpenChange,
}: {
  providers: AgentProviderInstance[];
  providerId: string;
  onProviderChange: (providerId: string) => void;
  hiddenModelIds?: string[];
  modelKey: string;
  variant?: string;
  onModelChange: (selection: PickerSelection) => void;
  sourceId?: string;
  providerRunning: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const host = useAgentsHost();
  const { availability, modelsByProvider } = useAgentsSelector(
    (state) => ({
      availability: state.availability,
      modelsByProvider: state.modelsByProvider,
    }),
    shallowEqual,
  );
  const resetKey = `${open ? "open" : "closed"}|${providerId}|${modelKey}|${selectedVariant}`;
  const [draft, setDraft] = useState<{
    resetKey: string;
    query: string;
    scopeProviderId: string;
    pending: PendingSelection;
  }>(() => ({
    resetKey,
    query: "",
    scopeProviderId: providerId,
    pending: { providerId, modelKey, variant: selectedVariant },
  }));
  const currentDraft =
    draft.resetKey === resetKey
      ? draft
      : {
          resetKey,
          query: "",
          scopeProviderId: providerId,
          pending: { providerId, modelKey, variant: selectedVariant },
        };
  const { query, scopeProviderId, pending } = currentDraft;
  const updateDraft = (
    patch: Partial<Pick<typeof currentDraft, "query" | "scopeProviderId" | "pending">>,
  ) => setDraft({ ...currentDraft, ...patch, resetKey });
  const setQuery = (value: string) => updateDraft({ query: value });
  const setScopeProviderId = (value: string) =>
    updateDraft({ scopeProviderId: value });
  const setPending = (
    update: PendingSelection | ((current: PendingSelection) => PendingSelection),
  ) =>
    updateDraft({
      pending:
        typeof update === "function" ? update(currentDraft.pending) : update,
    });
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const requestedModelsRef = useRef({ key: "", ids: new Set<string>() });
  const { maxHeight, maxWidth } = usePopoverLayout(open, rootRef);
  useAnchoredPopover({
    active: open,
    popoverRef,
    anchorRef: rootRef,
    placement: "top-end",
    offset: 8,
  });
  const protocolProviders = providers.filter(
    (entry) => entry.kind !== "terminal",
  );
  const terminalProviders = host.renderTerminalPane
    ? providers.filter((entry) => entry.kind === "terminal")
    : [];

  useEffect(() => {
    if (!open) return;
    if (requestedModelsRef.current.key !== resetKey) {
      requestedModelsRef.current = { key: resetKey, ids: new Set<string>() };
    }
    const entry = providers.find((item) => item.id === scopeProviderId);
    if (!entry || entry.kind === "terminal") return;
    if (providerNeedsInstall(availability[entry.id])) return;
    if (modelsByProvider[entry.id]) return;
    if (requestedModelsRef.current.ids.has(entry.id)) return;
    requestedModelsRef.current.ids.add(entry.id);
    void store.loadProviderModels(
      entry.id,
      entry.sourceId ?? sourceOfId(entry.id) ?? sourceId,
    );
  }, [open, scopeProviderId, providers, availability, modelsByProvider, sourceId, resetKey]);

  const selected = modelsByProvider[providerId]?.find(
    (model) => `${model.providerID}/${model.modelID}` === modelKey,
  );
  const provider = providers.find((entry) => entry.id === providerId);
  const terminal = provider?.kind === "terminal";
  const scopeProvider = providers.find((entry) => entry.id === scopeProviderId);
  const scopeTerminal = scopeProvider?.kind === "terminal";
  const scopeMissing = Boolean(
    scopeProvider && providerNeedsInstall(availability[scopeProvider.id]),
  );
  const fallbackName = terminal
    ? provider.label
    : modelKey
      ? modelKey.split("/").pop() ?? ""
      : "";
  const hidden = new Set(hiddenModelIds);
  const lowered = query.trim().toLowerCase();
  const selectableProtocol = new Set(
    protocolProviders
      .filter((entry) => !providerNeedsInstall(availability[entry.id]))
      .map((entry) => entry.id),
  );
  const searchEntries: ModelEntry[] = [];
  if (lowered) {
    for (const entry of protocolProviders) {
      if (!selectableProtocol.has(entry.id)) continue;
      for (const model of modelsByProvider[entry.id] ?? []) {
        const key = `${model.providerID}/${model.modelID}`;
        if (hidden.has(key)) continue;
        if (
          `${model.name} ${model.providerName} ${model.modelID}`
            .toLowerCase()
            .includes(lowered)
        ) {
          searchEntries.push({ providerInstanceId: entry.id, model });
        }
      }
    }
  }
  const scopedEntries: ModelEntry[] = (modelsByProvider[scopeProviderId] ?? [])
    .filter((model) => !hidden.has(`${model.providerID}/${model.modelID}`))
    .map((model) => ({ providerInstanceId: scopeProviderId, model }));
  const visibleEntries = lowered ? searchEntries : scopedEntries;
  const pendingModel = pending.modelKey
    ? (modelsByProvider[pending.providerId] ?? []).find(
        (model) =>
          `${model.providerID}/${model.modelID}` === pending.modelKey,
      )
    : undefined;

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

  const closeAndRestore = () => {
    onOpenChange(false);
    window.requestAnimationFrame(() => triggerRef.current?.focus());
  };

  const commit = (selection: PickerSelection) => {
    onModelChange(selection);
    closeAndRestore();
  };

  const selectModel = (entry: ModelEntry) => {
    const key = `${entry.model.providerID}/${entry.model.modelID}`;
    if (entry.model.variants?.length) {
      setScopeProviderId(entry.providerInstanceId);
      setPending((current) => ({
        providerId: entry.providerInstanceId,
        modelKey: key,
        variant:
          current.providerId === entry.providerInstanceId &&
          current.modelKey === key &&
          entry.model.variants?.includes(current.variant)
            ? current.variant
            : "",
      }));
      return;
    }
    commit({
      providerId: entry.providerInstanceId,
      modelKey: key,
    });
  };

  const renderRailButton = (entry: AgentProviderInstance) => {
    const missing = providerNeedsInstall(availability[entry.id]);
    return (
      <IconButton
        key={entry.id}
        label={
          missing
            ? `Install ${entry.label}`
            : `Show ${entry.label} models`
        }
        className={`agents-model-rail-button${entry.id === scopeProviderId && !missing ? " selected" : ""}${missing ? " missing" : ""}`}
        active={entry.id === scopeProviderId && !missing}
        onClick={() => {
          if (missing) {
            onOpenChange(false);
            store.requestInstall(entry.id);
            return;
          }
          if (entry.kind === "terminal") {
            onProviderChange(entry.id);
            closeAndRestore();
            return;
          }
          setScopeProviderId(entry.id);
          setQuery("");
        }}
      >
        <ProviderIcon driver={entry.driver} size={16} />
        {missing ? (
          <Download size={14} className="agents-model-rail-install" />
        ) : null}
      </IconButton>
    );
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
    const items = Array.from(
      popover.querySelectorAll<HTMLElement>("button:not(:disabled)"),
    );
    if (!items.length) return;
    if (
      event.key === "ArrowDown" ||
      event.key === "ArrowUp" ||
      event.key === "Home" ||
      event.key === "End"
    ) {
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

  const triggerLabel = selected?.name || fallbackName || "Select model";
  const variants = pendingModel?.variants ?? [];

  return (
    <div className="agents-model-picker" ref={rootRef}>
      <Button
        ref={triggerRef}
        variant="ghost"
        size="sm"
        className="agents-model-trigger"
        aria-haspopup="dialog"
        aria-expanded={open}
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
          {triggerLabel}
          {selectedVariant ? ` · ${selectedVariant}` : ""}
        </span>
      </Button>
      {open ? (
        // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- Model dialog owns listbox keyboard navigation.
        <div
          ref={popoverRef}
          popover="manual"
          className="agents-model-popover"
          role="dialog"
          aria-label="Model"
          tabIndex={-1}
          style={{ maxHeight, maxWidth }}
          onKeyDown={onPopoverKeyDown}
        >
          <div
            className="agents-model-rail"
            role="group"
            aria-label="Providers"
          >
            {protocolProviders.map(renderRailButton)}
            {terminalProviders.length ? (
              <>
                <span className="agents-model-rail-divider" aria-hidden="true" />
                {terminalProviders.map(renderRailButton)}
              </>
            ) : null}
          </div>
          <div className="agents-model-popover-main">
            {scopeTerminal ? (
              <p className="agents-model-empty">
                {scopeProvider?.label} picks its model in its own terminal.
              </p>
            ) : scopeMissing ? (
              <p className="agents-model-empty">
                {scopeProvider?.label} is not installed.
              </p>
            ) : (
              <>
                <div className="agents-model-search">
                  <Search size={14} />
                  <Input
                    autoFocus
                    type="text"
                    value={query}
                    placeholder="Search all models..."
                    aria-label="Search models"
                    onChange={(event) => setQuery(event.target.value)}
                  />
                </div>
                <div className="agents-model-popover-list">
                  {visibleEntries.map((entry) => {
                    const { model, providerInstanceId } = entry;
                    const key = `${model.providerID}/${model.modelID}`;
                    const active =
                      key === pending.modelKey &&
                      providerInstanceId === pending.providerId;
                    return (
                      <Button
                        key={`${providerInstanceId}:${key}`}
                        variant="ghost"
                        className={`agents-model-option${active ? " selected" : ""}`}
                        onClick={() => selectModel(entry)}
                      >
                        <span className="agents-model-option-label">
                          <span>{model.name}</span>
                          <small>{model.providerName}</small>
                        </span>
                        {active ? <Check size={14} /> : null}
                      </Button>
                    );
                  })}
                  {visibleEntries.length === 0 ? (
                    <p className="agents-model-empty">
                      {!providerRunning
                        ? "Loading models..."
                        : query.trim()
                          ? "No matching models."
                          : "No models found."}
                    </p>
                  ) : null}
                </div>
              </>
            )}
          </div>
          <div
            className="agents-model-variant-column"
            role="group"
            aria-label="Variant"
          >
            <h4>Variant</h4>
            {pendingModel ? (
              <>
                <p className="agents-model-variant-model">
                  <strong>{pendingModel.name}</strong>
                  <small>{pendingModel.providerName}</small>
                </p>
                <div className="agents-model-variant-list">
                  <Button
                    size="sm"
                    variant={!pending.variant ? "secondary" : "ghost"}
                    className={`agents-model-variant${!pending.variant ? " selected" : ""}`}
                    aria-pressed={!pending.variant}
                    onClick={() =>
                      commit({
                        providerId: pending.providerId,
                        modelKey: pending.modelKey,
                      })
                    }
                  >
                    Default
                  </Button>
                  {variants.map((entry) => (
                    <Button
                      size="sm"
                      key={entry}
                      variant={
                        pending.variant === entry ? "secondary" : "ghost"
                      }
                      className={`agents-model-variant${pending.variant === entry ? " selected" : ""}`}
                      aria-pressed={pending.variant === entry}
                      onClick={() =>
                        commit({
                          providerId: pending.providerId,
                          modelKey: pending.modelKey,
                          variant: entry,
                        })
                      }
                    >
                      {entry}
                    </Button>
                  ))}
                </div>
                {variants.length === 0 ? (
                  <p className="agents-model-variant-hint">
                    This model has no extra variants.
                  </p>
                ) : null}
              </>
            ) : (
              <p className="agents-model-empty">
                Select a model to choose a variant.
              </p>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
