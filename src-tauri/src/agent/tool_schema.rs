use super::types::AgentEfficiencyPrefs;
use serde_json::{json, Value};

pub const LEAN_WORKING_RULES: &str = "Working rules: search narrowly before broad reads; prefer rg or ast-grep when enabled; read targeted line ranges; pipe or limit large command output; check only files needed; answer completely without filler.";
pub const FULL_WORKING_RULES: &str = "Working rules: search narrowly before broad reads. Prefer ripgrep (rg) or ast-grep when enabled. Read targeted line ranges instead of whole files. Pipe or limit large command output and check only files needed. Keep answers concise and show only relevant evidence.";
const HTML_RENDER_PREFERENCE: &str = "When you present data, use an HTML visual instead of plain text, ASCII, or Markdown tables: call render_html or use an html render fence. Charts, tables, dashboards, metrics, and comparisons use the injected Arc visual kit classes listed in the tool description.";
const HTML_RENDER_PREFERENCE_LEAN: &str = "Present data as HTML visuals with render_html or an html render fence; use the injected visual kit classes.";

pub fn working_rules(lean: bool) -> &'static str {
    if lean {
        LEAN_WORKING_RULES
    } else {
        FULL_WORKING_RULES
    }
}

pub fn html_preference(lean: bool) -> &'static str {
    if lean {
        HTML_RENDER_PREFERENCE_LEAN
    } else {
        HTML_RENDER_PREFERENCE
    }
}

pub fn enabled_tool_rules(prefs: &AgentEfficiencyPrefs) -> Option<String> {
    let has = |id: &str| prefs.tools.iter().any(|tool| tool == id);
    let mut lines: Vec<&str> = Vec::new();
    if has("ripgrep") {
        lines.push("ripgrep (rg) is enabled: use it for precise text search and targeted reads.");
    }
    if has("ast-grep") {
        lines.push("ast-grep is enabled as a lazy structural code finder (outline, structural search, codemod preview); use it only when structure helps, not for simple lookups.");
    }
    if !prefs.output_compressor.is_empty()
        && prefs
            .tools
            .iter()
            .any(|tool| tool == &prefs.output_compressor)
    {
        let label = match prefs.output_compressor.as_str() {
            "rtk" => "rtk",
            "downshift" => "Downshift",
            "sift" => "Sift",
            _ => "",
        };
        if !label.is_empty() {
            lines.push(match label {
                "rtk" => "rtk is enabled: use it for noisy shell, test, and git output; preserve exit codes and failure lines.",
                "Downshift" => "Downshift is enabled: use it for noisy shell, test, and git output; preserve exit codes and failure lines.",
                _ => "Sift is enabled: use it for noisy shell, test, and git output; preserve exit codes and failure lines.",
            });
        }
    }
    if lines.is_empty() {
        None
    } else {
        Some(format!(
            "Enabled workspace tools:\n- {}",
            lines.join("\n- ")
        ))
    }
}

pub fn compose_instructions_with_prefs(
    plugin: Option<&str>,
    html_render_data: bool,
    prefs: &AgentEfficiencyPrefs,
) -> Option<String> {
    let mut parts: Vec<String> = Vec::new();
    if let Some(plugin) = plugin.filter(|text| !text.is_empty()) {
        parts.push(plugin.to_string());
    }
    parts.push(working_rules(prefs.lean_instructions).to_string());
    if html_render_data {
        parts.push(html_preference(prefs.lean_instructions).to_string());
    }
    if let Some(tools) = enabled_tool_rules(prefs) {
        parts.push(tools);
    }
    Some(parts.join("\n\n"))
}

