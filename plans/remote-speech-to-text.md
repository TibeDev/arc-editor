---
status: in-progress
updated: 2026-12-06
---

# Remote and mobile speech to text through the desktop host

## Goal

Let a paired remote browser and the Arc Mobile app dictate into the Agents composer by using the speech model installed on the desktop Arc host.

The desktop keeps one local model. Remote web can choose live preview or after-stop transcription. Arc Mobile records a clip and uses after-stop transcription only. Audio is decoded and transcribed on the host, never in the cloud.

## Scope and non-goals

In scope:

- Authenticated remote RPC methods for batch and live transcription.
- Host-side audio decode and resample, reusing the existing sherpa engine.
- Remote SPA speech adapter, composer wiring, mode selector, and host capability.
- Arc Mobile batch recorder, speech adapter, composer wiring, and native permissions.
- Bootstrap fields, host-settings sync, limits, cleanup, tests, notices.

Non-goals:

- An on-device speech model in Arc Mobile.
- OS or cloud speech recognition.
- Live preview on Arc Mobile.
- Installing or removing models from a remote client.
- Per-client model choice.
- Wake word, continuous always-on listening, or auto-send.
- Changing the desktop speech implementation.

## Findings

Verified 2026-12-06 against the working tree and current package docs.

- Desktop speech lives in `src-tauri/src/stt/`: `mod.rs`, `capture.rs`, `engine.rs`, `models.rs`, `download.rs`. `SttState` holds one desktop session, one install job, and one cached `Engine`.
- `engine.rs` wraps sherpa-onnx online and offline recognizers. Live models emit partials; Whisper models emit a final roughly every 28 seconds in offline chunks. Batch transcription can reuse either mode.
- `capture.rs` already has `TARGET_RATE = 16000`, `downmix`, and a stateful `Resampler`. Both are reusable for remote audio.
- Desktop commands are `stt_status`, `stt_models`, `stt_model_install`, `stt_model_remove`, `stt_start`, `stt_stop`, `stt_cancel`, registered in `src-tauri/src/lib.rs`.
- Models are stored in `app_data_dir()/stt/<model-id>`. The catalog includes `zipformer-20m-live` and several Whisper models. Model mode is `Live` or `AfterStop`.
- The remote server is an axum WebSocket inside the Arc process. It accepts JSON text only; binary frames are ignored. It allows 8 concurrent requests per connection. The remote SPA is served by the desktop, so the model and the page are on the same machine.
- `src-tauri/src/remote/rpc.rs` has a method table with `READ`, `OPERATE`, and `ADMIN` scopes. Every paired session receives every scope; scopes only classify methods. Unknown methods are rejected.
- Broadcast events in `src-tauri/src/remote/events.rs` go to every paired socket. Transcript partials must not use them.
- `remote::bootstrap()` in `src-tauri/src/remote/mod.rs` returns workspace, projects, providers, threads, provider status, version, platform, protocol version, environment, routes, and Tailscale. It has no speech fields.
- `src/lib/stt.ts` is transport-agnostic. It already provides `SpeechToTextAdapter`, the speech reducer, and `useSpeechToText`, used by the shared composer. Only a new adapter is needed per client.
- `src/components/agents/host.tsx` has an optional `speechToText` capability. `browserAgentsHost` leaves it undefined. The shared `AgentComposer` shows the mic only when a host provides an adapter.
- `src/remote/RemoteApp.tsx` builds its host from `browserAgentsHost`. The remote settings page already stores per-device preferences in `localStorage`.
- Desktop settings live in `arc.settings` in the desktop webview and are not readable by Rust or by `bootstrap`. Host speech settings must be pushed to Rust.
- Arc Mobile is a separate Capacitor 8 app with its own copied Agents components. Its `AgentComposer.tsx` has no speech adapter, host context, or mic UI. Its `Bootstrap` type is in `app/src/connection.ts`.
- Symphonia 0.6.1 decodes AAC-LC in MP4 with the `aac` and `isomp4` features. It is pure Rust and MPL-2.0.
- `@capgo/capacitor-audio-recorder` 8.4.x supports Capacitor 8, records MP4/AAC (`m4a`) with configurable sample rate, and returns a file URI. It has no streaming API and no delete-recording API.

## Decisions

### Host on the desktop, over the existing WebSocket

Do not add a second server or port. Add remote RPC methods to the existing authenticated socket. This keeps one trust boundary, one origin, and one pairing model.

### Request and response, not broadcast

Batch transcription is one request and one reply. Live transcription sends short PCM chunks and receives partial and final text in the response. No transcript text is broadcast to other devices.

### Audio formats

