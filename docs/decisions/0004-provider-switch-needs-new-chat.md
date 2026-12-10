# 0004 Switching provider needs a new chat

Status: accepted

## Context

Each provider keeps its own native session (OpenCode sessions, Codex threads, ACP sessions). A transcript started in one provider cannot be resumed by another without losing tool state and context.

## Decision

A chat is bound to one provider instance. Choosing another provider starts a new chat. Handoff between providers is explicit and Rust-owned (`handoff.rs`).

## Consequences

- The UI does not offer a provider switch inside a running chat.
- Terminal providers cannot receive a handoff.
