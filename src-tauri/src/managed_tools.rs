use std::collections::HashSet;
use std::fs;
use std::io::Read;
use std::path::{Component, Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use flate2::read::GzDecoder;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

use crate::fsutil::write_private_file;
use crate::sync::MutexExt;

pub const CURATED_TOOLS: [&str; 5] = ["ripgrep", "ast-grep", "rtk", "downshift", "sift"];
pub const AUTO_UPDATE_INTERVAL_MS: u64 = 24 * 60 * 60 * 1000;
pub const MAX_ARCHIVE_BYTES: usize = 64 * 1024 * 1024;
pub const MAX_BINARY_BYTES: u64 = 128 * 1024 * 1024;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ArchiveFormat {
    TarGz,
    Zip,
    Raw,
}

#[derive(Clone, Copy, Debug)]
pub struct ToolAsset {
    pub url: &'static str,
    pub sha256: &'static str,
    pub format: ArchiveFormat,
    pub binary: &'static str,
}

#[derive(Clone, Copy, Debug)]
pub struct ToolManifest {
    pub id: &'static str,
    pub name: &'static str,
    pub version: &'static str,
    pub summary: &'static str,
    pub repo: &'static str,
    pub homepage: &'static str,
    pub license: &'static str,
    pub license_url: &'static str,
    pub assets: &'static [(&'static str, ToolAsset)],
}

pub fn is_curated_tool(id: &str) -> bool {
    CURATED_TOOLS.contains(&id)
}

pub fn current_platform() -> String {
    format!("{}-{}", std::env::consts::OS, std::env::consts::ARCH)
}

const fn asset(
    url: &'static str,
    sha256: &'static str,
    format: ArchiveFormat,
    binary: &'static str,
) -> ToolAsset {
    ToolAsset {
        url,
        sha256,
        format,
        binary,
    }
}

const RIPGREP_ASSETS: &[(&str, ToolAsset)] = &[
    ("linux-x86_64", asset("https://github.com/BurntSushi/ripgrep/releases/download/16.0.0/ripgrep-16.0.0-x86_64-unknown-linux-gnu.tar.gz", "165451eaf35f977c0bd6cff1fb93e4fcce0ebd87e90a4b5e976507baf50f4a03", ArchiveFormat::TarGz, "rg")),
    ("linux-aarch64", asset("https://github.com/BurntSushi/ripgrep/releases/download/16.0.0/ripgrep-16.0.0-aarch64-unknown-linux-gnu.tar.gz", "0b0bddcfaf42be1f3c56bf929d70defd1a2d96f2577aecbd7029a3734ddb4740", ArchiveFormat::TarGz, "rg")),
    ("macos-x86_64", asset("https://github.com/BurntSushi/ripgrep/releases/download/16.0.0/ripgrep-16.0.0-x86_64-apple-darwin.tar.gz", "aa9183b0e0bfac03c5818895ad18b75001c402d230063898abfe5a58cd413caa", ArchiveFormat::TarGz, "rg")),
    ("macos-aarch64", asset("https://github.com/BurntSushi/ripgrep/releases/download/16.0.0/ripgrep-16.0.0-aarch64-apple-darwin.tar.gz", "5a145656d5067144001bfce6648767fd3254599aa736f1ffdb7fb907760b8ca1", ArchiveFormat::TarGz, "rg")),
    ("windows-x86_64", asset("https://github.com/BurntSushi/ripgrep/releases/download/16.0.0/ripgrep-16.0.0-x86_64-pc-windows-msvc.zip", "f418ae83e63046a94a7b5f3a44bf3a169f66e689164856ecee02547131c73931", ArchiveFormat::Zip, "rg.exe")),
    ("windows-aarch64", asset("https://github.com/BurntSushi/ripgrep/releases/download/16.0.0/ripgrep-16.0.0-aarch64-pc-windows-msvc.zip", "3302ede09745d33ca2b287bf3c6434c54cb35c3b408a7d3a265939961add5a1a", ArchiveFormat::Zip, "rg.exe")),
];

const AST_GREP_ASSETS: &[(&str, ToolAsset)] = &[
    ("linux-x86_64", asset("https://github.com/ast-grep/ast-grep/releases/download/0.51.4/app-x86_64-unknown-linux-gnu.zip", "d45e3e09868fe7feda84a8d3ea507529c651b5a251e4a39b628a4030180b02e1", ArchiveFormat::Zip, "ast-grep")),
    ("linux-aarch64", asset("https://github.com/ast-grep/ast-grep/releases/download/0.51.4/app-aarch64-unknown-linux-gnu.zip", "f69f77886e2facaf1ef953566f2dc50cbdc8a6ee0f491d77bbb213443fc7113b", ArchiveFormat::Zip, "ast-grep")),
    ("macos-x86_64", asset("https://github.com/ast-grep/ast-grep/releases/download/0.51.4/app-x86_64-apple-darwin.zip", "ac58607739258f84bcfa3ca1dac5cfff91f264135a9ade70893f4d2bae826ff3", ArchiveFormat::Zip, "ast-grep")),
    ("macos-aarch64", asset("https://github.com/ast-grep/ast-grep/releases/download/0.51.4/app-aarch64-apple-darwin.zip", "84f40ecf1732d4c3adf62a1a5e4b4d02f825f05cf82acdfcd71a85e7100fea2c", ArchiveFormat::Zip, "ast-grep")),
    ("windows-x86_64", asset("https://github.com/ast-grep/ast-grep/releases/download/0.51.4/app-x86_64-pc-windows-msvc.zip", "815abb95d923b4468dc5cae419b8e5af337de2622711cff51545539294114295", ArchiveFormat::Zip, "ast-grep.exe")),
    ("windows-aarch64", asset("https://github.com/ast-grep/ast-grep/releases/download/0.51.4/app-aarch64-pc-windows-msvc.zip", "6b7802e86c7a954222471320ddcceea1937d8f1932667bec2e0a0dbd815d9de5", ArchiveFormat::Zip, "ast-grep.exe")),
];

