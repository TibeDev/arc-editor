use super::*;

pub(super) fn parse_acp_elicitation(params: &Value) -> Vec<AgentQuestionPrompt> {
    let Some(properties) = params
        .get("requestedSchema")
        .and_then(|schema| schema.get("properties"))
        .and_then(Value::as_object)
    else {
        return Vec::new();
    };
    let required = params
        .get("requestedSchema")
        .and_then(|schema| schema.get("required"))
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();
    properties
        .iter()
        .map(|(key, schema)| {
            let schema_type = schema
                .get("type")
                .and_then(Value::as_str)
                .unwrap_or("string");
            let options = acp_options(schema);
            let kind = if schema_type == "array" {
                "multiselect"
            } else if schema_type == "boolean" {
                "boolean"
            } else if schema_type == "number" || schema_type == "integer" {
                "number"
            } else if options.is_some() {
                "select"
            } else {
                "text"
            };
            let title = schema.get("title").and_then(Value::as_str).unwrap_or(key);
            AgentQuestionPrompt {
                id: key.clone(),
                header: title.to_string(),
                question: schema
                    .get("description")
                    .and_then(Value::as_str)
                    .unwrap_or(title)
                    .to_string(),
                options,
                multiple: (kind == "multiselect").then_some(true),
                kind: Some(kind.to_string()),
                required: Some(
                    required
                        .iter()
                        .any(|value| value.as_str() == Some(key.as_str())),
                ),
                allow_custom: schema
                    .get("allowOther")
                    .and_then(Value::as_bool)
                    .or(Some(false)),
                secret: Some(
                    schema.get("format").and_then(Value::as_str) == Some("password")
                        || schema
                            .get("secret")
                            .and_then(Value::as_bool)
                            .unwrap_or(false),
                ),
                default_value: schema.get("default").cloned(),
                min: schema
                    .get("minimum")
                    .or_else(|| schema.get("min"))
                    .and_then(Value::as_f64),
                max: schema
                    .get("maximum")
                    .or_else(|| schema.get("max"))
                    .and_then(Value::as_f64),
            }
        })
        .collect()
}

pub(super) fn parse_grok_questions(params: &Value) -> Vec<AgentQuestionPrompt> {
    let Some(questions) = params.get("questions").and_then(Value::as_array) else {
        return Vec::new();
    };
    questions
        .iter()
        .filter_map(|value| {
            let text = value.get("question").and_then(Value::as_str)?.to_string();
            let options: Option<Vec<AgentQuestionOption>> = value
                .get("options")
                .and_then(Value::as_array)
                .map(|options| {
                    options
                        .iter()
                        .filter_map(|option| {
                            let label = option.get("label").and_then(Value::as_str)?;
                            Some(AgentQuestionOption {
                                label: label.to_string(),
                                description: option
                                    .get("description")
                                    .and_then(Value::as_str)
                                    .map(str::to_string),
                                value: None,
                            })
                        })
                        .collect()
                });
            let multiple = value
                .get("multiSelect")
                .and_then(Value::as_bool)
                .unwrap_or(false);
            let kind = if multiple {
                "multiselect"
            } else if options.is_some() {
                "select"
            } else {
                "text"
            };
            Some(AgentQuestionPrompt {
                id: text.clone(),
                header: "Question".to_string(),
                question: text,
                options,
                multiple: multiple.then_some(true),
                kind: Some(kind.to_string()),
                required: Some(true),
                allow_custom: Some(false),
                secret: Some(false),
                default_value: None,
                min: None,
                max: None,
            })
        })
        .collect()
}

pub(super) fn mark_approval_resolved(
    sink: &dyn events::EventSink,
    manager: &AgentManager,
    approval_id: &str,
    decision: &str,
) -> Result<(), String> {
    let mut state = manager.lock();
    state.acp_requests.remove(approval_id);
    let Some(approval) = state.approvals.get_mut(approval_id) else {
        return Ok(());
    };
    approval.decision = Some(decision.to_string());
    approval.resolved_at = Some(iso_now());
    let approval = approval.clone();
    state.store.append_record(
        &approval.thread_id,
        &AgentRecord::ApprovalResolved {
            approval_id: approval.id.clone(),
            decision: decision.to_string(),
        },
    )?;
    if let Some(index) = thread_index(&state, &approval.thread_id) {
        state.threads[index].ui_status = "working".to_string();
        let thread = state.threads[index].clone();
        let _ = save_threads(&state);
        events::emit(sink, events::THREAD_UPDATED, &thread);
    }
    events::emit(sink, events::APPROVAL_RESOLVED, &approval);
    Ok(())
}

