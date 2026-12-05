use super::*;

pub(super) fn provider_status(state: &AgentState) -> ProviderStatus {
    let active_id = state
        .active_provider
        .clone()
        .or_else(|| state.providers.first().map(|provider| provider.id.clone()))
        .unwrap_or_default();
    let driver = state
        .providers
        .iter()
        .find(|provider| provider.id == active_id)
        .map(|provider| provider.driver.clone())
        .unwrap_or_else(|| "opencode".to_string());
    let (running, version, binary, started_at) = if let Some(acp) = state.acp.as_ref() {
        (
            true,
            Some(acp.version.clone()),
            Some(acp.binary.clone()),
            Some(acp.started_at.clone()),
        )
    } else if let Some(codex) = state.codex.as_ref() {
        (
            true,
            Some(codex.version.clone()),
            Some(codex.binary.clone()),
            Some(codex.started_at.clone()),
        )
    } else if let Some(server) = state.server.as_ref() {
        (
            true,
            Some(server.version.clone()),
            Some(server.binary.clone()),
            Some(server.started_at.clone()),
        )
    } else {
        (false, None, None, None)
    };
    ProviderStatus {
        instance_id: active_id,
        driver,
        running,
        version,
        binary_path: binary,
        error: None,
        active_runs: state
            .runs
            .values()
            .filter(|run| active_run(run.status.as_str()))
            .count(),
        started_at,
    }
}

pub(super) fn status_payload(state: &AgentState, error: Option<String>) -> ProviderStatus {
    let mut status = provider_status(state);
    status.error = error;
    status
}

#[tauri::command]
pub fn agent_provider_list(state: State<'_, AgentManager>) -> Vec<AgentProviderInstance> {
    state
        .lock()
        .providers
        .iter()
        .cloned()
        .map(|mut provider| {
            provider.kind = provider_kind(&provider.driver).to_string();
            provider
        })
        .collect()
}

pub(super) fn detect_providers(
    manager: &AgentManager,
    refresh: bool,
) -> Vec<catalog::Availability> {
    if refresh {
        crate::refresh_tool_path();
    } else if let Some((computed, cached)) = manager.lock().availability.clone() {
        if computed.elapsed() < DETECT_CACHE_TTL {
            return cached;
        }
    }
    let started = Instant::now();
    let providers = manager.lock().providers.clone();
    let finder = crate::executable_finder();
    let os = catalog::current_os();
    let arch_linux = catalog::is_arch_linux();
    let list: Vec<catalog::Availability> = providers
        .iter()
        .filter_map(|provider| {
            catalog::availability(
                &provider.id,
                &provider.driver,
                provider.binary_path.as_deref(),
                os,
                arch_linux,
                crate::resolve_executable_path,
                &finder,
            )
        })
        .collect();
    provider_process::log_timing("detect", "all", started);
    manager.lock().availability = Some((Instant::now(), list.clone()));
    list
}

#[tauri::command(async)]
pub async fn agent_provider_detect(
    app: AppHandle,
    refresh: Option<bool>,
) -> Result<Vec<catalog::Availability>, String> {
    let refresh = refresh.unwrap_or(false);
    tauri::async_runtime::spawn_blocking(move || {
        detect_providers(&app.state::<AgentManager>(), refresh)
    })
    .await
    .map_err(|error| error.to_string())
}

#[tauri::command]
pub fn agent_provider_status(state: State<'_, AgentManager>) -> ProviderStatus {
    provider_status(&state.lock())
}

#[tauri::command(async)]
pub async fn agent_provider_start(
    app: AppHandle,
    provider_instance_id: Option<String>,
) -> Result<ProviderStatus, String> {
    blocking(move || {
        let state = app.state::<AgentManager>();
        let processes = app.state::<ProcessManager>();
        let _guard = state
            .provider_lock
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        start_provider(&app, &state, &processes, provider_instance_id.as_deref())
    })
    .await
}

