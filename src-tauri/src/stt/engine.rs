use super::capture::TARGET_RATE;
use super::download::model_file_path;
use super::models::{SttFileRole, SttMode, SttModel};
use sherpa_onnx::{
    OfflineRecognizer, OfflineRecognizerConfig, OnlineRecognizer, OnlineRecognizerConfig,
    OnlineStream,
};
use std::path::Path;

const SAMPLE_RATE: i32 = TARGET_RATE as i32;
const OFFLINE_CHUNK_SAMPLES: usize = 28 * TARGET_RATE as usize;
const MIN_OFFLINE_SAMPLES: usize = TARGET_RATE as usize / 5;
const LEAD_PADDING_SAMPLES: usize = TARGET_RATE as usize / 2;
const TAIL_PADDING_SAMPLES: usize = TARGET_RATE as usize * 2 / 3;

#[derive(Debug, PartialEq, Eq)]
pub(crate) enum EngineUpdate {
    Partial(String),
    Final(String),
}

enum Inner {
    Online {
        recognizer: OnlineRecognizer,
        stream: OnlineStream,
        last: String,
    },
    Offline {
        recognizer: OfflineRecognizer,
        samples: Vec<f32>,
    },
}

pub(crate) struct Engine {
    inner: Inner,
}

fn threads() -> i32 {
    std::thread::available_parallelism()
        .map(|count| count.get().clamp(1, 4) as i32)
        .unwrap_or(2)
}

fn file(dir: &Path, model: &SttModel, role: SttFileRole) -> Result<Option<String>, String> {
    let file = model
        .file(role)
        .ok_or_else(|| format!("{} is missing a model file", model.label))?;
    let path = model_file_path(dir, file.name)?;
    if !path.is_file() {
        return Err(format!(
            "{} is not installed. Download it in Settings.",
            model.label
        ));
    }
    Ok(Some(path.to_string_lossy().into_owned()))
}

pub(crate) fn tidy_live_text(text: &str) -> String {
    text.split_whitespace()
        .map(|word| {
            let lower = word.to_lowercase();
            if lower == "i" || lower.starts_with("i'") {
                let mut chars = lower.chars();
                chars
                    .next()
                    .map(|first| first.to_uppercase().chain(chars).collect())
                    .unwrap_or_default()
            } else {
                lower
            }
        })
        .collect::<Vec<_>>()
        .join(" ")
}

impl Engine {
    pub(crate) fn new(model: &SttModel, dir: &Path) -> Result<Self, String> {
        let init_error = || {
            format!(
                "Could not load {}. Remove it and download it again.",
                model.label
            )
        };
        let inner = match model.mode {
            SttMode::Live => {
                let mut config = OnlineRecognizerConfig::default();
                config.model_config.transducer.encoder = file(dir, model, SttFileRole::Encoder)?;
                config.model_config.transducer.decoder = file(dir, model, SttFileRole::Decoder)?;
                config.model_config.transducer.joiner = file(dir, model, SttFileRole::Joiner)?;
                config.model_config.tokens = file(dir, model, SttFileRole::Tokens)?;
                config.model_config.num_threads = threads();
                config.decoding_method = Some("greedy_search".to_string());
                config.enable_endpoint = true;
                config.rule1_min_trailing_silence = 2.4;
                config.rule2_min_trailing_silence = 1.0;
                config.rule3_min_utterance_length = 20.0;
                let recognizer = OnlineRecognizer::create(&config).ok_or_else(init_error)?;
                let stream = recognizer.create_stream();
                Inner::Online {
                    recognizer,
                    stream,
                    last: String::new(),
                }
            }
            SttMode::AfterStop => {
                let mut config = OfflineRecognizerConfig::default();
                config.model_config.whisper.encoder = file(dir, model, SttFileRole::Encoder)?;
                config.model_config.whisper.decoder = file(dir, model, SttFileRole::Decoder)?;
                config.model_config.whisper.language = Some(if model.id == "whisper-large-v3" {
                    String::new()
                } else {
                    "en".to_string()
                });
                config.model_config.whisper.task = Some("transcribe".to_string());
                config.model_config.tokens = file(dir, model, SttFileRole::Tokens)?;
                config.model_config.num_threads = threads();
                config.decoding_method = Some("greedy_search".to_string());
                let recognizer = OfflineRecognizer::create(&config).ok_or_else(init_error)?;
                Inner::Offline {
                    recognizer,
                    samples: Vec::new(),
                }
            }
        };
        Ok(Self { inner })
    }

