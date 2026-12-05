use super::*;

pub(super) fn simplify_stored_path(path: &str) -> String {
    dunce::simplified(Path::new(path))
        .to_string_lossy()
        .into_owned()
}

pub(super) fn normalize_stored_paths(
    projects: &mut Vec<AgentProject>,
    threads: &mut [AgentThread],
    simplify: impl Fn(&str) -> String,
) -> bool {
    let mut changed = false;
    let mut merged: Vec<AgentProject> = Vec::with_capacity(projects.len());
    let mut remapped: HashMap<String, String> = HashMap::new();
    for mut project in projects.drain(..) {
        let path = simplify(&project.path);
        if path != project.path {
            if project.name == project.path {
                project.name = path.clone();
            }
            project.path = path;
            changed = true;
        }
        if let Some(kept) = merged.iter_mut().find(|kept| kept.path == project.path) {
            kept.trusted |= project.trusted;
            if project.updated_at > kept.updated_at {
                kept.updated_at = project.updated_at.clone();
            }
            remapped.insert(project.id, kept.id.clone());
            changed = true;
        } else {
            merged.push(project);
        }
    }
    *projects = merged;
    for thread in threads {
        if let Some(kept) = remapped.get(&thread.project_id) {
            thread.project_id = kept.clone();
        }
        if let Some(worktree) = thread.worktree_path.as_mut() {
            let path = simplify(worktree);
            if path != *worktree {
                *worktree = path;
                changed = true;
            }
        }
    }
    changed
}

pub(super) fn repair_all(state: &mut AgentState) -> Result<(), String> {
    if normalize_stored_paths(
        &mut state.projects,
        &mut state.threads,
        simplify_stored_path,
    ) {
        save_projects(state)?;
    }
    let thread_ids: Vec<String> = state
        .threads
        .iter()
        .map(|thread| thread.id.clone())
        .collect();
    let mut records: Vec<(String, Vec<AgentRecord>)> = Vec::new();
    for thread_id in &thread_ids {
        ensure_thread_loaded(state, thread_id);
    }
    let now = iso_now();
    let stale: Vec<AgentSubagent> = state
        .subagents
        .values()
        .filter(|subagent| matches!(subagent.status.as_str(), "starting" | "running" | "waiting"))
        .cloned()
        .collect();
    for subagent in stale {
        let next = AgentSubagent {
            status: "unknown".to_string(),
            last_activity: Some("Disconnected".to_string()),
            updated_at: now.clone(),
            ..subagent
        };
        state.subagents.insert(next.id.clone(), next.clone());
        let thread_id = next.thread_id.clone();
        state
            .store
            .append_record(&thread_id, &AgentRecord::Subagent { subagent: next })?;
    }
    for thread in &mut state.threads {
        let thread_records =
            recovery::repair_thread(thread, &mut state.runs, &mut state.approvals, &iso_now());
        if !thread_records.is_empty() {
            records.push((thread.id.clone(), thread_records));
        }
    }
    for (thread_id, thread_records) in records {
        for record in thread_records {
            state.store.append_record(&thread_id, &record)?;
        }
    }
    save_threads(state)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::agent::manager::test_support::*;

    fn strip_verbatim(path: &str) -> String {
        path.strip_prefix(r"\\?\").unwrap_or(path).to_string()
    }

    fn stored_project(id: &str, path: &str, trusted: bool, updated_at: &str) -> AgentProject {
        AgentProject {
            id: id.into(),
            path: path.into(),
            name: "proj".into(),
            trusted,
            created_at: "now".into(),
            updated_at: updated_at.into(),
        }
    }

    #[test]
    fn normalizes_verbatim_paths_and_merges_duplicate_projects() {
        let (state, root) = terminal_test_state("normalize-paths");
        let mut projects = vec![
            stored_project("project-a", r"C:\x", false, "2026-01-01"),
            stored_project("project-b", r"\\?\C:\x", true, "2026-02-01"),
            stored_project("project-c", "/home/me/other", false, "2026-01-01"),
        ];
        let mut threads = state.threads.clone();
        threads[0].project_id = "project-b".into();
        threads[0].worktree_path = Some(r"\\?\C:\worktrees\thread-1".into());
        assert!(normalize_stored_paths(
            &mut projects,
            &mut threads,
            strip_verbatim
        ));
        assert_eq!(projects.len(), 2);
        assert_eq!(projects[0].id, "project-a");
        assert_eq!(projects[0].path, r"C:\x");
        assert!(projects[0].trusted);
        assert_eq!(projects[0].updated_at, "2026-02-01");
        assert_eq!(projects[1].path, "/home/me/other");
        assert_eq!(threads[0].project_id, "project-a");
        assert_eq!(
            threads[0].worktree_path.as_deref(),
            Some(r"C:\worktrees\thread-1")
        );
        assert!(!normalize_stored_paths(
            &mut projects,
            &mut threads,
            strip_verbatim
        ));
        let _ = std::fs::remove_dir_all(root);
    }

    #[test]
    fn stored_unix_paths_are_untouched() {
        assert_eq!(simplify_stored_path("/home/me/proj"), "/home/me/proj");
    }

    #[cfg(windows)]
    #[test]
    fn simplifies_verbatim_disk_paths_on_windows() {
        assert_eq!(simplify_stored_path(r"\\?\C:\x"), r"C:\x");
        assert_eq!(simplify_stored_path(r"C:\x"), r"C:\x");
    }
}
