use super::*;

const SORT_STEP: f64 = 1024.0;

fn folder_name(name: &str) -> Result<String, String> {
    let trimmed = name.trim();
    if trimmed.is_empty() {
        return Err("A folder name is required.".to_string());
    }
    Ok(trimmed.chars().take(120).collect())
}

fn emit_sidebar_changed(app: &AppHandle, project_id: &str) {
    events::emit(
        app,
        events::SIDEBAR_CHANGED,
        json!({ "projectId": project_id }),
    );
}

fn create_folder(
    state: &mut AgentState,
    project_id: &str,
    name: &str,
) -> Result<AgentFolder, String> {
    let name = folder_name(name)?;
    if !state
        .projects
        .iter()
        .any(|project| project.id == project_id)
    {
        return Err("Project not found.".to_string());
    }
    let now = iso_now();
    let folder = AgentFolder {
        id: new_id("folder"),
        project_id: project_id.to_string(),
        name,
        sort_order: next_sort_order(state, project_id, None),
        created_at: now.clone(),
        updated_at: now,
    };
    state.folders.push(folder.clone());
    Ok(folder)
}

fn rename_folder(
    state: &mut AgentState,
    folder_id: &str,
    name: &str,
) -> Result<AgentFolder, String> {
    let name = folder_name(name)?;
    let folder = state
        .folders
        .iter_mut()
        .find(|folder| folder.id == folder_id)
        .ok_or_else(|| "Folder not found.".to_string())?;
    folder.name = name;
    folder.updated_at = iso_now();
    Ok(folder.clone())
}

fn delete_folder(state: &mut AgentState, folder_id: &str) -> Result<String, String> {
    let index = state
        .folders
        .iter()
        .position(|folder| folder.id == folder_id)
        .ok_or_else(|| "Folder not found.".to_string())?;
    let folder = state.folders.remove(index);
    for thread in state
        .threads
        .iter_mut()
        .filter(|thread| thread.folder_id.as_deref() == Some(folder.id.as_str()))
    {
        thread.folder_id = None;
    }
    Ok(folder.project_id)
}

fn apply_sidebar_order(
    state: &mut AgentState,
    project_id: &str,
    entries: &[AgentSidebarEntry],
) -> Result<(), String> {
    if !state
        .projects
        .iter()
        .any(|project| project.id == project_id)
    {
        return Err("Project not found.".to_string());
    }
    let folder_ids: HashSet<&str> = state
        .folders
        .iter()
        .filter(|folder| folder.project_id == project_id)
        .map(|folder| folder.id.as_str())
        .collect();
    let thread_ids: HashSet<&str> = state
        .threads
        .iter()
        .filter(|thread| thread.project_id == project_id)
        .map(|thread| thread.id.as_str())
        .collect();
    let mut seen_folders = HashSet::new();
    for entry in entries {
        match entry.kind.as_str() {
            "folder" => {
                if !folder_ids.contains(entry.id.as_str()) {
                    return Err(
                        "A folder in the sidebar order is not part of this project.".to_string()
                    );
                }
                if entry.folder_id.is_some() {
                    return Err("Folders cannot be nested.".to_string());
                }
                if !seen_folders.insert(entry.id.as_str()) {
                    return Err("A folder is listed twice in the sidebar order.".to_string());
                }
            }
            "thread" => {
                if !thread_ids.contains(entry.id.as_str()) {
                    return Err(
                        "A chat in the sidebar order is not part of this project.".to_string()
                    );
                }
                if let Some(folder_id) = entry.folder_id.as_deref() {
                    if !folder_ids.contains(folder_id) {
                        return Err(
                            "A chat in the sidebar order names a folder that is not part of this project."
                                .to_string(),
                        );
                    }
                }
            }
            other => return Err(format!("Unknown sidebar entry kind: {other}")),
        }
    }
    let mut root_counter = 0usize;
    let mut folder_counters: HashMap<&str, usize> = HashMap::new();
    for entry in entries {
        let order = match entry.kind.as_str() {
            "folder" => {
                let order = root_counter as f64 * SORT_STEP;
                root_counter += 1;
                if let Some(folder) = state
                    .folders
                    .iter_mut()
                    .find(|folder| folder.id == entry.id)
                {
                    folder.sort_order = order;
                }
                order
            }
            _ => match entry.folder_id.as_deref() {
                Some(folder_id) => {
                    let counter = folder_counters.entry(folder_id).or_insert(0);
                    let order = *counter as f64 * SORT_STEP;
                    *counter += 1;
                    order
                }
                None => {
                    let order = root_counter as f64 * SORT_STEP;
                    root_counter += 1;
                    order
                }
            },
        };
        if entry.kind == "thread" {
            if let Some(thread) = state
                .threads
                .iter_mut()
                .find(|thread| thread.id == entry.id)
            {
                thread.folder_id = entry.folder_id.clone();
                thread.sort_order = order;
            }
        }
    }
    Ok(())
}

