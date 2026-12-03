use std::collections::VecDeque;
use std::env;
use std::io::{BufRead, BufReader, Read};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStderr, Command, Stdio};
use std::sync::mpsc::channel;
use std::sync::{Arc, Condvar, Mutex};
use std::thread;
use std::time::{Duration, Instant};

use super::ids::iso_now;

const MIN_VERSION: (u64, u64, u64) = (1, 19, 5);
const MAX_MAJOR: u64 = 3;
const VERSION_TIMEOUT: Duration = Duration::from_secs(5);

#[allow(dead_code)]
pub struct ServerHandle {
    pub instance_id: String,
    pub port: u16,
    pub password: String,
    pub version: String,
    pub binary: String,
    pub pid: u32,
    pub managed_id: Option<u64>,
    pub child: Child,
    pub started_at: String,
}

pub fn resolve_binary(executable: &str, configured: Option<&str>) -> Result<PathBuf, String> {
    if let Some(path) = configured.map(str::trim).filter(|value| !value.is_empty()) {
        if let Some(candidate) = crate::resolve_executable_path(Path::new(path)) {
            return Ok(candidate);
        }
        return Err(format!(
            "Configured {executable} binary was not found: {path}"
        ));
    }
    if let Some(path) = crate::find_executable(executable) {
        return Ok(path);
    }
    Err(format!(
        "{executable} was not found. Install it, or set its binary path in the provider instance."
    ))
}

pub fn log_timing(step: &str, driver: &str, started: Instant) {
    eprintln!(
        "[agent] event=timing step={step} driver={driver} ms={}",
        started.elapsed().as_millis()
    );
}

pub fn read_version(binary: &Path) -> Result<String, String> {
    let mut child = crate::external_command(&binary.to_string_lossy())
        .arg("--version")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|error| format!("Could not run provider binary: {error}"))?;
    let deadline = Instant::now() + VERSION_TIMEOUT;
    let status = loop {
        match child.try_wait() {
            Ok(Some(status)) => break status,
            Ok(None) if Instant::now() < deadline => thread::sleep(Duration::from_millis(25)),
            Ok(None) => {
                kill_child(&mut child);
                return Err("Provider version check timed out.".to_string());
            }
            Err(error) => {
                kill_child(&mut child);
                return Err(format!("Could not run provider binary: {error}"));
            }
        }
    };
    let mut stdout = String::new();
    let mut stderr = String::new();
    if let Some(mut pipe) = child.stdout.take() {
        let _ = pipe.read_to_string(&mut stdout);
    }
    if let Some(mut pipe) = child.stderr.take() {
        let _ = pipe.read_to_string(&mut stderr);
    }
    if !status.success() {
        return Err(format!("Provider version check failed: {}", stderr.trim()));
    }
    Ok(version_token(&stdout).to_string())
}

fn kill_child(child: &mut Child) {
    #[cfg(unix)]
    unsafe {
        libc::kill(-(child.id() as i32), libc::SIGKILL);
    }
    let _ = child.kill();
    let _ = child.wait();
}

fn version_token(raw: &str) -> &str {
    raw.split_whitespace()
        .find(|part| {
            let mut chars = part.chars();
            match chars.next() {
                Some(first) if first.is_ascii_digit() => true,
                Some('v' | 'V') => chars.next().is_some_and(|value| value.is_ascii_digit()),
                _ => false,
            }
        })
        .unwrap_or(raw.trim())
        .trim_start_matches(['v', 'V'])
}

pub fn probe_version(binary: &Path) -> Result<String, String> {
    let version = read_version(binary)?;
    validate_version(&version)?;
    Ok(version)
}

pub fn validate_version(version: &str) -> Result<(), String> {
    let parsed = parse_version(version)
        .ok_or_else(|| format!("Could not parse OpenCode version: {version}"))?;
    if parsed < MIN_VERSION {
        return Err(format!(
            "OpenCode {version} is too old. Arc requires 1.19.5 or newer."
        ));
    }
    if parsed.0 >= MAX_MAJOR {
        return Err(format!(
            "OpenCode {version} is not supported. Arc supports OpenCode 1.x and 2.x."
        ));
    }
    Ok(())
}