const RTK_ASSETS: &[(&str, ToolAsset)] = &[
    ("linux-x86_64", asset("https://github.com/rtk-ai/rtk/releases/download/v1.4.0/rtk-oss-x86_64-unknown-linux-musl.tar.gz", "73a40ba6c7a1c4d2dc92f59976dfb043203e52d714d20efc906297a254a7a838", ArchiveFormat::TarGz, "rtk")),
    ("linux-aarch64", asset("https://github.com/rtk-ai/rtk/releases/download/v1.4.0/rtk-oss-aarch64-unknown-linux-musl.tar.gz", "0e36be83aaffe3e7d035547b5c7bd496c27c9b1d0956353ed47fcae39f9f3f08", ArchiveFormat::TarGz, "rtk")),
    ("macos-x86_64", asset("https://github.com/rtk-ai/rtk/releases/download/v1.4.0/rtk-oss-x86_64-apple-darwin.tar.gz", "30c5fb9f9a72008fc0b66788035157cce4d8ff27e8d48bc52ce135fdcc5a615e", ArchiveFormat::TarGz, "rtk")),
    ("macos-aarch64", asset("https://github.com/rtk-ai/rtk/releases/download/v1.4.0/rtk-oss-aarch64-apple-darwin.tar.gz", "a8914701b8b7406924b48f2427e819c79fc6e0a56c7f4ef871301cf4fe1b56cc", ArchiveFormat::TarGz, "rtk")),
    ("windows-x86_64", asset("https://github.com/rtk-ai/rtk/releases/download/v1.4.0/rtk-oss-x86_64-pc-windows-msvc.zip", "21b784caca5ade58b7db59ef91cd57d6ba453fe16f4416d47351526b0f65ae37", ArchiveFormat::Zip, "rtk.exe")),
];

const DOWNSHIFT_ASSETS: &[(&str, ToolAsset)] = &[
    ("linux-x86_64", asset("https://github.com/tiagovilasboas/downshift-ai/releases/download/v0.52.2/downshift_0.52.2_linux_amd64.tar.gz", "7af81eaeb586cf9c46228b87b49dda3b783162237e465bcbff33a1ebfb3f589a", ArchiveFormat::TarGz, "downshift")),
    ("linux-aarch64", asset("https://github.com/tiagovilasboas/downshift-ai/releases/download/v0.52.2/downshift_0.52.2_linux_arm64.tar.gz", "349a65d9b415c94dc9e1e96b5d681d499c306cdad09265f580f8ce10c65128db", ArchiveFormat::TarGz, "downshift")),
    ("macos-x86_64", asset("https://github.com/tiagovilasboas/downshift-ai/releases/download/v0.52.2/downshift_0.52.2_darwin_amd64.tar.gz", "d0fb5096b5dc7f61d1104b4ad8713b17bf40281e15a622e5dcd1b13a9d929439", ArchiveFormat::TarGz, "downshift")),
    ("macos-aarch64", asset("https://github.com/tiagovilasboas/downshift-ai/releases/download/v0.52.2/downshift_0.52.2_darwin_arm64.tar.gz", "e92347a47c7ef0aa4a19ccec1a0b3bdd8136cb99b8d61ba69a57c1f7a501114e", ArchiveFormat::TarGz, "downshift")),
    ("windows-x86_64", asset("https://github.com/tiagovilasboas/downshift-ai/releases/download/v0.52.2/downshift_0.52.2_windows_amd64.zip", "96a2ee5d8a46011b33c6e6f81e1cc544e86d7fdb8cd43a7d7bd5ab6a5f98ec79", ArchiveFormat::Zip, "downshift.exe")),
];

const SIFT_ASSETS: &[(&str, ToolAsset)] = &[
    (
        "linux-x86_64",
        asset(
            "https://github.com/ctxrs/sift/releases/download/v0.4.0/sift-linux-x64",
            "1cddaa3eb215733ffb206ec9cb47a61636ee0197ef2c6e397e14142ebe9bffc7",
            ArchiveFormat::Raw,
            "sift",
        ),
    ),
    (
        "linux-aarch64",
        asset(
            "https://github.com/ctxrs/sift/releases/download/v0.4.0/sift-linux-aarch64",
            "680315b901193a03b220dcaf47b245ee3ceab3d90c4c096a35da7c71a241a7e3",
            ArchiveFormat::Raw,
            "sift",
        ),
    ),
    (
        "macos-x86_64",
        asset(
            "https://github.com/ctxrs/sift/releases/download/v0.4.0/sift-macos-x64",
            "6c79f28fdfb54232aeea04c8118c66aed88eecd008872a4cc6af197a7897a294",
            ArchiveFormat::Raw,
            "sift",
        ),
    ),
    (
        "macos-aarch64",
        asset(
            "https://github.com/ctxrs/sift/releases/download/v0.4.0/sift-macos-arm64",
            "f0b6d181d3a187f88dc9714ea21bef12af772a812d7d13f1b3c4ee6d4858ce82",
            ArchiveFormat::Raw,
            "sift",
        ),
    ),
    (
        "windows-x86_64",
        asset(
            "https://github.com/ctxrs/sift/releases/download/v0.4.0/sift-windows-x64.exe",
            "173aa30f9d5f7ba6394995dd3c03b33f8dc32c0d09b3bf9c7f2f2016fc1f7400",
            ArchiveFormat::Raw,
            "sift.exe",
        ),
    ),
];

