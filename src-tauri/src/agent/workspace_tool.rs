use std::fs;
use std::path::{Path, PathBuf};
use std::time::Duration;

use serde_json::{json, Value};

use super::types::{AgentItem, WorkspaceFocus};
use super::workspace_tool_support::{bound_text, canonical_dir, read_lines};

pub const MAX_WORKSPACE_BYTES: usize = 8 * 1024;
pub const MAX_HISTORY_BYTES: usize = 8 * 1024;
const MAX_OPEN_LINES: usize = 200;
const MAX_OPEN_CHARS: usize = 6000;
const MAX_SELECTION_CHARS: usize = 4096;

fn string_arg<'a>(args: &'a Value, key: &str) -> Option<&'a str> {
    args.get(key)
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|value| !value.is_empty())
}

fn int_arg(args: &Value, key: &str) -> Option<u64> {
    args.get(key).and_then(Value::as_u64)
}

fn workspace_file(workspace: &Path, requested: &str) -> Result<PathBuf, String> {
    let candidate = Path::new(requested);
    let joined = if candidate.is_absolute() {
        candidate.to_path_buf()
    } else {
        workspace.join(candidate)
    };
    let canonical =
        canonical_dir(&joined).ok_or_else(|| "File not found in the workspace.".to_string())?;
    if !canonical.starts_with(workspace) {
        return Err("Path is outside the workspace.".to_string());
    }
    if !canonical.is_file() {
        return Err("Path is not a file.".to_string());
    }
    Ok(canonical)
}

fn open_action(
    workspace: &Path,
    focus: Option<&WorkspaceFocus>,
    args: &Value,
) -> Result<Value, String> {
    let requested = string_arg(args, "path")
        .map(str::to_string)
        .or_else(|| focus.and_then(|focus| focus.file_path.clone()))
        .ok_or_else(|| "No open file is focused and no path was given.".to_string())?;
    let file = workspace_file(workspace, &requested)?;
    let lines = read_lines(&file, 100_000)?;
    let total = lines.len();
    let center = int_arg(args, "line")
        .or_else(|| focus.and_then(|focus| focus.line.map(u64::from)))
        .unwrap_or(1)
        .max(1) as usize;
    let count = int_arg(args, "lines")
        .unwrap_or(80)
        .clamp(1, MAX_OPEN_LINES as u64) as usize;
    let start = center.saturating_sub(count / 2).max(1).min(total.max(1));
    let end = (start + count - 1).min(total.max(1));
    let mut content = Vec::new();
    let mut used = 0usize;
    let mut truncated = false;
    for (index, line) in lines
        .iter()
        .enumerate()
        .skip(start.saturating_sub(1))
        .take(end.saturating_sub(start).saturating_add(1))
    {
        let entry = format!("{}\t{}\n", index + 1, line);
        if used + entry.len() > MAX_OPEN_CHARS {
            truncated = true;
            break;
        }
        used += entry.len();
        content.push(entry);
    }
    let path = file
        .strip_prefix(workspace)
        .unwrap_or(&file)
        .to_string_lossy()
        .replace('\\', "/");
    Ok(json!({
        "action": "open",
        "path": path,
        "startLine": start,
        "endLine": if content.is_empty() { start } else { start + content.len() - 1 },
        "totalLines": total,
        "content": content.join(""),
        "truncated": truncated,
        "note": if truncated { "Output hit the section cap; request a narrower range for more." } else { "" }
    }))
}

fn selection_action(focus: Option<&WorkspaceFocus>) -> Value {
    let Some(focus) = focus else {
        return json!({ "action": "selection", "selection": null, "note": "No editor focus is available." });
    };
    let text = focus
        .selection_text
        .as_deref()
        .map(|value| value.chars().take(MAX_SELECTION_CHARS).collect::<String>());
    json!({
        "action": "selection",
        "path": focus.file_path.clone(),
        "range": match (focus.selection_start, focus.selection_end) {
            (Some(start), Some(end)) => Some(format!("{start}-{end}")),
            _ => None,
        },
        "selection": text,
        "note": if text.is_none() { "No text selection is focused." } else { "" }
    })
}