fn parse_version(value: &str) -> Option<(u64, u64, u64)> {
    let mut parts = value.trim().trim_start_matches('v').split('.');
    let major = parts.next()?.parse().ok()?;
    let minor = parts.next().unwrap_or("0").parse().ok()?;
    let patch = parts
        .next()
        .unwrap_or("0")
        .split(|character: char| !character.is_ascii_digit())
        .next()
        .unwrap_or("0")
        .parse()
        .ok()?;
    Some((major, minor, patch))
}

pub fn spawn(
    instance_id: &str,
    binary: &Path,
    password: &str,
    processes: &crate::process::ProcessManager,
) -> Result<ServerHandle, String> {
    let started = Instant::now();
    let version = probe_version(binary)?;
    log_timing("version", "opencode", started);
    let started = Instant::now();
    let mut command = crate::external_command(&binary.to_string_lossy());
    command
        .arg("serve")
        .arg("--hostname")
        .arg("127.0.0.1")
        .arg("--port")
        .arg("0")
        .env("OPENCODE_SERVER_PASSWORD", password)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    strip_foreign_credentials(&mut command);
    let mut child = command
        .spawn()
        .map_err(|error| format!("Could not start OpenCode: {error}"))?;
    let managed_id = processes.register(format!("agent:opencode:{instance_id}"), child.id());

    let stdout = child
        .stdout
        .take()
        .ok_or_else(|| "Could not read OpenCode output.".to_string())?;
    let stderr = StderrTail::capture(child.stderr.take());
    let (sender, receiver) = channel();
    thread::spawn(move || {
        for line in BufReader::new(stdout).lines().map_while(Result::ok) {
            if let Some(port) = parse_listening_port(&line) {
                let _ = sender.send(port);
            }
        }
    });
    let port = match receiver.recv_timeout(Duration::from_secs(15)) {
        Ok(port) => port,
        Err(_) => {
            if let Some(managed) = managed_id {
                processes.stop(managed, Duration::from_millis(200));
            }
            let _ = child.kill();
            let _ = child.wait();
            return Err(stderr.append_to(
                "OpenCode did not report a listening address within 15 seconds.".to_string(),
            ));
        }
    };
    log_timing("spawn", "opencode", started);
    let pid = child.id();
    Ok(ServerHandle {
        instance_id: instance_id.to_string(),
        port,
        password: password.to_string(),
        version,
        binary: binary.to_string_lossy().into_owned(),
        pid,
        managed_id,
        child,
        started_at: iso_now(),
    })
}

impl ServerHandle {
    pub fn stop(&mut self, processes: &crate::process::ProcessManager) {
        if let Some(managed) = self.managed_id.take() {
            processes.stop(managed, crate::process::STOP_GRACE);
        } else {
            let _ = self.child.kill();
        }
        let _ = self.child.wait();
    }
}

pub fn parse_listening_port(line: &str) -> Option<u16> {
    let marker = "http://";
    let start = line.find(marker)? + marker.len();
    let rest = &line[start..];
    let host_end = rest.find(':')?;
    let host = &rest[..host_end];
    if host != "127.0.0.1" && host != "localhost" {
        return None;
    }
    let digits: String = rest[host_end + 1..]
        .chars()
        .take_while(char::is_ascii_digit)
        .collect();
    digits.parse().ok()
}

const STDERR_TAIL_BYTES: usize = 4096;
const STDERR_LINE_CHARS: usize = 300;
const STDERR_WAIT: Duration = Duration::from_millis(300);

#[derive(Default)]
struct TailBuffer {
    bytes: VecDeque<u8>,
    done: bool,
}

#[derive(Clone, Default)]
pub(crate) struct StderrTail(Arc<(Mutex<TailBuffer>, Condvar)>);

impl StderrTail {
    pub(crate) fn capture(stderr: Option<ChildStderr>) -> Self {
        let tail = Self::default();
        let Some(mut stderr) = stderr else {
            tail.finish();
            return tail;
        };
        let writer = tail.clone();
        thread::spawn(move || {
            let mut chunk = [0u8; 1024];
            loop {
                match stderr.read(&mut chunk) {
                    Ok(0) | Err(_) => break,
                    Ok(read) => writer.push(&chunk[..read]),
                }
            }
            writer.finish();
        });
        tail
    }

