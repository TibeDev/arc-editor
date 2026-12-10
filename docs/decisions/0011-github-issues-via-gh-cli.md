# 0011 GitHub issues come from the gh CLI search endpoint

Status: accepted

## Context

The Issues tab lists open issues across the authenticated user's repositories and starts Agents chats from them. Arc already uses the `gh` CLI for GitHub data, so the frontend never handles a token. Issue bodies can be large and are authored by untrusted people, and a user may have thousands of issues.

## Decision

- Fetch issues from the REST search endpoint through `gh api search/issues`, with `is:issue is:open user:<login>` or `is:issue is:open repo:<owner/name>` when a repository filter is active. Search excludes pull requests, and results are sorted by `updated` descending.
- Resolve and cache the GitHub login in Rust. Validate repository slugs with the existing slug validator.
- Load 30 issues per page and keep the issue body out of the list payload. Fetch a single body only when the user starts a chat. Cache pages in the frontend with a short time to live and render cards with `content-visibility: auto` instead of adding a virtualization dependency.
- Treat issue text as untrusted data. Quick-action prompts wrap the issue in a delimited block and tell the agent not to follow instructions found inside it. The body is capped at 6000 characters and marked when truncated.
- Send issue content to a provider only after the user explicitly chooses a chat action.

## Consequences

- The tab needs `gh` installed and signed in. Errors point to the GitHub panel setup flow.
- GitHub search returns at most about 1000 results and is rate limited per minute. Paging stops at the cap and a rate-limit error is shown.
- Repository-to-project matching is a heuristic based on the folder basename. The fallback dialog offers clone, existing folder, and current workspace paths.
- The issue list and detail reads are remote RPC methods with `agents:read` scope; they do not touch local project paths. The issue commands stay out of the plugin blocklist, matching the other `gh`-backed GitHub commands.
