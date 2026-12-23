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

Hover and focus use `--motion-fast` (120 ms); larger transitions use `--motion-base` (180 ms) with `--ease-standard`. No decorative animation.
Why: a tool that animates feels slow.
Bad: a 400 ms slide-in for a dropdown.

## LF-8 Code looks like code

Paths, commands, diffs, logs, and keycaps use `--font-code`. Interface text never does.
Why: monospace marks "this is literal".
Bad: a settings label in JetBrains Mono, or a shell command in Allo.