pub const MANIFESTS: &[ToolManifest] = &[
    ToolManifest {
        id: "ripgrep",
        name: "ripgrep",
        version: "16.0.0",
        summary: "Precise text search with targeted reads.",
        repo: "BurntSushi/ripgrep",
        homepage: "https://github.com/BurntSushi/ripgrep",
        license: "MIT",
        license_url: "https://github.com/BurntSushi/ripgrep/blob/master/LICENSE-MIT",
        assets: RIPGREP_ASSETS,
    },
    ToolManifest {
        id: "ast-grep",
        name: "ast-grep",
        version: "0.51.4",
        summary: "Lazy structural code search, outline, and codemod preview.",
        repo: "ast-grep/ast-grep",
        homepage: "https://github.com/ast-grep/ast-grep",
        license: "MIT",
        license_url: "https://github.com/ast-grep/ast-grep/blob/main/LICENSE",
        assets: AST_GREP_ASSETS,
    },
    ToolManifest {
        id: "rtk",
        name: "rtk",
        version: "1.4.0",
        summary: "Command output compressor that keeps failures and exit codes.",
        repo: "rtk-ai/rtk",
        homepage: "https://github.com/rtk-ai/rtk",
        license: "Apache-2.0",
        license_url: "https://github.com/rtk-ai/rtk/blob/master/LICENSE",
        assets: RTK_ASSETS,
    },
    ToolManifest {
        id: "downshift",
        name: "Downshift",
        version: "0.52.2",
        summary: "Compacts noisy shell and test output before the agent reads it.",
        repo: "tiagovilasboas/downshift",
        homepage: "https://github.com/tiagovilasboas/downshift",
        license: "Apache-2.0",
        license_url: "https://github.com/tiagovilasboas/downshift/blob/main/LICENSE",
        assets: DOWNSHIFT_ASSETS,
    },
    ToolManifest {
        id: "sift",
        name: "Sift",
        version: "0.4.0",
        summary: "Conservative deterministic compaction for tool output.",
        repo: "ctxrs/sift",
        homepage: "https://github.com/ctxrs/sift",
        license: "MIT",
        license_url: "https://github.com/ctxrs/sift/blob/main/LICENSE",
        assets: SIFT_ASSETS,
    },
];

pub fn manifest(id: &str) -> Option<&'static ToolManifest> {
    MANIFESTS.iter().find(|manifest| manifest.id == id)
}

pub fn asset_for_platform(manifest: &ToolManifest, platform: &str) -> Option<ToolAsset> {
    manifest
        .assets
        .iter()
        .find(|(key, _)| *key == platform)
        .map(|(_, asset)| *asset)
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct ToolInstallState {
    #[serde(default)]
    pub current: Option<String>,
    #[serde(default)]
    pub previous: Option<String>,
    #[serde(default)]
    pub versions: Vec<String>,
    #[serde(default)]
    pub last_checked_ms: u64,
    #[serde(default)]
    pub last_error: Option<String>,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ToolStatus {
    pub id: String,
    pub name: String,
    pub version: String,
    pub summary: String,
    pub repo: String,
    pub homepage: String,
    pub license: String,
    pub license_url: String,
    pub status: String,
    pub source: String,
    pub supported: bool,
    pub platform: String,
    pub installed_version: Option<String>,
    pub managed_version: Option<String>,
    pub managed_current: Option<String>,
    pub managed_previous: Option<String>,
    pub binary_path: Option<String>,
    pub system_binary_path: Option<String>,
    pub enabled: bool,
    pub update_available: bool,
    pub error: Option<String>,
}

#[derive(Default)]
struct GlobalTools {
    root: Option<PathBuf>,
    enabled: HashSet<String>,
    auto_update: bool,
}

fn global() -> &'static Mutex<GlobalTools> {
    static GLOBAL: OnceLock<Mutex<GlobalTools>> = OnceLock::new();
    GLOBAL.get_or_init(|| {
        Mutex::new(GlobalTools {
            root: None,
            enabled: HashSet::new(),
            auto_update: true,
        })
    })
}

pub fn set_root(root: PathBuf) {
    global().lock_or_recover().root = Some(root);
}

pub fn root_dir() -> Option<PathBuf> {
    global().lock_or_recover().root.clone()
}

pub fn is_managed_path(path: &Path) -> bool {
    global()
        .lock_or_recover()
        .root
        .as_ref()
        .is_some_and(|root| path.starts_with(root))
}

pub fn set_enabled_tools(tools: Vec<String>) {
    let mut global = global().lock_or_recover();
    global.enabled = tools
        .into_iter()
        .filter(|tool| is_curated_tool(tool))
        .collect();
}

pub fn set_auto_update(enabled: bool) {
    global().lock_or_recover().auto_update = enabled;
}

pub fn active_bin_dirs() -> Vec<PathBuf> {
    let (root, enabled) = {
        let global = global().lock_or_recover();
        (global.root.clone(), global.enabled.clone())
    };
    let Some(root) = root else {
        return Vec::new();
    };
    let mut dirs = Vec::new();
    for manifest in MANIFESTS {
        if !enabled.contains(manifest.id) {
            continue;
        }
        let state = read_state(&root, manifest.id);
        if let Some(current) = state.current {
            let bin = root.join(manifest.id).join(current).join("bin");
            if bin.is_dir() {
                dirs.push(bin);
            }
        }
    }
    dirs
}

fn now_millis() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}

fn tool_root(root: &Path, id: &str) -> PathBuf {
    root.join(id)
}

fn state_path(root: &Path, id: &str) -> PathBuf {
    tool_root(root, id).join("state.json")
}

fn read_state(root: &Path, id: &str) -> ToolInstallState {
    fs::read_to_string(state_path(root, id))
        .ok()
        .and_then(|text| serde_json::from_str(&text).ok())
        .unwrap_or_default()
}

fn write_state(root: &Path, id: &str, state: &ToolInstallState) -> Result<(), String> {
    let directory = tool_root(root, id);
    fs::create_dir_all(&directory)
        .map_err(|error| format!("Could not create tool directory: {error}"))?;
    let bytes = serde_json::to_vec_pretty(state).map_err(|error| error.to_string())?;
    write_private_file(&state_path(root, id), &bytes)
        .map_err(|error| format!("Could not write tool state: {error}"))
}

fn version_key(version: &str) -> Vec<u64> {
    version
        .trim_start_matches('v')
        .split(|character: char| !character.is_ascii_digit())
        .filter(|part| !part.is_empty())
        .filter_map(|part| part.parse::<u64>().ok())
        .collect()
}

fn newer_version(left: &str, right: &str) -> bool {
    let a = version_key(left);
    let b = version_key(right);
    a > b
}

