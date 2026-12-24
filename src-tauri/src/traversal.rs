use crate::*;

pub(crate) const IGNORED_NAMES: &[&str] = &[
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

pub(crate) const WORKSPACE_MAX_ENTRIES: usize = 5000;

#[derive(Clone, Debug)]
pub(crate) struct WalkEntry {
    pub(crate) name: String,
    pub(crate) relative: String,
    pub(crate) absolute: PathBuf,
    pub(crate) is_dir: bool,
}

#[derive(Default)]
pub(crate) struct WalkOutput {
    pub(crate) entries: Vec<WalkEntry>,
    pub(crate) dirs: Vec<PathBuf>,
    pub(crate) hidden: Vec<WalkEntry>,
    pub(crate) reached_limit: bool,
}

pub(crate) fn is_hidden_name(name: &str) -> bool {
    name.starts_with('.')
}

pub(crate) fn has_ignored_component(relative: &Path) -> bool {
    relative.components().any(|component| match component {
        Component::Normal(name) => match name.to_str() {
            Some(name) => IGNORED_NAMES.contains(&name),
            None => true,
        },
        Component::CurDir => false,
        _ => true,
    })
}

pub(crate) struct WalkOptions<'a> {
    pub(crate) include_hidden: bool,
    pub(crate) filter: Option<&'a ignore::gitignore::Gitignore>,
    pub(crate) max_entries: usize,
    pub(crate) max_dirs: usize,
    pub(crate) collect_files: bool,
    pub(crate) collect_hidden: bool,
    pub(crate) collect_dirs: bool,
}

pub(crate) fn walk_tree(root: &Path, start: &Path, options: &WalkOptions<'_>) -> WalkOutput {
    let mut output = WalkOutput::default();
    let start_relative = start
        .strip_prefix(root)
        .map(|path| path.to_string_lossy().replace('\\', "/"))
        .unwrap_or_default();
    let mut pending = VecDeque::from([(start.to_path_buf(), start_relative)]);
    let custom_filter = options.filter.filter(|filter| !filter.is_empty());
    let mut visited_dirs = 0usize;
    while let Some((current, prefix)) = pending.pop_front() {
        visited_dirs += 1;
        if visited_dirs > options.max_dirs {
            output.reached_limit = true;
            break;
        }
        if options.collect_dirs {
            output.dirs.push(current.clone());
        }
        let Ok(entries) = fs::read_dir(&current) else {
            continue;
        };
        for entry in entries.flatten() {
            let name_os = entry.file_name();
            let Ok(file_type) = entry.file_type() else {
                continue;
            };
            let is_dir = file_type.is_dir();
            if !is_dir && !options.collect_files && !options.collect_hidden {
                continue;
            }
            let name = name_os.to_string_lossy().into_owned();
            if IGNORED_NAMES.contains(&name.as_str()) {
                continue;
            }
            let hidden = is_hidden_name(&name);
            let relative = if prefix.is_empty() {
                name.clone()
            } else {
                format!("{prefix}/{name}")
            };
            let relative_path = Path::new(&relative);
            if let Some(filter) = custom_filter {
                if filter.matched(relative_path, is_dir).is_ignore() {
                    continue;
                }
            }
            if hidden && options.collect_hidden {
                output.hidden.push(WalkEntry {
                    name: name.clone(),
                    relative: relative.clone(),
                    absolute: root.join(&relative),
                    is_dir,
                });
            }
            if hidden && !options.include_hidden {
                continue;
            }
            if is_dir {
                if options.collect_files && output.entries.len() >= options.max_entries {
                    output.reached_limit = true;
                    break;
                }
                if options.collect_files {
                    output.entries.push(WalkEntry {
                        name,
                        relative: relative.clone(),
                        absolute: root.join(&relative),
                        is_dir: true,
                    });
                }
                pending.push_back((root.join(&relative), relative));
                continue;
            }
            if !options.collect_files {
                continue;
            }
            if output.entries.len() >= options.max_entries {
                output.reached_limit = true;
                break;
            }
            let absolute = root.join(&relative);
            output.entries.push(WalkEntry {
                name,
                relative,
                absolute,
                is_dir: false,
            });
        }
        if options.collect_files && output.entries.len() >= options.max_entries {
            output.reached_limit = true;
            break;
        }
    }
    output
}

