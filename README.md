<p align="center">
  <img src="src-tauri/icons/icon.png" width="96" height="96" alt="Arc app icon">
</p>

<h1 align="center">Arc</h1>

<p align="center">A desktop workspace for all kinds of development.</p>

<p align="center">
  <a href="PLUGIN_API.md">Plugin API</a> ·
  <a href="ARC_AGENT_KIT.md">Agent Kit</a> ·
  <a href="https://github.com/TibeDev/arc-marketplace">Marketplace</a>
</p>

<p align="center">
  <img src="docs/design/screens/agents-modern-wide.png" width="100%" alt="Arc Agents workspace">
</p>

Files, editor, terminal, browser, GitHub, and AI agents in one window. Works with any codebase; basic web development is supported best.

## What you get

- **Files and editor.** Browse, search, and manage project files. Syntax highlighting, image preview with zoom and pan, and Prettier formatting.
- **Tabs and splits.** Drag tabs between panes, or to a pane edge to create a split.
- **Terminal and browser.** Open terminals in the project folder and preview dev servers in native browser tabs.
- **Run and debug.** Press Run to run the active JavaScript or TypeScript file in a terminal at the bottom. Debug with breakpoints, call stack, variables, and a Debug Console for Node.js and TypeScript files, or plugin DAP adapters and `.arc/launch.json` configurations.
- **Git and GitHub.** Create or connect a repo, stage, commit, pull, and push. Browse Issues and start a chat from one.
- **Agents.** Run OpenCode, Codex, Claude, Cursor, Grok, Antigravity, Muse Code, Pi, FreePi, and Freebuff in one workspace.
- **Plugins and themes.** Import plugin ZIPs, browse the community marketplace, or build a plugin or theme with the Build tab.
- **Appearance.** Built-in themes, Theme Maker, and a background image.
- **Updates.** Signed GitHub releases on Stable or Beta.

## Screenshots

| GitHub | Settings |
| --- | --- |
| ![GitHub](docs/design/screens/github-modern-wide.png) | ![Settings](docs/design/screens/settings-modern-wide.png) |
| **Plugins** | **Build** |
| ![Plugins](docs/design/screens/plugins-modern-wide.png) | ![Build](docs/design/screens/build-modern-wide.png) |

## Install

### Omarchy

Pass a downloaded or locally built AppImage to the installer:

```sh
./install-appimage.sh /path/to/Arc.AppImage
```

The script copies Arc to `~/Applications/Arc.AppImage` and adds a launcher entry. No `sudo` needed.

Installed AppImages update automatically. Pick Stable or Beta under **Settings → Updates**.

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
- **Worktrees:** first chat uses the project folder; later chats use detached worktrees under Arc app data. Open a worktree from the chat's branch icon.
- **Trust:** consent, not a sandbox. Providers run with your OS user permissions. Default mode is Supervised with native approval rules.
- **Data:** chats and transcripts stay in Arc app data. Skills and MCP config stay provider-native. One provider process runs at a time.
- **Visual replies:** protocol providers get a built-in `arc_preview` tool server with `render_html(title?, html)` for self-contained HTML visuals. Terminal providers and plain chat replies can use a ` ```html render ` fence; plain ` ```html ` blocks stay code. Arc injects a small theme-aware visual kit (`.arc-card`, `.arc-grid`, `.arc-stat`, `.arc-table`, `.arc-badge`, `.arc-callout`, `.arc-progress`, `.arc-bars`, `.arc-graph`, `.arc-gauge`, and helpers) and the active theme CSS variables into every visual iframe. `.arc-graph` auto-renders line or area graphs and `.arc-gauge` renders radial arc gauges from data attributes. Multiple visual outputs produced together collapse into one card with a version dropdown, and visuals fit their content height. Settings → Agents → Replies has **Use HTML renders for data** to tell agents to present charts, tables, metrics, and comparisons as HTML visuals.

## Remote Development

Open **Settings → Remote** and enable the server. Arc shows one access link and a QR code.

- Pair new devices for 7 days; use **Reset link** to pair another. Up to 20 devices.
- Remote UI: read-only Files for the open desktop folder, Issues, and Agents. Agent visual replies render in the shared Agents UI.
- Works on the local machine and Tailscale. Enable **Allow home network access** for LAN.
- For a public HTTPS route, set `publicHost` in `remote.json`. Dictation needs the HTTPS link.
- Treat the link like a password. Anyone with it can read the workspace and control agents. Do not port-forward Arc to the public internet.

## Plugins, themes, and builds

- Import a ZIP from **Plugins → Import plugin ZIP**. It needs `plugin.json` and a self-contained `main.js`. Plugins can access Arc and workspace APIs, so install only from trusted sources. See [`PLUGIN_API.md`](PLUGIN_API.md).
- Create and edit themes in Theme Maker.
- The **Build** tab turns a brief into an Agents chat in `~/Arc Builds`, or exports a prompt for any chat AI.

## Credits

Interface type: Allo by Josh Puckett, SIL Open Font License 1.1. <https://github.com/joshpuckett/allo>, <https://allo.joshpuckett.me>. See [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md).