fn binary_name(asset: &ToolAsset) -> &'static str {
    asset.binary
}

fn managed_binary(root: &Path, manifest: &ToolManifest, version: &str) -> Option<PathBuf> {
    let asset = asset_for_platform(manifest, &current_platform())?;
    let path = tool_root(root, manifest.id)
        .join(version)
        .join("bin")
        .join(binary_name(&asset));
    path.is_file().then_some(path)
}

fn tool_version_string(path: &Path) -> Option<String> {
    let output = crate::process::run_with_timeout(
        {
            let mut command = crate::process::external_command(&path.to_string_lossy());
            command.arg("--version");
            command
        },
        Duration::from_secs(2),
    )
    .ok()?;
    let text = String::from_utf8_lossy(&output.stdout);
    let line = text.lines().next().unwrap_or("").trim();
    let token = line
        .split_whitespace()
        .find(|part| {
            part.chars()
                .next()
                .is_some_and(|character| character.is_ascii_digit() || character == 'v')
        })
        .unwrap_or(line);
    Some(token.trim_start_matches('v').chars().take(40).collect())
}

pub fn statuses(root: &Path, enabled: &[String]) -> Vec<ToolStatus> {
    let platform = current_platform();
    let enabled: HashSet<&str> = enabled.iter().map(String::as_str).collect();
    MANIFESTS
        .iter()
        .map(|manifest| {
            let asset = asset_for_platform(manifest, &platform);
            let state = read_state(root, manifest.id);
            let managed_current = state.current.clone();
            let managed_version = managed_current
                .as_deref()
                .filter(|version| managed_binary(root, manifest, version).is_some())
                .map(str::to_string);
            let managed_path = managed_current
                .as_deref()
                .and_then(|version| managed_binary(root, manifest, version));
            let system_path = asset
                .and_then(|asset| crate::toolpath::find_system_executable(binary_name(&asset)));
            let system_version = system_path.as_deref().and_then(tool_version_string);
            let installed_version = system_version.clone().or(managed_version.clone());
            let supported = asset.is_some();
            let update_available = managed_version
                .as_deref()
                .is_some_and(|installed| newer_version(manifest.version, installed));
            let status = if managed_version.is_some() {
                if update_available {
                    "update-available"
                } else {
                    "arc-managed"
                }
            } else if system_path.is_some() {
                "system"
            } else if !supported {
                "unsupported"
            } else if state.last_error.is_some() {
                "error"
            } else {
                "not-installed"
            };
            let source = if managed_version.is_some() {
                "arc-managed"
            } else if system_path.is_some() {
                "system"
            } else {
                "none"
            };
            ToolStatus {
                id: manifest.id.to_string(),
                name: manifest.name.to_string(),
                version: manifest.version.to_string(),
                summary: manifest.summary.to_string(),
                repo: manifest.repo.to_string(),
                homepage: manifest.homepage.to_string(),
                license: manifest.license.to_string(),
                license_url: manifest.license_url.to_string(),
                status: status.to_string(),
                source: source.to_string(),
                supported,
                platform: platform.clone(),
                installed_version,
                managed_version,
                managed_current,
                managed_previous: state.previous,
                binary_path: managed_path
                    .or(system_path.clone())
                    .map(|path| path.to_string_lossy().into_owned()),
                system_binary_path: system_path.map(|path| path.to_string_lossy().into_owned()),
                enabled: enabled.contains(manifest.id),
                update_available,
                error: state.last_error,
            }
        })
        .map(|mut status| {
            status.error = if !status.supported && status.source == "none" {
                Some("Not available for this platform.".to_string())
            } else {
                status.error
            };
            status
        })
        .collect()
}

fn validate_url(url: &str, allow_hosts: &[&str], allow_http: bool) -> Result<String, String> {
    let (scheme, rest) = url
        .split_once("://")
        .ok_or_else(|| "Download URL is invalid.".to_string())?;
    if scheme != "https" && !(allow_http && scheme == "http") {
        return Err("Only HTTPS downloads are allowed.".to_string());
    }
    if rest.contains('@') || rest.chars().any(char::is_whitespace) {
        return Err("Download URL is invalid.".to_string());
    }
    let host = rest.split(['/', '?', '#']).next().unwrap_or("");
    let host_only = host.split(':').next().unwrap_or(host);
    if !allow_hosts.contains(&host_only) {
        return Err(format!("Download host is not allowlisted: {host_only}"));
    }
    Ok(url.to_string())
}

fn resolve_redirect(
    current: &str,
    location: Option<&str>,
    missing: &str,
) -> Result<String, String> {
    let location = location.ok_or_else(|| missing.to_string())?;
    if location.starts_with("https://") || location.starts_with("http://") {
        return Ok(location.to_string());
    }
    if !location.starts_with('/') {
        return Err("Unsupported redirect target.".to_string());
    }
    let scheme_end = current.find("://").map(|index| index + 3).unwrap_or(0);
    let host_end = current[scheme_end..]
        .find('/')
        .map(|index| scheme_end + index)
        .unwrap_or(current.len());
    Ok(format!("{}{}", &current[..host_end], location))
}

pub(crate) fn fetch_limited(
    url: &str,
    max_bytes: usize,
    allow_hosts: &[&str],
    allow_http: bool,
) -> Result<Vec<u8>, String> {
    let mut current = url.to_string();
    for _ in 0..6 {
        validate_url(&current, allow_hosts, allow_http)?;
        let agent = ureq::AgentBuilder::new()
            .redirects(0)
            .timeout_connect(Duration::from_secs(10))
            .timeout_read(Duration::from_secs(60))
            .build();
        match agent.get(&current).call() {
            Ok(response) => {
                let status = response.status();
                if (300..400).contains(&status) {
                    current = resolve_redirect(
                        &current,
                        response.header("location"),
                        "Download redirect had no location.",
                    )?;
                    continue;
                }
                if status != 200 {
                    return Err(format!("Download failed with status {status}."));
                }
                let mut bytes = Vec::new();
                response
                    .into_reader()
                    .take(max_bytes as u64 + 1)
                    .read_to_end(&mut bytes)
                    .map_err(|error| format!("Download failed: {error}"))?;
                if bytes.len() > max_bytes {
                    return Err("Download exceeds the size limit.".to_string());
                }
                return Ok(bytes);
            }
            Err(ureq::Error::Status(code, response)) if (300..400).contains(&code) => {
                current = resolve_redirect(
                    &current,
                    response.header("location"),
                    "Download redirect had no location.",
                )?;
            }
            Err(error) => return Err(format!("Download failed: {error}")),
        }
    }
    Err("Too many download redirects.".to_string())
}

