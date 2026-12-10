# 0005 Later chats in a Git project run in worktrees

Status: accepted

## Context

Several chats in one project can edit files at the same time. Sharing one working tree makes their changes collide.

## Decision

The first chat in a Git project uses the project folder, so the workspace opens normally. Each later chat gets a detached `git worktree` under the app data dir (`agent/worktrees/<thread-id>`), and its provider runs there. Deleting the chat or removing the project force-removes the worktree after the UI confirms.

## Consequences

- Open in and file attachments use `thread.worktreePath ?? project.path`.
- Worktree changes are lost when the chat is deleted; the confirmation says so.
