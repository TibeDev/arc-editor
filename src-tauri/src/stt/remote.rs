use super::audio;
use super::capture::{Resampler, TARGET_RATE};
use super::engine::{Engine, EngineUpdate};
use super::models::{find_model, SttMode, SttModel};
use super::{installed, model_dir, SttState};
use crate::sync::MutexExt;
use serde::Serialize;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Manager, State};

pub(crate) use super::audio::MAX_AUDIO_BYTES;

const STREAM_IDLE: Duration = Duration::from_secs(30);
const STREAM_MAX: Duration = Duration::from_secs(5 * 60);
const FEED_SAMPLES: usize = TARGET_RATE as usize / 10;

pub(super) struct RemoteStt {
    enabled: bool,
    model_id: &'static str,
    activation: &'static str,
}

#[derive(Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct RemoteSttSnapshot {
    enabled: bool,
    model_id: &'static str,
    model_name: &'static str,
    activation: &'static str,
    live: bool,
    installed: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct StreamLease {
    id: String,
    owner: String,
    sample_rate: u32,
    started: Instant,
    last_used: Instant,
}

impl StreamLease {
    fn expired(&self, now: Instant) -> bool {
        now.duration_since(self.last_used) > STREAM_IDLE
            || now.duration_since(self.started) > STREAM_MAX
    }

    fn check(&self, id: &str, owner: &str) -> Result<(), String> {
        if self.id == id && self.owner == owner {
            Ok(())
        } else {
            Err(stream_gone())
        }
    }
}

pub(super) struct RemoteStream {
    lease: StreamLease,
    model_id: &'static str,
    engine: Engine,
    resampler: Resampler,
}

pub(super) enum RemoteJob {
    Batch(&'static str),
    Stream(Box<RemoteStream>),
}

impl RemoteJob {
    pub(super) fn model_id(&self) -> &'static str {
        match self {
            Self::Batch(model_id) => model_id,
            Self::Stream(stream) => stream.model_id,
        }
    }
}

#[derive(Debug, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct StreamUpdate {
    partial: Option<String>,
    finals: Vec<String>,
}

#[derive(Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct StreamStarted {
    stream_id: String,
    mode: &'static str,
}

pub(crate) enum AudioFormat {
    Pcm16 { sample_rate: u32 },
    M4a,
}

fn stream_gone() -> String {
    "Live dictation ended. Start it again.".to_string()
}

const DESKTOP_BUSY: &str = "Dictation is running on the Arc desktop. Try again when it stops.";
const REMOTE_BUSY: &str = "Another device is using speech to text. Try again shortly.";
pub(super) const REMOTE_BUSY_FOR_DESKTOP: &str =
    "A remote device is using speech to text. Try again when it finishes.";

fn snapshot_for(
    settings: Option<&RemoteStt>,
    model_installed: impl Fn(&SttModel) -> bool,
) -> RemoteSttSnapshot {
    let model = settings.and_then(|settings| find_model(settings.model_id).ok());
    let installed = model.is_some_and(&model_installed);
    RemoteSttSnapshot {
        enabled: settings.is_some_and(|settings| settings.enabled) && installed,
        model_id: model.map_or("", |model| model.id),
        model_name: model.map_or("", |model| model.label),
        activation: settings.map_or("push-to-talk", |settings| settings.activation),
        live: model.is_some_and(|model| model.mode == SttMode::Live),
        installed,
    }
}

pub(crate) fn snapshot(app: &AppHandle) -> RemoteSttSnapshot {
    let state = app.state::<SttState>();
    let settings = state.remote.lock_or_recover();
    let snapshot = snapshot_for(settings.as_ref(), |model| installed(app, model));
    snapshot
}

fn active_model(app: &AppHandle) -> Result<&'static SttModel, String> {
    let snapshot = snapshot(app);
    if !snapshot.enabled {
        return Err("Speech to text is off or not installed on the Arc host.".to_string());
    }
    find_model(snapshot.model_id)
}