fn sha256_hex(bytes: &[u8]) -> String {
    let mut hasher = Sha256::new();
    hasher.update(bytes);
    hex(&hasher.finalize())
}

fn hex(bytes: &[u8]) -> String {
    const DIGITS: &[u8; 16] = b"0123456789abcdef";
    let mut output = String::with_capacity(bytes.len() * 2);
    for byte in bytes {
        output.push(DIGITS[(byte >> 4) as usize] as char);
        output.push(DIGITS[(byte & 0x0f) as usize] as char);
    }
    output
}

fn safe_archive_path(path: &Path) -> Result<(), String> {
    let mut depth = 0usize;
    for component in path.components() {
        match component {
            Component::Normal(_) => depth += 1,
            Component::CurDir => {}
            Component::ParentDir | Component::RootDir | Component::Prefix(_) => {
                return Err("Archive contains an unsafe path.".to_string());
            }
        }
    }
    if depth == 0 {
        return Err("Archive contains an empty path.".to_string());
    }
    Ok(())
}

fn extract_tar_gz(bytes: &[u8], expected_binary: &str, destination: &Path) -> Result<(), String> {
    let decoder = GzDecoder::new(bytes);
    let mut archive = tar::Archive::new(decoder);
    let entries = archive
        .entries()
        .map_err(|error| format!("Archive is invalid: {error}"))?;
    let mut extracted: Option<Vec<u8>> = None;
    for entry in entries {
        let mut entry = entry.map_err(|error| format!("Archive is invalid: {error}"))?;
        let path = entry
            .path()
            .map_err(|error| format!("Archive path is invalid: {error}"))?
            .to_path_buf();
        safe_archive_path(&path)?;
        let kind = entry.header().entry_type();
        if kind.is_symlink()
            || kind.is_hard_link()
            || kind.is_character_special()
            || kind.is_block_special()
            || kind.is_fifo()
        {
            return Err("Archive contains a link or special file.".to_string());
        }
        if !kind.is_file() {
            continue;
        }
        let file_name = path
            .file_name()
            .and_then(|name| name.to_str())
            .unwrap_or("");
        if file_name != expected_binary {
            continue;
        }
        let mut data = Vec::new();
        entry
            .by_ref()
            .take(MAX_BINARY_BYTES + 1)
            .read_to_end(&mut data)
            .map_err(|error| format!("Could not read binary from archive: {error}"))?;
        if data.len() as u64 > MAX_BINARY_BYTES {
            return Err("Extracted binary exceeds the size limit.".to_string());
        }
        if data.is_empty() {
            return Err("Extracted binary is empty.".to_string());
        }
        extracted = Some(data);
    }
    let Some(data) = extracted else {
        return Err("Expected binary was not found in the archive.".to_string());
    };
    fs::write(destination, &data).map_err(|error| format!("Could not write binary: {error}"))?;
    Ok(())
}

fn extract_zip(bytes: &[u8], expected_binary: &str, destination: &Path) -> Result<(), String> {
    let cursor = std::io::Cursor::new(bytes);
    let mut archive =
        zip::ZipArchive::new(cursor).map_err(|error| format!("Archive is invalid: {error}"))?;
    let mut extracted: Option<Vec<u8>> = None;
    for index in 0..archive.len() {
        let mut entry = archive
            .by_index(index)
            .map_err(|error| format!("Archive entry failed: {error}"))?;
        let enclosed = entry
            .enclosed_name()
            .ok_or_else(|| "Archive contains an unsafe path.".to_string())?;
        safe_archive_path(&enclosed)?;
        if let Some(mode) = entry.unix_mode() {
            if mode & 0o170000 == 0o120000 {
                return Err("Archive contains a symlink.".to_string());
            }
        }
        if entry.is_dir() {
            continue;
        }
        let file_name = enclosed
            .file_name()
            .and_then(|name| name.to_str())
            .unwrap_or("");
        if file_name != expected_binary {
            continue;
        }
        if entry.size() > MAX_BINARY_BYTES {
            return Err("Extracted binary exceeds the size limit.".to_string());
        }
        let mut data = Vec::new();
        entry
            .by_ref()
            .take(MAX_BINARY_BYTES + 1)
            .read_to_end(&mut data)
            .map_err(|error| format!("Could not read binary from archive: {error}"))?;
        if data.len() as u64 > MAX_BINARY_BYTES {
            return Err("Extracted binary exceeds the size limit.".to_string());
        }
        if data.is_empty() {
            return Err("Extracted binary is empty.".to_string());
        }
        extracted = Some(data);
    }
    let Some(data) = extracted else {
        return Err("Expected binary was not found in the archive.".to_string());
    };
    fs::write(destination, &data).map_err(|error| format!("Could not write binary: {error}"))?;
    Ok(())
}

fn set_executable(path: &Path) -> Result<(), String> {
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(path, fs::Permissions::from_mode(0o755))
            .map_err(|error| format!("Could not set binary permissions: {error}"))?;
    }
    let _ = path;
    Ok(())
}

#[derive(Clone, Copy)]
struct FetchPolicy<'a> {
    allow_hosts: &'a [&'a str],
    allow_http: bool,
}

