<p align="center">
  <img src="src-tauri/icons/icon.png" width="96" height="96" alt="Arc app icon">
</p>

<h1 align="center">Arc</h1>

<p align="center">A desktop workspace for web development.</p>

<p align="center">
  <a href="docs/PLUGIN_API.md">Plugin API</a> ·
  <a href="docs/ARC_AGENT_KIT.md">Agent Kit</a> ·
  <a href="https://github.com/TibeDev/arc-marketplace">Marketplace</a> ·
  <a href="https://github.com/TibeDev/arc-editor/releases">Releases</a>
</p>

<p align="center">
  <img src="docs/design/screens/agents-modern-wide.png" width="100%" alt="Arc Agents workspace">
</p>

Files, editor, terminal, browser, GitHub, and AI agents in one window. Works with any codebase; basic web development is supported best.

## What you get

- **Files and editor.** Browse, search, and manage project files. Monaco editing with syntax highlighting, completions, image preview, and Prettier formatting.
- **Tabs and splits.** Drag tabs between panes, or to a pane edge to create a split. Click to activate, hover to focus, and drag files to move or copy them.
- **Terminal and browser.** Embedded terminal sessions and an iframe browser preview for dev servers and workspace files.
- **Run and debug.** Run JavaScript or TypeScript files in a terminal, set breakpoints, inspect call stacks and variables, and use a Debug Console. Supports Node.js, TypeScript, `.arc/launch.json`, and plugin DAP adapters.
- **Git and GitHub.** Create or connect a repo, switch branches, stage, commit, pull, and push. Browse Issues and start an Agents chat from one.
- **Agents.** One dedicated screen for OpenCode, Codex, Claude, Cursor, Grok, Antigravity, Muse Code, Pi, FreePi, and Freebuff. Projects, chat folders, split panes, model and effort pickers, inline approvals and questions, provider usage, and visual replies.
- **Remote Development and Arc computers.** Pair phones and browsers with a link or QR code to read Files and Issues and operate Agents. Pair Arc computers to see and operate each other's chats from one Agents screen.
- **Plugins and themes.** Import plugin ZIPs, browse the community marketplace, or use the Build tab to generate a plugin, color theme, or app theme. Theme Maker edits color themes; app themes change presentation without changing colors.
- **Appearance and notifications.** Built-in app themes and color themes, background image effects, interface and code fonts, tray behavior, system notifications, and browser push.
- **Updates.** Signed GitHub releases on Stable or Nightly channels, with optional automatic checks and installs.

## Screenshots

| GitHub | Settings |
| --- | --- |
| ![GitHub](docs/design/screens/github-modern-wide.png) | ![Settings](docs/design/screens/settings-modern-wide.png) |
| **Plugins** | **Build** |
| ![Plugins](docs/design/screens/plugins-modern-wide.png) | ![Build](docs/design/screens/build-modern-wide.png) |

## Install

