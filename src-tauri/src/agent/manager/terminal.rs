use super::*;

pub fn provider_kind(driver: &str) -> &'static str {
    if is_terminal_driver(driver) {
        "terminal"
    } else {
        "protocol"
    }
}

pub(super) fn is_terminal_driver(driver: &str) -> bool {
    matches!(driver, "freepi" | "freebuff")
}

pub(super) fn terminal_binary(driver: &str) -> Option<&'static str> {
    if !is_terminal_driver(driver) {
        return None;
    }
    catalog::recipe(driver).map(|recipe| recipe.binaries[0])
}

pub(super) fn detect_provider(
    recipe: &catalog::ProviderRecipe,
    binary_path: Option<&str>,
    finder: &dyn Fn(&str) -> Option<std::path::PathBuf>,
) -> catalog::Detection {
    catalog::detect(recipe, binary_path, crate::resolve_executable_path, finder)
}

pub(super) fn missing_provider_error(
    label: &str,
    binary_path: Option<&str>,
    detection: &catalog::Detection,
) -> String {
    if let Some(path) = binary_path.map(str::trim).filter(|path| !path.is_empty()) {
        if detection.launch.is_none() {
            return format!("Configured {label} binary was not found: {path}");
        }
    }
    if detection.launch.is_some() {
        let binaries = detection
            .missing
            .iter()
            .map(|binary| format!("`{binary}`"))
            .collect::<Vec<_>>()
            .join(", ");
        return format!(
            "{label} needs {binaries}, which was not found. Install it, then try again."
        );
    }
    let binary = detection
        .missing
        .first()
        .map(String::as_str)
        .unwrap_or(label);
    format!(
        "{binary} was not found. Install {label}, or set its binary path in the provider instance."
    )
}

pub(super) fn terminal_launch_args(driver: &str, resume: bool) -> Vec<&'static str> {
    if resume && is_terminal_driver(driver) {
        vec!["--continue"]
    } else {
        Vec::new()
    }
}

pub(super) fn shell_quote_unix(value: &str) -> String {
    format!("'{}'", value.replace('\'', "'\\''"))
}

pub(super) fn shell_quote(value: &str) -> String {
    if cfg!(target_os = "windows") {
        format!("\"{value}\"")
    } else {
        shell_quote_unix(value)
    }
}

pub(super) fn terminal_command(binary: &str, args: &[&str]) -> String {
    let mut command = shell_quote(binary);
    for arg in args {
        command.push(' ');
        command.push_str(arg);
    }
    command
}

pub(super) fn provider_is_terminal(state: &AgentState, provider_id: &str) -> bool {
    state
        .providers
        .iter()
        .find(|provider| provider.id == provider_id)
        .map(|provider| is_terminal_driver(&provider.driver))
        .unwrap_or(false)
}

pub(super) fn terminal_start_error(provider: &AgentProviderInstance) -> Option<String> {
    is_terminal_driver(&provider.driver).then(|| {
        format!(
            "{} runs in the chat terminal and has no background provider.",
            provider.label
        )
    })
}

pub(super) fn terminal_switch_error(
    has_items: bool,
    from: Option<&AgentProviderInstance>,
    to: &AgentProviderInstance,
) -> Option<String> {
    if !has_items {
        return None;
    }
    let from_terminal = from
        .map(|provider| is_terminal_driver(&provider.driver))
        .unwrap_or(false);
    if !from_terminal && !is_terminal_driver(&to.driver) {
        return None;
    }
    Some(format!("Start a new chat to use {}.", to.label))
}

pub(super) fn resolve_start_provider(
    state: &AgentState,
    requested: Option<&str>,
) -> Result<AgentProviderInstance, String> {
    let provider = match requested {
        Some(id) => state.providers.iter().find(|provider| provider.id == id),
        None => state
            .providers
            .iter()
            .find(|provider| !is_terminal_driver(&provider.driver)),
    }
    .cloned()
    .ok_or_else(|| "Provider instance not found.".to_string())?;
    if let Some(error) = terminal_start_error(&provider) {
        return Err(error);
    }
    Ok(provider)
}

#[derive(serde::Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct AgentTerminalLaunch {
    pub session_id: String,
    pub cwd: String,
    pub command: String,
    pub resumed: bool,
}

pub(super) fn terminal_session_id(state: &AgentState, thread_id: &str) -> String {
    match state.terminal_generations.get(thread_id) {
        Some(generation) if *generation > 0 => format!("agent-terminal:{thread_id}:{generation}"),
        _ => format!("agent-terminal:{thread_id}"),
    }
}

