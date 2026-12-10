# Arc

### THIS PROJECT IS VIBE CODED

Arc is a desktop workspace for web development. It puts your project files, code editor, terminal, browser preview, GitHub tools, and plugin/theme builder in one window.

## What you can do

- Open a project folder and browse, search, create, rename, move, copy, or delete its files.
- Edit JavaScript, TypeScript, JSX, TSX, HTML, CSS, SCSS, PHP, JSON, and Markdown with syntax highlighting. Preview images with zoom and pan.
- Work across multiple tabs and nested editor splits. Drag tabs between panes or drag a tab to a pane edge to create a split.
- Open terminal tabs in your project folder.
- Preview a dev server or workspace files in a web preview tab. Sites that refuse framing open in your browser.
- Use the GitHub panel to create or connect a repository, change branches, stage and commit files, and pull or push changes.
- Open the Issues tab to browse open issues across your repositories, filter by repository, and start an Agents chat from an issue.
- Adjust editor, terminal, and interface settings. Choose a built-in theme, create a custom theme, or use transparency and an app background image.
- Import JavaScript plugins from ZIP archives or browse the community marketplace at [github.com/TibeDev/arc-marketplace](https://github.com/TibeDev/arc-marketplace).
- Build a plugin or theme with the Build tab wizard, which can launch a local AI agent or produce a prompt for any chat AI.
- Chat with OpenCode in the Agents workspace, with project trust, saved transcripts, approvals, and questions.
- Update from signed GitHub releases, on the Stable or Beta channel.

## Install on Omarchy

From the project folder, pass the downloaded or locally built AppImage to the installer:

```sh
./install-appimage.sh /path/to/Arc.AppImage
```

The script works with only the AppImage and this script. It copies Arc to `~/Applications/Arc.AppImage`, creates a launcher entry under `$XDG_DATA_HOME` (or `~/.local/share`), and needs no `sudo`. Search for Arc in the app launcher.

Installed AppImages update automatically. Arc checks for signed releases, replaces `~/Applications/Arc.AppImage` in place, and restarts. Choose Stable or Beta under **Settings → Updates**.

## Working in a project

Open a folder with `Ctrl+K`, then `Ctrl+O`. Use the file browser to open or manage files. Save with `Ctrl+S`; supported files can be formatted with Prettier on save or with `Alt+Shift+F`.

Open a terminal with `Ctrl+T`. Open a web preview with `Ctrl+Alt+P`, then enter a dev server URL such as `http://localhost:5173` or serve workspace files. Sites that refuse framing must open in your browser.

The GitHub panel needs Git and GitHub CLI (`gh`). Open the panel, sign in, then stage and commit changes or sync with a remote. The Issues tab uses the same GitHub CLI sign-in.

## Shortcuts

| Shortcut                    | Action                                  |
| --------------------------- | --------------------------------------- |
| `Ctrl+K`, then `Ctrl+O`     | Open a project folder                   |
| `Ctrl+N` / `Ctrl+Shift+N`   | Create a file / folder                  |
| `Ctrl+T`                    | Open a terminal                         |
| `Ctrl+Alt+P`                | Open a web preview                      |
| `Ctrl+Shift+P`              | Open the command palette                |
| `Ctrl+Shift+A`              | Toggle the Agents workspace             |
| `Ctrl+\\` / `Ctrl+Shift+\\` | Split editor vertically / horizontally  |
| `Ctrl+B`                    | Show or hide the file browser           |
| `Ctrl+Tab`                  | Switch to the next tab or pane          |
| `Ctrl+S` / `Ctrl+W`         | Save / save and close the active editor |
| `Ctrl+,`                    | Open Settings                           |
| `Ctrl+=` / `Ctrl+-` / `Ctrl+0` | Zoom app, or editor font size in code |
| `F2` / `Delete`             | Rename / delete the selected item       |
| `Alt+Shift+F`               | Format the active file                  |

On macOS, replace `Ctrl` with `Command`. `Alt+Shift+F` uses `Option+Shift+F`.

## Agents

Press `Ctrl+Shift+A` to open Agents. Add a project, grant trust, choose a provider, then start a chat. Arc supports OpenCode, Codex, Claude, Cursor, Grok, Antigravity, Muse Code, and Pi behind one workspace. OpenCode runs a loopback `opencode serve` process and pins 1.19.5 or newer 1.x. Codex runs `codex app-server` over stdio and needs a logged-in Codex CLI. The remaining providers run over the Agent Client Protocol and need the provider's own logged-in CLI (the `npx` fallbacks also need Node): Claude uses `claude-agent-acp` (fallback `npx @agentclientprotocol/claude-agent-acp`), Cursor uses `cursor-agent acp`, Grok uses `grok agent stdio` (fallback `npx @xai-official/grok agent stdio`), Antigravity uses `agy acp`, Muse Code uses `muse acp` with `MUSE_EXPERIMENTAL_ACP=on`, and Pi uses `npx pi-acp`. FreePi (`free-pi-cli`) and Freebuff (`freebuff`) are terminal providers: they have no machine protocol, so a chat using one runs the real CLI in a terminal inside the conversation pane, with no Arc transcript, approvals, notifications, or remote access. Reopening the chat after a restart passes `--continue`. Log in with each provider's CLI before starting it in Arc. Arc does not install or upgrade providers. In Git projects, the first chat uses the project folder and later chats run in separate detached worktrees under Arc app data; use the branch icon on a chat to open its worktree in the editor.

On Windows, Arc finds providers installed with npm, pnpm, bun, scoop, winget, or the vendor install scripts without extra setup, including installs made while Arc is running. If a provider lives somewhere else, set its binary path on the provider instance.

Project trust is consent, not a sandbox: providers run commands with your OS user permissions. The default permission mode is Supervised, using each provider's native approval rules. Chats and transcripts stay in Arc app data; skills and MCP configuration stay provider-native. Conversations never move between providers; use a new chat to switch. Only one provider process runs at a time, and chats can be archived.

## Background and notifications

Closing the Arc window hides it to the system tray. Agents, provider processes, and the remote server keep running. Click the tray icon or choose **Show Arc** to restore the window, and choose **Quit Arc** to stop everything. Closing with unsaved files still asks before hiding. Starting Arc again while it is hidden focuses the existing window instead of opening a second process. Turn this off with **Settings → Notifications → Keep Arc running in the tray**.

When a main chat finishes or fails, Arc sends a system notification unless you are focused on that chat. Stopped chats and subagents do not notify. The remote site can also use browser push over HTTPS (Tailscale Serve or another TLS proxy): enable it in the remote Settings screen and allow notifications in the browser. Android push requires the mobile app plus a Firebase Cloud Messaging service-account JSON imported in desktop **Settings → Notifications → Android push**. That server credential is different from the mobile app's `google-services.json`.

## Remote Development

Open **Settings → Remote** to serve a browser UI from the running Arc process. Enable the server and Arc shows one access link plus a QR code. If ufw or firewalld is active, Arc asks for system permission and opens the port automatically; you can repeat this later with **Allow through firewall**. The link stays the same across restarts and can be copied at any time. New devices can pair with it for 7 days; after that, use **Reset link** to pair another device. First visit exchanges the link token for a 30-day session cookie, and Arc keeps at most 20 paired devices. The remote UI has read-only Files for the folder currently open in the desktop editor, the Issues panel, and the full Agents workspace. Closing the remote tab does not stop the provider.

By default the server listens only on this computer and, when **Show Tailscale link** is on, on your Tailscale addresses. Turn on **Settings → Remote → Allow home network access** to listen on every interface. If Tailscale is running, Settings also shows a Tailscale link that works anywhere on your tailnet. For a public HTTPS route, set `publicHost` in `remote.json` to the proxy hostname (for example a Tailscale Serve name).

Treat the access link like a password. Anyone with it can read the current workspace and control agents that run commands as your OS user. Use **Reset link** if it leaks; this revokes every device. Do not port-forward Arc to the public internet.

Dictation in the remote Agents composer uses the speech model installed in Arc on the desktop. Turn on **Settings → Agents → Speech to text** and install a model there; the remote site and Arc Mobile then show the mic. Audio is sent to the desktop over the remote connection, transcribed there, and never stored. The remote site can show text after you stop or, with a live model, while you speak (choose this in the remote Settings screen). Arc Mobile transcribes after you stop. Browsers allow the microphone only over HTTPS, so use the Tailscale HTTPS link.

Home network access uses plain HTTP. Anyone on the network who sees the link can control agents on this computer, and the session cookie cannot be marked `Secure`. Use Tailscale, ideally with Tailscale HTTPS, or a trusted network.

## Plugins, themes, and AI builds

Arc provides HTML-tag and PHP completion. Prettier formatting supports HTML, SVG, Vue, CSS, SCSS, JavaScript, TypeScript, JSON, Markdown, and YAML.

Import a plugin from **Plugins → Import plugin ZIP**. The ZIP must contain `plugin.json` and a self-contained `main.js`, either at its root or inside one folder. Arc rejects an import when either file is missing. Plugins can be enabled, disabled, and uninstalled, and can access Arc and workspace APIs, so install them only from sources you trust. See [`PLUGIN_API.md`](PLUGIN_API.md) for the API.

The **Build** tab walks you through a plugin or theme brief, then opens an Agents chat in `~/Arc Builds` with the instructions ready to send, or exports a prompt for a free chat AI. Themes can also be created and edited in Theme Maker.

## Credits

Interface type: Allo by Josh Puckett, SIL Open Font License 1.1. <https://github.com/joshpuckett/allo> and <https://allo.joshpuckett.me>. See [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md).