Download the latest installer from [GitHub Releases](https://github.com/TibeDev/arc-editor/releases).

- **Linux:** deb, rpm, or AppImage
- **Windows:** msi or exe
- **macOS:** universal dmg

Nightly builds are published as pre-releases. Installed apps update from **Settings → Updates**; pick Stable or Nightly there.

## Shortcuts

| Shortcut | Action |
| --- | --- |
| `Ctrl+K`, then `Ctrl+O` | Open a project folder |
| `Ctrl+N` / `Ctrl+Shift+N` | Create a file / folder |
| `Ctrl+T` | Open a terminal |
| `Ctrl+Alt+P` | Open a browser |
| `Ctrl+Shift+P` | Open the command palette |
| `Ctrl+Shift+A` | Toggle Editor and Agents screens |
| `Ctrl+\\` / `Ctrl+Shift+\\` | Split editor vertically / horizontally |
| `Ctrl+B` | Show or hide the file browser (Editor) or sidebar (Agents) |
| `Ctrl+Tab` | Next tab or pane |
| `Ctrl+S` / `Ctrl+W` | Save / save and close |
| `Ctrl+,` | Open Settings |
| `Ctrl+=` / `Ctrl+-` / `Ctrl+0` | Zoom app, or editor font size in code |
| `F2` / `Delete` | Rename / delete selected item |
| `Alt+Shift+F` | Format active file |
| `F5` | Debug active file or continue |
| `Shift+F5` | Stop debugging |
| `Ctrl+Shift+F5` | Restart debugging |
| `F9` | Toggle breakpoint |
| `F10` / `F11` / `Shift+F11` | Step over / step into / step out |

On macOS, use `Command` instead of `Ctrl`, and `Option+Shift+F` for formatting.

## Agents

Press `Ctrl+Shift+A`, add a project, grant trust, choose a provider, and chat.

- **Chat providers:** OpenCode, Codex, Claude, Cursor, Grok, Antigravity, Muse Code, and Pi. Log in with each provider's CLI first; Arc does not install or upgrade providers. `npx` fallbacks also need Node.
- **Terminal providers:** FreePi and Freebuff run the real CLI in a terminal inside the chat pane. No Arc transcript, approvals, notifications, or remote access.
- **Workspace:** Projects group chats and one level of folders. Working chats pin to a bottom section; chats waiting on input stay in their project with an inline prompt card. Drag chats onto the conversation to split panes.
- **Prompts:** Approvals and typed questions dock above the composer and stay in transcript history. Model and effort choices come from the selected project's owning computer.
- **Worktrees:** first chat uses the project folder; later chats use detached worktrees under Arc app data. Open a worktree from the chat's branch icon.
- **Trust:** consent, not a sandbox. Providers run with your OS user permissions. Default mode is Supervised with native approval rules.
- **Data:** chats and transcripts stay in Arc app data. Skills and MCP config stay provider-native. One provider process runs at a time.
- **Dictation:** enable Speech to text in Settings, download a local speech model, then hold or toggle the mic button or shortcut in the composer. Escape cancels; transcribed text stays in the composer until you send it.
- **Visual replies:** protocol providers get a built-in `arc_preview` tool server with `render_html(title?, html)` for self-contained HTML visuals. Terminal providers and plain chat replies can use a ` ```html render ` fence; plain ` ```html ` blocks stay code. Arc injects a theme-aware visual kit (`.arc-card`, `.arc-grid`, `.arc-stat`, `.arc-table`, `.arc-badge`, `.arc-callout`, `.arc-progress`, `.arc-bars`, `.arc-graph`, `.arc-gauge`, and helpers) and the active theme CSS variables into every visual iframe. `.arc-graph` auto-renders line or area graphs and `.arc-gauge` renders radial arc gauges from data attributes. Multiple visual outputs produced together collapse into one card with a version dropdown, and visuals fit their content height. Settings → Agents → Replies has **Use HTML renders for data** to tell agents to present charts, tables, metrics, and comparisons as HTML visuals.

## Remote Development

Open **Settings → Remote** and enable the server. Arc shows one access link and a QR code.

- Pair new devices for 7 days; use **Reset link** to pair another. Up to 20 devices.
- Remote UI: read-only Files for the open desktop folder, Issues, and Agents. Agent visual replies and dictation use the host's settings and speech model.
- Works on the local machine and Tailscale. Enable **Allow home network access** for LAN. Browser push notifications are available for paired devices.
- For a public HTTPS route, set `publicHost` in `remote.json`.
- **Arc computers:** pair another Arc computer under **Computers** in Remote settings. Its projects and chats appear in Agents, and actions route to the computer that owns the chat. Peer links use LAN or Tailscale and stay direct.
- Treat the link like a password. Anyone with it can read the workspace and control agents. Do not port-forward Arc to the public internet.

## Plugins, themes, and builds

- Import a ZIP from **Plugins → Import plugin ZIP**. It needs `plugin.json` and a self-contained `main.js`. Plugins can access Arc and workspace APIs, so install only from trusted sources. See [`docs/PLUGIN_API.md`](docs/PLUGIN_API.md).
- Browse the community marketplace in **Plugins → Marketplace**. The registry lives in [TibeDev/arc-marketplace](https://github.com/TibeDev/arc-marketplace).
- Create and edit color themes in Theme Maker. App themes change presentation only and never change colors.
- The **Build** tab turns a brief into an Agents chat in `~/Arc Builds` for a plugin, color theme, or app theme, or exports a prompt for any chat AI. See [`docs/ARC_AGENT_KIT.md`](docs/ARC_AGENT_KIT.md).

## Credits

Interface type: Allo by Josh Puckett, SIL Open Font License 1.1. <https://github.com/joshpuckett/allo>, <https://allo.joshpuckett.me>. See [`docs/THIRD_PARTY_NOTICES.md`](docs/THIRD_PARTY_NOTICES.md).
