use super::*;

pub(super) fn build_pending_handoff(
    state: &AgentState,
    thread_id: &str,
    project: &str,
    provider_label: &str,
) -> Option<handoff::Handoff> {
    if !state
        .threads
        .iter()
        .any(|thread| thread.id == thread_id && thread.handoff_pending)
    {
        return None;
    }
    let thread = state.threads.iter().find(|thread| thread.id == thread_id)?;
    let items = state.items.get(thread_id)?;
    let log_path = state
        .store
        .thread_path(thread_id)
        .ok()
        .map(|path| path.to_string_lossy().into_owned());
    handoff::build_with_note(
        items,
        project,
        provider_label,
        log_path.as_deref(),
        thread.handoff_note.as_deref(),
        thread.archive_segments.len(),
    )
}

#[cfg(test)]
pub(super) fn opencode_context_usage(tokens: &Value) -> Option<AgentContextUsage> {
    let mut used = tokens
        .get("total")
        .and_then(Value::as_u64)
        .unwrap_or_default();
    if used == 0 {
        for key in ["input", "output", "reasoning"] {
            used = used.saturating_add(tokens.get(key).and_then(Value::as_u64).unwrap_or_default());
        }
        if let Some(cache) = tokens.get("cache") {
            for key in ["read", "write"] {
                used =
                    used.saturating_add(cache.get(key).and_then(Value::as_u64).unwrap_or_default());
            }
        }
    }
    (used > 0).then_some(AgentContextUsage { used, size: None })
}

#[cfg(test)]
pub(super) fn codex_context_usage(token_usage: &Value) -> Option<AgentContextUsage> {
    let used = token_usage
        .get("last")
        .and_then(|last| last.get("totalTokens"))
        .and_then(Value::as_u64)
        .unwrap_or_default();
    if used == 0 {
        return None;
    }
    Some(AgentContextUsage {
        used,
        size: token_usage
            .get("modelContextWindow")
            .and_then(Value::as_u64)
            .filter(|size| *size > 0),
    })
}

#[cfg(test)]
pub(super) fn acp_context_usage(update: &Value) -> Option<AgentContextUsage> {
    let used = update
        .get("used")
        .and_then(Value::as_u64)
        .unwrap_or_default();
    if used == 0 {
        return None;
    }
    Some(AgentContextUsage {
        used,
        size: update
            .get("size")
            .and_then(Value::as_u64)
            .filter(|size| *size > 0),
    })
}

pub(super) fn set_thread_ui(state: &mut AgentState, thread_id: &str, status: UiStatus) {
    if let Some(index) = thread_index(state, thread_id) {
        state.threads[index].ui_status = status;
        state.threads[index].updated_at = iso_now();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_opencode_context_usage_total() {
        let tokens = json!({ "total": 12436, "input": 1, "output": 2 });
        assert_eq!(
            opencode_context_usage(&tokens),
            Some(AgentContextUsage {
                used: 12436,
                size: None
            })
        );
    }

    #[test]
    fn parses_opencode_context_usage_fields() {
        let tokens = json!({
            "input": 1000,
            "output": 200,
            "reasoning": 30,
            "cache": { "read": 40, "write": 6 }
        });
        assert_eq!(
            opencode_context_usage(&tokens),
            Some(AgentContextUsage {
                used: 1276,
                size: None
            })
        );
    }

    #[test]
    fn ignores_empty_opencode_context_usage() {
        assert_eq!(opencode_context_usage(&json!({})), None);
        assert_eq!(opencode_context_usage(&json!({ "total": 0 })), None);
    }

    #[test]
    fn parses_codex_context_usage() {
        let usage = json!({
            "total": 999999,
            "last": { "totalTokens": 12436 },
            "modelContextWindow": 258000
        });
        assert_eq!(
            codex_context_usage(&usage),
            Some(AgentContextUsage {
                used: 12436,
                size: Some(258000)
            })
        );
    }

    #[test]
    fn parses_acp_context_usage() {
        let update = json!({ "used": 12436, "size": 258000 });
        assert_eq!(
            acp_context_usage(&update),
            Some(AgentContextUsage {
                used: 12436,
                size: Some(258000)
            })
        );
        assert_eq!(acp_context_usage(&json!({ "used": 0, "size": 1 })), None);
    }
}
