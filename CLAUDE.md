@AGENTS.md

## Claude Code only

- `.claude/settings.json` hooks: `check-ui.mjs` runs after edits to `src/**/*.tsx` and `src/**/*.css`; `tsc -b` and the arc-mobile parity reminder run on Stop; edits to build output and `package-lock.json` are blocked.
- Read-only reviewer subagents: `arc-ui-reviewer` (UI diffs and screenshots) and `arc-invariants-reviewer` (cross-cutting rules and skill recipes) in `.claude/agents/`.
