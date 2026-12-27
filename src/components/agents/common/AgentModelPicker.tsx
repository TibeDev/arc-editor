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

const MODEL_EMPTY_CLASSES =
  "agents-model-empty mx-0 my-xs p-sm text-app-muted text-sm leading-[calc(var(--leading-normal)*0.933333)]";
const MODEL_TRIGGER_CLASSES =
  "agents-model-trigger inline-flex items-center gap-sm min-w-0 h-control-md [html_&]:min-h-control-md [html_&]:rounded-lg [html_&]:text-md [html_&]:font-normal [html_&]:gap-sm max-w-[calc(var(--space-xs)*60)] px-sm border border-transparent [html_&]:bg-transparent [html_&]:text-app-secondary [html_&]:enabled:hover:border-app-border [html_&]:enabled:hover:bg-app-raised [html_&]:enabled:hover:text-app-text [html_&]:aria-expanded:border-app-border [html_&]:aria-expanded:bg-app-raised [html_&]:aria-expanded:text-app-text agents-max-520:w-control-md agents-max-520:justify-center [&_.ui-button-content]:gap-sm [&_.ui-button-content]:max-w-[calc(var(--space-xs)*50)] [&_.ui-button-content]:min-w-0";
const MODEL_OPTION_BASE_CLASSES =
  "agents-model-option w-full [html_&]:min-h-control-lg [html_&]:justify-between [html_&]:gap-sm [html_&]:px-sm [html_&]:py-xs [html_&]:rounded-lg [html_&]:text-app-text [html_&]:text-md [html_&]:font-normal text-left [html_&]:enabled:hover:bg-app-selected [html_&]:enabled:hover:text-app-text [&_.ui-button-content]:w-full [&_.ui-button-content]:min-w-0 [&_.ui-button-content]:flex [&_.ui-button-content]:items-center [&_.ui-button-content]:justify-between [&_.ui-button-content]:gap-sm";
const MODEL_OPTION_SELECTED_CLASSES =
  "selected [html_&]:bg-app-selected [html_&]:text-app-text";
const MODEL_VARIANT_BASE_CLASSES =
  "agents-model-variant w-full [html_&]:min-h-control-md [html_&]:h-auto [html_&]:justify-start [html_&]:px-sm [html_&]:py-xs [html_&]:rounded-lg [html_&]:text-md [html_&]:font-medium text-left [html_&]:enabled:hover:border-app-border [html_&]:enabled:hover:bg-app-selected [html_&]:enabled:hover:text-app-text agents-max-620:w-auto";
const MODEL_VARIANT_IDLE_CLASSES =
  "[html_&]:border-transparent [html_&]:bg-transparent [html_&]:text-app-secondary";