const RENDER_HTML_FULL: &str = "Publish a self-contained HTML visual (chart, table, dashboard, diagram, or mockup) inline in the chat. Arc injects a visual kit and theme CSS variables. Prefer kit classes over custom base CSS: .arc-card, .arc-grid, .arc-stat (.arc-stat-label, .arc-stat-value, .arc-stat-delta), .arc-table (.arc-num), .arc-badge[data-tone], .arc-callout[data-tone], .arc-progress with .arc-progress-bar and inline width, .arc-bars with .arc-bar and inline height, .arc-muted, .arc-note. Tone values: accent, success, warning, error, muted. Match the active theme with var(--app-canvas), var(--app-surface), var(--app-raised), var(--app-border), var(--app-text), var(--app-secondary), var(--app-muted), var(--app-accent), var(--app-accent-text), var(--app-success), var(--app-warning), var(--app-error), var(--font-ui), and var(--font-code) instead of hard-coded light or dark colors. Use separate render_html calls for alternative versions. Line and area graphs: use an empty .arc-graph element with data-arc-graph values and optional data-arc-labels, data-arc-min, data-arc-max, data-arc-unit, data-arc-label, data-arc-area, data-tone. Arc gauges: use an empty .arc-gauge element with data-arc-gauge and optional data-arc-unit=\"%\", data-arc-max, data-arc-label, data-tone. The injected kit script renders both automatically.";
const RENDER_HTML_LEAN: &str = "Publish a self-contained HTML visual inline. Arc injects the visual kit and theme CSS variables. Prefer kit classes: .arc-card, .arc-grid, .arc-stat/.arc-stat-label/.arc-stat-value/.arc-stat-delta, .arc-table/.arc-num, .arc-badge[data-tone], .arc-callout[data-tone], .arc-progress/.arc-progress-bar, .arc-bars/.arc-bar, .arc-muted, .arc-note; tones accent, success, warning, error, muted. Use theme vars (--app-canvas, --app-surface, --app-raised, --app-border, --app-text, --app-secondary, --app-muted, --app-accent, --app-accent-text, --app-success, --app-warning, --app-error, --font-ui, --font-code), not light/dark literals. Use .arc-graph[data-arc-graph] and .arc-gauge[data-arc-gauge] for graphs and gauges; the kit script renders them.";

fn render_html_description(lean: bool) -> &'static str {
    if lean {
        RENDER_HTML_LEAN
    } else {
        RENDER_HTML_FULL
    }
}

fn workspace_tool_definition(lean: bool) -> Value {
    let description = if lean {
        "Read bounded workspace context on demand. action=open (current or given file lines), selection, git_status, or brief (top-level tree, manifests, AGENTS.md/docs locations). All output is capped."
    } else {
        "Read bounded workspace context on demand. Actions: open returns file metadata and nearby lines; selection returns the current editor selection; git_status returns a bounded git status; brief returns a small project map with top-level entries, manifests, and AGENTS.md or docs locations. Do not dump whole repositories; all output is capped."
    };
    json!({
        "name": "arc_workspace",
        "description": description,
        "inputSchema": {
            "type": "object",
            "properties": {
                "action": { "type": "string", "enum": ["open", "selection", "git_status", "brief"] },
                "path": { "type": "string", "description": "Workspace-relative file path for open." },
                "line": { "type": "integer", "description": "1-based line number to center open around." },
                "lines": { "type": "integer", "description": "Number of lines to return, 1-200." }
            },
            "required": ["action"]
        }
    })
}

fn history_tool_definition(lean: bool) -> Value {
    let description = if lean {
        "Search or read older transcript items after a fresh session or provider switch. Returns bounded matches and the full transcript log path."
    } else {
        "Search or read older chat items archived by a fresh session or provider switch. Actions: search finds terms in bounded snippets; read returns a bounded item range. Results include a pointer to the full transcript log file."
    };
    json!({
        "name": "arc_history",
        "description": description,
        "inputSchema": {
            "type": "object",
            "properties": {
                "action": { "type": "string", "enum": ["search", "read"] },
                "query": { "type": "string", "description": "Search terms for search." },
                "limit": { "type": "integer", "description": "Maximum matches or items, 1-50." },
                "start": { "type": "integer", "description": "0-based start index for read." },
                "end": { "type": "integer", "description": "Exclusive end index for read." }
            },
            "required": ["action"]
        }
    })
}

pub fn builtin_tool_definitions(lean: bool, workspace_tool: bool, history_tool: bool) -> Value {
    let mut tools = vec![json!({
        "name": "render_html",
        "description": render_html_description(lean),
        "inputSchema": {
            "type": "object",
            "properties": {
                "title": { "type": "string", "description": "Optional short title." },
                "html": { "type": "string", "description": "HTML document or fragment, at most 1 MiB." }
            },
            "required": ["html"]
        }
    })];
    if workspace_tool {
        tools.push(workspace_tool_definition(lean));
    }
    if history_tool {
        tools.push(history_tool_definition(lean));
    }
    Value::Array(tools)
}

pub fn instruction_fixed_bytes(prefs: &AgentEfficiencyPrefs) -> usize {
    compose_instructions_with_prefs(None, false, prefs)
        .map(|text| format!("<instructions>\n{text}\n</instructions>\n\n").len())
        .unwrap_or(0)
}

pub fn tool_definitions_fixed_bytes(prefs: &AgentEfficiencyPrefs, history_tool: bool) -> usize {
    builtin_tool_definitions(prefs.lean_instructions, prefs.workspace_tool, history_tool)
        .to_string()
        .len()
}
