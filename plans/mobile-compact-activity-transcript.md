---
status: draft
updated: 2026-12-21
---

# Mobile compact activity transcript

## Goal

Arc Mobile gets the desktop compact chat transcript behavior. Contiguous tool and reasoning activity stays collapsed behind a short summary label, and opening the row reveals the full reasoning text, tool inputs, and tool outputs.

## Scope and non-goals

In scope:

- Port the desktop `AgentTranscript.tsx` activity grouping into the Arc Mobile Agents copy.
- Port the matching activity group styles and theme tokens.
- Keep pending approvals, questions, normal assistant messages, user messages, errors, and subagent behavior unchanged.

Non-goals:

- Changing desktop transcript behavior, which already has grouped activity.
- Other Agents parity work covered by `plans/agents-sync-and-prompt-delivery.md`.
- Terminal provider views covered by `plans/remote-terminal-agent-bridge.md`.
- Redesigning tool cards or adding model-level transcript compaction.

## Findings

Verified 2026-12-21.

- Desktop `src/components/agents/AgentTranscript.tsx` has `activityLabel()` and `ActivityGroup` from commit `e0b4dc9`. It groups contiguous tool and reasoning items into a collapsed `<details className="agents-activity-group">` summary labeled Working, Reasoning + N tools, Reasoning, N tools, or Activity, and renders reasoning paragraphs plus `ToolItem` details inside.
- Desktop `src/components/agents/AgentsWorkspace.css` has the activity group, summary, body, and reasoning rules.
- Arc Mobile `app/src/components/agents/AgentTranscript.tsx` is an older copy. It renders reasoning and tool items separately and has no activity group markup or CSS, so mobile cannot collapse activity into one row.
- Shared component files are copied from `vdb-ide` into Arc Mobile with mobile adaptations in neighboring host/navigation files. The transcript component is already a separate copied component.

## Decisions

### Port the desktop grouping directly

Copy the current desktop activity grouping logic and markup into the mobile copy instead of inventing a mobile-only variant. Keep group boundaries deterministic: contiguous activity items form one group; user, assistant, error, and other non-activity items end the group. Running tools keep the group labeled Working.

Defaults remain collapsed, matching compact mode. Expanding reveals the full contents without navigating away. Use existing mobile/desktop theme tokens and spacing rather than hard-coded colors.

### Keep mobile structure intact

Only update `app/src/components/agents/AgentTranscript.tsx` and its CSS in Arc Mobile. Do not overwrite mobile-specific navigation, host, speech, or composer files while syncing this behavior. Do not add dependencies.

## Phases

1. Port transcript grouping
   - Add activity grouping from desktop `AgentTranscript.tsx` to `arc-mobile/app/src/components/agents/AgentTranscript.tsx`.
   - Ensure grouping works with the mobile item types and keeps pending question/approval filtering unchanged.
   - Done when mobile renders contiguous tools and reasoning as one collapsed activity group with the same labels as desktop.

2. Port activity styles
   - Add the desktop activity group CSS rules to the mobile Agents stylesheet using existing tokens.
   - Check dark/light themes, long reasoning, nested tool input/output details, narrow phone widths, and expanded/collapsed layout.
   - Done when mobile compact and expanded rows match desktop hierarchy without overflow.

3. Verification
   - Run `npm run build` in `/home/tibevdb/Documents/Apps/arc-mobile`.
   - Check on an Android device or emulator with a transcript containing running tools, completed tools, reasoning, and interleaved assistant text.
   - Done when activity is collapsed by default, expands to show all tool/ reasoning detail, and messages remain in order.

## Verification

- Mobile: `npm run build` in `/home/tibevdb/Documents/Apps/arc-mobile`.
- Manual mobile transcript check against a chat with tools and reasoning.
- No desktop build is needed because desktop is the source of the copied markup and styles.

## Outcome

Pending implementation.
