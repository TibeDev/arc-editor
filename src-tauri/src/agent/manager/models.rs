use super::*;
use crate::agent::jsonrpc;

pub(super) fn cache_models(
    state: &mut AgentState,
    provider_id: &str,
    version: &str,
    binary: &str,
    models: &[AgentModel],
) {
    if models.is_empty() {
        return;
    }
    if state.model_cache.get(provider_id).is_some_and(|entry| {
        entry.version == version && entry.binary == binary && entry.models == models
    }) {
        return;
    }
    state.model_cache.insert(
        provider_id.to_string(),
        ModelCacheEntry {
            version: version.to_string(),
            binary: binary.to_string(),
            fetched_at: iso_now(),
            models: models.to_vec(),
        },
    );
    save_model_cache(state);
}

pub(super) fn drop_stale_model_cache(state: &mut AgentState, provider_id: &str, version: &str) {
    if state
        .model_cache
        .get(provider_id)
        .is_some_and(|entry| entry.version != version)
    {
        state.model_cache.remove(provider_id);
        save_model_cache(state);
    }
}

pub(super) fn cached_models(state: &AgentState, provider_id: &str) -> Option<Vec<AgentModel>> {
    state
        .model_cache
        .get(provider_id)
        .filter(|entry| !entry.models.is_empty())
        .map(|entry| entry.models.clone())
}

pub(super) fn running_version(state: &AgentState) -> (String, String) {
    state
        .runtime
        .as_ref()
        .map(|runtime| {
            let common = runtime.common();
            (common.version.clone(), common.binary.clone())
        })
        .unwrap_or_default()
}

pub(super) fn codex_models(client: &CodexClient) -> Result<Vec<AgentModel>, String> {
    let response = client.request("model/list", json!({ "limit": 100 }))?;
    let models = response
        .get("data")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();
    Ok(models
        .into_iter()
        .filter(|model| {
            !model
                .get("hidden")
                .and_then(Value::as_bool)
                .unwrap_or(false)
        })
        .filter_map(|model| {
            let id = model
                .get("id")
                .and_then(Value::as_str)
                .or_else(|| model.get("model").and_then(Value::as_str))?
                .to_string();
            let name = model
                .get("displayName")
                .and_then(Value::as_str)
                .unwrap_or(&id)
                .to_string();
            Some(AgentModel {
                provider_id: "codex".to_string(),
                model_id: id,
                name,
                provider_name: "Codex".to_string(),
                context_window: None,
                variants: Vec::new(),
            })
        })
        .collect())
}

pub(super) fn acp_models(
    provider_id: &str,
    provider_name: &str,
    response: &Value,
) -> Vec<AgentModel> {
    let available = response
        .pointer("/models/availableModels")
        .and_then(Value::as_array)
        .cloned()
        .or_else(|| {
            response
                .get("configOptions")
                .and_then(Value::as_array)
                .and_then(|options| {
                    options
                        .iter()
                        .find(|option| option.get("id").and_then(Value::as_str) == Some("model"))
                })
                .and_then(|option| option.get("options"))
                .and_then(Value::as_array)
                .cloned()
        })
        .unwrap_or_default();
    available
        .into_iter()
        .filter_map(|model| {
            let id = model
                .get("modelId")
                .or_else(|| model.get("value"))
                .and_then(Value::as_str)?
                .to_string();
            let name = model
                .get("name")
                .and_then(Value::as_str)
                .unwrap_or(&id)
                .to_string();
            Some(AgentModel {
                provider_id: provider_id.to_string(),
                model_id: id,
                name,
                provider_name: provider_name.to_string(),
                context_window: None,
                variants: Vec::new(),
            })
        })
        .collect()
}

pub(super) fn cache_acp_models(state: &mut AgentState, provider_id: &str, response: &Value) {
    let provider_name = state
        .providers
        .iter()
        .find(|provider| provider.id == provider_id)
        .map(|provider| provider.label.clone())
        .unwrap_or_else(|| "ACP".to_string());
    let models = acp_models(provider_id, &provider_name, response);
    if models.is_empty() {
        return;
    }
    let Some(runtime) = state.runtime.as_mut().and_then(ProviderRuntime::acp_mut) else {
        return;
    };
    runtime.models = models.clone();
    let (version, binary) = (
        runtime.common.version.clone(),
        runtime.common.binary.clone(),
    );
    cache_models(state, provider_id, &version, &binary, &models);
}

