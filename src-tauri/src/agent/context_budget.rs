#![allow(dead_code)]
use serde_json::{json, Value};

use super::tool_schema::{instruction_fixed_bytes, tool_definitions_fixed_bytes};
use super::types::AgentEfficiencyPrefs;

pub const CAPS: &str = include_str!("../../fixtures/agent/context-budget.json");

fn driver_blocks(prefs: &AgentEfficiencyPrefs, history_tool: bool) -> Value {
    let instruction_bytes = instruction_fixed_bytes(prefs);
    let tools_bytes = tool_definitions_fixed_bytes(prefs, history_tool);
    let total = instruction_bytes + tools_bytes;
    json!({
        "instructions": { "bytes": instruction_bytes, "tokensEstimate": instruction_bytes.div_ceil(4) },
        "toolDefinitions": { "bytes": tools_bytes, "tokensEstimate": tools_bytes.div_ceil(4) },
        "total": { "bytes": total, "tokensEstimate": total.div_ceil(4) },
    })
}

pub fn report(prefs: &AgentEfficiencyPrefs) -> Value {
    let base = driver_blocks(prefs, false);
    json!({
        "provider": "protocol",
        "entries": {
            "opencode": base,
            "codex": base,
            "acp": base,
        },
        "withHistoryTool": driver_blocks(prefs, true),
        "historyToolOnlyWhenArchived": true,
    })
}

pub fn caps() -> Value {
    serde_json::from_str(CAPS).unwrap_or(Value::Null)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn totals(value: &Value) -> (u64, u64, u64) {
        (
            value["instructions"]["bytes"].as_u64().unwrap(),
            value["toolDefinitions"]["bytes"].as_u64().unwrap(),
            value["total"]["bytes"].as_u64().unwrap(),
        )
    }

    #[test]
    fn fixed_overhead_stays_within_reviewed_caps() {
        let prefs = AgentEfficiencyPrefs::default();
        let report = report(&prefs);
        let caps = caps();
        for driver in ["opencode", "codex", "acp"] {
            let (instructions, tools, total) = totals(&report["entries"][driver]);
            let cap = &caps[driver];
            assert!(
                instructions <= cap["instructionsBytes"].as_u64().unwrap(),
                "{driver} instructions grew: {instructions}"
            );
            assert!(
                tools <= cap["toolDefinitionsBytes"].as_u64().unwrap(),
                "{driver} tool definitions grew: {tools}"
            );
            assert!(
                total <= cap["totalBytes"].as_u64().unwrap(),
                "{driver} fixed overhead grew: {total}"
            );
            assert_eq!(total, instructions + tools);
        }
        let (_, history_tools, _) = totals(&report["withHistoryTool"]);
        assert!(history_tools > totals(&report["entries"]["opencode"]).1);
    }

    #[test]
    fn lean_instructions_are_smaller_than_full() {
        let lean = AgentEfficiencyPrefs::default();
        let full = AgentEfficiencyPrefs {
            lean_instructions: false,
            ..AgentEfficiencyPrefs::default()
        };
        assert!(instruction_fixed_bytes(&lean) < instruction_fixed_bytes(&full));
        assert!(
            tool_definitions_fixed_bytes(&lean, false) < tool_definitions_fixed_bytes(&full, false)
        );
    }
}
