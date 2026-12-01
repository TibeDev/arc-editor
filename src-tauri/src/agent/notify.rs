use tauri::{AppHandle, Manager};
use tauri_plugin_notification::NotificationExt;

pub struct CompletionNotification<'a> {
    pub thread_id: &'a str,
    pub thread_title: &'a str,
    pub status: &'a str,
    pub error: Option<&'a str>,
}

pub fn should_notify(
    enabled: bool,
    focused: bool,
    visible: bool,
    active_thread: Option<&str>,
    thread_id: &str,
) -> bool {
    if !enabled {
        return false;
    }
    if !focused || !visible {
        return true;
    }
    active_thread != Some(thread_id)
}

pub fn should_notify_status(status: &str) -> bool {
    matches!(status, "completed" | "failed")
}

pub fn request_permission(app: &AppHandle) {
    if let Err(error) = app.notification().request_permission() {
        eprintln!("[notify] permission request failed error={error}");
    }
}

pub fn run_finished(
    app: &AppHandle,
    enabled: bool,
    active_thread: Option<&str>,
    event: CompletionNotification<'_>,
) {
    if !should_notify_status(event.status) {
        return;
    }
    // Subagents never reach finish_run, so this is main-chat only. Window queries
    // run off the caller's AgentState lock; Tauri sync commands share the main thread.
    let thread_id = event.thread_id.to_string();
    let status = event.status.to_string();
    let error = event.error.map(str::to_string);
    let title = truncate(event.thread_title, 80);
    let active_thread = active_thread.map(str::to_string);
    let app = app.clone();
    std::thread::spawn(move || {
        let focused = app
            .get_webview_window("main")
            .is_some_and(|window| window.is_focused().unwrap_or(false));
        let visible = app
            .get_webview_window("main")
            .is_some_and(|window| window.is_visible().unwrap_or(false));
        if !should_notify(
            enabled,
            focused,
            visible,
            active_thread.as_deref(),
            &thread_id,
        ) {
            return;
        }
        let body = body_for(&status, error.as_deref());
        show_desktop(&app, &title, &body);
        crate::push::notify_finished(&app, &thread_id, &status);
    });
}

pub fn show_test(app: &AppHandle) -> Result<(), String> {
    app.notification()
        .request_permission()
        .map_err(|error| format!("Could not request notification permission: {error}"))?;
    app.notification()
        .builder()
        .title("Arc")
        .body("Notifications are working.")
        .show()
        .map_err(|error| format!("Could not show the test notification: {error}"))
}

fn show_desktop(app: &AppHandle, title: &str, body: &str) {
    if let Err(error) = app.notification().builder().title(title).body(body).show() {
        eprintln!("[notify] desktop delivery failed error={error}");
    }
}

fn body_for(status: &str, error: Option<&str>) -> String {
    if status == "failed" {
        let detail = error.map(|value| truncate(value, 160)).unwrap_or_default();
        if detail.is_empty() {
            "Chat failed".to_string()
        } else {
            format!("Chat failed: {detail}")
        }
    } else {
        "Chat finished".to_string()
    }
}

fn truncate(value: &str, limit: usize) -> String {
    let trimmed = value.trim();
    if trimmed.chars().count() <= limit {
        return trimmed.to_string();
    }
    let mut result: String = trimmed.chars().take(limit).collect();
    result.push('…');
    result
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn disabled_never_notifies() {
        assert!(!should_notify(false, false, false, None, "thread"));
    }

    #[test]
    fn unfocused_notifies() {
        assert!(should_notify(true, false, true, Some("thread"), "thread"));
    }

    #[test]
    fn hidden_notifies() {
        assert!(should_notify(true, true, false, Some("thread"), "thread"));
    }

    #[test]
    fn focused_active_thread_is_silent() {
        assert!(!should_notify(true, true, true, Some("thread"), "thread"));
    }

    #[test]
    fn focused_other_thread_notifies() {
        assert!(should_notify(true, true, true, Some("other"), "thread"));
    }

    #[test]
    fn focused_agents_tab_hidden_notifies() {
        assert!(should_notify(true, true, true, None, "thread"));
    }

    #[test]
    fn stopped_runs_never_notify() {
        assert!(!should_notify_status("stopped"));
    }

    #[test]
    fn finished_main_run_notifies() {
        assert!(should_notify_status("completed"));
        assert!(should_notify_status("failed"));
    }
}
