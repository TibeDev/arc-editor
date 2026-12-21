export const DEFAULT_RELAY_URL = "http://127.0.0.1:8787";
export const MAX_DISCORD_MESSAGE = 2000;
export const MAX_LINKED_MESSAGES = 200;

const SECRET_TOKEN = "relayToken";
const SECRET_BOT_TOKEN = "discordBotToken";
const STORAGE_LINKS = "messageLinks";
const STORAGE_GUILD = "syncGuildId";
const DEV_PORTAL_URL = "https://discord.com/developers/applications";
const NODE_DOWNLOAD_URL = "https://nodejs.org/en/download";
const TERMINAL_RUN_STATUSES = new Set(["completed", "failed", "stopped"]);
const RELAY_LOG_LIMIT = 14;

export function chunkText(text, limit = MAX_DISCORD_MESSAGE) {
  let rest = String(text ?? "").replaceAll("\r\n", "\n").trim();
  const chunks = [];
  while (rest.length > limit) {
    let cut = rest.lastIndexOf("\n", limit);
    if (cut <= 0) cut = rest.lastIndexOf(" ", limit);
    if (cut <= 0) cut = limit;
    const head = rest.slice(0, cut).trimEnd();
    if (head) chunks.push(head);
    rest = rest.slice(cut).trimStart();
  }
  if (rest) chunks.push(rest);
  return chunks;
}

export function rememberMessageLink(links, messageId, threadId, limit = MAX_LINKED_MESSAGES) {
  const list = Array.isArray(links) ? links.filter((entry) => Array.isArray(entry) && entry.length === 2) : [];
  if (!messageId || !threadId) return list.slice(-limit);
  const next = list.filter(([id]) => id !== messageId);
  next.push([messageId, threadId]);
  return next.slice(-limit);
}

export function deriveChatTitle(text) {
  const line = String(text ?? "").split("\n").map((part) => part.trim()).find(Boolean) ?? "";
  const clean = line.replaceAll(/\s+/g, " ").trim();
  if (!clean) return "Discord chat";
  if (clean.length <= 60) return clean;
  return `${clean.slice(0, 57).trimEnd()}...`;
}

export function chatTitleFromChannelName(name) {
  const value = String(name ?? "").replaceAll(/[-_]+/g, " ").replaceAll(/\s+/g, " ").trim();
  if (!value) return "Discord chat";
  return value.charAt(0).toUpperCase() + value.slice(1);
}

export function buildStatusText({ paired, connected, chatTitle, linkedCount, runningCount, relayUrl, user }) {
  const state = paired && connected ? "connected" : paired ? "offline" : "not paired";
  const lines = [
    `Discord: ${state}${user?.username ? ` as ${user.username}` : ""}`,
    `Chat: ${chatTitle || "none"}`,
    `Linked chats: ${linkedCount}${runningCount ? `, ${runningCount} running` : ""}`,
  ];
  if (!paired) lines.push(`Relay: ${relayUrl}`);
  return lines.join("\n");
}

