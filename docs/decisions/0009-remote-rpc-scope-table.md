# 0009 Remote RPC methods declare a scope in one table

Status: accepted

## Context

The remote server exposes agent, GitHub and workspace operations over HTTP. Scope checks used to be easy to forget when a method was added.

## Decision

`src-tauri/src/remote/rpc.rs` keeps one table entry per method: name, required scope and a camelCase argument struct. Dispatch uses the table and the same inner function as the Tauri command. Custom arms that need path gating stay explicit functions.

## Consequences

- A dispatched method without an explicit scope fails the table test.
- Desktop-only commands stay out of the table.
- Error strings and wire argument names stay compatible with the remote SPA.
- The forwarded event list comes from one `src-tauri/src/agent/events.rs` constant.