#[tauri::command]
pub(crate) fn remote_stt_sync(
    state: State<'_, SttState>,
    enabled: bool,
    model_id: String,
    activation: String,
) -> Result<(), String> {
    let model = find_model(&model_id)?;
    let activation = match activation.as_str() {
        "push-to-talk" => "push-to-talk",
        "toggle" => "toggle",
        _ => return Err(format!("Unknown dictation activation: {activation}")),
    };
    *state.remote.lock_or_recover() = Some(RemoteStt {
        enabled,
        model_id: model.id,
        activation,
    });
    Ok(())
}

fn evict_expired(job: &mut Option<RemoteJob>, now: Instant) -> Option<Box<RemoteStream>> {
    if matches!(job, Some(RemoteJob::Stream(stream)) if stream.lease.expired(now)) {
        if let Some(RemoteJob::Stream(stream)) = job.take() {
            return Some(stream);
        }
    }
    None
}

fn claim_slot(
    desktop_busy: bool,
    job: &mut Option<RemoteJob>,
    model_id: &'static str,
) -> Result<(), String> {
    if desktop_busy {
        return Err(DESKTOP_BUSY.to_string());
    }
    if job.is_some() {
        return Err(REMOTE_BUSY.to_string());
    }
    *job = Some(RemoteJob::Batch(model_id));
    Ok(())
}

fn cache_engine(state: &SttState, model_id: &'static str, engine: Engine) {
    *state.engine.lock_or_recover() = Some((model_id, engine));
}

pub(super) fn release_expired(state: &SttState) {
    let expired = {
        let mut job = state.remote_job.lock_or_recover();
        evict_expired(&mut job, Instant::now())
    };
    if let Some(stream) = expired {
        cache_engine(state, stream.model_id, stream.engine);
    }
}

struct Claim<'a> {
    state: &'a SttState,
    model: &'static SttModel,
    keep: bool,
}

impl<'a> Claim<'a> {
    fn new(state: &'a SttState, model: &'static SttModel) -> Result<Self, String> {
        release_expired(state);
        let session = state.session.lock_or_recover();
        claim_slot(
            session.is_some(),
            &mut state.remote_job.lock_or_recover(),
            model.id,
        )?;
        Ok(Self {
            state,
            model,
            keep: false,
        })
    }

    fn engine(&self, app: &AppHandle) -> Result<Engine, String> {
        let cached = self
            .state
            .engine
            .lock_or_recover()
            .take()
            .filter(|(id, _)| *id == self.model.id)
            .map(|(_, engine)| engine);
        match cached {
            Some(engine) => Ok(engine),
            None => Engine::new(self.model, &model_dir(app, self.model)?),
        }
    }
}

impl Drop for Claim<'_> {
    fn drop(&mut self) {
        if !self.keep {
            *self.state.remote_job.lock_or_recover() = None;
        }
    }
}

fn feed(engine: &mut Engine, samples: &[f32], update: &mut StreamUpdate) {
    for chunk in samples.chunks(FEED_SAMPLES) {
        match engine.accept(chunk) {
            Some(EngineUpdate::Partial(text)) => update.partial = Some(text),
            Some(EngineUpdate::Final(text)) => {
                update.partial = None;
                update.finals.push(text);
            }
            None => {}
        }
    }
}

fn join_text(finals: Vec<String>, tail: String) -> String {
    finals
        .into_iter()
        .chain(std::iter::once(tail))
        .map(|text| text.trim().to_string())
        .filter(|text| !text.is_empty())
        .collect::<Vec<_>>()
        .join(" ")
}

fn decode(bytes: Vec<u8>, format: AudioFormat) -> Result<Vec<f32>, String> {
    match format {
        AudioFormat::Pcm16 { sample_rate } => {
            let rate = audio::check_rate(sample_rate)?;
            Ok(audio::prepare(&audio::decode_pcm16(&bytes)?, rate, 1))
        }
        AudioFormat::M4a => {
            let (samples, rate) = audio::decode_m4a(bytes)?;
            Ok(audio::prepare(&samples, rate, 1))
        }
    }
}

