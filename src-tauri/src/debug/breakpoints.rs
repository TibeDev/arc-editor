use std::collections::HashMap;

use tauri::Manager;

use crate::fsutil::write_private_file;

const BREAKPOINTS_VERSION: u32 = 1;

#[derive(serde::Serialize, serde::Deserialize, Clone, Debug, Default)]
struct StoredBreakpoints {
    #[serde(default)]
    version: u32,
    #[serde(default)]
    breakpoints: HashMap<String, Vec<u32>>,
}

fn hash_workspace(workspace: &str) -> String {
    use sha2::{Digest, Sha256};
    let digest = Sha256::digest(workspace.as_bytes());
    const DIGITS: &[u8; 16] = b"0123456789abcdef";
    let mut output = String::with_capacity(digest.len() * 2);
    for byte in digest {
        output.push(DIGITS[(byte >> 4) as usize] as char);
        output.push(DIGITS[(byte & 0x0f) as usize] as char);
    }
    output
}

fn canonical_workspace(workspace: &str) -> Result<String, String> {
    let canonical = dunce::canonicalize(workspace)
        .map_err(|error| format!("Could not access workspace: {error}"))?;
    Ok(canonical.to_string_lossy().into_owned())
}

fn trim_separators(value: &str) -> &str {
    value.trim_end_matches(['/', '\\'])
}

fn absolute_source(workspace: &str, relative: &str) -> String {
    let base = trim_separators(workspace);
    let relative = relative.replace('\\', "/");
    let relative = relative.trim_start_matches('/');
    format!("{base}/{relative}")
}

fn relative_source(workspace: &str, source: &str) -> Option<String> {
    let base = trim_separators(workspace).replace('\\', "/");
    let normalized = source.replace('\\', "/");
    let prefix = format!("{base}/");
    if let Some(rest) = normalized.strip_prefix(&prefix) {
        let rest = rest.trim_start_matches('/');
        if rest.is_empty() || rest.split('/').any(|part| part == "..") {
            return None;
        }
        return Some(rest.to_string());
    }
    let trimmed = trim_separators(&normalized);
    if trimmed == base {
        return None;
    }
    None
}

fn store_path(app_data_dir: &std::path::Path, workspace: &str) -> std::path::PathBuf {
    app_data_dir
        .join("debug")
        .join("breakpoints")
        .join(format!("{}.json", hash_workspace(workspace)))
}

pub(crate) fn load(
    app_data_dir: &std::path::Path,
    workspace: &str,
) -> Result<Vec<super::SourceBreakpoints>, String> {
    let canonical = canonical_workspace(workspace)?;
    let path = store_path(app_data_dir, &canonical);
    let body = match std::fs::read_to_string(&path) {
        Ok(body) => body,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(error) => return Err(format!("Could not read breakpoints: {error}")),
    };
    let stored: StoredBreakpoints = match serde_json::from_str(&body) {
        Ok(stored) => stored,
        Err(error) => {
            eprintln!("[debug] ignored unreadable breakpoints file: {error}");
            return Ok(Vec::new());
        }
    };
    if stored.version != BREAKPOINTS_VERSION {
        eprintln!(
            "[debug] ignored breakpoints file with unsupported version {}",
            stored.version
        );
        return Ok(Vec::new());
    }
    let mut result: Vec<super::SourceBreakpoints> = stored
        .breakpoints
        .into_iter()
        .filter_map(|(relative, mut lines)| {
            lines.retain(|line| *line > 0);
            lines.sort_unstable();
            lines.dedup();
            if lines.is_empty() {
                return None;
            }
            Some(super::SourceBreakpoints {
                source: absolute_source(&canonical, &relative),
                lines,
            })
        })
        .collect();
    result.sort_by(|left, right| left.source.cmp(&right.source));
    Ok(result)
}