pub(super) fn resolve_question(
    sink: &dyn events::EventSink,
    state: &mut AgentState,
    question_id: &str,
    status: &str,
    answers: Option<Value>,
) -> Result<(), String> {
    let Some(question) = state.questions.get(question_id) else {
        return Err("Question not found.".to_string());
    };
    let secret = question_has_secret(question);
    let answers = if secret { None } else { answers };
    let Some(stored) = state.questions.get_mut(question_id) else {
        return Err("Question not found.".to_string());
    };
    stored.status = status.to_string();
    stored.answers = answers.clone();
    let stored = stored.clone();
    if answers.is_some() {
        state.store.append_record(
            &stored.thread_id,
            &AgentRecord::Question {
                question: stored.clone(),
            },
        )?;
    }
    state.store.append_record(
        &stored.thread_id,
        &AgentRecord::QuestionResolved {
            question_id: stored.id.clone(),
            status: status.to_string(),
        },
    )?;
    events::emit(sink, events::QUESTION_RESOLVED, &stored);
    Ok(())
}

pub(super) fn question_kind(value: &Value) -> Option<String> {
    value
        .get("kind")
        .and_then(Value::as_str)
        .or_else(|| value.get("type").and_then(Value::as_str))
        .map(|kind| match kind {
            "multiselect" => "multiselect",
            "select" | "enum" => "select",
            "number" | "integer" => "number",
            "boolean" | "bool" => "boolean",
            _ => "text",
        })
        .map(str::to_string)
}

pub(super) fn parse_questions(props: &Value) -> Vec<AgentQuestionPrompt> {
    let list = props
        .get("questions")
        .and_then(Value::as_array)
        .cloned()
        .or_else(|| props.as_array().cloned())
        .unwrap_or_default();
    list.into_iter()
        .filter_map(|value| {
            let question = value
                .get("question")
                .and_then(Value::as_str)
                .or_else(|| value.get("prompt").and_then(Value::as_str))?
                .to_string();
            let options = value
                .get("options")
                .and_then(Value::as_array)
                .map(|options| {
                    options
                        .iter()
                        .filter_map(|option| {
                            let label = option
                                .get("label")
                                .and_then(Value::as_str)
                                .or_else(|| option.get("value").and_then(Value::as_str))?;
                            Some(AgentQuestionOption {
                                label: label.to_string(),
                                description: option
                                    .get("description")
                                    .and_then(Value::as_str)
                                    .map(str::to_string),
                                value: option
                                    .get("value")
                                    .and_then(Value::as_str)
                                    .map(str::to_string),
                            })
                        })
                        .collect()
                });
            let kind = question_kind(&value);
            Some(AgentQuestionPrompt {
                id: value
                    .get("id")
                    .and_then(Value::as_str)
                    .map(str::to_string)
                    .unwrap_or_else(|| new_id("q")),
                header: value
                    .get("header")
                    .and_then(Value::as_str)
                    .unwrap_or("Question")
                    .to_string(),
                question,
                options,
                multiple: value.get("multiple").and_then(Value::as_bool),
                kind,
                required: value.get("required").and_then(Value::as_bool),
                allow_custom: value
                    .get("custom")
                    .or_else(|| value.get("allowCustom"))
                    .or_else(|| value.get("allow_custom"))
                    .or_else(|| value.get("isOther"))
                    .and_then(Value::as_bool)
                    .or(Some(true)),
                secret: value
                    .get("secret")
                    .or_else(|| value.get("isSecret"))
                    .and_then(Value::as_bool),
                default_value: value
                    .get("default")
                    .or_else(|| value.get("defaultValue"))
                    .cloned(),
                min: value
                    .get("min")
                    .or_else(|| value.get("minimum"))
                    .and_then(Value::as_f64),
                max: value
                    .get("max")
                    .or_else(|| value.get("maximum"))
                    .and_then(Value::as_f64),
            })
        })
        .collect()
}