fn install_asset(
    root: &Path,
    manifest: &ToolManifest,
    asset: ToolAsset,
    url: &str,
    sha256: &str,
    policy: FetchPolicy<'_>,
    bytes_override: Option<Vec<u8>>,
) -> Result<ToolStatus, String> {
    let bytes = match bytes_override {
        Some(bytes) => bytes,
        None => fetch_limited(
            url,
            MAX_ARCHIVE_BYTES,
            policy.allow_hosts,
            policy.allow_http,
        )?,
    };
    let actual = sha256_hex(&bytes);
    if !actual.eq_ignore_ascii_case(sha256) {
        let mut state = read_state(root, manifest.id);
        state.last_error = Some("Downloaded file did not match the pinned checksum.".to_string());
        let _ = write_state(root, manifest.id, &state);
        return Err("Downloaded file did not match the pinned checksum.".to_string());
    }
    let directory = tool_root(root, manifest.id);
    fs::create_dir_all(&directory)
        .map_err(|error| format!("Could not create tool directory: {error}"))?;
    let temp_dir = directory.join(format!(".tmp-{}", crate::agent::ids::new_id("tool")));
    let bin_dir = temp_dir.join("bin");
    fs::create_dir_all(&bin_dir)
        .map_err(|error| format!("Could not create staging folder: {error}"))?;
    let binary_path = bin_dir.join(binary_name(&asset));
    let result = match asset.format {
        ArchiveFormat::TarGz => extract_tar_gz(&bytes, binary_name(&asset), &binary_path),
        ArchiveFormat::Zip => extract_zip(&bytes, binary_name(&asset), &binary_path),
        ArchiveFormat::Raw => {
            if bytes.len() as u64 > MAX_BINARY_BYTES {
                Err("Extracted binary exceeds the size limit.".to_string())
            } else {
                fs::write(&binary_path, &bytes)
                    .map_err(|error| format!("Could not write binary: {error}"))
            }
        }
    };
    if let Err(error) = result {
        let _ = fs::remove_dir_all(&temp_dir);
        let mut state = read_state(root, manifest.id);
        state.last_error = Some(error.clone());
        let _ = write_state(root, manifest.id, &state);
        return Err(error);
    }
    if let Err(error) = set_executable(&binary_path) {
        let _ = fs::remove_dir_all(&temp_dir);
        return Err(error);
    }
    let metadata = serde_json::json!({
        "id": manifest.id,
        "version": manifest.version,
        "url": url,
        "sha256": actual,
        "installedAt": now_millis(),
    });
    let _ = fs::write(
        temp_dir.join("metadata.json"),
        serde_json::to_vec_pretty(&metadata).unwrap_or_default(),
    );
    let final_dir = directory.join(manifest.version);
    let mut state = read_state(root, manifest.id);
    let old_current = state.current.clone();
    if final_dir.exists() {
        let backup = directory.join(format!(".old-{}", crate::agent::ids::new_id("tool")));
        fs::rename(&final_dir, &backup)
            .map_err(|error| format!("Could not replace version: {error}"))?;
        if let Err(error) = fs::rename(&temp_dir, &final_dir) {
            let _ = fs::rename(&backup, &final_dir);
            let _ = fs::remove_dir_all(&temp_dir);
            return Err(format!("Could not install version: {error}"));
        }
        let _ = fs::remove_dir_all(&backup);
    } else if let Err(error) = fs::rename(&temp_dir, &final_dir) {
        let _ = fs::remove_dir_all(&temp_dir);
        return Err(format!("Could not install version: {error}"));
    }
    if old_current.as_deref() != Some(manifest.version) {
        state.previous = old_current;
    }
    state.current = Some(manifest.version.to_string());
    if !state
        .versions
        .iter()
        .any(|version| version == manifest.version)
    {
        state.versions.push(manifest.version.to_string());
    }
    state.last_error = None;
    write_state(root, manifest.id, &state)?;
    Ok(status_for(root, manifest, &global_enabled()))
}

fn global_enabled() -> Vec<String> {
    global().lock_or_recover().enabled.iter().cloned().collect()
}

fn status_for(root: &Path, manifest: &ToolManifest, enabled: &[String]) -> ToolStatus {
    statuses(root, enabled)
        .into_iter()
        .find(|status| status.id == manifest.id)
        .expect("manifest status exists")
}

pub fn install(root: &Path, id: &str) -> Result<ToolStatus, String> {
    let manifest = manifest(id).ok_or_else(|| "Unknown tool.".to_string())?;
    let asset = asset_for_platform(manifest, &current_platform())
        .ok_or_else(|| format!("{} is not available for this platform.", manifest.name))?;
    install_asset(
        root,
        manifest,
        asset,
        asset.url,
        asset.sha256,
        FetchPolicy {
            allow_hosts: &[
                "github.com",
                "release-assets.githubusercontent.com",
                "objects.githubusercontent.com",
            ],
            allow_http: false,
        },
        None,
    )
}

pub fn update(root: &Path, id: &str) -> Result<ToolStatus, String> {
    let manifest = manifest(id).ok_or_else(|| "Unknown tool.".to_string())?;
    let state = read_state(root, id);
    if state.current.as_deref() == Some(manifest.version) {
        return Err("Already at the manifest version.".to_string());
    }
    install(root, id)
}

pub fn rollback(root: &Path, id: &str) -> Result<ToolStatus, String> {
    let manifest = manifest(id).ok_or_else(|| "Unknown tool.".to_string())?;
    let mut state = read_state(root, id);
    let previous = state
        .previous
        .clone()
        .ok_or_else(|| "No previous version is available.".to_string())?;
    if managed_binary(root, manifest, &previous).is_none() {
        return Err("The previous version is no longer installed.".to_string());
    }
    let current = state.current.replace(previous.clone());
    state.previous = current;
    write_state(root, id, &state)?;
    Ok(status_for(root, manifest, &global_enabled()))
}

pub fn uninstall(root: &Path, id: &str) -> Result<ToolStatus, String> {
    let manifest = manifest(id).ok_or_else(|| "Unknown tool.".to_string())?;
    let directory = tool_root(root, id);
    if directory.exists() {
        fs::remove_dir_all(&directory)
            .map_err(|error| format!("Could not remove tool: {error}"))?;
    }
    Ok(status_for(root, manifest, &global_enabled()))
}