#[tauri::command(async)]
pub async fn agent_provider_stop(
    app: AppHandle,
    state: State<'_, AgentManager>,
    processes: State<'_, ProcessManager>,
) -> Result<ProviderStatus, String> {
    let _guard = state
        .provider_lock
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    stop_provider(&app, &state, &processes);
    Ok(status_payload(&state.lock(), None))
}

#[tauri::command(async)]
pub async fn agent_provider_restart(
    app: AppHandle,
    provider_instance_id: Option<String>,
) -> Result<ProviderStatus, String> {
    blocking(move || {
        let state = app.state::<AgentManager>();
        let processes = app.state::<ProcessManager>();
        let _guard = state
            .provider_lock
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        {
            let mut state = state.lock();
            let now = crate::agent::ids::now_millis();
            state
                .restart_attempts
                .retain(|stamp| now.saturating_sub(*stamp) < 60_000);
            if state.restart_attempts.len() >= 3 {
                return Err(
                    "The provider was restarted too often. Wait a minute and try again."
                        .to_string(),
                );
            }
            state.restart_attempts.push(now);
        }
        stop_provider(&app, &state, &processes);
        start_provider(&app, &state, &processes, provider_instance_id.as_deref())
    })
    .await
}

pub(super) fn start_provider(
    app: &AppHandle,
    manager: &AgentManager,
    processes: &ProcessManager,
    requested: Option<&str>,
) -> Result<ProviderStatus, String> {
    let running_api = {
        let state = manager.lock();
        let provider = resolve_start_provider(&state, requested)?;
        state
            .server
            .as_ref()
            .filter(|server| server.instance_id == provider.id)
            .map(|server| opencode::Api::new(server.port, &server.password, &server.version))
    };
    if let Some(api) = running_api {
        if opencode::health(&api).is_ok() {
            let state = manager.lock();
            if state
                .server
                .as_ref()
                .is_some_and(|server| server.port == api.port)
            {
                return Ok(provider_status(&state));
            }
        }
    }
    let provider = {
        let state = manager.lock();
        let provider = resolve_start_provider(&state, requested)?;
        if state.codex.is_some() && state.active_provider.as_deref() == Some(provider.id.as_str()) {
            return Ok(provider_status(&state));
        }
        if state.acp.is_some() && state.active_provider.as_deref() == Some(provider.id.as_str()) {
            return Ok(provider_status(&state));
        }
        provider
    };
    stop_provider(app, manager, processes);
    {
        let mut state = manager.lock();
        state.active_provider = Some(provider.id.clone());
    }
    if provider.driver == "codex" {
        return start_codex_provider(app, manager, processes, &provider);
    }
    if is_acp_driver(&provider.driver) {
        return start_acp_provider(app, manager, processes, &provider);
    }
    start_opencode_provider(app, manager, processes, &provider)
}

pub(super) fn is_acp_driver(driver: &str) -> bool {
    matches!(
        driver,
        "claude" | "cursor" | "grok" | "antigravity" | "muse-code" | "pi"
    )
}

pub(super) fn mark_codex_down(app: &AppHandle, inner: &Arc<Mutex<AgentState>>, generation: u64) {
    let mut state = inner
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    let Some(mut runtime) =
        take_current(&mut state.codex, generation, |runtime| runtime.generation)
    else {
        return;
    };
    state.store.flush_streaming(None);
    state.codex_loaded_threads.clear();
    state.codex_turns.clear();
    let expired: Vec<String> = state.codex_questions.keys().cloned().collect();
    for id in expired {
        expire_question(app, &mut state, &id);
    }
    state.codex_questions.clear();
    state.codex_requests.clear();
    mark_children_unknown(app, &mut state, None);
    end_active_runs(
        app,
        &mut state,
        None,
        "failed",
        Some("The Codex provider disconnected."),
        "error",
        false,
    );
    let status = status_payload(&state, Some("The Codex provider disconnected.".to_string()));
    events::emit(app, events::PROVIDER_STATUS, &status);
    drop(state);
    let _ = runtime.child.wait();
}