    pub(crate) fn begin(&mut self) {
        match &mut self.inner {
            Inner::Online {
                recognizer,
                stream,
                last,
            } => {
                last.clear();
                *stream = recognizer.create_stream();
                stream.accept_waveform(SAMPLE_RATE, &[0.0; LEAD_PADDING_SAMPLES]);
            }
            Inner::Offline { samples, .. } => samples.clear(),
        }
    }

    pub(crate) fn accept(&mut self, input: &[f32]) -> Option<EngineUpdate> {
        match &mut self.inner {
            Inner::Online {
                recognizer,
                stream,
                last,
            } => {
                stream.accept_waveform(SAMPLE_RATE, input);
                while recognizer.is_ready(stream) {
                    recognizer.decode(stream);
                }
                let text = recognizer
                    .get_result(stream)
                    .map(|result| tidy_live_text(&result.text))
                    .unwrap_or_default();
                if recognizer.is_endpoint(stream) {
                    recognizer.reset(stream);
                    last.clear();
                    return (!text.is_empty()).then_some(EngineUpdate::Final(text));
                }
                if text != *last {
                    last.clone_from(&text);
                    return Some(EngineUpdate::Partial(text));
                }
                None
            }
            Inner::Offline {
                recognizer,
                samples,
            } => {
                samples.extend_from_slice(input);
                if samples.len() < OFFLINE_CHUNK_SAMPLES {
                    return None;
                }
                let text = decode_offline(recognizer, samples);
                samples.clear();
                (!text.is_empty()).then_some(EngineUpdate::Final(text))
            }
        }
    }

    pub(crate) fn finish(&mut self) -> String {
        match &mut self.inner {
            Inner::Online {
                recognizer, stream, ..
            } => {
                stream.accept_waveform(SAMPLE_RATE, &[0.0; TAIL_PADDING_SAMPLES]);
                stream.input_finished();
                while recognizer.is_ready(stream) {
                    recognizer.decode(stream);
                }
                recognizer
                    .get_result(stream)
                    .map(|result| tidy_live_text(&result.text))
                    .unwrap_or_default()
            }
            Inner::Offline {
                recognizer,
                samples,
            } => {
                let text = if samples.len() >= MIN_OFFLINE_SAMPLES {
                    decode_offline(recognizer, samples)
                } else {
                    String::new()
                };
                samples.clear();
                text
            }
        }
    }
}

fn decode_offline(recognizer: &OfflineRecognizer, samples: &[f32]) -> String {
    let stream = recognizer.create_stream();
    stream.accept_waveform(SAMPLE_RATE, samples);
    recognizer.decode(&stream);
    stream
        .get_result()
        .map(|result| result.text.trim().to_string())
        .unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::stt::models::find_model;

    #[test]
    fn tidies_upper_case_live_text() {
        assert_eq!(
            tidy_live_text(" HELLO  I'M ARC AND I THINK "),
            "hello I'm arc and I think"
        );
        assert_eq!(tidy_live_text(""), "");
    }

    #[test]
    fn missing_model_files_report_install_hint() {
        let model = find_model("zipformer-20m-live").unwrap();
        let error = Engine::new(model, Path::new("/nonexistent/arc-stt"))
            .err()
            .unwrap();
        assert!(error.contains("Download it in Settings"), "{error}");
    }

    /// Smoke test against a real model. Run with
    /// `ARC_STT_MODEL_DIR=<dir with model files> ARC_STT_MODEL=<id> ARC_STT_WAV=<16 kHz wav>
    /// cargo test stt::engine -- --ignored`.
    #[test]
    #[ignore]
    fn decodes_wav_with_installed_model() {
        let dir = std::env::var("ARC_STT_MODEL_DIR").expect("ARC_STT_MODEL_DIR");
        let id = std::env::var("ARC_STT_MODEL").unwrap_or_else(|_| "zipformer-20m-live".into());
        let wav = std::env::var("ARC_STT_WAV").expect("ARC_STT_WAV");
        let wave = sherpa_onnx::Wave::read(&wav).expect("readable wav");
        assert_eq!(wave.sample_rate(), SAMPLE_RATE);
        let mut engine = Engine::new(find_model(&id).unwrap(), Path::new(&dir)).unwrap();
        let mut runs = Vec::new();
        for _ in 0..2 {
            engine.begin();
            let mut text = Vec::new();
            for chunk in wave.samples().chunks(1600) {
                if let Some(EngineUpdate::Final(segment)) = engine.accept(chunk) {
                    text.push(segment);
                }
            }
            text.push(engine.finish());
            runs.push(text.join(" ").trim().to_string());
        }
        println!("{}", runs[0]);
        assert_eq!(runs[0], runs[1]);
        let text = &runs[0];
        assert!(!text.trim().is_empty());
    }
}
