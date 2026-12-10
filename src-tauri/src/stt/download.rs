use super::models::{SttModel, SttModelFile};
use crate::fsutil::write_private_file_with;
use sha2::{Digest, Sha256};
use std::fs;
use std::io::{self, Read, Write};
use std::path::{Path, PathBuf};
use std::time::Duration;

const PROGRESS_STEP: u64 = 256 * 1024;

pub(crate) fn validate_file_name(name: &str) -> Result<(), String> {
    let valid = !name.is_empty()
        && !name.starts_with('.')
        && name
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_'));
    if valid {
        Ok(())
    } else {
        Err(format!("Refusing unsafe model file name: {name}"))
    }
}

pub(crate) fn model_file_path(dir: &Path, name: &str) -> Result<PathBuf, String> {
    validate_file_name(name)?;
    Ok(dir.join(name))
}

pub(crate) fn model_installed(dir: &Path, model: &SttModel) -> bool {
    model.files.iter().all(|file| {
        model_file_path(dir, file.name)
            .ok()
            .and_then(|path| fs::metadata(path).ok())
            .is_some_and(|meta| meta.is_file() && meta.len() == file.size)
    })
}

struct HashingWriter<'a, F: FnMut(u64)> {
    file: &'a mut fs::File,
    hasher: Sha256,
    written: u64,
    reported: u64,
    on_progress: F,
}

impl<F: FnMut(u64)> Write for HashingWriter<'_, F> {
    fn write(&mut self, buf: &[u8]) -> io::Result<usize> {
        let count = self.file.write(buf)?;
        self.hasher.update(&buf[..count]);
        self.written += count as u64;
        if self.written - self.reported >= PROGRESS_STEP {
            (self.on_progress)(self.written - self.reported);
            self.reported = self.written;
        }
        Ok(count)
    }

    fn flush(&mut self) -> io::Result<()> {
        self.file.flush()
    }
}

pub(crate) fn write_verified(
    reader: impl Read,
    dest: &Path,
    expected: &SttModelFile,
    mut on_progress: impl FnMut(u64),
) -> Result<(), String> {
    let mut reader = reader.take(expected.size + 1);
    write_private_file_with(dest, |file| {
        let mut writer = HashingWriter {
            file,
            hasher: Sha256::new(),
            written: 0,
            reported: 0,
            on_progress: &mut on_progress,
        };
        io::copy(&mut reader, &mut writer)?;
        let tail = writer.written - writer.reported;
        if tail > 0 {
            (writer.on_progress)(tail);
        }
        if writer.written != expected.size {
            return Err(io::Error::other(format!(
                "{} is {} bytes, expected {}",
                expected.name, writer.written, expected.size
            )));
        }
        let digest = writer.hasher.finalize();
        let actual: String = digest.iter().map(|byte| format!("{byte:02x}")).collect();
        if actual != expected.sha256 {
            return Err(io::Error::other(format!(
                "Checksum mismatch for {}",
                expected.name
            )));
        }
        Ok(())
    })
    .map_err(|error| error.to_string())
}

fn agent() -> ureq::Agent {
    ureq::AgentBuilder::new()
        .timeout_connect(Duration::from_secs(15))
        .timeout_read(Duration::from_secs(60))
        .user_agent(concat!("Arc/", env!("CARGO_PKG_VERSION")))
        .build()
}

pub(crate) fn install_model(
    dir: &Path,
    model: &SttModel,
    mut on_progress: impl FnMut(u64),
) -> Result<(), String> {
    fs::create_dir_all(dir).map_err(|error| format!("Could not create model folder: {error}"))?;
    let agent = agent();
    let mut done_bytes = 0u64;
    for file in model.files {
        let path = model_file_path(dir, file.name)?;
        if !fs::metadata(&path).is_ok_and(|meta| meta.len() == file.size) {
            download_with_retry(&agent, &model.file_url(file), &path, file, |sent| {
                on_progress(done_bytes + sent)
            })?;
        }
        done_bytes += file.size;
        on_progress(done_bytes);
    }
    Ok(())
}

fn download_with_retry(
    agent: &ureq::Agent,
    url: &str,
    path: &Path,
    file: &SttModelFile,
    mut on_progress: impl FnMut(u64),
) -> Result<(), String> {
    let mut last_error = String::new();
    for _ in 0..3 {
        let mut sent = 0u64;
        let result = agent
            .get(url)
            .call()
            .map_err(|error| format!("Download failed for {}: {error}", file.name))
            .and_then(|response| {
                write_verified(response.into_reader(), path, file, |delta| {
                    sent += delta;
                    on_progress(sent);
                })
            });
        match result {
            Ok(()) => return Ok(()),
            Err(error) => last_error = error,
        }
    }
    Err(last_error)
}

pub(crate) fn remove_model(dir: &Path) -> Result<(), String> {
    match fs::remove_dir_all(dir) {
        Ok(()) => Ok(()),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(()),
        Err(error) => Err(format!("Could not remove the model: {error}")),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::stt::models::SttFileRole;

    fn temp_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "arc-stt-{name}-{}-{}",
            std::process::id(),
            crate::agent::ids::now_millis()
        ));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn expected(body: &[u8]) -> SttModelFile {
        let digest = Sha256::digest(body);
        let sha: String = digest.iter().map(|byte| format!("{byte:02x}")).collect();
        SttModelFile {
            role: SttFileRole::Tokens,
            name: "tokens.txt",
            size: body.len() as u64,
            sha256: Box::leak(sha.into_boxed_str()),
        }
    }

    #[test]
    fn rejects_traversal_and_hidden_names() {
        for name in [
            "",
            ".",
            "..",
            "../x",
            "a/b",
            "a\\b",
            ".hidden",
            "/etc/passwd",
            "C:x",
        ] {
            assert!(validate_file_name(name).is_err(), "{name}");
        }
        assert!(validate_file_name("encoder-epoch-99.int8.onnx").is_ok());
        let dir = Path::new("/models/x");
        assert!(model_file_path(dir, "../../evil").is_err());
        assert_eq!(
            model_file_path(dir, "tokens.txt").unwrap(),
            dir.join("tokens.txt")
        );
    }

    #[test]
    fn writes_file_when_checksum_matches() {
        let dir = temp_dir("ok");
        let body = b"hello tokens".repeat(1000);
        let file = expected(&body);
        let dest = dir.join(file.name);
        let mut progress = 0;
        write_verified(&body[..], &dest, &file, |delta| progress += delta).unwrap();
        assert_eq!(fs::read(&dest).unwrap(), body);
        assert_eq!(progress, body.len() as u64);
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn rejects_checksum_mismatch_and_leaves_nothing() {
        let dir = temp_dir("bad");
        let file = expected(b"expected body");
        let dest = dir.join(file.name);
        let error = write_verified(&b"tampered body"[..], &dest, &file, |_| {}).unwrap_err();
        assert!(error.contains("Checksum mismatch"), "{error}");
        assert!(!dest.exists());
        assert_eq!(fs::read_dir(&dir).unwrap().count(), 0);
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn rejects_wrong_size() {
        let dir = temp_dir("size");
        let file = expected(b"short");
        let dest = dir.join(file.name);
        assert!(write_verified(&b"shorter than"[..], &dest, &file, |_| {}).is_err());
        assert!(write_verified(&b"sho"[..], &dest, &file, |_| {}).is_err());
        assert!(!dest.exists());
        fs::remove_dir_all(dir).unwrap();
    }
}