- Remote SPA sends mono PCM16 little-endian samples plus the capture sample rate. This avoids browser codec differences.
- Arc Mobile sends the native recorder's `m4a` file. The host decodes it with Symphonia and resamples to 16 kHz.
- The host downmixes and resamples to 16 kHz before feeding the existing engine.

### Batch and live behavior

- Remote SPA: user-selectable. Default is after-stop (batch). Live preview is offered only when the host model is a `Live` model.
- Arc Mobile: batch only. No live selector.
- Desktop: unchanged. Its live dictation still uses the local microphone.

### Host settings are authoritative

The desktop pushes enabled state, model id, and activation to Rust with a new `remote_stt_sync` command. `bootstrap` exposes a `speechToText` object. Remote clients cannot change the model.

### One speech consumer at a time

Desktop dictation, remote batch, and remote live must not use the engine concurrently. Reject with a clear message. A live stream owns the engine until finish, cancel, disconnect, or idle timeout.

### Limits

- Maximum decoded audio per batch request: 8 MiB. This is about 4 minutes of 16 kHz mono PCM16, or longer for compressed mobile audio.
- Maximum live chunk: 2 seconds of 16 kHz PCM16.
- Live stream idle timeout: 30 seconds.
- Maximum live stream duration: 5 minutes.
- Reject empty, malformed, oversized, or unsupported audio with a user-readable error.

### Rejected alternatives

- On-device mobile model: best offline privacy, but a separate sherpa build, model download, and storage project. Defer.
- OS speech recognition: cheapest, but uses Apple/Google services and ignores installed models.
- Cloud STT: contradicts the local-first design.
- Continuous always-on mic streaming: more state, battery, and privacy surface for no requested benefit.
- Broadcast transcript events: leaks text to every paired device.
- A new HTTP audio upload endpoint: duplicates auth, CORS, and WebSocket lifecycle for no gain.

## Interfaces and data flow

### Rust state

Add to `src-tauri/src/stt/mod.rs`:

```text
RemoteStt { enabled: bool, model_id: String, activation: String }
RemoteSttSnapshot { enabled, model_id, model_name, activation, live, installed }
RemoteStream { owner_session: String, model_id: &'static str, engine: Engine,
               resampler: Resampler, started: Instant, last_used: Instant }
```

`SttState` gains:

- `remote: Mutex<Option<RemoteStt>>`
- `remote_stream: Mutex<Option<RemoteStream>>`
- `transcribe_lock: Mutex<()>`

The snapshot is computed against the installed model directory, so a removed model makes remote speech unavailable.

### New Tauri command

`remote_stt_sync(enabled: bool, model_id: String, activation: String)` stores the snapshot. Add it to `generate_handler!` and call it from an effect in `src/App.tsx` whenever the four speech settings change or on startup. No `APP_SETTINGS_VERSION` bump is needed because no setting is added.

### New remote RPC methods

All use `OPERATE`. Add them to the `METHODS` table in `src-tauri/src/remote/rpc.rs`.

```text
stt_transcribe
  params: { audio: base64, format: "pcm16" | "m4a", sampleRate?: number }
  result: { text: string }

stt_stream_start
  params: { sampleRate: number }
  result: { streamId: string, mode: "live" }

stt_stream_audio
  params: { streamId: string, audio: base64, sampleRate: number }
  result: { partial: string | null, finals: string[] }

stt_stream_finish
  params: { streamId: string }
  result: { text: string }

stt_stream_cancel
  params: { streamId: string }
  result: {}
```

Rules:

- `stt_transcribe` uses the synced host model, not a client-supplied model.
- `stt_stream_start` fails when the host model is not `Live`.
- Every stream call verifies the owning remote session id from the RPC dispatch.
- `finish` returns only the tail after the last emitted final, so the client does not duplicate text.
- `cancel` and disconnect discard the stream and return the engine to the cache.

### Bootstrap

Extend `remote::bootstrap()` with:

```text
speechToText: {
  enabled: boolean,
  modelId: string,
  modelName: string,
  activation: "push-to-talk" | "toggle",
  live: boolean,
  installed: boolean
}
```

`enabled` is false when the desktop setting is off or the model is missing. Remote clients show no mic in that case.

### Host audio decode

Add `src-tauri/src/stt/audio.rs`:

- `decode_pcm16(bytes) -> Vec<f32>`
- `decode_m4a(bytes) -> (Vec<f32>, u32)` using Symphonia `aac` and `isomp4`
- `prepare(samples, rate, channels) -> Vec<f32>` using `downmix` and `Resampler`