    fn push(&self, chunk: &[u8]) {
        let (lock, _) = &*self.0;
        let mut buffer = lock.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        buffer.bytes.extend(chunk);
        let excess = buffer.bytes.len().saturating_sub(STDERR_TAIL_BYTES);
        buffer.bytes.drain(..excess);
    }

    fn finish(&self) {
        let (lock, signal) = &*self.0;
        lock.lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .done = true;
        signal.notify_all();
    }

    pub(crate) fn last_line(&self) -> Option<String> {
        let (lock, signal) = &*self.0;
        let buffer = lock.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        let (buffer, _) = signal
            .wait_timeout_while(buffer, STDERR_WAIT, |buffer| !buffer.done)
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        let bytes: Vec<u8> = buffer.bytes.iter().copied().collect();
        last_stderr_line(&String::from_utf8_lossy(&bytes))
    }

    pub(crate) fn append_to(&self, message: String) -> String {
        match self.last_line() {
            Some(line) => format!("{message}: {line}"),
            None => message,
        }
    }
}

pub(crate) fn last_stderr_line(text: &str) -> Option<String> {
    let line = text
        .lines()
        .map(|line| strip_ansi(line).trim().to_string())
        .rfind(|line| !line.is_empty())?;
    let line = redact_secrets(&line);
    let mut shortened: String = line.chars().take(STDERR_LINE_CHARS).collect();
    if shortened.len() < line.len() {
        shortened.push('…');
    }
    Some(shortened)
}

fn strip_ansi(line: &str) -> String {
    let mut output = String::with_capacity(line.len());
    let mut chars = line.chars().peekable();
    while let Some(character) = chars.next() {
        if character == '\u{1b}' {
            if chars.peek() == Some(&'[') {
                chars.next();
                for next in chars.by_ref() {
                    if next.is_ascii_alphabetic() {
                        break;
                    }
                }
            }
            continue;
        }
        if !character.is_control() || character == '\t' {
            output.push(character);
        }
    }
    output
}

fn redact_secrets(line: &str) -> String {
    let mut redact_next = false;
    line.split(' ')
        .map(|word| {
            if word.is_empty() {
                return String::new();
            }
            let lower = word.to_ascii_lowercase();
            if lower == "bearer" || lower == "basic" {
                redact_next = true;
                return word.to_string();
            }
            if std::mem::take(&mut redact_next) {
                return "[redacted]".to_string();
            }
            if let Some(index) = word.find(['=', ':']) {
                let (key, value) = word.split_at(index);
                if value.len() > 1 && sensitive_key(key) {
                    return format!("{key}{}[redacted]", &value[..1]);
                }
                if value.len() == 1 && sensitive_key(key) {
                    redact_next = true;
                }
            }
            if looks_like_secret(word) {
                return "[redacted]".to_string();
            }
            word.to_string()
        })
        .collect::<Vec<_>>()
        .join(" ")
}

fn sensitive_key(key: &str) -> bool {
    let key =
        key.trim_matches(|character: char| !character.is_ascii_alphanumeric() && character != '_');
    let upper = key.to_ascii_uppercase();
    is_foreign_credential(&upper)
        || [
            "KEY",
            "TOKEN",
            "SECRET",
            "PASSWORD",
            "PASSWD",
            "AUTHORIZATION",
            "CREDENTIAL",
        ]
        .iter()
        .any(|marker| upper.contains(marker))
}

fn looks_like_secret(word: &str) -> bool {
    let word = word.trim_matches(|character: char| "\"'`,;()[]{}<>".contains(character));
    [
        "sk-",
        "ghp_",
        "gho_",
        "ghs_",
        "ghu_",
        "github_pat_",
        "xoxb-",
        "xoxp-",
        "AKIA",
        "AIza",
    ]
    .iter()
    .any(|prefix| word.starts_with(prefix) && word.len() >= prefix.len() + 12)
}

pub(crate) fn strip_foreign_credentials(command: &mut Command) {
    for (key, _) in env::vars_os() {
        let key = key.to_string_lossy();
        if is_foreign_credential(&key) {
            command.env_remove(key.as_ref());
        }
    }
}

