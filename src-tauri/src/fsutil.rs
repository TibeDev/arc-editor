use std::fs::{self, File, OpenOptions};
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};

static PRIVATE_FILE_COUNTER: AtomicU64 = AtomicU64::new(0);

fn temp_path(path: &Path) -> PathBuf {
    let parent = path.parent().unwrap_or_else(|| Path::new("."));
    let name = path
        .file_name()
        .and_then(|name| name.to_str())
        .unwrap_or("file");
    parent.join(format!(
        ".{name}.tmp-{}-{}",
        std::process::id(),
        PRIVATE_FILE_COUNTER.fetch_add(1, Ordering::Relaxed)
    ))
}

/// Atomically replaces `path` with `body`. The file is owner-only (`0600`) on Unix.
pub(crate) fn write_private_file(path: &Path, body: &[u8]) -> io::Result<()> {
    write_private_file_with(path, |file| file.write_all(body))
}

/// Streaming form of [`write_private_file`]: `write` fills a fresh temp file in the
/// target folder, which is synced and renamed over `path`. The temp file is
/// removed on any error.
pub(crate) fn write_private_file_with(
    path: &Path,
    write: impl FnOnce(&mut File) -> io::Result<()>,
) -> io::Result<()> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    let temp = temp_path(path);
    let result = (|| {
        let mut options = OpenOptions::new();
        options.write(true).create_new(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            options.mode(0o600);
        }
        let mut file = options.open(&temp)?;
        write(&mut file)?;
        file.sync_all()?;
        drop(file);
        fs::rename(&temp, path)
    })();
    if result.is_err() {
        let _ = fs::remove_file(&temp);
    }
    result
}