pub(super) fn opencode_models_for_provider(
    provider: &AgentProviderInstance,
    processes: &ProcessManager,
) -> Result<(String, String, Vec<AgentModel>), String> {
    let binary = provider_process::resolve_binary("opencode", provider.binary_path.as_deref())?;
    let password = random_hex(32);
    let preview_id = format!("{}-preview-{}", provider.id, random_hex(8));
    let mut server = provider_process::spawn(&preview_id, &binary, &password, processes)?;
    let api = opencode::Api::new(server.port, &password, &server.version);
    let result = opencode::health(&api).and_then(|_| opencode::models_settled(&api));
    server.stop(processes);
    result.map(|models| (server.version.clone(), server.binary.clone(), models))
}

pub(super) fn acp_models_for_provider(
    provider: &AgentProviderInstance,
    processes: &ProcessManager,
) -> Result<(String, Vec<AgentModel>), String> {
    let started = Instant::now();
    let (binary, args, env, _) = acp_launch(
        provider.driver,
        &provider.label,
        provider.binary_path.as_deref(),
    )?;
    provider_process::log_timing("resolve", &provider.driver, started);
    let acp::SpawnedAcp {
        client,
        mut child,
        stdout,
        managed_id,
        stderr,
        ..
    } = acp::spawn(&provider.driver, &binary, &args, &env, processes)?;
    let reader_client = client.clone();
    let reader = thread::spawn(move || {
        jsonrpc::read_loop(reader_client.rpc(), stdout, |_| {}, |_| {});
    });
    let started = Instant::now();
    let result = client.initialize().and_then(|initialize| {
        provider_process::log_timing("initialize", &provider.driver, started);
        let started = Instant::now();
        let response = client.request(
            "session/new",
            json!({
                "cwd": std::env::temp_dir().to_string_lossy(),
                "mcpServers": [],
            }),
        )?;
        provider_process::log_timing("session_new", &provider.driver, started);
        if let Some(session) = response.get("sessionId").and_then(Value::as_str) {
            let _ = client.notify("session/close", json!({ "sessionId": session }));
        }
        Ok((
            acp::agent_version(&initialize),
            acp_models(&provider.id, &provider.label, &response),
        ))
    });
    client.fail_pending();
    if let Some(managed) = managed_id {
        processes.stop(managed, Duration::from_millis(200));
    }
    let _ = child.kill();
    let _ = child.wait();
    let _ = reader.join();
    result.map_err(|error| stderr.append_to(error))
}

pub(crate) fn local_agent_model_cache(manager: &AgentManager) -> HashMap<String, Vec<AgentModel>> {
    let state = manager;

    state
        .lock()
        .model_cache
        .iter()
        .filter(|(_, entry)| !entry.models.is_empty())
        .map(|(id, entry)| (id.clone(), entry.models.clone()))
        .collect()
}

pub fn agent_model_cache(state: State<'_, AgentManager>) -> HashMap<String, Vec<AgentModel>> {
    local_agent_model_cache(&state)
}

pub(crate) async fn local_agent_model_list(
    _manager: &AgentManager,
    app: &AppHandle,
    provider_instance_id: String,
) -> Result<Vec<AgentModel>, String> {
    let app = app.clone();

    blocking(move || model_list(&app, &provider_instance_id)).await
}

pub async fn agent_model_list(
    app: AppHandle,
    provider_instance_id: String,
) -> Result<Vec<AgentModel>, String> {
    local_agent_model_list(&app.state::<AgentManager>(), &app, provider_instance_id).await
}