pub fn auto_update_due(last_checked_ms: u64, now_ms: u64, enabled: bool) -> bool {
    enabled
        && (last_checked_ms == 0
            || now_ms.saturating_sub(last_checked_ms) >= AUTO_UPDATE_INTERVAL_MS)
}

fn release_tag_from_location(location: Option<&str>) -> Result<String, String> {
    let location = location.ok_or_else(|| "Release check had no redirect.".to_string())?;
    let tag = location
        .rsplit('/')
        .find(|part| !part.is_empty())
        .ok_or_else(|| "Release tag is missing.".to_string())?;
    Ok(tag.trim_start_matches('v').to_string())
}

pub fn latest_release_tag(repo: &str) -> Result<String, String> {
    let url = format!("https://github.com/{repo}/releases/latest");
    validate_url(&url, &["github.com"], false)?;
    let agent = ureq::AgentBuilder::new()
        .redirects(0)
        .timeout_connect(Duration::from_secs(10))
        .timeout_read(Duration::from_secs(20))
        .build();
    match agent.get(&url).call() {
        Ok(response) if (300..400).contains(&response.status()) => {
            release_tag_from_location(response.header("location"))
        }
        Ok(_) => Err("Unexpected release check response.".to_string()),
        Err(ureq::Error::Status(code, response)) if (300..400).contains(&code) => {
            release_tag_from_location(response.header("location"))
        }
        Err(error) => Err(format!("Release check failed: {error}")),
    }
}

#[cfg(test)]
fn install_asset_for_test(
    root: &Path,
    id: &str,
    url: &str,
    sha256: &str,
    allow_hosts: &[&str],
    allow_http: bool,
) -> Result<ToolStatus, String> {
    let manifest = manifest(id).ok_or_else(|| "Unknown tool.".to_string())?;
    let asset = asset_for_platform(manifest, &current_platform())
        .ok_or_else(|| "Unsupported platform.".to_string())?;
    install_asset(
        root,
        manifest,
        asset,
        url,
        sha256,
        FetchPolicy {
            allow_hosts,
            allow_http,
        },
        None,
    )
}