pub(crate) fn local_agent_folder_list(
    manager: &AgentManager,
    project_id: Option<String>,
) -> Vec<AgentFolder> {
    let state = manager.lock();
    let mut folders: Vec<AgentFolder> = state
        .folders
        .iter()
        .filter(|folder| {
            project_id
                .as_ref()
                .map(|id| folder.project_id == *id)
                .unwrap_or(true)
        })
        .cloned()
        .collect();
    folders.sort_by(|a, b| {
        a.sort_order
            .total_cmp(&b.sort_order)
            .then_with(|| b.updated_at.cmp(&a.updated_at))
    });
    folders
}

pub fn agent_folder_list(
    state: State<'_, AgentManager>,
    project_id: Option<String>,
) -> Vec<AgentFolder> {
    local_agent_folder_list(&state, project_id)
}

pub(crate) fn local_agent_folder_create(
    app: &AppHandle,
    manager: &AgentManager,
    project_id: String,
    name: String,
) -> Result<AgentFolder, String> {
    let mut state = manager.lock();
    let folder = create_folder(&mut state, &project_id, &name)?;
    save_folders(&state)?;
    emit_sidebar_changed(app, &project_id);
    Ok(folder)
}

pub fn agent_folder_create(
    app: AppHandle,
    state: State<'_, AgentManager>,
    project_id: String,
    name: String,
) -> Result<AgentFolder, String> {
    local_agent_folder_create(&app, &state, project_id, name)
}

pub(crate) fn local_agent_folder_rename(
    app: &AppHandle,
    manager: &AgentManager,
    folder_id: String,
    name: String,
) -> Result<AgentFolder, String> {
    let mut state = manager.lock();
    let folder = rename_folder(&mut state, &folder_id, &name)?;
    save_folders(&state)?;
    emit_sidebar_changed(app, &folder.project_id);
    Ok(folder)
}

pub fn agent_folder_rename(
    app: AppHandle,
    state: State<'_, AgentManager>,
    folder_id: String,
    name: String,
) -> Result<AgentFolder, String> {
    local_agent_folder_rename(&app, &state, folder_id, name)
}

pub(crate) fn local_agent_folder_delete(
    app: &AppHandle,
    manager: &AgentManager,
    folder_id: String,
) -> Result<(), String> {
    let mut state = manager.lock();
    let project_id = delete_folder(&mut state, &folder_id)?;
    save_folders(&state)?;
    save_threads(&state)?;
    emit_sidebar_changed(app, &project_id);
    Ok(())
}

pub fn agent_folder_delete(
    app: AppHandle,
    state: State<'_, AgentManager>,
    folder_id: String,
) -> Result<(), String> {
    local_agent_folder_delete(&app, &state, folder_id)
}

pub(crate) fn local_agent_sidebar_order(
    app: &AppHandle,
    manager: &AgentManager,
    project_id: String,
    entries: Vec<AgentSidebarEntry>,
) -> Result<(), String> {
    let mut state = manager.lock();
    apply_sidebar_order(&mut state, &project_id, &entries)?;
    save_folders(&state)?;
    save_threads(&state)?;
    emit_sidebar_changed(app, &project_id);
    Ok(())
}

