#![allow(dead_code)]
use super::types::AgentModelRef;

/// Explicit side-task model or the chat's own model. Never substitutes another model.
pub fn resolve_side_task_model(
    selected: Option<&str>,
    chat_model: Option<&AgentModelRef>,
) -> Option<String> {
    if let Some(selected) = selected.map(str::trim).filter(|value| !value.is_empty()) {
        return Some(selected.to_string());
    }
    chat_model.map(|model| {
        let mut value = format!("{}/{}", model.provider_id, model.model_id);
        if let Some(variant) = model
            .variant
            .as_deref()
            .filter(|variant| !variant.is_empty())
        {
            value.push('#');
            value.push_str(variant);
        }
        value
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn empty_setting_resolves_chat_model_and_never_substitutes() {
        let chat = AgentModelRef {
            provider_id: "p".into(),
            model_id: "m".into(),
            variant: None,
        };
        assert_eq!(
            resolve_side_task_model(Some(" side/model#high "), Some(&chat)),
            Some("side/model#high".to_string())
        );
        assert_eq!(
            resolve_side_task_model(Some("  "), Some(&chat)),
            Some("p/m".to_string())
        );
        assert_eq!(
            resolve_side_task_model(None, Some(&chat)),
            Some("p/m".to_string())
        );
        assert_eq!(resolve_side_task_model(Some(""), None), None);
    }
}
