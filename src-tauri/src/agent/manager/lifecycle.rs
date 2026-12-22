use super::*;

pub(super) fn provider_status(state: &AgentState) -> ProviderStatus {
    let active_id = state
        .runtime
        .as_ref()
        .map(|runtime| runtime.provider_id().to_string())
        .or_else(|| state.providers.first().map(|provider| provider.id.clone()))
        .unwrap_or_default();
    let driver = state
        .providers
        .iter()
        .find(|provider| provider.id == active_id)
        .map(|provider| provider.driver.as_str().to_string())
        .unwrap_or_else(|| Driver::OpenCode.as_str().to_string());
    let (running, version, binary, started_at) = match state.runtime.as_ref() {
        Some(runtime) => {
            let common = runtime.common();
            (
                true,
                Some(common.version.clone()),
                Some(common.binary.clone()),
                Some(common.started_at.clone()),
            )
        }
        None => (false, None, None, None),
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
            .filter(|run| active_run(run.status))
            .count(),
        started_at,
    }
}

pub(super) fn status_payload(state: &AgentState, error: Option<String>) -> ProviderStatus {
    let mut status = provider_status(state);
    status.error = error;
    status
}

pub(crate) fn local_agent_provider_list(manager: &AgentManager) -> Vec<AgentProviderInstance> {
    let state = manager;

    state
        .lock()
        .providers
        .iter()
        .cloned()
        .map(|mut provider| {
            provider.kind = provider.driver.kind().to_string();
            provider
        })
        .collect()
}