pub(super) fn model_list(
    app: &AppHandle,
    provider_instance_id: &str,
) -> Result<Vec<AgentModel>, String> {
    let manager = app.state::<AgentManager>();
    let processes = app.state::<ProcessManager>();
    let started = Instant::now();
    let (active, running, codex_client, acp, provider) = {
        let state = manager.lock();
        let provider = state
            .providers
            .iter()
            .find(|provider| provider.id == provider_instance_id)
            .cloned()
            .ok_or_else(|| "Provider instance not found.".to_string())?;
        let acp = state.runtime.as_ref().and_then(|runtime| {
            runtime.acp().map(|runtime| {
                (
                    runtime.client.clone(),
                    runtime.models.clone(),
                    runtime.common.version.clone(),
                    runtime.common.binary.clone(),
                )
            })
        });
        (
            state
                .runtime
                .as_ref()
                .is_some_and(|runtime| runtime.provider_id() == provider.id),
            state.runtime.is_some(),
            state
                .runtime
                .as_ref()
                .and_then(|runtime| runtime.codex_client()),
            acp,
            provider,
        )
    };
    if provider.driver.is_terminal() {
        return Ok(Vec::new());
    }
    if !active || !running {
        let models = probe_models(&manager, &processes, &provider)?;
        provider_process::log_timing("models", &provider.driver, started);
        return Ok(models);
    }
    let models = if let Some((client, models, version, binary)) = acp {
        if !models.is_empty() {
            return Ok(models);
        }
        let session_started = Instant::now();
        let response = client.request(
            "session/new",
            json!({
                "cwd": std::env::temp_dir().to_string_lossy(),
                "mcpServers": [],
            }),
        )?;
        provider_process::log_timing("session_new", &provider.driver, session_started);
        let models = acp_models(&provider.id, &provider.label, &response);
        if let Some(session) = response.get("sessionId").and_then(Value::as_str) {
            let _ = client.notify("session/close", json!({ "sessionId": session }));
        }
        if !models.is_empty() {
            let mut state = manager.lock();
            if state
                .runtime
                .as_ref()
                .is_some_and(|runtime| runtime.provider_id() == provider.id)
            {
                if let Some(runtime) = state.runtime.as_mut().and_then(ProviderRuntime::acp_mut) {
                    runtime.models = models.clone();
                }
                cache_models(&mut state, &provider.id, &version, &binary, &models);
            }
        }
        models
    } else if let Some(client) = codex_client {
        let models = codex_models(&client)?;
        let mut state = manager.lock();
        let (version, binary) = running_version(&state);
        cache_models(&mut state, &provider.id, &version, &binary, &models);
        models
    } else {
        let api = opencode_api(&manager)?;
        let models = opencode::models(&api)?;
        {
            let mut state = manager.lock();
            let (version, binary) = running_version(&state);
            cache_models(&mut state, &provider.id, &version, &binary, &models);
        }
        if api.v2() {
            spawn_model_settle(app.clone(), api, provider.id.clone(), models.clone());
        }
        models
    };
    provider_process::log_timing("models", &provider.driver, started);
    Ok(models)
}

pub(super) fn probe_models(
    manager: &AgentManager,
    processes: &ProcessManager,
    provider: &AgentProviderInstance,
) -> Result<Vec<AgentModel>, String> {
    if let Some(models) = cached_models(&manager.lock(), &provider.id) {
        return Ok(models);
    }
    let probe = manager.model_probe(&provider.id);
    let _guard = probe.lock_or_recover();
    if let Some(models) = cached_models(&manager.lock(), &provider.id) {
        return Ok(models);
    }
    let (version, binary, models) = if provider.driver.is_acp() {
        let (version, models) = acp_models_for_provider(provider, processes)?;
        let binary = acp_launch(
            provider.driver,
            &provider.label,
            provider.binary_path.as_deref(),
        )
        .map(|(_, _, _, display)| display)
        .unwrap_or_default();
        (version, binary, models)
    } else if provider.driver == Driver::OpenCode {
        opencode_models_for_provider(provider, processes)?
    } else {
        return Ok(Vec::new());
    };
    cache_models(
        &mut manager.lock(),
        &provider.id,
        &version,
        &binary,
        &models,
    );
    Ok(models)
}