Add `symphonia = { version = "0.6.1", default-features = false, features = ["aac", "isomp4"] }` to `src-tauri/Cargo.toml`. Update `THIRD_PARTY_NOTICES.md` for MPL-2.0.

Decode and transcribe on a blocking thread so the async runtime is not stalled. Never log audio bytes or transcript text.

### Remote SPA

Add `src/remote/speech.ts` with a factory that returns a `SpeechToTextAdapter`:

- Batch adapter: request `getUserMedia`, collect mono Float32 with `ScriptProcessorNode` (deprecated but universally available), convert to PCM16 on stop, call `stt_transcribe`, return text.
- Live adapter: call `stt_stream_start`, send queued PCM chunks of about 250 ms, dispatch `partial` events and `final` events from each response, and call `stt_stream_finish` on stop. Serialize chunk requests so order is preserved.
- On any transport error, dispatch an `error` event and stop capture.
- On cancel, stop tracks, send `stt_stream_cancel` when a stream exists, and clear local buffers.

Wire into `src/remote/RemoteApp.tsx`:

- Add `speechToText` to the `agentsHost` memo when `bootstrap.speechToText.enabled`.
- Read the per-device mode from `localStorage` key `arc.remote.speechMode` (`"live"` or `"after-stop"`). Default `"after-stop"`.
- If the host is not live-capable, force `"after-stop"` and hide the live choice.
- Use the host activation and an empty shortcut.
- Recreate the adapter when mode or host capability changes.

Add a Dictation row to the remote settings page: live preview or after stop, plus the warning that audio goes to the host and is not encrypted on a plain LAN link.

Add `stt_transcribe` to `LONG_COMMANDS` in `src/remote/transport.ts` so long clips do not hit the 60-second default.

### Arc Mobile

Add `@capgo/capacitor-audio-recorder` 8.4.x and `@capacitor/filesystem` 8.x.

Port only what is needed:

- `app/src/lib/stt.ts`: types, reducer, and controller logic copied from `src/lib/stt.ts`.
- `app/src/lib/sttCommands.ts`: one `stt_transcribe` call over the existing mobile transport.
- A small speech adapter in `app/src/components/agents/` and a minimal context or prop path for the composer. Do not copy the entire desktop host.
- `AgentComposer.tsx`: mic button, dictation strip, error strip, and insert-at-caret. Use activation `"toggle"`; ignore the host push-to-talk setting on mobile.
- `app/src/connection.ts`: add `speechToText` to `Bootstrap`.

Batch flow:

1. Request microphone permission.
2. `startRecording({ sampleRate: 16000, bitRate: 64000, format: "m4a" })`.
3. On stop, read the URI through `Capacitor.convertFileSrc(uri)` and `fetch`.
4. Check the byte limit, convert to base64, call `stt_transcribe` with `format: "m4a"`.
5. Insert the returned text once.
6. Delete the app-private cache file with `@capacitor/filesystem` after reading. On failure, leave it for the OS cache cleanup and do not surface the path.

Native config:

- Android: `RECORD_AUDIO` and `MODIFY_AUDIO_SETTINGS` in `app/android/app/src/main/AndroidManifest.xml`.
- iOS: `NSMicrophoneUsageDescription` in `app/ios/App/App/Info.plist`.
- Run `npx cap sync` after adding the plugin.

Show the mic only when `bootstrap.speechToText.enabled`. Show no live option.

## Phases

### Phase 1: Host decode, batch RPC, tests

1. Add `stt/audio.rs` with PCM16, AAC/MP4 decode, downmix, resample, and limits.
2. Add `symphonia` and the license notice.
3. Add `RemoteStt`, the snapshot, and the `remote_stt_sync` command.
4. Implement `stt_transcribe` with engine reuse, busy checks, blocking work, and clear errors.
5. Add `src/App.tsx` sync effect.
6. Add `bootstrap.speechToText`.
7. Add Rust tests for PCM16, downmix, limits, RPC scope, and busy rejection.

### Phase 2: Remote SPA batch

1. Add `speechToText` to the remote `Bootstrap` type.
2. Add `src/remote/speech.ts` batch adapter.
3. Wire the remote host and mic visibility.
4. Add `stt_transcribe` to `LONG_COMMANDS`.
5. Add the remote Dictation setting with after-stop only for this phase.
6. Add Vitest coverage for the adapter and capability gating.

### Phase 3: Remote SPA live

1. Add stream start, audio, finish, and cancel to Rust.
2. Add per-session ownership, idle timeout, max duration, and cleanup on disconnect.
3. Add the live adapter and chunk queue.
4. Enable the live option when the host model is live-capable.
5. Add tests for ordering, finish-tail behavior, cancel, and timeout.

### Phase 4: Arc Mobile batch

