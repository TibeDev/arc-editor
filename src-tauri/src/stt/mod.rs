mod audio;
mod capture;
pub(crate) mod download;
mod engine;
pub(crate) mod models;
pub(crate) mod remote;

use crate::sync::MutexExt;
use engine::{Engine, EngineUpdate};
use models::{find_model, SttMode, SttModel, MODELS};
use serde::Serialize;
use std::path::PathBuf;
use std::sync::mpsc::{channel, Receiver, Sender};
use std::sync::Mutex;
use std::thread::{self, JoinHandle};
use std::time::{Duration, Instant};
use tauri::{ipc::Channel, Manager, State};

#[derive(Default)]
pub(crate) struct SttState {
    session: Mutex<Option<Session>>,
    installing: Mutex<Option<&'static str>>,
    engine: Mutex<Option<(&'static str, Engine)>>,
    remote: Mutex<Option<remote::RemoteStt>>,
    remote_job: Mutex<Option<remote::RemoteJob>>,
}

struct Session {
    model_id: &'static str,
    capture: capture::Capture,
    messages: Sender<WorkerMessage>,
    worker: JoinHandle<(String, Option<Engine>)>,
}

enum WorkerMessage {
    Audio(Vec<f32>),
    DeviceError(String),
    Finish,
    Cancel,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct SttModelInfo {
    id: &'static str,
    label: &'static str,
    mode: SttMode,
    size: u64,
    pros: &'static str,
    cons: &'static str,
    license: &'static str,
    installed: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct SttStatus {
    recording: bool,
    installing: Option<&'static str>,
    installed: Vec<&'static str>,
}

#[derive(Clone, Serialize)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub(crate) enum SttInstallEvent {
    Progress { downloaded: u64, total: u64 },
    Done,
    Error { message: String },
}

#[derive(Clone, Serialize)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub(crate) enum SttEvent {
    Partial {
        text: String,
    },
    Final {
        text: String,
    },
    State {
        recording: bool,
    },
    /// Microphone loudness from 0 to 1, about every 60 ms while recording.
    Level {
        level: f32,
    },
    Error {
        message: String,
    },
}

const LEVEL_INTERVAL: Duration = Duration::from_millis(60);

/// Loudness of a block of samples on a 0..1 scale (-50 dBFS to -10 dBFS).
fn loudness(sum_squares: f64, count: usize) -> f32 {
    if count == 0 {
        return 0.0;
    }
    let rms = (sum_squares / count as f64).sqrt().max(1e-9);
    ((20.0 * rms.log10() + 50.0) / 40.0).clamp(0.0, 1.0) as f32
}

fn model_dir(app: &tauri::AppHandle, model: &SttModel) -> Result<PathBuf, String> {
    app.path()
        .app_data_dir()
        .map(|dir| dir.join("stt").join(model.id))
        .map_err(|error| format!("Could not resolve app data: {error}"))
}

fn installed(app: &tauri::AppHandle, model: &SttModel) -> bool {
    model_dir(app, model).is_ok_and(|dir| download::model_installed(&dir, model))
}

#[tauri::command]
pub(crate) fn stt_models(app: tauri::AppHandle) -> Vec<SttModelInfo> {
    MODELS
        .iter()
        .map(|model| SttModelInfo {
            id: model.id,
            label: model.label,
            mode: model.mode,
            size: model.size(),
            pros: model.pros,
            cons: model.cons,
            license: model.license,
            installed: installed(&app, model),
        })
        .collect()
}

#[tauri::command]
pub(crate) fn stt_status(app: tauri::AppHandle, state: State<'_, SttState>) -> SttStatus {
    SttStatus {
        recording: state.session.lock_or_recover().is_some(),
        installing: *state.installing.lock_or_recover(),
        installed: MODELS
            .iter()
            .filter(|model| installed(&app, model))
            .map(|model| model.id)
            .collect(),
    }
}

struct InstallGuard<'a>(&'a Mutex<Option<&'static str>>);

impl Drop for InstallGuard<'_> {
    fn drop(&mut self) {
        *self.0.lock_or_recover() = None;
    }
}