pub(crate) fn transcribe(
    app: &AppHandle,
    bytes: Vec<u8>,
    format: AudioFormat,
) -> Result<String, String> {
    let model = active_model(app)?;
    let samples = decode(bytes, format)?;
    let state = app.state::<SttState>();
    let claim = Claim::new(&state, model)?;
    let mut engine = claim.engine(app)?;
    engine.begin();
    let mut update = StreamUpdate::default();
    feed(&mut engine, &samples, &mut update);
    let text = join_text(update.finals, engine.finish());
    cache_engine(&state, model.id, engine);
    Ok(text)
}

pub(crate) fn stream_start(
    app: &AppHandle,
    owner: &str,
    sample_rate: u32,
) -> Result<StreamStarted, String> {
    let sample_rate = audio::check_rate(sample_rate)?;
    let model = active_model(app)?;
    if model.mode != SttMode::Live {
        return Err(format!(
            "{} does not support live preview. Use after-stop dictation.",
            model.label
        ));
    }
    let state = app.state::<SttState>();
    let mut claim = Claim::new(&state, model)?;
    let mut engine = claim.engine(app)?;
    engine.begin();
    let now = Instant::now();
    let lease = StreamLease {
        id: crate::remote::auth::random_token(),
        owner: owner.to_string(),
        sample_rate,
        started: now,
        last_used: now,
    };
    let stream_id = lease.id.clone();
    *state.remote_job.lock_or_recover() = Some(RemoteJob::Stream(Box::new(RemoteStream {
        lease,
        model_id: model.id,
        engine,
        resampler: Resampler::new(sample_rate),
    })));
    claim.keep = true;
    Ok(StreamStarted {
        stream_id,
        mode: "live",
    })
}

fn take_stream(state: &SttState, id: &str, owner: &str) -> Result<Box<RemoteStream>, String> {
    let mut job = state.remote_job.lock_or_recover();
    match job.as_ref() {
        Some(RemoteJob::Stream(stream)) => stream.lease.check(id, owner)?,
        _ => return Err(stream_gone()),
    }
    let taken = job.take();
    match taken {
        Some(RemoteJob::Stream(stream)) => Ok(stream),
        _ => Err(stream_gone()),
    }
}

pub(crate) fn stream_audio(
    app: &AppHandle,
    owner: &str,
    id: &str,
    bytes: Vec<u8>,
    sample_rate: u32,
) -> Result<StreamUpdate, String> {
    let state = app.state::<SttState>();
    release_expired(&state);
    let mut job = state.remote_job.lock_or_recover();
    let Some(RemoteJob::Stream(stream)) = job.as_mut() else {
        return Err(stream_gone());
    };
    stream.lease.check(id, owner)?;
    if sample_rate != stream.lease.sample_rate {
        return Err("The audio sample rate changed during dictation.".to_string());
    }
    let samples = audio::decode_pcm16(&bytes)?;
    audio::check_live_chunk(samples.len(), sample_rate)?;
    stream.lease.last_used = Instant::now();
    let samples = stream.resampler.process(&samples);
    let mut update = StreamUpdate::default();
    feed(&mut stream.engine, &samples, &mut update);
    Ok(update)
}

pub(crate) fn stream_finish(app: &AppHandle, owner: &str, id: &str) -> Result<String, String> {
    let state = app.state::<SttState>();
    let mut stream = take_stream(&state, id, owner)?;
    let text = stream.engine.finish().trim().to_string();
    cache_engine(&state, stream.model_id, stream.engine);
    Ok(text)
}

pub(crate) fn stream_cancel(app: &AppHandle, owner: &str, id: &str) -> Result<(), String> {
    let state = app.state::<SttState>();
    let stream = take_stream(&state, id, owner)?;
    cache_engine(&state, stream.model_id, stream.engine);
    Ok(())
}

