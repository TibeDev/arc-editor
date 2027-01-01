use super::*;

fn preferred_fresh_mode(value: &str) -> String {
    match value {
        "off" | "manual" | "auto" => value.to_string(),
        _ => "manual".to_string(),
    }
}

pub(super) fn normalize_efficiency_prefs(mut prefs: AgentEfficiencyPrefs) -> AgentEfficiencyPrefs {
    prefs.fresh_mode = preferred_fresh_mode(&prefs.fresh_mode);
    prefs.fresh_threshold = prefs.fresh_threshold.clamp(50, 95);
    prefs.fresh_cap = prefs.fresh_cap.clamp(1, 20);
    prefs.output_compressor = match prefs.output_compressor.as_str() {
        "rtk" | "downshift" | "sift" => prefs.output_compressor,
        _ => String::new(),
    };
    prefs
        .tools
        .retain(|tool| crate::managed_tools::is_curated_tool(tool));
    prefs.tools.sort();
    prefs.tools.dedup();
    prefs.side_task_model = prefs.side_task_model.trim().chars().take(300).collect();
    prefs
}

pub(super) fn fresh_policy(state: &AgentState, thread: &AgentThread) -> (String, u8, u32) {
    let mode = thread
        .fresh_mode_override
        .clone()
        .filter(|mode| matches!(mode.as_str(), "off" | "manual" | "auto"))
        .unwrap_or_else(|| state.efficiency.fresh_mode.clone());
    let threshold = thread
        .fresh_threshold_override
        .filter(|value| (50..=95).contains(value))
        .unwrap_or(state.efficiency.fresh_threshold);
    (mode, threshold, state.efficiency.fresh_cap)
}

pub(super) fn context_ratio_reached(usage: Option<&AgentContextUsage>, threshold: u8) -> bool {
    usage.is_some_and(|usage| {
        usage.size.is_some_and(|size| {
            size > 0 && usage.used.saturating_mul(100) >= size.saturating_mul(u64::from(threshold))
        })
    })
}

pub(super) fn thread_policy_update(
    state: &mut AgentState,
    thread_id: &str,
    fresh_mode_override: Option<String>,
    fresh_threshold_override: Option<u8>,
) -> Result<AgentThread, String> {
    let index = thread_index(state, thread_id).ok_or_else(|| "Chat not found.".to_string())?;
    if let Some(mode) = fresh_mode_override.as_deref() {
        if !matches!(mode, "off" | "manual" | "auto") {
            return Err("Fresh mode must be off, manual, or auto.".to_string());
        }
    }
    if let Some(threshold) = fresh_threshold_override {
        if !(50..=95).contains(&threshold) {
            return Err("Fresh threshold must be between 50 and 95.".to_string());
        }
    }
    state.threads[index].fresh_mode_override = fresh_mode_override;
    state.threads[index].fresh_threshold_override = fresh_threshold_override;
    state.threads[index].updated_at = iso_now();
    let thread = state.threads[index].clone();
    save_threads(state)?;
    Ok(thread)
}

#[tauri::command]
pub fn agent_efficiency_prefs_get(state: State<'_, AgentManager>) -> AgentEfficiencyPrefs {
    state.lock().efficiency.clone()
}

#[tauri::command]
pub fn agent_efficiency_prefs_set(
    app: AppHandle,
    state: State<'_, AgentManager>,
    prefs: AgentEfficiencyPrefs,
) -> AgentEfficiencyPrefs {
    let prefs = normalize_efficiency_prefs(prefs);
    {
        let mut locked = state.lock();
        locked.efficiency = prefs.clone();
    }
    crate::managed_tools::set_enabled_tools(prefs.tools.clone());
    crate::managed_tools::set_auto_update(prefs.tool_auto_update);
    events::emit(&app, events::NOTICE, json!({ "kind": "agent-efficiency" }));
    prefs
}

#[tauri::command]
pub async fn agent_thread_policy_set(
    app: AppHandle,
    state: State<'_, AgentManager>,
    thread_id: String,
    fresh_mode_override: Option<String>,
    fresh_threshold_override: Option<u8>,
) -> Result<AgentThread, String> {
    let thread = {
        let mut locked = state.lock();
        thread_policy_update(
            &mut locked,
            &thread_id,
            fresh_mode_override,
            fresh_threshold_override,
        )?
    };
    events::emit(&app, events::THREAD_UPDATED, &thread);
    Ok(thread)
}

#[tauri::command]
pub fn agent_workspace_focus_get(state: State<'_, AgentManager>) -> Option<WorkspaceFocus> {
    state.lock().workspace_focus.clone()
}

