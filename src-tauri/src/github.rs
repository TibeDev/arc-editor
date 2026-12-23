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
pub(crate) struct GithubIssueLabel {
    pub(crate) name: String,
    pub(crate) color: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct GithubIssue {
    pub(crate) id: u64,
    pub(crate) number: u64,
    pub(crate) title: String,
    pub(crate) url: String,
    pub(crate) repo: String,
    pub(crate) state: String,
    pub(crate) author: String,
    pub(crate) labels: Vec<GithubIssueLabel>,
    pub(crate) updated_at: String,
    pub(crate) comments: u64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct GithubIssuePage {
    pub(crate) items: Vec<GithubIssue>,
    pub(crate) total_count: u64,
    pub(crate) has_more: bool,
    pub(crate) next_page: Option<u32>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct GithubIssueDetail {
    pub(crate) repo: String,
    pub(crate) number: u64,
    pub(crate) title: String,
    pub(crate) body: String,
    pub(crate) url: String,
    pub(crate) labels: Vec<GithubIssueLabel>,
    pub(crate) author: String,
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

const PROFILE_GIST_FILE: &str = "arc-profile.json";
const PROFILE_GIST_DESCRIPTION: &str = "Arc profile";
const MAX_PROFILE_CONTENT_BYTES: usize = 2 * 1024 * 1024;
const MAX_GIST_PAGES: u32 = 30;
static PROFILE_TEMP_COUNTER: AtomicU64 = AtomicU64::new(0);

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct GithubAccount {
    pub(crate) login: String,
    pub(crate) name: Option<String>,
    pub(crate) avatar_url: String,
    pub(crate) html_url: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct GithubProfileGist {
    pub(crate) id: String,
    pub(crate) revision: String,
    pub(crate) updated_at: String,
    pub(crate) content: String,
}

fn require_gh() -> Result<(), String> {
    if find_executable("gh").is_none() {
        return Err(
            "GitHub CLI is not installed. Install gh to sign in and sync your profile.".to_string(),
        );
    }
    Ok(())
}

fn gh_failure_message(output: &Output) -> String {
    let message = output_message(output);
    let lower = message.to_lowercase();
    if lower.contains("http 401")
        || lower.contains("requires authentication")
        || lower.contains("bad credentials")
        || lower.contains("not logged into any github hosts")
        || lower.contains("gh auth login")
    {
        return "GitHub CLI is not signed in.".to_string();
    }
    if lower.contains("http 404") || lower.contains("not found") {
        return "GitHub resource was not found.".to_string();
    }
    if lower.contains("rate limit") {
        return "GitHub API rate limit reached. Try again later.".to_string();
    }
    message
}

fn gh_output_is_not_found(output: &Output) -> bool {
    let message = output_message(output).to_lowercase();
    message.contains("http 404") || message.contains("not found")
}

fn gh_api_json(path: &str) -> Result<serde_json::Value, String> {
    require_gh()?;
    let mut command = gh_command();
    command.args(["api", path]);
    let output = run_with_timeout(command, NETWORK_COMMAND_TIMEOUT)?;
    if !output.status.success() {
        return Err(gh_failure_message(&output));
    }
    serde_json::from_slice(&output.stdout)
        .map_err(|error| format!("Could not read GitHub response: {error}"))
}

fn gh_api_json_optional(path: &str) -> Result<Option<serde_json::Value>, String> {
    require_gh()?;
    let mut command = gh_command();
    command.args(["api", path]);
    let output = run_with_timeout(command, NETWORK_COMMAND_TIMEOUT)?;
    if !output.status.success() {
        if gh_output_is_not_found(&output) {
            return Ok(None);
        }
        return Err(gh_failure_message(&output));
    }
    serde_json::from_slice(&output.stdout)
        .map(Some)
        .map_err(|error| format!("Could not read GitHub response: {error}"))
}

fn parse_github_account(value: &serde_json::Value) -> Result<GithubAccount, String> {
    let required = |key: &str| {
        value
            .get(key)
            .and_then(|field| field.as_str())
            .map(str::trim)
            .filter(|field| !field.is_empty())
            .map(str::to_string)
            .ok_or_else(|| format!("GitHub account response is missing {key}."))
    };
    let name = value
        .get("name")
        .and_then(|field| field.as_str())
        .map(str::trim)
        .filter(|name| !name.is_empty())
        .map(str::to_string);
    Ok(GithubAccount {
        login: required("login")?,
        name,
        avatar_url: required("avatar_url")?,
        html_url: required("html_url")?,
    })
}

fn is_safe_gist_id(value: &str) -> bool {
    !value.is_empty() && value.len() <= 64 && value.chars().all(|ch| ch.is_ascii_alphanumeric())
}

fn gist_matches_profile(value: &serde_json::Value) -> bool {
    value.get("description").and_then(|field| field.as_str()) == Some(PROFILE_GIST_DESCRIPTION)
        && value.get("public").and_then(|field| field.as_bool()) == Some(false)
}

fn select_profile_gist_id(value: &serde_json::Value) -> Option<String> {
    let entries = value.as_array()?;
    let mut selected: Option<(&str, &str)> = None;
    for entry in entries {
        if !gist_matches_profile(entry) {
            continue;
        }
        let Some(id) = entry
            .get("id")
            .and_then(|field| field.as_str())
            .filter(|id| is_safe_gist_id(id))
        else {
            continue;
        };
        let updated = entry
            .get("updated_at")
            .and_then(|field| field.as_str())
            .unwrap_or("");
        if selected.is_none_or(|(best_updated, _)| updated > best_updated) {
            selected = Some((updated, id));
        }
    }
    selected.map(|(_, id)| id.to_string())
}

fn parse_profile_gist(value: &serde_json::Value) -> Result<GithubProfileGist, String> {
    let id = value
        .get("id")
        .and_then(|field| field.as_str())
        .filter(|id| is_safe_gist_id(id))
        .ok_or_else(|| "GitHub Gist response is missing its ID.".to_string())?
        .to_string();
    let updated_at = value
        .get("updated_at")
        .and_then(|field| field.as_str())
        .unwrap_or_default()
        .to_string();
    let revision = value
        .get("history")
        .and_then(|history| history.as_array())
        .and_then(|history| history.first())
        .and_then(|entry| entry.get("version"))
        .and_then(|field| field.as_str())
        .filter(|revision| !revision.is_empty())
        .map(str::to_string)
        .unwrap_or_else(|| updated_at.clone());
    let file = value
        .get("files")
        .and_then(|files| files.as_object())
        .and_then(|files| files.get(PROFILE_GIST_FILE))
        .and_then(|file| file.as_object())
        .ok_or_else(|| format!("Profile Gist is missing {PROFILE_GIST_FILE}."))?;
    if file
        .get("truncated")
        .and_then(|field| field.as_bool())
        .unwrap_or(false)
    {
        return Err("Profile Gist content is truncated.".to_string());
    }
    let content = file
        .get("content")
        .and_then(|field| field.as_str())
        .ok_or_else(|| format!("Profile Gist is missing {PROFILE_GIST_FILE} content."))?;
    if content.len() > MAX_PROFILE_CONTENT_BYTES {
        return Err("Profile Gist is larger than 2 MB.".to_string());
    }
    Ok(GithubProfileGist {
        id,
        revision,
        updated_at,
        content: content.to_string(),
    })
}

fn validate_profile_content(content: &str) -> Result<(), String> {
    if content.len() > MAX_PROFILE_CONTENT_BYTES {
        return Err("Profile content is larger than 2 MB.".to_string());
    }
    if content.trim().is_empty() {
        return Err("Profile content is empty.".to_string());
    }
    serde_json::from_str::<serde_json::Value>(content)
        .map(|_| ())
        .map_err(|_| "Profile content is not valid JSON.".to_string())
}

fn build_profile_gist_payload(content: &str) -> Result<String, String> {
    validate_profile_content(content)?;
    let mut files = serde_json::Map::new();
    files.insert(
        PROFILE_GIST_FILE.to_string(),
        serde_json::json!({ "content": content }),
    );
    serde_json::to_string(&serde_json::json!({
        "description": PROFILE_GIST_DESCRIPTION,
        "public": false,
        "files": files,
    }))
    .map_err(|error| format!("Could not build profile payload: {error}"))
}

#[tauri::command(async)]
pub(crate) fn github_account_get() -> Result<GithubAccount, String> {
    let value = gh_api_json("user")?;
    parse_github_account(&value)
}

#[tauri::command(async)]
pub(crate) fn github_profile_gist_get(
    gist_id: Option<String>,
) -> Result<Option<GithubProfileGist>, String> {
    require_gh()?;
    if let Some(id) = gist_id
        .as_deref()
        .map(str::trim)
        .filter(|id| !id.is_empty() && is_safe_gist_id(id))
    {
        if let Some(value) = gh_api_json_optional(&format!("gists/{id}"))? {
            if gist_matches_profile(&value) {
                return parse_profile_gist(&value).map(Some);
            }
        }
    }
    for page in 1..=MAX_GIST_PAGES {
        let value = gh_api_json(&format!("gists?per_page=100&page={page}"))?;
        let count = value
            .as_array()
            .ok_or_else(|| "Could not read GitHub Gists.".to_string())?
            .len();
        if let Some(id) = select_profile_gist_id(&value) {
            let value = gh_api_json(&format!("gists/{id}"))?;
            return parse_profile_gist(&value).map(Some);
        }
        if count < 100 {
            break;
        }
    }
    Ok(None)
}

#[tauri::command(async)]
pub(crate) fn github_profile_gist_save(
    gist_id: Option<String>,
    content: String,
) -> Result<GithubProfileGist, String> {
    require_gh()?;
    let gist_id = gist_id
        .as_deref()
        .map(str::trim)
        .filter(|id| !id.is_empty());
    if let Some(id) = gist_id {
        if !is_safe_gist_id(id) {
            return Err("Invalid Gist ID.".to_string());
        }
    }
    let payload = build_profile_gist_payload(&content)?;
    let temp = env::temp_dir().join(format!(
        "arc-profile-{}-{}-{}.json",
        std::process::id(),
        now_millis(),
        PROFILE_TEMP_COUNTER.fetch_add(1, Ordering::Relaxed)
    ));
    crate::fsutil::write_private_file(&temp, payload.as_bytes())
        .map_err(|error| format!("Could not write profile payload: {error}"))?;
    let result = (|| {
        let mut command = gh_command();
        if let Some(id) = gist_id {
            let path = format!("gists/{id}");
            command.args(["api", path.as_str(), "--method", "PATCH", "--input"]);
        } else {
            command.args(["api", "gists", "--method", "POST", "--input"]);
        }
        command.arg(&temp);
        let output = run_with_timeout(command, NETWORK_COMMAND_TIMEOUT)?;
        if !output.status.success() {
            return Err(gh_failure_message(&output));
        }
        let value: serde_json::Value = serde_json::from_slice(&output.stdout)
            .map_err(|error| format!("Could not read GitHub response: {error}"))?;
        parse_profile_gist(&value)
    })();
    let _ = fs::remove_file(&temp);
    result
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
    let root = dunce::canonicalize(root)
        .map_err(|error| format!("Could not access workspace: {error}"))?;
    let output = git_output(&root, &["rev-parse", "--show-toplevel"])?;
    if !output.status.success() {
        return Err("This folder is not inside a Git repository.".to_string());
    }
    let path = String::from_utf8_lossy(&output.stdout).trim().to_string();
    dunce::canonicalize(path).map_err(|error| format!("Could not access Git repository: {error}"))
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
    let root = dunce::canonicalize(root)
        .map_err(|error| format!("Could not access workspace: {error}"))?;
    let git_installed = {
        let cache = GIT_INSTALLED.get_or_init(|| Mutex::new(None));
        let mut guard = cache.lock_or_recover();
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
        let mut guard = cache.lock_or_recover();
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
        let mut guard = cache.lock_or_recover();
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
    let root = dunce::canonicalize(&root)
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
    let root = dunce::canonicalize(root)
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
        .map(|output| dunce::canonicalize(String::from_utf8_lossy(&output.stdout).trim()))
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
    let parent = dunce::canonicalize(parent)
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
    dunce::canonicalize(target)
        .map(|path| path.to_string_lossy().into_owned())
        .map_err(|error| format!("Could not access cloned repository: {error}"))
}

pub(crate) fn issue_search_query(login: &str, repo: Option<&str>) -> String {
    match repo {
        Some(slug) => format!("is:issue is:open repo:{slug}"),
        None => format!("is:issue is:open user:{login}"),
    }
}

fn repo_from_repository_url(url: &str) -> Option<String> {
    let mut parts = url.trim_end_matches('/').rsplit('/');
    let name = parts.next()?;
    let owner = parts.next()?;
    if owner.is_empty() || name.is_empty() {
        return None;
    }
    Some(format!("{owner}/{name}"))
}

fn issue_labels(value: Option<&serde_json::Value>) -> Vec<GithubIssueLabel> {
    value
        .and_then(|labels| labels.as_array())
        .map(|labels| {
            labels
                .iter()
                .filter_map(|label| {
                    Some(GithubIssueLabel {
                        name: label.get("name")?.as_str()?.to_string(),
                        color: label
                            .get("color")
                            .and_then(|value| value.as_str())
                            .unwrap_or_default()
                            .to_string(),
                    })
                })
                .collect()
        })
        .unwrap_or_default()
}

fn map_issue(entry: &serde_json::Value) -> Option<GithubIssue> {
    if entry.get("pull_request").is_some() {
        return None;
    }
    Some(GithubIssue {
        id: entry.get("id")?.as_u64()?,
        number: entry.get("number")?.as_u64()?,
        title: entry.get("title")?.as_str()?.to_string(),
        url: entry.get("html_url")?.as_str()?.to_string(),
        repo: repo_from_repository_url(entry.get("repository_url")?.as_str()?)?,
        state: entry.get("state")?.as_str()?.to_string(),
        author: entry
            .get("user")
            .and_then(|user| user.get("login"))
            .and_then(|login| login.as_str())
            .unwrap_or("ghost")
            .to_string(),
        labels: issue_labels(entry.get("labels")),
        updated_at: entry.get("updated_at")?.as_str()?.to_string(),
        comments: entry
            .get("comments")
            .and_then(|value| value.as_u64())
            .unwrap_or(0),
    })
}

fn github_api_error(output: &Output) -> String {
    let message = output_message(output);
    if message.to_lowercase().contains("rate limit") {
        format!("{message}\nGitHub search is rate limited. Wait a minute, then refresh.")
    } else {
        message
    }
}

fn github_login() -> Result<String, String> {
    static LOGIN: OnceLock<Mutex<Option<String>>> = OnceLock::new();
    let cache = LOGIN.get_or_init(|| Mutex::new(None));
    if let Some(login) = cache.lock_or_recover().clone() {
        return Ok(login);
    }
    let mut command = gh_command();
    command.args(["api", "user", "--jq", ".login"]);
    let output = run_with_timeout(command, NETWORK_COMMAND_TIMEOUT)?;
    if !output.status.success() {
        return Err(github_api_error(&output));
    }
    let login = String::from_utf8_lossy(&output.stdout).trim().to_string();
    if login.is_empty() {
        return Err("GitHub CLI is not signed in. Set it up in the GitHub panel.".to_string());
    }
    *cache.lock_or_recover() = Some(login.clone());
    Ok(login)
}

#[tauri::command(async)]
pub(crate) fn github_list_issues(
    repo: Option<String>,
    page: u32,
    per_page: u32,
) -> Result<GithubIssuePage, String> {
    if find_executable("gh").is_none() {
        return Err("GitHub CLI is not installed.".to_string());
    }
    let repo = repo.filter(|slug| !slug.is_empty());
    if let Some(slug) = repo.as_deref() {
        validate_repo_slug(slug)?;
    }
    let page = page.max(1);
    let per_page = per_page.clamp(1, 100);
    let login = if repo.is_some() {
        String::new()
    } else {
        github_login()?
    };
    let query = issue_search_query(&login, repo.as_deref());
    let query_field = format!("q={query}");
    let page_field = format!("page={page}");
    let per_page_field = format!("per_page={per_page}");
    let mut command = gh_command();
    command.args([
        "api",
        "--method",
        "GET",
        "search/issues",
        "-f",
        query_field.as_str(),
        "-f",
        "sort=updated",
        "-f",
        "order=desc",
        "-f",
        page_field.as_str(),
        "-f",
        per_page_field.as_str(),
    ]);
    let output = run_with_timeout(command, NETWORK_COMMAND_TIMEOUT)?;
    if !output.status.success() {
        return Err(github_api_error(&output));
    }
    let body: serde_json::Value = serde_json::from_slice(&output.stdout)
        .map_err(|error| format!("Could not read issue search results: {error}"))?;
    let total_count = body
        .get("total_count")
        .and_then(|value| value.as_u64())
        .unwrap_or(0);
    let items = body
        .get("items")
        .and_then(|value| value.as_array())
        .map(|entries| entries.iter().filter_map(map_issue).collect())
        .unwrap_or_default();
    let reachable = total_count.min(1000);
    let loaded = u64::from(page) * u64::from(per_page);
    let has_more = loaded < reachable;
    Ok(GithubIssuePage {
        items,
        total_count,
        has_more,
        next_page: has_more.then_some(page + 1),
    })
}

#[tauri::command(async)]
pub(crate) fn github_issue_detail(repo: String, number: u64) -> Result<GithubIssueDetail, String> {
    let (owner, name) = validate_repo_slug(&repo)?;
    let slug = format!("{owner}/{name}");
    let path = format!("repos/{slug}/issues/{number}");
    let mut command = gh_command();
    command.args(["api", path.as_str()]);
    let output = run_with_timeout(command, NETWORK_COMMAND_TIMEOUT)?;
    if !output.status.success() {
        return Err(github_api_error(&output));
    }
    let entry: serde_json::Value = serde_json::from_slice(&output.stdout)
        .map_err(|error| format!("Could not read issue details: {error}"))?;
    Ok(GithubIssueDetail {
        repo: slug,
        number: entry
            .get("number")
            .and_then(|value| value.as_u64())
            .unwrap_or(number),
        title: entry
            .get("title")
            .and_then(|value| value.as_str())
            .unwrap_or_default()
            .to_string(),
        body: entry
            .get("body")
            .and_then(|value| value.as_str())
            .unwrap_or_default()
            .to_string(),
        url: entry
            .get("html_url")
            .and_then(|value| value.as_str())
            .unwrap_or_default()
            .to_string(),
        labels: issue_labels(entry.get("labels")),
        author: entry
            .get("user")
            .and_then(|user| user.get("login"))
            .and_then(|login| login.as_str())
            .unwrap_or("ghost")
            .to_string(),
        updated_at: entry
            .get("updated_at")
            .and_then(|value| value.as_str())
            .unwrap_or_default()
            .to_string(),
    })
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
    fn builds_issue_search_queries() {
        assert_eq!(
            issue_search_query("octocat", None),
            "is:issue is:open user:octocat"
        );
        assert_eq!(
            issue_search_query("octocat", Some("owner/repo")),
            "is:issue is:open repo:owner/repo"
        );
    }

    #[test]
    fn maps_issue_search_results_and_filters_pull_requests() {
        let entry: serde_json::Value = serde_json::json!({
            "id": 42,
            "number": 7,
            "title": "Crash on open",
            "html_url": "https://github.com/owner/repo/issues/7",
            "repository_url": "https://api.github.com/repos/owner/repo",
            "state": "open",
            "updated_at": "2026-12-05T10:00:00Z",
            "comments": 3,
            "user": { "login": "octocat" },
            "labels": [{ "name": "bug", "color": "d73a4a" }]
        });
        let issue = map_issue(&entry).expect("issue maps");
        assert_eq!(issue.repo, "owner/repo");
        assert_eq!(issue.number, 7);
        assert_eq!(issue.author, "octocat");
        assert_eq!(issue.labels[0].name, "bug");
        assert_eq!(issue.comments, 3);

        let pull_request = serde_json::json!({
            "id": 1,
            "pull_request": { "url": "https://api.github.com/repos/owner/repo/pulls/1" }
        });
        assert!(map_issue(&pull_request).is_none());
    }

    #[test]
    fn derives_repo_slugs_from_repository_urls() {
        assert_eq!(
            repo_from_repository_url("https://api.github.com/repos/owner/repo"),
            Some("owner/repo".to_string())
        );
        assert_eq!(
            repo_from_repository_url("https://api.github.com/repos/owner/repo/"),
            Some("owner/repo".to_string())
        );
        assert_eq!(repo_from_repository_url(""), None);
    }

    #[test]
    fn validates_repo_slugs_and_editor_programs() {
        assert_eq!(validate_repo_slug("owner/name").unwrap(), ("owner", "name"));
        assert!(validate_repo_slug("owner").is_err());
        assert!(validate_repo_slug("owner/name/extra").is_err());
        assert!(validate_repo_slug("../name").is_err());
        assert!(validate_repo_slug("owner/..").is_err());
        assert_eq!(editor_program("vscode"), Some((&["code"][..], "VS Code")));
        assert_eq!(
            editor_program("cursor"),
            Some((&["cursor", "cursor-bin"][..], "Cursor"))
        );
        assert_eq!(
            editor_program("zed"),
            Some((&["zed", "zeditor"][..], "Zed"))
        );
        assert_eq!(editor_program("arc"), None);
        assert_eq!(editor_program("sh"), None);
        assert!(!editor_program("cursor")
            .unwrap()
            .0
            .contains(&"cursor-agent"));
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

    #[test]
    fn parses_github_accounts() {
        let account = parse_github_account(&serde_json::json!({
            "login": "octocat",
            "name": "  Mono Cat  ",
            "avatar_url": "https://avatars.githubusercontent.com/u/1",
            "html_url": "https://github.com/octocat"
        }))
        .expect("account parses");
        assert_eq!(account.login, "octocat");
        assert_eq!(account.name.as_deref(), Some("Mono Cat"));
        assert_eq!(
            account.avatar_url,
            "https://avatars.githubusercontent.com/u/1"
        );

        let no_name = parse_github_account(&serde_json::json!({
            "login": "octocat",
            "name": null,
            "avatar_url": "https://avatars.githubusercontent.com/u/1",
            "html_url": "https://github.com/octocat"
        }))
        .expect("account without name parses");
        assert_eq!(no_name.name, None);
        assert!(parse_github_account(&serde_json::json!({ "login": "" })).is_err());
    }

    #[test]
    fn selects_the_latest_secret_profile_gist() {
        let gists = serde_json::json!([
            {
                "id": "publicprofile",
                "description": PROFILE_GIST_DESCRIPTION,
                "public": true,
                "updated_at": "2026-12-20T10:00:00Z"
            },
            {
                "id": "othergist",
                "description": "Other",
                "public": false,
                "updated_at": "2026-12-22T10:00:00Z"
            },
            {
                "id": "oldprofile",
                "description": PROFILE_GIST_DESCRIPTION,
                "public": false,
                "updated_at": "2026-12-19T10:00:00Z"
            },
            {
                "id": "newprofile",
                "description": PROFILE_GIST_DESCRIPTION,
                "public": false,
                "updated_at": "2026-12-21T10:00:00Z"
            }
        ]);
        assert_eq!(
            select_profile_gist_id(&gists).as_deref(),
            Some("newprofile")
        );
        assert_eq!(select_profile_gist_id(&serde_json::json!([])), None);
    }

    #[test]
    fn parses_profile_gists_and_falls_back_to_updated_at() {
        let gist = serde_json::json!({
            "id": "abc123",
            "updated_at": "2026-12-21T10:00:00Z",
            "history": [{ "version": "deadbeef" }],
            "files": {
                PROFILE_GIST_FILE: {
                    "content": "{\"schemaVersion\":1}",
                    "truncated": false
                }
            }
        });
        let parsed = parse_profile_gist(&gist).expect("gist parses");
        assert_eq!(parsed.id, "abc123");
        assert_eq!(parsed.revision, "deadbeef");
        assert_eq!(parsed.updated_at, "2026-12-21T10:00:00Z");
        assert_eq!(parsed.content, "{\"schemaVersion\":1}");

        let fallback = serde_json::json!({
            "id": "abc123",
            "updated_at": "2026-12-21T10:00:00Z",
            "files": { PROFILE_GIST_FILE: { "content": "{}" } }
        });
        assert_eq!(
            parse_profile_gist(&fallback).unwrap().revision,
            "2026-12-21T10:00:00Z"
        );

        let missing = serde_json::json!({
            "id": "abc123",
            "updated_at": "2026-12-21T10:00:00Z",
            "files": {}
        });
        assert!(parse_profile_gist(&missing).is_err());

        let truncated = serde_json::json!({
            "id": "abc123",
            "updated_at": "2026-12-21T10:00:00Z",
            "files": {
                PROFILE_GIST_FILE: { "content": "{}", "truncated": true }
            }
        });
        assert!(parse_profile_gist(&truncated).is_err());
    }

    #[test]
    fn validates_profile_content_and_builds_private_payloads() {
        let payload = build_profile_gist_payload("{\"schemaVersion\":1}").expect("payload builds");
        let parsed: serde_json::Value = serde_json::from_str(&payload).unwrap();
        assert_eq!(parsed["description"], PROFILE_GIST_DESCRIPTION);
        assert_eq!(parsed["public"], false);
        assert_eq!(
            parsed["files"][PROFILE_GIST_FILE]["content"],
            "{\"schemaVersion\":1}"
        );
        assert!(validate_profile_content("not json").is_err());
        assert!(validate_profile_content("").is_err());
        let oversized = "a".repeat(MAX_PROFILE_CONTENT_BYTES + 1);
        assert!(validate_profile_content(&oversized).is_err());
        assert!(build_profile_gist_payload(&oversized).is_err());
    }

    #[test]
    fn rejects_truncated_and_oversized_profile_gist_content() {
        let oversized = format!(
            "{{\"schemaVersion\":1,\"padding\":\"{}\"}}",
            "a".repeat(MAX_PROFILE_CONTENT_BYTES)
        );
        let gist = serde_json::json!({
            "id": "abc123",
            "updated_at": "2026-12-21T10:00:00Z",
            "files": {
                PROFILE_GIST_FILE: { "content": oversized, "truncated": false }
            }
        });
        assert!(parse_profile_gist(&gist).is_err());
    }

    #[test]
    fn skips_non_executable_editor_candidates() {
        let dir = test_dir("editor-exec");
        let file = dir.join("editor");
        fs::write(&file, "").unwrap();
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            fs::set_permissions(&file, fs::Permissions::from_mode(0o644)).unwrap();
            assert!(!is_executable_file(&file));
            fs::set_permissions(&file, fs::Permissions::from_mode(0o755)).unwrap();
        }
        assert!(is_executable_file(&file));
        assert!(!is_executable_file(&dir));
        let _ = fs::remove_dir_all(dir);
    }
}