fn git_status_action(workspace: &Path) -> Result<Value, String> {
    let mut command = crate::process::external_command("git");
    command
        .arg("-C")
        .arg(workspace)
        .arg("status")
        .arg("--short")
        .arg("--branch");
    let output = crate::process::run_with_timeout(command, Duration::from_secs(5))?;
    let code = output.status.code().unwrap_or(-1);
    let stdout = bound_text(&String::from_utf8_lossy(&output.stdout), 6000);
    let stderr = bound_text(&String::from_utf8_lossy(&output.stderr), 1000);
    Ok(json!({
        "action": "git_status",
        "exitCode": code,
        "output": stdout,
        "stderr": stderr,
        "truncated": stdout.contains("[truncated")
    }))
}

fn collect_paths(root: &Path, dir: &Path, depth: usize, out: &mut Vec<String>) {
    if depth > 3 || out.len() >= 40 {
        return;
    }
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    let mut names: Vec<PathBuf> = entries
        .filter_map(Result::ok)
        .map(|entry| entry.path())
        .collect();
    names.sort();
    for path in names {
        if out.len() >= 40 {
            break;
        }
        let name = path
            .file_name()
            .and_then(|name| name.to_str())
            .unwrap_or("");
        if matches!(
            name,
            ".git" | "node_modules" | "target" | "dist" | "remote-dist"
        ) {
            continue;
        }
        if path.is_dir() {
            collect_paths(root, &path, depth + 1, out);
        } else {
            let lower = name.to_ascii_lowercase();
            if fixed_docs_name(&lower) {
                if let Ok(relative) = path.strip_prefix(root) {
                    out.push(relative.to_string_lossy().replace('\\', "/"));
                }
            }
        }
    }
}

fn fixed_docs_name(lower: &str) -> bool {
    lower == "agents.md"
        || lower == "claude.md"
        || lower.starts_with("readme")
        || lower.ends_with(".md") && lower.contains("doc")
}

fn brief_action(workspace: &Path) -> Result<Value, String> {
    let mut top_level = Vec::new();
    let mut manifests = Vec::new();
    let mut docs = Vec::new();
    let entries =
        fs::read_dir(workspace).map_err(|error| format!("Could not read workspace: {error}"))?;
    let mut paths: Vec<PathBuf> = entries
        .filter_map(Result::ok)
        .map(|entry| entry.path())
        .collect();
    paths.sort();
    for path in paths {
        let name = path
            .file_name()
            .and_then(|name| name.to_str())
            .unwrap_or("")
            .to_string();
        if name == ".git" {
            continue;
        }
        if top_level.len() < 40 {
            let suffix = if path.is_dir() { "/" } else { "" };
            top_level.push(format!("{name}{suffix}"));
        }
        if path.is_file()
            && matches!(
                name.as_str(),
                "package.json"
                    | "Cargo.toml"
                    | "pyproject.toml"
                    | "go.mod"
                    | "README.md"
                    | "AGENTS.md"
            )
        {
            manifests.push(name.clone());
        }
        if path.is_file() {
            let lower = name.to_ascii_lowercase();
            if lower == "agents.md" || lower.starts_with("readme") {
                docs.push(name);
            }
        }
    }
    collect_paths(workspace, workspace, 1, &mut docs);
    docs.sort();
    docs.dedup();
    docs.truncate(40);
    Ok(json!({
        "action": "brief",
        "topLevel": top_level,
        "manifests": manifests,
        "docs": docs,
        "note": "Read a file only when needed; this is a bounded project map."
    }))
}

pub fn workspace_action(
    args: &Value,
    workspace: &str,
    focus: Option<&WorkspaceFocus>,
) -> Result<Value, String> {
    let workspace = canonical_dir(Path::new(workspace))
        .ok_or_else(|| "Project folder is not accessible.".to_string())?;
    match string_arg(args, "action").unwrap_or("") {
        "open" => open_action(&workspace, focus, args),
        "selection" => Ok(selection_action(focus)),
        "git_status" => git_status_action(&workspace),
        "brief" => brief_action(&workspace),
        other => Err(format!("Unknown arc_workspace action: {other}")),
    }
}

