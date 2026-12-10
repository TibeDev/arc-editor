---
status: draft
updated: 2026-12-06
---

# Agents speech to text

## Goal

Let a user dictate an Agents prompt on desktop. A mic control in the composer turns speech into text, locally, on the user's CPU. The user picks a model in Settings, chooses push-to-talk or toggle mode, and sees short pros/cons and size before any download. No audio or transcript leaves the machine.

## Scope and non-goals

In scope:

- Desktop (Linux, Windows, macOS) Tauri app only.
- One local engine: `sherpa-onnx` via the official `sherpa-onnx` Rust crate (2.x). It covers both streaming and non-streaming ASR.
- Model catalog with three English models: two live, one accurate-after-stop.
- Download on demand when the user enables speech to text, with consent, size, and a one-line pros/cons.
- Mic button in `AgentComposer`, behavior from a setting: push-to-talk or toggle.
- Text is inserted into the composer at the caret. Partial text shows in a live preview strip; finalized text is inserted.

Non-goals (later):

- Remote SPA and arc-mobile. Gate the feature behind a host capability flag so those surfaces hide it. Mobile keyboards already offer dictation. Superseded by `plans/remote-speech-to-text.md`.
- Languages other than English in the first version.
- Wake word, always-on listening, speaker diarization, TTS.
- Bundling models in the installer.
- Auto-send after transcription. The user reviews text, then sends.

## Findings

Verified 2026-12-06 against the working tree:

- `src/components/agents/AgentComposer.tsx` is the shared prompt box. It already has `insertText(text)` at the caret and a `useAgentsHost()` capability hook from `src/components/agents/host.tsx`. It is used by `AgentConversation.tsx:357`.
- `src/components/agents/host.tsx` defines `AgentsHost` with optional capabilities. `browserAgentsHost` is the remote/no-desktop fallback. This is the correct gate for desktop-only speech.
- Settings live in `src/lib/settings.ts` (`AppSettings`, defaults, `APP_SETTINGS_VERSION = 12`, `migrateSettings`). Settings UI and metadata live in `src/components/SettingsPanel.tsx` (`SettingRow`, boolean/select/wide rows).
- Tauri commands are registered in `src-tauri/src/lib.rs:186` via `generate_handler!`. Streaming to the frontend already uses `tauri::ipc::Channel` (see `updater.rs:101`).
- Dependencies already include `ureq` (HTTP download), `tokio`, `serde`, `sha2`, and `futures-util`. No audio, ASR, or archive crates yet.
- App data paths use `app_data_dir()` (`src-tauri/src/lib.rs:310`, `agent/manager/mod.rs:302`).
- The Linux build uses WebKitGTK, so the browser Web Speech API and reliable `getUserMedia` are not available. Audio must be captured in Rust.
- External research:
  - `sherpa-rs` is deprecated. The upstream `sherpa-onnx` crate now has the official Rust API. Current crate is 2.0.3 (2026-11-22) and supports streaming and offline ASR, VAD, and microphone examples.
  - Streaming English int8 model sizes: `streaming-zipformer-en-20M-2023-02-17` encoder 41 MB + decoder/joiner under 1 MB; `streaming-zipformer-en-2023-06-26` int8 encoder 68 MB + decoder 1.3 MB + joiner 254 KB.
  - Offline `sherpa-onnx-whisper-tiny.en` int8: encoder 12.9 MB + decoder 89.9 MB + tokens. About 103 MB of model files.
  - Licenses: sherpa-onnx is Apache-2.0. Whisper models are MIT. Zipformer model licenses must be checked per model before shipping the catalog.

## Decisions

- Engine: official `sherpa-onnx` crate, one dependency, both modes. Rejected `whisper.cpp` (no streaming, second engine), Vosk (weaker accuracy, per-OS shared libs), Web Speech API (absent on WebKitGTK, cloud), OS-native APIs (not portable to Linux).
- Audio capture: `cpal` in Rust, mono 16 kHz f32, resample linearly if the device does not offer 16 kHz. Rejected webview capture (unreliable on Linux).
- Model delivery: download on first enable, with consent, size, and short pros/cons. Rejected bundling (installer size, CI bundle changes).
- Models (English only, sizes approximate, int8):
  - `zipformer-20m-live` — Live. ~42 MB. Fastest. Basic accuracy. For low-end CPUs.
  - `zipformer-en-live` — Live. ~70 MB. Fast. Good accuracy. Default.
  - `whisper-tiny-en` — After stop. ~103 MB. Slower final pass. Better accuracy and punctuation.
