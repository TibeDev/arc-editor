use std::path::{Path, PathBuf};

use serde::Serialize;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Os {
    Linux,
    Macos,
    Windows,
}

pub fn current_os() -> Os {
    if cfg!(target_os = "windows") {
        Os::Windows
    } else if cfg!(target_os = "macos") {
        Os::Macos
    } else {
        Os::Linux
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Install {
    Npm(&'static str),
    Script {
        unix: &'static str,
        windows: &'static str,
    },
    Manual,
}

pub struct ProviderRecipe {
    pub driver: &'static str,
    pub binaries: &'static [&'static str],
    pub npx_package: Option<&'static str>,
    pub requires: &'static [&'static str],
    pub args: &'static [&'static str],
    pub env: &'static [(&'static str, &'static str)],
    install: Install,
    pub docs_url: &'static str,
    pub login_hint: Option<&'static str>,
}

const RECIPES: &[ProviderRecipe] = &[
    ProviderRecipe {
        driver: "opencode",
        binaries: &["opencode"],
        npx_package: None,
        requires: &[],
        args: &[],
        env: &[],
        install: Install::Npm("opencode-ai"),
        docs_url: "https://opencode.ai/docs",
        login_hint: Some("Sign in with `opencode auth login`."),
    },
    ProviderRecipe {
        driver: "codex",
        binaries: &["codex"],
        npx_package: None,
        requires: &[],
        args: &[],
        env: &[],
        install: Install::Npm("@openai/codex"),
        docs_url: "https://developers.openai.com/codex/cli",
        login_hint: Some("Sign in with `codex login`."),
    },
    ProviderRecipe {
        driver: "claude",
        binaries: &["claude-agent-acp"],
        npx_package: Some("@agentclientprotocol/claude-agent-acp"),
        requires: &[],
        args: &[],
        env: &[],
        install: Install::Npm("@agentclientprotocol/claude-agent-acp"),
        docs_url: "https://github.com/agentclientprotocol/claude-agent-acp",
        login_hint: Some("Sign in to Claude Code with `claude` first."),
    },
    ProviderRecipe {
        driver: "cursor",
        binaries: &["cursor-agent"],
        npx_package: None,
        requires: &[],
        args: &["acp"],
        env: &[],
        install: Install::Script {
            unix: "curl https://cursor.com/install -fsS | bash",
            windows: "powershell -NoProfile -Command \"irm 'https://cursor.com/install?win32=true' | iex\"",
        },
        docs_url: "https://cursor.com/docs/cli/installation",
        login_hint: Some("Sign in with `cursor-agent login`."),
    },
    ProviderRecipe {
        driver: "grok",
        binaries: &["grok"],
        npx_package: Some("@xai-official/grok"),
        requires: &[],
        args: &["agent", "stdio"],
        env: &[],
        install: Install::Npm("@xai-official/grok"),
        docs_url: "https://www.npmjs.com/package/@xai-official/grok",
        login_hint: Some("Sign in with `grok` in a terminal."),
    },
    ProviderRecipe {
        driver: "antigravity",
        binaries: &["agy"],
        npx_package: None,
        requires: &[],
        args: &["acp"],
        env: &[],
        install: Install::Manual,
        docs_url: "https://antigravity.google/docs/cli/install",
        login_hint: Some("Sign in with `agy acp --login`."),
    },
    ProviderRecipe {
        driver: "muse-code",
        binaries: &["muse"],
        npx_package: None,
        requires: &[],
        args: &["acp"],
        env: &[("MUSE_EXPERIMENTAL_ACP", "on")],
        install: Install::Manual,
        docs_url: "https://zed.dev/acp/agent/muse-code",
        login_hint: None,
    },
    ProviderRecipe {
        driver: "pi",
        binaries: &["pi-acp"],
        npx_package: Some("pi-acp"),
        requires: &["pi"],
        args: &[],
        env: &[],
        install: Install::Npm("@earendil-works/pi-coding-agent pi-acp"),
        docs_url: "https://github.com/svkozak/pi-acp",
        login_hint: Some("Sign in with `pi` in a terminal."),
    },
    ProviderRecipe {
        driver: "freepi",
        binaries: &["free-pi-cli"],
        npx_package: None,
        requires: &[],
        args: &[],
        env: &[],
        install: Install::Npm("free-pi-cli"),
        docs_url: "https://www.npmjs.com/package/free-pi-cli",
        login_hint: None,
    },
    ProviderRecipe {
        driver: "freebuff",
        binaries: &["freebuff"],
        npx_package: None,
        requires: &[],
        args: &[],
        env: &[],
        install: Install::Npm("freebuff"),
        docs_url: "https://github.com/CodebuffAI/codebuff",
        login_hint: None,
    },
];

