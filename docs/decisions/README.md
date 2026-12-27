# Architecture decisions

Short records of decisions that agents and contributors keep questioning. Read the record before reopening a decision; if it must change, add a new record and mark the old one superseded.

Format: `NNNN-kebab-title.md` with Status, Context, Decision, Consequences.

| Record | Decision |
| --- | --- |
| `0001-agents-state-in-rust.md` | Agents state lives in Rust |
| `0002-no-router-or-state-library.md` | No router, no state library |
| `0003-app-tsx-monolith.md` | `App.tsx` stays a monolith |
| `0004-provider-switch-needs-new-chat.md` | Switching provider needs a new chat |
| `0005-worktrees-for-later-chats.md` | Later chats in a Git project run in worktrees |
| `0006-remote-never-on-the-internet.md` | The remote server is never exposed to the internet directly |
| `0007-agent-transcript-ledger.md` | Agent transcript writes go through one ledger |
| `0008-provider-runtime-and-events.md` | One provider runtime and typed provider events |
| `0009-remote-rpc-scope-table.md` | Remote RPC methods declare a scope in one table |
| `0010-oxlint-with-documented-exceptions.md` | Oxlint is the only lint config, with documented exceptions |
| `0011-github-issues-via-gh-cli.md` | Issues come from the `gh` CLI search endpoint with lazy paging |
| `0012-native-preview-webviews.md` | Web preview uses native child webviews and Tauri 2.13 (superseded by 0019) |
| `0013-editor-tab-registry.md` | Editor tabs use one registry, session gate, and animated drop preview |
| `0014-arc-peer-chat-sharing.md` | Arc computers pair directly with separate peer tokens and qualified owner ids |
| `0015-react-state-ownership.md` | React state lives in app-local stores with selector subscriptions (supersedes 0003) |
| `0016-css-ownership-and-cascade.md` | CSS is owned per surface, with ordered entry manifests and frozen plugin/settings contracts |
| `0017-tailwind-utilities.md` | Tailwind CSS v4 token utilities own component and feature styling (amends 0016) |
| `0018-agent-visuals.md` | Agent visuals use transcript items, a built-in MCP server, and a small injected visual kit |
| `0019-browser-preview-iframe.md` | Browser preview uses a simple iframe |
