# Design decisions

Short records of accepted design rules. Add a record when a rule is settled; change its status instead of deleting it.

## DD-1 No nested raised cards

- Status: accepted
- Scope: all panels
- Decision: a `Card` with `variant="raised"` never contains another raised card. Inner groups use `variant="flat"` or plain rows with hairlines.
- Reason: two shadows and two borders read as clutter and break the flat panel rule (`look-and-feel.md` LF-4).
- Good: a raised "Identity" card with flat rows inside.
- Bad: a raised provider card holding raised model cards.

## DD-2 One primary button per view

- Status: accepted
- Scope: panels, dialogs, forms
- Decision: at most one `variant="primary"` button is visible per view or dialog footer.
- Reason: the accent marks the next step (LF-3).
- Good: dialog footer with ghost "Cancel" and primary "Clone repository".
- Bad: "Save" and "Save and close" both primary.

## DD-3 No new colors outside tokens

- Status: accepted, enforced by `check-ui.mjs` (hex ratchet)
- Scope: all CSS and inline styles
- Decision: colors come from `--app-*` tokens or `color-mix()` of tokens. A missing role becomes a theme slot in `src/lib/settings.ts`, not a hex.
- Reason: themes, including user-made light themes, must recolor everything.
- Good: `color-mix(in srgb, var(--app-error) 55%, var(--app-border))`.
- Bad: `color: #e06c75`.

## DD-4 No new primitive without two usages

- Status: accepted
- Scope: `src/ui/`
- Decision: a component moves into `src/ui/` only when a second real caller needs it. Until then it stays local to its feature.
- Reason: premature primitives grow props that only one caller needs.
- Good: extracting `Select` after Settings and GitHub both needed it.
- Bad: a `ProviderBadge` primitive used once.

## DD-5 Icon scale 14 / 15 / 16 / 20

- Status: accepted 2026-12-04, pending owner confirmation
- Scope: Lucide icons
- Decision: see `icons.md`. 14 and 15 are the two most common sizes in the app today (90 and 96 uses); 16 and 20 cover close buttons and empty states. Off-scale sizes are baselined and only go down.
- Reason: 17 different sizes made adjacent icons misalign.
- Alternative considered: 14 / 16 / 20, migrating every 15 over time.

## DD-6 `--space-md` is an alias

- Status: accepted 2026-12-04, pending owner confirmation
- Scope: spacing
- Decision: `--space-md` stays 8 px as a legacy alias of `--space-sm` so existing layouts do not shift. New code uses `--space-sm`; `check-ui.mjs` ratchets `var(--space-md)` usage down. Scale for new code: 4 (`xs`), 8 (`sm`), 12 (`lg`), 16 (`xl`), 24 (`2xl`), 32 (`3xl`).
- Reason: changing the value would move 46 existing usages, which is a redesign, not a guide.
