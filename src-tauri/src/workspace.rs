use crate::*;

pub(crate) use crate::traversal::workspace_scan_files;

#[derive(Default)]
pub struct WorkspaceState(pub Mutex<Option<PathBuf>>);

#[derive(Default)]
pub(crate) struct PickedWorkspaces(pub(crate) Mutex<HashSet<PathBuf>>);

const WORKSPACE_ACCESS_VERSION: u32 = 1;
const WORKSPACE_ACCESS_FILE: &str = "workspace-access.json";

#[derive(serde::Serialize, serde::Deserialize)]
struct WorkspaceAccessFile {
    version: u32,
    roots: Vec<String>,
}

fn workspace_access_path(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    Ok(app
        .path()
        .app_data_dir()
        .map_err(|error| error.to_string())?
        .join(WORKSPACE_ACCESS_FILE))
}

fn read_workspace_access_roots(path: &Path) -> Vec<PathBuf> {
    let Ok(text) = fs::read_to_string(path) else {
        return Vec::new();
    };
    let Ok(file) = serde_json::from_str::<WorkspaceAccessFile>(&text) else {
        return Vec::new();
    };
    if file.version != WORKSPACE_ACCESS_VERSION {
        return Vec::new();
    }
    let mut seen = HashSet::new();
    file.roots
        .into_iter()
        .filter_map(|root| dunce::canonicalize(root).ok())
        .filter(|root| root.is_dir())
        .filter(|root| seen.insert(root.clone()))
        .collect()
}

pub(crate) fn restore_workspace_access(app: &tauri::AppHandle) {
    let Ok(path) = workspace_access_path(app) else {
        return;
    };
    let scope = app.fs_scope();
    for root in read_workspace_access_roots(&path) {
        if let Err(error) = scope.allow_directory(&root, true) {
            eprintln!("[workspace] could not restore folder access: {error}");
        }
    }
}

fn persist_workspace_access(app: &tauri::AppHandle, root: &Path) -> Result<(), String> {
    let path = workspace_access_path(app)?;
    let mut roots = read_workspace_access_roots(&path);
    if roots.iter().any(|existing| existing == root) {
        return Ok(());
    }
    roots.push(root.to_path_buf());
    let file = WorkspaceAccessFile {
        version: WORKSPACE_ACCESS_VERSION,
        roots: roots
            .iter()
            .map(|root| root.to_string_lossy().into_owned())
            .collect(),
    };
    let body = serde_json::to_vec_pretty(&file).map_err(|error| error.to_string())?;
    crate::fsutil::write_private_file(&path, &body).map_err(|error| error.to_string())
}

#[tauri::command]
pub(crate) async fn workspace_pick(app: tauri::AppHandle) -> Result<Option<String>, String> {
    let dialog = app.dialog().file().set_title("Open workspace");
    let folder = if let Some(window) = app.get_webview_window("main") {
        dialog.set_parent(&window).blocking_pick_folder()
    } else {
        dialog.blocking_pick_folder()
    };
    let Some(folder) = folder else {
        return Ok(None);
    };
    let path = folder.into_path().map_err(|error| error.to_string())?;
    if let Ok(canonical) = dunce::canonicalize(&path) {
        app.state::<PickedWorkspaces>()
            .0
            .lock_or_recover()
            .insert(canonical);
    }
    Ok(Some(path.to_string_lossy().into_owned()))
}

pub(crate) static SAVE_PROMPT_BUSY: AtomicBool = AtomicBool::new(false);

pub(crate) struct SavePromptGuard;

impl Drop for SavePromptGuard {
    fn drop(&mut self) {
        SAVE_PROMPT_BUSY.store(false, Ordering::Release);
    }
}

#[tauri::command]
pub(crate) async fn save_builder_prompt(
    app: tauri::AppHandle,
    file_name: String,
    content: String,
) -> Result<Option<String>, String> {
    if SAVE_PROMPT_BUSY.swap(true, Ordering::AcqRel) {
        return Err("A save dialog is already open.".into());
    }
    let _guard = SavePromptGuard;
    let dialog = app
        .dialog()
        .file()
        .set_title("Save Arc build prompt")
        .set_file_name(&file_name)
        .add_filter("Markdown", &["md"]);
    let selected = if let Some(window) = app.get_webview_window("main") {
        dialog.set_parent(&window).blocking_save_file()
    } else {
        dialog.blocking_save_file()
    };
    let Some(selected) = selected else {
        return Ok(None);
    };
    let path = selected.into_path().map_err(|error| error.to_string())?;
    std::fs::write(&path, content).map_err(|error| format!("Could not save prompt: {error}"))?;
    Ok(Some(path.to_string_lossy().into_owned()))
}