pub(super) fn mark_acp_down(app: &AppHandle, inner: &Arc<Mutex<AgentState>>, generation: u64) {
    let mut state = inner
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    let Some(mut runtime) = take_current(&mut state.acp, generation, |runtime| runtime.generation)
    else {
        return;
    };
    state.store.flush_streaming(None);
    state.acp_sessions.clear();
    state.acp_requests.clear();
    let expired: Vec<String> = state.acp_questions.keys().cloned().collect();
    for id in expired {
        expire_question(app, &mut state, &id);
    }
    state.acp_questions.clear();
    mark_children_unknown(app, &mut state, None);
    end_active_runs(
        app,
        &mut state,
        None,
        "failed",
        Some("The ACP provider disconnected."),
        "error",
        false,
    );
    let status = status_payload(&state, Some("The ACP provider disconnected.".to_string()));
    events::emit(app, events::PROVIDER_STATUS, &status);
    drop(state);
    let _ = runtime.child.wait();
}

pub(super) fn stop_provider(app: &AppHandle, manager: &AgentManager, processes: &ProcessManager) {
    let mut state = manager.lock();
    stop_event_threads(&mut state);
    state.store.flush_streaming(None);
    end_active_runs(
        app,
        &mut state,
        None,
        "stopped",
        Some("The provider was stopped while the chat was running."),
        "idle",
        false,
    );
    if let Some(server) = state.server.as_ref() {
        let api = opencode::Api::new(server.port, &server.password, &server.version);
        if !api.v2() {
            let _ = opencode::request(&api, "POST", "/instance/dispose", None, Some(json!({})));
        }
    }
    if let Some(mut server) = state.server.take() {
        server.stop(processes);
    }
    if let Some(mut runtime) = state.codex.take() {
        if let Some(managed) = runtime.managed_id {
            processes.stop(managed, Duration::from_millis(500));
        } else {
            let _ = runtime.child.kill();
        }
        let _ = runtime.child.wait();
    }
    state.codex_loaded_threads.clear();
    state.codex_turns.clear();
    if let Some(runtime) = state.acp.as_ref() {
        for stored in state.acp_questions.values() {
            if let Some(raw_id) = acp_custom_question(stored) {
                let _ = runtime
                    .client
                    .reply(raw_id, json!({ "outcome": "skip_interview" }));
            } else {
                let _ = runtime.client.reply(stored, json!({ "action": "cancel" }));
            }
        }
    }
    let expired: Vec<String> = state
        .codex_questions
        .keys()
        .chain(state.acp_questions.keys())
        .cloned()
        .collect();
    for id in expired {
        expire_question(app, &mut state, &id);
    }
    state.codex_requests.clear();
    state.codex_questions.clear();
    if let Some(mut runtime) = state.acp.take() {
        runtime.client.fail_pending();
        if let Some(managed) = runtime.managed_id {
            processes.stop(managed, Duration::from_millis(500));
        } else {
            let _ = runtime.child.kill();
        }
        let _ = runtime.child.wait();
    }
    state.acp_sessions.clear();
    state.acp_requests.clear();
    state.acp_questions.clear();
    mark_children_unknown(app, &mut state, None);
    let status = status_payload(&state, None);
    events::emit(app, events::PROVIDER_STATUS, &status);
}

pub(super) fn mark_provider_down(app: &AppHandle, inner: &Arc<Mutex<AgentState>>, port: u16) {
    let mut state = inner
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    if state.server.as_ref().map(|server| server.port) != Some(port) {
        return;
    }
    state.store.flush_streaming(None);
    end_active_runs(
        app,
        &mut state,
        None,
        "failed",
        Some("The OpenCode provider disconnected."),
        "error",
        false,
    );
    mark_children_unknown(app, &mut state, None);
    let status = status_payload(
        &state,
        Some("The OpenCode provider disconnected.".to_string()),
    );
    events::emit(app, events::PROVIDER_STATUS, &status);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn routes_acp_drivers() {
        for driver in ["claude", "cursor", "grok", "antigravity", "muse-code", "pi"] {
            assert!(is_acp_driver(driver), "{driver}");
        }
        for driver in ["opencode", "codex", "freepi", "freebuff"] {
            assert!(!is_acp_driver(driver), "{driver}");
        }
    }
}
