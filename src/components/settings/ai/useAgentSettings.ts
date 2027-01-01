import { useMemo, useState } from "react";
import { agentsApi } from "../../../lib/agents/api";
import type { AgentModel, AgentProviderInstance } from "../../../lib/agents/types";
import type { AppSettings } from "../../../lib/settings";
import { useAsyncResource } from "./useAsyncResource";

const EMPTY_PROVIDERS: AgentProviderInstance[] = [];
const EMPTY_MODELS: AgentModel[] = [];

export function useAgentSettings(
  active: boolean,
  settings: AppSettings,
  onChange: (settings: Partial<AppSettings>) => void,
) {
  const providersResource = useAsyncResource(
    active ? "providers" : null,
    () => agentsApi.listProviders(),
  );
  const providers =
    providersResource.state.status === "success"
      ? providersResource.state.data
      : EMPTY_PROVIDERS;
  const [agentTab, setAgentTab] = useState("");
  const [agentModelQuery, setAgentModelQuery] = useState("");
  const enabledAgentProviders = providers.filter((provider) =>
    settings.agentEnabledProviderIds.includes(provider.id),
  );
  const selectedAgentProvider =
    providers.find((provider) => provider.id === agentTab) ??
    enabledAgentProviders[0] ??
    providers[0];
  const selectedAgentProviderId = selectedAgentProvider?.id ?? "";
  const modelsKey =
    active &&
    selectedAgentProviderId &&
    selectedAgentProvider?.kind !== "terminal"
      ? `models:${selectedAgentProviderId}`
      : null;
  const modelsResource = useAsyncResource(modelsKey, async () => {
    try {
      return await agentsApi.models(selectedAgentProviderId);
    } catch (error) {
      const cache = await agentsApi.modelCache().catch(
        (): Record<string, AgentModel[]> => ({}),
      );
      const fallback = cache[selectedAgentProviderId];
      if (fallback) return fallback;
      throw error;
    }
  });
  const selectedAgentModels =
    modelsResource.state.status === "success"
      ? modelsResource.state.data
      : EMPTY_MODELS;
  const allModelsResource = useAsyncResource(active ? "all-models" : null, async () => {
    const cache = await agentsApi.modelCache().catch(() => ({}));
    return Object.values(cache).flat();
  });
  const allModels = useMemo(() => {
    const cacheModels = allModelsResource.state.status === "success" ? allModelsResource.state.data : EMPTY_MODELS;
    const seen = new Set<string>();
    const merged: AgentModel[] = [];
    for (const model of [...cacheModels, ...selectedAgentModels]) {
      const key = `${model.providerID}/${model.modelID}`;
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push(model);
    }
    return merged;
  }, [allModelsResource.state, selectedAgentModels]);
  const selectedAgentModelsLoading =
    modelsKey !== null && modelsResource.state.status === "loading";
  const agentModels = useMemo<Record<string, AgentModel[]>>(
    () =>
      selectedAgentProviderId && selectedAgentModels.length
        ? { [selectedAgentProviderId]: selectedAgentModels }
        : {},
    [selectedAgentModels, selectedAgentProviderId],
  );
  const selectAgentProvider = (providerId: string) => {
    setAgentTab(providerId);
    setAgentModelQuery("");
  };
  const reloadAgentModels = (_providerId?: string) => modelsResource.retry();
  const setProviderEnabled = (providerId: string, enabled: boolean) => {
    const ids = settings.agentEnabledProviderIds;
    onChange({
      agentEnabledProviderIds: enabled
        ? ids.includes(providerId)
          ? ids
          : [...ids, providerId]
        : ids.filter((id) => id !== providerId),
    });
  };
  const setModelVisible = (key: string, visible: boolean) => {
    onChange({
      agentHiddenModelIds: visible
        ? settings.agentHiddenModelIds.filter((id) => id !== key)
        : [...settings.agentHiddenModelIds.filter((id) => id !== key), key],
    });
  };
  return {
    providersResource,
    providers,
    enabledAgentProviders,
    selectedAgentProvider,
    selectedAgentProviderId,
    agentTab,
    setAgentTab,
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
  };
}

export type AgentSettingsValue = ReturnType<typeof useAgentSettings>;