#[tauri::command]
pub(crate) fn workspace_access_allowed(
    app: tauri::AppHandle,
    root: String,
) -> Result<bool, String> {
    let root =
        dunce::canonicalize(root).map_err(|error| format!("Could not access folder: {error}"))?;
    Ok(app.fs_scope().is_allowed(root))
}

#[tauri::command(async)]
pub(crate) fn workspace_grant_access(app: tauri::AppHandle, root: String) -> Result<bool, String> {
    let root =
        dunce::canonicalize(root).map_err(|error| format!("Could not access folder: {error}"))?;
    if !root.is_dir() {
        return Err("Workspace path is not a folder.".to_string());
    }
    let scope = app.fs_scope();
    if scope.is_allowed(&root) {
        return Ok(true);
    }
    let picked = app
        .state::<PickedWorkspaces>()
        .0
        .lock_or_recover()
        .contains(&root);
    if !picked && !confirm_workspace_access(&app, &root) {
        return Ok(false);
    }
    scope
        .allow_directory(&root, true)
        .map_err(|error| error.to_string())?;
    if let Err(error) = persist_workspace_access(&app, &root) {
        eprintln!("[workspace] could not remember folder access: {error}");
    }
    Ok(true)
}

pub(crate) fn confirm_workspace_access(app: &tauri::AppHandle, root: &Path) -> bool {
    use tauri_plugin_dialog::{MessageDialogButtons, MessageDialogKind};
    let dialog = app
        .dialog()
        .message(format!(
            "Arc needs permission to read and edit files in this folder and its subfolders:\n\n{}\n\nArc will remember this folder next time it starts.",
            root.display()
        ))
        .title("Allow folder access?")
        .kind(MessageDialogKind::Warning)
        .buttons(MessageDialogButtons::OkCancelCustom(
            "Allow".to_string(),
            "Cancel".to_string(),
        ));
    let dialog = match app.get_webview_window("main") {
        Some(window) => dialog.parent(&window),
        None => dialog,
    };
    dialog.blocking_show()
}

#[derive(serde::Deserialize)]
pub(crate) struct HiddenPathGrant {
    pub(crate) path: String,
    pub(crate) directory: bool,
}

#[tauri::command]
pub(crate) fn workspace_allow_hidden_paths(
    app: tauri::AppHandle,
    root: String,
    paths: Vec<HiddenPathGrant>,
) -> Result<(), String> {
    if paths.is_empty() {
        return Ok(());
    }
    let root = dunce::canonicalize(root)
        .map_err(|error| format!("Could not access workspace: {error}"))?;
    let scope = app.fs_scope();
    for entry in paths {
        let path = dunce::canonicalize(entry.path)
            .map_err(|error| format!("Could not access hidden path: {error}"))?;
        if !path.starts_with(&root) {
            return Err("Hidden path is outside the workspace.".to_string());
        }
        if scope.is_allowed(&path) {
            continue;
        }
        if entry.directory {
            scope
                .allow_directory(path, true)
                .map_err(|error| error.to_string())?;
        } else {
            scope.allow_file(path).map_err(|error| error.to_string())?;
        }
    }
    Ok(())
}

#[tauri::command]
pub(crate) fn workspace_set_current(
    app: tauri::AppHandle,
    state: State<'_, WorkspaceState>,
    root: String,
) -> Result<String, String> {
    let path = dunce::canonicalize(root.trim())
        .map_err(|error| format!("Could not access workspace: {error}"))?;
    if !path.is_dir() {
        return Err("Workspace path is not a folder.".to_string());
    }
    let value = path.to_string_lossy().into_owned();
    *state.0.lock_or_recover() = Some(path);
    let _ = app.emit(
        "workspace://changed",
        serde_json::json!({ "workspace": value }),
    );
    Ok(value)
}

#[derive(Serialize)]
pub(crate) struct ImportResult {
    pub(crate) name: String,
    pub(crate) path: Option<String>,
    pub(crate) error: Option<String>,
}

#[tauri::command]
pub(crate) async fn workspace_import_paths(
    app: tauri::AppHandle,
    workspace: String,
    destination: String,
    sources: Vec<String>,
) -> Result<Vec<ImportResult>, String> {
    let workspace = dunce::canonicalize(workspace)
        .map_err(|error| format!("Could not access workspace: {error}"))?;
    if !workspace.is_dir() {
        return Err("Workspace path is not a folder.".to_string());
    }
    if !app.fs_scope().is_allowed(&workspace) {
        return Err("Workspace is outside approved access.".to_string());
    }
    let destination = dunce::canonicalize(workspace.join(destination))
        .map_err(|error| format!("Could not access destination: {error}"))?;
    if !destination_within_workspace(&workspace, &destination) {
        return Err("Destination is outside the workspace.".to_string());
    }
    if !destination.is_dir() {
        return Err("Destination is not a folder.".to_string());
    }
    tauri::async_runtime::spawn_blocking(move || {
        import_workspace_paths(&workspace, &destination, &sources)
    })
    .await
    .map_err(|error| error.to_string())
}

