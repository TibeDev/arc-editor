import { LoaderCircle, Search } from "lucide-react";
import type { AgentModel } from "../../../lib/agents/types";
import type { AgentSettingsValue } from "./useAgentSettings";
import { Badge, Button, EmptyState, Input, Select } from "../../../ui";
import ProviderIcon from "../../common/ProviderIcon";
import ProviderUsage from "./ProviderUsage/ProviderUsage";
import { useAppStores, usePreferences } from "../../../app/state/AppProviders";
import { SETTINGS_NOTE_CLASSES, SETTINGS_NOTE_ERROR_CLASSES, SettingRow, SettingToggleRow, SettingsSection, SettingsToggleInput, TERMINAL_PROVIDER_NOTE } from "../common/shared";

function focusAfterRender(selector: string) {
  window.requestAnimationFrame(() => {
    document.querySelector<HTMLElement>(selector)?.focus();
  });
}

function keyTarget(
  event: React.KeyboardEvent<HTMLButtonElement>,
  index: number,
  length: number,
): number | null {
  if (event.key === "ArrowRight" || event.key === "ArrowDown") {
    return index === length - 1 ? 0 : index + 1;
  }
  if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
    return index === 0 ? length - 1 : index - 1;
  }
  if (event.key === "Home") return 0;
  if (event.key === "End") return length - 1;
  return null;
}
const AGENT_LAYOUT_CLASSES = "settings-agent-layout grid grid-cols-[minmax(calc(6*var(--space-3xl)_+_var(--space-sm)),calc(8*var(--space-3xl)_-_var(--space-sm)))_minmax(calc(0*var(--space-xs)),1fr)] items-stretch p-xl max-720:grid-cols-1 max-720:p-lg";
const AGENT_PROVIDERS_CLASSES = "settings-agent-providers flex flex-col gap-xs min-w-0 pr-2xl max-720:pr-0 max-720:pb-xl";
const AGENT_PROVIDER_ROW_CLASSES = "settings-agent-provider-row flex items-center gap-sm p-sm rounded-md";
const AGENT_PROVIDER_ROW_ACTIVE_CLASSES = "active bg-app-selected";
const AGENT_PROVIDER_ROW_IDLE_CLASSES = "hover:bg-app-hover";
const AGENT_PROVIDER_CLASSES = "settings-agent-provider flex-auto min-w-0 justify-start text-left [&_.ui-button-content]:flex [&_.ui-button-content]:items-center [&_.ui-button-content]:justify-start [&_.ui-button-content]:gap-sm [&_.ui-button-content]:w-full [&_.ui-button-content]:min-w-0";
const AGENT_PROVIDER_ACTIVE_CLASSES = "enabled:hover:bg-transparent enabled:active:bg-transparent";
const AGENT_DETAIL_CLASSES = "settings-agent-detail absolute inset-0 flex flex-col gap-xl min-w-0 pl-2xl border-l border-app-border-subtle overflow-y-auto max-720:static max-720:h-auto max-720:px-0 max-720:pt-xl max-720:border-l-0 max-720:border-t max-720:border-app-border-subtle max-720:overflow-y-visible";
const AGENT_MODELS_LIST_CLASSES = "settings-agent-models-list grid grid-cols-[repeat(auto-fill,minmax(min(calc(6*var(--space-3xl)_+_var(--space-sm)),100%),1fr))] items-start gap-sm";
const AGENT_MODEL_CLASSES = "settings-row--toggle settings-agent-model min-w-0 grid grid-cols-[minmax(calc(0*var(--space-xs)),1fr)_auto] items-center gap-x-sm gap-y-0.5 p-sm border border-app-border-subtle rounded-md bg-app-raised cursor-pointer hover:border-app-border hover:bg-app-hover [&[hidden]]:hidden [&>input]:col-start-2 [&>input]:row-start-1 [&>input]:row-span-2 [&>input]:justify-self-end [&>input]:self-center";