#[tauri::command]
pub fn agent_terminal_session(
    state: State<'_, AgentManager>,
    thread_id: String,
    advance: Option<bool>,
) -> String {
    let mut state = state.lock();
    if advance.unwrap_or(false) {
        *state
            .terminal_generations
            .entry(thread_id.clone())
            .or_insert(0) += 1;
    }
    terminal_session_id(&state, &thread_id)
}

pub(super) fn record_terminal_start(
    state: &mut AgentState,
    thread_id: &str,
    label: &str,
) -> Result<(AgentThread, AgentItem), String> {
    let index = thread_index(state, thread_id).ok_or_else(|| "Chat not found.".to_string())?;
    let now = iso_now();
    let item = AgentItem {
        id: new_id("info"),
        run_id: String::new(),
        kind: "info".to_string(),
        text: Some(format!("Started {label} in the terminal.")),
        reasoning: None,
        name: None,
        input: None,
        output: None,
        status: None,
        message: None,
        subagent_id: None,
        created_at: now.clone(),
    };
    state
        .store
        .append_record(thread_id, &AgentRecord::Item { item: item.clone() })?;
    state
        .items
        .entry(thread_id.to_string())
        .or_default()
        .push(item.clone());
    if state.threads[index].title == "New chat" {
        state.threads[index].title = format!("{label} session");
    }
    state.threads[index].updated_at = now;
    save_threads(state)?;
    Ok((state.threads[index].clone(), item))
}