pub fn recipe(driver: &str) -> Option<&'static ProviderRecipe> {
    RECIPES.iter().find(|recipe| recipe.driver == driver)
}

#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct InstallStep {
    pub command: String,
    pub auto: bool,
    pub shell: &'static str,
    pub needs_npm: bool,
}

fn default_shell(os: Os) -> &'static str {
    if os == Os::Windows {
        "cmd"
    } else {
        "sh"
    }
}

pub fn recipe_for(driver: &str, os: Os) -> Option<InstallStep> {
    match recipe(driver)?.install {
        Install::Npm(packages) => Some(InstallStep {
            command: format!("npm i -g {packages}"),
            auto: true,
            shell: default_shell(os),
            needs_npm: true,
        }),
        Install::Script { unix, windows } => Some(if os == Os::Windows {
            InstallStep {
                command: windows.to_string(),
                auto: true,
                shell: "powershell",
                needs_npm: false,
            }
        } else {
            InstallStep {
                command: unix.to_string(),
                auto: true,
                shell: "sh",
                needs_npm: false,
            }
        }),
        Install::Manual => None,
    }
}

pub const NODE_DOCS_URL: &str = "https://nodejs.org/en/download";

pub fn node_install_for(os: Os, arch_linux: bool) -> Option<InstallStep> {
    let command = match os {
        Os::Windows => "winget install OpenJS.NodeJS.LTS",
        Os::Macos => "brew install node",
        Os::Linux if arch_linux => "sudo pacman -S --needed nodejs npm",
        Os::Linux => return None,
    };
    Some(InstallStep {
        command: command.to_string(),
        auto: true,
        shell: default_shell(os),
        needs_npm: false,
    })
}