#[tauri::command]
pub fn agent_workspace_focus_set(
    state: State<'_, AgentManager>,
    focus: Option<WorkspaceFocus>,
) -> Result<(), String> {
    let normalized = focus.map(|mut focus| {
        focus.file_path = focus
            .file_path
            .map(|path| path.trim().chars().take(4096).collect::<String>())
            .filter(|path| !path.is_empty());
        focus.git_root = focus
            .git_root
            .map(|path| path.trim().chars().take(4096).collect::<String>())
            .filter(|path| !path.is_empty());
        focus.selection_text = focus
            .selection_text
            .map(|text| text.chars().take(2048).collect::<String>());
        focus
    });
    state.lock().workspace_focus = normalized;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::agent::manager::test_support::terminal_test_state;

    #[test]
    fn normalizes_efficiency_prefs_and_bounds() {
        let prefs = normalize_efficiency_prefs(AgentEfficiencyPrefs {
            fresh_mode: "bad".into(),
            fresh_threshold: 10,
            fresh_cap: 100,
            output_compressor: "other".into(),
            tools: vec!["ripgrep".into(), "unknown".into(), "ripgrep".into()],
            side_task_model: "  openai/gpt  ".into(),
            ..AgentEfficiencyPrefs::default()
        });
        assert_eq!(prefs.fresh_mode, "manual");
        assert_eq!(prefs.fresh_threshold, 50);
        assert_eq!(prefs.fresh_cap, 20);
        assert_eq!(prefs.output_compressor, "");
        assert_eq!(prefs.tools, vec!["ripgrep".to_string()]);
        assert_eq!(prefs.side_task_model, "openai/gpt");
    }

    #[test]
    fn policy_overrides_and_threshold_checks() {
        let (mut state, root) = terminal_test_state("efficiency-policy");
        let thread =
            thread_policy_update(&mut state, "thread-1", Some("auto".into()), Some(75)).unwrap();
        assert_eq!(thread.fresh_mode_override.as_deref(), Some("auto"));
        assert_eq!(thread.fresh_threshold_override, Some(75));
        assert!(thread_policy_update(&mut state, "thread-1", Some("bogus".into()), None).is_err());
        assert!(thread_policy_update(&mut state, "thread-1", None, Some(20)).is_err());
        let usage = AgentContextUsage {
            used: 800,
            size: Some(1000),
        };
        assert!(context_ratio_reached(Some(&usage), 80));
        assert!(!context_ratio_reached(Some(&usage), 90));
        assert!(!context_ratio_reached(None, 80));
        assert_eq!(fresh_policy(&state, &thread), ("auto".to_string(), 75, 5));
        let _ = std::fs::remove_dir_all(root);
    }
}

#[tauri::command]
pub fn agent_tools_status(state: State<'_, AgentManager>) -> Vec<crate::managed_tools::ToolStatus> {
    let root = crate::managed_tools::root_dir().unwrap_or_default();
    let enabled = state.lock().efficiency.tools.clone();
    crate::managed_tools::statuses(&root, &enabled)
}

#[tauri::command]
pub fn agent_tool_set_enabled(
    app: AppHandle,
    state: State<'_, AgentManager>,
    tool_id: String,
    enabled: bool,
) -> Result<Vec<crate::managed_tools::ToolStatus>, String> {
    if !crate::managed_tools::is_curated_tool(&tool_id) {
        return Err("Unknown tool.".to_string());
    }
    let (tools, root) = {
        let mut locked = state.lock();
        if enabled {
            if !locked.efficiency.tools.contains(&tool_id) {
                locked.efficiency.tools.push(tool_id.clone());
            }
        } else {
            locked.efficiency.tools.retain(|tool| tool != &tool_id);
        }
        locked.efficiency.tools.sort();
        (
            locked.efficiency.tools.clone(),
            crate::managed_tools::root_dir().unwrap_or_default(),
        )
    };
    crate::managed_tools::set_enabled_tools(tools.clone());
    events::emit(&app, events::NOTICE, json!({ "kind": "agent-tools" }));
    Ok(crate::managed_tools::statuses(&root, &tools))
}

fn tool_root_or_error() -> Result<std::path::PathBuf, String> {
    crate::managed_tools::root_dir().ok_or_else(|| "The tools folder is not ready.".to_string())
}

#[tauri::command(async)]
pub async fn agent_tool_install(
    tool_id: String,
) -> Result<crate::managed_tools::ToolStatus, String> {
    tauri::async_runtime::spawn_blocking(move || {
        crate::managed_tools::install(&tool_root_or_error()?, &tool_id)
    })
    .await
    .map_err(|error| error.to_string())?
}

#[tauri::command(async)]
pub async fn agent_tool_update(
    tool_id: String,
) -> Result<crate::managed_tools::ToolStatus, String> {
    tauri::async_runtime::spawn_blocking(move || {
        crate::managed_tools::update(&tool_root_or_error()?, &tool_id)
    })
    .await
    .map_err(|error| error.to_string())?
}

#[tauri::command(async)]
pub async fn agent_tool_rollback(
    tool_id: String,
) -> Result<crate::managed_tools::ToolStatus, String> {
    tauri::async_runtime::spawn_blocking(move || {
        crate::managed_tools::rollback(&tool_root_or_error()?, &tool_id)
    })
    .await
    .map_err(|error| error.to_string())?
}

#[tauri::command(async)]
pub async fn agent_tool_uninstall(
    tool_id: String,
) -> Result<crate::managed_tools::ToolStatus, String> {
    tauri::async_runtime::spawn_blocking(move || {
        crate::managed_tools::uninstall(&tool_root_or_error()?, &tool_id)
    })
    .await
    .map_err(|error| error.to_string())?
}