#[tauri::command(async)]
pub async fn agent_terminal_launch(
    app: AppHandle,
    state: State<'_, AgentManager>,
    thread_id: String,
    fresh: Option<bool>,
) -> Result<AgentTerminalLaunch, String> {
    let (provider, cwd, resumed, session_id) = {
        let mut state = state.lock();
        let index =
            thread_index(&state, &thread_id).ok_or_else(|| "Chat not found.".to_string())?;
        let thread = state.threads[index].clone();
        if thread.archived_at.is_some() {
            return Err("Unarchive this chat before opening its terminal.".to_string());
        }
        if !project_trusted(&state, &thread.project_id) {
            return Err("Grant trust to this project before starting a terminal.".to_string());
        }
        let provider = provider_for_thread(&state, &thread)
            .cloned()
            .ok_or_else(|| "Provider instance not found.".to_string())?;
        if !is_terminal_driver(&provider.driver) {
            return Err(format!("{} does not run in a terminal.", provider.label));
        }
        let cwd = thread_working_path(&state, &thread).ok_or_else(|| {
            if thread.worktree_path.is_some() {
                "This chat's worktree folder is missing.".to_string()
            } else {
                "Project not found.".to_string()
            }
        })?;
        ensure_thread_loaded(&mut state, &thread_id);
        let resumed = thread_has_messages(&state, &thread_id);
        let session_id = terminal_session_id(&state, &thread_id);
        (provider, cwd, resumed, session_id)
    };
    let recipe = terminal_binary(&provider.driver)
        .and_then(|_| catalog::recipe(&provider.driver))
        .ok_or_else(|| format!("{} does not run in a terminal.", provider.label))?;
    let finder = crate::executable_finder();
    let detection = detect_provider(recipe, provider.binary_path.as_deref(), &finder);
    let binary = match detection.launch.as_ref() {
        Some(launch) if detection.missing.is_empty() => catalog::launch_path(launch).to_path_buf(),
        _ => {
            return Err(missing_provider_error(
                &provider.label,
                provider.binary_path.as_deref(),
                &detection,
            ))
        }
    };
    let args = terminal_launch_args(&provider.driver, resumed && !fresh.unwrap_or(false));
    let command = terminal_command(&binary.to_string_lossy(), &args);
    if !resumed {
        let mut state = state.lock();
        if !thread_has_messages(&state, &thread_id) {
            let (thread, item) = record_terminal_start(&mut state, &thread_id, &provider.label)?;
            drop(state);
            events::emit(&app, events::THREAD_UPDATED, &thread);
            events::emit(&app, events::ITEM_UPDATED, &item);
        }
    }
    Ok(AgentTerminalLaunch {
        session_id,
        cwd,
        command,
        resumed,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::agent::manager::test_support::*;

    #[test]
    fn seeds_terminal_providers_once() {
        let mut providers = Vec::new();
        seed_providers(&mut providers);
        seed_providers(&mut providers);
        for driver in ["freepi", "freebuff"] {
            let matches: Vec<_> = providers
                .iter()
                .filter(|provider| provider.driver == driver)
                .collect();
            assert_eq!(matches.len(), 1, "{driver}");
            assert_eq!(matches[0].kind, "terminal");
        }
        assert_eq!(
            providers
                .iter()
                .find(|provider| provider.driver == "codex")
                .unwrap()
                .kind,
            "protocol"
        );
        let mut stale = vec![AgentProviderInstance {
            kind: "terminal".into(),
            ..providers[0].clone()
        }];
        seed_providers(&mut stale);
        assert_eq!(stale[0].kind, "protocol");
    }

    #[test]
    fn maps_provider_kinds() {
        assert_eq!(provider_kind("freepi"), "terminal");
        assert_eq!(provider_kind("freebuff"), "terminal");
        for driver in ["opencode", "codex", "claude", "pi"] {
            assert_eq!(provider_kind(driver), "protocol", "{driver}");
        }
        assert_eq!(terminal_binary("freepi"), Some("free-pi-cli"));
        assert_eq!(terminal_binary("freebuff"), Some("freebuff"));
        assert_eq!(terminal_binary("pi"), None);
    }

    #[test]
    fn refuses_to_start_terminal_providers() {
        let (mut state, root) = terminal_test_state("start");
        state.active_provider = Some("codex-default".into());
        let error = resolve_start_provider(&state, Some("freepi-default")).unwrap_err();
        assert!(
            error.starts_with("FreePi runs in the chat terminal"),
            "{error}"
        );
        assert!(resolve_start_provider(&state, Some("freebuff-default")).is_err());
        assert_eq!(state.active_provider.as_deref(), Some("codex-default"));
        assert_eq!(
            resolve_start_provider(&state, None).unwrap().driver,
            "opencode"
        );
        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn limits_terminal_provider_switches() {
        let (state, root) = terminal_test_state("switch");
        let freepi = provider(&state, "freepi-default");
        let freebuff = provider(&state, "freebuff-default");
        let codex = provider(&state, "codex-default");
        let claude = provider(&state, "claude-default");
        assert!(terminal_switch_error(false, Some(&codex), &freepi).is_none());
        assert!(terminal_switch_error(false, Some(&freepi), &codex).is_none());
        assert_eq!(
            terminal_switch_error(true, Some(&codex), &freepi).as_deref(),
            Some("Start a new chat to use FreePi.")
        );
        assert_eq!(
            terminal_switch_error(true, Some(&freepi), &codex).as_deref(),
            Some("Start a new chat to use Codex.")
        );
        assert!(terminal_switch_error(true, Some(&freepi), &freebuff).is_some());
        assert!(terminal_switch_error(true, Some(&codex), &claude).is_none());
        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn quotes_terminal_binaries_for_unix_shells() {
        assert_eq!(
            shell_quote_unix("/usr/bin/free-pi-cli"),
            "'/usr/bin/free-pi-cli'"
        );
        assert_eq!(
            shell_quote_unix("/home/me/my tools/it's/freebuff"),
            "'/home/me/my tools/it'\\''s/freebuff'"
        );
    }

    #[test]
    fn advances_terminal_session_ids() {
        let (mut state, root) = terminal_test_state("session");
        assert_eq!(
            terminal_session_id(&state, "thread-1"),
            "agent-terminal:thread-1"
        );
        state.terminal_generations.insert("thread-1".into(), 2);
        assert_eq!(
            terminal_session_id(&state, "thread-1"),
            "agent-terminal:thread-1:2"
        );
        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn builds_terminal_launch_arguments() {
        for driver in ["freepi", "freebuff"] {
            assert!(terminal_launch_args(driver, false).is_empty(), "{driver}");
            assert_eq!(terminal_launch_args(driver, true), vec!["--continue"]);
        }
        assert!(terminal_launch_args("codex", true).is_empty());
        if !cfg!(target_os = "windows") {
            assert_eq!(
                terminal_command("/opt/free pi", &["--continue"]),
                "'/opt/free pi' --continue"
            );
        }
    }

    #[test]
    fn terminal_start_survives_reload() {
        let (mut state, root) = terminal_test_state("reload");
        state.items.insert("thread-1".into(), Vec::new());
        state.loaded_threads.insert("thread-1".into());
        let (thread, item) = record_terminal_start(&mut state, "thread-1", "FreePi").unwrap();
        assert_eq!(thread.title, "FreePi session");
        assert_eq!(item.kind, "info");
        assert!(thread_has_messages(&state, "thread-1"));

        let store = AgentStore::new(root.clone()).unwrap();
        let threads = store
            .load_index::<ThreadsIndex>("threads.json")
            .unwrap()
            .unwrap()
            .threads;
        assert_eq!(threads[0].title, "FreePi session");
        let mut reloaded = AgentState::new(store, Vec::new(), Vec::new(), threads, Vec::new());
        ensure_thread_loaded(&mut reloaded, "thread-1");
        assert!(thread_has_messages(&reloaded, "thread-1"));
        assert_eq!(reloaded.items["thread-1"][0].id, item.id);
        let _ = fs::remove_dir_all(root);
    }
}
