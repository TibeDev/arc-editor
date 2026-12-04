---
name: arc-mobile-parity
description: Check whether a finished Arc change in Agents, Remote, or shared UI primitives also needs to land in the Arc Mobile repo, ask the user, and if they agree, delegate the mobile work to one subagent. Use after finishing any feature or fix in src/components/agents, src/lib/agents, src/remote, src/ui, src-tauri/src/agent, or src-tauri/src/remote.
---

# Arc Mobile parity check

Arc Mobile is a separate repo at `/home/tibevdb/Documents/Apps/arc-mobile` (base branch `dev-branch`). It is a Capacitor 8 + React 19 + Vite app in `app/` that pairs with Arc's remote server and keeps copies of Arc folders.

## Folder mapping

| Arc | arc-mobile |
| --- | --- |
| `src/components/agents/` | `app/src/components/agents/` |
| `src/lib/agents/` | `app/src/lib/agents/` |
| `src/remote/` | `app/src/remote/` |
| `src/ui/` | `app/src/ui/` |
| `src-tauri/src/remote/` RPC methods and scopes, agent event and RPC shapes | `app/src/lib/agents/api.ts`, `app/src/lib/transport.ts` |

## 1. Decide

It likely needs the same change when the Arc change is: an Agents UI change, a new or changed remote RPC method or event, a new agent feature, a new question or approval type, a protocol or auth change, a shared `src/ui/` primitive change, or a setting the remote UI reads.

It does not need the question for desktop-only work: terminal panes, file attachments, drag and drop, Tauri-only commands that stay out of the RPC table, updater, plugins.

When unsure, ask instead of skipping.

## 2. Ask

Ask before ending the turn, through the agent's question tool when it has one, otherwise in plain text:

> This change may also apply to arc-mobile: <one-line reason>. Update the mobile app too?

## 3. If the user says yes

Check access first. Claude Code needs the folder in the session (`--add-dir /home/tibevdb/Documents/Apps/arc-mobile` or `/add-dir`). If it is missing, stop and tell the user to add it.

Start exactly one subagent. Its brief contains:

- The mobile repo path and the rule to read arc-mobile's README.md and plans/mobile-design.md first.
- What changed in Arc: a diff summary, the changed files, RPC method and event names, and new or changed types.
- What to mirror and what to leave desktop-only.
- Keep mobile-specific adaptations (touch sizes, Android back handling in `app/src/lib/back.ts`, local notifications in `app/src/lib/agentNotifications.ts`) instead of copying desktop code over them.
- Work on a new branch from arc-mobile's `dev-branch`. Do not commit or push unless the user asked.
- Verification: `cd app && npm run build` (runs `tsc -b` and `vite build`; there is no test script).

## 4. Report

Tell the user what the subagent changed, on which branch, and the build result.

## Limits

Agents without subagents or a question prompt only ask in text, and the user starts the mobile work. arc-mobile has no tests, so verification is typecheck and build only. The Stop hook `scripts/hooks/mobile-parity-reminder.mjs` reminds Claude Code once per turn when these folders changed.