pub(super) fn expire_question(
    sink: &dyn events::EventSink,
    state: &mut AgentState,
    question_id: &str,
) {
    let Some(question) = state.questions.get_mut(question_id) else {
        return;
    };
    if question.status != "pending" {
        return;
    }
    question.status = "expired".to_string();
    let question = question.clone();
    let _ = state.store.append_record(
        &question.thread_id,
        &AgentRecord::QuestionResolved {
            question_id: question.id.clone(),
            status: "expired".to_string(),
        },
    );
    events::emit(sink, events::QUESTION_RESOLVED, &question);
}

pub(super) fn question_has_secret(question: &AgentQuestion) -> bool {
    question
        .questions
        .iter()
        .any(|prompt| prompt.secret.unwrap_or(false))
}

pub(super) fn opencode_question_answers(
    question: &AgentQuestion,
    answers: &Value,
) -> Vec<Vec<String>> {
    question
        .questions
        .iter()
        .map(|prompt| match answers.get(prompt.id.as_str()) {
            Some(Value::Array(items)) => items.iter().map(answer_label).collect(),
            Some(Value::Null) | None => Vec::new(),
            Some(value) => vec![answer_label(value)],
        })
        .collect()
}

pub(super) fn answer_label(value: &Value) -> String {
    value
        .as_str()
        .map(str::to_string)
        .unwrap_or_else(|| value.to_string())
}

pub(super) fn opencode_question_answers_v2(question: &AgentQuestion, answers: &Value) -> Value {
    let mut values = serde_json::Map::new();
    for prompt in &question.questions {
        let Some(value) = answers.get(&prompt.id) else {
            continue;
        };
        let map_value = |value: &Value| match value.as_str() {
            Some(text) => prompt
                .options
                .as_ref()
                .and_then(|options| options.iter().find(|option| option.label == text))
                .and_then(|option| option.value.clone())
                .map(|value| json!(value))
                .unwrap_or_else(|| json!(text)),
            None => value.clone(),
        };
        let mapped = match value {
            Value::Array(items) => Value::Array(items.iter().map(map_value).collect()),
            other => map_value(other),
        };
        values.insert(prompt.id.clone(), mapped);
    }
    Value::Object(values)
}