pub(crate) fn watch_directory_tree(
    debouncer: &mut Debouncer<RecommendedWatcher, RecommendedCache>,
    watched: &mut HashSet<PathBuf>,
    filter: &ignore::gitignore::Gitignore,
    root: &Path,
    dir: &Path,
    failures: &mut usize,
) -> bool {
    let options = WalkOptions {
        include_hidden: true,
        filter: Some(filter),
        max_entries: 0,
        max_dirs: WATCH_MAX_DIRS,
        collect_files: false,
        collect_hidden: false,
        collect_dirs: true,
    };
    let output = walk_tree(root, dir, &options);
    let mut stalled = output.reached_limit;
    for current in output.dirs {
        if watched.len() >= WATCH_MAX_DIRS || *failures >= WATCH_MAX_FAILURES {
            stalled = true;
            break;
        }
        if watched.contains(&current) {
            continue;
        }
        if current != dir {
            if let Some(parent) = current.parent() {
                if !watched.contains(parent) {
                    continue;
                }
            }
        }
        if let Err(_error) = debouncer.watch(
            &current,
            notify_debouncer_full::notify::RecursiveMode::NonRecursive,
        ) {
            *failures += 1;
            stalled = true;
            continue;
        }
        watched.insert(current);
    }
    stalled
}

