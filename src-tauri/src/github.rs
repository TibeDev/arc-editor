use crate::*;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct GithubChange {
    pub(crate) path: String,
    pub(crate) status: String,
    pub(crate) staged: bool,
    pub(crate) unstaged: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct GithubCliStatus {
    pub(crate) git_installed: bool,
    pub(crate) gh_installed: bool,
    pub(crate) authenticated: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct GithubRepo {
    pub(crate) name_with_owner: String,
    pub(crate) description: Option<String>,
    pub(crate) is_private: bool,
    pub(crate) updated_at: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct GithubStatus {
    pub(crate) platform: String,
    pub(crate) git_installed: bool,
    pub(crate) gh_installed: bool,
    pub(crate) authenticated: bool,
    pub(crate) is_repo: bool,
    pub(crate) is_github_repo: bool,
    pub(crate) branch: Option<String>,
    pub(crate) branches: Vec<String>,
    pub(crate) remote: Option<String>,
    pub(crate) repo_url: Option<String>,
    pub(crate) ahead: usize,
    pub(crate) behind: usize,
    pub(crate) changes: Vec<GithubChange>,
    pub(crate) user_name: String,
    pub(crate) user_email: String,
}

#[tauri::command(async)]
pub(crate) fn github_diff(
    root: String,
    path: Option<String>,
    staged: bool,
) -> Result<String, String> {
    let root_path = PathBuf::from(&root);
    let mut args: Vec<&str> = vec!["diff"];
    if staged {
        args.push("--cached");
    }
    if let Some(path) = path.as_deref().filter(|path| !path.is_empty()) {
        args.push("--");
        args.push(path);
    }
    let output = git_output(&root_path, &args)?;
    if !output.status.success() {
        return Err(output_message(&output));
    }
    Ok(String::from_utf8_lossy(&output.stdout).into_owned())
}

pub(crate) fn gh_command() -> Command {
    let mut command = external_command("gh");
    command.env("GIT_TERMINAL_PROMPT", "0");
    command
}

pub(crate) fn git_command() -> Command {
    let mut command = external_command("git");
    command.env("GIT_TERMINAL_PROMPT", "0");
    command
}

pub(crate) const NETWORK_COMMAND_TIMEOUT: Duration = Duration::from_secs(5 * 60);

pub(crate) fn run_with_timeout(mut command: Command, timeout: Duration) -> Result<Output, String> {
    let program = command.get_program().to_string_lossy().into_owned();
    command
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    let mut child = command
        .spawn()
        .map_err(|error| format!("Could not run {program}: {error}"))?;
    let stdout = child.stdout.take().map(|mut stdout| {
        thread::spawn(move || {
            let mut buffer = Vec::new();
            let _ = stdout.read_to_end(&mut buffer);
            buffer
        })
    });
    let stderr = child.stderr.take().map(|mut stderr| {
        thread::spawn(move || {
            let mut buffer = Vec::new();
            let _ = stderr.read_to_end(&mut buffer);
            buffer
        })
    });
    let deadline = Instant::now() + timeout;
    let status = loop {
        match child.try_wait() {
            Ok(Some(status)) => break status,
            Ok(None) if Instant::now() >= deadline => {
                kill_command_tree(&mut child);
                let _ = child.wait();
                let minutes = timeout.as_secs() / 60;
                return Err(if minutes > 0 {
                    format!("{program} did not finish within {minutes} minutes.")
                } else {
                    format!(
                        "{program} did not finish within {} seconds.",
                        timeout.as_secs()
                    )
                });
            }
            Ok(None) => thread::sleep(Duration::from_millis(25)),
            Err(error) => {
                kill_command_tree(&mut child);
                let _ = child.wait();
                return Err(format!("Could not run {program}: {error}"));
            }
        }
    };
    Ok(Output {
        status,
        stdout: stdout
            .and_then(|handle| handle.join().ok())
            .unwrap_or_default(),
        stderr: stderr
            .and_then(|handle| handle.join().ok())
            .unwrap_or_default(),
    })
}

pub(crate) fn kill_command_tree(child: &mut Child) {
    #[cfg(unix)]
    unsafe {
        libc::kill(-(child.id() as i32), libc::SIGKILL);
    }
    let _ = child.kill();
}

pub(crate) fn git_output(root: &Path, args: &[&str]) -> Result<Output, String> {
    git_command()
        .args(args)
        .current_dir(root)
        .output()
        .map_err(|error| format!("Could not run Git: {error}"))
}

pub(crate) fn output_message(output: &Output) -> String {
    let stdout = String::from_utf8_lossy(&output.stdout).trim().to_string();
    let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
    match (stdout.is_empty(), stderr.is_empty()) {
        (true, true) => "Command failed.".to_string(),
        (false, true) => stdout,
        (true, false) => stderr,
        (false, false) => format!("{stdout}\n{stderr}"),
    }
}

pub(crate) fn require_success(output: Output) -> Result<Output, String> {
    if output.status.success() {
        Ok(output)
    } else {
        Err(output_message(&output))
    }
}

pub(crate) fn resolve_git_root(root: &Path) -> Result<PathBuf, String> {
    let root = root
        .canonicalize()
        .map_err(|error| format!("Could not access workspace: {error}"))?;
    let output = git_output(&root, &["rev-parse", "--show-toplevel"])?;
    if !output.status.success() {
        return Err("This folder is not inside a Git repository.".to_string());
    }
    let path = String::from_utf8_lossy(&output.stdout).trim().to_string();
    PathBuf::from(path)
        .canonicalize()
        .map_err(|error| format!("Could not access Git repository: {error}"))
}

pub(crate) fn git_config_value(root: &Path, key: &str) -> String {
    git_output(root, &["config", "--get", key])
        .ok()
        .filter(|output| output.status.success())
        .map(|output| String::from_utf8_lossy(&output.stdout).trim().to_string())
        .unwrap_or_default()
}

pub(crate) fn remote_url(root: &Path, remote: &str) -> Option<String> {
    git_output(root, &["remote", "get-url", remote])
        .ok()
        .filter(|output| output.status.success())
        .map(|output| String::from_utf8_lossy(&output.stdout).trim().to_string())
}

pub(crate) fn github_web_url(remote: &str) -> Option<String> {
    let value = if let Some(path) = remote.strip_prefix("git@github.com:") {
        format!("https://github.com/{path}")
    } else if let Some(path) = remote.strip_prefix("ssh://git@github.com/") {
        format!("https://github.com/{path}")
    } else if remote.starts_with("https://github.com/") || remote.starts_with("http://github.com/")
    {
        remote.to_string()
    } else {
        return None;
    };
    Some(
        value
            .trim_end_matches('/')
            .trim_end_matches(".git")
            .to_string(),
    )
}

pub(crate) fn list_remotes(root: &Path) -> Vec<String> {
    git_output(root, &["remote"])
        .ok()
        .filter(|output| output.status.success())
        .map(|output| {
            String::from_utf8_lossy(&output.stdout)
                .lines()
                .map(str::trim)
                .filter(|line| !line.is_empty())
                .map(str::to_string)
                .collect()
        })
        .unwrap_or_default()
}

pub(crate) fn github_remote_name(root: &Path) -> Option<String> {
    let remotes = list_remotes(root);
    remotes
        .iter()
        .find(|remote| {
            remote_url(root, remote)
                .and_then(|url| github_web_url(&url))
                .is_some()
        })
        .cloned()
        .or_else(|| {
            remotes
                .iter()
                .find(|remote| remote.as_str() == "origin")
                .cloned()
        })
        .or_else(|| remotes.first().cloned())
}

pub(crate) fn describe_change(path: String, index: char, worktree: char) -> GithubChange {
    let code = [index, worktree];
    let status = if code == ['?', '?'] {
        "Untracked"
    } else if code.contains(&'R') {
        "Renamed"
    } else if code.contains(&'C') {
        "Copied"
    } else if code.contains(&'D') {
        "Deleted"
    } else if code.contains(&'A') {
        "Added"
    } else if code.contains(&'U') {
        "Conflict"
    } else {
        "Modified"
    };
    GithubChange {
        path,
        status: status.to_string(),
        staged: index != ' ' && index != '?',
        unstaged: worktree != ' ',
    }
}

pub(crate) fn parse_changes(data: &[u8]) -> Vec<GithubChange> {
    let records = String::from_utf8_lossy(data);
    let mut entries = records.split('\0').filter(|entry| !entry.is_empty());
    let mut changes = Vec::new();
    while let Some(record) = entries.next() {
        let bytes = record.as_bytes();
        if bytes.len() < 4 {
            continue;
        }
        let index = bytes[0] as char;
        let worktree = bytes[1] as char;
        let path = String::from_utf8_lossy(&bytes[3..]).into_owned();
        changes.push(describe_change(path, index, worktree));
        if index == 'R' || index == 'C' || worktree == 'R' || worktree == 'C' {
            entries.next();
        }
    }
    changes
}

#[tauri::command(async)]
pub(crate) fn github_status(root: String) -> Result<GithubStatus, String> {
    static GIT_INSTALLED: OnceLock<Mutex<Option<(Instant, bool)>>> = OnceLock::new();
    static GH_INSTALLED: OnceLock<Mutex<Option<(Instant, bool)>>> = OnceLock::new();
    static GH_AUTH_CACHE: OnceLock<Mutex<Option<(Instant, bool)>>> = OnceLock::new();
    let root = PathBuf::from(root)
        .canonicalize()
        .map_err(|error| format!("Could not access workspace: {error}"))?;
    let git_installed = {
        let cache = GIT_INSTALLED.get_or_init(|| Mutex::new(None));
        let mut guard = cache.lock().unwrap_or_else(|error| error.into_inner());
        match *guard {
            Some((checked_at, value)) if checked_at.elapsed() < Duration::from_secs(15) => value,
            _ => {
                let value = git_command()
                    .arg("--version")
                    .output()
                    .map(|output| output.status.success())
                    .unwrap_or(false);
                *guard = Some((Instant::now(), value));
                value
            }
        }
    };
    let gh_installed = {
        let cache = GH_INSTALLED.get_or_init(|| Mutex::new(None));
        let mut guard = cache.lock().unwrap_or_else(|error| error.into_inner());
        match *guard {
            Some((checked_at, value)) if checked_at.elapsed() < Duration::from_secs(15) => value,
            _ => {
                let value = gh_command()
                    .arg("--version")
                    .output()
                    .map(|output| output.status.success())
                    .unwrap_or(false);
                *guard = Some((Instant::now(), value));
                value
            }
        }
    };
    let authenticated = if gh_installed {
        let cache = GH_AUTH_CACHE.get_or_init(|| Mutex::new(None));
        let mut guard = cache.lock().unwrap_or_else(|error| error.into_inner());
        match *guard {
            Some((checked_at, value)) if checked_at.elapsed() < Duration::from_secs(3) => value,
            _ => {
                let value = gh_command()
                    .args(["auth", "status"])
                    .current_dir(&root)
                    .output()
                    .map(|output| output.status.success())
                    .unwrap_or(false);
                *guard = Some((Instant::now(), value));
                value
            }
        }
    } else {
        false
    };
    let mut status = GithubStatus {
        platform: env::consts::OS.to_string(),
        git_installed,
        gh_installed,
        authenticated,
        is_repo: false,
        is_github_repo: false,
        branch: None,
        branches: Vec::new(),
        remote: None,
        repo_url: None,
        ahead: 0,
        behind: 0,
        changes: Vec::new(),
        user_name: String::new(),
        user_email: String::new(),
    };
    if !git_installed {
        return Ok(status);
    }
    let Ok(repo_root) = resolve_git_root(&root) else {
        return Ok(status);
    };
    status.is_repo = true;
    status.user_name = git_config_value(&repo_root, "user.name");
    status.user_email = git_config_value(&repo_root, "user.email");
    status.branch = git_output(&repo_root, &["branch", "--show-current"])
        .ok()
        .filter(|output| output.status.success())
        .map(|output| String::from_utf8_lossy(&output.stdout).trim().to_string())
        .filter(|branch| !branch.is_empty());
    status.branches = git_output(&repo_root, &["branch", "--format=%(refname:short)"])
        .ok()
        .filter(|output| output.status.success())
        .map(|output| {
            String::from_utf8_lossy(&output.stdout)
                .lines()
                .map(str::trim)
                .filter(|branch| !branch.is_empty())
                .map(str::to_string)
                .collect()
        })
        .unwrap_or_default();
    status.changes = git_output(
        &repo_root,
        &["status", "--porcelain=v1", "-z", "--untracked-files=all"],
    )
    .ok()
    .filter(|output| output.status.success())
    .map(|output| parse_changes(&output.stdout))
    .unwrap_or_default();
    let remotes = list_remotes(&repo_root);
    status.is_github_repo = remotes.iter().any(|remote| {
        remote_url(&repo_root, remote)
            .and_then(|url| github_web_url(&url))
            .is_some()
    });
    status.remote = github_remote_name(&repo_root);
    status.repo_url = status
        .remote
        .as_ref()
        .and_then(|remote| remote_url(&repo_root, remote).and_then(|url| github_web_url(&url)));
    if let (Some(remote), Some(branch)) = (status.remote.as_ref(), status.branch.as_ref()) {
        let tracking_ref = format!("{remote}/{branch}");
        if let Ok(output) = git_output(
            &repo_root,
            &[
                "rev-list",
                "--left-right",
                "--count",
                &format!("{tracking_ref}...HEAD"),
            ],
        ) {
            if output.status.success() {
                let counts: Vec<usize> = String::from_utf8_lossy(&output.stdout)
                    .split_whitespace()
                    .filter_map(|count| count.parse().ok())
                    .collect();
                if counts.len() == 2 {
                    status.behind = counts[0];
                    status.ahead = counts[1];
                }
            }
        }
    }
    Ok(status)
}

#[tauri::command(async)]
pub(crate) fn github_configure_identity(name: String, email: String) -> Result<(), String> {
    let name = name.trim();
    let email = email.trim();
    if name.is_empty() || email.is_empty() {
        return Err("Enter both your Git name and email.".to_string());
    }
    require_success(
        git_command()
            .args(["config", "--global", "user.name", name])
            .output()
            .map_err(|error| format!("Could not run Git: {error}"))?,
    )?;
    require_success(
        git_command()
            .args(["config", "--global", "user.email", email])
            .output()
            .map_err(|error| format!("Could not run Git: {error}"))?,
    )?;
    Ok(())
}

#[tauri::command(async)]
pub(crate) fn github_stage(root: String, path: String, stage: bool) -> Result<(), String> {
    let root = resolve_git_root(Path::new(&root))?;
    let output = if stage {
        git_command()
            .args(["add", "--"])
            .arg(path)
            .current_dir(root)
            .output()
    } else {
        git_command()
            .args(["reset", "--"])
            .arg(path)
            .current_dir(root)
            .output()
    }
    .map_err(|error| format!("Could not run Git: {error}"))?;
    require_success(output)?;
    Ok(())
}

#[tauri::command(async)]
pub(crate) fn github_stage_all(root: String) -> Result<(), String> {
    let root = resolve_git_root(Path::new(&root))?;
    let output = git_command()
        .args(["add", "-A"])
        .current_dir(root)
        .output()
        .map_err(|error| format!("Could not run Git: {error}"))?;
    require_success(output)?;
    Ok(())
}

#[tauri::command(async)]
pub(crate) fn github_unstage_all(root: String) -> Result<(), String> {
    let root = resolve_git_root(Path::new(&root))?;
    let output = git_command()
        .arg("reset")
        .current_dir(root)
        .output()
        .map_err(|error| format!("Could not run Git: {error}"))?;
    require_success(output)?;
    Ok(())
}

#[tauri::command(async)]
pub(crate) fn github_auth_status(root: String) -> Result<bool, String> {
    let root = PathBuf::from(&root)
        .canonicalize()
        .map_err(|error| format!("Could not access workspace: {error}"))?;
    Ok(gh_command()
        .args(["auth", "status"])
        .current_dir(root)
        .output()
        .map(|output| output.status.success())
        .unwrap_or(false))
}

#[tauri::command(async)]
pub(crate) fn github_commit(
    root: String,
    message: String,
    description: Option<String>,
) -> Result<(), String> {
    let root = resolve_git_root(Path::new(&root))?;
    let message = message.trim();
    if message.is_empty() {
        return Err("Enter a commit message.".to_string());
    }
    let description = description.unwrap_or_default();
    let description = description.trim();
    let mut command = git_command();
    command.args(["commit", "-m", message]);
    if !description.is_empty() {
        command.args(["-m", description]);
    }
    let output = command
        .current_dir(root)
        .output()
        .map_err(|error| format!("Could not run Git: {error}"))?;
    require_success(output)?;
    Ok(())
}

#[tauri::command(async)]
pub(crate) fn github_fetch(root: String) -> Result<(), String> {
    let root = resolve_git_root(Path::new(&root))?;
    let remote = github_remote_name(&root)
        .ok_or_else(|| "Add a GitHub remote before checking for updates.".to_string())?;
    let mut command = git_command();
    command.args(["fetch", &remote]).current_dir(root);
    let output = run_with_timeout(command, NETWORK_COMMAND_TIMEOUT)?;
    require_success(output)?;
    Ok(())
}

#[tauri::command(async)]
pub(crate) fn github_pull(root: String) -> Result<(), String> {
    let root = resolve_git_root(Path::new(&root))?;
    let remote = github_remote_name(&root)
        .ok_or_else(|| "Add a GitHub remote before pulling.".to_string())?;
    let branch = git_output(&root, &["branch", "--show-current"])?;
    let branch = String::from_utf8_lossy(&branch.stdout).trim().to_string();
    if branch.is_empty() {
        return Err("Create or switch to a branch before pulling.".to_string());
    }
    let mut command = git_command();
    command
        .args(["pull", "--rebase", &remote, &branch])
        .current_dir(root);
    let output = run_with_timeout(command, NETWORK_COMMAND_TIMEOUT)?;
    require_success(output)?;
    Ok(())
}

#[tauri::command(async)]
pub(crate) fn github_push(root: String) -> Result<(), String> {
    let root = resolve_git_root(Path::new(&root))?;
    let remote = github_remote_name(&root)
        .ok_or_else(|| "Add a GitHub remote before pushing.".to_string())?;
    let branch = git_output(&root, &["branch", "--show-current"])?;
    let branch = String::from_utf8_lossy(&branch.stdout).trim().to_string();
    if branch.is_empty() {
        return Err("Create or switch to a branch before pushing.".to_string());
    }
    let mut command = git_command();
    command
        .args(["push", "--set-upstream", &remote, &branch])
        .current_dir(root);
    let output = run_with_timeout(command, NETWORK_COMMAND_TIMEOUT)?;
    require_success(output)?;
    Ok(())
}

pub(crate) fn validate_branch_name(root: &Path, branch: &str) -> Result<String, String> {
    let branch = branch.trim();
    if branch.is_empty() {
        return Err("Enter a branch name.".to_string());
    }
    if branch.starts_with('-') {
        return Err("Branch names cannot start with a dash.".to_string());
    }
    require_success(
        git_command()
            .args(["check-ref-format", "--branch", branch])
            .current_dir(root)
            .output()
            .map_err(|error| format!("Could not run Git: {error}"))?,
    )?;
    Ok(branch.to_string())
}

#[tauri::command(async)]
pub(crate) fn github_switch_branch(root: String, branch: String) -> Result<(), String> {
    let root = resolve_git_root(Path::new(&root))?;
    let branch = validate_branch_name(&root, &branch)?;
    let output = git_command()
        .args(["switch", &branch])
        .current_dir(root)
        .output()
        .map_err(|error| format!("Could not run Git: {error}"))?;
    require_success(output)?;
    Ok(())
}

#[tauri::command(async)]
pub(crate) fn github_create_branch(root: String, branch: String) -> Result<(), String> {
    let root = resolve_git_root(Path::new(&root))?;
    let branch = validate_branch_name(&root, &branch)?;
    let output = git_command()
        .args(["switch", "-c", &branch])
        .current_dir(root)
        .output()
        .map_err(|error| format!("Could not run Git: {error}"))?;
    require_success(output)?;
    Ok(())
}

#[tauri::command(async)]
pub(crate) fn github_create_repo(
    root: String,
    name: String,
    visibility: String,
) -> Result<(), String> {
    if visibility != "public" && visibility != "private" {
        return Err("Choose public or private visibility.".to_string());
    }
    let name = name.trim();
    if name.is_empty() {
        return Err("Enter a repository name.".to_string());
    }
    let root = PathBuf::from(root)
        .canonicalize()
        .map_err(|error| format!("Could not access workspace: {error}"))?;
    let auth = gh_command()
        .args(["auth", "status"])
        .current_dir(&root)
        .output()
        .map_err(|error| format!("GitHub CLI is not installed: {error}"))?;
    if !auth.status.success() {
        return Err("Sign in to GitHub before creating a repository.".to_string());
    }
    let existing_root = git_output(&root, &["rev-parse", "--show-toplevel"])
        .ok()
        .filter(|output| output.status.success())
        .map(|output| PathBuf::from(String::from_utf8_lossy(&output.stdout).trim()).canonicalize())
        .transpose()
        .map_err(|error| format!("Could not access Git repository: {error}"))?;
    let repo_root = if let Some(repo_root) = existing_root {
        repo_root
    } else {
        let init = git_command()
            .args(["init", "--initial-branch=main"])
            .current_dir(&root)
            .output()
            .map_err(|error| format!("Could not run Git: {error}"))?;
        if !init.status.success() {
            let fallback = git_command()
                .arg("init")
                .current_dir(&root)
                .output()
                .map_err(|error| format!("Could not run Git: {error}"))?;
            require_success(fallback)?;
            let _ = git_output(&root, &["branch", "-M", "main"]);
        }
        root
    };
    let remotes = list_remotes(&repo_root);
    let remote = if remotes.iter().any(|remote| remote == "origin") {
        let mut candidate = "github".to_string();
        let mut suffix = 2;
        while remotes.contains(&candidate) {
            candidate = format!("github-{suffix}");
            suffix += 1;
        }
        candidate
    } else {
        "origin".to_string()
    };
    let visibility_flag = format!("--{visibility}");
    let mut command = gh_command();
    command
        .args(["repo", "create", name, "--source"])
        .arg(&repo_root)
        .args(["--remote", &remote, &visibility_flag])
        .current_dir(&repo_root);
    let create = run_with_timeout(command, NETWORK_COMMAND_TIMEOUT)?;
    require_success(create)?;
    let has_commit = git_output(&repo_root, &["rev-parse", "--verify", "HEAD"])
        .map(|output| output.status.success())
        .unwrap_or(false);
    if has_commit {
        let branch = git_output(&repo_root, &["branch", "--show-current"])?;
        let branch = String::from_utf8_lossy(&branch.stdout).trim().to_string();
        if !branch.is_empty() {
            let mut command = git_command();
            command
                .args(["push", "--set-upstream", &remote, &branch])
                .current_dir(&repo_root);
            let push = run_with_timeout(command, NETWORK_COMMAND_TIMEOUT)
                .map_err(|error| format!("Repository created, but push failed: {error}"))?;
            if !push.status.success() {
                return Err(format!(
                    "Repository created, but push failed: {}",
                    output_message(&push)
                ));
            }
        }
    }
    Ok(())
}

pub(crate) fn clone_target(parent: &Path, name: &str) -> Result<PathBuf, String> {
    let target = parent.join(name);
    if target.exists() {
        return Err(format!("{} already exists.", target.display()));
    }
    Ok(target)
}

pub(crate) fn validate_repo_slug(slug: &str) -> Result<(&str, &str), String> {
    let (owner, name) = slug
        .split_once('/')
        .ok_or_else(|| "Repository slug must be owner/name.".to_string())?;
    let valid = |part: &str| {
        !part.is_empty()
            && part != "."
            && part != ".."
            && part
                .chars()
                .all(|ch| ch.is_ascii_alphanumeric() || matches!(ch, '_' | '.' | '-'))
    };
    if !valid(owner) || !valid(name) {
        return Err("Repository slug must be owner/name.".to_string());
    }
    Ok((owner, name))
}

#[tauri::command(async)]
pub(crate) fn github_cli_status() -> GithubCliStatus {
    let git_installed = find_executable("git").is_some();
    let gh_installed = find_executable("gh").is_some();
    let authenticated = gh_installed
        && gh_command()
            .args(["auth", "status"])
            .output()
            .map(|output| output.status.success())
            .unwrap_or(false);
    GithubCliStatus {
        git_installed,
        gh_installed,
        authenticated,
    }
}

#[tauri::command(async)]
pub(crate) fn github_list_repos() -> Result<Vec<GithubRepo>, String> {
    if find_executable("gh").is_none() {
        return Err("GitHub CLI is not installed.".to_string());
    }
    let mut command = gh_command();
    command.args([
        "repo",
        "list",
        "--limit",
        "200",
        "--json",
        "nameWithOwner,description,isPrivate,updatedAt",
    ]);
    let output = run_with_timeout(command, NETWORK_COMMAND_TIMEOUT)?;
    if !output.status.success() {
        return Err(output_message(&output));
    }
    let entries: Vec<serde_json::Value> = serde_json::from_slice(&output.stdout)
        .map_err(|error| format!("Could not read repository list: {error}"))?;
    let mut repos: Vec<GithubRepo> = entries
        .into_iter()
        .filter_map(|entry| {
            Some(GithubRepo {
                name_with_owner: entry.get("nameWithOwner")?.as_str()?.to_string(),
                description: entry
                    .get("description")
                    .and_then(|value| value.as_str())
                    .map(str::to_string),
                is_private: entry.get("isPrivate").and_then(|value| value.as_bool())?,
                updated_at: entry.get("updatedAt")?.as_str()?.to_string(),
            })
        })
        .collect();
    repos.sort_by(|a, b| b.updated_at.cmp(&a.updated_at));
    Ok(repos)
}

#[tauri::command(async)]
pub(crate) fn github_clone_repo(slug: String, parent: Option<String>) -> Result<String, String> {
    let (_, name) = validate_repo_slug(&slug)?;
    let parent = match parent {
        Some(path) => PathBuf::from(path),
        None => PathBuf::from(
            env::var_os("HOME").ok_or_else(|| "Could not find home folder.".to_string())?,
        ),
    };
    let parent = parent
        .canonicalize()
        .map_err(|error| format!("Could not access clone folder: {error}"))?;
    if !parent.is_dir() {
        return Err("Clone folder is not a folder.".to_string());
    }
    let target = clone_target(&parent, name)?;
    let mut command = gh_command();
    command.args(["repo", "clone", &slug]).arg(&target);
    let output = run_with_timeout(command, NETWORK_COMMAND_TIMEOUT)?;
    if !output.status.success() {
        if target.is_dir()
            && fs::read_dir(&target)
                .map(|mut d| d.next().is_none())
                .unwrap_or(false)
        {
            let _ = fs::remove_dir(&target);
        }
        return Err(output_message(&output));
    }
    target
        .canonicalize()
        .map(|path| path.to_string_lossy().into_owned())
        .map_err(|error| format!("Could not access cloned repository: {error}"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_support::*;

    #[test]
    fn parses_git_status_and_github_remote_urls() {
        let changes = parse_changes(b" M work.txt\0A  staged.txt\0?? new.txt\0");
        assert_eq!(changes.len(), 3);
        assert_eq!(changes[0].path, "work.txt");
        assert!(changes[0].unstaged);
        assert!(!changes[0].staged);
        assert_eq!(changes[1].status, "Added");
        assert!(changes[1].staged);
        assert_eq!(changes[2].status, "Untracked");

        assert_eq!(
            github_web_url("git@github.com:owner/project.git").as_deref(),
            Some("https://github.com/owner/project")
        );
        assert_eq!(
            github_web_url("https://github.com/owner/project.git").as_deref(),
            Some("https://github.com/owner/project")
        );
        assert_eq!(github_web_url("https://gitlab.com/owner/project"), None);
    }

    #[test]
    fn rejects_option_like_and_empty_branch_names() {
        let missing = Path::new("/nonexistent-arc-branch-root");
        assert_eq!(
            validate_branch_name(missing, "--orphan=x").unwrap_err(),
            "Branch names cannot start with a dash."
        );
        assert_eq!(
            validate_branch_name(missing, " -f").unwrap_err(),
            "Branch names cannot start with a dash."
        );
        assert_eq!(
            validate_branch_name(missing, "   ").unwrap_err(),
            "Enter a branch name."
        );
        let root = test_dir("branch-name");
        if git_command()
            .args(["init", "-q"])
            .current_dir(&root)
            .status()
            .is_ok_and(|status| status.success())
        {
            assert_eq!(
                validate_branch_name(&root, " feature/x ").unwrap(),
                "feature/x"
            );
            assert!(validate_branch_name(&root, "bad..name").is_err());
        }
        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn run_with_timeout_stops_slow_commands() {
        if find_executable("sleep").is_none() {
            return;
        }
        let mut command = external_command("sleep");
        command.arg("5");
        let started = Instant::now();
        let error = run_with_timeout(command, Duration::from_millis(200)).unwrap_err();
        assert!(error.contains("did not finish"), "{error}");
        assert!(started.elapsed() < Duration::from_secs(3));
        let mut quick = external_command("sleep");
        quick.arg("0");
        assert!(run_with_timeout(quick, Duration::from_secs(5))
            .unwrap()
            .status
            .success());
    }

    #[test]
    fn git_commands_disable_terminal_prompts() {
        let command = git_command();
        assert!(command
            .get_envs()
            .any(|(key, value)| key == "GIT_TERMINAL_PROMPT"
                && value == Some(std::ffi::OsStr::new("0"))));
        let command = gh_command();
        assert!(command
            .get_envs()
            .any(|(key, value)| key == "GIT_TERMINAL_PROMPT"
                && value == Some(std::ffi::OsStr::new("0"))));
    }

    #[test]
    fn validates_repo_slugs_and_editor_programs() {
        assert_eq!(validate_repo_slug("owner/name").unwrap(), ("owner", "name"));
        assert!(validate_repo_slug("owner").is_err());
        assert!(validate_repo_slug("owner/name/extra").is_err());
        assert!(validate_repo_slug("../name").is_err());
        assert!(validate_repo_slug("owner/..").is_err());
        assert_eq!(editor_program("vscode"), Some(("code", "VS Code")));
        assert_eq!(editor_program("cursor"), Some(("cursor", "Cursor")));
        assert_eq!(editor_program("zed"), Some(("zed", "Zed")));
        assert_eq!(editor_program("arc"), None);
        assert_eq!(editor_program("sh"), None);
        let root = std::env::temp_dir().join(format!(
            "arc-clone-target-{}-{}",
            std::process::id(),
            now_millis()
        ));
        fs::create_dir_all(&root).unwrap();
        assert_eq!(clone_target(&root, "repo").unwrap(), root.join("repo"));
        fs::create_dir_all(root.join("repo")).unwrap();
        assert!(clone_target(&root, "repo").is_err());
        let _ = fs::remove_dir_all(root);
    }
}