#[tauri::command]
pub(crate) async fn stt_model_install(
    app: tauri::AppHandle,
    model_id: String,
    on_event: Channel<SttInstallEvent>,
) -> Result<(), String> {
    let model = find_model(&model_id)?;
    let dir = model_dir(&app, model)?;
    let progress = on_event.clone();
    let result = tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<SttState>();
        {
            let mut installing = state.installing.lock_or_recover();
            if installing.is_some() {
                return Err("Another speech model is downloading.".to_string());
            }
            *installing = Some(model.id);
        }
        let _guard = InstallGuard(&state.installing);
        let total = model.size();
        download::install_model(&dir, model, |downloaded| {
            let _ = progress.send(SttInstallEvent::Progress { downloaded, total });
        })
    })
    .await
    .map_err(|error| format!("Download stopped: {error}"))
    .and_then(|result| result);
    let _ = on_event.send(match &result {
        Ok(()) => SttInstallEvent::Done,
        Err(message) => SttInstallEvent::Error {
            message: message.clone(),
        },
    });
    result
}

#[tauri::command]
pub(crate) fn stt_model_remove(
    app: tauri::AppHandle,
    state: State<'_, SttState>,
    model_id: String,
) -> Result<(), String> {
    let model = find_model(&model_id)?;
    if *state.installing.lock_or_recover() == Some(model.id) {
        return Err("Wait for the download to finish first.".to_string());
    }
    if state
        .session
        .lock_or_recover()
        .as_ref()
        .is_some_and(|session| session.model_id == model.id)
    {
        return Err("Stop dictation before removing this model.".to_string());
    }
    remote::release_expired(&state);
    if state
        .remote_job
        .lock_or_recover()
        .as_ref()
        .is_some_and(|job| job.model_id() == model.id)
    {
        return Err(remote::REMOTE_BUSY_FOR_DESKTOP.to_string());
    }
    let mut engine = state.engine.lock_or_recover();
    if engine.as_ref().is_some_and(|(id, _)| *id == model.id) {
        *engine = None;
    }
    download::remove_model(&model_dir(&app, model)?)
}

fn run_worker(
    model: &'static SttModel,
    dir: PathBuf,
    cached: Option<Engine>,
    messages: Receiver<WorkerMessage>,
    events: Channel<SttEvent>,
) -> (String, Option<Engine>) {
    let mut engine = match cached.map_or_else(|| Engine::new(model, &dir), Ok) {
        Ok(engine) => engine,
        Err(message) => {
            let _ = events.send(SttEvent::Error { message });
            while let Ok(message) = messages.recv() {
                if matches!(message, WorkerMessage::Finish | WorkerMessage::Cancel) {
                    break;
                }
            }
            let _ = events.send(SttEvent::State { recording: false });
            return (String::new(), None);
        }
    };
    engine.begin();
    let mut failed = false;
    let mut level_sum = 0.0_f64;
    let mut level_count = 0_usize;
    let mut level_at = Instant::now();
    let text = loop {
        match messages.recv() {
            Ok(WorkerMessage::Audio(samples)) if !failed => {
                level_sum += samples
                    .iter()
                    .map(|sample| f64::from(*sample).powi(2))
                    .sum::<f64>();
                level_count += samples.len();
                if level_at.elapsed() >= LEVEL_INTERVAL {
                    let level = loudness(level_sum, level_count);
                    let _ = events.send(SttEvent::Level { level });
                    level_sum = 0.0;
                    level_count = 0;
                    level_at = Instant::now();
                }
                match engine.accept(&samples) {
                    Some(EngineUpdate::Partial(text)) => {
                        let _ = events.send(SttEvent::Partial { text });
                    }
                    Some(EngineUpdate::Final(text)) => {
                        let _ = events.send(SttEvent::Final { text });
                    }
                    None => {}
                }
            }
            Ok(WorkerMessage::Audio(_)) => {}
            Ok(WorkerMessage::DeviceError(message)) => {
                if !failed {
                    failed = true;
                    let _ = events.send(SttEvent::Error { message });
                }
            }
            Ok(WorkerMessage::Finish) => break engine.finish(),
            Ok(WorkerMessage::Cancel) | Err(_) => break String::new(),
        }
    };
    let _ = events.send(SttEvent::State { recording: false });
    (text, Some(engine))
}

