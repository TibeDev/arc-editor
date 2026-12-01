use serde::Serialize;
use std::fs;
use std::path::{Component, Path, PathBuf};

const MAX_TEXT_BYTES: u64 = 2 * 1024 * 1024;
const MAX_IMAGE_BYTES: u64 = 25 * 1024 * 1024;

const IGNORED_NAMES: &[&str] = &[
    "node_modules",
    ".git",
    "dist",
    "build",
    ".next",
    "target",
    "__pycache__",
    ".venv",
    "venv",
    ".cache",
];

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Entry {
    pub name: String,
    pub path: String,
    pub kind: String,
    pub size: u64,
}

pub fn resolve(root: &Path, relative: &str) -> Result<PathBuf, String> {
    if relative.contains('\0') {
        return Err("Invalid path.".to_string());
    }
    let relative = relative.trim_start_matches('/');
    if Path::new(relative).is_absolute() {
        return Err("Path must be relative.".to_string());
    }
    for component in Path::new(relative).components() {
        match component {
            Component::Normal(name) => {
                if name.to_string_lossy().starts_with('.') {
                    return Err("Hidden files are not available remotely.".to_string());
                }
            }
            Component::CurDir => {}
            _ => return Err("Path traversal is not allowed.".to_string()),
        }
    }
    let canonical_root = root
        .canonicalize()
        .map_err(|error| format!("Workspace unavailable: {error}"))?;
    let joined = canonical_root.join(relative);
    let canonical = joined
        .canonicalize()
        .map_err(|error| format!("File not found: {error}"))?;
    if !canonical.starts_with(&canonical_root) {
        return Err("Path is outside the workspace.".to_string());
    }
    if has_hidden_component(&canonical_root, &canonical) {
        return Err("Hidden files are not available remotely.".to_string());
    }
    Ok(canonical)
}

fn has_hidden_component(root: &Path, canonical: &Path) -> bool {
    canonical
        .strip_prefix(root)
        .map(|relative| {
            relative
                .components()
                .any(|component| component.as_os_str().to_string_lossy().starts_with('.'))
        })
        .unwrap_or(true)
}