- Activation: one setting, `push-to-talk` (hold or click-hold) or `toggle` (click start, click stop). Default `push-to-talk`.
- UI: live partial text appears in a temporary dictation strip under/above the composer; on endpoint or stop, finalized text is inserted at the caret. This avoids corrupting file tokens and attachments already in the composer. Inline partial replacement in the editor is a stretch goal, not required.
- Gate: add an optional `speechToText` capability to `AgentsHost`. Desktop sets it; `browserAgentsHost` does not.
- Settings bump: `APP_SETTINGS_VERSION` 12 -> 13. New fields:
  - `agentSpeechToTextEnabled: boolean` (default `false`)
  - `agentSpeechToTextModel: string` (default `"zipformer-en-live"`)
  - `agentSpeechToTextActivation: "push-to-talk" | "toggle"` (default `"push-to-talk"`)
- Storage: models under `<app_data_dir>/stt/<model-id>/`. No transcript or audio is ever written to disk or logs.

## Data flow and interfaces

Rust module `src-tauri/src/stt/`:

- `mod.rs` — state, model registry, commands.
- `models.rs` — catalog (id, label, mode, size, pros/cons, URLs, SHA-256 per file, license).
- `download.rs` — `ureq` download, checksum verify, safe extraction.
- `capture.rs` — `cpal` microphone capture, 16 kHz mono conversion.
- `engine.rs` — `sherpa-onnx` online/offline recognizer wrapper.

Tauri commands (register in `generate_handler!`):

- `stt_status() -> SttStatus` — enabled, selected model, installed models, recording state.
- `stt_models() -> Vec<SttModelInfo>` — catalog with installed flag.
- `stt_model_install(modelId, on_event: Channel<SttInstallEvent>) -> Result<(), String>` — download/extract with progress events.
- `stt_model_remove(modelId) -> Result<(), String>`.
- `stt_start(modelId, on_event: Channel<SttEvent>) -> Result<(), String>`.
- `stt_stop() -> Result<String, String>` — returns final text and stops capture.
- `stt_cancel() -> Result<(), String>` — discard current utterance.

Events:

- `SttInstallEvent`: `{ kind: "progress", downloaded, total }` or `{ kind: "done" }` or `{ kind: "error", message }`.
- `SttEvent`: `{ kind: "partial", text }`, `{ kind: "final", text }`, `{ kind: "state", recording: boolean }`, `{ kind: "error", message }`.

Frontend:

- `src/lib/stt.ts` — typed wrappers around the commands, plus `useSpeechToText` hook (start/stop/cancel, partial text, error, recording state).
- `AgentComposer.tsx` — mic `IconButton` beside attach/send when `host.speechToText` is set and the setting is enabled. Renders the live partial strip. Inserts finalized text with the existing `insertText`.
- `SettingsPanel.tsx` — enable toggle, model select with size and pros/cons text, activation select, install/remove controls. Reuse `SettingRow` and existing row types.
- `src/lib/agents/host.tsx` — add optional `speechToText?: true`; desktop host sets it, `browserAgentsHost` leaves it unset.

## Phases

### Phase 1 — Rust engine and capture

- Add `sherpa-onnx`, `cpal`, and archive crates (`bzip2`, `tar`) to `src-tauri/Cargo.toml`.
- Implement `stt/models.rs` catalog with pinned URLs and SHA-256 per file.
- Implement `stt/download.rs`: stream to a temp file, verify checksum, extract only expected filenames into `<app_data_dir>/stt/<model-id>/`. Refuse path traversal.
- Implement `stt/capture.rs`: pick the default input device, prefer 16 kHz mono f32, convert otherwise.
- Implement `stt/engine.rs`: create online recognizer for live models, offline recognizer for the whisper model; feed chunks, emit partials, emit final on stop or endpoint.
- Register commands in `lib.rs`.