pub(super) fn spawn_model_settle(
    app: AppHandle,
    api: opencode::Api,
    provider_id: String,
    initial: Vec<AgentModel>,
) {
    let _ = thread::Builder::new()
        .name("arc-opencode-models".to_string())
        .spawn(move || {
            let Ok(models) = opencode::models_settled(&api) else {
                return;
            };
            if models.is_empty() || models == initial {
                return;
            }
            let manager = app.state::<AgentManager>();
            {
                let mut state = manager.lock();
                if !state
                    .runtime
                    .as_ref()
                    .is_some_and(|runtime| runtime.provider_id() == provider_id)
                {
                    return;
                }
                let (version, binary) = running_version(&state);
                cache_models(&mut state, &provider_id, &version, &binary, &models);
            }
            events::emit(
                &app,
                events::MODELS_UPDATED,
                json!({ "providerInstanceId": provider_id, "models": models }),
            );
        });
}

pub(super) fn catalog_unavailable(manager: &AgentManager, provider_instance_id: &str) -> bool {
    let state = manager.lock();
    provider_is_terminal(&state, provider_instance_id)
        || state.runtime.as_ref().is_some_and(|runtime| {
            matches!(runtime, ProviderRuntime::Codex(_) | ProviderRuntime::Acp(_))
        })
}

pub(crate) async fn local_agent_agent_list(
    _manager: &AgentManager,
    app: &AppHandle,
    provider_instance_id: String,
) -> Result<Vec<AgentOption>, String> {
    let app = app.clone();

    blocking(move || {
        let manager = app.state::<AgentManager>();
        if catalog_unavailable(&manager, &provider_instance_id) {
            return Ok(Vec::new());
        }
        opencode::agents(&opencode_api(&manager)?)
    })
    .await
}

pub async fn agent_agent_list(
    app: AppHandle,
    provider_instance_id: String,
) -> Result<Vec<AgentOption>, String> {
    local_agent_agent_list(&app.state::<AgentManager>(), &app, provider_instance_id).await
}

pub(crate) async fn local_agent_command_list(
    _manager: &AgentManager,
    app: &AppHandle,
    provider_instance_id: String,
) -> Result<Vec<ProviderCommand>, String> {
    let app = app.clone();

    blocking(move || {
        let manager = app.state::<AgentManager>();
        if catalog_unavailable(&manager, &provider_instance_id) {
            return Ok(Vec::new());
        }
        opencode::commands(&opencode_api(&manager)?)
    })
    .await
}

pub async fn agent_command_list(
    app: AppHandle,
    provider_instance_id: String,
) -> Result<Vec<ProviderCommand>, String> {
    local_agent_command_list(&app.state::<AgentManager>(), &app, provider_instance_id).await
}

pub(crate) async fn local_agent_skill_list(
    _manager: &AgentManager,
    app: &AppHandle,
    provider_instance_id: String,
) -> Result<Vec<ProviderSkill>, String> {
    let app = app.clone();

    blocking(move || {
        let manager = app.state::<AgentManager>();
        if catalog_unavailable(&manager, &provider_instance_id) {
            return Ok(Vec::new());
        }
        opencode::skills(&opencode_api(&manager)?)
    })
    .await
}

pub async fn agent_skill_list(
    app: AppHandle,
    provider_instance_id: String,
) -> Result<Vec<ProviderSkill>, String> {
    local_agent_skill_list(&app.state::<AgentManager>(), &app, provider_instance_id).await
}

pub(super) fn opencode_api(state: &AgentManager) -> Result<opencode::Api, String> {
    state
        .lock()
        .runtime
        .as_ref()
        .and_then(|runtime| runtime.opencode_api())
        .ok_or_else(|| "OpenCode is not running. Start it first.".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_acp_models_from_session() {
        let response = json!({
            "models": {
                "availableModels": [
                    { "modelId": "gemini-4-hydrogen-high", "name": "Gemini 4 Hydrogen (High)" }
                ]
            }
        });
        let models = acp_models("antigravity-default", "Antigravity", &response);
        assert_eq!(models.len(), 1);
        assert_eq!(models[0].provider_id, "antigravity-default");
        assert_eq!(models[0].model_id, "gemini-4-hydrogen-high");
        assert_eq!(models[0].provider_name, "Antigravity");
    }
}