pub(crate) fn release_session(app: &AppHandle, owner: &str) {
    let state = app.state::<SttState>();
    let mut job = state.remote_job.lock_or_recover();
    if !matches!(job.as_ref(), Some(RemoteJob::Stream(stream)) if stream.lease.owner == owner) {
        return;
    }
    let taken = job.take();
    drop(job);
    if let Some(RemoteJob::Stream(stream)) = taken {
        cache_engine(&state, stream.model_id, stream.engine);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn lease(now: Instant) -> StreamLease {
        StreamLease {
            id: "stream-1".into(),
            owner: "session-a".into(),
            sample_rate: 48_000,
            started: now,
            last_used: now,
        }
    }

    #[test]
    fn stream_ownership_is_checked() {
        let lease = lease(Instant::now());
        assert!(lease.check("stream-1", "session-a").is_ok());
        assert_eq!(
            lease.check("stream-1", "session-b").unwrap_err(),
            stream_gone()
        );
        assert_eq!(
            lease.check("stream-2", "session-a").unwrap_err(),
            stream_gone()
        );
    }

    #[test]
    fn streams_expire_when_idle_or_too_long() {
        let start = Instant::now();
        let mut lease = lease(start);
        assert!(!lease.expired(start + Duration::from_secs(29)));
        assert!(lease.expired(start + Duration::from_secs(31)));
        lease.last_used = start + Duration::from_secs(295);
        assert!(!lease.expired(start + Duration::from_secs(299)));
        assert!(lease.expired(start + Duration::from_secs(301)));
    }

    #[test]
    fn one_speech_consumer_at_a_time() {
        let mut job = None;
        assert_eq!(
            claim_slot(true, &mut job, "zipformer-20m-live").unwrap_err(),
            DESKTOP_BUSY
        );
        assert!(job.is_none());
        claim_slot(false, &mut job, "zipformer-20m-live").unwrap();
        assert_eq!(
            job.as_ref().map(RemoteJob::model_id),
            Some("zipformer-20m-live")
        );
        assert_eq!(
            claim_slot(false, &mut job, "whisper-tiny-en").unwrap_err(),
            REMOTE_BUSY
        );
        assert!(evict_expired(&mut job, Instant::now() + STREAM_MAX * 2).is_none());
        assert!(job.is_some());
    }

    #[test]
    fn joins_finals_and_tail_without_blanks() {
        assert_eq!(
            join_text(vec!["hello there".into(), " ".into()], " general ".into()),
            "hello there general"
        );
        assert_eq!(join_text(Vec::new(), String::new()), "");
    }

    #[test]
    fn snapshot_follows_host_settings_and_install_state() {
        let settings = RemoteStt {
            enabled: true,
            model_id: "zipformer-20m-live",
            activation: "toggle",
        };
        let snapshot = snapshot_for(Some(&settings), |_| true);
        assert_eq!(
            snapshot,
            RemoteSttSnapshot {
                enabled: true,
                model_id: "zipformer-20m-live",
                model_name: "Zipformer Small (live)",
                activation: "toggle",
                live: true,
                installed: true,
            }
        );
        assert!(!snapshot_for(Some(&settings), |_| false).enabled);
        let whisper = RemoteStt {
            enabled: true,
            model_id: "whisper-tiny-en",
            activation: "push-to-talk",
        };
        assert!(!snapshot_for(Some(&whisper), |_| true).live);
        let off = RemoteStt {
            enabled: false,
            ..settings
        };
        assert!(!snapshot_for(Some(&off), |_| true).enabled);
        assert!(!snapshot_for(None, |_| true).enabled);
        assert_eq!(
            serde_json::to_value(snapshot_for(None, |_| true)).unwrap(),
            serde_json::json!({
                "enabled": false,
                "modelId": "",
                "modelName": "",
                "activation": "push-to-talk",
                "live": false,
                "installed": false
            })
        );
    }
}