pub fn is_arch_linux() -> bool {
    Path::new("/etc/arch-release").exists()
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Launch {
    Binary(PathBuf),
    Npx(PathBuf, &'static str),
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Detection {
    pub status: &'static str,
    pub launch: Option<Launch>,
    pub missing: Vec<String>,
}

pub fn detect(
    recipe: &ProviderRecipe,
    configured: Option<&str>,
    resolve_configured: impl Fn(&Path) -> Option<PathBuf>,
    lookup: impl Fn(&str) -> Option<PathBuf>,
) -> Detection {
    let configured = configured.map(str::trim).filter(|value| !value.is_empty());
    let launch = match configured {
        Some(path) => resolve_configured(Path::new(path)).map(Launch::Binary),
        None => recipe
            .binaries
            .iter()
            .find_map(|binary| lookup(binary))
            .map(Launch::Binary),
    }
    .or_else(|| {
        let package = recipe.npx_package?;
        lookup("npx").map(|npx| Launch::Npx(npx, package))
    });
    let Some(launch) = launch else {
        let mut missing = vec![recipe.binaries[0].to_string()];
        missing.extend(
            recipe
                .requires
                .iter()
                .filter(|binary| lookup(binary).is_none())
                .map(|binary| binary.to_string()),
        );
        return Detection {
            status: "missing",
            launch: None,
            missing,
        };
    };
    let missing: Vec<String> = recipe
        .requires
        .iter()
        .filter(|binary| lookup(binary).is_none())
        .map(|binary| binary.to_string())
        .collect();
    let status = if !missing.is_empty() {
        "missingDependency"
    } else if matches!(launch, Launch::Npx(..)) {
        "npx"
    } else {
        "installed"
    };
    Detection {
        status,
        launch: Some(launch),
        missing,
    }
}

#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Availability {
    pub provider_id: String,
    pub driver: String,
    pub status: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub binary_path: Option<String>,
    pub missing: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub install: Option<InstallStep>,
    pub npm_missing: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub node_install: Option<InstallStep>,
    pub docs_url: &'static str,
    pub node_docs_url: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub login_hint: Option<&'static str>,
}

pub fn availability(
    provider_id: &str,
    driver: &str,
    configured: Option<&str>,
    os: Os,
    arch_linux: bool,
    resolve_configured: impl Fn(&Path) -> Option<PathBuf>,
    lookup: impl Fn(&str) -> Option<PathBuf>,
) -> Option<Availability> {
    let recipe = recipe(driver)?;
    let detection = detect(recipe, configured, resolve_configured, &lookup);
    let install = recipe_for(driver, os);
    let npm_missing =
        install.as_ref().is_some_and(|step| step.needs_npm) && lookup("npm").is_none();
    Some(Availability {
        provider_id: provider_id.to_string(),
        driver: driver.to_string(),
        status: detection.status,
        binary_path: detection
            .launch
            .as_ref()
            .map(|launch| launch_path(launch).to_string_lossy().into_owned()),
        missing: detection.missing,
        install,
        npm_missing,
        node_install: if npm_missing {
            node_install_for(os, arch_linux)
        } else {
            None
        },
        docs_url: recipe.docs_url,
        node_docs_url: NODE_DOCS_URL,
        login_hint: recipe.login_hint,
    })
}

pub fn install_terminal_command(command: &str, os: Os) -> String {
    if os == Os::Windows {
        format!("{command} & exit")
    } else {
        format!("{command}; exit")
    }
}

pub fn launch_args(recipe: &ProviderRecipe, launch: &Launch) -> Vec<String> {
    let mut args = Vec::new();
    if let Launch::Npx(_, package) = launch {
        args.push("--yes".to_string());
        args.push("--prefer-offline".to_string());
        args.push(package.to_string());
    }
    args.extend(recipe.args.iter().map(|arg| arg.to_string()));
    args
}

pub fn launch_display(recipe: &ProviderRecipe, launch: &Launch) -> String {
    let mut parts = match launch {
        Launch::Binary(_) => vec![recipe.binaries[0].to_string()],
        Launch::Npx(_, package) => vec!["npx".to_string(), package.to_string()],
    };
    parts.extend(recipe.args.iter().map(|arg| arg.to_string()));
    parts.join(" ")
}

pub fn launch_path(launch: &Launch) -> &Path {
    match launch {
        Launch::Binary(path) | Launch::Npx(path, _) => path,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn temp_dir(label: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "arc-catalog-{label}-{}",
            super::super::ids::now_millis()
        ));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn lookup_in(dir: &Path) -> impl Fn(&str) -> Option<PathBuf> + '_ {
        move |name| {
            let path = dir.join(name);
            path.is_file().then_some(path)
        }
    }

    fn resolve_file(path: &Path) -> Option<PathBuf> {
        path.is_file().then(|| path.to_path_buf())
    }

    #[test]
    fn every_driver_has_a_recipe() {
        for driver in [
            "opencode",
            "codex",
            "claude",
            "cursor",
            "grok",
            "antigravity",
            "muse-code",
            "pi",
            "freepi",
            "freebuff",
        ] {
            assert!(recipe(driver).is_some(), "{driver}");
        }
        assert!(recipe("unknown").is_none());
    }

    #[test]
    fn selects_install_commands_per_os() {
        let npm = recipe_for("opencode", Os::Windows).unwrap();
        assert_eq!(npm.command, "npm i -g opencode-ai");
        assert_eq!(npm.shell, "cmd");
        assert!(npm.needs_npm && npm.auto);
        assert_eq!(recipe_for("opencode", Os::Linux).unwrap().shell, "sh");
        let cursor_unix = recipe_for("cursor", Os::Macos).unwrap();
        assert_eq!(
            cursor_unix.command,
            "curl https://cursor.com/install -fsS | bash"
        );
        assert!(!cursor_unix.needs_npm);
        let cursor_windows = recipe_for("cursor", Os::Windows).unwrap();
        assert_eq!(cursor_windows.shell, "powershell");
        assert!(cursor_windows
            .command
            .contains("cursor.com/install?win32=true"));
        assert_eq!(
            recipe_for("pi", Os::Linux).unwrap().command,
            "npm i -g @earendil-works/pi-coding-agent pi-acp"
        );
        assert!(recipe_for("antigravity", Os::Windows).is_none());
        assert!(recipe_for("muse-code", Os::Macos).is_none());
    }

    #[test]
    fn node_install_depends_on_platform() {
        assert_eq!(
            node_install_for(Os::Windows, false).unwrap().command,
            "winget install OpenJS.NodeJS.LTS"
        );
        assert_eq!(
            node_install_for(Os::Macos, false).unwrap().command,
            "brew install node"
        );
        assert!(node_install_for(Os::Linux, true)
            .unwrap()
            .command
            .contains("pacman"));
        assert!(node_install_for(Os::Linux, false).is_none());
    }

    #[test]
    fn detects_installed_npx_and_missing_providers() {
        let dir = temp_dir("detect");
        let lookup = lookup_in(&dir);
        let claude = recipe("claude").unwrap();

        let missing = detect(claude, None, resolve_file, &lookup);
        assert_eq!(missing.status, "missing");
        assert_eq!(missing.missing, vec!["claude-agent-acp".to_string()]);

        fs::write(dir.join("npx"), "").unwrap();
        let npx = detect(claude, None, resolve_file, &lookup);
        assert_eq!(npx.status, "npx");
        assert_eq!(
            npx.launch,
            Some(Launch::Npx(
                dir.join("npx"),
                "@agentclientprotocol/claude-agent-acp"
            ))
        );

        fs::write(dir.join("claude-agent-acp"), "").unwrap();
        let installed = detect(claude, None, resolve_file, &lookup);
        assert_eq!(installed.status, "installed");
        assert_eq!(
            installed.launch,
            Some(Launch::Binary(dir.join("claude-agent-acp")))
        );
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn reports_a_missing_dependency() {
        let dir = temp_dir("dependency");
        let lookup = lookup_in(&dir);
        let pi = recipe("pi").unwrap();
        let none = detect(pi, None, resolve_file, &lookup);
        assert_eq!(none.status, "missing");
        assert_eq!(none.missing, vec!["pi-acp".to_string(), "pi".to_string()]);

        fs::write(dir.join("pi-acp"), "").unwrap();
        let partial = detect(pi, None, resolve_file, &lookup);
        assert_eq!(partial.status, "missingDependency");
        assert_eq!(partial.missing, vec!["pi".to_string()]);

        fs::write(dir.join("pi"), "").unwrap();
        assert_eq!(detect(pi, None, resolve_file, &lookup).status, "installed");
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn configured_binary_wins_over_path_lookup() {
        let dir = temp_dir("configured");
        let lookup = lookup_in(&dir);
        let opencode = recipe("opencode").unwrap();
        fs::write(dir.join("opencode"), "").unwrap();
        let custom = dir.join("custom-opencode");
        let missing = detect(
            opencode,
            Some(&custom.to_string_lossy()),
            resolve_file,
            &lookup,
        );
        assert_eq!(missing.status, "missing");
        fs::write(&custom, "").unwrap();
        let found = detect(
            opencode,
            Some(&custom.to_string_lossy()),
            resolve_file,
            &lookup,
        );
        assert_eq!(found.launch, Some(Launch::Binary(custom)));
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn availability_offers_node_when_npm_is_missing() {
        let dir = temp_dir("availability");
        let lookup = lookup_in(&dir);
        let freebuff = availability(
            "freebuff-default",
            "freebuff",
            None,
            Os::Macos,
            false,
            resolve_file,
            &lookup,
        )
        .unwrap();
        assert_eq!(freebuff.status, "missing");
        assert!(freebuff.npm_missing);
        assert_eq!(freebuff.node_install.unwrap().command, "brew install node");
        assert_eq!(freebuff.install.unwrap().command, "npm i -g freebuff");

        fs::write(dir.join("npm"), "").unwrap();
        fs::write(dir.join("freebuff"), "").unwrap();
        let installed = availability(
            "freebuff-default",
            "freebuff",
            None,
            Os::Linux,
            false,
            resolve_file,
            &lookup,
        )
        .unwrap();
        assert_eq!(installed.status, "installed");
        assert!(!installed.npm_missing && installed.node_install.is_none());
        assert_eq!(
            installed.binary_path,
            Some(dir.join("freebuff").to_string_lossy().into_owned())
        );

        let cursor = availability(
            "cursor-default",
            "cursor",
            None,
            Os::Linux,
            false,
            resolve_file,
            &lookup,
        )
        .unwrap();
        assert!(!cursor.npm_missing);
        let muse = availability(
            "muse-code-default",
            "muse-code",
            None,
            Os::Linux,
            false,
            resolve_file,
            &lookup,
        )
        .unwrap();
        assert!(muse.install.is_none());
        assert!(availability(
            "x",
            "unknown",
            None,
            Os::Linux,
            false,
            resolve_file,
            &lookup
        )
        .is_none());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn install_command_exits_the_shell_when_done() {
        assert_eq!(
            install_terminal_command("npm i -g freebuff", Os::Linux),
            "npm i -g freebuff; exit"
        );
        assert_eq!(
            install_terminal_command("npm i -g freebuff", Os::Windows),
            "npm i -g freebuff & exit"
        );
    }

    #[test]
    fn builds_npx_and_binary_launch_arguments() {
        let grok = recipe("grok").unwrap();
        let npx = Launch::Npx(PathBuf::from("npx"), "@xai-official/grok");
        assert_eq!(
            launch_args(grok, &npx),
            vec![
                "--yes",
                "--prefer-offline",
                "@xai-official/grok",
                "agent",
                "stdio"
            ]
        );
        assert_eq!(
            launch_display(grok, &npx),
            "npx @xai-official/grok agent stdio"
        );
        let binary = Launch::Binary(PathBuf::from("/usr/bin/grok"));
        assert_eq!(launch_args(grok, &binary), vec!["agent", "stdio"]);
        assert_eq!(launch_display(grok, &binary), "grok agent stdio");
    }
}