export default function AgentsSettings({ agent }: { agent: AgentSettingsValue }) {
  const settings = usePreferences((state) => state.settings);
  const { preferences } = useAppStores();
  const onChange = preferences.updateSettings;
  const {
    providersResource,
    providers: agentProviders,
    enabledAgentProviders,
    selectedAgentProvider,
    selectedAgentProviderId,
    agentModelQuery,
    setAgentModelQuery,
    agentModels,
    selectedAgentModels,
    selectedAgentModelsLoading,
    allModels,
    modelsResource,
    selectAgentProvider,
    reloadAgentModels,
    setProviderEnabled,
    setModelVisible,
  } = agent;
  const hiddenModelSet = new Set(settings.agentHiddenModelIds);
  const handleAgentTabKeyDown = (
    event: React.KeyboardEvent<HTMLButtonElement>,
    index: number,
  ) => {
    const next = keyTarget(event, index, agentProviders.length);
    const provider = next === null ? null : agentProviders[next];
    if (!provider) return;
    event.preventDefault();
    selectAgentProvider(provider.id);
    focusAfterRender(`[data-agent-tab="${CSS.escape(provider.id)}"]`);
  };
  const modelQuery = agentModelQuery.trim().toLowerCase();
  const modelMatches = (model: AgentModel) =>
    !modelQuery ||
    `${model.name} ${model.providerName} ${model.modelID}`
      .toLowerCase()
      .includes(modelQuery);
  const matchingModelCount = modelQuery
    ? selectedAgentModels.filter(modelMatches).length
    : selectedAgentModels.length;
  const setShownModelsVisible = (visible: boolean) => {
    const keys = selectedAgentModels
      .filter(modelMatches)
      .map((model) => `${model.providerID}/${model.modelID}`);
    if (!keys.length) return;
    const hidden = new Set(settings.agentHiddenModelIds);
    for (const key of keys) {
      if (visible) hidden.delete(key);
      else hidden.add(key);
    }
    onChange({ agentHiddenModelIds: [...hidden] });
  };
  const providersError =
    providersResource.state.status === "error"
      ? providersResource.state.error
      : "";
  const modelsError =
    modelsResource.state.status === "error" ? modelsResource.state.error : "";
  return <>
              <SettingsSection title="Replies">
                <SettingToggleRow
                  id="agentHtmlRenderData"
                  checked={settings.agentHtmlRenderData}
                  onChange={(checked) => onChange({ agentHtmlRenderData: checked })}
                />
                <SettingRow
                  id="agentSideTaskModel"
                  description={settings.agentSideTaskModel
                    ? `Resolved: ${settings.agentSideTaskModel}`
                    : "Resolved from the current chat model (same as chat)."}
                >
                  <Select
                    ariaLabel="Side-task model"
                    value={settings.agentSideTaskModel}
                    options={[
                      { value: "", label: "Same as chat" },
                      ...allModels.map((model) => ({
                        value: `${model.providerID}/${model.modelID}`,
                        label: `${model.providerName} · ${model.name}`,
                      })),
                      ...(settings.agentSideTaskModel &&
                      !allModels.some(
                        (model) =>
                          `${model.providerID}/${model.modelID}` ===
                          settings.agentSideTaskModel,
                      )
                        ? [{ value: settings.agentSideTaskModel, label: settings.agentSideTaskModel }]
                        : []),
                    ]}
                    onChange={(value) => onChange({ agentSideTaskModel: value })}
                  />
                </SettingRow>
              </SettingsSection>
              <SettingsSection
                title="Efficiency"
                description="Keep the fixed instruction and context overhead small."
              >
                <SettingToggleRow
                  id="agentLeanInstructions"
                  checked={settings.agentLeanInstructions}
                  onChange={(checked) => onChange({ agentLeanInstructions: checked })}
                />
                <SettingToggleRow
                  id="agentTokenReport"
                  checked={settings.agentTokenReport}
                  onChange={(checked) => onChange({ agentTokenReport: checked })}
                />
                <SettingToggleRow
                  id="agentIdleCompaction"
                  description="Inactive for providers without a cache expiry hint and safe idle compact method."
                  checked={settings.agentIdleCompaction}
                  onChange={(checked) => onChange({ agentIdleCompaction: checked })}
                />
              </SettingsSection>
              <SettingsSection title="Context">
                <SettingToggleRow
                  id="agentContextAttachments"
                  checked={settings.agentContextAttachments}
                  onChange={(checked) => onChange({ agentContextAttachments: checked })}
                />
                <SettingToggleRow
                  id="agentWorkspaceTool"
                  checked={settings.agentWorkspaceTool}
                  onChange={(checked) => onChange({ agentWorkspaceTool: checked })}
                />
              </SettingsSection>
              <SettingsSection
                title="Fresh sessions"
                description="Start a new provider session in the same chat with a bounded handoff checklist and archive."
              >
                <SettingRow id="agentFreshMode">
                  <Select
                    ariaLabel="Fresh session default"
                    value={settings.agentFreshMode}
                    options={[
                      { value: "off", label: "Off" },
                      { value: "manual", label: "Manual button" },
                      { value: "auto", label: "Automatic" },
                    ]}
                    onChange={(value) =>
                      onChange({ agentFreshMode: value as "off" | "manual" | "auto" })
                    }
                  />
                </SettingRow>
                <SettingRow id="agentFreshThreshold">
                  <Input
                    type="number"
                    min={50}
                    max={95}
                    value={settings.agentFreshThreshold}
                    aria-label="Fresh session threshold percentage"
                    onChange={(event) =>
                      onChange({
                        agentFreshThreshold: Math.min(
                          95,
                          Math.max(50, Number(event.target.value) || 80),
                        ),
                      })
                    }
                  />
                </SettingRow>
                <SettingRow id="agentFreshCap">
                  <Input
                    type="number"
                    min={1}
                    max={20}
                    value={settings.agentFreshCap}
                    aria-label="Automatic fresh session cap"
                    onChange={(event) =>
                      onChange({
                        agentFreshCap: Math.min(
                          20,
                          Math.max(1, Number(event.target.value) || 5),
                        ),
                      })
                    }
                  />
                </SettingRow>
              </SettingsSection>
              <SettingsSection
                title="Providers"
                description={agentProviders.length > 0 ? `${enabledAgentProviders.length} of ${agentProviders.length} enabled. Select a provider to see its usage and models.` : undefined}
              >
                {providersResource.state.status === "loading" ? (
                  <p className={SETTINGS_NOTE_CLASSES} role="status">Loading providers…</p>
                ) : providersError ? (
                  <div className={SETTINGS_NOTE_ERROR_CLASSES} role="alert">
                    {providersError}
                    <Button size="sm" onClick={providersResource.retry}>Retry</Button>
                  </div>
                ) : agentProviders.length === 0 ? (
                  <p className={SETTINGS_NOTE_CLASSES}>Open Agents once to load providers.</p>
                ) : (
                  <div className={AGENT_LAYOUT_CLASSES}>
                    <div className={AGENT_PROVIDERS_CLASSES} role="tablist" aria-label="Agent providers" aria-orientation="vertical" data-setting-id="agentEnabledProviderIds">
                      {agentProviders.map((provider, index) => {
                        const enabled = settings.agentEnabledProviderIds.includes(provider.id);
                        const active = provider.id === selectedAgentProviderId;
                        const models = agentModels[provider.id];
                        const shown = models?.filter((model) => !hiddenModelSet.has(`${model.providerID}/${model.modelID}`)).length;
                        const meta = provider.kind === "terminal"
                          ? "Terminal provider"
                          : models
                            ? `${shown} of ${models.length} models shown`
                            : enabled ? "Models load on first use" : "Not enabled";
                        return <div key={provider.id} role="presentation" className={[AGENT_PROVIDER_ROW_CLASSES, active ? AGENT_PROVIDER_ROW_ACTIVE_CLASSES : AGENT_PROVIDER_ROW_IDLE_CLASSES, enabled ? "" : "off"].join(" ")}>
                          <Button
                            id={`settings-agent-tab-${provider.id}`}
                            role="tab"
                            aria-selected={active}
                            tabIndex={active ? 0 : -1}
                            data-agent-tab={provider.id}
                            variant="ghost"
                            size="sm"
                            className={[AGENT_PROVIDER_CLASSES, active ? AGENT_PROVIDER_ACTIVE_CLASSES : ""].join(" ")}
                            onClick={() => selectAgentProvider(provider.id)}
                            onKeyDown={(event) => handleAgentTabKeyDown(event, index)}
                          >
                            <ProviderIcon driver={provider.driver} size={15} />
                            <span className="settings-agent-provider-text flex flex-col min-w-0">
                              <strong className={["overflow-hidden text-ellipsis whitespace-nowrap text-md font-medium", enabled ? "text-app-text" : "text-app-secondary"].join(" ")}>{provider.label}</strong>
                              <small className="overflow-hidden text-ellipsis whitespace-nowrap text-app-muted text-sm">{meta}</small>
                            </span>
                          </Button>
                          <span className="settings-row--toggle settings-agent-provider-toggle flex-none cursor-pointer">
                            <SettingsToggleInput
                              checked={enabled}
                              ariaLabel={`Enable ${provider.label}`}
                              onChange={(next) => {
                                setProviderEnabled(provider.id, next);
                                if (next) selectAgentProvider(provider.id);
                              }}
                            />
                          </span>
                        </div>;
                      })}
                    </div>
                    {selectedAgentProvider && (
                      <div className="settings-agent-detail-wrap relative min-w-0 min-h-0 max-720:static">
                        <div className={AGENT_DETAIL_CLASSES} role="tabpanel" aria-labelledby={`settings-agent-tab-${selectedAgentProvider.id}`} tabIndex={0}>
                          <div className="settings-agent-detail-head flex items-center gap-sm">
                            <ProviderIcon driver={selectedAgentProvider.driver} size={16} />
                            <h4 className="m-0 text-app-text text-lg font-medium">{selectedAgentProvider.label}</h4>
                            {selectedAgentProvider.kind === "terminal" && <Badge>Terminal</Badge>}
                            {!settings.agentEnabledProviderIds.includes(selectedAgentProvider.id) && (
                              <Button size="sm" className="ml-auto" onClick={() => setProviderEnabled(selectedAgentProvider.id, true)}>Enable provider</Button>
                            )}
                          </div>
                          {settings.agentEnabledProviderIds.includes(selectedAgentProvider.id) ? (
                            <div data-setting-id="providerUsage">
                              <ProviderUsage enabledProviderIds={settings.agentEnabledProviderIds} providerId={selectedAgentProvider.id} />
                            </div>
                          ) : (
                            <p className="settings-note settings-agent-detail-note m-0 text-app-muted text-md leading-normal">
                              {selectedAgentProvider.label} is off. Enable it to see usage{selectedAgentProvider.kind === "terminal" ? "" : " and forecasts"}.
                            </p>
                          )}
                          <div className="settings-agent-models flex flex-col gap-sm min-w-0" data-setting-id="agentHiddenModelIds">
                            {selectedAgentProvider.kind === "terminal" ? (
                              <div className="settings-agent-model-state flex items-center gap-sm p-lg text-app-muted text-md">
                                <p className={SETTINGS_NOTE_CLASSES}>{selectedAgentProvider.label} picks its model in its own terminal. {TERMINAL_PROVIDER_NOTE}</p>
                              </div>
                            ) : selectedAgentModelsLoading ? (
                              <div className="settings-agent-model-state flex items-center gap-sm p-lg text-app-muted text-md">
                                <LoaderCircle size={15} className="ui-motion-spin" aria-hidden="true" />
                                <span>Loading models…</span>
                              </div>
                            ) : modelsError ? (
                              <div className="settings-agent-empty p-sm" role="alert">
                                <p className={SETTINGS_NOTE_ERROR_CLASSES}>{modelsError}</p>
                                <Button size="sm" onClick={() => reloadAgentModels(selectedAgentProvider.id)}>Retry</Button>
                              </div>
                            ) : selectedAgentModels.length === 0 ? (
                              <div className="settings-agent-empty p-sm">
                                <EmptyState
                                  compact
                                  title="No models loaded"
                                  description="Open a chat with this provider to load its models."
                                  action={<Button size="sm" onClick={() => reloadAgentModels(selectedAgentProvider.id)}>Retry</Button>}
                                />
                              </div>
                            ) : (
                              <>
                                <div className="settings-agent-models-actions flex flex-wrap items-center gap-xs">
                                  <Button size="sm" variant="ghost" disabled={matchingModelCount === 0} onClick={() => setShownModelsVisible(true)}>Show all</Button>
                                  <Button size="sm" variant="ghost" disabled={matchingModelCount === 0} onClick={() => setShownModelsVisible(false)}>Hide all</Button>
                                  <div className="settings-agent-models-search flex-[1_1_calc(6*var(--space-3xl)_-_var(--space-lg))] min-w-[calc(5*var(--space-3xl))] max-720:w-full max-720:basis-auto">
                                    <Input
                                      type="search"
                                      leading={<Search size={14} />}
                                      value={agentModelQuery}
                                      onChange={(event) => setAgentModelQuery(event.target.value)}
                                      placeholder="Search models"
                                      aria-label={`Search ${selectedAgentProvider.label} models`}
                                    />
                                  </div>
                                </div>
                                <div className={AGENT_MODELS_LIST_CLASSES}>
                                  {selectedAgentModels.map((model) => {
                                    const key = `${model.providerID}/${model.modelID}`;
                                    return <label
                                      key={key}
                                      hidden={!modelMatches(model)}
                                      className={AGENT_MODEL_CLASSES}
                                      data-setting-id={`agentModel:${key}`}
                                    >
                                      <span className="settings-agent-model-name col-start-1 row-start-1 min-w-0 overflow-hidden text-app-text text-md font-medium text-ellipsis whitespace-nowrap">{model.name}</span>
                                      {model.contextWindow ? (
                                        <span className="settings-agent-model-meta col-start-1 row-start-2 min-w-0 overflow-hidden text-app-muted text-sm text-ellipsis whitespace-nowrap">{Math.round(model.contextWindow / 1000)}k context</span>
                                      ) : null}
                                      <SettingsToggleInput
                                        checked={!hiddenModelSet.has(key)}
                                        ariaLabel={`Show ${model.name} in model picker`}
                                        onChange={(next) => setModelVisible(key, next)}
                                      />
                                    </label>;
                                  })}
                                  {matchingModelCount === 0 && (
                                    <p className="settings-note settings-agent-models-empty m-0 p-lg text-app-muted text-md leading-normal">No models match &ldquo;{agentModelQuery.trim()}&rdquo;.</p>
                                  )}
                                </div>
                              </>
                            )}
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </SettingsSection>
            
  </>;
}
