# 0018 — Agent visuals use transcript items

Status: Accepted

## Context

Agents need to publish self-contained HTML visuals in a chat. Transcripts are Rust-owned JSONL items, and desktop, remote web, and mobile share one Agents UI. Visuals must render safely without letting generated HTML reach host credentials or navigate the app, and agents should not rebuild basic cards, tables, badges, and charts from scratch every time.

## Decision

- Store visuals as ordinary `AgentItem` kind `visual` (HTML in `text`, optional title in `name`) in the existing ledger. No schema migration or parallel store is introduced.
- Add a built-in loopback MCP server (`arc_preview`, `src-tauri/src/agent/manager/tool_server.rs`) with `render_html(title?, html)`, injected per protocol-provider run alongside per-chat MCP servers. Terminal providers use the `html render` markdown fence; raw built-in tool rows are suppressed.
- Inject a small theme-aware visual kit (`agentVisualKit.ts`) and the active Arc theme CSS variables into every visual iframe. Kit classes cover cards, grids, stats, tables, badges, callouts, progress bars, bar charts, and auto-rendered SVG line/area graphs and arc gauges from data attributes.
- Render visuals in sandboxed `srcdoc` iframes with `allow-scripts allow-forms allow-modals allow-popups allow-downloads` only, with no same-origin, top navigation, or pointer lock. Auto-fit content height and keep no extra header, fullscreen action, padding, or scrollbar.
- Multiple visuals produced together render in one card with a version dropdown. Consecutive transcript `visual` items share a card, adjacent `html render` fences share a card, and plain `html` code blocks stay code.
- Desktop Settings → Agents → Replies has **Use HTML renders for data** (`agentHtmlRenderData`, default off). The setting is pushed to Rust through `agent_html_render_prefs_set`; when enabled, every protocol send adds an instruction telling the agent to present charts, tables, metrics, and comparisons as HTML visuals with the injected kit.

## Consequences

- Visuals persist, restore, stream, and sync through existing item events with no second store. Remote and mobile clients get the same cards.
- The visual kit CSS and small graph runtime script are local, so no new runtime dependency or network access is needed.
- Arc Mobile keeps a copy of the shared Agents UI and tool server behavior in the separate `arc-mobile` repository.