pub(super) fn validate_question_answers(
    question: &AgentQuestion,
    answers: &Value,
) -> Result<Value, String> {
    let values = answers
        .as_object()
        .ok_or_else(|| "Answers must be an object.".to_string())?;
    let mut normalized = serde_json::Map::new();
    for prompt in &question.questions {
        let kind = prompt
            .kind
            .as_deref()
            .unwrap_or(if prompt.options.is_some() {
                if prompt.multiple.unwrap_or(false) {
                    "multiselect"
                } else {
                    "select"
                }
            } else {
                "text"
            });
        let value = values.get(&prompt.id);
        let empty = match value {
            None | Some(Value::Null) => true,
            Some(Value::String(text)) => text.trim().is_empty(),
            Some(Value::Array(items)) => items.is_empty(),
            _ => false,
        };
        if empty {
            if prompt.required.unwrap_or(false) {
                return Err(format!("Answer required: {}.", prompt.header));
            }
            continue;
        }
        let value = value.unwrap();
        match kind {
            "number" => {
                let number = value
                    .as_f64()
                    .or_else(|| value.as_str().and_then(|text| text.parse::<f64>().ok()))
                    .ok_or_else(|| format!("Enter a number for {}.", prompt.header))?;
                if prompt.min.is_some_and(|min| number < min) {
                    return Err(format!("{} is below the minimum.", prompt.header));
                }
                if prompt.max.is_some_and(|max| number > max) {
                    return Err(format!("{} is above the maximum.", prompt.header));
                }
                normalized.insert(prompt.id.clone(), json!(number));
            }
            "boolean" => {
                let flag = value
                    .as_bool()
                    .ok_or_else(|| format!("Choose true or false for {}.", prompt.header))?;
                normalized.insert(prompt.id.clone(), json!(flag));
            }
            "select" => {
                let text = value
                    .as_str()
                    .ok_or_else(|| format!("Choose an option for {}.", prompt.header))?;
                if let Some(options) = prompt.options.as_ref() {
                    if !prompt.allow_custom.unwrap_or(false)
                        && !options.iter().any(|option| option.label == text)
                    {
                        return Err(format!("Unknown answer for {}.", prompt.header));
                    }
                }
                normalized.insert(prompt.id.clone(), json!(text));
            }
            "multiselect" => {
                let list = value
                    .as_array()
                    .ok_or_else(|| format!("Choose one or more options for {}.", prompt.header))?;
                if let Some(options) = prompt.options.as_ref() {
                    for entry in list {
                        let text = entry
                            .as_str()
                            .ok_or_else(|| format!("Unknown answer for {}.", prompt.header))?;
                        if !prompt.allow_custom.unwrap_or(false)
                            && !options.iter().any(|option| option.label == text)
                        {
                            return Err(format!("Unknown answer for {}.", prompt.header));
                        }
                    }
                }
                normalized.insert(prompt.id.clone(), value.clone());
            }
            _ => {
                let text = value
                    .as_str()
                    .ok_or_else(|| format!("Enter text for {}.", prompt.header))?;
                normalized.insert(prompt.id.clone(), json!(text));
            }
        }
    }
    Ok(Value::Object(normalized))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_question_payloads() {
        let props = json!({
            "questions": [{
                "id": "q1",
                "header": "Pick",
                "question": "Which one?",
                "options": [{ "label": "A", "description": "first" }],
                "multiple": false,
                "type": "number",
                "required": true,
                "custom": true,
                "isSecret": true,
                "default": 2,
                "min": 1,
                "max": 4
            }]
        });
        let questions = parse_questions(&props);
        assert_eq!(questions.len(), 1);
        assert_eq!(questions[0].options.as_ref().unwrap().len(), 1);
        assert_eq!(questions[0].kind.as_deref(), Some("number"));
        assert_eq!(questions[0].required, Some(true));
        assert_eq!(questions[0].allow_custom, Some(true));
        assert_eq!(questions[0].secret, Some(true));
        assert_eq!(questions[0].min, Some(1.0));
        assert_eq!(questions[0].max, Some(4.0));
        let defaults = parse_questions(&json!({
            "questions": [{ "id": "q2", "question": "Free text?" }]
        }));
        assert_eq!(defaults[0].allow_custom, Some(true));
    }

    #[test]
    fn maps_opencode_answers_in_question_order() {
        let prompt = |id: &str, kind: &str, multiple: Option<bool>| AgentQuestionPrompt {
            id: id.into(),
            header: id.into(),
            question: id.into(),
            options: None,
            multiple,
            kind: Some(kind.into()),
            required: None,
            allow_custom: Some(true),
            secret: None,
            default_value: None,
            min: None,
            max: None,
        };
        let question = AgentQuestion {
            id: "question-1".into(),
            thread_id: "thread-1".into(),
            run_id: "run-1".into(),
            provider_request_id: "req-1".into(),
            questions: vec![
                prompt("pick", "multiselect", Some(true)),
                prompt("other", "select", None),
                prompt("free", "text", None),
            ],
            answers: None,
            status: "pending".into(),
            source_subagent_id: None,
            source_title: None,
            driver: None,
            created_at: "now".into(),
        };
        let answers = json!({ "pick": ["A", "B"], "other": "Sample one" });
        assert_eq!(
            opencode_question_answers(&question, &answers),
            vec![
                vec!["A".to_string(), "B".to_string()],
                vec!["Sample one".to_string()],
                Vec::new(),
            ]
        );
    }

    #[test]
    fn maps_opencode_v2_answers_to_option_values() {
        let prompt =
            |id: &str, kind: &str, options: Option<Vec<AgentQuestionOption>>| AgentQuestionPrompt {
                id: id.into(),
                header: id.into(),
                question: id.into(),
                options,
                multiple: None,
                kind: Some(kind.into()),
                required: None,
                allow_custom: Some(false),
                secret: None,
                default_value: None,
                min: None,
                max: None,
            };
        let question = AgentQuestion {
            id: "question-1".into(),
            thread_id: "thread-1".into(),
            run_id: "run-1".into(),
            provider_request_id: "req-1".into(),
            questions: vec![
                prompt(
                    "size",
                    "select",
                    Some(vec![AgentQuestionOption {
                        label: "Small".into(),
                        description: None,
                        value: Some("s".into()),
                    }]),
                ),
                prompt("count", "number", None),
            ],
            answers: None,
            status: "pending".into(),
            source_subagent_id: None,
            source_title: None,
            driver: None,
            created_at: "now".into(),
        };
        let answers = json!({ "size": "Small", "count": 3.0 });
        assert_eq!(
            opencode_question_answers_v2(&question, &answers),
            json!({ "size": "s", "count": 3.0 })
        );
    }

    #[test]
    fn maps_grok_questions_by_text() {
        let params = json!({
            "questions": [
                { "question": "Pick", "options": [{ "label": "A" }], "multiSelect": null },
                { "question": "Tags", "multiSelect": true }
            ]
        });
        let prompts = parse_grok_questions(&params);
        assert_eq!(prompts[0].id, "Pick");
        assert_eq!(prompts[0].kind.as_deref(), Some("select"));
        assert_eq!(prompts[1].id, "Tags");
        assert_eq!(prompts[1].kind.as_deref(), Some("multiselect"));
        assert_eq!(prompts[1].multiple, Some(true));
    }

    #[test]
    fn maps_acp_form_fields() {
        let params = json!({
            "mode": "form",
            "sessionId": "session-1",
            "requestedSchema": {
                "type": "object",
                "required": ["choice"],
                "properties": {
                    "choice": {
                        "type": "string",
                        "title": "Choice",
                        "description": "Pick one",
                        "enum": ["a", "b"]
                    },
                    "tags": {
                        "type": "array",
                        "items": { "type": "string" },
                        "title": "Tags"
                    },
                    "count": {
                        "type": "number",
                        "minimum": 1,
                        "maximum": 3
                    },
                    "enabled": {
                        "type": "boolean"
                    }
                }
            }
        });
        let prompts = parse_acp_elicitation(&params);
        assert_eq!(prompts.len(), 4);
        let choice = prompts.iter().find(|prompt| prompt.id == "choice").unwrap();
        assert_eq!(choice.kind.as_deref(), Some("select"));
        assert_eq!(choice.options.as_ref().unwrap().len(), 2);
        assert_eq!(choice.required, Some(true));
        let tags = prompts.iter().find(|prompt| prompt.id == "tags").unwrap();
        assert_eq!(tags.kind.as_deref(), Some("multiselect"));
        let count = prompts.iter().find(|prompt| prompt.id == "count").unwrap();
        assert_eq!(count.kind.as_deref(), Some("number"));
        assert_eq!(count.min, Some(1.0));
        assert_eq!(count.max, Some(3.0));
    }

    #[test]
    fn validates_question_answers() {
        let question = AgentQuestion {
            id: "question-1".into(),
            thread_id: "thread-1".into(),
            run_id: "run-1".into(),
            provider_request_id: "req-1".into(),
            questions: vec![
                AgentQuestionPrompt {
                    id: "name".into(),
                    header: "Name".into(),
                    question: "Name?".into(),
                    options: None,
                    multiple: None,
                    kind: Some("text".into()),
                    required: Some(true),
                    allow_custom: None,
                    secret: None,
                    default_value: None,
                    min: None,
                    max: None,
                },
                AgentQuestionPrompt {
                    id: "count".into(),
                    header: "Count".into(),
                    question: "Count?".into(),
                    options: None,
                    multiple: None,
                    kind: Some("number".into()),
                    required: Some(true),
                    allow_custom: None,
                    secret: None,
                    default_value: None,
                    min: Some(2.0),
                    max: Some(4.0),
                },
            ],
            answers: None,
            status: "pending".into(),
            source_subagent_id: None,
            source_title: None,
            driver: None,
            created_at: "now".into(),
        };
        assert!(validate_question_answers(&question, &json!({})).is_err());
        assert!(
            validate_question_answers(&question, &json!({ "name": "Arc", "count": 1 })).is_err()
        );
        assert!(
            validate_question_answers(&question, &json!({ "name": "Arc", "count": 3 })).is_ok()
        );
    }
}