#[tauri::command]
pub(crate) async fn stt_start(
    app: tauri::AppHandle,
    model_id: String,
    on_event: Channel<SttEvent>,
) -> Result<(), String> {
    let model = find_model(&model_id)?;
    let dir = model_dir(&app, model)?;
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<SttState>();
        remote::release_expired(&state);
        let mut session = state.session.lock_or_recover();
        if session.is_some() {
            return Err("Dictation is already running.".to_string());
        }
        if state.remote_job.lock_or_recover().is_some() {
            return Err(remote::REMOTE_BUSY_FOR_DESKTOP.to_string());
        }
        if !download::model_installed(&dir, model) {
            return Err(format!(
                "{} is not installed. Download it in Settings.",
                model.label
            ));
        }
        let (messages, receiver) = channel();
        let audio = messages.clone();
        let errors = messages.clone();
        let capture = capture::start(
            move |samples| {
                let _ = audio.send(WorkerMessage::Audio(samples));
            },
            move |message| {
                let _ = errors.send(WorkerMessage::DeviceError(message));
            },
        )?;
        let cached = state
            .engine
            .lock_or_recover()
            .take()
            .filter(|(id, _)| *id == model.id)
            .map(|(_, engine)| engine);
        let events = on_event.clone();
        let worker = thread::Builder::new()
            .name("arc-stt-worker".to_string())
            .spawn(move || run_worker(model, dir, cached, receiver, events))
            .map_err(|error| format!("Could not start dictation: {error}"))?;
        *session = Some(Session {
            model_id: model.id,
            capture,
            messages,
            worker,
        });
        let _ = on_event.send(SttEvent::State { recording: true });
        Ok(())
    })
    .await
    .map_err(|error| format!("Could not start dictation: {error}"))?
}

fn end_session(app: tauri::AppHandle, message: WorkerMessage) -> Result<String, String> {
    let state = app.state::<SttState>();
    let Some(session) = state.session.lock_or_recover().take() else {
        return Ok(String::new());
    };
    session.capture.stop();
    let _ = session.messages.send(message);
    let (text, engine) = session
        .worker
        .join()
        .map_err(|_| "Dictation stopped unexpectedly.".to_string())?;
    *state.engine.lock_or_recover() = engine.map(|engine| (session.model_id, engine));
    Ok(text)
}

#[tauri::command]
pub(crate) async fn stt_stop(app: tauri::AppHandle) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || end_session(app, WorkerMessage::Finish))
        .await
        .map_err(|error| format!("Could not stop dictation: {error}"))?
}

#[tauri::command]
pub(crate) async fn stt_cancel(app: tauri::AppHandle) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        end_session(app, WorkerMessage::Cancel).map(|_| ())
    })
    .await
    .map_err(|error| format!("Could not cancel dictation: {error}"))?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn loudness_maps_rms_to_unit_range() {
        assert_eq!(loudness(0.0, 0), 0.0);
        assert_eq!(loudness(0.0, 100), 0.0);
        assert!((loudness(0.01 * 100.0, 100) - 0.75).abs() < 0.01);
        assert_eq!(loudness(1.0 * 100.0, 100), 1.0);
        assert_eq!(
            serde_json::to_value(SttEvent::Level { level: 0.5 }).unwrap(),
            serde_json::json!({ "kind": "level", "level": 0.5 })
        );
    }

    #[test]
    fn events_use_kind_tags_and_camel_case() {
        assert_eq!(
            serde_json::to_value(SttEvent::Partial { text: "hi".into() }).unwrap(),
            serde_json::json!({ "kind": "partial", "text": "hi" })
        );
        assert_eq!(
            serde_json::to_value(SttEvent::State { recording: true }).unwrap(),
            serde_json::json!({ "kind": "state", "recording": true })
        );
        assert_eq!(
            serde_json::to_value(SttInstallEvent::Progress {
                downloaded: 1,
                total: 2
            })
            .unwrap(),
            serde_json::json!({ "kind": "progress", "downloaded": 1, "total": 2 })
        );
        assert_eq!(
            serde_json::to_value(SttInstallEvent::Done).unwrap(),
            serde_json::json!({ "kind": "done" })
        );
    }

    #[test]
    fn model_info_serializes_mode_in_camel_case() {
        let model = find_model("whisper-tiny-en").unwrap();
        let info = SttModelInfo {
            id: model.id,
            label: model.label,
            mode: model.mode,
            size: model.size(),
            pros: model.pros,
            cons: model.cons,
            license: model.license,
            installed: false,
        };
        let value = serde_json::to_value(info).unwrap();
        assert_eq!(value["mode"], "afterStop");
        assert_eq!(value["installed"], false);
    }
}
