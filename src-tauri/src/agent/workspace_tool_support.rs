use std::fs;
use std::path::{Path, PathBuf};

pub fn canonical_dir(path: &Path) -> Option<PathBuf> {
    if !path.exists() {
        return None;
    }
    dunce::canonicalize(path).ok()
}

pub fn read_lines(path: &Path, max_bytes: u64) -> Result<Vec<String>, String> {
    let metadata =
        fs::metadata(path).map_err(|error| format!("Could not read file metadata: {error}"))?;
    if metadata.len() > max_bytes {
        return Err("File is too large to read through arc_workspace.".to_string());
    }
    let text = fs::read_to_string(path).map_err(|error| format!("Could not read file: {error}"))?;
    Ok(text.lines().map(str::to_string).collect())
}

pub fn bound_text(text: &str, max_bytes: usize) -> String {
    if text.len() <= max_bytes {
        return text.trim_end().to_string();
    }
    let mut end = max_bytes;
    while end > 0 && !text.is_char_boundary(end) {
        end -= 1;
    }
    format!("{}\n[truncated {} bytes]", &text[..end], text.len() - end)
}