function normalizeRelayUrl(raw) {
  let value = String(raw ?? "").trim();
  if (!value) return DEFAULT_RELAY_URL;
  if (!/^https?:\/\//i.test(value)) value = `http://${value}`;
  return value.replace(/\/+$/, "");
}

function errorMessage(error) {
  if (error instanceof Error && error.message) return error.message;
  return String(error ?? "Unknown error");
}

function formatExpiry(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "soon";
  return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function isLocalRelay(url) {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" || ["localhost", "127.0.0.1", "[::1]", "::1"].includes(parsed.hostname);
  } catch {
    return false;
  }
}

export function localRelayConfig(rawUrl) {
  try {
    const parsed = new URL(normalizeRelayUrl(rawUrl));
    if (parsed.protocol !== "http:") return null;
    if (!["localhost", "127.0.0.1", "[::1]", "::1"].includes(parsed.hostname)) return null;
    const host = parsed.hostname === "[::1]" || parsed.hostname === "::1" ? "::1" : "127.0.0.1";
    return { host, port: Number(parsed.port || 80), url: parsed.origin };
  } catch {
    return null;
  }
}

function element(tag, className = "", text = "") {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

function relayStateRow(text, tone = "") {
  const row = element("div", `discord-state${tone ? ` discord-state--${tone}` : ""}`);
  row.append(element("span", "discord-state-dot"));
  row.append(element("span", "discord-state-text", text));
  return row;
}

function button(label, action, modifiers = "action-button--secondary action-button--sm", extra = {}) {
  const element = document.createElement("button");
  element.type = "button";
  element.className = `action-button ${modifiers}`;
  element.dataset.action = action;
  element.textContent = label;
  for (const [key, value] of Object.entries(extra)) {
    if (key === "threadId") element.dataset.threadId = value;
    else if (key === "title") element.title = value;
    else if (key === "disabled") element.disabled = Boolean(value);
  }
  return element;
}

function responseIds(data) {
  if (Array.isArray(data?.messageIds)) return data.messageIds.filter((id) => typeof id === "string");
  if (typeof data?.messageId === "string") return [data.messageId];
  return [];
}

const PANEL_CSS = `
.discord-panel { width: 100%; padding: var(--space-lg) var(--space-xl); color: var(--app-text); font-family: var(--font-ui); font-size: var(--font-md); }
.discord-shell { display: grid; grid-template-columns: 190px minmax(0, 780px); gap: var(--space-xl); justify-content: center; align-items: start; max-width: 1040px; margin: 0 auto; }
.discord-nav { display: flex; flex-direction: column; gap: var(--space-xs); position: sticky; top: 0; padding-top: var(--space-xs); }
.discord-nav-brand { padding: var(--space-sm) var(--space-md) var(--space-md); }
.discord-nav-title { font-size: var(--font-lg); font-weight: 600; }
.discord-nav-subtitle { margin-top: 2px; color: var(--app-muted); font-size: var(--font-sm); }
.discord-tab { display: flex; flex-direction: column; align-items: flex-start; gap: 2px; width: 100%; border: 1px solid transparent; border-radius: var(--radius-lg); background: transparent; color: var(--app-secondary); padding: var(--space-sm) var(--space-md); text-align: left; cursor: pointer; font-family: inherit; }
.discord-tab:hover { background: var(--app-hover); color: var(--app-text); }
.discord-tab--active { background: var(--app-selected); border-color: var(--app-border); color: var(--app-text); }
.discord-tab-label { font-size: var(--font-md); font-weight: 600; }
.discord-tab-hint { font-size: var(--font-xs); color: var(--app-muted); }
.discord-content { display: flex; flex-direction: column; gap: var(--space-lg); min-width: 0; }
.discord-settings { display: flex; flex-direction: column; gap: var(--space-lg); }
.discord-setting { display: flex; align-items: center; justify-content: space-between; gap: var(--space-lg); }
.discord-setting-title { font-size: var(--font-md); font-weight: 600; color: var(--app-text); }
.discord-switch { position: relative; display: inline-flex; align-items: center; flex: 0 0 auto; cursor: pointer; }
.discord-switch input { position: absolute; opacity: 0; width: 1px; height: 1px; }
.discord-switch-track { position: relative; width: 36px; height: 20px; border-radius: var(--radius-pill); background: var(--app-raised); border: 1px solid var(--app-border); transition: background var(--motion-fast) ease, border-color var(--motion-fast) ease; }
.discord-switch-track::after { content: ""; position: absolute; top: 2px; left: 2px; width: 14px; height: 14px; border-radius: 50%; background: var(--app-muted); transition: transform var(--motion-fast) ease, background var(--motion-fast) ease; }
.discord-switch input:checked + .discord-switch-track { background: var(--app-accent); border-color: var(--app-accent); }
.discord-switch input:checked + .discord-switch-track::after { transform: translateX(16px); background: var(--app-accent-text); }
.discord-switch input:focus-visible + .discord-switch-track { outline: 2px solid var(--app-focus-ring); outline-offset: 2px; }
@media (max-width: 700px) { .discord-panel { padding: var(--space-md); } .discord-shell { grid-template-columns: 1fr; max-width: 760px; } .discord-nav { position: static; flex-direction: row; flex-wrap: wrap; } .discord-nav-brand { display: none; } .discord-tab { width: auto; flex: 1 1 120px; } .discord-tab-hint { display: none; } }
.discord-panel [hidden] { display: none !important; }
.discord-header { display: flex; align-items: flex-start; justify-content: space-between; gap: var(--space-lg); }
.discord-header-actions { display: flex; align-items: center; gap: var(--space-sm); flex-wrap: wrap; justify-content: flex-end; }
.discord-title { margin: 0; font-size: var(--font-xl); font-weight: 600; }
.discord-subtitle { margin: var(--space-xs) 0 0; color: var(--app-secondary); font-size: var(--font-md); }
.discord-status { border: 1px solid var(--app-border); border-radius: var(--radius-pill); padding: 2px var(--space-sm); font-size: var(--font-sm); color: var(--app-secondary); white-space: nowrap; }
.discord-status--on { border-color: var(--app-success); color: var(--app-success); }
.discord-status--wait { border-color: var(--app-warning); color: var(--app-warning); }
.discord-status--off { border-color: var(--app-error); color: var(--app-error); }
.discord-card { background: var(--app-surface); border: 1px solid var(--app-border); border-radius: var(--radius-xl); padding: var(--space-lg); display: flex; flex-direction: column; gap: var(--space-md); }
.discord-section-head { display: flex; align-items: center; justify-content: space-between; gap: var(--space-md); }
.discord-section-title { margin: 0; font-size: var(--font-lg); font-weight: 600; }
.discord-label { font-size: var(--font-sm); color: var(--app-secondary); }
.discord-inline { display: flex; align-items: center; gap: var(--space-sm); flex-wrap: wrap; }
.discord-input { flex: 1 1 240px; min-width: 0; background: var(--app-input); border: 1px solid var(--app-border); border-radius: var(--radius-lg); color: var(--app-text); font-family: var(--font-code); font-size: var(--font-md); padding: 6px var(--space-md); }
.discord-input:focus { border-color: var(--app-focus-ring); outline: none; }
.discord-select { flex: 1 1 240px; min-width: 0; appearance: none; -webkit-appearance: none; background-color: var(--app-input); background-image: linear-gradient(45deg, transparent 50%, var(--app-muted) 50%), linear-gradient(135deg, var(--app-muted) 50%, transparent 50%); background-position: calc(100% - 16px) 50%, calc(100% - 11px) 50%; background-size: 5px 5px, 5px 5px; background-repeat: no-repeat; border: 1px solid var(--app-border); border-radius: var(--radius-lg); color: var(--app-text); font-family: var(--font-ui); font-size: var(--font-md); padding: 6px 32px 6px var(--space-md); cursor: pointer; }
.discord-select:hover { border-color: var(--app-muted); }
.discord-select:focus { border-color: var(--app-focus-ring); outline: none; }
.discord-select option { background: var(--app-surface); color: var(--app-text); }
.discord-settings-relay { display: flex; flex-direction: column; gap: var(--space-lg); }
.discord-note { margin: 0; color: var(--app-muted); font-size: var(--font-sm); line-height: var(--leading-normal); }
.discord-warning { margin: 0; color: var(--app-warning); font-size: var(--font-sm); }
.discord-code { display: inline-flex; align-items: center; gap: var(--space-sm); align-self: flex-start; background: var(--app-raised); border: 1px solid var(--app-border); border-radius: var(--radius-lg); padding: var(--space-sm) var(--space-md); font-family: var(--font-code); font-size: var(--font-lg); color: var(--app-text); user-select: all; }
.discord-actions { display: flex; align-items: center; gap: var(--space-sm); flex-wrap: wrap; }
.discord-active { display: flex; align-items: center; justify-content: space-between; gap: var(--space-md); padding: var(--space-sm) var(--space-md); background: var(--app-raised); border: 1px solid var(--app-border); border-radius: var(--radius-lg); }
.discord-active-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 500; }
.discord-list { display: flex; flex-direction: column; gap: var(--space-sm); }
.discord-chat { display: flex; align-items: center; justify-content: space-between; gap: var(--space-md); padding: var(--space-sm) var(--space-md); border: 1px solid var(--app-border); border-radius: var(--radius-lg); background: var(--app-canvas); }
.discord-chat-main { display: flex; align-items: center; gap: var(--space-sm); min-width: 0; flex: 1; }
.discord-chat-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.discord-badge { border-radius: var(--radius-pill); background: var(--app-raised); border: 1px solid var(--app-border); padding: 1px var(--space-sm); color: var(--app-secondary); font-size: var(--font-xs); white-space: nowrap; }
.discord-badge--run { border-color: var(--app-accent); color: var(--app-accent); }
.discord-error { margin: 0; color: var(--app-error); font-size: var(--font-sm); white-space: pre-wrap; }
.discord-empty { margin: 0; color: var(--app-muted); font-size: var(--font-sm); }
.discord-setup, .discord-main { display: flex; flex-direction: column; gap: var(--space-lg); }
.discord-intro { margin: 0; color: var(--app-secondary); font-size: var(--font-md); line-height: var(--leading-normal); }
.discord-step-head { display: flex; align-items: center; gap: var(--space-md); }
.discord-step-number { display: inline-flex; align-items: center; justify-content: center; width: 22px; height: 22px; flex: 0 0 22px; border-radius: var(--radius-pill); background: var(--app-raised); border: 1px solid var(--app-border); color: var(--app-secondary); font-size: var(--font-sm); font-weight: 600; }
.discord-step--done .discord-step-number { border-color: var(--app-success); color: var(--app-success); }
.discord-step-title { margin: 0; font-size: var(--font-lg); font-weight: 600; }
.discord-step-body { display: flex; flex-direction: column; gap: var(--space-md); }
.discord-steps { margin: 0; padding-left: 20px; display: flex; flex-direction: column; gap: var(--space-xs); color: var(--app-secondary); font-size: var(--font-md); line-height: var(--leading-normal); }
.discord-steps strong { color: var(--app-text); font-weight: 600; }
.discord-field { display: flex; flex-direction: column; gap: var(--space-xs); }
.discord-token-row { display: flex; align-items: center; gap: var(--space-sm); flex-wrap: wrap; }
.discord-token-row .discord-input { flex: 1 1 280px; }
.discord-log { margin: 0; padding: var(--space-sm) var(--space-md); max-height: 180px; overflow: auto; background: var(--app-canvas); border: 1px solid var(--app-border); border-radius: var(--radius-lg); color: var(--app-secondary); font-family: var(--font-code); font-size: var(--font-sm); line-height: var(--leading-normal); white-space: pre-wrap; }
.discord-state { display: flex; align-items: center; gap: var(--space-sm); flex-wrap: wrap; padding: var(--space-sm) var(--space-md); background: var(--app-raised); border: 1px solid var(--app-border); border-radius: var(--radius-lg); }
.discord-state--on { border-color: var(--app-success); }
.discord-state--off { border-color: var(--app-error); }
.discord-state-dot { width: 8px; height: 8px; border-radius: 50%; background: var(--app-muted); flex: 0 0 8px; }
.discord-state--on .discord-state-dot { background: var(--app-success); }
.discord-state--off .discord-state-dot { background: var(--app-error); }
.discord-state-text { flex: 1; min-width: 0; color: var(--app-secondary); font-size: var(--font-sm); }
.discord-advanced { display: block; }
.discord-advanced > summary { cursor: pointer; color: var(--app-secondary); font-size: var(--font-sm); user-select: none; }
.discord-advanced[open] > summary { margin-bottom: var(--space-md); }
.discord-advanced-body { display: flex; flex-direction: column; gap: var(--space-sm); }
.discord-ok { color: var(--app-success); }
.discord-help { margin: 0; padding-left: 20px; display: flex; flex-direction: column; gap: var(--space-xs); color: var(--app-secondary); font-size: var(--font-sm); line-height: var(--leading-normal); }
.discord-help code, .discord-steps code { font-family: var(--font-code); color: var(--app-text); }
`;

export async function activate(api) {
  const state = {
    relayUrl: normalizeRelayUrl(api.configuration.get("relayUrl", DEFAULT_RELAY_URL)),
    token: null,
    botToken: null,
    tokenNotice: "",
    paired: false,
    connected: false,
    pairing: null,
    discordUser: null,
    chats: [],
    confirmDeleteId: null,
    linkMap: [],
    subscriptions: new Map(),
    running: new Set(),
    runBuffers: new Map(),
    runReplyTargets: new Map(),
    approvalSeen: new Set(),
    questionSeen: new Set(),
    threadTitles: new Map(),
    serverGuilds: [],
    selectedGuildId: api.storage.get(STORAGE_GUILD, "") || "",
    sync: { guildId: "", categoryId: "", links: [] },
    channelByThread: new Map(),
    threadByChannel: new Map(),
    syncedTitles: new Map(),
    syncInFlight: new Set(),
    guildsLoading: false,
    syncBusy: false,
    syncTimer: null,
    syncPolling: false,
    pendingDiscordSends: new Map(),
    userItemsSeen: new Set(),
    stream: null,
    reconnectTimer: null,
    reconnectAttempts: 0,
    disposed: false,
    lastError: "",
    activeTab: "setup",
    autoStartRelay: Boolean(api.configuration.get("autoStartRelay", false)),
    relayReachable: false,
    relayHealth: "unknown",
    relayProcess: null,
    relayStarting: false,
    relayStopping: false,
    relayLog: [],
    relayPartial: "",
    nodeChecked: false,
    nodePath: null,
    nodeVersion: "",
    nodeReady: false,
  };
  const panel = {
    mounted: false,
    root: null,
    title: null,
    subtitle: null,
    statusPill: null,
    setup: null,
    main: null,
    settings: null,
    settingsRelay: null,
    autoStartInput: null,
    tokenInput: null,
    tokenNotice: null,
    step2: null,
    step3: null,
    step2Head: null,
    step3Head: null,
    relayInput: null,
    warning: null,
    chats: null,
    serverSync: null,
    error: null,
    tokenVisible: false,
    healthTimer: null,
  };

  const savedLinks = api.storage.get(STORAGE_LINKS, []);
  if (Array.isArray(savedLinks)) {
    state.linkMap = savedLinks
      .filter((entry) => Array.isArray(entry) && entry.length === 2 && typeof entry[0] === "string" && typeof entry[1] === "string")
      .slice(-MAX_LINKED_MESSAGES);
  }

  const persistLinks = () => {
    state.linkMap = state.linkMap.slice(-MAX_LINKED_MESSAGES);
    api.storage.set(STORAGE_LINKS, state.linkMap);
  };

  const setError = (message) => {
    state.lastError = message || "";
    render();
  };

  const openExternal = (url) => api.invoke("open_external_url", { url });

  const runNotify = (task, prefix) => {
    void (async () => {
      try {
        await task();
      } catch (error) {
        setError(`${prefix}: ${errorMessage(error)}`);
      }
    })();
  };

  const relayRequest = async (path, { method = "GET", token = state.token, body, timeoutMs = 12000 } = {}) => {
    const headers = {};
    if (body !== undefined) headers["content-type"] = "application/json";
    if (token) headers.authorization = `Bearer ${token}`;
    const response = await api.net.fetch(`${state.relayUrl}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      timeoutMs,
    });
    const text = await response.text();
    let data = null;
    if (text) {
      try {
        data = JSON.parse(text);
      } catch {
        data = null;
      }
    }
    if (!response.ok) {
      const error = new Error((data && (data.error || data.message)) || `Relay returned ${response.status}.`);
      error.status = response.status;
      throw error;
    }
    return data;
  };

  const threadTitle = (threadId) => {
    if (!threadId) return "";
    const cached = state.threadTitles.get(threadId);
    if (cached) return cached;
    const chat = state.chats.find((entry) => entry.id === threadId);
    return chat?.title || "Untitled chat";
  };

  const statusLabel = () => {
    if (state.paired && state.connected) return "Connected";
    if (state.paired) return "Offline";
    if (state.pairing) return "Waiting for code";
    if (state.token) return "Connecting";
    return "Setup";
  };

  const renderStep2 = () => {
    if (!panel.step2) return;
    panel.step2.textContent = "";
    const local = localRelayConfig(state.relayUrl);
    const addNote = (text) => panel.step2.append(element("p", "discord-note", text));
    const addActions = () => {
      const row = element("div", "discord-actions");
      panel.step2.append(row);
      return row;
    };
    if (!local) {
      addNote(`This panel uses a remote relay at ${state.relayUrl}. Its operator runs the relay and keeps the Discord bot token.`);
      let tone = "";
      let text = "Relay status has not been checked yet.";
      if (state.relayHealth === "checking") text = "Checking relay...";
      else if (state.relayHealth === "online" || state.relayReachable) {
        tone = "on";
        text = "Relay is online.";
      } else if (state.relayHealth === "offline") {
        tone = "off";
        text = "Relay is not responding.";
      }
      panel.step2.append(relayStateRow(text, tone));
      const actions = addActions();
      actions.append(button("Check connection", "check-relay", "action-button--primary action-button--sm"));
      if (normalizeRelayUrl(state.relayUrl) !== DEFAULT_RELAY_URL) {
        actions.append(button("Use local relay", "use-local", "action-button--secondary action-button--sm"));
      }
      addNote(`To run the relay on this computer instead, use "Use local relay" or change the Relay URL under Relay connection settings.`);
      return;
    }
    addNote("The relay is a small helper that connects Discord to Arc. Arc can start and stop it for you on this computer.");
    if (!state.nodeChecked) {
      addNote("Checking Node.js...");
    } else if (state.nodeReady) {
      addNote(`Node.js ${state.nodeVersion || ""} found.`.replace("  ", " "));
    } else {
      const row = element("div", "discord-actions");
      row.append(element("span", "discord-warning", "Node.js 22 or newer is required to run the local relay."));
      row.append(button("Get Node.js", "open-node", "action-button--secondary action-button--sm"));
      panel.step2.append(row);
    }
    if (state.relayProcess) {
      panel.step2.append(relayStateRow(`Local relay is running at ${state.relayUrl}.`, "on"));
    } else if (state.relayStarting) {
      panel.step2.append(relayStateRow("Starting local relay...", ""));
    } else if (state.relayReachable) {
      panel.step2.append(relayStateRow(`A relay is already running at ${state.relayUrl}.`, "on"));
    } else {
      panel.step2.append(relayStateRow(state.relayHealth === "offline" ? "Relay is not running." : "Relay has not been started yet.", state.relayHealth === "offline" ? "off" : ""));
    }
    const actions = addActions();
    if (state.relayProcess) {
      actions.append(button("Stop relay", "stop-relay", "action-button--danger action-button--sm", { disabled: state.relayStopping }));
    } else if (!state.relayStarting && !state.relayReachable) {
      actions.append(button("Start local relay", "start-relay", "action-button--primary action-button--sm", { disabled: state.nodeChecked && !state.nodeReady }));
    }
    actions.append(button("Check connection", "check-relay", "action-button--secondary action-button--sm"));
    if (state.relayLog.length) {
      panel.step2.append(element("pre", "discord-log", state.relayLog.join("\n")));
    }
  };

  const renderStep3 = () => {
    if (!panel.step3) return;
    panel.step3.textContent = "";
    const addNote = (text, className = "discord-note") => panel.step3.append(element("p", className, text));
    const addActions = () => {
      const row = element("div", "discord-actions");
      panel.step3.append(row);
      return row;
    };
    if (state.paired && state.connected) {
      addNote(`Connected as ${state.discordUser?.username || "your Discord account"}. Arc uses your Discord server; no direct messages are needed.`);
      panel.step3.append(relayStateRow("Discord is paired with Arc and your server is linked.", "on"));
      const actions = addActions();
      actions.append(button("Back to chats", "show-panel", "action-button--primary action-button--sm"));
      actions.append(button("Unpair", "unpair", "action-button--danger action-button--sm"));
      return;
    }
    if (state.token && state.paired && !state.connected) {
      addNote("Arc is paired, but the relay is offline. Start the relay in Step 2; Arc reconnects automatically.");
      const actions = addActions();
      actions.append(button("Retry connection", "connect", "action-button--primary action-button--sm"));
      actions.append(button("Unpair", "unpair", "action-button--danger action-button--sm"));
      return;
    }
    if (state.pairing) {
      addNote("Step A: add the bot to a Discord server you own or manage. A private server works. The invite includes the channel and message permissions server sync needs.");
      const actions = addActions();
      if (state.pairing.inviteUrl) actions.append(button("Add bot to a server", "add-bot", "action-button--primary action-button--sm"));
      addNote("Step B: in Discord, open that server and any text channel where the bot can read and send messages (for example #general or a new #arc-setup channel). Send this command there:");
      const code = element("div", "discord-code");
      code.append(element("span", "", `/pair code:${state.pairing.code}`));
      panel.step3.append(code);
      addNote(`The code expires at ${formatExpiry(state.pairing.expiresAt)}. After pairing, Arc links the server, creates the Arc Chats category, and switches to your chats. No direct messages needed.`);
      const extra = addActions();
      actions.append(button("Copy command", "copy-code", "action-button--secondary action-button--sm"));
      extra.append(button("Start over", "pair", "action-button--ghost action-button--sm"));
      extra.append(button("Cancel", "unpair", "action-button--danger action-button--sm"));
      if (!state.connected || state.lastError) addNote("Waiting for the relay connection. Use Check connection in Step 2 if this lasts.");
      return;
    }
    if (state.token) {
      addNote("Arc has a saved pairing token and is trying to connect to the relay.");
      const actions = addActions();
      actions.append(button("Retry connection", "connect", "action-button--primary action-button--sm"));
      actions.append(button("Start new pairing", "pair", "action-button--secondary action-button--sm"));
      actions.append(button("Unpair", "unpair", "action-button--danger action-button--sm"));
      return;
    }
    if (!state.relayReachable) {
      addNote("Start the relay in Step 2 first. This step unlocks when the relay answers.");
      const actions = addActions();
      actions.append(button("Start pairing", "pair", "action-button--primary action-button--sm", { disabled: true }));
      actions.append(button("Check connection", "check-relay", "action-button--secondary action-button--sm"));
      return;
    }
    addNote("The relay is online. Arc creates a one-time code and an invite link for your Discord account.");
    const actions = addActions();
    actions.append(button("Start pairing", "pair", "action-button--primary action-button--sm"));
  };

  const renderServerSync = () => {
    if (!panel.serverSync) return;
    panel.serverSync.textContent = "";
    const addNote = (text) => panel.serverSync.append(element("p", "discord-note", text));
    const addActions = () => {
      const row = element("div", "discord-actions");
      panel.serverSync.append(row);
      return row;
    };
    const addGuildPicker = (buttonLabel, action) => {
      if (!state.serverGuilds.length) return;
      const row = element("div", "discord-inline");
      const select = element("select", "discord-select");
      select.setAttribute("aria-label", "Discord server");
      for (const guild of state.serverGuilds) {
        const option = document.createElement("option");
        option.value = guild.id;
        option.textContent = guild.name;
        select.append(option);
      }
      if (state.selectedGuildId) select.value = state.selectedGuildId;
      select.addEventListener("change", () => {
        state.selectedGuildId = select.value;
        api.storage.set(STORAGE_GUILD, state.selectedGuildId);
      });
      row.append(select);
      row.append(button(buttonLabel, action, "action-button--primary action-button--sm", { disabled: state.syncBusy }));
      panel.serverSync.append(row);
    };
    if (syncConfigured()) {
      const guild = state.serverGuilds.find((entry) => entry.id === state.sync.guildId);
      addNote(`Server sync is on${guild ? ` for ${guild.name}` : ""}. The bot manages the "Arc Chats" category and ${state.channelByThread.size} linked chat${state.channelByThread.size === 1 ? "" : "s"}. Messages, replies, titles, approvals, and deletions sync both ways. Deleting a mapped Discord channel deletes its Arc chat.`);
      const actions = addActions();
      actions.append(button(state.syncBusy ? "Syncing..." : "Reconcile channels", "reconcile-sync", "action-button--primary action-button--sm", { disabled: state.syncBusy }));
      actions.append(button("Refresh servers", "load-guilds", "action-button--secondary action-button--sm", { disabled: state.guildsLoading }));
      if (state.serverGuilds.length > 1) {
        addNote("Switch server: old channels stay in the old server but stop syncing; chats get new channels in the new server's Arc Chats category.");
        addGuildPicker("Switch sync server", "enable-sync");
      }
      return;
    }
    addNote("Server sync turns Discord server channels into Arc chats. Arc creates and manages a category named Arc Chats. Direct messages to the bot are not used. Messages, replies, titles, approvals, and deletions sync both ways; deleting a mapped Discord channel deletes its Arc chat. The bot needs Manage Channels and Manage Messages permissions; if sync fails, open Setup and add the bot again with the latest invite link.");
    if (state.guildsLoading) {
      addNote("Loading Discord servers...");
      return;
    }
    if (!state.serverGuilds.length) {
      addNote("The bot is not in any Discord server yet. Add it to a private server from Setup, then refresh.");
      const actions = addActions();
      actions.append(button("Refresh servers", "load-guilds", "action-button--primary action-button--sm", { disabled: state.guildsLoading }));
      return;
    }
    addGuildPicker(state.syncBusy ? "Enabling..." : "Enable server sync", "enable-sync");
    addActions().append(button("Refresh servers", "load-guilds", "action-button--secondary action-button--sm", { disabled: state.guildsLoading }));
  };

  const renderSettings = () => {
    if (!panel.settingsRelay) return;
    panel.settingsRelay.textContent = "";
    const local = localRelayConfig(state.relayUrl);
    if (!local) {
      panel.settingsRelay.append(element("p", "discord-note", `This panel uses a remote relay at ${state.relayUrl}. Its operator runs the relay and keeps the bot token; Arc does not start remote relays.`));
      return;
    }
    let tone = "";
    let text = "Local relay is not running.";
    if (state.relayProcess) { tone = "on"; text = `Local relay is running at ${state.relayUrl}.`; }
    else if (state.relayStarting) text = "Starting local relay...";
    else if (state.relayReachable) { tone = "on"; text = `A relay is already running at ${state.relayUrl}.`; }
    else if (state.relayHealth === "online") { tone = "on"; text = `Relay is online at ${state.relayUrl}.`; }
    panel.settingsRelay.append(relayStateRow(text, tone));
    const actions = element("div", "discord-actions");
    if (state.relayProcess) actions.append(button("Stop relay", "stop-relay", "action-button--danger action-button--sm", { disabled: state.relayStopping }));
    else if (!state.relayStarting && !state.relayReachable) actions.append(button("Start local relay", "start-relay", "action-button--primary action-button--sm", { disabled: state.nodeChecked && !state.nodeReady }));
    actions.append(button("Check connection", "check-relay", "action-button--secondary action-button--sm"));
    panel.settingsRelay.append(actions);
    if (panel.autoStartInput) panel.autoStartInput.checked = state.autoStartRelay;
  };

  const render = () => {
    if (!panel.mounted || !panel.root) return;
    const label = statusLabel();
    panel.statusPill.textContent = label;
    const tone = label === "Connected" ? "on" : label === "Waiting for code" || label === "Connecting" ? "wait" : label === "Offline" ? "off" : "";
    panel.statusPill.className = `discord-status${tone ? ` discord-status--${tone}` : ""}`;
    const tab = ["setup", "chats", "settings"].includes(state.activeTab) ? state.activeTab : "setup";
    panel.setup.hidden = tab !== "setup";
    panel.main.hidden = tab !== "chats";
    panel.settings.hidden = tab !== "settings";
    for (const tabButton of panel.root.querySelectorAll("[data-tab]")) {
      tabButton.classList.toggle("discord-tab--active", tabButton.dataset.tab === tab);
    }
    if (panel.subtitle) {
      panel.subtitle.textContent = tab === "setup"
        ? "Set up Discord in three steps."
        : tab === "settings"
          ? "Relay connection and startup behavior."
          : "Chat with Arc Agents in your Discord server's Arc Chats channels.";
    }
    if (panel.relayInput && document.activeElement !== panel.relayInput && panel.relayInput.value !== state.relayUrl) {
      panel.relayInput.value = state.relayUrl;
    }
    panel.warning.hidden = isLocalRelay(state.relayUrl);
    panel.error.textContent = state.lastError;
    panel.error.hidden = !state.lastError;
    if (panel.tokenNotice) {
      panel.tokenNotice.textContent = state.tokenNotice;
      panel.tokenNotice.hidden = !state.tokenNotice;
    }
    renderStep2();
    renderStep3();
    renderServerSync();
    renderChats();
    renderSettings();
  };

  const renderChats = () => {
    if (!panel.chats) return;
    panel.chats.textContent = "";
    if (!state.chats.length) {
      const empty = document.createElement("p");
      empty.className = "discord-empty";
      empty.textContent = "No chats yet. Create one in Arc or send /new in a channel in your linked Discord server.";
      panel.chats.append(empty);
      return;
    }
    const list = document.createElement("div");
    list.className = "discord-list";
    for (const chat of state.chats) {
      const row = document.createElement("div");
      row.className = "discord-chat";
      const main = document.createElement("div");
      main.className = "discord-chat-main";
      const name = document.createElement("span");
      name.className = "discord-chat-name";
      name.textContent = chat.title || "Untitled chat";
      name.title = chat.title || "Untitled chat";
      main.append(name);
      if (state.channelByThread.has(chat.id)) {
        const synced = document.createElement("span");
        synced.className = "discord-badge";
        synced.textContent = "Discord";
        main.append(synced);
      }
      if (state.running.has(chat.id)) {
        const running = document.createElement("span");
        running.className = "discord-badge discord-badge--run";
        running.textContent = "Running";
        main.append(running);
      }
      row.append(main);
      const actions = document.createElement("div");
      actions.className = "discord-actions";
      if (state.confirmDeleteId === chat.id) {
        actions.append(button("Confirm delete", "delete-chat", "action-button--danger action-button--sm", { threadId: chat.id }));
        actions.append(button("Cancel", "cancel-delete", "action-button--ghost action-button--sm"));
      } else {
        actions.append(button("Open in Arc", "open-arc", "action-button--ghost action-button--sm", { threadId: chat.id }));
        actions.append(button("Delete", "delete-chat", "action-button--ghost action-button--sm", { threadId: chat.id }));
      }
      row.append(actions);
      list.append(row);
    }
    panel.chats.append(list);
  };

  const closeStream = () => {
    if (state.stream) {
      try {
        state.stream.close();
      } catch {
        state.stream = null;
      }
      state.stream = null;
    }
    if (state.reconnectTimer !== null) {
      api.timers.clearTimeout(state.reconnectTimer);
      state.reconnectTimer = null;
    }
  };

  const scheduleReconnect = () => {
    if (state.disposed || !state.token) return;
    if (state.reconnectTimer !== null) api.timers.clearTimeout(state.reconnectTimer);
    const delay = Math.min(30000, 1000 * 2 ** Math.min(state.reconnectAttempts, 5));
    state.reconnectAttempts += 1;
    state.reconnectTimer = api.timers.setTimeout(() => {
      state.reconnectTimer = null;
      connectStream();
    }, delay);
  };

  const forgetTokenLocally = async (message = "") => {
    state.token = null;
    state.paired = false;
    state.connected = false;
    state.pairing = null;
    state.discordUser = null;
    state.lastError = message;
    stopSyncTimer();
    clearSyncState({ clearGuilds: true });
    state.pendingDiscordSends.clear();
    state.userItemsSeen.clear();
    closeStream();
    try {
      await api.secrets.delete(SECRET_TOKEN);
    } catch {
      state.lastError = message;
    }
    render();
  };

  const postRespond = async (requestId, response) => {
    if (!state.token || !requestId) return;
    try {
      await relayRequest("/respond", { method: "POST", body: { requestId, response }, timeoutMs: 8000 });
    } catch (error) {
      if (error?.status !== 404) setError(`Relay response failed: ${errorMessage(error)}`);
    }
  };

  const refreshChats = async () => {
    try {
      const threads = await api.agents.threads();
      state.chats = (Array.isArray(threads) ? threads : [])
        .filter((thread) => !thread.archivedAt)
        .sort((a, b) => String(b.updatedAt ?? "").localeCompare(String(a.updatedAt ?? "")));
      for (const chat of state.chats) {
        if (chat.title) state.threadTitles.set(chat.id, chat.title);
      }
      render();
    } catch (error) {
      setError(`Could not load chats: ${errorMessage(error)}`);
    }
  };

  const syncConfigured = () => Boolean(state.sync.guildId && state.sync.categoryId);

  const rememberSyncLink = (threadId, channelId) => {
    if (!threadId || !channelId) return;
    const previous = state.channelByThread.get(threadId);
    if (previous && previous !== channelId) state.threadByChannel.delete(previous);
    state.channelByThread.set(threadId, channelId);
    state.threadByChannel.set(channelId, threadId);
    const existing = state.sync.links.find((link) => link?.threadId === threadId);
    if (existing) existing.channelId = channelId;
    else state.sync.links.push({ threadId, channelId, guildId: state.sync.guildId });
  };

  const applySyncLinks = (sync) => {
    state.sync = {
      guildId: typeof sync?.guildId === "string" ? sync.guildId : "",
      categoryId: typeof sync?.categoryId === "string" ? sync.categoryId : "",
      links: Array.isArray(sync?.links) ? [...sync.links] : [],
    };
    state.channelByThread.clear();
    state.threadByChannel.clear();
    state.syncedTitles.clear();
    if (state.sync.guildId) state.selectedGuildId = state.sync.guildId;
    for (const link of state.sync.links) {
      if (!link?.threadId || !link?.channelId) continue;
      state.channelByThread.set(link.threadId, link.channelId);
      state.threadByChannel.set(link.channelId, link.threadId);
      if (typeof link.title === "string" && link.title) state.syncedTitles.set(link.threadId, link.title);
    }
  };

  const clearSyncState = ({ clearGuilds = false } = {}) => {
    state.sync = { guildId: "", categoryId: "", links: [] };
    state.channelByThread.clear();
    state.threadByChannel.clear();
    state.syncedTitles.clear();
    state.syncInFlight.clear();
    if (clearGuilds) state.serverGuilds = [];
  };

  const stopSyncTimer = () => {
    if (state.syncTimer !== null) {
      api.timers.clearInterval(state.syncTimer);
      state.syncTimer = null;
    }
  };

  const startSyncTimer = () => {
    if (state.syncTimer !== null) return;
    state.syncTimer = api.timers.setInterval(() => {
      if (!state.disposed && state.paired && state.connected && syncConfigured()) void pollServerSync();
    }, 5000);
  };

  const syncThreadToDiscord = async (threadId, title, channelId = null, { cleanup = false } = {}) => {
    if (!state.token || !syncConfigured() || !threadId) return null;
    if (state.syncInFlight.has(threadId)) return null;
    state.syncInFlight.add(threadId);
    try {
      const actualTitle = title || threadTitle(threadId);
      const target = channelId || state.channelByThread.get(threadId) || null;
      const body = { threadId, title: actualTitle };
      if (target) body.channelId = target;
      if (cleanup) body.cleanup = true;
      const result = await relayRequest("/sync/channel", { method: "POST", body, timeoutMs: 15000 });
      if (result?.channelId) {
        rememberSyncLink(threadId, result.channelId);
        state.syncedTitles.set(threadId, actualTitle);
      }
      return result;
    } finally {
      state.syncInFlight.delete(threadId);
    }
  };

  const deleteChannelForThread = async (threadId) => {
    if (!threadId) return;
    const channelId = state.channelByThread.get(threadId) || null;
    state.channelByThread.delete(threadId);
    if (channelId) state.threadByChannel.delete(channelId);
    state.syncedTitles.delete(threadId);
    state.sync.links = state.sync.links.filter((link) => link?.threadId !== threadId);
    if (!state.token || !state.sync.guildId) return;
    await relayRequest("/sync/delete", { method: "POST", body: { threadId }, timeoutMs: 15000 });
  };

  const loadServerGuilds = async () => {
    if (!state.token || state.guildsLoading) return;
    state.guildsLoading = true;
    render();
    try {
      const result = await relayRequest("/guilds", { timeoutMs: 10000 });
      const guilds = Array.isArray(result?.guilds) ? result.guilds : [];
      state.serverGuilds = guilds.map((guild) => ({
        id: String(guild.id ?? ""),
        name: String(guild.name ?? "Discord server"),
      })).filter((guild) => guild.id);
      if (state.selectedGuildId && !state.serverGuilds.some((guild) => guild.id === state.selectedGuildId)) {
        state.selectedGuildId = "";
      }
      if (!state.selectedGuildId && state.serverGuilds.length) {
        state.selectedGuildId = state.serverGuilds[0].id;
      }
      if (state.selectedGuildId) api.storage.set(STORAGE_GUILD, state.selectedGuildId);
    } catch (error) {
      setError(`Could not load Discord servers: ${errorMessage(error)}`);
    } finally {
      state.guildsLoading = false;
      render();
    }
  };

  const reconcileServerSync = async ({ announce = false } = {}) => {
    if (state.disposed || !state.token || !syncConfigured()) return;
    state.syncBusy = true;
    if (announce) render();
    try {
      const threads = await api.agents.threads();
      state.chats = (Array.isArray(threads) ? threads : [])
        .filter((thread) => !thread.archivedAt)
        .sort((a, b) => String(b.updatedAt ?? "").localeCompare(String(a.updatedAt ?? "")));
      for (const chat of state.chats) {
        if (chat.title) state.threadTitles.set(chat.id, chat.title);
      }
      const ids = new Set(state.chats.map((chat) => chat.id));
      for (const link of state.sync.links) {
        if (!link?.threadId || !link.channelId || ids.has(link.threadId)) continue;
        try {
          await relayRequest("/sync/delete", { method: "POST", body: { threadId: link.threadId }, timeoutMs: 15000 });
        } catch {
          // ignore missing channel
        }
        state.channelByThread.delete(link.threadId);
        state.threadByChannel.delete(link.channelId);
        state.syncedTitles.delete(link.threadId);
        state.sync.links = state.sync.links.filter((entry) => entry !== link);
      }
      for (const chat of state.chats) {
        if (!state.subscriptions.has(chat.id)) {
          try {
            await linkThread(chat.id);
          } catch {
            continue;
          }
        }
        try {
          await syncThreadToDiscord(chat.id, chat.title, null, { cleanup: true });
        } catch (error) {
          setError(`Server sync failed: ${errorMessage(error)}`);
        }
      }
      if (announce) state.lastError = "";
      render();
    } catch (error) {
      setError(`Server sync failed: ${errorMessage(error)}`);
    } finally {
      state.syncBusy = false;
      if (panel.mounted) render();
    }
  };

  const pollServerSync = async () => {
    if (state.syncPolling || state.disposed || !state.token || !state.paired || !state.connected || !syncConfigured()) return;
    state.syncPolling = true;
    try {
      const threads = await api.agents.threads();
      const chats = (Array.isArray(threads) ? threads : [])
        .filter((thread) => !thread.archivedAt)
        .sort((a, b) => String(b.updatedAt ?? "").localeCompare(String(a.updatedAt ?? "")));
      const previousIds = new Set(state.chats.map((chat) => chat.id));
      const previousTitles = new Map(state.chats.map((chat) => [chat.id, chat.title]));
      const changed = chats.length !== state.chats.length || chats.some((chat) => previousTitles.get(chat.id) !== chat.title);
      state.chats = chats;
      for (const chat of state.chats) {
        if (chat.title) state.threadTitles.set(chat.id, chat.title);
      }
      const ids = new Set(chats.map((chat) => chat.id));
      for (const link of state.sync.links) {
        if (!link?.threadId || ids.has(link.threadId)) continue;
        await deleteChannelForThread(link.threadId);
      }
      for (const chat of chats) {
        if (!state.subscriptions.has(chat.id)) {
          try {
            await linkThread(chat.id);
          } catch {
            continue;
          }
        }
        const hasChannel = state.channelByThread.has(chat.id);
        const titleChanged = state.syncedTitles.get(chat.id) !== chat.title;
        if (!hasChannel || titleChanged) {
          try {
            await syncThreadToDiscord(chat.id, chat.title);
          } catch (error) {
            setError(`Server sync failed: ${errorMessage(error)}`);
          }
        }
      }
      for (const id of previousIds) {
        if (!ids.has(id) && state.subscriptions.has(id)) {
          // onDeleted normally handles this; keep panel list fresh if it missed.
          state.chats = state.chats.filter((chat) => chat.id !== id);
        }
      }
      if (changed && panel.mounted) render();
    } catch {
      // retry on next poll
    } finally {
      state.syncPolling = false;
    }
  };

  const deleteThreadFromDiscord = async (threadId) => {
    if (!threadId) return;
    const channelId = state.channelByThread.get(threadId) || null;
    state.channelByThread.delete(threadId);
    if (channelId) state.threadByChannel.delete(channelId);
    state.syncedTitles.delete(threadId);
    state.sync.links = state.sync.links.filter((link) => link?.threadId !== threadId);
    try {
      await api.agents.open(threadId);
      await api.agents.delete(threadId);
    } catch (error) {
      setError(`Could not delete Arc chat for removed Discord channel: ${errorMessage(error)}`);
    } finally {
      handleThreadDeleted(threadId);
    }
  };

  const enableServerSync = async (guildId) => {
    if (!guildId || !state.token) return;
    state.syncBusy = true;
    render();
    try {
      const result = await relayRequest("/sync/enable", { method: "POST", body: { guildId }, timeoutMs: 15000 });
      applySyncLinks(result?.sync);
      state.selectedGuildId = guildId;
      api.storage.set(STORAGE_GUILD, guildId);
      state.lastError = "";
      startSyncTimer();
      await reconcileServerSync({ announce: true });
    } catch (error) {
      setError(`Could not enable server sync: ${errorMessage(error)}`);
    } finally {
      state.syncBusy = false;
      if (panel.mounted) render();
    }
  };

  const ensureProject = async () => {
    const projects = await api.agents.projects();
    const trusted = (Array.isArray(projects) ? projects : []).find((project) => project.trusted);
    if (trusted) return trusted;
    let path = api.workspace;
    if (!path) {
      const folders = await api.workspaceFolders.get();
      path = folders[0]?.path ?? "";
    }
    if (!path) throw new Error("Open a workspace folder before starting a Discord chat.");
    const project = await api.agents.project(path);
    if (!project) throw new Error("The workspace is not trusted in Arc.");
    return project;
  };

  const ensureProvider = async () => {
    const providers = await api.agents.providers();
    const protocol = (Array.isArray(providers) ? providers : []).filter((provider) => provider.kind === "protocol");
    if (!protocol.length) throw new Error("Install a protocol agent provider in Arc first.");
    let status = null;
    try {
      status = await api.agents.providerStatus();
    } catch {
      status = null;
    }
    if (status?.running) {
      const runningProvider = protocol.find((provider) => provider.id === status.instanceId);
      if (runningProvider) return { provider: runningProvider, status };
    }
    const provider = protocol[0];
    const started = await api.agents.startProvider(provider.id);
    return { provider, status: started };
  };

  const rememberOutput = (threadId, messageIds) => {
    for (const id of messageIds) {
      if (typeof id === "string" && id) state.linkMap = rememberMessageLink(state.linkMap, id, threadId);
    }
    persistLinks();
  };

  const sendDiscordMessage = async (threadId, text, replyToMessageId = null, channelId = null) => {
    if (!state.token) throw new Error("Discord is not paired.");
    const chunks = chunkText(text);
    const ids = [];
    let replyTo = replyToMessageId || null;
    for (const part of chunks) {
      const body = { type: "message", text: part };
      if (replyTo) body.replyToMessageId = replyTo;
      if (channelId) body.channelId = channelId;
      const result = await relayRequest("/send", { method: "POST", body });
      const sent = responseIds(result);
      ids.push(...sent);
      rememberOutput(threadId, sent);
      replyTo = null;
    }
    render();
    return ids;
  };

  const mirrorMessage = async (threadId, text, replyToMessageId = null, channelId = null) => {
    try {
      await sendDiscordMessage(threadId, text, replyToMessageId, channelId);
    } catch (error) {
      setError(`Discord send failed: ${errorMessage(error)}`);
    }
  };

  const sendApproval = async (threadId, approval) => {
    if (!state.token) return;
    const lines = [`Approval needed in ${threadTitle(threadId)}`, "", approval.title || "Approval requested"];
    if (approval.detail) lines.push("", approval.detail);
    lines.push("", "Choose Allow once or Reject, or review in Arc.");
    const body = { type: "approval", approvalId: approval.id, text: lines.join("\n") };
    const channelId = state.channelByThread.get(threadId) || null;
    if (channelId) body.channelId = channelId;
    const result = await relayRequest("/send", { method: "POST", body });
    const ids = responseIds(result);
    rememberOutput(threadId, ids);
    render();
  };

  const sendQuestionNotice = async (threadId, question) => {
    const prompts = (Array.isArray(question.questions) ? question.questions : [])
      .map((prompt) => prompt.header || prompt.question || "")
      .filter(Boolean)
      .join("; ");
    const text = `Arc needs an answer to continue ${threadTitle(threadId)}${prompts ? `: ${prompts}` : "."}\n\nAnswer the question in the Arc Agents tab.`;
    await sendDiscordMessage(threadId, text, null, state.channelByThread.get(threadId) || null);
  };

  const handleItem = (threadId, item) => {
    if (!item) return;
    if (item.kind === "user") {
      const key = item.id || `${threadId}:${item.text || ""}`;
      if (state.userItemsSeen.has(key)) return;
      state.userItemsSeen.add(key);
      if (state.userItemsSeen.size > 500) {
        const oldest = state.userItemsSeen.values().next().value;
        if (oldest) state.userItemsSeen.delete(oldest);
      }
      const pending = state.pendingDiscordSends.get(threadId) ?? 0;
      if (pending > 0) {
        if (pending === 1) state.pendingDiscordSends.delete(threadId);
        else state.pendingDiscordSends.set(threadId, pending - 1);
        return;
      }
      const userText = typeof item.text === "string" ? item.text.trim() : "";
      const channelId = state.channelByThread.get(threadId) || null;
      if (channelId && userText) {
        runNotify(() => sendDiscordMessage(threadId, `**Desktop:** ${userText}`, null, channelId), "Discord desktop message mirror failed");
      }
      return;
    }
    if (item.kind !== "assistant" || !item.runId) return;
    const text = typeof item.text === "string" ? item.text.trim() : "";
    if (!text) return;
    let buffer = state.runBuffers.get(item.runId);
    if (!buffer) {
      buffer = { threadId, items: new Map() };
      state.runBuffers.set(item.runId, buffer);
    }
    const existing = buffer.items.get(item.id);
    if (existing) existing.text = text;
    else buffer.items.set(item.id, { text });
  };

  const handleRun = (threadId, run) => {
    if (!run || !run.id) return;
    if (!TERMINAL_RUN_STATUSES.has(run.status)) {
      state.running.add(threadId);
      if (!state.runBuffers.has(run.id)) state.runBuffers.set(run.id, { threadId, items: new Map() });
      render();
      return;
    }
    state.running.delete(threadId);
    const buffer = state.runBuffers.get(run.id);
    state.runBuffers.delete(run.id);
    const target = state.runReplyTargets.get(run.id) ?? null;
    state.runReplyTargets.delete(run.id);
    const replyTo = target?.messageId ?? null;
    const channelId = target?.channelId ?? state.channelByThread.get(threadId) ?? null;
    let text = "";
    if (buffer && buffer.threadId === threadId) {
      const parts = [];
      for (const item of buffer.items.values()) {
        if (item.text) parts.push(item.text);
      }
      text = parts.join("\n\n").trim();
    }
    if (run.status === "completed") {
      if (text) void mirrorMessage(threadId, text, replyTo, channelId);
    } else if (run.status === "failed") {
      const notice = run.error ? `Run failed: ${run.error}` : "Run failed.";
      void mirrorMessage(threadId, text ? `${text}\n\n${notice}` : notice, replyTo, channelId);
    } else if (run.status === "stopped" && text) {
      void mirrorMessage(threadId, text, replyTo, channelId);
    }
    render();
  };

  const handleThreadDeleted = (threadId) => {
    if (state.channelByThread.has(threadId) || state.syncedTitles.has(threadId)) {
      runNotify(() => deleteChannelForThread(threadId), "Discord channel delete failed");
    }
    state.syncedTitles.delete(threadId);
    state.pendingDiscordSends.delete(threadId);
    const stop = state.subscriptions.get(threadId);
    if (stop) {
      state.subscriptions.delete(threadId);
      try {
        stop();
      } catch {
        // ignore
      }
    }
    state.chats = state.chats.filter((chat) => chat.id !== threadId);
    state.threadTitles.delete(threadId);
    state.running.delete(threadId);
    for (const [runId, buffer] of state.runBuffers) {
      if (buffer.threadId === threadId) state.runBuffers.delete(runId);
    }
    state.linkMap = state.linkMap.filter(([, id]) => id !== threadId);
    if (state.confirmDeleteId === threadId) state.confirmDeleteId = null;
    persistLinks();
    render();
  };

  const makeHandlers = (threadId) => ({
    onItem: (item) => handleItem(threadId, item),
    onRun: (run) => handleRun(threadId, run),
    onThread: (thread) => {
      if (!thread || !thread.id) return;
      state.threadTitles.set(thread.id, thread.title);
      const chat = state.chats.find((entry) => entry.id === thread.id);
      if (chat) chat.title = thread.title;
      if (syncConfigured() && state.channelByThread.has(thread.id)) {
        runNotify(() => syncThreadToDiscord(thread.id, thread.title), "Discord channel rename failed");
      }
      render();
    },
    onApproval: (approval) => {
      if (!approval || approval.decision || approval.resolvedAt) return;
      if (state.approvalSeen.has(approval.id)) return;
      state.approvalSeen.add(approval.id);
      runNotify(() => sendApproval(threadId, approval), "Discord approval notice failed");
    },
    onQuestion: (question) => {
      if (!question || question.status !== "pending") return;
      if (state.questionSeen.has(question.id)) return;
      state.questionSeen.add(question.id);
      runNotify(() => sendQuestionNotice(threadId, question), "Discord question notice failed");
    },
    onDeleted: () => handleThreadDeleted(threadId),
  });

  const threadChatMatches = async (threadId) => {
    if (!threadId) return false;
    if (state.subscriptions.has(threadId)) return true;
    await linkThread(threadId);
    return true;
  };

  const linkThread = async (threadId) => {
    if (!threadId) throw new Error("No chat selected.");
    const detail = await api.agents.open(threadId);
    let thread = detail.thread;
    if (thread.permissionMode !== "supervised") {
      try {
        thread = await api.agents.setPermissionMode(threadId, "supervised");
      } catch (error) {
        throw new Error(`Could not switch this chat to Supervised mode: ${errorMessage(error)}`, { cause: error });
      }
    }
    state.threadTitles.set(thread.id, thread.title);
    const existing = state.chats.find((chat) => chat.id === thread.id);
    if (existing) existing.title = thread.title;
    else state.chats = [{ ...thread, hasMessages: false, subagents: [] }, ...state.chats];
    if (!state.subscriptions.has(threadId)) {
      state.subscriptions.set(threadId, api.agents.subscribe(threadId, makeHandlers(threadId)));
    }
    if (Array.isArray(detail.approvals)) {
      for (const approval of detail.approvals) {
        if (!approval || approval.decision || approval.resolvedAt) continue;
        if (state.approvalSeen.has(approval.id)) continue;
        state.approvalSeen.add(approval.id);
        runNotify(() => sendApproval(threadId, approval), "Discord approval notice failed");
      }
    }
    if (Array.isArray(detail.questions)) {
      for (const question of detail.questions) {
        if (!question || question.status !== "pending") continue;
        if (state.questionSeen.has(question.id)) continue;
        state.questionSeen.add(question.id);
        runNotify(() => sendQuestionNotice(threadId, question), "Discord question notice failed");
      }
    }
    render();
    return thread;
  };

  const createNormalChat = async (title, { channelId = null } = {}) => {
    const project = await ensureProject();
    const { provider } = await ensureProvider();
    const created = await api.agents.create({
      projectId: project.id,
      providerInstanceId: provider.id,
      permissionMode: "supervised",
      owned: false,
    });
    let actualTitle = created.title;
    if (title) {
      try {
        await api.agents.rename(created.id, title);
        actualTitle = title;
      } catch {
        // ignore
      }
    }
    const thread = await linkThread(created.id);
    state.chats = [
      { ...thread, title: actualTitle || thread.title, updatedAt: new Date().toISOString() },
      ...state.chats.filter((chat) => chat.id !== thread.id),
    ];
    if (syncConfigured() && state.token) {
      try {
        await syncThreadToDiscord(thread.id, actualTitle || thread.title, channelId);
      } catch (error) {
        setError(`Discord channel sync failed: ${errorMessage(error)}`);
      }
    }
    render();
    return { ...thread, title: actualTitle || thread.title };
  };

  const handleIncomingMessage = async (data) => {
    if (!data || typeof data.text !== "string") return;
    const text = data.text.trim();
    if (!text) return;
    if (!data.serverChannel || !data.threadId) return;
    const threadId = String(data.threadId);
    const channelId = data.channelId || null;
    const messageId = data.messageId ?? null;
    try {
      await threadChatMatches(threadId);
    } catch (error) {
      await mirrorMessage(threadId, `This Discord channel is linked to an Arc chat that no longer exists: ${errorMessage(error)}`, messageId, channelId);
      return;
    }
    state.pendingDiscordSends.set(threadId, (state.pendingDiscordSends.get(threadId) ?? 0) + 1);
    try {
      const runId = await api.agents.send(threadId, text);
      if (runId) {
        state.runReplyTargets.set(runId, { messageId, channelId });
        state.running.add(threadId);
        if (!state.runBuffers.has(runId)) state.runBuffers.set(runId, { threadId, items: new Map() });
      } else {
        const pending = state.pendingDiscordSends.get(threadId) ?? 0;
        if (pending <= 1) state.pendingDiscordSends.delete(threadId);
        else state.pendingDiscordSends.set(threadId, pending - 1);
      }
    } catch (error) {
      const pending = state.pendingDiscordSends.get(threadId) ?? 0;
      if (pending <= 1) state.pendingDiscordSends.delete(threadId);
      else state.pendingDiscordSends.set(threadId, pending - 1);
      await mirrorMessage(threadId, `Could not send to Arc: ${errorMessage(error)}`, messageId, channelId);
    }
    render();
  };

  const runCommand = async (data) => {
    const command = String(data.command ?? "");
    if (command === "new") {
      const rawTitle = data.title ?? data.args?.title ?? "";
      const title = String(rawTitle).trim() || "Discord chat";
      const thread = await createNormalChat(title);
      return { ok: true, title: thread.title, threadId: thread.id };
    }
    if (command === "status") {
      const selectedId = data.threadId || "";
      const chatTitle = selectedId ? threadTitle(selectedId) : "";
      return {
        ok: true,
        text: buildStatusText({
          paired: state.paired,
          connected: state.connected,
          chatTitle,
          linkedCount: state.subscriptions.size,
          runningCount: state.running.size,
          relayUrl: state.relayUrl,
          user: state.discordUser,
        }),
      };
    }
    if (command === "stop") {
      const threadId = data.threadId || "";
      if (!threadId) return { ok: true, text: "No chat selected." };
      await threadChatMatches(threadId);
      await api.agents.interrupt(threadId);
      return { ok: true, text: `Stopped ${threadTitle(threadId)}.` };
    }
    return { ok: false, error: `Unknown command: ${command}` };
  };

  const handleCommand = async (data) => {
    try {
      const response = await runCommand(data);
      await postRespond(data.requestId, response);
    } catch (error) {
      await postRespond(data.requestId, { ok: false, error: errorMessage(error) });
    }
  };

  const handleApprovalDecision = async (data) => {
    const approvalId = String(data.approvalId ?? "");
    const decision = data.decision === "once" ? "once" : "reject";
    try {
      if (!approvalId) throw new Error("Missing approval id.");
      await api.agents.respondApproval(approvalId, decision);
      await postRespond(data.requestId, { ok: true });
    } catch (error) {
      await postRespond(data.requestId, { ok: false, error: errorMessage(error) });
    }
  };

  const handleRelayEvent = (event) => {
    if (!event || typeof event !== "object") return;
    if (event.type === "hello") {
      state.reconnectAttempts = 0;
      state.lastError = "";
      state.connected = true;
      if (event.paired) {
        state.paired = true;
        state.discordUser = event.user ?? null;
        state.pairing = null;
        if (state.activeTab === "setup") state.activeTab = "chats";
        applySyncLinks(event.sync);
        startSyncTimer();
        render();
        void refreshChats();
        void loadServerGuilds();
        if (syncConfigured()) void reconcileServerSync();
        else if (state.sync.guildId) void enableServerSync(state.sync.guildId);
      } else if (event.pending) {
        state.paired = false;
        state.discordUser = null;
        state.pairing = {
          code: event.code ?? state.pairing?.code ?? "",
          expiresAt: event.expiresAt ?? state.pairing?.expiresAt ?? null,
          inviteUrl: event.inviteUrl ?? state.pairing?.inviteUrl ?? "",
        };
        render();
      } else {
        const message = event.expired ? "Pairing code expired. Start pairing again." : "Pairing is no longer valid. Start pairing again.";
        void forgetTokenLocally(message);
      }
      return;
    }
    if (event.type === "paired") {
      state.paired = true;
      state.connected = true;
      state.pairing = null;
      state.discordUser = event.user ?? null;
      state.lastError = "";
      if (state.activeTab === "setup") state.activeTab = "chats";
      applySyncLinks(event.sync);
      startSyncTimer();
      render();
      void refreshChats();
      void loadServerGuilds();
      if (syncConfigured()) void reconcileServerSync();
      else if (state.sync.guildId) void enableServerSync(state.sync.guildId);
      return;
    }
    if (event.type === "unpaired") {
      void forgetTokenLocally(typeof event.reason === "string" ? event.reason : "Unpaired from Discord.");
      return;
    }
    if (event.type === "message") {
      runNotify(() => handleIncomingMessage(event), "Discord message failed");
      return;
    }
    if (event.type === "channel-created") {
      const channelId = String(event.channelId ?? "");
      if (!channelId || state.threadByChannel.has(channelId)) return;
      runNotify(async () => {
        await createNormalChat(chatTitleFromChannelName(event.name), { channelId });
      }, "Discord channel import failed");
      return;
    }
    if (event.type === "channel-updated") {
      const channelId = String(event.channelId ?? "");
      const threadId = String(event.threadId || state.threadByChannel.get(channelId) || "");
      if (!threadId) return;
      runNotify(async () => {
        const incoming = chatTitleFromChannelName(event.name);
        if (threadTitle(threadId).toLowerCase() === incoming.toLowerCase()) return;
        await api.agents.rename(threadId, incoming);
        state.threadTitles.set(threadId, incoming);
        const chat = state.chats.find((entry) => entry.id === threadId);
        if (chat) chat.title = incoming;
        render();
      }, "Discord channel rename failed");
      return;
    }
    if (event.type === "channel-deleted") {
      const threadId = String(event.threadId || state.threadByChannel.get(event.channelId) || "");
      if (!threadId) return;
      runNotify(() => deleteThreadFromDiscord(threadId), "Discord channel delete failed");
      return;
    }
    if (event.type === "command") {
      void handleCommand(event);
      return;
    }
    if (event.type === "approval") {
      void handleApprovalDecision(event);
      return;
    }
    if (event.type === "clear") {
      const threadId = typeof event.threadId === "string" ? event.threadId : "";
      state.linkMap = threadId
        ? state.linkMap.filter(([, id]) => id !== threadId)
        : [];
      if (!threadId) state.runReplyTargets.clear();
      persistLinks();
      render();
      return;
    }
    if (event.type === "error" && typeof event.message === "string") setError(event.message);
  };

  function connectStream() {
    if (state.disposed || !state.token) return;
    if (state.stream) {
      try {
        state.stream.close();
      } catch {
        // ignore
      }
      state.stream = null;
    }
    const token = state.token;
    let handle;
    try {
      handle = api.net.connectEventSource(`${state.relayUrl}/events?token=${encodeURIComponent(token)}`, { reconnect: false });
    } catch (error) {
      state.connected = false;
      state.lastError = `Relay connection failed: ${errorMessage(error)}`;
      scheduleReconnect();
      render();
      return;
    }
    state.stream = handle;
    handle.onMessage((event) => {
      if (state.token !== token || state.stream !== handle) return;
      let data;
      try {
        data = JSON.parse(event.data);
      } catch {
        return;
      }
      handleRelayEvent(data);
    });
    handle.onError((reason) => {
      if (state.token !== token || state.stream !== handle) return;
      try {
        handle.close();
      } catch {
        // ignore
      }
      state.stream = null;
      state.connected = false;
      state.lastError = typeof reason === "string" && reason ? `Relay offline: ${reason}` : "Relay offline. Reconnecting...";
      scheduleReconnect();
      render();
    });
  }

  const probeRelay = async () => {
    if (state.disposed) return false;
    const url = state.relayUrl;
    const previous = `${state.relayReachable}:${state.relayHealth}`;
    state.relayHealth = "checking";
    try {
      const response = await api.net.fetch(`${url}/health`, { timeoutMs: 2500 });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      if (state.relayUrl !== url) return false;
      state.relayReachable = true;
      state.relayHealth = "online";
    } catch {
      if (state.relayUrl !== url) return false;
      state.relayReachable = false;
      state.relayHealth = "offline";
    }
    if (previous !== `${state.relayReachable}:${state.relayHealth}`) render();
    return state.relayReachable;
  };

  const checkNode = async () => {
    state.nodePath = null;
    state.nodeVersion = "";
    state.nodeReady = false;
    try {
      const found = await api.process.which("node");
      if (found) {
        state.nodePath = found;
        const result = await api.process.exec(found, ["--version"], { timeoutMs: 3000 });
        const version = String(result.stdout || result.stderr || "").trim();
        state.nodeVersion = version;
        const match = /^v?(\d+)\./.exec(version);
        const major = match ? Number(match[1]) : 22;
        state.nodeReady = result.code === 0 && major >= 22;
      }
    } catch {
      state.nodeReady = false;
    }
    render();
  };

  const flushPartialLog = () => {
    const rest = state.relayPartial.trim();
    state.relayPartial = "";
    if (!rest) return;
    const secret = state.botToken || "";
    state.relayLog.push(secret ? rest.replaceAll(secret, "[redacted]") : rest);
    if (state.relayLog.length > RELAY_LOG_LIMIT) state.relayLog = state.relayLog.slice(-RELAY_LOG_LIMIT);
  };

  const appendRelayLog = (chunk) => {
    state.relayPartial += String(chunk ?? "").replaceAll("\r\n", "\n");
    const lines = state.relayPartial.split("\n");
    state.relayPartial = lines.pop() ?? "";
    const secret = state.botToken || "";
    for (const line of lines) {
      const trimmed = line.trimEnd();
      if (!trimmed.trim()) continue;
      state.relayLog.push(secret ? trimmed.replaceAll(secret, "[redacted]") : trimmed);
    }
    if (state.relayLog.length > RELAY_LOG_LIMIT) state.relayLog = state.relayLog.slice(-RELAY_LOG_LIMIT);
    render();
  };

  const saveBotToken = async (token, announce = true) => {
    state.botToken = token;
    try {
      await api.secrets.set(SECRET_BOT_TOKEN, token);
      if (announce) state.tokenNotice = "Bot token saved in your OS credential store.";
      return true;
    } catch {
      if (announce) state.tokenNotice = "Token kept for this Arc session. The OS credential store was unavailable.";
      return false;
    }
  };

  const saveTokenFromInput = async () => {
    const token = (panel.tokenInput?.value || "").trim();
    if (!token) {
      setError("Paste your Discord bot token from the Developer Portal first.");
      panel.tokenInput?.focus();
      return;
    }
    state.lastError = "";
    await saveBotToken(token);
    render();
  };

  const waitForRelay = async (handle) => {
    for (let attempt = 0; attempt < 40; attempt += 1) {
      if (state.disposed) return false;
      if (await probeRelay()) return true;
      if (state.relayProcess !== handle || state.disposed) return false;
      await new Promise((resolve) => {
        api.timers.setTimeout(resolve, 500);
      });
    }
    return false;
  };

  const startLocalRelay = async () => {
    if (state.relayProcess || state.relayStarting) return;
    const local = localRelayConfig(state.relayUrl);
    if (!local) {
      setError("Local relay start is only available for localhost relay URLs.");
      return;
    }
    const token = (panel.tokenInput?.value || state.botToken || "").trim();
    if (!token) {
      setError("Paste your Discord bot token in Step 1 first.");
      panel.tokenInput?.focus();
      return;
    }
    state.botToken = token;
    const saved = await saveBotToken(token, false);
    state.tokenNotice = saved ? "Bot token saved in your OS credential store." : "Token kept for this Arc session. The OS credential store was unavailable.";
    await checkNode();
    if (!state.nodeReady) {
      setError("Node.js 22 or newer is required to run the local relay. Install it, then click Start local relay again.");
      return;
    }
    state.lastError = "";
    if (await probeRelay()) {
      state.relayLog = [`A relay is already running at ${state.relayUrl}.`];
      render();
      return;
    }
    state.relayLog = [];
    state.relayPartial = "";
    state.relayStarting = true;
    state.relayStopping = false;
    render();
    let relayPath;
    try {
      relayPath = await api.assets.resolvePath("relay.mjs");
    } catch (error) {
      state.relayStarting = false;
      setError(`Could not locate the local relay script: ${errorMessage(error)}`);
      return;
    }
    const dataPath = relayPath.replace(/[\\/]relay\.mjs$/i, ".discord-relay-data.json");
    let handle;
    try {
      handle = await api.process.spawn(state.nodePath, [relayPath], {
        env: {
          DISCORD_BOT_TOKEN: token,
          PORT: String(local.port),
          HOST: local.host,
          DATA_FILE: dataPath,
        },
      });
    } catch (error) {
      state.relayStarting = false;
      setError(`Could not start the local relay: ${errorMessage(error)}`);
      return;
    }
    state.relayProcess = handle;
    handle.onStdout((chunk) => appendRelayLog(chunk));
    handle.onStderr((chunk) => appendRelayLog(chunk));
    handle.onError((error) => appendRelayLog(`Relay error: ${error}`));
    handle.onExit((event) => {
      flushPartialLog();
      if (state.relayProcess === handle) state.relayProcess = null;
      state.relayStarting = false;
      const code = event?.code ?? null;
      const wasStopping = state.relayStopping;
      state.relayStopping = false;
      if (wasStopping) appendRelayLog("Local relay stopped.");
      else appendRelayLog(code === 0 ? "Local relay exited." : `Local relay exited with code ${code ?? "unknown"}.`);
      if (!wasStopping && code !== 0 && !state.relayReachable) {
        state.lastError = "The local relay stopped before it was ready. Check Relay output above and your bot token.";
      }
      void probeRelay();
    });
    const online = await waitForRelay(handle);
    state.relayStarting = false;
    if (!online && state.relayProcess === handle) {
      appendRelayLog("Relay is still starting. Check connection in a few seconds.");
    }
    render();
  };

  const stopLocalRelay = async () => {
    const handle = state.relayProcess;
    if (!handle) return;
    state.relayStopping = true;
    state.relayStarting = false;
    render();
    try {
      await handle.stop();
    } catch (error) {
      appendRelayLog(`Could not stop relay: ${errorMessage(error)}`);
    }
    if (state.relayProcess === handle) {
      state.relayProcess = null;
      appendRelayLog("Local relay stopped.");
    }
    state.relayStopping = false;
    await probeRelay();
    render();
  };

  const applyRelayUrl = async (raw) => {
    const next = normalizeRelayUrl(raw);
    if (next === state.relayUrl) {
      void probeRelay();
      return;
    }
    if (state.relayProcess) await stopLocalRelay();
    closeStream();
    api.configuration.update("relayUrl", next, "global");
    state.relayUrl = next;
    state.token = null;
    state.paired = false;
    state.connected = false;
    state.pairing = null;
    state.discordUser = null;
    state.relayReachable = false;
    state.relayHealth = "unknown";
    state.lastError = "";
    state.tokenNotice = "";
    state.reconnectAttempts = 0;
    state.activeTab = "setup";
    try {
      await api.secrets.delete(SECRET_TOKEN);
    } catch {
      // ignore
    }
    render();
    await probeRelay();
  };

  const startPairing = async () => {
    state.lastError = "";
    state.pairing = null;
    state.activeTab = "setup";
    render();
    try {
      const data = await relayRequest("/pair/start", { method: "POST", token: null, body: {} });
      if (!data?.token || !data?.code) throw new Error("Relay did not return a pairing code.");
      state.token = data.token;
      state.paired = false;
      state.connected = false;
      state.discordUser = null;
      state.pairing = { code: data.code, expiresAt: data.expiresAt ?? null, inviteUrl: data.inviteUrl ?? "" };
      try {
        await api.secrets.set(SECRET_TOKEN, data.token);
      } catch {
        state.lastError = "Could not save the pairing token in the OS credential store. Pairing lasts until Arc restarts.";
      }
      connectStream();
      render();
    } catch (error) {
      state.lastError = `Pairing failed: ${errorMessage(error)}. Make sure the relay in Step 2 is running.`;
      render();
    }
  };

  const unpair = async () => {
    const token = state.token;
    closeStream();
    if (token) {
      try {
        await relayRequest("/unpair", { method: "POST", token, body: {}, timeoutMs: 8000 });
      } catch {
        // ignore
      }
    }
    await forgetTokenLocally(state.lastError ? `${state.lastError} Pairing cleared locally.` : "Unpaired.");
  };

  const openInArc = async (threadId) => {
    try {
      if (!threadId) return;
      if (!state.subscriptions.has(threadId)) await linkThread(threadId);
      await api.app.openAgents(threadId);
    } catch (error) {
      setError(`Could not open chat in Arc: ${errorMessage(error)}`);
    }
  };

  const deleteChat = async (threadId) => {
    if (!threadId) return;
    state.confirmDeleteId = null;
    try {
      await api.agents.open(threadId);
      await api.agents.delete(threadId);
      handleThreadDeleted(threadId);
      state.lastError = "";
      await refreshChats();
    } catch (error) {
      setError(`Could not delete chat: ${errorMessage(error)}`);
    }
  };

  const createPanel = (container) => {
    panel.root = element("div", "discord-panel arc-plugin-scroll");
    const shell = element("div", "discord-shell");
    const nav = element("aside", "discord-nav");
    const brand = element("div", "discord-nav-brand");
    brand.append(element("div", "discord-nav-title", "Discord Agents"));
    brand.append(element("div", "discord-nav-subtitle", "Arc bridge"));
    nav.append(brand);
    for (const [id, label, hint] of [
      ["setup", "Setup", "Bot, relay, pairing"],
      ["chats", "Chats", "Server channels"],
      ["settings", "Settings", "Relay, startup"],
    ]) {
      const tab = document.createElement("button");
      tab.type = "button";
      tab.className = "discord-tab";
      tab.dataset.tab = id;
      tab.append(element("span", "discord-tab-label", label), element("span", "discord-tab-hint", hint));
      nav.append(tab);
    }
    const content = element("div", "discord-content");

    const header = element("div", "discord-header");
    const heading = element("div");
    panel.title = element("h2", "discord-title", "Discord Agents");
    panel.subtitle = element("p", "discord-subtitle", "Set up Discord in three steps.");
    heading.append(panel.title, panel.subtitle);
    const headerActions = element("div", "discord-header-actions");
    panel.statusPill = element("span", "discord-status");
    headerActions.append(panel.statusPill);
    header.append(heading, headerActions);
    content.append(header);

    panel.error = element("p", "discord-error");
    panel.error.hidden = true;
    content.append(panel.error);

    panel.setup = element("div", "discord-setup");
    panel.setup.append(element("p", "discord-intro", "Follow these three steps once. The Discord Developer Portal is only needed to create the bot; Arc handles the relay, invite link, pairing, and server chat sync."));

    const step1 = element("section", "discord-card");
    const step1Head = element("div", "discord-step-head");
    step1Head.append(element("span", "discord-step-number", "1"));
    step1Head.append(element("h3", "discord-step-title", "Create your Discord bot"));
    step1.append(step1Head);
    step1.append(element("p", "discord-note", "This is the only part that happens outside Arc."));
    const stepsList = element("ol", "discord-steps");
    const portalSteps = [
      'Open the Discord Developer Portal and sign in.',
      'Click "New Application", enter any name, accept the terms, and click "Create".',
      'Open "Bot" in the left sidebar. Click "Reset Token", then "Copy".',
      'Paste that bot token below and click "Save token".',
      'Still on the "Bot" page, turn on "Message Content Intent" under "Privileged Gateway Intents" and click "Save Changes".',
      'Open "Installation" in the left sidebar. Turn on "Guild Install" under "Installation Contexts". Under "Default Install Settings" for Guild Install, make sure "applications.commands" and "bot" are selected, then click "Save Changes".',
    ];
    for (const line of portalSteps) stepsList.append(element("li", "", line));
    const portalActions = element("div", "discord-actions");
    portalActions.append(button("Open Discord Developer Portal", "open-portal", "action-button--primary action-button--sm"));
    const tokenField = element("div", "discord-field");
    const tokenLabel = element("label", "discord-label", "Discord bot token");
    tokenLabel.htmlFor = "discord-bot-token";
    panel.tokenInput = element("input", "discord-input");
    panel.tokenInput.id = "discord-bot-token";
    panel.tokenInput.type = "password";
    panel.tokenInput.placeholder = "Paste the bot token from the Bot page";
    panel.tokenInput.autocomplete = "off";
    panel.tokenInput.spellcheck = false;
    panel.tokenInput.value = state.botToken || "";
    panel.tokenInput.addEventListener("input", () => {
      state.botToken = panel.tokenInput.value.trim();
      state.tokenNotice = "";
      panel.tokenNotice.hidden = true;
    });
    const tokenForm = element("form", "discord-token-row");
    tokenForm.append(panel.tokenInput);
    tokenForm.append(button("Show", "toggle-token", "action-button--secondary action-button--sm"));
    const saveTokenButton = document.createElement("button");
    saveTokenButton.type = "submit";
    saveTokenButton.className = "action-button action-button--secondary action-button--sm";
    saveTokenButton.textContent = "Save token";
    tokenForm.append(saveTokenButton);
    tokenForm.addEventListener("submit", (event) => {
      event.preventDefault();
      void saveTokenFromInput();
    });
    panel.tokenNotice = element("p", "discord-note discord-ok");
    panel.tokenNotice.hidden = true;
    tokenField.append(tokenLabel, tokenForm, panel.tokenNotice);
    step1.append(stepsList, portalActions, tokenField);
    panel.setup.append(step1);

    const step2 = element("section", "discord-card");
    const step2Head = element("div", "discord-step-head");
    step2Head.append(element("span", "discord-step-number", "2"));
    step2Head.append(element("h3", "discord-step-title", "Start the relay"));
    panel.step2 = element("div", "discord-step-body");
    step2.append(step2Head, panel.step2);
    panel.setup.append(step2);

    const step3 = element("section", "discord-card");
    const step3Head = element("div", "discord-step-head");
    step3Head.append(element("span", "discord-step-number", "3"));
    step3Head.append(element("h3", "discord-step-title", "Pair your Discord server"));
    panel.step3 = element("div", "discord-step-body");
    step3.append(step3Head, panel.step3);
    panel.setup.append(step3);
    content.append(panel.setup);

    panel.main = element("div", "discord-main");
    const syncCard = element("section", "discord-card");
    syncCard.append(element("h3", "discord-section-title", "Discord server sync"));
    panel.serverSync = element("div");
    syncCard.append(panel.serverSync);
    panel.main.append(syncCard);

    const chatsCard = element("section", "discord-card");
    const chatsHead = element("div", "discord-section-head");
    chatsHead.append(element("h3", "discord-section-title", "Chats"));
    chatsHead.append(button("Refresh", "refresh", "action-button--secondary action-button--sm"));
    panel.chats = element("div");
    chatsCard.append(chatsHead, panel.chats);
    chatsCard.append(element("p", "discord-note", "Chats appear in the Agents tab. Each linked chat has a channel in Arc Chats."));
    panel.main.append(chatsCard);

    const helpCard = element("section", "discord-card");
    helpCard.append(element("h3", "discord-section-title", "Chat in your Discord server"));
    const helpList = element("ul", "discord-help");
    const helpLines = [
      "Arc uses the bot-managed Arc Chats category in your linked Discord server. Direct messages to the bot are not used.",
      "Each channel in Arc Chats is one Arc chat. Send messages in that channel to talk to its chat, and desktop changes show there too.",
      "Send /new [title] in any channel in the linked server to create a new Arc chat and channel.",
      "Send /status or /stop in a mapped channel for that chat.",
      "Send /clear in a mapped channel to clear Discord messages there. The bot can delete user and bot messages in server channels; the Arc chat stays.",
      "Send /unpair in any channel in the linked server to disconnect from Discord.",
    ];
    for (const line of helpLines) helpList.append(element("li", "", line));
    helpCard.append(helpList);
    helpCard.append(element("p", "discord-note", "Chats use Supervised mode, appear in the Agents tab, and request approval in Discord before running tools. Questions still open in Arc."));
    panel.main.append(helpCard);
    content.append(panel.main);

    panel.settings = element("div", "discord-settings");
    const relayCard = element("section", "discord-card");
    relayCard.append(element("h3", "discord-section-title", "Relay connection"));
    const relayLabel = element("label", "discord-label", "Relay URL");
    const relayForm = element("form", "discord-inline");
    panel.relayInput = element("input", "discord-input");
    panel.relayInput.type = "url";
    panel.relayInput.value = state.relayUrl;
    panel.relayInput.placeholder = DEFAULT_RELAY_URL;
    panel.relayInput.setAttribute("aria-label", "Relay URL");
    const saveRelayButton = document.createElement("button");
    saveRelayButton.type = "submit";
    saveRelayButton.className = "action-button action-button--secondary action-button--sm";
    saveRelayButton.textContent = "Save & reconnect";
    relayForm.append(panel.relayInput, saveRelayButton);
    relayForm.addEventListener("submit", (event) => {
      event.preventDefault();
      const next = normalizeRelayUrl(panel.relayInput.value);
      panel.relayInput.value = next;
      void applyRelayUrl(next);
    });
    const relayNote = element("p", "discord-note", `Defaults to the local relay at ${DEFAULT_RELAY_URL}. Use an HTTPS URL for a remote relay. Changing the URL disconnects the current pairing.`);
    panel.warning = element("p", "discord-warning", "This relay URL uses plain HTTP. Use HTTPS for any non-local relay.");
    relayCard.append(relayLabel, relayForm, relayNote, panel.warning);
    panel.settings.append(relayCard);

    const startupCard = element("section", "discord-card");
    startupCard.append(element("h3", "discord-section-title", "Startup"));
    const setting = element("div", "discord-setting");
    const settingText = element("div");
    settingText.append(element("div", "discord-setting-title", "Start local relay when Arc starts"));
    settingText.append(element("p", "discord-note", "Arc starts the bundled local relay automatically when the editor opens. Uses the saved bot token and only applies to local relay URLs."));
    const switchLabel = element("label", "discord-switch");
    panel.autoStartInput = element("input");
    panel.autoStartInput.type = "checkbox";
    panel.autoStartInput.checked = state.autoStartRelay;
    panel.autoStartInput.addEventListener("change", () => {
      state.autoStartRelay = panel.autoStartInput.checked;
      api.configuration.update("autoStartRelay", state.autoStartRelay, "global");
      render();
    });
    panel.autoStartInput.setAttribute("aria-label", "Start local relay when Arc starts");
    switchLabel.append(panel.autoStartInput, element("span", "discord-switch-track"));
    setting.append(settingText, switchLabel);
    startupCard.append(setting);
    panel.settings.append(startupCard);

    const localCard = element("section", "discord-card");
    localCard.append(element("h3", "discord-section-title", "Local relay"));
    panel.settingsRelay = element("div", "discord-settings-relay");
    localCard.append(panel.settingsRelay);
    panel.settings.append(localCard);
    content.append(panel.settings);

    shell.append(nav, content);
    panel.root.append(shell);

    panel.root.addEventListener("click", (event) => {
      if (!(event.target instanceof Element)) return;
      const tabTarget = event.target.closest("[data-tab]");
      if (tabTarget) {
        state.activeTab = tabTarget.dataset.tab;
        render();
        return;
      }
      const target = event.target.closest("[data-action]");
      if (!target) return;
      const action = target.dataset.action;
      if (action === "pair") void startPairing();
      else if (action === "connect") {
        state.lastError = "";
        state.reconnectAttempts = 0;
        closeStream();
        connectStream();
        render();
      } else if (action === "unpair") void unpair();
      else if (action === "refresh") void refreshChats();
      else if (action === "load-guilds") void loadServerGuilds();
      else if (action === "enable-sync") {
        if (state.selectedGuildId) void enableServerSync(state.selectedGuildId);
      } else if (action === "reconcile-sync") void reconcileServerSync({ announce: true });
      else if (action === "show-setup") {
        state.activeTab = "setup";
        render();
      } else if (action === "show-panel") {
        state.activeTab = "chats";
        render();
      } else if (action === "open-portal") {
        runNotify(() => openExternal(DEV_PORTAL_URL), "Could not open Discord Developer Portal");
      } else if (action === "open-node") {
        runNotify(() => openExternal(NODE_DOWNLOAD_URL), "Could not open Node.js downloads");
      } else if (action === "start-relay") void startLocalRelay();
      else if (action === "stop-relay") void stopLocalRelay();
      else if (action === "check-relay") void probeRelay();
      else if (action === "use-local") {
        panel.relayInput.value = DEFAULT_RELAY_URL;
        void applyRelayUrl(DEFAULT_RELAY_URL);
      } else if (action === "toggle-token") {
        panel.tokenVisible = !panel.tokenVisible;
        panel.tokenInput.type = panel.tokenVisible ? "text" : "password";
        target.textContent = panel.tokenVisible ? "Hide" : "Show";
      } else if (action === "copy-code") {
        if (!state.pairing) return;
        const command = `/pair code:${state.pairing.code}`;
        void (async () => {
          try {
            await api.clipboard.writeText(command);
            setError("");
          } catch (error) {
            setError(`Copy failed: ${errorMessage(error)}`);
          }
        })();
      } else if (action === "add-bot") {
        if (!state.pairing?.inviteUrl) return;
        const inviteUrl = state.pairing.inviteUrl;
        runNotify(() => openExternal(inviteUrl), "Could not open Discord");
      } else if (action === "open-arc") {
        const threadId = target.dataset.threadId;
        if (threadId) void openInArc(threadId);
      } else if (action === "delete-chat") {
        const threadId = target.dataset.threadId;
        if (!threadId) return;
        if (state.confirmDeleteId !== threadId) {
          state.confirmDeleteId = threadId;
          render();
          return;
        }
        void deleteChat(threadId);
      } else if (action === "cancel-delete") {
        state.confirmDeleteId = null;
        render();
      }
    });

    container.append(panel.root);
    panel.mounted = true;
    render();
    void refreshChats();
    if (state.paired && !state.serverGuilds.length) void loadServerGuilds();
    void checkNode();
    void probeRelay();
    panel.healthTimer = api.timers.setInterval(() => {
      void probeRelay();
    }, 4000);
    return () => {
      panel.mounted = false;
      if (panel.healthTimer !== null) {
        api.timers.clearInterval(panel.healthTimer);
        panel.healthTimer = null;
      }
      panel.root?.remove();
      panel.root = null;
      panel.title = null;
      panel.subtitle = null;
      panel.statusPill = null;
      panel.setup = null;
      panel.main = null;
      panel.settings = null;
      panel.settingsRelay = null;
      panel.autoStartInput = null;
      panel.tokenInput = null;
      panel.tokenNotice = null;
      panel.step2 = null;
      panel.step3 = null;
      panel.relayInput = null;
      panel.warning = null;
      panel.chats = null;
      panel.serverSync = null;
      panel.error = null;
    };
  };

  api.configuration.register({
    id: "discord",
    title: "Discord Agents",
    properties: {
      relayUrl: {
        type: "string",
        default: DEFAULT_RELAY_URL,
        description: "Discord relay URL. Use HTTPS outside localhost.",
        scope: "global",
      },
      autoStartRelay: {
        type: "boolean",
        default: false,
        description: "Start the local Discord relay when Arc starts.",
        scope: "global",
      },
    },
  });
  api.lifecycle.onDeactivate(() => {
    state.disposed = true;
    stopSyncTimer();
    closeStream();
    for (const stop of state.subscriptions.values()) {
      try {
        stop();
      } catch {
        // ignore
      }
    }
    state.subscriptions.clear();
  });
  api.ui.addStyles(PANEL_CSS);
  api.ui.registerPanel({ id: "panel", title: "Discord Agents", mount: createPanel });
  api.ui.registerCommand({ id: "open", title: "Discord Agents: Open panel", run: () => api.app.openPanel("panel") });
  render();

  try {
    const stored = await api.secrets.get(SECRET_TOKEN);
    if (typeof stored === "string" && stored) {
      state.token = stored;
      connectStream();
      render();
    }
  } catch {
    // ignore
  }
  try {
    const storedBotToken = await api.secrets.get(SECRET_BOT_TOKEN);
    if (typeof storedBotToken === "string" && storedBotToken) {
      state.botToken = storedBotToken;
      if (panel.tokenInput && document.activeElement !== panel.tokenInput) panel.tokenInput.value = storedBotToken;
    }
  } catch {
    // ignore
  }
  if (state.autoStartRelay && state.botToken && !state.disposed && localRelayConfig(state.relayUrl) && !state.relayProcess) {
    void startLocalRelay();
  }
}