1. Add the recorder and filesystem plugins, native permissions, and `cap sync`.
2. Port the speech controller and adapter.
3. Add composer mic, dictation, and error UI.
4. Add bootstrap capability and cache-file cleanup.
5. Verify Android and iOS builds and a real microphone path.

### Phase 5: Docs and cleanup

1. Update `README.md`, `src-tauri/src/remote/AGENTS.md`, and `src/lib/agents/AGENTS.md`.
2. Update `THIRD_PARTY_NOTICES.md`.
3. Confirm no audio or transcript is logged or persisted on the host.
4. Mark `plans/agents-speech-to-text.md` remote non-goal as superseded or link it to this plan.

## Verification

Automated:

- `npm run verify` in `vdb-ide`.
- `npm run build` in `arc-mobile/app`.
- Rust unit tests for decode, limits, busy rejection, RPC scope, stream ownership, and finish-tail.
- Vitest for the remote batch adapter, live ordering, mode selection, and hidden mic when disabled.

Manual matrix:

- Desktop speech off: remote and mobile show no mic.
- Desktop model missing: remote and mobile show no mic.
- Desktop live model, remote batch: text inserted at the caret once.
- Desktop live model, remote live: partials appear, finals insert, stop inserts the tail once.
- Desktop Whisper model: remote live option is hidden or disabled; batch works.
- Mobile: permission denied message; upload failure keeps existing composer text; successful clip inserts once.
- Desktop dictation active: remote request gets a clear busy error.
- Remote live active: desktop dictation gets a clear busy error.
- Disconnect mid-stream: engine is released and a new request works.
- Oversized audio: rejected with a readable error.
- Plain LAN link: warning is visible; no audio appears in logs or on disk.
- Revoked pairing: transcription fails with the normal auth error.

Acceptance criteria:

- Remote web dictates with the host's installed model in both modes.
- Arc Mobile dictates with after-stop transcription.
- No transcript text is broadcast to other devices.
- No audio or transcript is written to host storage or logs.
- Model availability and desktop settings drive remote capability.
- The existing desktop dictation behavior is unchanged.

## Risks and edge cases

- Plain LAN HTTP exposes audio in transit. Keep the existing warning and recommend Tailscale. Do not imply LAN is private.
- Any paired device with an operate scope can occupy the engine. Limit to one stream, check ownership, and expire idle sessions.
- Mobile recording necessarily creates a temporary app-private file. Delete it after reading. A crash can leave it for OS cache cleanup; document this as the one exception to the desktop no-disk rule.
- First transcription after idle may load the model and feel slow. Keep the engine cached between requests.
- Whisper batch can be slow. Use the long timeout and show the existing transcribing state.
- Browser audio formats vary. Sending PCM16 avoids codecs on the remote web path.
- `ScriptProcessorNode` is deprecated. It is acceptable for v1; AudioWorklet is a later optimization.
- Symphonia adds compile time and an MPL-2.0 notice. It is pure Rust and cross-platform.
- Arc Mobile's composer has diverged from desktop. Port the speech slice only, not the whole component.
- Model removal while a remote stream is active must be rejected or cancel the stream first.
- Remote bootstrap is a snapshot. Capability changes become visible on the next reload or reconnect.

## Open questions

- Should mobile get live preview later through a custom native streaming plugin, or a WebView microphone path?
- Should remote clients choose their own model instead of the host setting?
- What chunk size gives the best latency and accuracy on typical Tailscale links?

## Outcome

Implemented on `feature/remote-speech-to-text` in both repositories. Waiting for Rust checks, native builds, and the manual matrix before this plan is marked done.

Changes from the plan:

- The remote WebSocket message and frame cap rose from 1 MiB to 12 MiB so one 8 MiB batch clip (about 10.7 MiB as base64) fits in a request.
- The host slot is one `remote_job` (`Batch` or `Stream`) instead of separate `remote_stream` and `transcribe_lock` fields. Desktop dictation and remote jobs check each other under the desktop session lock. Expired streams are released lazily when another consumer asks for the engine.
- The remote SPA resamples to 16 kHz in the browser before sending, so the 8 MiB batch limit covers about 4 minutes regardless of the microphone rate.
- Arc Mobile reads the context from a small `SpeechToTextProvider` instead of the desktop `AgentsHost`. It has no settings row; the mic shows when the host reports speech enabled.
- Arc Mobile has no `ios/` project in the repository, so `NSMicrophoneUsageDescription` was not added. Add it when the iOS project is generated.
- `npx cap update android` registered the plugins without copying a web build.
- `scripts/check-docs.mjs` now reads the struct-style RPC table (`name: "..."`).
