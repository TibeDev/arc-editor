---
status: approved
---

# Agents composer dictation and footer UI

## Goal

Polish the Agents chat composer:

- Replace the full-window dictation glow with a compact pill indicator that shows a waveform while listening (reference: rounded dark pill with a border and centered vertical bars).
- Move the branch picker and agent mode picker out of the composer box into a row under the box, aligned right.
- Put a loading indicator on the dictation status while the speech model is still loading.
- Put the microphone button directly left of the send/stop button.

## Scope

In scope:

- `src/components/agents/AgentComposer.tsx` and `AgentsWorkspace.css`.
- `src/styles/styles.css` glow rules for `body.dictation-active::after`.
- `src/remote/RemoteApp.css` has the same duplicated glow rules; remove them there too so remote does not keep the glow (the shared composer gets the new pill).
- `src/lib/stt.ts` only if the existing `phase === "starting"` does not distinguish model loading; keep state shape unchanged when possible.

Non-goals:

- No changes to speech capture, STT engine, model catalog, or download flow.
- No changes to agent branch/mode semantics, model picker behavior, or send logic.
- No toolbar, plugin, editor-launch, or run/debug work (owned by other plans).

## Current findings

- `AgentComposer.tsx` renders `.agents-composer-toolbar` with attach, mic, and `.agents-composer-controls`. Controls hold `AgentBranchPicker`, `AgentModePicker`, `AgentModelPicker`, then send/stop. Mic is already before controls but not adjacent to send.
- `AgentComposer.tsx` toggles `document.body.classList.toggle("dictation-active", ...)` and sets `--dictation-level`.
- `src/styles/styles.css` draws the glow with `body.dictation-active::after` using `--dictation-level`; `src/remote/RemoteApp.css` duplicates it.
- `.agents-dictation-status` is visually hidden (screen-reader only). Status text is `Transcribing` when stopping, otherwise `Listening`.
- `stt_start` loads the model before emitting `State { recording: true }`, so frontend `phase === "starting"` covers model loading / startup; `recording` means live capture.

## Proposed design

1. **Waveform pill** (`AgentComposer.tsx` + `AgentsWorkspace.css`):
   - Add a visible pill element inside the composer (above the box, replacing the hidden status styling when active), containing ~7 vertical bars animated from `speech.state.level` (CSS custom property `--dictation-level` on the pill, bars scaled by per-bar multipliers; idle bars minimal height). Rounded full border, dark translucent background, subtle border, no full-window overlay.
   - Remove `body.dictation-active::after` glow rules in `styles.css` and `RemoteApp.css`. Keep the `dictation-active` body class only if still needed; otherwise remove the toggle and `--dictation-level` document style writes that existed only for the glow.
   - Respect `prefers-reduced-motion`: static bar heights, no pulse.

2. **Loading indicator**:
   - In the pill, when `speech.state.phase === "starting"`, show a small spinner + `Loading speech model…` (visible text, not just aria). When `"recording"`, show waveform + `Listening`; when `"stopping"`, show `Transcribing`. Keep `role="status"` announcements and keep partial preview text/ellipsis behavior.
   - Do not add new backend events; use the existing phase transition from `starting` to `recording`.

3. **Footer row**:
   - Add `.agents-composer-footer` below `.agents-composer-box`, aligned right (`display: flex; justify-content: flex-end; gap`), containing `AgentBranchPicker` and `AgentModePicker`.
   - Remove those two pickers from `.agents-composer-controls`. Controls keep `AgentModelPicker` and send/stop.
   - Update responsive CSS around the existing compact media query (around line 1859) so footer stays right-aligned and does not overflow on narrow widths; allow wrap if needed.

4. **Mic next to send**:
   - Move the mic `IconButton` into `.agents-composer-controls` immediately before the send/stop button.
   - Keep all existing push-to-talk, hold, keyboard, and shortcut handlers unchanged. Keep attach button at the left of the toolbar.

## Phases

1. Rework `AgentComposer.tsx` markup: pill, footer row, mic placement.
2. Update `AgentsWorkspace.css`, remove glow CSS in `styles.css` and `RemoteApp.css`.
3. Adjust any snapshot/preview fixtures or tests that reference removed classes/order; run `npm run verify:fast` (tsc + lint + vitest + check-ui).

## Acceptance criteria

- No full-window glow while dictating; a pill with animated bars appears while listening.
- During model load, the pill shows a spinner and `Loading speech model…`.
- Branch and mode pickers sit under the chat box aligned right; model picker and send stay in the box.
- Mic button sits immediately left of send/stop.
- Reduced-motion users get a static indicator.
- All existing dictation interactions (click toggle, push-to-talk hold, Escape cancel) still work.

## Risks and edge cases

- Compact sidebar layout (narrow width) can overflow with footer controls; test at compact breakpoint.
- `AgentComposer` is shared with remote (`src/remote`), so removing glow there must not leave dead CSS variables.
- Pill must not block typing; render it above the box, not overlaid.

## Verification

- `npm run verify:fast`.
- Manual spot check in `npm run dev` preview harness if available; otherwise rely on tsc/vitest/check-ui.
- Existing `src/components/agents/agentPanes.test.ts` or any composer tests updated if selectors changed.

## Assumptions

- Pill sits inside the composer column above the box, centered, matching the reference image style.
- No new settings are needed.