pub fn list(root: &Path, relative: &str) -> Result<Vec<Entry>, String> {
    let root_canonical = root
        .canonicalize()
        .map_err(|error| format!("Workspace unavailable: {error}"))?;
    let directory = if relative.trim_matches('/').is_empty() {
        root_canonical.clone()
    } else {
        resolve(&root_canonical, relative)?
    };
    if !directory.is_dir() {
        return Err("Not a directory.".to_string());
    }
    let mut entries = Vec::new();
    for item in fs::read_dir(&directory).map_err(|error| error.to_string())? {
        let Ok(item) = item else { continue };
        let name = item.file_name().to_string_lossy().into_owned();
        if name.starts_with('.') || IGNORED_NAMES.contains(&name.as_str()) {
            continue;
        }
        let Ok(metadata) = item.metadata() else {
            continue;
        };
        let Ok(canonical) = item.path().canonicalize() else {
            continue;
        };
        if !canonical.starts_with(&root_canonical)
            || has_hidden_component(&root_canonical, &canonical)
        {
            continue;
        }
        let Ok(stripped) = canonical.strip_prefix(&root_canonical) else {
            continue;
        };
        let kind = if metadata.is_dir() {
            "directory"
        } else {
            "file"
        };
        entries.push(Entry {
            name,
            path: stripped.to_string_lossy().replace('\\', "/"),
            kind: kind.to_string(),
            size: metadata.len(),
        });
    }
    entries.sort_by(|a, b| {
        let rank = |entry: &Entry| if entry.kind == "directory" { 0 } else { 1 };
        rank(a)
            .cmp(&rank(b))
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
    });
    Ok(entries)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileMeta {
    pub path: String,
    pub kind: String,
    pub size: u64,
    pub mime: String,
    pub modified: Option<u64>,
}

pub fn meta(root: &Path, relative: &str) -> Result<FileMeta, String> {
    let path = resolve(root, relative)?;
    let metadata = fs::metadata(&path).map_err(|error| error.to_string())?;
    if metadata.is_dir() {
        return Ok(FileMeta {
            path: relative.to_string(),
            kind: "directory".to_string(),
            size: 0,
            mime: "inode/directory".to_string(),
            modified: modified_ms(&metadata),
        });
    }
    let mime = mime_for(&path);
    Ok(FileMeta {
        path: relative.to_string(),
        kind: "file".to_string(),
        size: metadata.len(),
        mime: mime.to_string(),
        modified: modified_ms(&metadata),
    })
}

fn modified_ms(metadata: &fs::Metadata) -> Option<u64> {
    metadata
        .modified()
        .ok()
        .and_then(|time| time.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|duration| duration.as_millis() as u64)
}

pub fn mime_for(path: &Path) -> &'static str {
    let ext = path
        .extension()
        .and_then(|value| value.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    match ext.as_str() {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "bmp" => "image/bmp",
        "ico" => "image/x-icon",
        "avif" => "image/avif",
        _ => "text/plain; charset=utf-8",
    }
}

pub fn is_image(path: &Path) -> bool {
    mime_for(path).starts_with("image/")
}

pub fn read_file(root: &Path, relative: &str) -> Result<(Vec<u8>, String), String> {
    let path = resolve(root, relative)?;
    let metadata = fs::metadata(&path).map_err(|error| error.to_string())?;
    if !metadata.is_file() {
        return Err("Not a file.".to_string());
    }
    let image = is_image(&path);
    let limit = if image {
        MAX_IMAGE_BYTES
    } else {
        MAX_TEXT_BYTES
    };
    if metadata.len() > limit {
        return Err(if image {
            "Image is too large to preview.".to_string()
        } else {
            "File is too large to preview.".to_string()
        });
    }
    let bytes = fs::read(&path).map_err(|error| error.to_string())?;
    if image {
        return Ok((bytes, mime_for(&path).to_string()));
    }
    let text = String::from_utf8(bytes).map_err(|_| {
        "This file is binary and cannot be previewed. Download it instead.".to_string()
    })?;
    Ok((text.into_bytes(), mime_for(&path).to_string()))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn workspace() -> PathBuf {
        let unique = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|duration| duration.as_nanos())
            .unwrap_or(0);
        let root = std::env::temp_dir().join(format!("arc-remote-fs-{unique}"));
        let _ = fs::remove_dir_all(&root);
        fs::create_dir_all(root.join("src")).unwrap();
        fs::write(root.join("src").join("main.ts"), "hello").unwrap();
        fs::write(root.join(".env"), "secret").unwrap();
        root
    }

    #[test]
    fn rejects_traversal_absolute_and_hidden_paths() {
        let root = workspace();
        assert!(resolve(&root, "../etc/passwd").is_err());
        assert!(resolve(&root, "/etc/passwd").is_err());
        assert!(resolve(&root, ".env").is_err());
        assert!(resolve(&root, "src/main.ts").is_ok());
    }

    #[cfg(unix)]
    #[test]
    fn symlinks_to_hidden_files_are_not_readable() {
        let root = workspace();
        std::os::unix::fs::symlink("../.env", root.join("src").join("link")).unwrap();
        assert!(resolve(&root, "src/link").is_err());
        assert!(read_file(&root, "src/link").is_err());
        let names: Vec<String> = list(&root, "src")
            .unwrap()
            .into_iter()
            .map(|entry| entry.name)
            .collect();
        assert!(!names.contains(&"link".to_string()));
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn lists_without_hidden_or_ignored_entries() {
        let root = workspace();
        fs::create_dir_all(root.join("node_modules")).unwrap();
        let entries = list(&root, "").unwrap();
        let names: Vec<String> = entries.into_iter().map(|entry| entry.name).collect();
        assert!(names.contains(&"src".to_string()));
        assert!(!names.contains(&".env".to_string()));
        assert!(!names.contains(&"node_modules".to_string()));
    }

    #[test]
    fn reads_text_and_rejects_binary() {
        let root = workspace();
        let (bytes, mime) = read_file(&root, "src/main.ts").unwrap();
        assert_eq!(bytes, b"hello");
        assert!(mime.starts_with("text/plain"));
        fs::write(root.join("image.bin"), [0xff, 0xfe, 0xfd]).unwrap();
        assert!(read_file(&root, "image.bin").is_err());
    }
}