pub fn start_auto_update_thread() {
    let Some(root) = root_dir() else {
        return;
    };
    std::thread::Builder::new()
        .name("arc-tool-auto-update".to_string())
        .spawn(move || loop {
            let (enabled_tools, auto_update) = {
                let global = global().lock_or_recover();
                (global.enabled.clone(), global.auto_update)
            };
            if auto_update {
                let now = now_millis();
                for manifest in MANIFESTS {
                    if !enabled_tools.contains(manifest.id) {
                        continue;
                    }
                    let mut state = read_state(&root, manifest.id);
                    if state.current.is_none() || !auto_update_due(state.last_checked_ms, now, auto_update) {
                        continue;
                    }
                    state.last_checked_ms = now;
                    match latest_release_tag(manifest.repo) {
                        Ok(tag) if newer_version(&tag, manifest.version) => {
                            state.last_error = Some("A newer release exists; update the Arc tool manifest before updating.".to_string());
                        }
                        Ok(_) => {
                            if state.current.as_deref() != Some(manifest.version) {
                                let _ = install(&root, manifest.id);
                                state = read_state(&root, manifest.id);
                            }
                            state.last_checked_ms = now;
                        }
                        Err(error) => {
                            state.last_error = Some(error);
                        }
                    }
                    let _ = write_state(&root, manifest.id, &state);
                }
            }
            std::thread::sleep(Duration::from_secs(60 * 60));
        })
        .ok();
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write as _;
    use std::net::TcpListener;

    fn temp_root(label: &str) -> PathBuf {
        let root = std::env::temp_dir().join(format!(
            "arc-managed-tools-{label}-{}-{}",
            std::process::id(),
            now_millis()
        ));
        let _ = fs::remove_dir_all(&root);
        fs::create_dir_all(&root).unwrap();
        root
    }

    fn tar_gz_with(binary: &str, extra_unsafe: bool) -> Vec<u8> {
        let mut encoder = flate2::write::GzEncoder::new(Vec::new(), flate2::Compression::default());
        {
            let mut builder = tar::Builder::new(&mut encoder);
            let mut header = tar::Header::new_gnu();
            header.set_size(4);
            header.set_mode(0o755);
            header.set_cksum();
            builder
                .append_data(&mut header, binary, &b"fake"[..])
                .unwrap();
            if extra_unsafe {
                let mut link = tar::Header::new_gnu();
                link.set_entry_type(tar::EntryType::Symlink);
                link.set_size(0);
                link.set_mode(0o777);
                builder.append_link(&mut link, "link", "target").unwrap();
            }
            builder.finish().unwrap();
        }
        encoder.finish().unwrap()
    }

    fn serve_once(bytes: Vec<u8>) -> (String, std::thread::JoinHandle<()>) {
        let listener = TcpListener::bind(("127.0.0.1", 0)).unwrap();
        let port = listener.local_addr().unwrap().port();
        let handle = std::thread::spawn(move || {
            if let Ok((mut stream, _)) = listener.accept() {
                let mut buffer = [0u8; 1024];
                let _ = stream.read(&mut buffer);
                let header = format!(
                    "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                    bytes.len()
                );
                let _ = stream.write_all(header.as_bytes());
                let _ = stream.write_all(&bytes);
            }
        });
        (format!("http://127.0.0.1:{port}/tool"), handle)
    }

    #[test]
    fn fetch_limited_follows_redirect() {
        let listener = TcpListener::bind(("127.0.0.1", 0)).unwrap();
        let port = listener.local_addr().unwrap().port();
        let handle = std::thread::spawn(move || {
            let responses = [
                "HTTP/1.1 301 Moved Permanently\r\nLocation: /final\r\nContent-Length: 0\r\nConnection: close\r\n\r\n",
                "HTTP/1.1 200 OK\r\nContent-Length: 2\r\nConnection: close\r\n\r\nok",
            ];
            for response in responses {
                if let Ok((mut stream, _)) = listener.accept() {
                    let mut buffer = [0u8; 1024];
                    let _ = stream.read(&mut buffer);
                    let _ = stream.write_all(response.as_bytes());
                }
            }
        });
        let url = format!("http://127.0.0.1:{port}/start");
        let bytes = fetch_limited(&url, 10, &["127.0.0.1"], true).unwrap();
        handle.join().unwrap();
        assert_eq!(bytes, b"ok");
    }

    #[test]
    fn manifest_platform_matrix_and_unsupported_platforms() {
        for id in CURATED_TOOLS {
            assert!(manifest(id).is_some());
        }
        let ripgrep = manifest("ripgrep").unwrap();
        assert!(asset_for_platform(ripgrep, "windows-aarch64").is_some());
        let rtk = manifest("rtk").unwrap();
        assert!(asset_for_platform(rtk, "windows-aarch64").is_none());
        let downshift = manifest("downshift").unwrap();
        assert!(asset_for_platform(downshift, "windows-aarch64").is_none());
        let sift = manifest("sift").unwrap();
        assert!(asset_for_platform(sift, "windows-aarch64").is_none());
        for manifest in MANIFESTS {
            for (_, asset) in manifest.assets {
                assert!(asset.url.starts_with("https://github.com/"));
                assert_eq!(asset.sha256.len(), 64);
            }
        }
    }

    #[test]
    fn install_verify_rollback_uninstall_and_checksum_failure() {
        let root = temp_root("install");
        let manifest = manifest("rtk").unwrap();
        let asset = asset_for_platform(manifest, &current_platform()).unwrap();
        let archive = tar_gz_with(asset.binary, false);
        let good_sha = sha256_hex(&archive);
        {
            let (url, server) = serve_once(archive.clone());
            let status =
                install_asset_for_test(&root, "rtk", &url, &good_sha, &["127.0.0.1"], true)
                    .unwrap();
            server.join().unwrap();
            assert_eq!(status.status, "arc-managed");
            assert!(status.binary_path.is_some());
        }
        let state = read_state(&root, "rtk");
        assert_eq!(state.current.as_deref(), Some(manifest.version));

        // Rollback-safe old version.
        let old_version = "0.9.0";
        let version_dir = tool_root(&root, "rtk").join(old_version).join("bin");
        fs::create_dir_all(&version_dir).unwrap();
        fs::write(version_dir.join(asset.binary), b"old").unwrap();
        set_executable(&version_dir.join(asset.binary)).unwrap();
        state_prepare_previous(&root, "rtk", old_version);
        let rolled = rollback(&root, "rtk").unwrap();
        assert_eq!(rolled.managed_current.as_deref(), Some(old_version));

        let (url, server) = serve_once(archive.clone());
        let bad = install_asset_for_test(&root, "rtk", &url, &"0".repeat(64), &["127.0.0.1"], true);
        server.join().unwrap();
        assert!(bad.is_err());
        assert_eq!(
            read_state(&root, "rtk").current.as_deref(),
            Some(old_version)
        );

        let status = uninstall(&root, "rtk").unwrap();
        assert!(status.managed_current.is_none());
        let _ = fs::remove_dir_all(root);
    }

    fn state_prepare_previous(root: &Path, id: &str, previous: &str) {
        let mut state = read_state(root, id);
        state.previous = Some(previous.to_string());
        write_state(root, id, &state).unwrap();
    }

    #[test]
    fn rejects_archive_traversal_and_symlinks() {
        assert!(safe_archive_path(Path::new("../escape")).is_err());
        assert!(safe_archive_path(Path::new("/absolute")).is_err());
        let root = temp_root("traversal");
        let manifest = manifest("rtk").unwrap();
        let asset = asset_for_platform(manifest, &current_platform()).unwrap();
        let archive = tar_gz_with(asset.binary, true);
        let sha = sha256_hex(&archive);
        let (url, server) = serve_once(archive);
        let result = install_asset_for_test(&root, "rtk", &url, &sha, &["127.0.0.1"], true);
        server.join().unwrap();
        assert!(result.is_err());
        assert!(read_state(&root, "rtk").current.is_none());
        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn path_isolation_only_exposes_enabled_active_versions() {
        let root = temp_root("path");
        let manifest = manifest("rtk").unwrap();
        let asset = asset_for_platform(manifest, &current_platform()).unwrap();
        let version_dir = tool_root(&root, "rtk").join(manifest.version).join("bin");
        fs::create_dir_all(&version_dir).unwrap();
        fs::write(version_dir.join(asset.binary), b"bin").unwrap();
        write_state(
            &root,
            "rtk",
            &ToolInstallState {
                current: Some(manifest.version.to_string()),
                ..ToolInstallState::default()
            },
        )
        .unwrap();
        let previous_root = root_dir();
        set_root(root.clone());
        set_enabled_tools(Vec::new());
        assert!(active_bin_dirs().is_empty());
        set_enabled_tools(vec!["rtk".into()]);
        let dirs = active_bin_dirs();
        assert_eq!(dirs, vec![version_dir]);
        set_enabled_tools(Vec::new());
        assert!(active_bin_dirs().is_empty());
        if let Some(previous) = previous_root {
            set_root(previous);
        }
        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn auto_update_is_daily_and_fails_closed() {
        assert!(!auto_update_due(0, 1000, false));
        assert!(auto_update_due(0, 1000, true));
        assert!(!auto_update_due(
            1000,
            1000 + AUTO_UPDATE_INTERVAL_MS - 1,
            true
        ));
        assert!(auto_update_due(1000, 1000 + AUTO_UPDATE_INTERVAL_MS, true));
        let root = temp_root("auto");
        let state = read_state(&root, "sift");
        assert!(state.current.is_none());
        assert!(latest_release_tag("bad host").is_err());
        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn url_allowlist_rejects_non_https_and_unlisted_hosts() {
        assert!(validate_url("http://github.com/x", &["github.com"], false).is_err());
        assert!(validate_url("https://evil.example/x", &["github.com"], false).is_err());
        assert!(validate_url("https://github.com/x", &["github.com"], false).is_ok());
        assert!(validate_url("https://user:pass@github.com/x", &["github.com"], false).is_err());
    }
}
