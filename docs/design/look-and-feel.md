# Look and feel

Arc is a dense desktop tool for people who write code all day. The interface stays quiet so the code, the transcript, and the diff are what people look at. Each rule says why, and what breaking it looks like.

## LF-1 Dense, not cramped

Rows are 26 px in trees and menus, controls are 28 to 32 px, panel headers are 44 to 56 px. Body text is 13 px (`--font-lg`), control text 12 px.
Why: people keep many panels open on one screen; every extra pixel pushes content out.
Bad: a 48 px list row with 16 px padding for a single file name.

## LF-2 Quiet chrome, content first

Headers, sidebars, and toolbars use `--app-surface` and `--app-border` hairlines. Content areas use `--app-canvas`. No heavy fills behind chrome.
Why: chrome repeats on every screen; content changes.
Bad: a colored header band or a gradient behind panel titles.

## LF-3 One accent per view

`--app-accent` marks the one primary action or the current selection. Everything else is neutral.
Why: the accent is how people find the next step.
Bad: two primary buttons in one footer, or accent-colored icons in a toolbar.

## LF-4 Flat panels, raised overlays

Panels are flat with 1 px borders. Only overlays (menus, popovers, dialogs, toasts) use `--app-raised` and `--app-shadow-md`.
Why: shadows signal "this floats above"; on flat panels they add noise.
Bad: `box-shadow` on a settings card, or a raised card inside a raised card.

## LF-5 Glass only on the settings dialog

Glass is reserved for the settings dialog and its overlay via `--glass-settings-filter` and `--glass-overlay-filter`. Feature CSS does not add `backdrop-filter` of its own.
Why: glass depends on WebKitGTK support.
Bad: a new panel with `backdrop-filter: blur(20px)` hardcoded.

## LF-6 Type does the hierarchy

Use size and weight 400 or 500 for hierarchy, not color or uppercase. Titles are sentence case. Meta text uses `--app-muted` at 10 to 11 px.
Why: Allo reads well at small sizes; extra emphasis competes with code.
Bad: uppercase section labels with letter spacing, or bold 600 everywhere.

## LF-7 Motion is short and functional

Shared recipes use 80 ms (`--motion-instant`) for exits and value swaps, 120 ms (`--motion-fast`) for hover, focus, press, and menus, and 180 ms (`--motion-base`) for dialogs, drawers, toasts, and progress. Enter and state changes use `--ease-standard`; exits use `--ease-exit`. Success holds for `--motion-hold` (1400 ms); spinners and sweeps run only while active (`--motion-spin` 900 ms, `--motion-sweep` and `--motion-pulse` 1440 ms). Reduced motion keeps static states, and no decorative animation runs.
Why: a tool that animates feels slow.
Bad: a 400 ms slide-in for a dropdown, or a per-feature duration with a local spinner keyframe.

## LF-8 Code looks like code

Paths, commands, diffs, logs, and keycaps use `--font-code`. Interface text never does.
Why: monospace marks "this is literal".
Bad: a settings label in JetBrains Mono, or a shell command in Allo.