pub(crate) fn destination_within_workspace(workspace: &Path, destination: &Path) -> bool {
    destination.starts_with(workspace)
}

pub(crate) fn import_workspace_paths(
    workspace: &Path,
    destination: &Path,
    sources: &[String],
) -> Vec<ImportResult> {
    sources
        .iter()
        .map(|source| import_workspace_path(workspace, destination, source))
        .collect()
}

pub(crate) fn import_workspace_path(
    workspace: &Path,
    destination: &Path,
    source: &str,
) -> ImportResult {
    let source_path = PathBuf::from(source);
    let name = source_path
        .file_name()
        .map(|name| name.to_os_string())
        .unwrap_or_default();
    let name_text = if name.is_empty() {
        source.to_string()
    } else {
        name.to_string_lossy().into_owned()
    };
    let fail = |error: String| ImportResult {
        name: name_text.clone(),
        path: None,
        error: Some(error),
    };
    if name.is_empty() || name == std::ffi::OsStr::new(".") || name == std::ffi::OsStr::new("..") {
        return fail("Source has no usable file name.".to_string());
    }
    let metadata = match fs::symlink_metadata(&source_path) {
        Ok(metadata) => metadata,
        Err(error) => return fail(format!("Could not read source: {error}")),
    };
    if metadata.file_type().is_symlink() {
        return fail("Symbolic links are not imported.".to_string());
    }
    if !metadata.is_file() && !metadata.is_dir() {
        return fail("Only regular files and folders can be imported.".to_string());
    }
    let source_path = match dunce::canonicalize(&source_path) {
        Ok(path) => path,
        Err(error) => return fail(format!("Could not resolve source: {error}")),
    };
    let is_directory = metadata.is_dir();
    if is_directory && destination.starts_with(&source_path) {
        return fail("Cannot copy a folder into itself or one of its subfolders.".to_string());
    }
    let target = unique_import_destination(destination, &name, is_directory);
    let mut skipped = Vec::new();
    let copied = if is_directory {
        copy_import_directory(&source_path, &target, &mut skipped)
    } else {
        fs::copy(&source_path, &target)
            .map(|_| ())
            .map_err(|error| format!("Could not copy file: {error}"))
    };
    match copied {
        Ok(()) => ImportResult {
            name: name_text,
            path: Some(relative_import_path(workspace, &target)),
            error: if skipped.is_empty() {
                None
            } else {
                Some(format!("Skipped {} unsupported item(s).", skipped.len()))
            },
        },
        Err(error) => {
            if is_directory {
                let _ = fs::remove_dir_all(&target);
            } else {
                let _ = fs::remove_file(&target);
            }
            fail(error)
        }
    }
}

pub(crate) fn relative_import_path(workspace: &Path, path: &Path) -> String {
    path.strip_prefix(workspace)
        .unwrap_or(path)
        .to_string_lossy()
        .replace('\\', "/")
}

pub(crate) fn copy_import_directory(
    source: &Path,
    destination: &Path,
    skipped: &mut Vec<PathBuf>,
) -> Result<(), String> {
    fs::create_dir_all(destination).map_err(|error| format!("Could not create folder: {error}"))?;
    for entry in fs::read_dir(source).map_err(|error| format!("Could not read folder: {error}"))? {
        let entry = entry.map_err(|error| format!("Could not read folder entry: {error}"))?;
        let path = entry.path();
        let file_type = entry
            .file_type()
            .map_err(|error| format!("Could not inspect entry: {error}"))?;
        if file_type.is_symlink() || (!file_type.is_file() && !file_type.is_dir()) {
            skipped.push(path);
            continue;
        }
        let target = destination.join(entry.file_name());
        if file_type.is_dir() {
            copy_import_directory(&path, &target, skipped)?;
        } else {
            fs::copy(&path, &target)
                .map_err(|error| format!("Could not copy {}: {error}", path.display()))?;
        }
    }
    Ok(())
}

