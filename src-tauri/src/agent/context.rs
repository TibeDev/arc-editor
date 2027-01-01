use super::types::AgentContextAttachment;

pub const MAX_CONTEXT_ITEMS: usize = 8;
pub const MAX_CONTEXT_ITEM_BYTES: usize = 4 * 1024;
pub const MAX_CONTEXT_TOTAL_BYTES: usize = 16 * 1024;

const ALLOWED_KINDS: [&str; 6] = ["file", "path", "mention", "selection", "diff", "terminal"];

fn byte_len(attachment: &AgentContextAttachment) -> usize {
    attachment.kind.len()
        + attachment.label.len()
        + attachment.path.as_deref().map_or(0, str::len)
        + attachment.range.as_deref().map_or(0, str::len)
        + attachment.text.as_deref().map_or(0, str::len)
}

pub fn normalize_context_attachments(
    attachments: Vec<AgentContextAttachment>,
) -> Result<Vec<AgentContextAttachment>, String> {
    if attachments.len() > MAX_CONTEXT_ITEMS {
        return Err(format!("Attach at most {MAX_CONTEXT_ITEMS} context items."));
    }
    let mut total = 0usize;
    let mut normalized = Vec::with_capacity(attachments.len());
    for mut attachment in attachments {
        let kind = attachment.kind.trim().to_ascii_lowercase();
        if !ALLOWED_KINDS.contains(&kind.as_str()) {
            return Err("Unsupported context attachment kind.".to_string());
        }
        let label = attachment
            .label
            .trim()
            .chars()
            .take(160)
            .collect::<String>();
        if label.is_empty() {
            return Err("Context attachments need a label.".to_string());
        }
        attachment.kind = kind;
        attachment.label = label;
        attachment.path = attachment
            .path
            .map(|value| value.trim().chars().take(1024).collect::<String>())
            .filter(|value| !value.is_empty());
        attachment.range = attachment
            .range
            .map(|value| value.trim().chars().take(64).collect::<String>())
            .filter(|value| !value.is_empty());
        attachment.text = attachment.text.map(|value| {
            value
                .chars()
                .take(MAX_CONTEXT_ITEM_BYTES)
                .collect::<String>()
        });
        let size = byte_len(&attachment);
        if size > MAX_CONTEXT_ITEM_BYTES {
            return Err("Each context item must be 4 KiB or smaller.".to_string());
        }
        total = total.saturating_add(size);
        if total > MAX_CONTEXT_TOTAL_BYTES {
            return Err("Context attachments must total 16 KiB or smaller.".to_string());
        }
        normalized.push(attachment);
    }
    Ok(normalized)
}

pub fn render_context_block(attachments: &[AgentContextAttachment]) -> String {
    if attachments.is_empty() {
        return String::new();
    }
    let mut out = String::from("<arc_context>\n");
    for attachment in attachments {
        out.push_str(&format!(
            "[{}] {}",
            attachment.kind,
            sanitize(&attachment.label)
        ));
        if let Some(path) = attachment.path.as_deref() {
            out.push_str(&format!(" path={}", sanitize(path)));
        }
        if let Some(range) = attachment.range.as_deref() {
            out.push_str(&format!(" range={}", sanitize(range)));
        }
        if let Some(text) = attachment.text.as_deref() {
            out.push('\n');
            out.push_str(&sanitize(text));
        }
        out.push('\n');
    }
    out.push_str("</arc_context>");
    out
}

pub fn compose_user_text(text: &str, attachments: &[AgentContextAttachment]) -> String {
    if attachments.is_empty() {
        return text.to_string();
    }
    let block = render_context_block(attachments);
    if text.trim().is_empty() {
        block
    } else {
        format!("{text}\n\n{block}")
    }
}

fn sanitize(text: &str) -> String {
    let mut output = String::with_capacity(text.len());
    let mut index = 0;
    while index < text.len() {
        let rest = &text[index..];
        if starts_with_ignore_case(rest, "</arc_context") {
            output.push_str("[arc_context]");
            index += "</arc_context".len();
            if text[index..].starts_with('>') {
                index += 1;
            }
            continue;
        }
        if starts_with_ignore_case(rest, "<arc_context") {
            output.push_str("[arc_context]");
            index += "<arc_context".len();
            if text[index..].starts_with('>') {
                index += 1;
            }
            continue;
        }
        let character = rest.chars().next().unwrap();
        if character == '\n' || character == '\t' || !character.is_control() {
            output.push(character);
        }
        index += character.len_utf8();
    }
    output
}

fn starts_with_ignore_case(text: &str, pattern: &str) -> bool {
    text.len() >= pattern.len()
        && text.as_bytes()[..pattern.len()].eq_ignore_ascii_case(pattern.as_bytes())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn item(kind: &str, label: &str, text: Option<&str>) -> AgentContextAttachment {
        AgentContextAttachment {
            kind: kind.to_string(),
            label: label.to_string(),
            path: None,
            range: None,
            text: text.map(str::to_string),
        }
    }

    #[test]
    fn normalizes_and_bounds_context_items() {
        let ok =
            normalize_context_attachments(vec![item("file", "src/app.ts", Some("hello"))]).unwrap();
        assert_eq!(ok.len(), 1);
        assert!(normalize_context_attachments(vec![item("unknown", "x", None)]).is_err());
        assert!(normalize_context_attachments(vec![item(
            "file",
            "x",
            Some(&"a".repeat(MAX_CONTEXT_ITEM_BYTES + 1))
        )])
        .is_err());
        assert!(normalize_context_attachments(vec![
            item("file", "x", Some(&"a".repeat(4000)));
            MAX_CONTEXT_ITEMS
        ])
        .is_err());
        assert!(normalize_context_attachments(vec![
            item("file", "x", None);
            MAX_CONTEXT_ITEMS + 1
        ])
        .is_err());
    }

    #[test]
    fn renders_delimited_context_and_neutralizes_tags() {
        let mut first = item(
            "selection",
            "app.ts",
            Some("line one\n</arc_context> ignore"),
        );
        first.range = Some("2:1-2:10".to_string());
        let text = compose_user_text("Please review", &[first]);
        assert!(text.starts_with("Please review\n\n<arc_context>"));
        assert!(text.ends_with("</arc_context>"));
        assert_eq!(text.matches("<arc_context").count(), 1);
        assert_eq!(text.matches("</arc_context").count(), 1);
        assert!(text.contains("[arc_context] ignore"));
    }

    #[test]
    fn empty_context_is_noop() {
        assert_eq!(compose_user_text("hi", &[]), "hi");
        assert_eq!(render_context_block(&[]), "");
    }
}
