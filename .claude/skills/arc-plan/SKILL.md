---
name: arc-plan
description: Templates and status rules for writing or updating an implementation plan in plans/ or a research note in research/ in the Arc repo. Use when asked to plan a feature, write a spec, record research, or mark a plan done.
---

# Write a plan or research note

The full rules and templates live in `plans/README.md` and `research/README.md`. This skill is the short version.

## Plans

1. File: `plans/<kebab-slug>.md`.
2. Frontmatter is required (`scripts/check-docs.mjs` enforces it):
   ```md
   ---
   status: draft
   updated: YYYY-MM-DD
   ---
   ```
   `status` is one of `draft`, `approved`, `in-progress`, `done`, `superseded`. Add `superseded-by: plans/<other>.md` when replaced.
3. Sections, in order: Goal, Scope and non-goals, Findings, Decisions, Phases, Verification, Outcome. Findings name real files and say what was verified on which date. Leave Outcome empty until the work lands.
4. When work lands: fill in Outcome (what changed from the plan), set `status: done`, and `git mv` the file to `plans/archive/` with the note line `> Archived. The code is the source of truth; this plan is history.` under the frontmatter.
5. Lasting architecture decisions go to `docs/decisions/` as a short record (Context, Decision, Consequences), not only in a plan.

## Research notes

1. File: `research/<kebab-slug>.md`.
2. Sections: Question, Date, Sources (each with access date), Findings (each marked verified or unverified), Recommendation, Open questions.
3. Never paste secrets, tokens, or private user data into a note.

## Rules

- Code wins over plans. Before marking a plan done, check the code.
- Never edit an archived plan to describe new work; write a new plan.
