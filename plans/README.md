# Plans

Implementation plans for Arc. Code wins over plans: when a plan and the code disagree, the code is right and the plan is history.

## Status

Every plan starts with frontmatter. `scripts/check-docs.mjs` fails without it.

```md
---
status: draft
updated: YYYY-MM-DD
superseded-by: plans/<other>.md
---
```

| Status | Meaning | Location |
| --- | --- | --- |
| `draft` | Being written or discussed; not a spec | `plans/` |
| `approved` | Agreed; ready to implement | `plans/` |
| `in-progress` | Being implemented | `plans/` |
| `done` | Landed; Outcome filled in | `plans/archive/` |
| `superseded` | Replaced; set `superseded-by` | `plans/archive/` |

`superseded-by` is optional and only used with `superseded`.

## Template

```md
# <Title>

## Goal
What changes for the user or the codebase, in a few concrete points.

## Scope and non-goals
In scope, then what this plan deliberately does not do.

## Findings
What the code does today, with file paths, verified on <date>.

## Decisions
Choices made and the alternatives rejected, with reasons.

## Phases
Ordered, independently verifiable steps, each with a "done when".

## Verification
Commands and manual checks that prove the work (`npm run verify`, screenshots, platform checks).

## Outcome
Filled in when the work lands: what shipped, what changed from the plan, follow-ups.
```

## Rules

- File names are `kebab-case.md`.
- When the work lands, fill in Outcome, set `status: done`, and `git mv` the file to `plans/archive/`. Add `> Archived <date>. The code is the source of truth; this plan is history.` under the frontmatter.
- Do not edit archived plans to describe new work. Write a new plan.
- Lasting architecture decisions also get a record in `docs/decisions/`.
- Never put secrets, tokens, prompts, or environment values in a plan.