const MODEL_VARIANT_SELECTED_CLASSES =
  "selected [html_&]:border-app-border [html_&]:bg-app-selected [html_&]:text-app-text";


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
        className={[
          "agents-model-rail-button relative flex-none text-app-muted",
          entry.id === scopeProviderId && !missing
            ? "selected [html_&]:bg-app-selected [html_&]:text-app-text"
            : "",
          missing ? "missing opacity-82" : "",
        ]
          .filter(Boolean)
          .join(" ")}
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
          <Download size={14} className="agents-model-rail-install absolute right-px bottom-px text-app-accent" />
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
    <div className="agents-model-picker relative min-w-0" ref={rootRef}>
      <Button
        ref={triggerRef}
        variant="ghost"
        size="sm"
        className={MODEL_TRIGGER_CLASSES}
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
        <span className="min-w-0 max-w-[calc(var(--space-xs)*50)] truncate agents-max-520:hidden">
          {triggerLabel}
          {selectedVariant ? ` · ${selectedVariant}` : ""}
        </span>
      </Button>
      {open ? (
        // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- Model dialog owns listbox keyboard navigation.
        <div
          ref={popoverRef}
          popover="manual"
          className="agents-model-popover absolute right-0 bottom-[calc(100%+var(--space-sm))] z-popover w-[calc(var(--space-xs)*165)] h-[min(calc(var(--space-xs)*105),60vh)] grid grid-cols-[calc(var(--space-xs)*12)_minmax(0,1fr)_calc(var(--space-xs)*50)] grid-rows-1 border border-app-border-subtle rounded-xl bg-app-raised shadow-md overflow-hidden agents-max-620:h-[min(calc(var(--space-xs)*120),64vh)] agents-max-620:grid-cols-[calc(var(--control-height-md)_+_var(--space-sm))_minmax(0,1fr)] agents-max-620:grid-rows-[minmax(calc(var(--space-xs)*0),1fr)_auto]"
          role="dialog"
          aria-label="Model"
          tabIndex={-1}
          style={{ maxHeight, maxWidth }}
          onKeyDown={onPopoverKeyDown}
        >
          <div
            className="agents-model-rail min-w-0 min-h-0 flex flex-col items-center gap-xs px-xs py-sm border-r border-app-border overflow-y-auto scrollbar-none"
            role="group"
            aria-label="Providers"
          >
            {protocolProviders.map(renderRailButton)}
            {terminalProviders.length ? (
              <>
                <span className="agents-model-rail-divider flex-none w-xl h-px my-xs bg-app-border" aria-hidden="true" />
                {terminalProviders.map(renderRailButton)}
              </>
            ) : null}
          </div>
          <div className="agents-model-popover-main min-w-0 min-h-0 flex flex-col p-sm gap-sm overflow-hidden">
            {scopeTerminal ? (
              <p className={MODEL_EMPTY_CLASSES}>
                {scopeProvider?.label} picks its model in its own terminal.
              </p>
            ) : scopeMissing ? (
              <p className={MODEL_EMPTY_CLASSES}>
                {scopeProvider?.label} is not installed.
              </p>
            ) : (
              <>
                <div className="agents-model-search flex shrink-0 grow-0 basis-control-md items-center gap-sm px-sm h-control-md min-h-control-md border border-app-border rounded-lg bg-app-surface text-app-muted transition-colors duration-fast ease-standard focus-within:border-app-focus-ring focus-within:outline-1 focus-within:outline-app-focus-ring focus-within:outline-offset-0">
                  <Search size={14} />
                  <Input
                    className="flex-1! min-w-0 h-full! p-0! border-0! rounded-none! bg-transparent! shadow-none! text-app-text! text-md font-ui outline-none! focus-visible:outline-none! enabled:hover:border-0! focus-visible:border-0! placeholder:text-app-muted"
                    autoFocus
                    type="text"
                    value={query}
                    placeholder="Search all models..."
                    aria-label="Search models"
                    onChange={(event) => setQuery(event.target.value)}
                  />
                </div>
                <div className="agents-model-popover-list min-h-0 overflow-y-auto overscroll-contain flex flex-col gap-[calc(var(--space-xs)*0.5)] scrollbar-none scrollbar-gutter-stable">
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
                        className={[
                          MODEL_OPTION_BASE_CLASSES,
                          active ? MODEL_OPTION_SELECTED_CLASSES : "",
                        ]
                          .filter(Boolean)
                          .join(" ")}
                        onClick={() => selectModel(entry)}
                      >
                        <span className="agents-model-option-label flex-1 min-w-0 flex flex-col items-start gap-px">
                          <span className="max-w-full truncate">{model.name}</span>
                          <small className="max-w-full truncate text-app-muted text-xs font-normal">{model.providerName}</small>
                        </span>
                        {active ? <Check size={14} /> : null}
                      </Button>
                    );
                  })}
                  {visibleEntries.length === 0 ? (
                    <p className={MODEL_EMPTY_CLASSES}>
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
            className="agents-model-variant-column min-w-0 min-h-0 flex flex-col gap-sm p-sm border-app-border border-l overflow-y-auto scrollbar-none agents-max-620:col-span-full agents-max-620:max-h-[calc(var(--control-height-lg)*4_+_var(--space-2xl))] agents-max-620:border-l-0 agents-max-620:border-t"
            role="group"
            aria-label="Variant"
          >
            <h4 className="m-0 text-app-secondary text-sm font-medium">Variant</h4>
            {pendingModel ? (
              <>
                <p className="agents-model-variant-model min-w-0 m-0 flex flex-col gap-px">
                  <strong className="min-w-0 truncate text-app-text text-md font-medium">{pendingModel.name}</strong>
                  <small className="text-app-muted text-xs">{pendingModel.providerName}</small>
                </p>
                <div className="agents-model-variant-list flex flex-col gap-xs agents-max-620:flex-row agents-max-620:flex-wrap">
                  <Button
                    size="sm"
                    variant={!pending.variant ? "secondary" : "ghost"}
                    className={[
                      MODEL_VARIANT_BASE_CLASSES,
                      !pending.variant
                        ? MODEL_VARIANT_SELECTED_CLASSES
                        : MODEL_VARIANT_IDLE_CLASSES,
                    ].join(" ")}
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
                      className={[
                        MODEL_VARIANT_BASE_CLASSES,
                        pending.variant === entry
                          ? MODEL_VARIANT_SELECTED_CLASSES
                          : MODEL_VARIANT_IDLE_CLASSES,
                      ].join(" ")}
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
                  <p className="agents-model-variant-hint m-0 text-app-muted text-sm leading-[calc(var(--leading-normal)*0.933333)]">
                    This model has no extra variants.
                  </p>
                ) : null}
              </>
            ) : (
              <p className={MODEL_EMPTY_CLASSES}>
                Select a model to choose a variant.
              </p>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
