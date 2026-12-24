import { LoaderCircle, Search } from "lucide-react";
import type { AgentModel } from "../../../lib/agents/types";
import type { AgentSettingsValue } from "./useAgentSettings";
import { Badge, Button, EmptyState, Input } from "../../../ui";
import ProviderIcon from "../../common/ProviderIcon";
import ProviderUsage from "./ProviderUsage/ProviderUsage";
import { useAppStores, usePreferences } from "../../../app/state/AppProviders";
import { SettingsSection, SettingsToggleInput, TERMINAL_PROVIDER_NOTE } from "../common/shared";
import "./AgentsSettings.css";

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
              <SettingsSection
                title="Providers"
                description={agentProviders.length > 0 ? `${enabledAgentProviders.length} of ${agentProviders.length} enabled. Select a provider to see its usage and models.` : undefined}
              >
                {providersResource.state.status === "loading" ? (
                  <p className="settings-note" role="status">Loading providers…</p>
                ) : providersError ? (
                  <div className="settings-note settings-note-error" role="alert">
                    {providersError}
                    <Button size="sm" onClick={providersResource.retry}>Retry</Button>
                  </div>
                ) : agentProviders.length === 0 ? (
                  <p className="settings-note">Open Agents once to load providers.</p>
                ) : (
                  <div className="settings-agent-layout">
                    <div className="settings-agent-providers" role="tablist" aria-label="Agent providers" aria-orientation="vertical" data-setting-id="agentEnabledProviderIds">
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
                        return <div key={provider.id} role="presentation" className={`settings-agent-provider-row${active ? " active" : ""}${enabled ? "" : " off"}`}>
                          <Button
                            id={`settings-agent-tab-${provider.id}`}
                            role="tab"
                            aria-selected={active}
                            tabIndex={active ? 0 : -1}
                            data-agent-tab={provider.id}
                            variant="ghost"
                            size="sm"
                            className="settings-agent-provider"
                            onClick={() => selectAgentProvider(provider.id)}
                            onKeyDown={(event) => handleAgentTabKeyDown(event, index)}
                          >
                            <ProviderIcon driver={provider.driver} size={15} />
                            <span className="settings-agent-provider-text">
                              <strong>{provider.label}</strong>
                              <small>{meta}</small>
                            </span>
                          </Button>
                          <span className="settings-row--toggle settings-agent-provider-toggle">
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
                      <div className="settings-agent-detail-wrap">
                        <div className="settings-agent-detail" role="tabpanel" aria-labelledby={`settings-agent-tab-${selectedAgentProvider.id}`} tabIndex={0}>
                          <div className="settings-agent-detail-head">
                            <ProviderIcon driver={selectedAgentProvider.driver} size={16} />
                            <h4>{selectedAgentProvider.label}</h4>
                            {selectedAgentProvider.kind === "terminal" && <Badge>Terminal</Badge>}
                            {!settings.agentEnabledProviderIds.includes(selectedAgentProvider.id) && (
                              <Button size="sm" onClick={() => setProviderEnabled(selectedAgentProvider.id, true)}>Enable provider</Button>
                            )}
                          </div>
                          {settings.agentEnabledProviderIds.includes(selectedAgentProvider.id) ? (
                            <div data-setting-id="providerUsage">
                              <ProviderUsage enabledProviderIds={settings.agentEnabledProviderIds} providerId={selectedAgentProvider.id} />
                            </div>
                          ) : (
                            <p className="settings-note settings-agent-detail-note">
                              {selectedAgentProvider.label} is off. Enable it to see usage{selectedAgentProvider.kind === "terminal" ? "" : " and forecasts"}.
                            </p>
                          )}
                          <div className="settings-agent-models" data-setting-id="agentHiddenModelIds">
                            {selectedAgentProvider.kind === "terminal" ? (
                              <div className="settings-agent-model-state">
                                <p className="settings-note">{selectedAgentProvider.label} picks its model in its own terminal. {TERMINAL_PROVIDER_NOTE}</p>
                              </div>
                            ) : selectedAgentModelsLoading ? (
                              <div className="settings-agent-model-state">
                                <LoaderCircle size={15} className="ui-motion-spin" aria-hidden="true" />
                                <span>Loading models…</span>
                              </div>
                            ) : modelsError ? (
                              <div className="settings-agent-empty" role="alert">
                                <p className="settings-note settings-note-error">{modelsError}</p>
                                <Button size="sm" onClick={() => reloadAgentModels(selectedAgentProvider.id)}>Retry</Button>
                              </div>
                            ) : selectedAgentModels.length === 0 ? (
                              <div className="settings-agent-empty">
                                <EmptyState
                                  compact
                                  title="No models loaded"
                                  description="Open a chat with this provider to load its models."
                                  action={<Button size="sm" onClick={() => reloadAgentModels(selectedAgentProvider.id)}>Retry</Button>}
                                />
                              </div>
                            ) : (
                              <>
                                <div className="settings-agent-models-actions">
                                  <Button size="sm" variant="ghost" disabled={matchingModelCount === 0} onClick={() => setShownModelsVisible(true)}>Show all</Button>
                                  <Button size="sm" variant="ghost" disabled={matchingModelCount === 0} onClick={() => setShownModelsVisible(false)}>Hide all</Button>
                                  <div className="settings-agent-models-search">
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
                                <div className="settings-agent-models-list">
                                  {selectedAgentModels.map((model) => {
                                    const key = `${model.providerID}/${model.modelID}`;
                                    return <label
                                      key={key}
                                      hidden={!modelMatches(model)}
                                      className="settings-row--toggle settings-agent-model"
                                      data-setting-id={`agentModel:${key}`}
                                    >
                                      <span className="settings-agent-model-name">{model.name}</span>
                                      {model.contextWindow ? (
                                        <span className="settings-agent-model-meta">{Math.round(model.contextWindow / 1000)}k context</span>
                                      ) : null}
                                      <SettingsToggleInput
                                        checked={!hiddenModelSet.has(key)}
                                        ariaLabel={`Show ${model.name} in model picker`}
                                        onChange={(next) => setModelVisible(key, next)}
                                      />
                                    </label>;
                                  })}
                                  {matchingModelCount === 0 && (
                                    <p className="settings-note settings-agent-models-empty">No models match &ldquo;{agentModelQuery.trim()}&rdquo;.</p>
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