pub fn agent_sidebar_order(
    app: AppHandle,
    state: State<'_, AgentManager>,
    project_id: String,
    entries: Vec<AgentSidebarEntry>,
) -> Result<(), String> {
    local_agent_sidebar_order(&app, &state, project_id, entries)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::agent::manager::test_support::terminal_test_state;

    fn add_thread(state: &mut AgentState, id: &str, folder_id: Option<&str>, order: f64) {
        let mut thread = state.threads[0].clone();
        thread.id = id.to_string();
        thread.folder_id = folder_id.map(str::to_string);
        thread.sort_order = order;
        state.threads.push(thread);
    }

    fn add_folder(state: &mut AgentState, id: &str, order: f64) {
        state.folders.push(AgentFolder {
            id: id.to_string(),
            project_id: "project-1".to_string(),
            name: id.to_string(),
            sort_order: order,
            created_at: "now".to_string(),
            updated_at: "now".to_string(),
        });
    }

    #[test]
    fn assigns_order_per_parent_and_updates_membership() {
        let (mut state, root) = terminal_test_state("folder-order");
        add_folder(&mut state, "folder-1", 0.0);
        add_folder(&mut state, "folder-2", 0.0);
        add_thread(&mut state, "thread-2", None, 0.0);
        add_thread(&mut state, "thread-3", None, 0.0);
        let entries = vec![
            AgentSidebarEntry {
                kind: "folder".into(),
                id: "folder-1".into(),
                folder_id: None,
            },
            AgentSidebarEntry {
                kind: "thread".into(),
                id: "thread-2".into(),
                folder_id: Some("folder-1".into()),
            },
            AgentSidebarEntry {
                kind: "thread".into(),
                id: "thread-3".into(),
                folder_id: Some("folder-1".into()),
            },
            AgentSidebarEntry {
                kind: "folder".into(),
                id: "folder-2".into(),
                folder_id: None,
            },
            AgentSidebarEntry {
                kind: "thread".into(),
                id: "thread-1".into(),
                folder_id: None,
            },
        ];
        apply_sidebar_order(&mut state, "project-1", &entries).unwrap();
        let folder = |id: &str| state.folders.iter().find(|folder| folder.id == id).unwrap();
        let thread = |id: &str| state.threads.iter().find(|thread| thread.id == id).unwrap();
        assert_eq!(folder("folder-1").sort_order, 0.0);
        assert_eq!(folder("folder-2").sort_order, 1024.0);
        assert_eq!(thread("thread-2").folder_id.as_deref(), Some("folder-1"));
        assert_eq!(thread("thread-2").sort_order, 0.0);
        assert_eq!(thread("thread-3").sort_order, 1024.0);
        assert_eq!(thread("thread-1").folder_id, None);
        assert_eq!(thread("thread-1").sort_order, 2048.0);
        let _ = std::fs::remove_dir_all(root);
    }

    #[test]
    fn rejects_foreign_nested_and_duplicate_entries() {
        let (mut state, root) = terminal_test_state("folder-validate");
        add_folder(&mut state, "folder-1", 0.0);
        let project = |state: &mut AgentState, entries: Vec<AgentSidebarEntry>| {
            apply_sidebar_order(state, "project-1", &entries)
        };
        assert!(project(
            &mut state,
            vec![AgentSidebarEntry {
                kind: "thread".into(),
                id: "thread-x".into(),
                folder_id: None,
            }]
        )
        .is_err());
        assert!(project(
            &mut state,
            vec![
                AgentSidebarEntry {
                    kind: "folder".into(),
                    id: "folder-1".into(),
                    folder_id: None
                },
                AgentSidebarEntry {
                    kind: "folder".into(),
                    id: "folder-1".into(),
                    folder_id: None
                },
            ]
        )
        .is_err());
        assert!(project(
            &mut state,
            vec![AgentSidebarEntry {
                kind: "folder".into(),
                id: "folder-1".into(),
                folder_id: Some("folder-1".into()),
            }]
        )
        .is_err());
        assert!(project(
            &mut state,
            vec![AgentSidebarEntry {
                kind: "thread".into(),
                id: "thread-1".into(),
                folder_id: Some("folder-x".into()),
            }]
        )
        .is_err());
        let _ = std::fs::remove_dir_all(root);
    }

    #[test]
    fn deleting_a_folder_keeps_its_chats() {
        let (mut state, root) = terminal_test_state("folder-delete");
        add_folder(&mut state, "folder-1", 0.0);
        state.threads[0].folder_id = Some("folder-1".into());
        assert_eq!(delete_folder(&mut state, "folder-1").unwrap(), "project-1");
        assert!(state.folders.is_empty());
        assert_eq!(state.threads.len(), 1);
        assert_eq!(state.threads[0].folder_id, None);
        assert_eq!(
            delete_folder(&mut state, "folder-1").unwrap_err(),
            "Folder not found."
        );
        let _ = std::fs::remove_dir_all(root);
    }

    #[test]
    fn creates_and_renames_folders_above_existing_entries() {
        let (mut state, root) = terminal_test_state("folder-create");
        state.threads[0].sort_order = 2048.0;
        let folder = create_folder(&mut state, "project-1", "  First  ").unwrap();
        assert_eq!(folder.name, "First");
        assert_eq!(folder.sort_order, 1024.0);
        let second = create_folder(&mut state, "project-1", "Second").unwrap();
        assert_eq!(second.sort_order, 0.0);
        let renamed = rename_folder(&mut state, &folder.id, "Renamed").unwrap();
        assert_eq!(renamed.name, "Renamed");
        assert!(create_folder(&mut state, "project-x", "Nope").is_err());
        assert!(rename_folder(&mut state, "folder-x", "Nope").is_err());
        assert!(rename_folder(&mut state, &folder.id, "  ").is_err());
        let _ = std::fs::remove_dir_all(root);
    }
}