Done when: a unit test can decode a bundled small WAV fixture through the engine (or a smoke test is documented if audio is unavailable in CI), and the model extraction test rejects traversal and checksum mismatches.

### Phase 2 — Frontend wiring

- Add `src/lib/stt.ts` and the hook.
- Add the `speechToText` host capability and set it on desktop.
- Add mic button + live preview strip to `AgentComposer`, with cancel and error states. Accessible name and keyboard focus.
- Insert finalized text at the caret; do not auto-send.

Done when: desktop composer shows the mic, live models update the preview while speaking, and final text appears in the composer; remote SPA shows nothing.

### Phase 3 — Settings and model manager

- Bump `APP_SETTINGS_VERSION` to 13 and add defaults + migration.
- Add Settings rows: enable, model select with size/pros/cons, activation mode, install/remove.
- First-time enable prompts model install with size and short pros/cons.
- Show download progress and failure/shortfall messages.

Done when: enabling STT, installing the default model, switching models, and changing activation all persist and take effect after reload.

### Phase 4 — Cross-platform and polish

- macOS `Info.plist` microphone usage description; confirm Windows has no manifest requirement.
- Linux build docs/CI install `alsa-lib` and `pkg-config` (and any `clang`/`cmake` needed by `sherpa-onnx-sys`).
- Update `THIRD_PARTY_NOTICES.md` with engine and model licenses.
- Add `.claude/skills/arc-setting` and `.claude/skills/arc-tauri-command` compliance checks.
- Error paths: no microphone, permission denied, model missing/corrupt, engine init failure, device change mid-recording.

Done when: `npm run verify` passes and the app records on Linux, Windows, and macOS in CI-built artifacts.

## Verification

Automated:

- `npm run verify` (tsc, oxlint, vitest, check-ui, check-docs, builds, bundle check, cargo fmt/clippy/test).
- Rust unit tests: checksum rejection, path-traversal rejection, catalog shape, capture format conversion.
- Frontend test: hook state transitions (idle -> recording -> partial -> final -> idle), and that remote host hides the mic.

Manual (desktop):

- Enable STT, install each model; watch progress and size shown.
- Offline after install: dictation still works with the network off.
- Push-to-talk and toggle both start/stop correctly; cancel discards.
- Live models show partial text, then insert final text at the caret; accurate model inserts after stop.
- Composer with existing file tokens and attachments stays intact.
- No transcript or audio in logs or on disk.
- macOS microphone permission prompt appears once; Linux and Windows record without an extra prompt.
- Keyboard-only use: focus mic, activate, stop, cancel.

## Risks and mitigations

- `sherpa-onnx-sys` native build adds compile time and CI system deps. Mitigation: use the crate's prebuilt-binary feature if it is stable on all three platforms; otherwise document system packages and cache in CI.
- Linux audio needs ALSA headers at build time and a working PipeWire/PulseAudio input at runtime. Mitigation: clear error when no device is found.
- Model download host availability and GitHub rate limits. Mitigation: pinned URLs, checksum re-verify, resumable or retryable download, clear error.
- Model licenses vary. Mitigation: verify each model license before listing it; update `THIRD_PARTY_NOTICES.md`.
- Resource use on low-end CPUs. Mitigation: default live model is small; show pros/cons and size; accurate model is opt-in.
- Live inline replacement in the composer can break tokens. Mitigation: live preview strip only in v1; insert finalized text once.
- Adding a setting requires version bump and migration. Mitigation: follow `arc-setting`; defaults keep existing users unchanged.
- Shared UI drift with arc-mobile. Mitigation: hide via host capability; note parity question when the work lands.

## Open questions

- Multilingual support: which languages after English, and whether to add bilingual models.
- Whether to allow downloading both live and accurate models simultaneously, or one at a time.
- Keyboard shortcut for push-to-talk (for example hold a key) in addition to the button.

## Outcome

Filled in when the work lands.