pub(crate) fn import_name(
    name: &std::ffi::OsStr,
    is_directory: bool,
    index: usize,
) -> std::ffi::OsString {
    if index == 0 {
        return name.to_os_string();
    }
    let suffix = if index == 1 {
        " copy".to_string()
    } else {
        format!(" copy {index}")
    };
    let path = Path::new(name);
    let stem = path.file_stem().unwrap_or(name);
    let extension = if is_directory { None } else { path.extension() };
    let mut result = if is_directory {
        name.to_os_string()
    } else {
        stem.to_os_string()
    };
    result.push(suffix);
    if let Some(extension) = extension {
        result.push(".");
        result.push(extension);
    }
    result
}

pub(crate) fn unique_import_destination(
    directory: &Path,
    name: &std::ffi::OsStr,
    is_directory: bool,
) -> PathBuf {
    let mut index = 0;
    loop {
        let candidate = directory.join(import_name(name, is_directory, index));
        if fs::symlink_metadata(&candidate).is_err() {
            return candidate;
        }
        index += 1;
    }
}

#[derive(Serialize)]
pub(crate) struct WorkspaceFileContent {
    size: u64,
    content: String,
}

fn read_workspace_file_content(path: &Path) -> Result<WorkspaceFileContent, String> {
    let target = dunce::canonicalize(path)
        .map_err(|error| format!("Could not open {}: {error}", path.display()))?;
    if target.is_dir() {
        return Err("Cannot read a directory as a file.".to_string());
    }
    let bytes = fs::read(&target)
        .map_err(|error| format!("Could not read {}: {error}", target.display()))?;
    Ok(WorkspaceFileContent {
        size: bytes.len() as u64,
        content: String::from_utf8_lossy(&bytes).into_owned(),
    })
}

#[tauri::command(async)]
pub(crate) fn workspace_read_file(
    app: tauri::AppHandle,
    path: String,
) -> Result<WorkspaceFileContent, String> {
    let target = PathBuf::from(&path);
    if !app.fs_scope().is_allowed(&target) {
        return Err(format!("Reading {path} is not allowed."));
    }
    let resolved =
        dunce::canonicalize(&target).map_err(|error| format!("Could not open {path}: {error}"))?;
    if !app.fs_scope().is_allowed(&resolved) {
        return Err(format!("Reading {path} is not allowed."));
    }
    read_workspace_file_content(&resolved)
}

#[tauri::command(async)]
pub(crate) fn workspace_save_file(
    app: tauri::AppHandle,
    path: String,
    content: String,
) -> Result<(), String> {
    let target = PathBuf::from(&path);
    if !app.fs_scope().is_allowed(&target) {
        return Err(format!("Saving {path} is not allowed."));
    }
    save_file_preserving(&target, content.as_bytes())
}

pub(crate) static SAVE_TEMP_COUNTER: AtomicU64 = AtomicU64::new(0);

pub(crate) fn save_file_preserving(path: &Path, content: &[u8]) -> Result<(), String> {
    let target = match dunce::canonicalize(path) {
        Ok(resolved) => resolved,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            if fs::symlink_metadata(path).is_ok() {
                fs::read_link(path)
                    .map(|link| match path.parent() {
                        Some(parent) if link.is_relative() => parent.join(link),
                        _ => link,
                    })
                    .map_err(|error| error.to_string())?
            } else {
                path.to_path_buf()
            }
        }
        Err(error) => return Err(error.to_string()),
    };
    let existing = fs::metadata(&target).ok();
    if let Some(metadata) = existing.as_ref() {
        if metadata.is_dir() {
            return Err("Cannot save over a directory.".to_string());
        }
        #[cfg(unix)]
        {
            use std::os::unix::fs::MetadataExt;
            if metadata.nlink() > 1 {
                let mut file = fs::OpenOptions::new()
                    .write(true)
                    .truncate(true)
                    .open(&target)
                    .map_err(|error| error.to_string())?;
                file.write_all(content).map_err(|error| error.to_string())?;
                return file.sync_all().map_err(|error| error.to_string());
            }
        }
    }
    let directory = target
        .parent()
        .ok_or_else(|| "File has no parent directory.".to_string())?;
    let name = target
        .file_name()
        .map(|name| name.to_string_lossy().into_owned())
        .unwrap_or_else(|| "file".to_string());
    let (temporary, mut file) = loop {
        let counter = SAVE_TEMP_COUNTER.fetch_add(1, Ordering::Relaxed);
        let candidate = directory.join(format!(
            ".{name}.{}-{}-{counter}.arc-tmp",
            std::process::id(),
            now_millis()
        ));
        match fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&candidate)
        {
            Ok(file) => break (candidate, file),
            Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(error) => return Err(error.to_string()),
        }
    };
    let result = (|| {
        file.write_all(content).map_err(|error| error.to_string())?;
        file.sync_all().map_err(|error| error.to_string())?;
        if let Some(metadata) = existing.as_ref() {
            fs::set_permissions(&temporary, metadata.permissions())
                .map_err(|error| error.to_string())?;
        }
        drop(file);
        fs::rename(&temporary, &target).map_err(|error| error.to_string())
    })();
    if result.is_err() {
        let _ = fs::remove_file(&temporary);
    }
    result
}