pub fn agent_provider_list(state: State<'_, AgentManager>) -> Vec<AgentProviderInstance> {
    local_agent_provider_list(&state)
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

pub(crate) async fn local_agent_provider_detect(
    _manager: &AgentManager,
    app: &AppHandle,
    refresh: Option<bool>,
) -> Result<Vec<catalog::Availability>, String> {
    let app = app.clone();

    let refresh = refresh.unwrap_or(false);
    tauri::async_runtime::spawn_blocking(move || {
        detect_providers(&app.state::<AgentManager>(), refresh)
    })
    .await
    .map_err(|error| error.to_string())
}

pub async fn agent_provider_detect(
    app: AppHandle,
    refresh: Option<bool>,
) -> Result<Vec<catalog::Availability>, String> {
    local_agent_provider_detect(&app.state::<AgentManager>(), &app, refresh).await
}

pub(crate) fn local_agent_provider_status(manager: &AgentManager) -> ProviderStatus {
    let state = manager;

    provider_status(&state.lock())
}

pub fn agent_provider_status(state: State<'_, AgentManager>) -> ProviderStatus {
    local_agent_provider_status(&state)
}

pub(crate) async fn local_agent_provider_start(
    _manager: &AgentManager,
    app: &AppHandle,
    provider_instance_id: Option<String>,
) -> Result<ProviderStatus, String> {
    let app = app.clone();

    blocking(move || {
        let state = app.state::<AgentManager>();
        let processes = app.state::<ProcessManager>();
        let _guard = state.provider_lock.lock_or_recover();
        start_provider(&app, &state, &processes, provider_instance_id.as_deref())
    })
    .await
}

pub async fn agent_provider_start(
    app: AppHandle,
    provider_instance_id: Option<String>,
) -> Result<ProviderStatus, String> {
    local_agent_provider_start(&app.state::<AgentManager>(), &app, provider_instance_id).await
}

pub(crate) async fn local_agent_provider_stop(
    app: &AppHandle,
    manager: &AgentManager,
    processes: &ProcessManager,
) -> Result<ProviderStatus, String> {
    let app = app.clone();
    let state = manager;

    let _guard = state.provider_lock.lock_or_recover();
    stop_provider(&app, state, processes);
    Ok(status_payload(&state.lock(), None))
}

pub async fn agent_provider_stop(
    app: AppHandle,
    state: State<'_, AgentManager>,
    processes: State<'_, ProcessManager>,
) -> Result<ProviderStatus, String> {
    local_agent_provider_stop(&app, &state, &processes).await
}

pub(crate) async fn local_agent_provider_restart(
    _manager: &AgentManager,
    app: &AppHandle,
    provider_instance_id: Option<String>,
) -> Result<ProviderStatus, String> {
    let app = app.clone();

    blocking(move || {
        let state = app.state::<AgentManager>();
        let processes = app.state::<ProcessManager>();
        let _guard = state.provider_lock.lock_or_recover();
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

pub async fn agent_provider_restart(
    app: AppHandle,
    provider_instance_id: Option<String>,
) -> Result<ProviderStatus, String> {
    local_agent_provider_restart(&app.state::<AgentManager>(), &app, provider_instance_id).await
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
            .runtime
            .as_ref()
            .filter(|runtime| runtime.provider_id() == provider.id)
            .and_then(|runtime| runtime.opencode_api())
    };
    if let Some(api) = running_api {
        if opencode::health(&api).is_ok() {
            let state = manager.lock();
            if state
                .runtime
                .as_ref()
                .and_then(|runtime| runtime.opencode_api())
                .is_some_and(|current| current.port == api.port)
            {
                return Ok(provider_status(&state));
            }
        }
    }
    let provider = {
        let state = manager.lock();
        let provider = resolve_start_provider(&state, requested)?;
        if state
            .runtime
            .as_ref()
            .is_some_and(|runtime| runtime.provider_id() == provider.id)
        {
            if let Some(ProviderRuntime::Codex(_) | ProviderRuntime::Acp(_)) =
                state.runtime.as_ref()
            {
                return Ok(provider_status(&state));
            }
        }
        provider
    };
    stop_provider(app, manager, processes);
    if provider.driver == Driver::Codex {
        return start_codex_provider(app, manager, processes, &provider);
    }
    if provider.driver.is_acp() {
        return start_acp_provider(app, manager, processes, &provider);
    }
    start_opencode_provider(app, manager, processes, &provider)
}

pub(super) fn mark_codex_down(app: &AppHandle, inner: &Arc<Mutex<AgentState>>, generation: u64) {
    let mut state = inner.lock_or_recover();
    let runtime = match state.runtime.take() {
        Some(runtime) if runtime.generation() == generation => runtime,
        Some(runtime) => {
            state.runtime = Some(runtime);
            return;
        }
        None => return,
    };
    let ProviderRuntime::Codex(mut runtime) = runtime else {
        state.runtime = Some(runtime);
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
        RunStatus::Failed,
        Some("The Codex provider disconnected."),
        UiStatus::Error,
        false,
    );
    let status = status_payload(&state, Some("The Codex provider disconnected.".to_string()));
    events::emit(app, events::PROVIDER_STATUS, &status);
    drop(state);
    let _ = runtime.child.wait();
}

pub(super) fn mark_acp_down(app: &AppHandle, inner: &Arc<Mutex<AgentState>>, generation: u64) {
    let mut state = inner.lock_or_recover();
    let runtime = match state.runtime.take() {
        Some(runtime) if runtime.generation() == generation => runtime,
        Some(runtime) => {
            state.runtime = Some(runtime);
            return;
        }
        None => return,
    };
    let ProviderRuntime::Acp(mut runtime) = runtime else {
        state.runtime = Some(runtime);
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
        RunStatus::Failed,
        Some("The ACP provider disconnected."),
        UiStatus::Error,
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
        RunStatus::Stopped,
        Some("The provider was stopped while the chat was running."),
        UiStatus::Idle,
        false,
    );
    if let Some(api) = state
        .runtime
        .as_ref()
        .and_then(|runtime| runtime.opencode_api())
    {
        if !api.v2() {
            let _ = opencode::request(&api, "POST", "/instance/dispose", None, Some(json!({})));
        }
    }
    let runtime = state.runtime.take();
    if let Some(ProviderRuntime::Acp(runtime)) = runtime.as_ref() {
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
    state.codex_loaded_threads.clear();
    state.codex_turns.clear();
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
    state.acp_sessions.clear();
    state.acp_requests.clear();
    state.acp_questions.clear();
    mark_children_unknown(app, &mut state, None);
    let status = status_payload(&state, None);
    events::emit(app, events::PROVIDER_STATUS, &status);
    drop(state);
    if let Some(runtime) = runtime {
        runtime.shutdown(processes);
    }
}

pub(super) fn mark_provider_down(app: &AppHandle, inner: &Arc<Mutex<AgentState>>, port: u16) {
    let mut state = inner.lock_or_recover();
    let runtime = match state.runtime.take() {
        Some(runtime) if runtime.opencode_api().is_some_and(|api| api.port == port) => runtime,
        Some(runtime) => {
            state.runtime = Some(runtime);
            return;
        }
        None => return,
    };
    state.store.flush_streaming(None);
    end_active_runs(
        app,
        &mut state,
        None,
        RunStatus::Failed,
        Some("The OpenCode provider disconnected."),
        UiStatus::Error,
        false,
    );
    mark_children_unknown(app, &mut state, None);
    let status = status_payload(
        &state,
        Some("The OpenCode provider disconnected.".to_string()),
    );
    events::emit(app, events::PROVIDER_STATUS, &status);
    drop(state);
    let processes = app.state::<ProcessManager>();
    runtime.shutdown(&processes);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn routes_acp_drivers() {
        for driver in [
            Driver::Claude,
            Driver::Cursor,
            Driver::Grok,
            Driver::Antigravity,
            Driver::MuseCode,
            Driver::Pi,
        ] {
            assert!(driver.is_acp(), "{driver}");
        }
        for driver in [
            Driver::OpenCode,
            Driver::Codex,
            Driver::FreePi,
            Driver::FreeBuff,
        ] {
            assert!(!driver.is_acp(), "{driver}");
        }
    }
}
