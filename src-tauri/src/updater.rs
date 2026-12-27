use crate::*;

pub(crate) struct PendingUpdate(pub(crate) Mutex<Option<Update>>);

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct UpdateInfo {
    pub(crate) version: String,
    pub(crate) current_version: String,
    pub(crate) notes: Option<String>,
    pub(crate) date: Option<String>,
}

#[derive(Serialize)]
#[serde(
    tag = "event",
    content = "data",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub(crate) enum UpdateDownloadEvent {
    Started { content_length: Option<u64> },
    Progress { chunk_length: usize },
    Finished,
}

pub(crate) fn update_endpoint(channel: &str) -> Result<&'static str, String> {
    match channel {
        "stable" => {
            Ok("https://github.com/TibeDev/arc-editor/releases/latest/download/latest.json")
        }
        "nightly" => {
            Ok("https://github.com/TibeDev/arc-editor/releases/download/nightly/latest.json")
        }
        _ => Err(format!("unknown update channel: {channel}")),
    }
}

pub(crate) fn update_is_newer(current: &str, update: &str, allow_downgrade: bool) -> bool {
    let (Ok(current), Ok(update)) = (
        semver::Version::parse(current),
        semver::Version::parse(update),
    ) else {
        return false;
    };
    if allow_downgrade {
        update != current
    } else {
        update > current
    }
}

#[tauri::command]
pub(crate) async fn updater_check(
    app: tauri::AppHandle,
    channel: String,
    allow_downgrade: bool,
    pending: State<'_, PendingUpdate>,
) -> Result<Option<UpdateInfo>, String> {
    #[cfg(target_os = "linux")]
    if std::env::var_os("APPIMAGE").is_none() {
        return Err("Automatic updates require the AppImage build of Arc.".to_string());
    }

    let endpoint = update_endpoint(&channel)?
        .parse()
        .map_err(|error| format!("invalid update endpoint: {error}"))?;

    *pending.0.lock().map_err(|error| error.to_string())? = None;

    let update = app
        .updater_builder()
        .endpoints(vec![endpoint])
        .map_err(|error| error.to_string())?
        .version_comparator(move |current, update| {
            update_is_newer(
                &current.to_string(),
                &update.version.to_string(),
                allow_downgrade,
            )
        })
        .build()
        .map_err(|error| error.to_string())?
        .check()
        .await
        .map_err(|error| error.to_string())?;

    let info = update.as_ref().map(|update| UpdateInfo {
        version: update.version.clone(),
        current_version: update.current_version.clone(),
        notes: update.body.clone(),
        date: update.date.map(|date| date.to_string()),
    });

    *pending.0.lock().map_err(|error| error.to_string())? = update;
    Ok(info)
}

#[tauri::command]
pub(crate) async fn updater_install(
    app: tauri::AppHandle,
    pending: State<'_, PendingUpdate>,
    on_event: Channel<UpdateDownloadEvent>,
) -> Result<(), String> {
    let update = pending
        .0
        .lock()
        .map_err(|error| error.to_string())?
        .take()
        .ok_or_else(|| "no pending update".to_string())?;

    let started_channel = on_event.clone();
    let progress_channel = on_event.clone();
    let finished_channel = on_event;
    let mut started = false;

    update
        .download_and_install(
            |chunk_length, content_length| {
                if !started {
                    let _ = started_channel.send(UpdateDownloadEvent::Started { content_length });
                    started = true;
                }
                let _ = progress_channel.send(UpdateDownloadEvent::Progress { chunk_length });
            },
            || {
                let _ = finished_channel.send(UpdateDownloadEvent::Finished);
            },
        )
        .await
        .map_err(|error| error.to_string())?;

    app.restart();
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn updater_channels_map_to_release_manifests() {
        assert_eq!(
            update_endpoint("stable").unwrap(),
            "https://github.com/TibeDev/arc-editor/releases/latest/download/latest.json"
        );
        assert_eq!(
            update_endpoint("nightly").unwrap(),
            "https://github.com/TibeDev/arc-editor/releases/download/nightly/latest.json"
        );
        assert!(update_endpoint("beta").is_err());
        assert!(update_endpoint("off").is_err());
    }

    #[test]
    fn updater_events_use_camel_case_fields() {
        assert_eq!(
            serde_json::to_value(UpdateDownloadEvent::Started {
                content_length: Some(42)
            })
            .unwrap(),
            serde_json::json!({
                "event": "started",
                "data": { "contentLength": 42 }
            })
        );
        assert_eq!(
            serde_json::to_value(UpdateDownloadEvent::Progress { chunk_length: 7 }).unwrap(),
            serde_json::json!({
                "event": "progress",
                "data": { "chunkLength": 7 }
            })
        );
        assert_eq!(
            serde_json::to_value(UpdateDownloadEvent::Finished).unwrap(),
            serde_json::json!({ "event": "finished" })
        );
    }

    #[test]
    fn compares_update_versions_semantically() {
        assert!(update_is_newer("0.1.9", "0.1.10", false));
        assert!(!update_is_newer("0.1.10", "0.1.9", false));
        assert!(!update_is_newer("0.1.4", "0.1.4-beta.4", false));
        assert!(update_is_newer(
            "0.1.7-beta.2",
            "0.1.8-nightly.20261227",
            false
        ));
        assert!(update_is_newer(
            "0.1.8-nightly.20261226",
            "0.1.8-nightly.20261227",
            false
        ));
        assert!(!update_is_newer(
            "0.1.8-nightly.20261227",
            "0.1.8-nightly.20261226",
            false
        ));
        assert!(!update_is_newer("0.1.4", "0.1.4", false));
        assert!(!update_is_newer("0.1.4", "0.1.4", true));
        assert!(update_is_newer("0.2.0", "0.1.0", true));
        assert!(!update_is_newer("0.2.0", "0.1.0", false));
        assert!(!update_is_newer("bad", "0.1.4", true));
    }
}