pub(crate) fn save(
    app_data_dir: &std::path::Path,
    workspace: &str,
    breakpoints: Vec<super::SourceBreakpoints>,
) -> Result<(), String> {
    let canonical = canonical_workspace(workspace)?;
    let mut map: HashMap<String, Vec<u32>> = HashMap::new();
    for entry in breakpoints {
        let Some(relative) = relative_source(&canonical, &entry.source) else {
            continue;
        };
        let mut lines: Vec<u32> = entry.lines.into_iter().filter(|line| *line > 0).collect();
        lines.sort_unstable();
        lines.dedup();
        if lines.is_empty() {
            continue;
        }
        map.insert(relative, lines);
    }
    let stored = StoredBreakpoints {
        version: BREAKPOINTS_VERSION,
        breakpoints: map,
    };
    let body = serde_json::to_vec_pretty(&stored)
        .map_err(|error| format!("Could not encode breakpoints: {error}"))?;
    let path = store_path(app_data_dir, &canonical);
    write_private_file(&path, &body)
        .map_err(|error| format!("Could not save breakpoints: {error}"))?;
    Ok(())
}

pub(crate) fn app_data_dir(app: &tauri::AppHandle) -> Result<std::path::PathBuf, String> {
    app.path()
        .app_data_dir()
        .map_err(|error| format!("Could not resolve app data: {error}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hashes_workspace_stably_and_by_path() {
        let first = hash_workspace("/tmp/project");
        assert_eq!(first.len(), 64);
        assert_eq!(first, hash_workspace("/tmp/project"));
        assert_ne!(first, hash_workspace("/tmp/other"));
    }

    #[test]
    fn round_trips_breakpoints_with_forward_slashes() {
        let dir = std::env::temp_dir().join(format!(
            "arc-debug-bp-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap_or_default()
                .as_nanos()
        ));
        std::fs::create_dir_all(&dir).unwrap();
        let workspace_dir = dir.join("workspace");
        std::fs::create_dir_all(workspace_dir.join("src")).unwrap();
        let workspace = workspace_dir.to_string_lossy().into_owned();
        let source = absolute_source(&workspace, "src/app.js");
        save(
            &dir,
            &workspace,
            vec![super::super::SourceBreakpoints {
                source,
                lines: vec![10, 3, 3, 0],
            }],
        )
        .unwrap();
        let loaded = load(&dir, &workspace).unwrap();
        assert_eq!(loaded.len(), 1);
        assert_eq!(loaded[0].source, absolute_source(&workspace, "src/app.js"));
        assert_eq!(loaded[0].lines, vec![3, 10]);
        let raw =
            std::fs::read_to_string(store_path(&dir, &canonical_workspace(&workspace).unwrap()))
                .unwrap();
        let json: serde_json::Value = serde_json::from_str(&raw).unwrap();
        assert_eq!(json["version"], 1);
        assert_eq!(
            json["breakpoints"]["src/app.js"],
            serde_json::json!([3, 10])
        );
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn ignores_malformed_or_unknown_versions() {
        let dir = std::env::temp_dir().join(format!(
            "arc-debug-bp-bad-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap_or_default()
                .as_nanos()
        ));
        std::fs::create_dir_all(&dir).unwrap();
        let workspace_dir = dir.join("workspace");
        std::fs::create_dir_all(&workspace_dir).unwrap();
        let workspace = workspace_dir.to_string_lossy().into_owned();
        let canonical = canonical_workspace(&workspace).unwrap();
        let path = store_path(&dir, &canonical);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(&path, "{not json").unwrap();
        assert!(load(&dir, &workspace).unwrap().is_empty());
        std::fs::write(&path, r#"{"version":2,"breakpoints":{"a.js":[1]}}"#).unwrap();
        assert!(load(&dir, &workspace).unwrap().is_empty());
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn ignores_sources_outside_workspace_when_saving() {
        let dir = std::env::temp_dir().join(format!(
            "arc-debug-bp-outside-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap_or_default()
                .as_nanos()
        ));
        std::fs::create_dir_all(&dir).unwrap();
        let workspace_dir = dir.join("workspace");
        std::fs::create_dir_all(&workspace_dir).unwrap();
        let workspace = workspace_dir.to_string_lossy().into_owned();
        save(
            &dir,
            &workspace,
            vec![super::super::SourceBreakpoints {
                source: "/tmp/outside.js".to_string(),
                lines: vec![1],
            }],
        )
        .unwrap();
        let canonical = canonical_workspace(&workspace).unwrap();
        let path = store_path(&dir, &canonical);
        let json: serde_json::Value =
            serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap();
        assert!(json["breakpoints"].as_object().unwrap().is_empty());
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