pub(crate) fn list_catch_up_events(
    filter: &ignore::gitignore::Gitignore,
    root: &Path,
    dir: &Path,
) -> Vec<FsEvent> {
    let options = WalkOptions {
        include_hidden: true,
        filter: Some(filter),
        max_entries: WATCH_MAX_ENTRIES,
        max_dirs: WATCH_MAX_DIRS,
        collect_files: true,
        collect_hidden: false,
        collect_dirs: false,
    };
    let output = walk_tree(root, dir, &options);
    let root_string = root.to_string_lossy().replace('\\', "/");
    output
        .entries
        .into_iter()
        .filter_map(|entry| {
            let relative = relative_watch_path(root, &entry.absolute);
            if relative.is_empty() {
                return None;
            }
            Some(FsEvent {
                root: root_string.clone(),
                kind: "created".to_string(),
                paths: vec![entry.absolute.to_string_lossy().replace('\\', "/")],
                is_dir: Some(entry.is_dir),
            })
        })
        .collect()
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct WorkspaceScanFile {
    pub(crate) name: String,
    pub(crate) path: String,
    pub(crate) kind: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct HiddenPathGrant {
    pub(crate) path: String,
    pub(crate) directory: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct WorkspaceScanResult {
    pub(crate) files: Vec<WorkspaceScanFile>,
    pub(crate) hidden_grants: Vec<HiddenPathGrant>,
    pub(crate) reached_limit: bool,
}

pub(crate) fn scan_workspace(root: &Path, include_hidden: bool) -> WorkspaceScanResult {
    let options = WalkOptions {
        include_hidden,
        filter: None,
        max_entries: WORKSPACE_MAX_ENTRIES,
        max_dirs: usize::MAX,
        collect_files: true,
        collect_hidden: include_hidden,
        collect_dirs: false,
    };
    let started = Instant::now();
    let output = walk_tree(root, root, &options);
    let files: Vec<WorkspaceScanFile> = output
        .entries
        .into_iter()
        .map(|entry| WorkspaceScanFile {
            name: entry.name,
            path: entry.relative,
            kind: if entry.is_dir { "directory" } else { "file" }.to_string(),
        })
        .collect();
    let hidden_grants = output
        .hidden
        .into_iter()
        .filter(|entry| is_hidden_name(&entry.name))
        .map(|entry| HiddenPathGrant {
            path: entry.absolute.to_string_lossy().into_owned(),
            directory: entry.is_dir,
        })
        .collect();
    crate::perf::mark(&format!(
        "workspace_scan done entries={} ms={}",
        files.len(),
        started.elapsed().as_millis()
    ));
    WorkspaceScanResult {
        files,
        hidden_grants,
        reached_limit: output.reached_limit,
    }
}

#[tauri::command(async)]
pub(crate) async fn workspace_scan_files(
    app: tauri::AppHandle,
    root: String,
    include_hidden: bool,
) -> Result<WorkspaceScanResult, String> {
    let root = dunce::canonicalize(root.trim())
        .map_err(|error| format!("Could not access workspace: {error}"))?;
    if !root.is_dir() {
        return Err("Workspace path is not a folder.".to_string());
    }
    if !app.fs_scope().is_allowed(&root) {
        return Err("Workspace is outside approved access.".to_string());
    }
    tauri::async_runtime::spawn_blocking(move || scan_workspace(&root, include_hidden))
        .await
        .map_err(|error| error.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::watcher::build_watch_filter;

    fn fixture_root(label: &str) -> PathBuf {
        let root = test_support::test_dir(label);
        fs::create_dir_all(root.join("src/deep")).unwrap();
        fs::create_dir_all(root.join("node_modules/pkg")).unwrap();
        fs::create_dir_all(root.join(".hidden")).unwrap();
        fs::write(root.join("src/app.ts"), "x").unwrap();
        fs::write(root.join("src/deep/run.ts"), "x").unwrap();
        fs::write(root.join("node_modules/pkg/index.js"), "x").unwrap();
        fs::write(root.join(".hidden/secret.ts"), "x").unwrap();
        fs::write(root.join(".env"), "x").unwrap();
        root
    }

    #[test]
    fn scan_matches_ignore_and_hidden_rules() {
        let root = fixture_root("traversal-scan");
        let visible = scan_workspace(&root, false);
        let mut paths: Vec<_> = visible.files.iter().map(|file| file.path.clone()).collect();
        paths.sort();
        assert_eq!(
            paths,
            vec!["src", "src/app.ts", "src/deep", "src/deep/run.ts"]
        );
        assert!(visible.hidden_grants.is_empty());

        let hidden = scan_workspace(&root, true);
        let mut paths: Vec<_> = hidden.files.iter().map(|file| file.path.clone()).collect();
        paths.sort();
        assert_eq!(
            paths,
            vec![
                ".env",
                ".hidden",
                ".hidden/secret.ts",
                "src",
                "src/app.ts",
                "src/deep",
                "src/deep/run.ts"
            ]
        );
        assert_eq!(hidden.hidden_grants.len(), 2);
        assert!(hidden
            .hidden_grants
            .iter()
            .any(|grant| grant.path.ends_with(".env") && !grant.directory));
        assert!(hidden
            .hidden_grants
            .iter()
            .any(|grant| grant.path.ends_with(".hidden") && grant.directory));
        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn scan_respects_the_entry_cap() {
        let root = test_support::test_dir("traversal-cap");
        for index in 0..WORKSPACE_MAX_ENTRIES + 25 {
            fs::write(root.join(format!("f{index:05}.ts")), "x").unwrap();
        }
        let result = scan_workspace(&root, false);
        assert_eq!(result.files.len(), WORKSPACE_MAX_ENTRIES);
        assert!(result.reached_limit);
        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn watch_filter_applies_arcwatchignore() {
        let root = test_support::test_dir("traversal-watch");
        fs::create_dir_all(root.join("private")).unwrap();
        fs::write(root.join(".arcwatchignore"), "private/\n").unwrap();
        let filter = build_watch_filter(&root);
        let options = WalkOptions {
            include_hidden: true,
            filter: Some(&filter),
            max_entries: 100,
            max_dirs: 100,
            collect_files: true,
            collect_hidden: false,
            collect_dirs: false,
        };
        let output = walk_tree(&root, &root, &options);
        assert!(!output
            .entries
            .iter()
            .any(|entry| entry.relative.starts_with("private")));
        let _ = fs::remove_dir_all(root);
    }

    #[test]
    #[ignore = "perf benchmark"]
    fn perf_workspace_scan() {
        let root = PathBuf::from(
            std::env::var("ARC_PERF_WORKSPACE").expect("ARC_PERF_WORKSPACE must point to fixture"),
        );
        let root = dunce::canonicalize(&root).unwrap();
        let mut samples = crate::perf::PerfSamples::new();
        for _ in 0..9 {
            samples.time(|| std::hint::black_box(scan_workspace(&root, false)));
        }
        samples.report(
            "workspace",
            "workspace scan 5000 entries",
            "src-tauri/src/traversal.rs scan_workspace",
            2,
            7,
        );
    }
}
