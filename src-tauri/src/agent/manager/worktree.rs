use super::*;

pub(super) fn create_worktree(project: &str, root: &Path, thread_id: &str) -> Option<String> {
    let inside = crate::git_command()
        .arg("-C")
        .arg(project)
        .args(["rev-parse", "--is-inside-work-tree"])
        .output()
        .ok()?;
    if !inside.status.success() || String::from_utf8_lossy(&inside.stdout).trim() != "true" {
        return None;
    }
    fs::create_dir_all(root).ok()?;
    let path = root.join(thread_id);
    let path_string = path.to_string_lossy().into_owned();
    let mut command = crate::git_command();
    command.arg("-C").arg(project);
    if cfg!(windows) {
        command.args(["-c", "core.longpaths=true"]);
    }
    let created = command
        .args(["worktree", "add", "--detach", &path_string, "HEAD"])
        .output()
        .ok()?;
    if !created.status.success() {
        let reason = provider_process::last_stderr_line(&String::from_utf8_lossy(&created.stderr))
            .unwrap_or_else(|| "unknown error".to_string());
        eprintln!("[agent] event=worktree_failed error={reason}");
        let _ = crate::git_command()
            .arg("-C")
            .arg(project)
            .args(["worktree", "remove", "--force", &path_string])
            .output();
        return None;
    }
    Some(path_string)
}

pub(super) fn remove_worktree(project: &str, path: &str) {
    if !Path::new(path).exists() {
        return;
    }
    let _ = crate::git_command()
        .arg("-C")
        .arg(project)
        .args(["worktree", "remove", "--force", path])
        .output();
    let _ = crate::git_command()
        .arg("-C")
        .arg(project)
        .args(["worktree", "prune"])
        .output();
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::process::Command;

    #[test]
    fn creates_a_git_worktree_for_a_thread() {
        let git = |repo: &Path, args: &[&str]| {
            Command::new("git")
                .arg("-C")
                .arg(repo)
                .args(args)
                .output()
                .expect("run git")
        };
        if Command::new("git").arg("--version").output().is_err() {
            return;
        }
        let root = std::env::temp_dir().join(format!("arc-worktree-{}", random_hex(6)));
        let repo = root.join("repo");
        fs::create_dir_all(&repo).unwrap();
        assert!(git(&repo, &["init"]).status.success());
        assert!(git(&repo, &["config", "user.email", "test@example.com"])
            .status
            .success());
        assert!(git(&repo, &["config", "user.name", "Test"])
            .status
            .success());
        assert!(git(&repo, &["commit", "--allow-empty", "-m", "init"])
            .status
            .success());
        let worktree = create_worktree(repo.to_str().unwrap(), &root.join("worktrees"), "thread-1")
            .expect("worktree");
        assert!(Path::new(&worktree).is_dir());
        remove_worktree(repo.to_str().unwrap(), &worktree);
        let _ = fs::remove_dir_all(&root);
    }
}