#[tauri::command(async)]
pub(crate) fn plugin_trash_path(app: tauri::AppHandle, path: String) -> Result<(), String> {
    let source = PathBuf::from(&path);
    if !source.exists() {
        return Err(format!("Path does not exist: {path}"));
    }
    let workspace = app.state::<WorkspaceState>().0.lock_or_recover().clone();
    let source = workspace_trash_source(workspace.as_deref(), &source)?;
    let cache = app
        .path()
        .app_cache_dir()
        .map_err(|error| error.to_string())?;
    let trash = cache.join("plugin-trash");
    fs::create_dir_all(&trash).map_err(|error| error.to_string())?;
    let now = now_millis();
    prune_plugin_trash(&trash, now);
    move_to_plugin_trash(&trash, &source, now)?;
    Ok(())
}

pub(crate) static PLUGIN_TRASH_COUNTER: AtomicU64 = AtomicU64::new(0);

pub(crate) fn move_to_plugin_trash(
    trash: &Path,
    source: &Path,
    now: u64,
) -> Result<PathBuf, String> {
    let name = source
        .file_name()
        .map(|name| name.to_string_lossy().into_owned())
        .unwrap_or_else(|| "item".to_string());
    let destination = loop {
        let counter = PLUGIN_TRASH_COUNTER.fetch_add(1, Ordering::Relaxed);
        let candidate = trash.join(format!("{now}-{counter}-{name}"));
        if fs::symlink_metadata(&candidate).is_err() {
            break candidate;
        }
    };
    if fs::rename(source, &destination).is_err() {
        if fs::symlink_metadata(&destination).is_ok() {
            return Err("Trash destination already exists.".to_string());
        }
        let metadata = fs::symlink_metadata(source).map_err(|error| error.to_string())?;
        let copied = if metadata.is_dir() {
            copy_directory(source, &destination)
        } else if metadata.file_type().is_symlink() {
            copy_symlink(source, &destination)
        } else {
            fs::OpenOptions::new()
                .write(true)
                .create_new(true)
                .open(&destination)
                .and_then(|_| fs::copy(source, &destination))
                .map(|_| ())
                .map_err(|error| error.to_string())
        };
        if let Err(error) = copied {
            if metadata.is_dir() {
                let _ = fs::remove_dir_all(&destination);
            } else {
                let _ = fs::remove_file(&destination);
            }
            return Err(error);
        }
        if metadata.is_dir() {
            fs::remove_dir_all(source).map_err(|error| error.to_string())?;
        } else {
            fs::remove_file(source).map_err(|error| error.to_string())?;
        }
    }
    Ok(destination)
}

pub(crate) fn plugin_trash_entry_millis(name: &str) -> Option<u64> {
    name.split('-').next()?.parse().ok()
}

pub(crate) const PLUGIN_TRASH_RETENTION_MS: u64 = 7 * 24 * 60 * 60 * 1000;

pub(crate) fn workspace_trash_source(
    workspace: Option<&Path>,
    source: &Path,
) -> Result<PathBuf, String> {
    let workspace = workspace.ok_or("Open a workspace before deleting files.")?;
    let workspace = dunce::canonicalize(workspace)
        .map_err(|error| format!("Could not resolve workspace: {error}"))?;
    let source =
        dunce::canonicalize(source).map_err(|error| format!("Could not resolve path: {error}"))?;
    if source == workspace {
        return Err("Cannot delete the workspace root.".to_string());
    }
    if !source.starts_with(&workspace) {
        return Err("Path is outside the workspace.".to_string());
    }
    Ok(source)
}

pub(crate) fn prune_plugin_trash(trash: &Path, now: u64) {
    let Ok(entries) = fs::read_dir(trash) else {
        return;
    };
    for entry in entries.flatten() {
        let Some(trashed_at) = plugin_trash_entry_millis(&entry.file_name().to_string_lossy())
        else {
            continue;
        };
        if now.saturating_sub(trashed_at) > PLUGIN_TRASH_RETENTION_MS {
            let path = entry.path();
            let is_dir = fs::symlink_metadata(&path)
                .map(|metadata| metadata.is_dir())
                .unwrap_or(false);
            if is_dir {
                let _ = fs::remove_dir_all(&path);
            } else {
                let _ = fs::remove_file(&path);
            }
        }
    }
}