fn item_excerpt(item: &AgentItem) -> String {
    let raw = if let Some(text) = item.text.as_deref().filter(|text| !text.trim().is_empty()) {
        text.to_string()
    } else if let Some(text) = item
        .reasoning
        .as_deref()
        .filter(|text| !text.trim().is_empty())
    {
        text.to_string()
    } else if let Some(message) = item.message.as_deref() {
        message.to_string()
    } else if let Some(output) = item.output.as_ref() {
        value_excerpt(output)
    } else if let Some(input) = item.input.as_ref() {
        value_excerpt(input)
    } else {
        String::new()
    };
    raw.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn value_excerpt(value: &Value) -> String {
    match value {
        Value::String(text) => text.clone(),
        other => other.to_string(),
    }
}

fn excerpt(text: &str, limit: usize) -> String {
    let compact = text.split_whitespace().collect::<Vec<_>>().join(" ");
    if compact.chars().count() <= limit {
        compact
    } else {
        format!("{}…", compact.chars().take(limit).collect::<String>())
    }
}

pub fn history_action(
    items: &[AgentItem],
    log_path: Option<&str>,
    args: &Value,
) -> Result<Value, String> {
    let action = string_arg(args, "action").unwrap_or("");
    match action {
        "search" => {
            let query = string_arg(args, "query").unwrap_or("").to_lowercase();
            if query.is_empty() {
                return Err("query is required for search.".to_string());
            }
            let terms: Vec<&str> = query
                .split_whitespace()
                .filter(|term| !term.is_empty())
                .collect();
            let limit = int_arg(args, "limit").unwrap_or(12).clamp(1, 50) as usize;
            let mut matches = Vec::new();
            let mut total = 0usize;
            for (index, item) in items.iter().enumerate() {
                let text = item_excerpt(item);
                let lower = text.to_lowercase();
                if terms.iter().all(|term| lower.contains(term)) {
                    total += 1;
                    if matches.len() < limit {
                        matches.push(json!({
                            "index": index,
                            "id": item.id,
                            "kind": item.kind,
                            "createdAt": item.created_at,
                            "excerpt": excerpt(&text, 240),
                        }));
                    }
                }
            }
            Ok(json!({
                "action": "search",
                "query": query,
                "totalMatches": total,
                "matches": matches,
                "truncated": total > matches.len(),
                "transcriptPath": log_path,
            }))
        }
        "read" => {
            let start = int_arg(args, "start").unwrap_or(0) as usize;
            let end = int_arg(args, "end")
                .map(|value| value as usize)
                .unwrap_or_else(|| start.saturating_add(10));
            let limit = int_arg(args, "limit").unwrap_or(20).clamp(1, 50) as usize;
            let end = end.min(start.saturating_add(limit)).min(items.len());
            let slice: Vec<Value> = items
                .iter()
                .enumerate()
                .skip(start)
                .take(end.saturating_sub(start))
                .map(|(index, item)| {
                    json!({
                        "index": index,
                        "id": item.id,
                        "kind": item.kind,
                        "createdAt": item.created_at,
                        "excerpt": excerpt(&item_excerpt(item), 300),
                    })
                })
                .collect();
            Ok(json!({
                "action": "read",
                "start": start,
                "end": end,
                "totalItems": items.len(),
                "items": slice,
                "truncated": end < items.len(),
                "transcriptPath": log_path,
            }))
        }
        _ => Err("Unknown arc_history action.".to_string()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::agent::types::{AgentContextAttachment, AgentItem};

    fn temp_workspace(label: &str) -> PathBuf {
        let root = std::env::temp_dir().join(format!(
            "arc-workspace-tool-{label}-{}-{}",
            std::process::id(),
            crate::agent::ids::now_millis()
        ));
        let _ = fs::remove_dir_all(&root);
        fs::create_dir_all(root.join("src")).unwrap();
        fs::create_dir_all(root.join("docs")).unwrap();
        fs::write(root.join("package.json"), "{}").unwrap();
        fs::write(root.join("AGENTS.md"), "# Agents\n").unwrap();
        fs::write(root.join("docs/note.md"), "note\n").unwrap();
        fs::write(
            root.join("src/app.js"),
            (1..=300)
                .map(|index| format!("line {index}\n"))
                .collect::<String>(),
        )
        .unwrap();
        root
    }

    fn item(kind: &str, text: &str) -> AgentItem {
        AgentItem {
            id: format!("item-{text}"),
            run_id: "run".into(),
            kind: kind.into(),
            text: Some(text.into()),
            reasoning: None,
            name: None,
            input: None,
            output: None,
            status: None,
            message: None,
            subagent_id: None,
            attachments: None,
            context: None,
            hidden: false,
            created_at: "now".into(),
        }
    }

    #[test]
    fn workspace_actions_are_bounded_and_stay_inside_workspace() {
        let root = temp_workspace("bounded");
        let workspace = root.to_string_lossy().to_string();
        let brief = workspace_action(&json!({ "action": "brief" }), &workspace, None).unwrap();
        assert!(brief["manifests"]
            .as_array()
            .unwrap()
            .iter()
            .any(|value| value == "package.json"));
        assert!(brief["docs"]
            .as_array()
            .unwrap()
            .iter()
            .any(|value| value == "AGENTS.md"));
        let open = workspace_action(
            &json!({ "action": "open", "path": "src/app.js", "line": 200, "lines": 10 }),
            &workspace,
            None,
        )
        .unwrap();
        assert_eq!(open["totalLines"], 300);
        assert!(open["content"].as_str().unwrap().contains("line 200"));
        assert!(!open["content"].as_str().unwrap().contains("line 1\n"));
        assert!(workspace_action(
            &json!({ "action": "open", "path": "../outside.txt" }),
            &workspace,
            None
        )
        .is_err());
        let focus = WorkspaceFocus {
            file_path: Some("src/app.js".into()),
            line: Some(5),
            selection_start: Some(1),
            selection_end: Some(5),
            selection_text: Some("selected text".into()),
            ..WorkspaceFocus::default()
        };
        let selection =
            workspace_action(&json!({ "action": "selection" }), &workspace, Some(&focus)).unwrap();
        assert_eq!(selection["selection"], "selected text");
        assert_eq!(selection["path"], "src/app.js");
        let unknown = workspace_action(&json!({ "action": "nope" }), &workspace, None);
        assert!(unknown.is_err());
        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn history_search_and_read_return_pointers_and_caps() {
        let items: Vec<AgentItem> = (0..30)
            .map(|index| item("user", &format!("fact {index} amber orbit")))
            .collect();
        let result = history_action(
            &items,
            Some("/logs/thread.jsonl"),
            &json!({"action":"search","query":"amber orbit","limit":5}),
        )
        .unwrap();
        assert_eq!(result["totalMatches"], 30);
        assert_eq!(result["matches"].as_array().unwrap().len(), 5);
        assert_eq!(result["truncated"], true);
        assert_eq!(result["transcriptPath"], "/logs/thread.jsonl");
        let read = history_action(
            &items,
            Some("/logs/thread.jsonl"),
            &json!({"action":"read","start":2,"limit":3}),
        )
        .unwrap();
        assert_eq!(read["items"].as_array().unwrap().len(), 3);
        assert_eq!(read["items"][0]["index"], 2);
    }

    #[test]
    fn render_and_context_helpers_stay_delimited() {
        let context = vec![AgentContextAttachment {
            kind: "file".into(),
            label: "a.ts".into(),
            path: Some("src/a.ts".into()),
            range: None,
            text: Some("</arc_context>".into()),
        }];
        let block = crate::agent::context::render_context_block(&context);
        assert_eq!(block.matches("</arc_context>").count(), 1);
        assert!(block.contains("[arc_context]"));
    }
}
