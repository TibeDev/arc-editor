pub mod fcm;
pub mod store;
pub mod web;

use std::path::Path;

use tauri::{AppHandle, Manager, State};

pub use store::{PushState, PushStatus};

pub fn notify_finished(app: &AppHandle, thread_id: &str, status: &str) {
    let Some(state) = app.try_state::<PushState>() else {
        return;
    };
    let state = state.inner().clone();
    let snapshot = state.snapshot();
    if snapshot.web.is_empty() && snapshot.devices.is_empty() {
        return;
    }
    let body = body_for(status);
    let thread_id = thread_id.to_string();
    std::thread::spawn(move || {
        deliver(&state, snapshot, &thread_id, "Arc", &body);
    });
}

pub fn test(app: &AppHandle) -> Result<String, String> {
    let state = app
        .try_state::<PushState>()
        .map(|state| state.inner().clone())
        .ok_or_else(|| "Push notifications are not available.".to_string())?;
    let snapshot = state.snapshot();
    if snapshot.web.is_empty() && snapshot.devices.is_empty() {
        return Err("No push targets are registered yet.".to_string());
    }
    let report = deliver(
        &state,
        snapshot,
        "",
        "Arc",
        "Push notifications are working.",
    );
    if report.sent == 0 {
        return Err(format!(
            "Push delivery failed for {} target(s).",
            report.failed
        ));
    }
    Ok(format!("Push sent to {} target(s).", report.sent))
}

struct Report {
    sent: usize,
    failed: usize,
}

fn deliver(
    state: &PushState,
    snapshot: store::Snapshot,
    thread_id: &str,
    title: &str,
    body: &str,
) -> Report {
    let mut report = Report { sent: 0, failed: 0 };
    let mut gone_endpoints = Vec::new();
    let mut gone_tokens = Vec::new();
    if let Some(private) = snapshot.vapid_private.as_deref() {
        if let Some(payload) = web::payload(thread_id, title, body) {
            for subscription in &snapshot.web {
                match web::send(private, subscription, &payload) {
                    web::Delivery::Sent => report.sent += 1,
                    web::Delivery::Gone => gone_endpoints.push(subscription.endpoint.clone()),
                    web::Delivery::Failed(code) => {
                        report.failed += 1;
                        eprintln!("[push] web delivery failed status={code}")
                    }
                }
            }
        }
    }
    if !snapshot.devices.is_empty() {
        match snapshot
            .fcm_service_account
            .as_deref()
            .and_then(fcm::Sender::prepare)
        {
            Some(sender) => {
                for device in &snapshot.devices {
                    match sender.send(device, thread_id, title, body) {
                        fcm::Delivery::Sent => report.sent += 1,
                        fcm::Delivery::Unregistered => gone_tokens.push(device.token.clone()),
                        fcm::Delivery::Failed(code) => {
                            report.failed += 1;
                            eprintln!("[push] device delivery failed status={code}")
                        }
                    }
                }
            }
            None => {
                report.failed += snapshot.devices.len();
                eprintln!("[push] device delivery skipped: FCM service account is unavailable");
            }
        }
    }
    state.remove_endpoints(&gone_endpoints, &gone_tokens);
    report
}

fn body_for(status: &str) -> String {
    if status == "failed" {
        "Chat failed".to_string()
    } else {
        "Chat finished".to_string()
    }
}

#[tauri::command]
pub fn push_status(state: State<'_, PushState>) -> PushStatus {
    state.status()
}

#[tauri::command]
pub fn push_fcm_set_service_account(
    app: AppHandle,
    state: State<'_, PushState>,
    path: String,
) -> Result<PushStatus, String> {
    let data_dir = app
        .path()
        .app_data_dir()
        .map_err(|error| format!("Could not resolve app data: {error}"))?;
    state.set_service_account(Path::new(&path), &data_dir)?;
    Ok(state.status())
}

#[tauri::command]
pub async fn push_test(app: AppHandle) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || test(&app))
        .await
        .map_err(|error| format!("Push test failed: {error}"))?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn body_never_includes_prompt_or_error_text() {
        assert_eq!(body_for("failed"), "Chat failed");
        assert_eq!(body_for("completed"), "Chat finished");
    }
}