pub(crate) fn copy_directory(source: &Path, destination: &Path) -> Result<(), String> {
    fs::create_dir(destination).map_err(|error| error.to_string())?;
    for entry in fs::read_dir(source)
        .map_err(|error| error.to_string())?
        .flatten()
    {
        let path = entry.path();
        let target = destination.join(entry.file_name());
        let file_type = entry.file_type().map_err(|error| error.to_string())?;
        if file_type.is_symlink() {
            copy_symlink(&path, &target)?;
        } else if file_type.is_dir() {
            copy_directory(&path, &target)?;
        } else {
            fs::copy(&path, &target).map_err(|error| error.to_string())?;
        }
    }
    Ok(())
}

#[cfg(unix)]
pub(crate) fn copy_symlink(source: &Path, destination: &Path) -> Result<(), String> {
    let target = fs::read_link(source).map_err(|error| error.to_string())?;
    std::os::unix::fs::symlink(target, destination).map_err(|error| error.to_string())
}

#[cfg(not(unix))]
pub(crate) fn copy_symlink(_source: &Path, _destination: &Path) -> Result<(), String> {
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_support::*;

    #[test]
    fn workspace_access_reads_trusted_roots() {
        let root = test_dir("workspace-access");
        let workspace = root.join("workspace");
        fs::create_dir_all(&workspace).unwrap();
        let path = root.join(WORKSPACE_ACCESS_FILE);
        let file = WorkspaceAccessFile {
            version: WORKSPACE_ACCESS_VERSION,
            roots: vec![
                workspace.to_string_lossy().into_owned(),
                workspace.to_string_lossy().into_owned(),
                root.join("missing").to_string_lossy().into_owned(),
            ],
        };
        fs::write(&path, serde_json::to_vec(&file).unwrap()).unwrap();

        assert_eq!(
            read_workspace_access_roots(&path),
            vec![dunce::canonicalize(&workspace).unwrap()]
        );
        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn workspace_access_ignores_other_versions() {
        let root = test_dir("workspace-access-version");
        let workspace = root.join("workspace");
        fs::create_dir_all(&workspace).unwrap();
        let path = root.join(WORKSPACE_ACCESS_FILE);
        let file = WorkspaceAccessFile {
            version: WORKSPACE_ACCESS_VERSION + 1,
            roots: vec![workspace.to_string_lossy().into_owned()],
        };
        fs::write(&path, serde_json::to_vec(&file).unwrap()).unwrap();

        assert!(read_workspace_access_roots(&path).is_empty());
        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn plugin_trash_stays_inside_the_workspace() {
        let root = std::env::temp_dir().join(format!(
            "arc-trash-scope-{}-{}",
            std::process::id(),
            now_millis()
        ));
        let workspace = root.join("workspace");
        let outside = root.join("outside");
        fs::create_dir_all(workspace.join("src")).unwrap();
        fs::create_dir_all(&outside).unwrap();
        fs::write(workspace.join("src/app.ts"), "a").unwrap();
        fs::write(outside.join("secret.txt"), "s").unwrap();

        let allowed =
            workspace_trash_source(Some(&workspace), &workspace.join("src/app.ts")).unwrap();
        assert_eq!(
            allowed,
            dunce::canonicalize(workspace.join("src/app.ts")).unwrap()
        );
        assert!(workspace_trash_source(None, &workspace.join("src/app.ts")).is_err());
        assert!(workspace_trash_source(Some(&workspace), &workspace).is_err());
        assert!(workspace_trash_source(Some(&workspace), &outside.join("secret.txt")).is_err());
        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn plugin_trash_keeps_items_with_old_mtimes() {
        let root = test_dir("trash-mtime");
        let trash = root.join("plugin-trash");
        fs::create_dir_all(&trash).unwrap();
        let source = root.join("old.txt");
        fs::write(&source, "old").unwrap();
        let old_time =
            SystemTime::now() - Duration::from_millis(PLUGIN_TRASH_RETENTION_MS + 60_000);
        let file = fs::OpenOptions::new().write(true).open(&source).unwrap();
        file.set_times(fs::FileTimes::new().set_modified(old_time))
            .unwrap();
        drop(file);
        let now = now_millis();
        let trashed = move_to_plugin_trash(&trash, &source, now).unwrap();
        prune_plugin_trash(&trash, now);
        assert!(trashed.exists());
        assert!(!source.exists());
        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn plugin_trash_prunes_entries_by_name_prefix() {
        let root = test_dir("trash-prune");
        let trash = root.join("plugin-trash");
        fs::create_dir_all(&trash).unwrap();
        let now = now_millis();
        let old = trash.join(format!(
            "{}-0-old.txt",
            now - PLUGIN_TRASH_RETENTION_MS - 1000
        ));
        let fresh = trash.join(format!("{now}-1-fresh.txt"));
        let unparsed = trash.join("notes.txt");
        let old_dir = trash.join(format!("{}-2-dir", now - PLUGIN_TRASH_RETENTION_MS - 1000));
        fs::write(&old, "old").unwrap();
        fs::write(&fresh, "fresh").unwrap();
        fs::write(&unparsed, "keep").unwrap();
        fs::create_dir_all(old_dir.join("inner")).unwrap();
        prune_plugin_trash(&trash, now);
        assert!(!old.exists());
        assert!(!old_dir.exists());
        assert!(fresh.exists());
        assert!(unparsed.exists());
        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn plugin_trash_keeps_same_named_items() {
        let root = test_dir("trash-collide");
        let trash = root.join("plugin-trash");
        fs::create_dir_all(&trash).unwrap();
        let now = now_millis();
        for content in ["first", "second"] {
            let dir = root.join(content);
            fs::create_dir_all(&dir).unwrap();
            let source = dir.join("same.txt");
            fs::write(&source, content).unwrap();
            move_to_plugin_trash(&trash, &source, now).unwrap();
        }
        let mut contents: Vec<String> = fs::read_dir(&trash)
            .unwrap()
            .flatten()
            .map(|entry| fs::read_to_string(entry.path()).unwrap())
            .collect();
        contents.sort();
        assert_eq!(contents, vec!["first".to_string(), "second".to_string()]);
        let _ = fs::remove_dir_all(root);
    }

    #[cfg(unix)]
    #[test]
    fn save_keeps_mode_symlinks_and_hard_links() {
        use std::os::unix::fs::{MetadataExt, PermissionsExt};
        let root = test_dir("save-preserve");
        let script = root.join("run.sh");
        fs::write(&script, "old").unwrap();
        fs::set_permissions(&script, fs::Permissions::from_mode(0o755)).unwrap();
        save_file_preserving(&script, b"new").unwrap();
        assert_eq!(fs::read_to_string(&script).unwrap(), "new");
        assert_eq!(
            fs::metadata(&script).unwrap().permissions().mode() & 0o777,
            0o755
        );

        let real = root.join("real.txt");
        let link = root.join("link.txt");
        fs::write(&real, "old").unwrap();
        std::os::unix::fs::symlink("real.txt", &link).unwrap();
        save_file_preserving(&link, b"through link").unwrap();
        assert!(fs::symlink_metadata(&link)
            .unwrap()
            .file_type()
            .is_symlink());
        assert_eq!(fs::read_to_string(&real).unwrap(), "through link");

        let first = root.join("first.txt");
        let second = root.join("second.txt");
        fs::write(&first, "old").unwrap();
        fs::hard_link(&first, &second).unwrap();
        save_file_preserving(&first, b"shared").unwrap();
        assert_eq!(fs::metadata(&first).unwrap().nlink(), 2);
        assert_eq!(fs::read_to_string(&second).unwrap(), "shared");

        let fresh = root.join("fresh.txt");
        save_file_preserving(&fresh, b"created").unwrap();
        assert_eq!(fs::read_to_string(&fresh).unwrap(), "created");
        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn failed_save_leaves_no_temp_file() {
        let root = test_dir("save-fail");
        let missing = root.join("missing-dir").join("file.txt");
        assert!(save_file_preserving(&missing, b"x").is_err());
        let target = root.join("dir-target");
        fs::create_dir_all(&target).unwrap();
        assert!(save_file_preserving(&target, b"x").is_err());
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let readonly = root.join("readonly");
            fs::create_dir_all(&readonly).unwrap();
            let file = readonly.join("file.txt");
            fs::write(&file, "old").unwrap();
            fs::set_permissions(&readonly, fs::Permissions::from_mode(0o555)).unwrap();
            let result = save_file_preserving(&file, b"new");
            fs::set_permissions(&readonly, fs::Permissions::from_mode(0o755)).unwrap();
            if result.is_err() {
                assert_eq!(fs::read_to_string(&file).unwrap(), "old");
            }
            let leftovers: Vec<_> = fs::read_dir(&readonly)
                .unwrap()
                .flatten()
                .filter(|entry| entry.file_name().to_string_lossy().ends_with(".arc-tmp"))
                .collect();
            assert!(leftovers.is_empty());
        }
        let leftovers: Vec<_> = fs::read_dir(&root)
            .unwrap()
            .flatten()
            .filter(|entry| entry.file_name().to_string_lossy().ends_with(".arc-tmp"))
            .collect();
        assert!(leftovers.is_empty());
        let _ = fs::remove_dir_all(root);
    }

    #[cfg(unix)]
    #[test]
    fn copy_directory_does_not_follow_symlinked_directories() {
        let root = test_dir("trash-symlink");
        let outside = root.join("outside");
        fs::create_dir_all(&outside).unwrap();
        fs::write(outside.join("secret.txt"), "s").unwrap();
        let source = root.join("source");
        fs::create_dir_all(&source).unwrap();
        fs::write(source.join("file.txt"), "f").unwrap();
        std::os::unix::fs::symlink(&outside, source.join("link")).unwrap();
        let destination = root.join("copy");
        copy_directory(&source, &destination).unwrap();
        assert_eq!(
            fs::read_to_string(destination.join("file.txt")).unwrap(),
            "f"
        );
        let link = fs::symlink_metadata(destination.join("link")).unwrap();
        assert!(link.file_type().is_symlink());
        assert_eq!(fs::read_link(destination.join("link")).unwrap(), outside);
        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn import_names_use_copy_suffixes() {
        use std::ffi::{OsStr, OsString};
        assert_eq!(
            import_name(OsStr::new("index.html"), false, 0),
            OsString::from("index.html")
        );
        assert_eq!(
            import_name(OsStr::new("index.html"), false, 1),
            OsString::from("index copy.html")
        );
        assert_eq!(
            import_name(OsStr::new("index.html"), false, 2),
            OsString::from("index copy 2.html")
        );
        assert_eq!(
            import_name(OsStr::new("assets"), true, 1),
            OsString::from("assets copy")
        );
        assert_eq!(
            import_name(OsStr::new(".env"), false, 1),
            OsString::from(".env copy")
        );
    }

    #[test]
    fn import_destinations_stay_inside_the_workspace() {
        let workspace = Path::new("/tmp/arc-workspace");
        assert!(destination_within_workspace(
            workspace,
            Path::new("/tmp/arc-workspace/src")
        ));
        assert!(!destination_within_workspace(
            workspace,
            Path::new("/tmp/arc-workspace-evil")
        ));
    }

    #[test]
    fn import_destinations_skip_existing_names() {
        use std::ffi::OsStr;
        let root = std::env::temp_dir().join(format!(
            "arc-import-name-{}-{}",
            std::process::id(),
            now_millis()
        ));
        fs::create_dir_all(&root).unwrap();
        fs::write(root.join("app.ts"), "a").unwrap();
        fs::write(root.join("app copy.ts"), "b").unwrap();
        assert_eq!(
            unique_import_destination(&root, OsStr::new("app.ts"), false),
            root.join("app copy 2.ts")
        );
        let _ = fs::remove_dir_all(root);
    }

    #[cfg(unix)]
    #[test]
    fn import_skips_symlinks_and_special_files() {
        use std::ffi::CString;
        use std::os::unix::fs::symlink;
        let root = std::env::temp_dir().join(format!(
            "arc-import-special-{}-{}",
            std::process::id(),
            now_millis()
        ));
        let source = root.join("source");
        let destination = root.join("destination");
        fs::create_dir_all(&source).unwrap();
        fs::create_dir_all(&destination).unwrap();
        fs::write(source.join("file.txt"), "x").unwrap();
        symlink("file.txt", source.join("link.txt")).unwrap();
        let pipe = source.join("pipe");
        let pipe_path = CString::new(pipe.to_string_lossy().as_bytes()).unwrap();
        assert_eq!(unsafe { libc::mkfifo(pipe_path.as_ptr(), 0o600) }, 0);
        let result = import_workspace_path(&root, &destination, source.to_str().unwrap());
        assert_eq!(result.path.as_deref(), Some("destination/source"));
        assert!(result
            .error
            .unwrap()
            .contains("Skipped 2 unsupported item(s)"));
        assert!(destination.join("source/file.txt").exists());
        assert!(!destination.join("source/link.txt").exists());
        assert!(!destination.join("source/pipe").exists());
        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn reads_workspace_file_content_with_byte_size() {
        let root = test_dir("read-content");
        let file = root.join("notes.txt");
        fs::write(&file, "hello\n").unwrap();
        let loaded = read_workspace_file_content(&file).unwrap();
        assert_eq!(loaded.size, 6);
        assert_eq!(loaded.content, "hello\n");
        assert!(read_workspace_file_content(&root).is_err());
        let _ = fs::remove_dir_all(root);
    }
}