fn is_foreign_credential(key: &str) -> bool {
    const PREFIXES: [&str; 6] = [
        "ANTHROPIC_",
        "OPENAI_",
        "GEMINI_",
        "GOOGLE_",
        "AWS_",
        "AZURE_",
    ];
    const EXACT: [&str; 2] = ["GITHUB_TOKEN", "GH_TOKEN"];
    PREFIXES.iter().any(|prefix| key.starts_with(prefix))
        || EXACT.contains(&key)
        || key.ends_with("_API_KEY")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_supported_versions() {
        assert!(validate_version("1.19.5").is_ok());
        assert!(validate_version("v1.20.0").is_ok());
        assert!(validate_version("1.18.9").is_err());
        assert!(validate_version("2.0.0").is_ok());
        assert!(validate_version("v2.4.3").is_ok());
        assert!(validate_version("3.0.0").is_err());
    }

    #[test]
    fn extracts_version_token_from_prefixed_output() {
        assert_eq!(version_token("opencode v2.4.3"), "2.4.3");
        assert_eq!(version_token("opencode v1.20.1\n"), "1.20.1");
        assert_eq!(version_token("1.19.5\n"), "1.19.5");
        assert_eq!(version_token("codex-cli 0.60.0"), "0.60.0");
    }

    #[test]
    fn parses_listening_urls() {
        assert_eq!(
            parse_listening_port("opencode server listening on http://127.0.0.1:34567"),
            Some(34567)
        );
        assert_eq!(parse_listening_port("no address here"), None);
        assert_eq!(parse_listening_port("http://0.0.0.0:1234"), None);
    }

    #[test]
    fn keeps_only_the_last_non_empty_stderr_line() {
        assert_eq!(
            last_stderr_line("starting\nError: port in use\n\n  \n"),
            Some("Error: port in use".to_string())
        );
        assert_eq!(
            last_stderr_line("\u{1b}[31mfatal: no config\u{1b}[0m\r\n"),
            Some("fatal: no config".to_string())
        );
        assert_eq!(last_stderr_line("\n \n"), None);
        let long = "x".repeat(STDERR_LINE_CHARS + 50);
        assert_eq!(
            last_stderr_line(&long).map(|line| line.chars().count()),
            Some(STDERR_LINE_CHARS + 1)
        );
    }

    #[test]
    fn redacts_credentials_in_stderr_lines() {
        assert_eq!(
            redact_secrets("auth failed OPENAI_API_KEY=abc123 retry"),
            "auth failed OPENAI_API_KEY=[redacted] retry"
        );
        assert_eq!(
            redact_secrets("header Authorization: Bearer abcdef"),
            "header Authorization: Bearer [redacted]"
        );
        assert_eq!(
            redact_secrets("token: ghp_0123456789abcdef0123 rejected"),
            "token: [redacted] rejected"
        );
        assert_eq!(
            redact_secrets("using sk-proj-0123456789abcdef"),
            "using [redacted]"
        );
        assert_eq!(
            redact_secrets("Error: listen EADDRINUSE 127.0.0.1:4096"),
            "Error: listen EADDRINUSE 127.0.0.1:4096"
        );
    }

    #[test]
    fn stderr_tail_keeps_the_last_bytes() {
        let tail = StderrTail::default();
        tail.push(&vec![b'a'; STDERR_TAIL_BYTES]);
        tail.push(b"\nlast line\n");
        tail.finish();
        assert_eq!(tail.last_line(), Some("last line".to_string()));
        assert_eq!(
            tail.append_to("OpenCode failed".to_string()),
            "OpenCode failed: last line"
        );
        assert_eq!(
            StderrTail::capture(None).append_to("no stderr".to_string()),
            "no stderr"
        );
    }

    #[test]
    fn identifies_foreign_credentials() {
        assert!(is_foreign_credential("OPENAI_API_KEY"));
        assert!(is_foreign_credential("GITHUB_TOKEN"));
        assert!(is_foreign_credential("SOME_API_KEY"));
        assert!(!is_foreign_credential("PATH"));
        assert!(!is_foreign_credential("OPENCODE_SERVER_PASSWORD"));
    }
}
