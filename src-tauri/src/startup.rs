use crate::fsutil::write_private_file;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

const BASELINE_SCHEMA: u32 = 1;
const BASELINE_FILE: &str = "startup-baseline.json";

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ExecutableFingerprint {
    pub(crate) path: String,
    pub(crate) len: u64,
    pub(crate) modified_nanos: Option<u64>,
    pub(crate) created_nanos: Option<u64>,
    pub(crate) dev: Option<u64>,
    pub(crate) ino: Option<u64>,
    pub(crate) ctime_secs: Option<i64>,
    pub(crate) ctime_nanos: Option<i64>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct StartupBaseline {
    pub(crate) schema: u32,
    pub(crate) version: String,
    pub(crate) executable: ExecutableFingerprint,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum StartupDecision {
    Fresh,
    Adopt,
    Update,
    Normal,
    Reinstall,
}

pub(crate) struct StartupState {
    inner: Option<StartupContext>,
    error: Option<String>,
}

struct StartupContext {
    app_data_dir: PathBuf,
    app_data_existed: bool,
    version: String,
    executable: ExecutableFingerprint,
}

fn system_time_nanos(time: std::io::Result<std::time::SystemTime>) -> Option<u64> {
    let duration = time.ok()?.duration_since(UNIX_EPOCH).ok()?;
    u64::try_from(duration.as_nanos()).ok()
}

fn fingerprint_file(path: &Path) -> Result<ExecutableFingerprint, String> {
    let canonical = dunce::canonicalize(path)
        .map_err(|error| format!("Could not access Arc executable: {error}"))?;
    let metadata = fs::metadata(&canonical)
        .map_err(|error| format!("Could not read Arc executable: {error}"))?;
    let mut fingerprint = ExecutableFingerprint {
        path: canonical.to_string_lossy().into_owned(),
        len: metadata.len(),
        modified_nanos: system_time_nanos(metadata.modified()),
        created_nanos: system_time_nanos(metadata.created()),
        dev: None,
        ino: None,
        ctime_secs: None,
        ctime_nanos: None,
    };
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        fingerprint.dev = Some(metadata.dev());
        fingerprint.ino = Some(metadata.ino());
        fingerprint.ctime_secs = Some(metadata.ctime());
        fingerprint.ctime_nanos = Some(metadata.ctime_nsec());
    }
    Ok(fingerprint)
}

fn resolve_executable_path_from(
    appimage: Option<PathBuf>,
    fallback: &Path,
) -> Result<PathBuf, String> {
    #[cfg(target_os = "linux")]
    if let Some(candidate) = appimage {
        if candidate.is_file() {
            return dunce::canonicalize(&candidate)
                .map_err(|error| format!("Could not access Arc executable: {error}"));
        }
    }
    let _ = appimage;
    dunce::canonicalize(fallback)
        .map_err(|error| format!("Could not access Arc executable: {error}"))
}

fn resolve_executable_path() -> Result<PathBuf, String> {
    #[cfg(target_os = "linux")]
    let appimage = std::env::var_os("APPIMAGE").map(PathBuf::from);
    #[cfg(not(target_os = "linux"))]
    let appimage = None;
    let fallback = std::env::current_exe()
        .map_err(|error| format!("Could not locate Arc executable: {error}"))?;
    resolve_executable_path_from(appimage, &fallback)
}

fn resolve_current_fingerprint() -> Result<ExecutableFingerprint, String> {
    fingerprint_file(&resolve_executable_path()?)
}

fn baseline_path(app_data_dir: &Path) -> PathBuf {
    app_data_dir.join(BASELINE_FILE)
}

fn app_data_has_existing_data(app_data_dir: &Path) -> bool {
    let Ok(entries) = fs::read_dir(app_data_dir) else {
        return false;
    };
    let temp_prefix = format!(
        ".{}.tmp-",
        Path::new(BASELINE_FILE)
            .file_name()
            .and_then(|name| name.to_str())
            .unwrap_or(BASELINE_FILE)
    );
    entries.filter_map(Result::ok).any(|entry| {
        let name = entry.file_name();
        let name = name.to_string_lossy();
        name != BASELINE_FILE && !name.starts_with(&temp_prefix)
    })
}

fn read_baseline(path: &Path) -> Option<StartupBaseline> {
    let body = fs::read_to_string(path).ok()?;
    let baseline: StartupBaseline = serde_json::from_str(&body).ok()?;
    if baseline.schema != BASELINE_SCHEMA {
        return None;
    }
    Some(baseline)
}

fn write_baseline(path: &Path, baseline: &StartupBaseline) -> Result<(), String> {
    let body = serde_json::to_string_pretty(baseline)
        .map_err(|error| format!("Could not encode startup baseline: {error}"))?;
    write_private_file(path, body.as_bytes())
        .map_err(|error| format!("Could not save startup baseline: {error}"))
}

pub(crate) fn classify_startup(
    baseline: Option<&StartupBaseline>,
    app_data_existed: bool,
    version: &str,
    executable: &ExecutableFingerprint,
) -> StartupDecision {
    match baseline {
        None if app_data_existed => StartupDecision::Adopt,
        None => StartupDecision::Fresh,
        Some(stored) if stored.version != version => StartupDecision::Update,
        Some(stored) if &stored.executable == executable => StartupDecision::Normal,
        Some(_) => StartupDecision::Reinstall,
    }
}

impl StartupState {
    pub(crate) fn capture(app: &tauri::AppHandle) -> Result<Self, String> {
        use tauri::Manager;
        let app_data_dir = app
            .path()
            .app_data_dir()
            .map_err(|error| format!("Could not resolve app data: {error}"))?;
        let app_data_existed = app_data_has_existing_data(&app_data_dir);
        let version = app.package_info().version.to_string();
        let executable = resolve_current_fingerprint()?;
        Ok(Self {
            inner: Some(StartupContext {
                app_data_dir,
                app_data_existed,
                version,
                executable,
            }),
            error: None,
        })
    }

    pub(crate) fn failed(error: String) -> Self {
        Self {
            inner: None,
            error: Some(error),
        }
    }

    fn context(&self) -> Result<&StartupContext, String> {
        self.inner.as_ref().ok_or_else(|| {
            self.error
                .clone()
                .unwrap_or_else(|| "Startup check is unavailable.".to_string())
        })
    }
}

impl StartupContext {
    fn current_baseline(&self) -> StartupBaseline {
        StartupBaseline {
            schema: BASELINE_SCHEMA,
            version: self.version.clone(),
            executable: self.executable.clone(),
        }
    }

    fn check(&self, debug_bypass: bool) -> Result<bool, String> {
        if debug_bypass {
            return Ok(false);
        }
        let path = baseline_path(&self.app_data_dir);
        let baseline = read_baseline(&path);
        let decision = classify_startup(
            baseline.as_ref(),
            self.app_data_existed,
            &self.version,
            &self.executable,
        );
        let required = matches!(
            decision,
            StartupDecision::Fresh | StartupDecision::Reinstall
        );
        if !required {
            let _ = write_baseline(&path, &self.current_baseline());
        }
        Ok(required)
    }

    fn confirm(&self, debug_bypass: bool) -> Result<(), String> {
        if debug_bypass {
            return Ok(());
        }
        write_baseline(&baseline_path(&self.app_data_dir), &self.current_baseline())
    }
}

#[tauri::command]
pub(crate) fn startup_screen_check(state: tauri::State<'_, StartupState>) -> Result<bool, String> {
    state.context()?.check(cfg!(debug_assertions))
}

#[tauri::command]
pub(crate) fn startup_screen_confirm(state: tauri::State<'_, StartupState>) -> Result<(), String> {
    state.context()?.confirm(cfg!(debug_assertions))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn test_fingerprint(path: &str, ino: u64) -> ExecutableFingerprint {
        ExecutableFingerprint {
            path: path.to_string(),
            len: 1024,
            modified_nanos: Some(1),
            created_nanos: Some(2),
            dev: Some(3),
            ino: Some(ino),
            ctime_secs: Some(4),
            ctime_nanos: Some(5),
        }
    }

    fn context(
        dir: &Path,
        app_data_existed: bool,
        version: &str,
        executable: ExecutableFingerprint,
    ) -> StartupContext {
        StartupContext {
            app_data_dir: dir.to_path_buf(),
            app_data_existed,
            version: version.to_string(),
            executable,
        }
    }

    fn baseline(version: &str, executable: ExecutableFingerprint) -> StartupBaseline {
        StartupBaseline {
            schema: BASELINE_SCHEMA,
            version: version.to_string(),
            executable,
        }
    }

    #[test]
    fn classifies_fresh_and_adopt_launches() {
        let executable = test_fingerprint("/opt/arc/arc", 1);
        assert_eq!(
            classify_startup(None, false, "1.0.0", &executable),
            StartupDecision::Fresh
        );
        assert_eq!(
            classify_startup(None, true, "1.0.0", &executable),
            StartupDecision::Adopt
        );
    }

    #[test]
    fn classifies_normal_update_and_reinstall() {
        let executable = test_fingerprint("/opt/arc/arc", 1);
        let stored = baseline("1.0.0", executable.clone());
        assert_eq!(
            classify_startup(Some(&stored), true, "1.0.0", &executable),
            StartupDecision::Normal
        );
        assert_eq!(
            classify_startup(Some(&stored), true, "1.1.0", &executable),
            StartupDecision::Update
        );
        let replaced = test_fingerprint("/opt/arc/arc", 2);
        assert_eq!(
            classify_startup(Some(&stored), true, "1.0.0", &replaced),
            StartupDecision::Reinstall
        );
    }

    #[test]
    fn fresh_install_asks_without_writing_baseline() {
        let dir = crate::test_support::test_dir("startup-fresh");
        let ctx = context(&dir, false, "1.0.0", test_fingerprint("/opt/arc/arc", 1));
        assert_eq!(ctx.check(false), Ok(true));
        assert!(!baseline_path(&dir).exists());
        assert_eq!(ctx.confirm(false), Ok(()));
        let stored = read_baseline(&baseline_path(&dir)).unwrap();
        assert_eq!(stored.version, "1.0.0");
        assert_eq!(stored.executable, ctx.executable);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn existing_data_without_baseline_is_adopted_without_chooser() {
        let dir = crate::test_support::test_dir("startup-adopt");
        fs::write(dir.join("agent-state.json"), "{}").unwrap();
        assert!(app_data_has_existing_data(&dir));
        let ctx = context(
            &dir,
            app_data_has_existing_data(&dir),
            "1.0.0",
            test_fingerprint("/opt/arc/arc", 1),
        );
        assert_eq!(ctx.check(false), Ok(false));
        let stored = read_baseline(&baseline_path(&dir)).unwrap();
        assert_eq!(stored.version, "1.0.0");
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn update_and_normal_refresh_baseline_and_skip_chooser() {
        let dir = crate::test_support::test_dir("startup-update");
        let old = test_fingerprint("/opt/arc/arc", 1);
        write_baseline(&baseline_path(&dir), &baseline("1.0.0", old.clone())).unwrap();
        let updated = context(&dir, true, "1.1.0", test_fingerprint("/opt/arc/arc", 2));
        assert_eq!(updated.check(false), Ok(false));
        let stored = read_baseline(&baseline_path(&dir)).unwrap();
        assert_eq!(stored.version, "1.1.0");
        assert_eq!(stored.executable.ino, Some(2));

        let normal = context(&dir, true, "1.1.0", test_fingerprint("/opt/arc/arc", 2));
        assert_eq!(normal.check(false), Ok(false));
        assert_eq!(
            read_baseline(&baseline_path(&dir)).unwrap().version,
            "1.1.0"
        );
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn same_version_replacement_asks_and_keeps_old_baseline_until_confirm() {
        let dir = crate::test_support::test_dir("startup-reinstall");
        let old = test_fingerprint("/opt/arc/arc", 1);
        write_baseline(&baseline_path(&dir), &baseline("1.0.0", old)).unwrap();
        let replaced = test_fingerprint("/opt/arc/arc", 2);
        let ctx = context(&dir, true, "1.0.0", replaced.clone());
        assert_eq!(ctx.check(false), Ok(true));
        assert_eq!(
            read_baseline(&baseline_path(&dir)).unwrap().executable.ino,
            Some(1)
        );
        assert_eq!(ctx.confirm(false), Ok(()));
        let stored = read_baseline(&baseline_path(&dir)).unwrap();
        assert_eq!(stored.executable.ino, Some(2));
        assert_eq!(stored.executable, replaced);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn corrupt_baseline_is_fresh_with_empty_data_and_adopted_with_existing_data() {
        let empty = crate::test_support::test_dir("startup-corrupt-empty");
        write_baseline(
            &baseline_path(&empty),
            &baseline("1.0.0", test_fingerprint("/a", 1)),
        )
        .unwrap();
        fs::write(baseline_path(&empty), "not json").unwrap();
        assert!(!app_data_has_existing_data(&empty));
        let fresh = context(
            &empty,
            app_data_has_existing_data(&empty),
            "1.2.0",
            test_fingerprint("/a", 2),
        );
        assert_eq!(fresh.check(false), Ok(true));
        let _ = fs::remove_dir_all(&empty);

        let used = crate::test_support::test_dir("startup-corrupt-used");
        fs::write(baseline_path(&used), "not json").unwrap();
        fs::write(used.join("projects.json"), "{}").unwrap();
        assert!(app_data_has_existing_data(&used));
        let adopt = context(
            &used,
            app_data_has_existing_data(&used),
            "1.2.0",
            test_fingerprint("/a", 2),
        );
        assert_eq!(adopt.check(false), Ok(false));
        assert_eq!(
            read_baseline(&baseline_path(&used)).unwrap().version,
            "1.2.0"
        );
        let _ = fs::remove_dir_all(&used);
    }

    #[test]
    fn debug_builds_bypass_gate_and_do_not_write_baseline() {
        let dir = crate::test_support::test_dir("startup-debug");
        let ctx = context(&dir, false, "1.0.0", test_fingerprint("/a", 1));
        assert_eq!(ctx.check(true), Ok(false));
        assert!(!baseline_path(&dir).exists());
        assert_eq!(ctx.confirm(true), Ok(()));
        assert!(!baseline_path(&dir).exists());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn fingerprint_compares_file_metadata() {
        let dir = crate::test_support::test_dir("startup-fingerprint");
        let first = dir.join("arc-one");
        let second = dir.join("arc-two");
        fs::write(&first, "one").unwrap();
        fs::write(&second, "two-longer").unwrap();
        let one = fingerprint_file(&first).unwrap();
        let same = fingerprint_file(&first).unwrap();
        let other = fingerprint_file(&second).unwrap();
        assert_eq!(one, same);
        assert_ne!(one, other);
        assert_eq!(one.len, 3);
        assert_eq!(other.len, 10);
        #[cfg(unix)]
        {
            assert!(one.dev.is_some());
            assert!(one.ino.is_some());
            assert!(one.ctime_secs.is_some());
        }
        let _ = fs::remove_dir_all(&dir);
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn linux_uses_valid_appimage_path_when_available() {
        let dir = crate::test_support::test_dir("startup-appimage");
        let appimage = dir.join("Arc.AppImage");
        let fallback = dir.join("mounted-arc");
        fs::write(&appimage, "appimage").unwrap();
        fs::write(&fallback, "mounted").unwrap();
        assert_eq!(
            resolve_executable_path_from(Some(appimage.clone()), &fallback).unwrap(),
            dunce::canonicalize(&appimage).unwrap()
        );
        let missing = dir.join("missing.AppImage");
        assert_eq!(
            resolve_executable_path_from(Some(missing), &fallback).unwrap(),
            dunce::canonicalize(&fallback).unwrap()
        );
        let _ = fs::remove_dir_all(&dir);
    }
}
